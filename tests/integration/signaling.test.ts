import type { ChildProcess } from "node:child_process";

import { spawn } from "node:child_process";
import { once } from "node:events";
import { env, execPath } from "node:process";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";
import * as z from "zod";

const server = fileURLToPath(new URL("../../node_modules/y-webrtc/bin/server.js", import.meta.url));

// Loaded before the server, it sends the bound address to the test.
const probe = `data:text/javascript,
  import { Server } from "node:net";
  const { listen } = Server.prototype;
  Server.prototype.listen = function (...args) {
    this.once("listening", () => process.send(this.address()));
    return listen.apply(this, args);
  };`;

const MESSAGE_BYTES = 64 * 1024;
const ROOMS = 32;
const MESSAGES_PER_MINUTE = 300;

const TOO_LARGE = 1009;
const REFUSED = 1008;

const bound = z.object({ address: z.string(), port: z.number() });
const closed = z.object({ code: z.number() });
const servers: ChildProcess[] = [];

afterEach(() => {
  for (const child of servers.splice(0)) child.kill();
});

async function listen(): Promise<z.infer<typeof bound>> {
  const child = spawn(execPath, ["--import", probe, server], {
    // Port "0" takes a free port.
    env: { ...env, HOST: undefined, PORT: "0" },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  servers.push(child);
  const [address] = await once(child, "message");
  return bound.parse(address);
}

async function connect(port: number): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  await once(socket, "open");
  return socket;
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

it.each(["not json", '{"type":"subscribe","topics":5}'])(
  "closes a connection that sends %s, and serves the next one",
  async (message) => {
    const { port } = await listen();
    const sender = await connect(port);

    sender.send(message);

    expect(await closeCode(sender)).toBe(REFUSED);
    await answered(await connect(port));
  },
);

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
