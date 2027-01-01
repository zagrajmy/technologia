import { type Id } from "../pacts/common";
import { type FilePortProtocol } from "../pacts/library";
import {
  NotSavedError,
  SaveLimitError,
  StaleCopyError,
  TooManyViewLinkRequestsError,
  ViewLinkNameError,
  type StoredViewDTO,
  type ViewedCopyDTO,
  type ListedLibraryDTO,
  type SavedLibraryDTO,
  type SavedLibraryStoreProtocol,
  type SavedLibraryServiceProtocol,
} from "../pacts/saved";
import {
  SAVED_BYTES_PER_OWNER,
  SAVED_LIBRARIES_PER_OWNER,
  SAVED_LIBRARY_BYTES,
  SAVED_LIBRARY_ID_LETTERS,
  PUBLIC_NAME_MAX_LETTERS,
  PUBLIC_NAME_MIN_LETTERS,
  VIEW_LINK_REQUESTS_PER_MINUTE,
} from "../specs";
import { publicNameProblem, type PublicNameProblem } from "./names";

const MEGABYTE = 1024 * 1024;
const MINUTE = 60_000;

const VIEW_NAME_PROBLEMS: Record<PublicNameProblem, string> = {
  shape: `A name has ${PUBLIC_NAME_MIN_LETTERS} to ${PUBLIC_NAME_MAX_LETTERS} characters: the letters a to z, digits and hyphens. It starts and ends with a letter or a digit.`,
  reserved: "This name is reserved. Choose another one.",
};

export class SavedLibraryService implements SavedLibraryServiceProtocol {
  readonly #store: SavedLibraryStoreProtocol;
  readonly #files: Pick<FilePortProtocol, "parse">;
  readonly #now: () => Date;
  /**
   * How many times each network address asked for the library of a view link in the minute that
   * runs. The service keeps the addresses in memory only, and for that minute.
   */
  readonly #viewLinkRequests = new Map<string, number>();
  #viewLinkRequestsEnd = 0;

  constructor(
    store: SavedLibraryStoreProtocol,
    files: Pick<FilePortProtocol, "parse">,
    now: () => Date = () => new Date(),
  ) {
    this.#store = store;
    this.#files = files;
    this.#now = now;
  }

  list(ownerId: Id): Promise<ListedLibraryDTO[]> {
    return this.#store.list(ownerId);
  }

  async save(
    ownerId: Id,
    id: Id,
    name: string,
    seen: string | null,
    text: string,
  ): Promise<string> {
    if (id.length > SAVED_LIBRARY_ID_LETTERS) {
      throw new SaveLimitError("The id of this library is too long for the save service.");
    }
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

  async openViewLink(ownerId: Id, id: Id): Promise<string> {
    const token = crypto.randomUUID();
    await this.#setViewToken(ownerId, id, token);
    return token;
  }

  closeViewLink(ownerId: Id, id: Id): Promise<void> {
    return this.#setViewToken(ownerId, id, null);
  }

  async nameViewLink(ownerId: Id, id: Id, name: string): Promise<void> {
    const kept = name.trim().toLowerCase() || null;
    const problem = kept === null ? null : publicNameProblem(kept);
    if (problem !== null) throw new ViewLinkNameError(VIEW_NAME_PROBLEMS[problem]);
    const outcome = await this.#store.setViewName(ownerId, id, kept);
    if (outcome === "taken") {
      throw new ViewLinkNameError("Another of your view links has this name. Choose another one.");
    }
    if (outcome === "refused") {
      throw new ViewLinkNameError(
        "This view link cannot take a name. A name needs a view link that is on, a nickname, and the right to name view links.",
      );
    }
  }

  async loadViewed(address: string, token: string): Promise<ViewedCopyDTO | null> {
    this.#countViewLinkRequest(address);
    return this.#shown(await this.#store.viewed(token));
  }

  async loadNamed(address: string, nickname: string, name: string): Promise<ViewedCopyDTO | null> {
    this.#countViewLinkRequest(address);
    return this.#shown(await this.#store.viewedByName(nickname, name));
  }

  #shown(stored: StoredViewDTO | null): ViewedCopyDTO | null {
    return (
      stored && {
        name: stored.name,
        file: this.#files.parse(stored.content),
        curator: stored.curator,
      }
    );
  }

  async #setViewToken(ownerId: Id, id: Id, token: string | null): Promise<void> {
    if (!(await this.#store.setViewToken(ownerId, id, token))) {
      throw new NotSavedError("This library is no longer saved online.");
    }
  }

  /** Refuses the address that made more view-link requests than one address may in the minute that runs. */
  #countViewLinkRequest(address: string): void {
    const now = this.#now().getTime();
    if (now >= this.#viewLinkRequestsEnd) {
      this.#viewLinkRequests.clear();
      this.#viewLinkRequestsEnd = now + MINUTE;
    }
    const asked = (this.#viewLinkRequests.get(address) ?? 0) + 1;
    this.#viewLinkRequests.set(address, asked);
    if (asked > VIEW_LINK_REQUESTS_PER_MINUTE) {
      throw new TooManyViewLinkRequestsError(
        "Too many requests from your network. Try again in a minute.",
      );
    }
  }
}
