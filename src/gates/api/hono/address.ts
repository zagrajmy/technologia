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

/** How many groups of 16 bits name the network of an IPv6 address. A provider gives one client all the addresses of such a network. */
const NETWORK_GROUPS = 4;

/** The numbers of the groups in one side of `::`. A group written as an IPv4 address gives two. */
const groupsOf = (side: string): number[] =>
  side.split(":").flatMap((group) => {
    if (!group.includes(".")) return [Number.parseInt(group, 16)];
    const [first = 0, second = 0, third = 0, fourth = 0] = group.split(".").map(Number);
    return [first * 256 + second, third * 256 + fourth];
  });

/**
 * What a limit counts `address` by. All the IPv6 addresses of one network give one key, in any
 * spelling. An IPv4 address gives itself, also when it arrives written as an IPv6 address. Text
 * that is no IPv6 address comes back as written.
 */
export function limitKey(address: string): string {
  if (!isIPv6(address)) return address;
  const sides = address
    .replace(/%.*/, "")
    .split("::")
    .map((side) => (side === "" ? [] : groupsOf(side)));
  const zeros = Array<number>(8 - sides.flat().length).fill(0);
  const groups = sides.flatMap((side, index) => (index === 0 ? side : zeros.concat(side)));
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xff_ff) {
    return groups
      .slice(6)
      .flatMap((group) => [group >> 8, group & 255])
      .join(".");
  }
  const network = groups.slice(0, NETWORK_GROUPS).map((group) => group.toString(16));
  return `${network.join(":")}::/${NETWORK_GROUPS * 16}`;
}
