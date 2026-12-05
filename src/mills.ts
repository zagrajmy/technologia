import {
  ConflictError,
  FILE_VERSION,
  type AreaDTO,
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
  type NeighboursDTO,
  type NextStepsDTO,
  type ShareDTO,
  type ShareTicketDTO,
  type UpdateLabelDict,
  type UpdateNodeDict,
  type WorkspaceDTO,
  type WorkspaceServiceProtocol,
} from "./pacts";
import {
  ARRANGE_MAX_STEP_X,
  ARRANGE_MAX_STEP_Y,
  ARRANGE_MIN_GAP_X,
  ARRANGE_MIN_GAP_Y,
  BOARD_GAP,
  DEFAULT_LIBRARY_NAME,
  JOINED_LIBRARY_NAME,
  NODE_HEIGHT,
  NODE_WIDTH,
} from "./specs";

function addSuccessor(successors: Map<Id, Id[]>, { source, target }: EdgeDTO): void {
  successors.set(source, [...(successors.get(source) ?? []), target]);
}

function leadsTo(successors: Map<Id, Id[]>, from: Id, to: Id): boolean {
  const seen = new Set<Id>();
  const queue = [from];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    queue.push(...(successors.get(node) ?? []));
  }
  return false;
}

/** True when `target` already leads to `source`, so the new edge would close a loop. */
export function wouldCreateCycle(edges: Iterable<EdgeDTO>, source: Id, target: Id): boolean {
  const successors = new Map<Id, Id[]>();
  for (const edge of edges) addSuccessor(successors, edge);
  return leadsTo(successors, target, source);
}

/**
 * The edges to remove so that no loop is left. Edges are taken in id order and
 * an edge is removed when the edges kept before it already lead from its
 * target to its source. Every peer with the same edges removes the same ones.
 */
export function loopingEdges(edges: Record<Id, EdgeDTO>): Id[] {
  const successors = new Map<Id, Id[]>();
  const looping: Id[] = [];
  const ordered = Object.entries(edges).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [id, edge] of ordered) {
    if (leadsTo(successors, edge.target, edge.source)) looping.push(id);
    else addSuccessor(successors, edge);
  }
  return looping;
}

/**
 * The links with a missing end, and the loops among the others. A missing end
 * goes first, so that a path through a deleted node removes no other link.
 */
// shortcut: a peer can receive a new link before its new node and remove it for
// everyone; hide such links on read instead if people report lost links.
function brokenEdges({ nodes, edges }: CategoryDTO): Id[] {
  const whole: Record<Id, EdgeDTO> = {};
  const dangling: Id[] = [];
  for (const [id, edge] of Object.entries(edges)) {
    if (edge.source in nodes && edge.target in nodes) whole[id] = edge;
    else dangling.push(id);
  }
  return [...dangling, ...loopingEdges(whole)];
}

export function nextSteps(category: CategoryDTO, labelId: Id): NextStepsDTO {
  const has = (nodeId: Id) => category.nodes[nodeId]?.labels[labelId] === true;
  const nodes = new Set<Id>();
  const edges: Id[] = [];
  for (const [id, edge] of Object.entries(category.edges)) {
    if (has(edge.source) && edge.target in category.nodes && !has(edge.target)) {
      nodes.add(edge.target);
      edges.push(id);
    }
  }
  return { nodes: [...nodes], edges };
}

export function neighbours(category: CategoryDTO, nodeId: Id): NeighboursDTO {
  const edges = Object.values(category.edges);
  return {
    requires: edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source),
    unlocks: edges.filter((edge) => edge.source === nodeId).map((edge) => edge.target),
  };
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

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Rows by depth: a node goes one row below its deepest prerequisite. Inside a
 * row, a node stands under the middle of its prerequisites, so links cross less.
 */
export function arrange(
  category: CategoryDTO,
  area: AreaDTO,
): Record<Id, { x: number; y: number }> {
  const ids = Object.keys(category.nodes);
  const parents = new Map<Id, Id[]>(ids.map((id) => [id, []]));
  for (const { source, target } of Object.values(category.edges)) {
    if (parents.has(source)) parents.get(target)?.push(source);
  }

  const depths = new Map<Id, number>();
  const depthOf = (id: Id, path: Set<Id>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    // A loop cannot be stored through the service; a copy from a peer could hold one.
    if (path.has(id)) return 0;
    path.add(id);
    const depth = Math.max(-1, ...(parents.get(id) ?? []).map((p) => depthOf(p, path))) + 1;
    path.delete(id);
    depths.set(id, depth);
    return depth;
  };
  const rows: Id[][] = [];
  for (const id of ids) (rows[depthOf(id, new Set())] ??= []).push(id);

  const widest = Math.max(1, ...rows.map((row) => row.length));
  const stepX = clamp(
    (area.width - NODE_WIDTH) / Math.max(1, widest - 1),
    NODE_WIDTH + ARRANGE_MIN_GAP_X,
    ARRANGE_MAX_STEP_X,
  );
  const stepY = clamp(
    (area.height - NODE_HEIGHT) / Math.max(1, rows.length - 1),
    NODE_HEIGHT + ARRANGE_MIN_GAP_Y,
    ARRANGE_MAX_STEP_Y,
  );
  const centreX = area.x + area.width / 2;
  const top = area.y + Math.max(0, (area.height - ((rows.length - 1) * stepY + NODE_HEIGHT)) / 2);

  const placed: Record<Id, { x: number; y: number }> = {};
  const middle = (id: Id) => {
    const xs = (parents.get(id) ?? []).map((p) => placed[p]?.x ?? 0);
    // A node without prerequisites keeps its place in the order from left to right.
    return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : (category.nodes[id]?.x ?? 0);
  };
  rows.forEach((row, depth) => {
    const ordered = row.toSorted((a, b) => middle(a) - middle(b));
    const left = centreX - ((ordered.length - 1) * stepX + NODE_WIDTH) / 2;
    ordered.forEach((id, index) => {
      placed[id] = { x: Math.round(left + index * stepX), y: Math.round(top + depth * stepY) };
    });
  });
  return placed;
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
    const path = ["categories", categoryId, "nodes", nodeId] as const;
    this.#store().batch((w) => {
      for (const field of ["name", "description"] as const) {
        const value = data[field];
        if (value !== undefined) w.put([...path, field], value);
      }
      for (const field of ["x", "y"] as const) {
        const value = data[field];
        if (value !== undefined) w.put([...path, field], value);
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

  arrangeNodes(categoryId: Id, area: AreaDTO): void {
    const store = this.#store();
    const category = store.read().categories[categoryId];
    if (!category) return;
    store.batch((w) => {
      for (const [nodeId, at] of Object.entries(arrange(category, area))) {
        w.put(["categories", categoryId, "nodes", nodeId, "x"], at.x);
        w.put(["categories", categoryId, "nodes", nodeId, "y"], at.y);
      }
    });
  }

  addLabel(data: LabelDTO): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) => w.put(["labels", id], { ...data }));
    return id;
  }

  updateLabel(id: Id, data: UpdateLabelDict): void {
    this.#store().batch((w) => {
      for (const field of ["name", "sign", "colour"] as const) {
        const value = data[field];
        if (value !== undefined) w.put(["labels", id, field], value);
      }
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
    const path = ["categories", categoryId, "nodes", nodeId, "labels", labelId] as const;
    this.#store().batch((w) => (on ? w.put(path, true) : w.remove(path)));
  }

  nextSteps(categoryId: Id, labelId: Id): NextStepsDTO {
    const category = this.#store().read().categories[categoryId];
    return category ? nextSteps(category, labelId) : { nodes: [], edges: [] };
  }

  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO {
    const category = this.#store().read().categories[categoryId];
    return category ? neighbours(category, nodeId) : { requires: [], unlocks: [] };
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
  /** The index as this tab last saved it. */
  #saved = "";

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
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
    index.subscribe(() => this.#reload());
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

  async deleteLibrary(id: Id): Promise<void> {
    // Another tab can delete it while the person is still being asked.
    if (!this.#libraries.some((ref) => ref.id === id)) return;
    this.#libraries = this.#libraries.filter((ref) => ref.id !== id);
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
      for (const [id, category] of Object.entries(file.categories))
        w.put(["categories", id], category);
      for (const [id, label] of Object.entries(file.labels)) w.put(["labels", id], label);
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
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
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

  /**
   * Removes the links that miss a node or close a loop, then reports the change.
   * Merged edits from two peers and imported files can hold both.
   */
  #updated(): void {
    const broken = Object.entries(this.#store.read().categories).flatMap(([categoryId, category]) =>
      brokenEdges(category).map((id) => ["categories", categoryId, "edges", id] as const),
    );
    if (broken.length > 0) {
      this.#store.batch((w) => {
        for (const path of broken) w.remove(path);
      });
    }
    this.#changed();
  }

  /**
   * Takes the list another tab saved. When that tab deleted the open library,
   * opens another one, as a delete in this tab does.
   */
  #reload(): void {
    this.#libraries = this.#index.load().libraries;
    if (this.#libraries.some((ref) => ref.id === this.#currentId)) {
      this.#notify();
      return;
    }
    const next = this.#libraries[0];
    this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
  }

  /**
   * Copies the library's own name into the device list, saves the list when it
   * changed, then notifies. Saving only on a change keeps this tab from writing
   * an old list over a newer one from another tab.
   */
  #changed(): void {
    const name = this.#store.read().meta.name;
    const listed = this.#libraries.find((ref) => ref.id === this.#currentId);
    if (name && listed && listed.name !== name) {
      this.#libraries = this.#libraries.map((ref) => (ref === listed ? { ...ref, name } : ref));
    }
    const index = { libraries: this.#libraries, currentId: this.#currentId };
    const saved = JSON.stringify(index);
    if (saved !== this.#saved) {
      this.#index.save(index);
      this.#saved = saved;
    }
    this.#notify();
  }

  #notify(): void {
    this.#state = null;
    for (const listener of this.#listeners) listener();
  }
}
