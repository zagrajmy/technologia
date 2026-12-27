import {
  FILE_VERSION,
  NotSavedError,
  StaleCopyError,
  type FilePortProtocol,
  type Id,
  type LibraryDTO,
  type LibraryFileDTO,
  type LibraryIndexProtocol,
  type LibraryRefDTO,
  type LibraryStoreProtocol,
  type LibraryCopyDTO,
  type LibraryStoresProtocol,
  type ListedLibraryDTO,
  type LoadMode,
  type ReviewDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
  type ShareDTO,
  type ShareTicketDTO,
  type StorePath,
  type StoreWriterProtocol,
  type ViewDTO,
  type ViewedLibraryDTO,
  type WorkspaceDTO,
  type WorkspaceServiceProtocol,
} from "../pacts";
import { DEFAULT_LIBRARY_NAME, JOINED_LIBRARY_NAME } from "../specs";
import { changes } from "./changes";
import {
  linksIntoReferences,
  loopingEdges,
  referenceRings,
  withoutLooseLinks,
  withoutLooseLinksIn,
} from "./nodes";
import { writeTheme } from "./themes";

type ListEdit = (libraries: LibraryRefDTO[]) => LibraryRefDTO[];

/** Adds the content of a file to a library. An entry of the file takes the place of the entry with its id. */
function writeContent(w: StoreWriterProtocol, file: LibraryFileDTO): void {
  if (file.theme) writeTheme(w, file.theme);
  for (const [id, saved] of Object.entries(file.themes ?? {})) w.put(["themes", id], saved);
  for (const [id, category] of Object.entries(file.categories)) w.put(["categories", id], category);
  for (const [id, label] of Object.entries(file.labels)) w.put(["labels", id], label);
}

/** The export file of library content. Every file the app writes starts here. */
function fileOf(content: Omit<LibraryFileDTO, "version">): LibraryFileDTO {
  return { version: FILE_VERSION, ...content };
}

/** Removes each theme, category and label of `kept` that the file does not hold. */
function removeMissing(w: StoreWriterProtocol, kept: LibraryDTO, file: LibraryFileDTO): void {
  for (const key of ["themes", "categories", "labels"] as const) {
    const held = file[key] ?? {};
    for (const entry of Object.keys(kept[key])) {
      if (!Object.hasOwn(held, entry)) w.remove([key, entry]);
    }
  }
}

/**
 * A store that holds the library of a view link and takes no change. The board
 * shows the pinned categories, so a library with none pinned shows them all.
 */
function viewStore({ name, file }: ViewedLibraryDTO): LibraryStoreProtocol {
  const all = !Object.values(file.categories).some((category) => category.pinned);
  const library: LibraryDTO = {
    meta: { name },
    theme: file.theme ?? { preset: "device", grid: true },
    themes: file.themes ?? {},
    categories: all
      ? Object.fromEntries(
          Object.entries(file.categories).map(([id, category]) => [
            id,
            { ...category, pinned: true },
          ]),
        )
      : file.categories,
    labels: file.labels,
  };
  return {
    read: () => library,
    subscribe: () => () => {},
    batch() {},
    share() {},
    stopSharing() {},
    loaded: () => Promise.resolve(),
    close() {},
  };
}

export class WorkspaceService implements WorkspaceServiceProtocol {
  readonly #index: LibraryIndexProtocol;
  readonly #stores: LibraryStoresProtocol;
  readonly #files: FilePortProtocol;
  readonly #saved: SavedLibrariesGatewayProtocol;
  readonly #listeners = new Set<() => void>();
  #libraries: LibraryRefDTO[];
  #currentId: Id;
  #store: LibraryStoreProtocol;
  #unsubscribe: () => void;
  #share: ShareDTO | null = null;
  #view: { ref: ViewDTO; viewed: ViewedLibraryDTO; store: LibraryStoreProtocol } | null = null;
  /** The token of the view that was asked for last. An answer for another token is dropped. */
  #viewAsked: string | null = null;
  #state: WorkspaceDTO | null = null;
  /** The name the open library's content had when `#changed` last ran. */
  #seenName: string | null = null;
  /** The copy on this device that the last review compared. */
  #reviewedCopy: { id: Id; copy: LibraryCopyDTO } | null = null;

  constructor(
    index: LibraryIndexProtocol,
    stores: LibraryStoresProtocol,
    files: FilePortProtocol,
    saved: SavedLibrariesGatewayProtocol,
  ) {
    this.#index = index;
    this.#stores = stores;
    this.#files = files;
    this.#saved = saved;
    this.#libraries = index.libraries();
    const savedId = index.currentId();
    const current = this.#libraries.find((ref) => ref.id === savedId) ?? this.#libraries[0];
    [this.#currentId, this.#store] = current
      ? this.#open(current.id)
      : this.#create(DEFAULT_LIBRARY_NAME);
    index.saveCurrentId(this.#currentId);
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
    index.subscribe(() => this.#reload());
    this.#changed();
  }

  /** The store of the library that shows: the open one, or the one of a view link. */
  store(): LibraryStoreProtocol {
    return this.#view?.store ?? this.#store;
  }

  state(): WorkspaceDTO {
    if (!this.#state) {
      const library = withoutLooseLinksIn(this.store().read());
      // The list holds a name another tab gave, which this tab's content may not hold yet.
      const listed = this.#view ? null : this.#libraries.find((ref) => ref.id === this.#currentId);
      this.#state = {
        libraries: this.#libraries,
        currentId: this.#currentId,
        library: { ...library, meta: { ...library.meta, name: listed?.name || library.meta.name } },
        share: this.#share,
        view: this.#view?.ref ?? null,
      };
    }
    return this.#state;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  createLibrary(name: string): void {
    this.#switch(this.#create(name));
  }

  openLibrary(id: Id): void {
    this.#refresh();
    if (id === this.#currentId || !this.#libraries.some((ref) => ref.id === id)) return;
    this.#switch(this.#open(id));
  }

  renameLibrary(name: string): void {
    this.#seenName = null;
    this.#store.batch((w) => w.put(["meta", "name"], name));
  }

  async deleteLibrary(id: Id): Promise<void> {
    // Another tab can delete it while the person is still being asked.
    this.#refresh();
    if (!this.#libraries.some((ref) => ref.id === id)) return;
    this.#edit((libraries) => libraries.filter((ref) => ref.id !== id));
    if (id === this.#currentId) {
      const next = this.#libraries[0];
      this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
    } else {
      this.#changed();
    }
    await this.#stores.destroy(id);
  }

  share(): void {
    this.#connect({
      lib: this.#currentId,
      room: crypto.randomUUID(),
      key: crypto.randomUUID(),
    });
  }

  stopSharing(): void {
    this.#store.stopSharing();
    this.#share = null;
    this.#changed();
  }

  join(ticket: ShareTicketDTO): void {
    this.#add({ id: ticket.lib, name: JOINED_LIBRARY_NAME });
    if (ticket.lib !== this.#currentId) this.#switch(this.#open(ticket.lib));
    this.#connect(ticket);
  }

  exportLibrary(): void {
    const { meta, ...content } = this.state().library;
    this.#download(meta.name, content);
  }

  exportCategory(categoryId: Id): void {
    const { categories, labels } = this.state().library;
    const category = categories[categoryId];
    if (!category) return;
    // The theme belongs to the library, so a file of one category must not carry it into another library.
    this.#download(category.name, { categories: { [categoryId]: category }, labels });
  }

  importFile(text: string): void {
    const file = this.#files.parse(text);
    this.#store.batch((w) => writeContent(w, file));
  }

  savedLibraries(): Promise<ListedLibraryDTO[]> {
    return this.#saved.list();
  }

  async reviewSave(): Promise<ReviewDTO | null> {
    const id = this.#currentId;
    // Before the device gives its copy, the library reads as empty.
    if (!(await this.#loadedStore())) return null;
    const local = this.#copy();
    this.#reviewedCopy = { id, copy: local };
    const saved = await this.#saved.load(id);
    return this.#review(id, saved, saved ? changes(saved, local) : []);
  }

  async saveOnline(reviewed: string | null): Promise<void> {
    const id = this.#currentId;
    if (!(await this.#loadedStore())) return;
    const copy = this.#copy();
    if (reviewed !== null) this.#assertReviewed(id, copy);
    const { name, file } = copy;
    this.#see(id, await this.#saved.save(id, name, reviewed, file));
  }

  async reviewLoad(id: Id): Promise<ReviewDTO | null> {
    const saved = await this.#stored(id);
    this.#refresh();
    if (!this.#libraries.some((ref) => ref.id === id)) return null;
    if (id !== this.#currentId) this.#switch(this.#open(id));
    if (!(await this.#loadedStore())) return null;
    const local = this.#copy();
    this.#reviewedCopy = { id, copy: local };
    return this.#review(id, saved, changes(local, saved));
  }

  async loadSaved(id: Id, mode: LoadMode, reviewed: string | null): Promise<void> {
    const saved = await this.#stored(id);
    if (reviewed !== null && saved.revision !== reviewed) {
      throw new StaleCopyError("The saved copy changed on another device. Load it again.");
    }
    await (mode === "copy" ? this.#loadCopy(saved) : this.#loadReplace(saved, reviewed !== null));
  }

  /**
   * Refuses when the copy on this device is not the one that the last review
   * compared, because the replace would then drop what the review did not list.
   * A check uses the review once.
   */
  #assertReviewed(id: Id, current: LibraryCopyDTO): void {
    const held = this.#reviewedCopy;
    this.#reviewedCopy = null;
    if (held?.id !== id || changes(held.copy, current).length > 0) {
      throw new StaleCopyError(
        "This library changed on this device after the review. Review it again.",
      );
    }
  }

  async #stored(id: Id): Promise<SavedLibraryDTO> {
    const saved = await this.#saved.load(id);
    if (!saved) throw new NotSavedError("This library is no longer saved online.");
    return saved;
  }

  /** The open library as a save sends it. */
  #copy(): LibraryCopyDTO {
    const { meta, ...content } = this.state().library;
    return { name: meta.name, file: fileOf(content) };
  }

  #review(id: Id, saved: SavedLibraryDTO | null, found: ReviewDTO["changes"]): ReviewDTO {
    const seen = this.#libraries.find((ref) => ref.id === id)?.revision;
    const unseen = saved !== null && saved.revision !== seen;
    // The device holds what the stored copy holds, so it has seen that copy.
    if (saved && unseen && found.length === 0) this.#see(id, saved.revision);
    return { revision: saved?.revision ?? null, unseen, changes: found };
  }

  async deleteSaved(id: Id): Promise<void> {
    await this.#saved.delete(id);
    this.#see(id, undefined);
  }

  setViewLink(id: Id, on: boolean): Promise<string | null> {
    return this.#saved.setView(id, on);
  }

  async view(token: string): Promise<boolean> {
    this.#viewAsked = token;
    const viewed = await this.#saved.view(token);
    if (!viewed || this.#viewAsked !== token) return false;
    this.#view = { ref: { token }, viewed, store: viewStore(viewed) };
    this.#notify();
    return true;
  }

  async copyViewed(): Promise<void> {
    const viewed = this.#view?.viewed;
    if (!viewed) return;
    this.#viewAsked = null;
    this.#view = null;
    await this.#loadCopy(viewed);
  }

  closeView(): void {
    this.#viewAsked = null;
    if (!this.#view) return;
    this.#view = null;
    this.#notify();
  }

  /** Keeps the stored copy that this device last saw of a library, then notifies. */
  #see(id: Id, revision: string | undefined): void {
    this.#edit((libraries) => libraries.map((ref) => (ref.id === id ? { ...ref, revision } : ref)));
    this.#notify();
  }

  async #loadCopy({ name, file }: LibraryCopyDTO): Promise<void> {
    this.#switch(this.#create(`${name} (saved copy)`));
    const store = await this.#loadedStore();
    store?.batch((w) => writeContent(w, file));
  }

  async #loadReplace(
    { id, name, revision, file }: SavedLibraryDTO,
    reviewed: boolean,
  ): Promise<void> {
    this.#add({ id, name });
    if (id !== this.#currentId) this.#switch(this.#open(id));
    // A write before the device gave its copy could not remove what that copy holds.
    const store = await this.#loadedStore();
    if (!store) return;
    if (reviewed) this.#assertReviewed(id, this.#copy());
    const kept = store.read();
    store.batch((w) => {
      w.put(["meta", "name"], name);
      removeMissing(w, kept, file);
      writeContent(w, file);
    });
    this.#see(id, revision);
  }

  /**
   * The open store, once the device gave its copy. Null when the person opened
   * another library in the meantime, which then stays as it was.
   */
  async #loadedStore(): Promise<LibraryStoreProtocol | null> {
    const store = this.#store;
    await store.loaded();
    return store === this.#store ? store : null;
  }

  #download(name: string, content: Omit<LibraryFileDTO, "version">): void {
    const slug = name.trim().replaceAll(/[^\p{L}\p{N}]+/gu, "-") || "library";
    this.#files.download(`${slug}.technologia.json`, fileOf(content));
  }

  #create(name: string): [Id, LibraryStoreProtocol] {
    const id = crypto.randomUUID();
    this.#add({ id, name });
    const opened = this.#open(id);
    opened[1].batch((w) => w.put(["meta", "name"], name));
    return opened;
  }

  #open(id: Id): [Id, LibraryStoreProtocol] {
    return [id, this.#stores.open(id)];
  }

  /** Closes the open library and makes `opened` the open one. */
  #switch(opened: [Id, LibraryStoreProtocol]): void {
    this.#unsubscribe();
    this.#store.close();
    this.#share = null;
    this.#seenName = null;
    [this.#currentId, this.#store] = opened;
    this.#index.saveCurrentId(this.#currentId);
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
    this.#changed();
  }

  #connect(ticket: ShareTicketDTO): void {
    this.#share = { ticket, peers: 0 };
    this.#store.share(ticket.room, ticket.key, (peers) => {
      this.#share = { ticket, peers };
      this.#changed();
    });
    this.#changed();
  }

  /**
   * Removes what two peers can combine into a state the rules forbid, then
   * reports the change: the links that close a loop, the links that end on a
   * reference, and one reference of each ring of references. Imported files
   * can break the same rules. The loop check leaves out the links that miss a
   * node and the links into a reference, so a hidden or forbidden link removes
   * no other link. A link into a node that a ring gives back stays.
   */
  #updated(): void {
    const { categories } = this.#store.read();
    const rings = referenceRings(categories);
    const removals: StorePath[] = [
      ...Object.entries(categories).flatMap(([categoryId, category]) => {
        const restored = new Set(
          rings.filter((path) => path[1] === categoryId).map((path) => String(path[3])),
        );
        const forbidden = linksIntoReferences(category, restored);
        const forbiddenIds = new Set(forbidden);
        const { edges } = withoutLooseLinks(category);
        const allowed = Object.fromEntries(
          Object.entries(edges).filter(([id]) => !forbiddenIds.has(id)),
        );
        return [...new Set([...loopingEdges(allowed), ...forbidden])].map(
          (id) => ["categories", categoryId, "edges", id] as const,
        );
      }),
      ...rings,
    ];
    if (removals.length > 0) {
      this.#store.batch((w) => {
        for (const path of removals) w.remove(path);
      });
    }
    this.#changed();
  }

  /** Takes the list from the store. Every decision about the list starts from this. */
  #refresh(): void {
    this.#libraries = this.#index.libraries();
  }

  /**
   * Takes the list another tab saved. When that tab deleted the open library,
   * opens another one, as a delete in this tab does.
   */
  #reload(): void {
    this.#refresh();
    if (this.#libraries.some((ref) => ref.id === this.#currentId)) {
      this.#notify();
      return;
    }
    const next = this.#libraries[0];
    this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
  }

  /** Applies `edit` to the list from the store and saves the result. */
  #edit(edit: ListEdit): void {
    const edited = edit(this.#index.libraries());
    this.#index.saveLibraries(edited);
    this.#libraries = edited;
  }

  #add(added: LibraryRefDTO): void {
    this.#edit((libraries) =>
      libraries.some((ref) => ref.id === added.id) ? libraries : [...libraries, added],
    );
  }

  /**
   * Copies the library's own name into the list of libraries, then notifies.
   * Copies only a name that changed in the content, so a name from another tab
   * that this tab's content has not received stays in the list.
   */
  #changed(): void {
    const name = this.#store.read().meta.name;
    const renamed = name !== this.#seenName;
    this.#seenName = name;
    const id = this.#currentId;
    const listed = this.#libraries.find((ref) => ref.id === id);
    if (renamed && name && listed && listed.name !== name) {
      this.#edit((libraries) => libraries.map((ref) => (ref.id === id ? { ...ref, name } : ref)));
    }
    this.#notify();
  }

  #notify(): void {
    this.#state = null;
    for (const listener of this.#listeners) listener();
  }
}
