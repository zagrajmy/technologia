import type { ChildProcess } from "node:child_process";
import type { Server } from "node:http";

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { get } from "node:http";
import { createConnection, type Socket } from "node:net";
import { env, execPath } from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import * as z from "zod";

import type { SignalingServiceProtocol } from "../../src/pacts/signaling";

import { createSignaling } from "../../src/gates/api/ws/server";
import { SignalingService } from "../../src/mills/signaling";
import {
  SIGNALING_CONNECTIONS_PER_ADDRESS as CONNECTIONS,
  SIGNALING_MESSAGE_BYTES as MESSAGE_BYTES,
  SIGNALING_MESSAGES_PER_MINUTE as MESSAGES_PER_MINUTE,
  SIGNALING_NEW_CONNECTIONS_PER_MINUTE as NEW_CONNECTIONS_PER_MINUTE,
  SIGNALING_ROOMS_PER_CONNECTION as ROOMS,
} from "../../src/specs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const program = `${root}dist-signaling/inits.signaling.js`;

// The tests of the program run the server that `mise run signaling:build` makes.
beforeAll(async () => {
  await build({
    root,
    logLevel: "silent",
    build: { ssr: "src/inits.signaling.ts", outDir: "dist-signaling" },
  });
});

// Enough that some resets arrive while the server still writes its refusal.
const DROPS = 100;

const TOO_LARGE = 1009;
const REFUSED = 1008;
const TOO_MANY = 429;
const ACCEPTED = 101;

const closed = z.object({ code: z.number() });
const programs: ChildProcess[] = [];
const servers: { server: Server; sockets: Set<Socket> }[] = [];

afterEach(async () => {
  for (const child of programs.splice(0)) child.kill();
  await Promise.all(
    servers.splice(0).map(async ({ server, sockets }) => {
      // `close` waits for every connection, and an upgraded one does not end by itself.
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, "close");
    }),
  );
  vi.restoreAllMocks();
});

/** Starts the built program, and resolves with the address that it logs. */
async function start(proxies?: string): Promise<{ address: string | undefined; port: number }> {
  const child = spawn(execPath, [program], {
    // Port "0" takes a free port.
    env: { ...env, HOST: undefined, PORT: "0", PROXY_HOPS: proxies },
    stdio: ["ignore", "pipe", "inherit"],
  });
  programs.push(child);
  const [line] = await once(child.stdout, "data");
  const [, address, port] = /listens on (.+), port (\d+)\./.exec(String(line)) ?? [];
  return { address, port: Number(port) };
}

/** A server in this process, on a clock that `passMinute` moves ahead. */
async function listen({
  hops = 0,
  signaling,
}: { hops?: number; signaling?: SignalingServiceProtocol } = {}) {
  let ahead = 0;
  const server = createSignaling(
    signaling ?? new SignalingService(() => new Date(Date.now() + ahead)),
    { messageBytes: MESSAGE_BYTES, hops },
  );
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => sockets.add(socket));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  servers.push({ server, sockets });
  const { port } = z.object({ port: z.number() }).parse(server.address());
  const passMinute = () => {
    ahead += 60_000;
  };
  return { port, passMinute };
}

async function connect(port: number): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  await once(socket, "open");
  return socket;
}

/**
 * Asks for a WebSocket as a browser behind proxies does. `forwarded` is the
 * header in which each proxy adds the address that it heard from. Resolves
 * with the status of the answer and the socket that carried it.
 */
async function dial(
  port: number,
  forwarded: string,
): Promise<{ status: number | undefined; socket: Socket }> {
  const request = get({
    port,
    host: "127.0.0.1",
    headers: {
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      "X-Forwarded-For": forwarded,
    },
  });
  return new Promise((resolve) => {
    request.on("upgrade", (response, socket) => {
      resolve({ status: response.statusCode, socket: socket.resume() });
    });
    request.on("response", (response) => {
      resolve({ status: response.resume().statusCode, socket: response.socket });
    });
  });
}

/** The socket of a connection that the server must accept. */
async function open(port: number, forwarded: string): Promise<Socket> {
  const { status, socket } = await dial(port, forwarded);
  expect(status).toBe(ACCEPTED);
  return socket;
}

/** Opens and closes `count` connections, one after the other. */
async function openAndClose(port: number, forwarded: string, count: number): Promise<void> {
  if (count === 0) return;
  (await open(port, forwarded)).destroy();
  await openAndClose(port, forwarded, count - 1);
}

/** Asks for a WebSocket `count` times, and resets each connection without reading the answer. */
async function askAndReset(port: number, count: number): Promise<void> {
  if (count === 0) return;
  const socket = createConnection(port, "127.0.0.1");
  socket.on("error", () => {});
  socket.write(
    "GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
      "X-Forwarded-For: 10.0.0.1\r\n\r\n",
    () => socket.resetAndDestroy(),
  );
  await once(socket, "close").catch(() => {});
  await askAndReset(port, count - 1);
}

/** The messages that the server sent to a connection, other than its answers to a ping. */
function inbox(socket: WebSocket): string[] {
  const received: string[] = [];
  socket.addEventListener("message", ({ data }) => {
    if (data !== '{"type":"pong"}') received.push(String(data));
  });
  return received;
}

/** Resolves when the server has handled every message that the connection sent before. */
async function answered(socket: WebSocket): Promise<void> {
  const pong = once(socket, "message");
  socket.send('{"type":"ping"}');
  await pong;
}

async function closeCode(socket: WebSocket): Promise<number> {
  const [event] = await once(socket, "close");
  return closed.parse(event).code;
}

function subscribe(count: number): string {
  return JSON.stringify({
    type: "subscribe",
    topics: Array.from({ length: count }, (_, index) => `room-${index}`),
  });
}

function publish(data: string): string {
  return JSON.stringify({ type: "publish", topic: "room-0", data });
}

it("keeps the signaling server on this machine when HOST is not set", async () => {
  const { address } = await start();

  expect(address).toBe("127.0.0.1");
});

it("counts by the address that as many proxies as PROXY_HOPS names heard from", async () => {
  const { port } = await start("1");
  await Promise.all(Array.from({ length: CONNECTIONS }, () => open(port, "10.0.0.1")));

  expect((await dial(port, "10.0.0.1")).status).toBe(TOO_MANY);
  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);
});

it("closes a connection that sends a message above the size limit, and passes nothing on", async () => {
  const { port } = await start();
  const receiver = await connect(port);
  const received = inbox(receiver);
  receiver.send(subscribe(1));
  await answered(receiver);
  const sender = await connect(port);
  const largest = publish("");
  const above = publish("x".repeat(MESSAGE_BYTES));

  sender.send(largest + " ".repeat(MESSAGE_BYTES - largest.length));
  await answered(sender);
  sender.send(above);

  expect(await closeCode(sender)).toBe(TOO_LARGE);
  await answered(receiver);
  expect(received).toHaveLength(1);
});

it.each(["not json", '{"type":"subscribe","topics":5}', '{"type":"unsubscribe","topics":5}'])(
  "closes a connection that sends %s, logs nothing, and serves the next one",
  async (message) => {
    const logged = vi.spyOn(console, "error");
    const { port } = await listen();
    const sender = await connect(port);

    sender.send(message);

    expect(await closeCode(sender)).toBe(REFUSED);
    await answered(await connect(port));
    expect(logged).not.toHaveBeenCalled();
  },
);

it("logs a fault of its own, and closes the connection that met it", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const fault = new Error("server fault");
  const { port } = await listen({
    signaling: {
      admit: () => {},
      connect: () => ({
        receive: () => {
          throw fault;
        },
        leave: () => {},
      }),
    },
  });
  const socket = await connect(port);

  socket.send("{}");

  expect(await closeCode(socket)).toBe(REFUSED);
  expect(logged.mock.calls).toEqual([[fault]]);
});

it("passes on nothing that a connection sends after it is refused", async () => {
  const { port } = await listen();
  const receiver = await connect(port);
  const received = inbox(receiver);
  receiver.send(subscribe(1));
  await answered(receiver);
  const sender = await connect(port);

  sender.send("not json");
  sender.send(publish("after refusal"));

  expect(await closeCode(sender)).toBe(REFUSED);
  await answered(receiver);
  expect(received).toHaveLength(0);
});

it("closes a connection that asks for more rooms than the limit, and logs nothing", async () => {
  const logged = vi.spyOn(console, "error");
  const { port } = await listen();
  const within = await connect(port);
  const above = await connect(port);
  const received = inbox(within);

  within.send(subscribe(ROOMS));
  within.send(subscribe(ROOMS));
  await answered(within);
  above.send(subscribe(ROOMS + 1));

  expect(await closeCode(above)).toBe(REFUSED);
  within.send(publish("after"));
  await answered(within);
  expect(received).toHaveLength(1);
  expect(logged).not.toHaveBeenCalled();
});

it("closes a connection that sends more messages in a minute than the limit", async () => {
  const logged = vi.spyOn(console, "error");
  const { port } = await listen();
  const sender = await connect(port);
  let pongs = 0;
  sender.addEventListener("message", () => {
    pongs += 1;
  });

  for (let sent = 0; sent <= MESSAGES_PER_MINUTE; sent += 1) sender.send('{"type":"ping"}');

  expect(await closeCode(sender)).toBe(REFUSED);
  expect(pongs).toBe(MESSAGES_PER_MINUTE);
  expect(logged).not.toHaveBeenCalled();
});

it("refuses a connection above the limit of one address, and keeps the other connections", async () => {
  const { port } = await listen({ hops: 1 });
  // A client can write every entry but the last one, which the proxy adds.
  const held = await Promise.all(
    Array.from({ length: CONNECTIONS }, (_, index) => open(port, `10.9.9.${index}, 10.0.0.1`)),
  );

  expect((await dial(port, "10.0.0.1")).status).toBe(TOO_MANY);

  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);
  expect(held.filter((socket) => socket.destroyed)).toHaveLength(0);
  held[0]?.destroy();
  await expect.poll(async () => (await dial(port, "10.0.0.1")).status).toBe(ACCEPTED);
});

it("takes the address of the socket when no number of proxies is set", async () => {
  const { port } = await listen();
  await Promise.all(
    Array.from({ length: CONNECTIONS }, (_, index) => open(port, `10.0.0.${index}`)),
  );

  expect((await dial(port, "10.0.1.1")).status).toBe(TOO_MANY);
});

it("refuses the new connections of one address above the limit in a minute", async () => {
  const { port, passMinute } = await listen({ hops: 1 });
  await openAndClose(port, "10.0.0.1", NEW_CONNECTIONS_PER_MINUTE);

  expect((await dial(port, "10.0.0.1")).status).toBe(TOO_MANY);
  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);

  passMinute();
  expect((await dial(port, "10.0.0.1")).status).toBe(ACCEPTED);
});

it("does not count a refused connection as a new one", async () => {
  const { port } = await listen({ hops: 1 });
  const held = await Promise.all(Array.from({ length: CONNECTIONS }, () => open(port, "10.0.0.1")));
  const refused = await Promise.all(
    Array.from(
      { length: NEW_CONNECTIONS_PER_MINUTE },
      async () => (await dial(port, "10.0.0.1")).status,
    ),
  );
  expect(new Set(refused)).toEqual(new Set([TOO_MANY]));

  held[0]?.destroy();

  await expect.poll(async () => (await dial(port, "10.0.0.1")).status).toBe(ACCEPTED);
});

it("keeps running when a refused visitor resets the connection", async () => {
  const { port } = await listen({ hops: 1 });
  await Promise.all(Array.from({ length: CONNECTIONS }, () => open(port, "10.0.0.1")));

  // An error of a socket with no listener fails the test run.
  await askAndReset(port, DROPS);

  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);
});
