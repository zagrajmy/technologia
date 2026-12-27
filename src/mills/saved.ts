import {
  SaveLimitError,
  StaleCopyError,
  type FilePortProtocol,
  type Id,
  type SavedLibraryDTO,
  type SavedLibraryRefDTO,
  type SavedLibraryServiceProtocol,
  type SavedLibraryStoreProtocol,
} from "../pacts";
import { SAVED_BYTES_PER_OWNER, SAVED_LIBRARIES_PER_OWNER, SAVED_LIBRARY_BYTES } from "../specs";

const MEGABYTE = 1024 * 1024;

export class SavedLibraryService implements SavedLibraryServiceProtocol {
  readonly #store: SavedLibraryStoreProtocol;
  readonly #files: Pick<FilePortProtocol, "parse">;

  constructor(store: SavedLibraryStoreProtocol, files: Pick<FilePortProtocol, "parse">) {
    this.#store = store;
    this.#files = files;
  }

  list(ownerId: Id): Promise<SavedLibraryRefDTO[]> {
    return this.#store.list(ownerId);
  }

  async save(
    ownerId: Id,
    id: Id,
    name: string,
    seen: string | null,
    text: string,
  ): Promise<string> {
    // The checked file, so the service keeps nothing that the format does not name.
    const content = JSON.stringify(this.#files.parse(text));
    // The text can come out longer than the request, which is the only thing the request limit measured.
    if (new TextEncoder().encode(content).length > SAVED_LIBRARY_BYTES) {
      throw new SaveLimitError("This library is too large for the save service.");
    }
    const revision = crypto.randomUUID();
    const outcome = await this.#store.save(ownerId, { id, name, revision, content }, seen, {
      libraries: SAVED_LIBRARIES_PER_OWNER,
      bytes: SAVED_BYTES_PER_OWNER,
    });
    if (outcome === "too-many") {
      throw new SaveLimitError(
        `You keep ${SAVED_LIBRARIES_PER_OWNER} saved libraries, and that is the most. Delete one, then save again.`,
      );
    }
    if (outcome === "too-large") {
      throw new SaveLimitError(
        `Your saved libraries can take ${SAVED_BYTES_PER_OWNER / MEGABYTE} MB together. Delete one, then save again.`,
      );
    }
    if (outcome === "stale") {
      throw new StaleCopyError(
        "The saved copy changed on another device. Save again to see the changes.",
      );
    }
    return revision;
  }

  async load(ownerId: Id, id: Id): Promise<SavedLibraryDTO | null> {
    const stored = await this.#store.load(ownerId, id);
    if (!stored) return null;
    const { content, ...ref } = stored;
    return { ...ref, file: this.#files.parse(content) };
  }

  delete(ownerId: Id, id: Id): Promise<void> {
    return this.#store.delete(ownerId, id);
  }
}
