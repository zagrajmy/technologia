import type { ShareTicketDTO } from "../../../pacts/workspace";

const PREFIX = "#join?";
const VIEW_LINK_PREFIX = "#view/";
/** Adds the example library to the device. */
const DEMO_HASH = "#demo";

/** What the hash of the address asks the app to do. */
export type AppLink =
  | { kind: "join"; ticket: ShareTicketDTO }
  | { kind: "viewLink"; token: string }
  | { kind: "demo" };

export function buildShareLink(base: string, ticket: ShareTicketDTO): string {
  return `${base}${PREFIX}${new URLSearchParams({ ...ticket })}`;
}

function parseShareHash(hash: string): ShareTicketDTO | null {
  if (!hash.startsWith(PREFIX)) return null;
  const params = new URLSearchParams(hash.slice(PREFIX.length));
  const [lib, room, key] = [params.get("lib"), params.get("room"), params.get("key")];
  return lib && room && key ? { lib, room, key } : null;
}

export function buildViewLink(base: string, token: string): string {
  return `${base}${VIEW_LINK_PREFIX}${encodeURIComponent(token)}`;
}

/** The token of a view link. Null when the hash is not one, or holds a token that does not decode. */
function parseViewLinkHash(hash: string): string | null {
  if (!hash.startsWith(VIEW_LINK_PREFIX)) return null;
  try {
    return decodeURIComponent(hash.slice(VIEW_LINK_PREFIX.length)) || null;
  } catch {
    return null;
  }
}

/** Null when the hash is no link of the app, or a malformed one. */
export function parseLink(hash: string): AppLink | null {
  if (hash === DEMO_HASH) return { kind: "demo" };
  const ticket = parseShareHash(hash);
  if (ticket) return { kind: "join", ticket };
  const token = parseViewLinkHash(hash);
  return token === null ? null : { kind: "viewLink", token };
}
