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
