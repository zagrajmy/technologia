import { RefusalError } from "./common";

/** A message that the signaling server cannot read. */
export class UnreadableMessageError extends RefusalError {}

/** One browser that holds a connection to the signaling server, as the rules see it. */
export interface SignalingPeerProtocol {
  send(message: string): void;
}

/** The connection of one browser. */
export interface SignalingConnectionProtocol {
  /**
   * Handles one message that the browser sent. Raises `UnreadableMessageError` for a message that
   * it cannot read, and `TooManyRequestsError` above the limit of messages or rooms. The caller
   * then closes the connection.
   */
  receive(message: string): void;
  /** Takes the browser out of every room that it joined, and ends the connection. Call it once. */
  leave(): void;
}

export interface SignalingServiceProtocol {
  /**
   * Counts one try of `address` to connect. Raises `TooManyRequestsError` when the address is at a
   * limit. A try that the limit of open connections refuses does not count.
   */
  admit(address: string): void;
  /** Takes the connection of a browser that `admit` let in. It is open until `leave`. */
  connect(address: string, peer: SignalingPeerProtocol): SignalingConnectionProtocol;
}
