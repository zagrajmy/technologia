import { expect, it } from "vitest";

import { MinuteCount } from "../../src/mills/addresses";
import { TooManyRequestsError } from "../../src/pacts/common";

const REFUSAL = new TooManyRequestsError("Wait.");
const START = new Date("2026-12-27T12:00:00Z");
const LAST = new Date("2026-12-27T12:00:59.999Z");
const NEXT = new Date("2026-12-27T12:01:00Z");

it("refuses the request of an address that is over the limit, and no other address", () => {
  const counter = new MinuteCount(2, "Wait.");
  counter.count("203.0.113.1", START);
  counter.count("203.0.113.1", START);

  expect(() => counter.count("203.0.113.1", LAST)).toThrow(REFUSAL);
  expect(() => counter.count("203.0.113.2", LAST)).not.toThrow();
});

it("applies the limit again when the minute ends", () => {
  const counter = new MinuteCount(1, "Wait.");
  counter.count("203.0.113.1", START);
  expect(() => counter.count("203.0.113.1", LAST)).toThrow(REFUSAL);

  expect(() => counter.count("203.0.113.1", NEXT)).not.toThrow();
  expect(() => counter.count("203.0.113.1", NEXT)).toThrow(REFUSAL);
});
