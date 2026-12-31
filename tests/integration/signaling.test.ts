import { spawn } from "node:child_process";
import { once } from "node:events";
import { env, execPath } from "node:process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const server = fileURLToPath(new URL("../../node_modules/y-webrtc/bin/server.js", import.meta.url));

// Loaded before the server, it sends the bound address to the test.
const probe = `data:text/javascript,
  import { Server } from "node:net";
  const { listen } = Server.prototype;
  Server.prototype.listen = function (...args) {
    this.once("listening", () => process.send(this.address()));
    return listen.apply(this, args);
  };`;

it("keeps the signaling server on this machine when HOST is not set", async () => {
  const child = spawn(execPath, ["--import", probe, server], {
    // Port "0" takes a free port.
    env: { ...env, HOST: undefined, PORT: "0" },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  try {
    const [address] = await once(child, "message");
    expect(address).toMatchObject({ address: "127.0.0.1" });
  } finally {
    child.kill();
  }
});
