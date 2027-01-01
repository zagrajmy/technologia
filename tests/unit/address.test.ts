import { describe, expect, it } from "vitest";

import { clientAddress, clientKey, limitKey, proxyHops } from "../../src/gates/api/address";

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

describe("limitKey", () => {
  it("is the IPv4 address as written", () => {
    expect(limitKey("203.0.113.1")).toBe("203.0.113.1");
  });

  it("is the same for two IPv6 addresses of one network", () => {
    expect(limitKey("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(limitKey("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
  });

  it("differs for two IPv6 networks", () => {
    expect(limitKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(limitKey("2001:db8:1:2:3::")).toBe("2001:db8:1:2::/64");
  });

  it("is the same for two spellings of one IPv6 address", () => {
    expect(limitKey("2001:db8::1")).toBe("2001:db8::/64");
    expect(limitKey("2001:0DB8:0:0:0:0:0:1")).toBe("2001:db8::/64");
    expect(limitKey("::1")).toBe("::/64");
    expect(limitKey("::")).toBe("::/64");
    expect(limitKey("2001:db8:1:2:3:4:5::")).toBe("2001:db8:1:2::/64");
    expect(limitKey("::2:3:4:5:6:7:8")).toBe("0:2:3:4::/64");
  });

  it("is the IPv4 address for one written as an IPv6 address", () => {
    expect(limitKey("::ffff:203.0.113.1")).toBe("203.0.113.1");
    expect(limitKey("::FFFF:cb00:7101")).toBe("203.0.113.1");
    expect(limitKey("::ffff:198.51.100.7")).toBe("198.51.100.7");
    expect(limitKey("0:0:0:0:0:ffff:203.0.113.1")).toBe("203.0.113.1");
  });

  it("is the network for an IPv6 address that only ends like an IPv4 one", () => {
    expect(limitKey("2001:db8:1:2::203.0.113.1")).toBe("2001:db8:1:2::/64");
    expect(limitKey("1::ffff:203.0.113.1")).toBe("1::/64");
    expect(limitKey("0:1:0:0:0:ffff:cb00:7101")).toBe("0:1::/64");
    expect(limitKey("::1:ffff:cb00:7101")).toBe("::/64");
    expect(limitKey("::fffe:cb00:7101")).toBe("::/64");
  });

  it("leaves out the zone of an IPv6 address", () => {
    expect(limitKey("fe80::1%eth0")).toBe("fe80::/64");
    expect(limitKey("::ffff:198.51.100.7%eth0")).toBe("198.51.100.7");
  });

  it("is the text as written when it is no address", () => {
    expect(limitKey("")).toBe("");
    expect(limitKey("unknown")).toBe("unknown");
    expect(limitKey("2001:db8::1::2")).toBe("2001:db8::1::2");
  });
});

describe("clientKey", () => {
  it("is the network of the IPv6 address that the proxy heard from", () => {
    expect(clientKey("10.0.0.1", "192.0.2.9, 2001:db8:1:2:3:4:5:6", 1)).toBe("2001:db8:1:2::/64");
  });

  it("is empty for a connection with no address", () => {
    expect(clientKey(undefined, undefined, 0)).toBe("");
  });
});

describe("proxyHops", () => {
  it("is none when the setting is unset or empty", () => {
    expect(proxyHops(undefined)).toBe(0);
    expect(proxyHops("")).toBe(0);
  });

  it("is the number in the setting", () => {
    expect(proxyHops("2")).toBe(2);
  });

  it.each(["-1", "1.5", "x"])("raises on %s", (value) => {
    expect(() => proxyHops(value)).toThrow("PROXY_HOPS is not a count of proxies.");
  });
});
