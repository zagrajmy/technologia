import { type Id } from "../pacts/common";
import {
  type ExampleLibraryProtocol,
  type FilePortProtocol,
  type LibraryDTO,
  type LibraryFileDTO,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type StorePath,
  type StoreWriterProtocol,
} from "../pacts/library";
import {
  NotSavedError,
  StaleCopyError,
  type LibraryCopyDTO,
  type ListedLibraryDTO,
  type LoadMode,
  type ReviewDTO,
  type SavedLibrariesGatewayProtocol,
  type SavedLibraryDTO,
} from "../pacts/saved";
import {
  type WorkspaceServiceProtocol,
  type LibraryIndexProtocol,
  type LibraryRefDTO,
  type ShareDTO,
  type ShareTicketDTO,
  type WorkspaceDTO,
} from "../pacts/workspace";
import { DEFAULT_LIBRARY_NAME, EXAMPLE_LIBRARY_NAME, JOINED_LIBRARY_NAME } from "../specs";
import { changes } from "./changes";
import { copyOf, fileOf } from "./files";
import {
  keptContent,
  linksIntoReferences,
  loopingEdges,
  referenceRings,
  referencesToOwnCategory,
  replaceWithOriginals,
  textsOf,
  withoutLooseLinks,
  withoutLooseItems,
} from "./nodes";
import { writeTheme } from "./themes";

type ListEdit = (libraries: LibraryRefDTO[]) => LibraryRefDTO[];

/** Adds the content of a file to a library. An entry of the file takes the place of the entry with its id. */
function writeContent(w: StoreWriterProtocol, file: LibraryFileDTO): void {
  if (file.theme) writeTheme(w, file.theme);
  for (const [id, saved] of Object.entries(file.themes ?? {})) w.put(["themes", id], saved);
  for (const [id, category] of Object.entries(file.categories)) w.put(["categories", id], category);
  for (const [id, label] of Object.entries(file.labels)) w.put(["labels", id], label);
  for (const [id, text] of Object.entries(file.texts ?? {})) w.put(["texts", id], text);
}

/** Removes each theme, category, label and text of `kept` that the file does not hold. */
function removeMissing(w: StoreWriterProtocol, kept: LibraryDTO, file: LibraryFileDTO): void {
  for (const key of ["themes", "categories", "labels", "texts"] as const) {
    const held = file[key] ?? {};
    for (const entry of Object.keys(kept[key])) {
      if (!Object.hasOwn(held, entry)) w.remove([key, entry]);
    }
  }
}

export class WorkspaceService implements WorkspaceServiceProtocol {
  readonly #index: LibraryIndexProtocol;
  readonly #stores: LibraryStoresProtocol;
  readonly #files: FilePortProtocol;
  readonly #saved: SavedLibrariesGatewayProtocol;
  readonly #example: ExampleLibraryProtocol;
  readonly #listeners = new Set<() => void>();
  #libraries: LibraryRefDTO[];
  #currentId: Id;
  #store: LibraryStoreProtocol;
  #unsubscribe: () => void;
  #share: ShareDTO | null = null;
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
    example: ExampleLibraryProtocol,
  ) {
    this.#index = index;
    this.#stores = stores;
    this.#files = files;
    this.#saved = saved;
    this.#example = example;
    this.#libraries = index.libraries() ?? [];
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

  /** The store of the open library. */
  store(): LibraryStoreProtocol {
    return this.#store;
  }

  state(): WorkspaceDTO {
    if (!this.#state) {
      const library = withoutLooseItems(this.#store.read());
      // The list holds a name another tab gave, which this tab's content may not hold yet.
      const listed = this.#libraries.find((ref) => ref.id === this.#currentId);
      this.#state = {
        libraries: this.#libraries,
        currentId: this.#currentId,
        library: { ...library, meta: { ...library.meta, name: listed?.name || library.meta.name } },
        share: this.#share,
        history: this.#store.history(),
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

  undo(): void {
    this.#store.undo();
  }

  redo(): void {
    this.#store.redo();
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
    const { categories, labels, texts } = this.state().library;
    const category = categories[categoryId];
    if (!category) return;
    // The theme belongs to the library, so a file of one category must not carry it into another library.
    this.#download(category.name, {
      categories: { [categoryId]: category },
      labels,
      texts: textsOf(texts, categoryId),
    });
  }

  async importFile(): Promise<string | null> {
    const chosen = await this.#files.choose();
    if (!chosen) return null;
    const file = this.#files.parse(chosen.text);
    this.#store.batch((w) => writeContent(w, file));
    return chosen.name;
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
    if (mode === "copy") this.#loadCopy(saved);
    else await this.#loadReplace(saved, reviewed !== null);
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
    return copyOf(this.state().library);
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

  openViewLink(id: Id): Promise<string> {
    return this.#saved.openView(id);
  }

  closeViewLink(id: Id): Promise<void> {
    return this.#saved.closeView(id);
  }

  view(token: string): Promise<LibraryCopyDTO | null> {
    return this.#saved.view(token);
  }

  async addCopy(copy: LibraryCopyDTO): Promise<void> {
    this.#loadCopy(copy);
  }

  async addExample(): Promise<void> {
    this.#loadNew(EXAMPLE_LIBRARY_NAME, await this.#example.load());
  }

  /** Keeps the stored copy that this device last saw of a library, then notifies. */
  #see(id: Id, revision: string | undefined): void {
    this.#edit((libraries) => libraries.map((ref) => (ref.id === id ? { ...ref, revision } : ref)));
    this.#notify();
  }

  #loadCopy({ name, file }: LibraryCopyDTO): void {
    this.#loadNew(`${name} (saved copy)`, file);
  }

  /** Opens a new library that holds `file`. */
  #loadNew(name: string, file: LibraryFileDTO): void {
    const created = this.#create(name);
    this.#switch(created);
    // A new library has no device copy to wait for. The content belongs to its creation, which undo does not take back.
    created[1].batchUnrecorded((w) => writeContent(w, file));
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
   * reference, one reference of each ring of references, the last reference of
   * each chain that leads to a node of the category it starts in, and each
   * reference that names a node of its own category. Imported files can break
   * the same rules. The loop check leaves out the links that miss a
   * node and the links into a reference, so a hidden or forbidden link removes
   * no other link. A link into a node that stops being a reference stays.
   * When nothing of that is left, an original takes the content that the
   * merges of two peers left under a reference, which then names it directly.
   */
  #updated(): void {
    const { categories } = this.#store.read();
    const { direct, lastOfChains } = referencesToOwnCategory(categories);
    const restoredReferences = [...referenceRings(categories), ...lastOfChains];
    const restoredPaths = restoredReferences.map(
      ({ categoryId, nodeId }) => ["categories", categoryId, "nodes", nodeId, "ref"] as const,
    );
    const removals: StorePath[] = [
      ...Object.entries(categories).flatMap(([categoryId, category]) => {
        const restored = new Set(
          restoredReferences.filter((at) => at.categoryId === categoryId).map((at) => at.nodeId),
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
      ...restoredPaths,
    ];
    if (removals.length > 0 || direct.length > 0) {
      const removed = new Set(removals.map((path) => JSON.stringify(path)));
      const kept = Object.fromEntries(
        Object.entries(categories).map(([categoryId, category]) => [
          categoryId,
          {
            ...category,
            edges: Object.fromEntries(
              Object.entries(category.edges).filter(
                ([id]) => !removed.has(JSON.stringify(["categories", categoryId, "edges", id])),
              ),
            ),
          },
        ]),
      );
      // The repair is no step of the person, and a redo must still work after it.
      this.#store.batchUnrecorded((w) => {
        for (const path of removals) w.remove(path);
        replaceWithOriginals(w, kept, direct);
      });
    } else {
      // The other repairs decide where a chain leads, so the content moves only after them.
      const { shortened, gained } = keptContent(categories);
      if (shortened.length > 0) {
        this.#store.batchUnrecorded((w) => {
          for (const { at, original } of shortened) {
            w.put(["categories", at.categoryId, "nodes", at.nodeId, "ref"], original);
          }
          for (const { categoryId, nodeId, description, labels } of gained) {
            const path = ["categories", categoryId, "nodes", nodeId] as const;
            w.put([...path, "description"], description);
            for (const labelId of labels) w.put([...path, "labels", labelId], true);
          }
        });
      }
    }
    this.#changed();
  }

  /**
   * Takes the list from the store. Every decision about the list starts from
   * this. When the store holds no list, because something outside the app
   * cleared it, this tab keeps its own list.
   */
  #refresh(): void {
    this.#libraries = this.#index.libraries() ?? this.#libraries;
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
    this.#refresh();
    const edited = edit(this.#libraries);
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
