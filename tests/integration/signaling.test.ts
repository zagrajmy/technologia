import type { ChildProcess } from "node:child_process";

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { get } from "node:http";
import { createConnection, type Socket } from "node:net";
import { env, execPath } from "node:process";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterEach, beforeAll, expect, it } from "vitest";
import * as z from "zod";

const root = fileURLToPath(new URL("../..", import.meta.url));
const server = `${root}dist-signaling/inits.signaling.js`;

// The tests run the server that `mise run signaling:build` makes.
beforeAll(async () => {
  await build({
    root,
    logLevel: "silent",
    build: { ssr: "src/inits.signaling.ts", outDir: "dist-signaling" },
  });
});

// Loaded before the server. It sends the test the bound address and each error
// that the server logs. On a command it moves the clock, and it answers each
// command with the number of rooms. A room named "fault" makes the server raise.
const probe = `data:text/javascript,
  import { Server } from "node:net";
  const { listen } = Server.prototype;
  Server.prototype.listen = function (...args) {
    this.once("listening", () => process.send(this.address()));
    return listen.apply(this, args);
  };
  let rooms = new Map();
  const { set } = Map.prototype;
  Map.prototype.set = function (key, value) {
    if (String(key).startsWith("room-")) rooms = this;
    return set.call(this, key, value);
  };
  const { add } = Set.prototype;
  Set.prototype.add = function (value) {
    if (value === "fault") throw new Error("server fault");
    return add.call(this, value);
  };
  console.error = (error) => process.send(String(error));
  const { now } = Date;
  let moved = 0;
  globalThis.Date = class extends Date {
    constructor(...given) {
      super(...(given.length ? given : [now() + moved]));
    }
  };
  process.on("message", (command) => {
    if (command === "nextMinute") moved += 60000;
    process.send(rooms.size);
  });`;

const MESSAGE_BYTES = 64 * 1024;
const ROOMS = 32;
const MESSAGES_PER_MINUTE = 300;
const CONNECTIONS = 200;
const NEW_CONNECTIONS_PER_MINUTE = 400;
// Enough that some resets arrive while the server still writes its refusal.
const DROPS = 3000;

const TOO_LARGE = 1009;
const REFUSED = 1008;
const TOO_MANY = 429;
const ACCEPTED = 101;

const bound = z.object({ address: z.string(), port: z.number() });
const closed = z.object({ code: z.number() });
const servers: ChildProcess[] = [];

afterEach(() => {
  for (const child of servers.splice(0)) child.kill();
});

async function listen(proxies?: string): Promise<z.infer<typeof bound> & { child: ChildProcess }> {
  const child = spawn(execPath, ["--import", probe, server], {
    // Port "0" takes a free port.
    env: { ...env, HOST: undefined, PORT: "0", PROXY_HOPS: proxies },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  servers.push(child);
  const [address] = await once(child, "message");
  return { ...bound.parse(address), child };
}

/** Sends a command to the probe, and resolves with the number of rooms. */
async function probed(child: ChildProcess, command: "rooms" | "nextMinute"): Promise<number> {
  const answer = once(child, "message");
  child.send(command);
  const [count] = await answer;
  return z.number().parse(count);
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
async function askAndReset(child: ChildProcess, port: number, count: number): Promise<void> {
  if (count === 0 || child.exitCode !== null) return;
  const socket = createConnection(port, "127.0.0.1");
  socket.on("error", () => {});
  socket.write(
    "GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
      "X-Forwarded-For: 10.0.0.1\r\n\r\n",
    () => socket.resetAndDestroy(),
  );
  await once(socket, "close").catch(() => {});
  // A pause lets the server keep up, so that the resets meet its writes.
  if (count % 50 === 0) await setTimeout(5);
  await askAndReset(child, port, count - 1);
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

function rooms(type: "subscribe" | "unsubscribe", count: number, first = 0): string {
  return JSON.stringify({
    type,
    topics: Array.from({ length: count }, (_, index) => `room-${first + index}`),
  });
}

function subscribe(count: number): string {
  return rooms("subscribe", count);
}

function publish(data: string): string {
  return JSON.stringify({ type: "publish", topic: "room-0", data });
}

it("keeps the signaling server on this machine when HOST is not set", async () => {
  const { address } = await listen();

  expect(address).toBe("127.0.0.1");
});

it("closes a connection that sends a message above the size limit, and passes nothing on", async () => {
  const { port } = await listen();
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
    const { port, child } = await listen();
    const fromProbe: unknown[] = [];
    child.on("message", (sent) => fromProbe.push(sent));
    const sender = await connect(port);

    sender.send(message);

    expect(await closeCode(sender)).toBe(REFUSED);
    await answered(await connect(port));
    await probed(child, "rooms");
    // Only the answer to the command: a logged error would come before it.
    expect(fromProbe).toEqual([0]);
  },
);

it("logs a fault of its own, and closes the connection that met it", async () => {
  const { port, child } = await listen();
  const socket = await connect(port);
  const logged = once(child, "message");

  socket.send(JSON.stringify({ type: "subscribe", topics: ["fault"] }));

  expect(await closeCode(socket)).toBe(REFUSED);
  const [error] = await logged;
  expect(error).toBe("Error: server fault");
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

it("closes a connection that asks for more rooms than the limit", async () => {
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
});

it("does not count a room that the connection left", async () => {
  const { port } = await listen();
  const socket = await connect(port);
  const received = inbox(socket);

  socket.send(subscribe(ROOMS));
  socket.send(rooms("unsubscribe", ROOMS));
  socket.send(rooms("subscribe", ROOMS, ROOMS));
  socket.send(publish("to a room that the connection left"));
  await answered(socket);

  expect(received).toHaveLength(0);
});

it("closes a connection that sends more messages in a minute than the limit", async () => {
  const { port } = await listen();
  const sender = await connect(port);
  let pongs = 0;
  sender.addEventListener("message", () => {
    pongs += 1;
  });

  for (let sent = 0; sent <= MESSAGES_PER_MINUTE; sent += 1) sender.send('{"type":"ping"}');

  expect(await closeCode(sender)).toBe(REFUSED);
  expect(pongs).toBe(MESSAGES_PER_MINUTE);
});

it("starts the count of messages again each minute", async () => {
  const { port, child } = await listen();
  const socket = await connect(port);
  let pongs = 0;
  socket.addEventListener("message", () => {
    pongs += 1;
  });
  for (let sent = 0; sent < MESSAGES_PER_MINUTE; sent += 1) socket.send('{"type":"ping"}');
  await expect.poll(() => pongs).toBe(MESSAGES_PER_MINUTE);

  await probed(child, "nextMinute");
  await answered(socket);

  expect(socket.readyState).toBe(WebSocket.OPEN);
});

it("forgets a room that has no connection", async () => {
  const { port, child } = await listen();
  const socket = await connect(port);

  socket.send(subscribe(ROOMS));
  await answered(socket);
  expect(await probed(child, "rooms")).toBe(ROOMS);
  socket.send(rooms("unsubscribe", ROOMS));
  await answered(socket);
  expect(await probed(child, "rooms")).toBe(0);

  socket.send(subscribe(ROOMS));
  await answered(socket);
  socket.close();
  await expect.poll(() => probed(child, "rooms")).toBe(0);
});

it("refuses a connection above the limit of one address, and keeps the other connections", async () => {
  const { port } = await listen("1");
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
  const { port, child } = await listen("1");
  await openAndClose(port, "10.0.0.1", NEW_CONNECTIONS_PER_MINUTE);

  expect((await dial(port, "10.0.0.1")).status).toBe(TOO_MANY);
  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);

  await probed(child, "nextMinute");
  expect((await dial(port, "10.0.0.1")).status).toBe(ACCEPTED);
});

it("does not count a refused connection as a new one", async () => {
  const { port } = await listen("1");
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
  const { port, child } = await listen("1");
  await Promise.all(Array.from({ length: CONNECTIONS }, () => open(port, "10.0.0.1")));

  await askAndReset(child, port, DROPS);

  expect(child.exitCode).toBeNull();
  expect((await dial(port, "10.0.0.2")).status).toBe(ACCEPTED);
});
