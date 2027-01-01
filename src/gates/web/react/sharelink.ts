import type { ShareTicketDTO } from "../../../pacts/workspace";

const PREFIX = "#join?";
const VIEW_LINK_PREFIX = "#view/";
/** Adds the example library to the device. */
const DEMO_HASH = "#demo";
/** The path of a view link that has a name: the nickname of the owner, then the name. */
const NAMED_VIEW_LINK = /^\/l\/([\da-z-]+)\/([\da-z-]+)\/?$/;

/** A view link, by its token or by the name that its owner gave it. */
export type ViewLink =
  | { kind: "viewLink"; token: string }
  | { kind: "namedViewLink"; nickname: string; name: string };

/** What the address asks the app to do. */
export type AppLink = { kind: "join"; ticket: ShareTicketDTO } | ViewLink | { kind: "demo" };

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

export function buildNamedViewLink(origin: string, nickname: string, name: string): string {
  return `${origin}/l/${nickname}/${name}`;
}

/** The view link that a path names. Null when the path is not one. */
export function parseNamedViewLink(pathname: string): ViewLink | null {
  const [, nickname, name] = NAMED_VIEW_LINK.exec(pathname.toLowerCase()) ?? [];
  return nickname && name ? { kind: "namedViewLink", nickname, name } : null;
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
