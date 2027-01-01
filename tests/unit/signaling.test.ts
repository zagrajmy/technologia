import { expect, it, vi } from "vitest";

import { SignalingService } from "../../src/mills/signaling";
import { TooManyRequestsError } from "../../src/pacts/common";
import {
  UnreadableMessageError,
  type SignalingConnectionProtocol,
} from "../../src/pacts/signaling";
import {
  SIGNALING_CONNECTIONS_PER_ADDRESS,
  SIGNALING_MESSAGES_PER_MINUTE,
  SIGNALING_NEW_CONNECTIONS_PER_MINUTE,
  SIGNALING_ROOMS_PER_CONNECTION,
} from "../../src/specs";

const PING = '{"type":"ping"}';
const PONG = '{"type":"pong"}';

interface Browser {
  connection: SignalingConnectionProtocol;
  received: string[];
}

function setup() {
  const clock = { now: new Date("2027-01-01T12:00:00Z") };
  const service = new SignalingService(() => clock.now);
  const connect = (): Browser => {
    const browser: Browser = {
      received: [],
      connection: service.connect("192.0.2.1", {
        send: (message) => browser.received.push(message),
      }),
    };
    return browser;
  };
  return { clock, connect, service };
}

const names = (count: number, first = 0): string[] =>
  Array.from({ length: count }, (_, index) => `room-${first + index}`);
const subscribe = (...topics: unknown[]): string => JSON.stringify({ type: "subscribe", topics });
const unsubscribe = (...topics: unknown[]): string =>
  JSON.stringify({ type: "unsubscribe", topics });
const publish = (topic: unknown, data = "hello"): string =>
  JSON.stringify({ type: "publish", topic, data });

it("answers a ping with a pong", () => {
  const { connect } = setup();
  const browser = connect();

  browser.connection.receive(PING);

  expect(browser.received).toEqual([PONG]);
});

it("passes on only a message that asks for it", () => {
  const { connect } = setup();
  const browser = connect();
  browser.connection.receive(subscribe("room-0"));

  browser.connection.receive('{"type":"ping","topic":"room-0"}');

  expect(browser.received).toEqual([PONG]);
});

it("passes a published message to every browser in the room, with the number of them", () => {
  const { connect } = setup();
  const [first, second, other, sender] = [connect(), connect(), connect(), connect()];
  first.connection.receive(subscribe("room-0"));
  second.connection.receive(subscribe("room-0"));
  other.connection.receive(subscribe("room-1"));

  sender.connection.receive(publish("room-0"));

  const passed = '{"type":"publish","topic":"room-0","data":"hello","clients":2}';
  expect(first.received).toEqual([passed]);
  expect(second.received).toEqual([passed]);
  expect(other.received).toEqual([]);
  expect(sender.received).toEqual([]);
});

it("writes the number of browsers over the one that the sender gave", () => {
  const { connect } = setup();
  const browser = connect();
  browser.connection.receive(subscribe("room-0"));

  browser.connection.receive('{"type":"publish","clients":9,"topic":"room-0"}');

  expect(browser.received).toEqual(['{"type":"publish","clients":1,"topic":"room-0"}']);
});

it("passes on no message for a room with an empty name", () => {
  const { connect } = setup();
  const browser = connect();
  browser.connection.receive(subscribe(""));

  browser.connection.receive(publish(""));

  expect(browser.received).toEqual([]);
});

it.each(["not json", '{"type":"subscribe","topics":5}', '{"type":"unsubscribe","topics":5}'])(
  "refuses a connection that sends %s",
  (message) => {
    const { connect } = setup();
    const browser = connect();

    const receive = () => browser.connection.receive(message);

    expect(receive).toThrow(UnreadableMessageError);
    expect(receive).toThrow("Unreadable signaling message.");
    expect(browser.received).toEqual([]);
  },
);

it.each([
  "null",
  "5",
  '"ping"',
  '{"type":"other"}',
  '{"type":"subscribe"}',
  '{"type":"unsubscribe"}',
  '{"type":"other","topics":5}',
])("does nothing with %s", (message) => {
  const { connect } = setup();
  const browser = connect();

  browser.connection.receive(message);

  expect(browser.received).toEqual([]);
});

it("joins no room whose name is not a string", () => {
  const { connect } = setup();
  const browser = connect();

  browser.connection.receive(subscribe(5, "room-0"));
  browser.connection.receive(publish(5));
  browser.connection.receive(publish("room-0"));

  expect(browser.received).toHaveLength(1);
});

it("does not count a name that is not a string toward the room limit", () => {
  const { connect } = setup();
  const browser = connect();
  const numbers = Array.from({ length: SIGNALING_ROOMS_PER_CONNECTION }, (_, index) => index);

  browser.connection.receive(subscribe(...numbers, "room-0"));
  browser.connection.receive(publish("room-0"));

  expect(browser.received).toHaveLength(1);
});

it("refuses a connection that asks for more rooms than the limit, and keeps it in the rooms before", () => {
  const { connect } = setup();
  const browser = connect();

  browser.connection.receive(subscribe(...names(SIGNALING_ROOMS_PER_CONNECTION)));
  browser.connection.receive(subscribe(...names(SIGNALING_ROOMS_PER_CONNECTION)));

  expect(() =>
    browser.connection.receive(subscribe(...names(2, SIGNALING_ROOMS_PER_CONNECTION))),
  ).toThrow(new TooManyRequestsError("Too many rooms for this connection."));
  browser.connection.receive(publish(`room-${SIGNALING_ROOMS_PER_CONNECTION - 1}`));
  browser.connection.receive(publish(`room-${SIGNALING_ROOMS_PER_CONNECTION}`));
  browser.connection.receive(publish(`room-${SIGNALING_ROOMS_PER_CONNECTION + 1}`));
  expect(browser.received).toHaveLength(1);
});

it("takes no room for a message that names none", () => {
  const { connect } = setup();
  const browser = connect();
  browser.connection.receive(subscribe(...names(SIGNALING_ROOMS_PER_CONNECTION)));

  browser.connection.receive('{"type":"subscribe"}');
  browser.connection.receive('{"type":"unsubscribe"}');

  browser.connection.receive(publish("room-0"));
  expect(browser.received).toHaveLength(1);
});

it("does not count a room that the connection left", () => {
  const { connect } = setup();
  const browser = connect();
  browser.connection.receive(subscribe(...names(SIGNALING_ROOMS_PER_CONNECTION)));

  browser.connection.receive(unsubscribe("room-0", "never-joined"));
  browser.connection.receive(subscribe("later"));

  browser.connection.receive(publish("room-0"));
  expect(browser.received).toEqual([]);
  browser.connection.receive(publish("later"));
  expect(browser.received).toHaveLength(1);
});

it("keeps the other browsers in a room that one browser leaves", () => {
  const { connect } = setup();
  const [stays, leaves, outside] = [connect(), connect(), connect()];
  stays.connection.receive(subscribe("room-0"));
  leaves.connection.receive(subscribe("room-0"));

  leaves.connection.receive(unsubscribe("room-0"));
  outside.connection.receive(unsubscribe("room-0"));
  stays.connection.receive(publish("room-0"));

  expect(stays.received).toEqual([expect.stringContaining('"clients":1')]);
  expect(leaves.received).toEqual([]);
});

it("takes a connection that ends out of every room", () => {
  const { connect } = setup();
  const [ends, stays] = [connect(), connect()];
  ends.connection.receive(subscribe("room-0", "room-1"));
  stays.connection.receive(subscribe("room-0", "room-1"));

  ends.connection.leave();
  stays.connection.receive(publish("room-0"));
  stays.connection.receive(publish("room-1"));

  expect(ends.received).toEqual([]);
  expect(stays.received).toEqual([
    expect.stringContaining('"clients":1'),
    expect.stringContaining('"clients":1'),
  ]);
});

it("forgets a room that has no connection", () => {
  const forgotten = vi.spyOn(Map.prototype, "delete");
  try {
    const { connect } = setup();
    const [first, second] = [connect(), connect()];
    first.connection.receive(subscribe("room-0", "room-1"));
    second.connection.receive(subscribe("room-0"));

    first.connection.receive(unsubscribe("room-0"));
    expect(forgotten.mock.calls).toEqual([]);
    second.connection.receive(unsubscribe("room-0"));
    expect(forgotten.mock.calls).toEqual([["room-0"]]);
    first.connection.leave();
    expect(forgotten.mock.calls).toEqual([["room-0"], ["room-1"]]);
  } finally {
    forgotten.mockRestore();
  }
});

it("forgets an address that has no open connection", () => {
  const forgotten = vi.spyOn(Map.prototype, "delete");
  try {
    const { connect } = setup();
    const [first, second] = [connect(), connect()];

    first.connection.leave();
    expect(forgotten.mock.calls).toEqual([]);
    second.connection.leave();
    expect(forgotten.mock.calls).toEqual([["192.0.2.1"]]);
  } finally {
    forgotten.mockRestore();
  }
});

it("refuses a connection that sends more messages in a minute than the limit, and no other", () => {
  const { connect } = setup();
  const [sender, other] = [connect(), connect()];

  for (let sent = 0; sent < SIGNALING_MESSAGES_PER_MINUTE; sent += 1) {
    sender.connection.receive(PING);
  }

  expect(() => sender.connection.receive(PING)).toThrow(
    new TooManyRequestsError("Too many messages from this connection."),
  );
  other.connection.receive(PING);
  expect(sender.received).toHaveLength(SIGNALING_MESSAGES_PER_MINUTE);
  expect(other.received).toEqual([PONG]);
});

it("starts the count of messages again when the minute ends, and not before", () => {
  const { connect, clock } = setup();
  const browser = connect();
  const fill = () => {
    for (let sent = 0; sent < SIGNALING_MESSAGES_PER_MINUTE; sent += 1) {
      browser.connection.receive(PING);
    }
  };
  fill();

  clock.now = new Date("2027-01-01T12:01:00Z");
  fill();
  clock.now = new Date("2027-01-01T12:01:59.999Z");

  expect(() => browser.connection.receive(PING)).toThrow(TooManyRequestsError);
});

it("reads the clock of this machine when it gets none", () => {
  const browser: string[] = [];
  const connection = new SignalingService().connect("192.0.2.1", {
    send: (message) => browser.push(message),
  });

  connection.receive(PING);

  expect(browser).toEqual([PONG]);
});

it("admits an address again only when one of its open connections ends", () => {
  const { service } = setup();
  const silent = { send: () => {} };
  const held = Array.from({ length: SIGNALING_CONNECTIONS_PER_ADDRESS }, () => {
    service.admit("198.51.100.1");
    return service.connect("198.51.100.1", silent);
  });
  const full = () => service.admit("198.51.100.1");

  expect(full).toThrow(TooManyRequestsError);
  expect(full).toThrow("Too many connections from this network address.");
  expect(() => service.admit("198.51.100.2")).not.toThrow();
  held[0]?.leave();
  expect(full).not.toThrow();
  service.connect("198.51.100.1", silent);
  expect(full).toThrow(TooManyRequestsError);
});

it("limits the tries of one address in a minute", () => {
  const { service, clock } = setup();
  for (let tried = 0; tried < SIGNALING_NEW_CONNECTIONS_PER_MINUTE; tried += 1) {
    service.admit("198.51.100.1");
  }

  expect(() => service.admit("198.51.100.1")).toThrow(
    "Too many connections from this network address.",
  );
  expect(() => service.admit("198.51.100.2")).not.toThrow();
  clock.now = new Date("2027-01-01T12:01:00Z");
  expect(() => service.admit("198.51.100.1")).not.toThrow();
});

it("does not count a try that the open connections refuse", () => {
  const { service } = setup();
  const silent = { send: () => {} };
  const held = Array.from({ length: SIGNALING_CONNECTIONS_PER_ADDRESS }, () =>
    service.connect("198.51.100.1", silent),
  );
  for (let tried = 0; tried < SIGNALING_NEW_CONNECTIONS_PER_MINUTE; tried += 1) {
    expect(() => service.admit("198.51.100.1")).toThrow(TooManyRequestsError);
  }

  held[0]?.leave();

  expect(() => service.admit("198.51.100.1")).not.toThrow();
});

it("admits the whole limit again after every connection of an address ended", () => {
  const { service } = setup();
  const silent = { send: () => {} };
  const fill = () =>
    Array.from({ length: SIGNALING_CONNECTIONS_PER_ADDRESS }, () =>
      service.connect("198.51.100.1", silent),
    );

  for (const connection of fill()) connection.leave();
  fill();

  expect(() => service.admit("198.51.100.1")).toThrow(TooManyRequestsError);
});
