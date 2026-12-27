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
import { SAVED_BYTES_PER_OWNER, SAVED_LIBRARIES_PER_OWNER } from "../specs";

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
    // shortcut: two saves of one owner at the same moment can pass the limits together;
    // count inside the write if owners reach the limits that way.
    const others = await this.#store.usage(ownerId, id);
    if (others.count >= SAVED_LIBRARIES_PER_OWNER) {
      throw new SaveLimitError(
        `You keep ${SAVED_LIBRARIES_PER_OWNER} saved libraries, and that is the most. Delete one, then save again.`,
      );
    }
    if (others.bytes + new TextEncoder().encode(content).length > SAVED_BYTES_PER_OWNER) {
      throw new SaveLimitError(
        `Your saved libraries can take ${SAVED_BYTES_PER_OWNER / MEGABYTE} MB together. Delete one, then save again.`,
      );
    }
    const revision = crypto.randomUUID();
    if (!(await this.#store.save(ownerId, { id, name, revision, content }, seen))) {
      throw new StaleCopyError(
        "The saved copy changed on another device. Load it, then save again.",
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
