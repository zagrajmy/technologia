import * as z from "zod";

import type { Id, LibraryIndexProtocol, LibraryRefDTO } from "../../pacts";

const LIBRARIES_KEY = "technologia:libraries";
const CURRENT_KEY = "technologia:current-library";

const librariesSchema = z.array(z.object({ id: z.string(), name: z.string() }));
// Version 0.1.0 stored `{ libraries, currentId }` under the list key.
const storedSchema = z.union([
  librariesSchema,
  z.object({ libraries: librariesSchema }).transform((old) => old.libraries),
]);

export class LocalStorageLibraryIndex implements LibraryIndexProtocol {
  libraries(): LibraryRefDTO[] {
    try {
      return storedSchema.parse(JSON.parse(localStorage.getItem(LIBRARIES_KEY) ?? ""));
    } catch {
      return [];
    }
  }

  saveLibraries(libraries: LibraryRefDTO[]): void {
    localStorage.setItem(LIBRARIES_KEY, JSON.stringify(libraries));
  }

  currentId(): Id | null {
    return localStorage.getItem(CURRENT_KEY);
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
