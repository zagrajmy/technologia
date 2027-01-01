import { createServer, type Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

import type { SignalingPeerProtocol, SignalingServiceProtocol } from "../../../pacts/signaling";

export interface SignalingOptions {
  /** The most bytes one message may take. */
  messageBytes: number;
}

/** The WebSocket close code for a connection that broke a rule. */
const REFUSED = 1008;
const PING_MS = 30_000;

/** The signaling server, which does not listen yet. It answers a plain request with `okay`. */
export function createSignaling(
  signaling: SignalingServiceProtocol,
  { messageBytes }: SignalingOptions,
): Server {
  const server = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end("okay");
  });
  // ws closes a connection that sends a larger message with code 1009.
  const sockets = new WebSocketServer({ server, maxPayload: messageBytes });

  sockets.on("connection", (socket) => {
    const peer: SignalingPeerProtocol = {
      send(message) {
        if (socket.readyState === WebSocket.OPEN) socket.send(message);
      },
      refuse: () => socket.close(REFUSED),
    };
    const connection = signaling.connect(peer);

    // A connection that did not answer the last ping is gone.
    let answered = true;
    const pings = setInterval(() => {
      if (answered) socket.ping();
      else socket.close();
      answered = false;
    }, PING_MS);
    socket.on("pong", () => {
      answered = true;
    });
    // ws reports a message above the size limit here, then closes the connection.
    // With no listener the report stops the server.
    socket.on("error", () => {});
    socket.on("close", () => {
      clearInterval(pings);
      connection.leave();
    });
    socket.on("message", (data) => {
      // ws still delivers messages while it closes a connection.
      if (socket.readyState !== WebSocket.OPEN) return;
      // A fault of the server must close one connection, not stop the server.
      try {
        connection.receive(data.toString());
      } catch (error) {
        console.error(error);
        socket.close(REFUSED);
      }
    });
  });

  return server;
}
