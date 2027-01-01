import { TooManyRequestsError } from "../pacts/common";
import {
  UnreadableMessageError,
  type SignalingConnectionProtocol,
  type SignalingPeerProtocol,
  type SignalingServiceProtocol,
} from "../pacts/signaling";
import {
  SIGNALING_CONNECTIONS_PER_ADDRESS,
  SIGNALING_MESSAGES_PER_MINUTE,
  SIGNALING_NEW_CONNECTIONS_PER_MINUTE,
  SIGNALING_ROOMS_PER_CONNECTION,
} from "../specs";
import { MinuteCount } from "./addresses";

type Rooms = Map<string, Set<SignalingPeerProtocol>>;

const PONG = JSON.stringify({ type: "pong" });
const TOO_MANY_CONNECTIONS = "Too many connections from this network address.";
const TOO_MANY_MESSAGES = "Too many messages from this connection.";
const TOO_MANY_ROOMS = "Too many rooms for this connection.";
const UNREADABLE = "Unreadable signaling message.";

/** The room names in a message. A falsy `topics` names none, and a name that is no string is left out. */
function topicsOf(sent: object): string[] {
  const names: unknown = Reflect.get(sent, "topics");
  if (!names) return [];
  if (!Array.isArray(names)) throw new UnreadableMessageError(UNREADABLE);
  return names.filter((name) => typeof name === "string");
}

/**
 * Passes the messages of the y-webrtc signaling protocol between the browsers of a room. It keeps
 * the rooms in memory only, and a room only while a browser is in it. It limits the connections of
 * each network address.
 */
export class SignalingService implements SignalingServiceProtocol {
  readonly #rooms: Rooms = new Map();
  readonly #now: () => Date;
  /** The number of open connections of each address that has one. */
  readonly #open = new Map<string, number>();
  readonly #newConnections = new MinuteCount(
    SIGNALING_NEW_CONNECTIONS_PER_MINUTE,
    TOO_MANY_CONNECTIONS,
  );

  constructor(now: () => Date = () => new Date()) {
    this.#now = now;
  }

  admit(address: string): void {
    if (this.#openOf(address) >= SIGNALING_CONNECTIONS_PER_ADDRESS) {
      throw new TooManyRequestsError(TOO_MANY_CONNECTIONS);
    }
    this.#newConnections.count(address, this.#now());
  }

  connect(address: string, peer: SignalingPeerProtocol): SignalingConnectionProtocol {
    this.#open.set(address, this.#openOf(address) + 1);
    return new SignalingConnection(this.#rooms, peer, this.#now, () => this.#close(address));
  }

  #openOf(address: string): number {
    return this.#open.get(address) ?? 0;
  }

  #close(address: string): void {
    const open = this.#openOf(address) - 1;
    if (open > 0) this.#open.set(address, open);
    else this.#open.delete(address);
  }
}

class SignalingConnection implements SignalingConnectionProtocol {
  readonly #rooms: Rooms;
  readonly #peer: SignalingPeerProtocol;
  readonly #now: () => Date;
  readonly #joined = new Set<string>();
  readonly #closed: () => void;
  readonly #messages = new MinuteCount(SIGNALING_MESSAGES_PER_MINUTE, TOO_MANY_MESSAGES);

  constructor(rooms: Rooms, peer: SignalingPeerProtocol, now: () => Date, closed: () => void) {
    this.#rooms = rooms;
    this.#peer = peer;
    this.#now = now;
    this.#closed = closed;
  }

  receive(message: string): void {
    // The count belongs to this connection alone, so one key serves.
    this.#messages.count("", this.#now());
    let sent: unknown;
    try {
      sent = JSON.parse(message);
    } catch {
      throw new UnreadableMessageError(UNREADABLE);
    }
    // JSON that is no object is no message of the protocol, and neither is an unknown type.
    if (typeof sent !== "object" || sent === null) return;
    const type: unknown = Reflect.get(sent, "type");
    switch (type) {
      case "ping":
        this.#peer.send(PONG);
        break;
      case "publish":
        this.#publish(sent);
        break;
      case "subscribe":
        this.#join(topicsOf(sent));
        break;
      case "unsubscribe":
        for (const name of topicsOf(sent)) this.#leave(name);
        break;
    }
  }

  leave(): void {
    for (const name of this.#joined) this.#leave(name);
    this.#closed();
  }

  #join(names: string[]): void {
    for (const name of names) {
      if (this.#joined.has(name)) continue;
      if (this.#joined.size >= SIGNALING_ROOMS_PER_CONNECTION) {
        throw new TooManyRequestsError(TOO_MANY_ROOMS);
      }
      this.#joined.add(name);
      const room = this.#rooms.get(name) ?? new Set();
      this.#rooms.set(name, room.add(this.#peer));
    }
  }

  #leave(name: string): void {
    const room = this.#rooms.get(name);
    room?.delete(this.#peer);
    if (room?.size === 0) this.#rooms.delete(name);
    // A room that the connection left does not count toward the limit.
    this.#joined.delete(name);
  }

  /** Sends the message to every browser in its room, with the number of those browsers. */
  #publish(sent: object): void {
    const topic: unknown = Reflect.get(sent, "topic");
    // The protocol passes on no message for a room with an empty name.
    if (typeof topic !== "string" || topic === "") return;
    const room = this.#rooms.get(topic);
    if (!room) return;
    const message = JSON.stringify({ ...sent, clients: room.size });
    for (const peer of room) peer.send(message);
  }
}
