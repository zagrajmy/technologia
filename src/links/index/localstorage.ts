import * as z from "zod";

import type { LibraryIndexDTO, LibraryIndexProtocol } from "../../pacts";

const KEY = "technologia:libraries";

const indexSchema = z.object({
  libraries: z.array(z.object({ id: z.string(), name: z.string() })),
  currentId: z.string().nullable(),
});

export class LocalStorageLibraryIndex implements LibraryIndexProtocol {
  load(): LibraryIndexDTO {
    try {
      return indexSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? ""));
    } catch {
      return { libraries: [], currentId: null };
    }
  }

  save(index: LibraryIndexDTO): void {
    localStorage.setItem(KEY, JSON.stringify(index));
  }
}
