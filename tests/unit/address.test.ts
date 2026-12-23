import { describe, expect, it } from "vitest";

import { clientAddress } from "../../src/gates/api/hono/address";

describe("clientAddress", () => {
  it("is the address of the connection when no proxy stands in front", () => {
    expect(clientAddress("198.51.100.7", "203.0.113.1", 0)).toBe("198.51.100.7");
  });

  it("is the address the last proxy heard from", () => {
    expect(clientAddress("10.0.0.1", "203.0.113.1", 1)).toBe("203.0.113.1");
    expect(clientAddress("10.0.0.1", "192.0.2.9, 203.0.113.1", 1)).toBe("203.0.113.1");
  });

  it("skips the address of each proxy behind the first", () => {
    expect(clientAddress("10.0.0.1", "192.0.2.9,  203.0.113.1 , 10.0.0.2", 2)).toBe("203.0.113.1");
  });

  it("is the address of the connection when a proxy named no address", () => {
    expect(clientAddress("10.0.0.1", undefined, 1)).toBe("10.0.0.1");
    expect(clientAddress("10.0.0.1", "203.0.113.1", 2)).toBe("10.0.0.1");
  });
});
