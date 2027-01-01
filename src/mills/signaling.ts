import type {
  SignalingConnectionProtocol,
  SignalingPeerProtocol,
  SignalingServiceProtocol,
} from "../pacts/signaling";

import { TooManyRequestsError } from "../pacts/common";
import {
  SIGNALING_CONNECTIONS_PER_ADDRESS,
  SIGNALING_MESSAGES_PER_MINUTE,
  SIGNALING_NEW_CONNECTIONS_PER_MINUTE,
  SIGNALING_ROOMS_PER_CONNECTION,
} from "../specs";
import { MinuteCount } from "./addresses";

// A room name is any string of the browser, and a browser may name a room with any JSON value
// when it leaves or publishes. Such a name finds no room.
type Rooms = Map<unknown, Set<SignalingPeerProtocol>>;

const PONG = JSON.stringify({ type: "pong" });
const MINUTE = 60_000;
const TOO_MANY_CONNECTIONS = "Too many connections from this network address.";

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
  readonly #joined = new Set<unknown>();
  readonly #closed: () => void;
  #messages = 0;
  #minuteEnd = 0;

  constructor(rooms: Rooms, peer: SignalingPeerProtocol, now: () => Date, closed: () => void) {
    this.#rooms = rooms;
    this.#peer = peer;
    this.#now = now;
    this.#closed = closed;
  }

  receive(message: string): void {
    if (this.#isOverLimit()) {
      this.#peer.refuse();
      return;
    }
    let sent: unknown;
    try {
      sent = JSON.parse(message);
    } catch {
      this.#peer.refuse();
      return;
    }
    // JSON that is no object is no message of the protocol, and neither is an unknown type.
    if (typeof sent !== "object" || sent === null) return;
    const type: unknown = Reflect.get(sent, "type");
    if (type === "ping") this.#peer.send(PONG);
    if (type === "publish") this.#publish(sent);
    if (type === "subscribe" || type === "unsubscribe") {
      const names: unknown = Reflect.get(sent, "topics");
      if (!names) return;
      if (!Array.isArray(names)) {
        this.#peer.refuse();
        return;
      }
      if (type === "subscribe") this.#join(names);
      else for (const name of names) this.#leave(name);
    }
  }

  leave(): void {
    for (const name of this.#joined) this.#leave(name);
    this.#closed();
  }

  /** Counts one message. True when the connection sent more than the limit in the minute that runs. */
  #isOverLimit(): boolean {
    const now = this.#now().getTime();
    if (now >= this.#minuteEnd) {
      this.#messages = 0;
      this.#minuteEnd = now + MINUTE;
    }
    this.#messages += 1;
    return this.#messages > SIGNALING_MESSAGES_PER_MINUTE;
  }

  #join(names: unknown[]): void {
    for (const name of names) {
      if (typeof name !== "string" || this.#joined.has(name)) continue;
      if (this.#joined.size >= SIGNALING_ROOMS_PER_CONNECTION) {
        this.#peer.refuse();
        return;
      }
      this.#joined.add(name);
      const room = this.#rooms.get(name) ?? new Set();
      this.#rooms.set(name, room.add(this.#peer));
    }
  }

  #leave(name: unknown): void {
    const room = this.#rooms.get(name);
    room?.delete(this.#peer);
    if (room?.size === 0) this.#rooms.delete(name);
    // A room that the connection left does not count toward the limit.
    this.#joined.delete(name);
  }

  /** Sends the message to every browser in its room, with the number of those browsers. */
  #publish(sent: object): void {
    const topic: unknown = Reflect.get(sent, "topic");
    const room = this.#rooms.get(topic);
    // The protocol passes on no message for a room with an empty name.
    if (!topic || !room) return;
    const message = JSON.stringify({ ...sent, clients: room.size });
    for (const peer of room) peer.send(message);
  }
}
