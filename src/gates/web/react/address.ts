import { useMemo, useSyncExternalStore } from "react";

import { parseLink, type AppLink } from "./sharelink";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    removeEventListener("hashchange", listener);
  };
}

/** The link in the address. Null when the address holds none. */
export function useLink(): AppLink | null {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return useMemo(() => parseLink(hash), [hash]);
}

/** The link in the address right now, which can be newer than the last render. */
export const currentLink = (): AppLink | null => parseLink(location.hash);

/** Takes the link out of the address, without a load of the page. */
export function clearLink(): void {
  history.replaceState(null, "", location.pathname + location.search);
  // `replaceState` fires no `hashchange`.
  for (const listener of listeners) listener();
}
