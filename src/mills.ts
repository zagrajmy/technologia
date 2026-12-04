import {
  ConflictError,
  FILE_VERSION,
  type BoardCategoryDTO,
  type CategoryDTO,
  type EdgeDTO,
  type FilePortProtocol,
  type Id,
  type LabelDTO,
  type LibraryFileDTO,
  type LibraryIndexProtocol,
  type LibraryRefDTO,
  type LibraryServiceProtocol,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type ShareDTO,
  type ShareTicketDTO,
  type UpdateLabelDict,
  type UpdateNodeDict,
  type WorkspaceDTO,
  type WorkspaceServiceProtocol,
} from "./pacts";
import {
  BOARD_GAP,
  DEFAULT_LIBRARY_NAME,
  JOINED_LIBRARY_NAME,
  NODE_HEIGHT,
  NODE_WIDTH,
} from "./specs";

/** True when `target` already leads to `source`, so the new edge would close a loop. */
export function wouldCreateCycle(edges: Iterable<EdgeDTO>, source: Id, target: Id): boolean {
  const successors = new Map<Id, Id[]>();
  for (const edge of edges) {
    successors.set(edge.source, [...(successors.get(edge.source) ?? []), edge.target]);
  }
  const seen = new Set<Id>();
  const queue = [target];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    if (node === source) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    queue.push(...(successors.get(node) ?? []));
  }
  return false;
}

export function nextNodes(category: CategoryDTO, labelId: Id): Id[] {
  const has = (nodeId: Id) => category.nodes[nodeId]?.labels[labelId] === true;
  const next = new Set<Id>();
  for (const edge of Object.values(category.edges)) {
    if (has(edge.source) && edge.target in category.nodes && !has(edge.target)) {
      next.add(edge.target);
    }
  }
  return [...next];
}

export function boardLayout(
  categories: ReadonlyArray<readonly [Id, CategoryDTO]>,
): BoardCategoryDTO[] {
  let cursor = 0;
  return categories.map(([categoryId, category]) => {
    const nodes = Object.values(category.nodes);
    const xs = nodes.length > 0 ? nodes.map((node) => node.x) : [0];
    const left = Math.min(...xs);
    const right = Math.max(...xs) + NODE_WIDTH;
    const top = Math.min(...(nodes.length > 0 ? nodes.map((node) => node.y) : [0]));
    const placed = { categoryId, x: cursor, y: 0, dx: cursor - left, dy: NODE_HEIGHT - top };
    cursor += right - left + BOARD_GAP;
    return placed;
  });
}

const edgeId = (source: Id, target: Id) => `${source}>${target}`;

export class LibraryService implements LibraryServiceProtocol {
  readonly #store: () => LibraryStoreProtocol;

  constructor(store: () => LibraryStoreProtocol) {
    this.#store = store;
  }

  addCategory(name: string): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) =>
      w.put(["categories", id], { name, pinned: false, nodes: {}, edges: {} }),
    );
    return id;
  }

  renameCategory(id: Id, name: string): void {
    this.#store().batch((w) => w.put(["categories", id, "name"], name));
  }

  setPinned(id: Id, pinned: boolean): void {
    this.#store().batch((w) => w.put(["categories", id, "pinned"], pinned));
  }

  deleteCategory(id: Id): void {
    this.#store().batch((w) => w.remove(["categories", id]));
  }

  addNode(categoryId: Id, at: { x: number; y: number }): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) =>
      w.put(["categories", categoryId, "nodes", id], {
        name: "New node",
        description: "",
        ...at,
        labels: {},
      }),
    );
    return id;
  }

  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void {
    this.#store().batch((w) => {
      for (const [field, value] of Object.entries(data)) {
        w.put(["categories", categoryId, "nodes", nodeId, field], value);
      }
    });
  }

  deleteNode(categoryId: Id, nodeId: Id): void {
    const store = this.#store();
    const edges = Object.entries(store.read().categories[categoryId]?.edges ?? {});
    store.batch((w) => {
      w.remove(["categories", categoryId, "nodes", nodeId]);
      for (const [id, edge] of edges) {
        if (edge.source === nodeId || edge.target === nodeId) {
          w.remove(["categories", categoryId, "edges", id]);
        }
      }
    });
  }

  canConnect(categoryId: Id, source: Id, target: Id): boolean {
    const category = this.#store().read().categories[categoryId];
    return (
      category !== undefined && !wouldCreateCycle(Object.values(category.edges), source, target)
    );
  }

  connect(categoryId: Id, source: Id, target: Id): void {
    if (!this.canConnect(categoryId, source, target)) {
      throw new ConflictError("This link would make a loop of prerequisites.");
    }
    this.#store().batch((w) =>
      w.put(["categories", categoryId, "edges", edgeId(source, target)], { source, target }),
    );
  }

  disconnect(categoryId: Id, id: Id): void {
    this.#store().batch((w) => w.remove(["categories", categoryId, "edges", id]));
  }

  addLabel(data: LabelDTO): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) => w.put(["labels", id], { ...data }));
    return id;
  }

  updateLabel(id: Id, data: UpdateLabelDict): void {
    this.#store().batch((w) => {
      for (const [field, value] of Object.entries(data)) w.put(["labels", id, field], value);
    });
  }

  deleteLabel(id: Id): void {
    const store = this.#store();
    const categories = Object.entries(store.read().categories);
    store.batch((w) => {
      w.remove(["labels", id]);
      for (const [categoryId, category] of categories) {
        for (const [nodeId, node] of Object.entries(category.nodes)) {
          if (node.labels[id]) {
            w.remove(["categories", categoryId, "nodes", nodeId, "labels", id]);
          }
        }
      }
    });
  }

  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void {
    const path = ["categories", categoryId, "nodes", nodeId, "labels", labelId];
    this.#store().batch((w) => (on ? w.put(path, true) : w.remove(path)));
  }

  nextNodes(categoryId: Id, labelId: Id): Id[] {
    const category = this.#store().read().categories[categoryId];
    return category ? nextNodes(category, labelId) : [];
  }

  board(): BoardCategoryDTO[] {
    return boardLayout(
      Object.entries(this.#store().read().categories).filter(([, category]) => category.pinned),
    );
  }
}

export class WorkspaceService implements WorkspaceServiceProtocol {
  readonly #index: LibraryIndexProtocol;
  readonly #stores: LibraryStoresProtocol;
  readonly #files: FilePortProtocol;
  readonly #listeners = new Set<() => void>();
  #libraries: LibraryRefDTO[];
  #currentId: Id;
  #store: LibraryStoreProtocol;
  #unsubscribe: () => void;
  #share: ShareDTO | null = null;
  #state: WorkspaceDTO | null = null;

  constructor(index: LibraryIndexProtocol, stores: LibraryStoresProtocol, files: FilePortProtocol) {
    this.#index = index;
    this.#stores = stores;
    this.#files = files;
    const saved = index.load();
    this.#libraries = saved.libraries;
    const current = saved.libraries.find((ref) => ref.id === saved.currentId) ?? saved.libraries[0];
    [this.#currentId, this.#store] = current
      ? this.#open(current.id)
      : this.#create(DEFAULT_LIBRARY_NAME);
    this.#unsubscribe = this.#store.subscribe(() => this.#changed());
    this.#changed();
  }

  /** The store of the open library. */
  store(): LibraryStoreProtocol {
    return this.#store;
  }

  state(): WorkspaceDTO {
    this.#state ??= {
      libraries: this.#libraries,
      currentId: this.#currentId,
      library: this.#store.read(),
      share: this.#share,
    };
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
    if (id === this.#currentId || !this.#libraries.some((ref) => ref.id === id)) return;
    this.#switch(this.#open(id));
  }

  renameLibrary(name: string): void {
    this.#store.batch((w) => w.put(["meta", "name"], name));
  }

  async deleteLibrary(): Promise<void> {
    const id = this.#currentId;
    this.#libraries = this.#libraries.filter((ref) => ref.id !== id);
    const next = this.#libraries[0];
    this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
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
    if (!this.#libraries.some((ref) => ref.id === ticket.lib)) {
      this.#libraries = [...this.#libraries, { id: ticket.lib, name: JOINED_LIBRARY_NAME }];
    }
    if (ticket.lib !== this.#currentId) this.#switch(this.#open(ticket.lib));
    this.#connect(ticket);
  }

  exportLibrary(): void {
    const { meta, ...content } = this.#store.read();
    this.#download(meta.name, content);
  }

  exportCategory(categoryId: Id): void {
    const { categories, labels } = this.#store.read();
    const category = categories[categoryId];
    if (!category) return;
    this.#download(category.name, { categories: { [categoryId]: category }, labels });
  }

  importFile(text: string): void {
    const file = this.#files.parse(text);
    this.#store.batch((w) => {
      for (const kind of ["categories", "labels"] as const) {
        for (const [id, value] of Object.entries(file[kind])) w.put([kind, id], { ...value });
      }
    });
  }

  #download(name: string, content: Omit<LibraryFileDTO, "version">): void {
    const slug = name.trim().replaceAll(/[^\p{L}\p{N}]+/gu, "-") || "library";
    this.#files.download(`${slug}.technologia.json`, { version: FILE_VERSION, ...content });
  }

  #create(name: string): [Id, LibraryStoreProtocol] {
    const id = crypto.randomUUID();
    this.#libraries = [...this.#libraries, { id, name }];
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
    [this.#currentId, this.#store] = opened;
    this.#unsubscribe = this.#store.subscribe(() => this.#changed());
    this.#changed();
  }

  #connect(ticket: ShareTicketDTO): void {
    this.#store.stopSharing();
    this.#share = { ticket, peers: 0 };
    this.#store.share(ticket.room, ticket.key, (peers) => {
      this.#share = { ticket, peers };
      this.#changed();
    });
    this.#changed();
  }

  /** Copies the library's own name into the device list, then notifies. */
  #changed(): void {
    const name = this.#store.read().meta.name;
    const listed = this.#libraries.find((ref) => ref.id === this.#currentId);
    if (name && listed && listed.name !== name) {
      this.#libraries = this.#libraries.map((ref) => (ref === listed ? { ...ref, name } : ref));
    }
    this.#index.save({ libraries: this.#libraries, currentId: this.#currentId });
    this.#state = null;
    for (const listener of this.#listeners) listener();
  }
}
