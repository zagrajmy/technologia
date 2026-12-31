import type { ShareTicketDTO } from "../../../pacts/workspace";

const PREFIX = "#join?";
const VIEW_PREFIX = "#view/";
/** The address that adds the example library to the device. */
export const DEMO_HASH = "#demo";

export function buildShareLink(base: string, ticket: ShareTicketDTO): string {
  return `${base}${PREFIX}${new URLSearchParams({ ...ticket })}`;
}

export function parseShareHash(hash: string): ShareTicketDTO | null {
  if (!hash.startsWith(PREFIX)) return null;
  const params = new URLSearchParams(hash.slice(PREFIX.length));
  const [lib, room, key] = [params.get("lib"), params.get("room"), params.get("key")];
  return lib && room && key ? { lib, room, key } : null;
}

export function buildViewLink(base: string, token: string): string {
  return `${base}${VIEW_PREFIX}${encodeURIComponent(token)}`;
}

/** The token of a view link. Null when the hash is not one, or holds a token that does not decode. */
export function parseViewHash(hash: string): string | null {
  if (!hash.startsWith(VIEW_PREFIX)) return null;
  try {
    return decodeURIComponent(hash.slice(VIEW_PREFIX.length)) || null;
  } catch {
    return null;
  }
}
