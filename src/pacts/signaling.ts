/** One browser that holds a connection to the signaling server, as the rules see it. */
export interface SignalingPeerProtocol {
  send(message: string): void;
  /** Closes the connection of a browser that broke a rule. */
  refuse(): void;
}

/** The connection of one browser. */
export interface SignalingConnectionProtocol {
  /** Handles one message that the browser sent. */
  receive(message: string): void;
  /** Takes the browser out of every room that it joined. */
  leave(): void;
}

export interface SignalingServiceProtocol {
  connect(peer: SignalingPeerProtocol): SignalingConnectionProtocol;
}
