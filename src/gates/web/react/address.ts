import { useMemo, useSyncExternalStore } from "react";

import { parseLink, parseNamedViewLink, type AppLink } from "./sharelink";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    removeEventListener("hashchange", listener);
  };
}

/** The link in the address right now, which can be newer than the last render. A link in the hash comes first. */
export const currentLink = (): AppLink | null =>
  parseLink(location.hash) ?? parseNamedViewLink(location.pathname);

/** The link in the address. Null when the address holds none. */
export function useLink(): AppLink | null {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const path = useSyncExternalStore(subscribe, () => location.pathname);
  return useMemo(() => parseLink(hash) ?? parseNamedViewLink(path), [hash, path]);
}

/** The path of the app. The path of a named view link is a path of the app page too. */
export const appPath = (): string =>
  parseNamedViewLink(location.pathname) ? "/" : location.pathname;

/** The address of the app with no link, as the start of a link that the app builds. */
export const appAddress = (): string => location.origin + appPath();

/** Takes the link out of the address, without a load of the page. */
export function clearLink(): void {
  // A link in the hash goes alone, so the link in the path shows next.
  const path = location.hash ? location.pathname : appPath();
  history.replaceState(null, "", path + location.search);
  // `replaceState` fires no `hashchange`.
  for (const listener of listeners) listener();
}
