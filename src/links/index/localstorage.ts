import * as z from "zod";

import type { Id } from "../../pacts/library";
import type { LibraryIndexProtocol, LibraryRefDTO } from "../../pacts/workspace";

const LIBRARIES_KEY = "technologia:libraries";
const CURRENT_KEY = "technologia:current-library";

const librariesSchema = z.array(
  z.object({ id: z.string(), name: z.string(), revision: z.string().optional() }),
);
// Version 0.1.0 stored `{ libraries, currentId }` under the list key.
const storedSchema = z.union([
  librariesSchema.transform((libraries) => ({ libraries, currentId: null })),
  z
    .object({ libraries: librariesSchema, currentId: z.string().nullish() })
    .transform((old) => ({ libraries: old.libraries, currentId: old.currentId ?? null })),
]);

export class LocalStorageLibraryIndex implements LibraryIndexProtocol {
  libraries(): LibraryRefDTO[] | null {
    return this.#stored()?.libraries ?? null;
  }

  #stored(): { libraries: LibraryRefDTO[]; currentId: Id | null } | null {
    try {
      return storedSchema.parse(JSON.parse(localStorage.getItem(LIBRARIES_KEY) ?? ""));
    } catch {
      return null;
    }
  }

  saveLibraries(libraries: LibraryRefDTO[]): void {
    localStorage.setItem(LIBRARIES_KEY, JSON.stringify(libraries));
  }

  currentId(): Id | null {
    return localStorage.getItem(CURRENT_KEY) ?? this.#stored()?.currentId ?? null;
  }

  saveCurrentId(id: Id): void {
    localStorage.setItem(CURRENT_KEY, id);
  }

  subscribe(listener: () => void): () => void {
    // The browser sends `storage` only to the other tabs of the site.
    const onStorage = (event: StorageEvent) => {
      if (event.key === LIBRARIES_KEY) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }
}
