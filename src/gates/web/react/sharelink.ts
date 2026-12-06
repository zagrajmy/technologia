import type { ShareTicketDTO } from "../../../pacts";

const PREFIX = "#join?";

export function buildShareLink(base: string, ticket: ShareTicketDTO): string {
  return `${base}${PREFIX}${new URLSearchParams({ ...ticket })}`;
}

export function parseShareHash(hash: string): ShareTicketDTO | null {
  if (!hash.startsWith(PREFIX)) return null;
  const params = new URLSearchParams(hash.slice(PREFIX.length));
  const [lib, room, key] = [params.get("lib"), params.get("room"), params.get("key")];
  return lib && room && key ? { lib, room, key } : null;
}
