import {
  convertIPv4BinaryToString,
  convertIPv4MappedIPv6ToIPv4,
  convertIPv6BinaryToString,
  convertIPv6ToBinary,
  isIPv4MappedIPv6,
} from "hono/utils/ipaddr";
import { isIPv6 } from "node:net";

/**
 * The address of the browser, as the save service sees it behind `hops` proxies.
 * Each proxy adds the address it heard from to the end of `forwarded`, so the
 * entry `hops` from the end is the first one that no client could write.
 */
export function clientAddress(socket: string, forwarded: string | undefined, hops: number): string {
  if (hops === 0) return socket;
  const heard = (forwarded ?? "").split(",").map((address) => address.trim());
  return heard.at(-hops) || socket;
}

/**
 * What a limit counts `address` by. All the IPv6 addresses of one network give one key, in any
 * spelling. An IPv4 address gives itself, also when it arrives written as an IPv6 address. Text
 * that is no IPv6 address comes back as written.
 */
export function limitKey(address: string): string {
  if (!isIPv6(address)) return address;
  // Hono throws on a zone that is not link-local.
  const binary = convertIPv6ToBinary(address.replace(/%.*/, ""));
  if (isIPv4MappedIPv6(binary)) {
    return convertIPv4BinaryToString(convertIPv4MappedIPv6ToIPv4(binary));
  }
  // A provider gives one client all the addresses that share their first 64 bits.
  return `${convertIPv6BinaryToString((binary >> 64n) << 64n)}/64`;
}
