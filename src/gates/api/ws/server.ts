import { createServer, type IncomingMessage, type Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

import type { SignalingPeerProtocol, SignalingServiceProtocol } from "../../../pacts/signaling";

import { TooManyRequestsError } from "../../../pacts/common";
import { clientAddress, limitKey } from "../address";

export interface SignalingOptions {
  /** The most bytes one message may take. */
  messageBytes: number;
  /** How many proxies stand in front of the server. */
  hops: number;
}

/** The WebSocket close code for a connection that broke a rule. */
const REFUSED = 1008;
const PING_MS = 30_000;
const TOO_MANY = "HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";

/** What the limits count the browser by, behind the proxies of the site. */
const limitKeyOf = (request: IncomingMessage, hops: number): string =>
  limitKey(
    clientAddress(
      request.socket.remoteAddress ?? "",
      request.headers["x-forwarded-for"]?.toString(),
      hops,
    ),
  );

/** The signaling server, which does not listen yet. It answers a plain request with `okay`. */
export function createSignaling(
  signaling: SignalingServiceProtocol,
  { messageBytes, hops }: SignalingOptions,
): Server {
  const server = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end("okay");
  });
  // ws closes a connection that sends a larger message with code 1009.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: messageBytes });

  function serve(socket: WebSocket, address: string): void {
    const peer: SignalingPeerProtocol = {
      send(message) {
        if (socket.readyState === WebSocket.OPEN) socket.send(message);
      },
      refuse: () => socket.close(REFUSED),
    };
    const connection = signaling.connect(address, peer);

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
  }

  server.on("upgrade", (request, socket, head) => {
    const address = limitKeyOf(request, hops);
    try {
      signaling.admit(address);
    } catch (error) {
      if (!(error instanceof TooManyRequestsError)) throw error;
      // A browser waits longer before each new try when the WebSocket did not open. After one that
      // opened and then closed, it tries again at once.
      // A write fails when the visitor resets the connection first. With no listener that error
      // stops the server.
      socket.on("error", () => {});
      socket.once("finish", () => socket.destroy());
      socket.end(TOO_MANY);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (opened) => serve(opened, address));
  });

  return server;
}
