import { fetchUpdates, IndexeddbPersistence } from "y-indexeddb";
import { WebrtcProvider } from "y-webrtc";
import * as Y from "yjs";
import * as z from "zod";

import { type Id } from "../../pacts/common";
import {
  DEFAULT_THEME,
  DEFAULT_LABEL_COLOUR,
  HEX_COLOUR,
  NODE_SHAPES,
  TEXT_SIZES,
  THEME_COLOURS,
  THEME_PRESETS,
  type CategoryDTO,
  type HistoryDTO,
  type LibraryDTO,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type MergedDTO,
  type StorePath,
  type StoreWrite,
  type StoreWriterProtocol,
} from "../../pacts/library";

const databaseName = (id: Id) => `technologia:${id}`;

/** The parts of the document that make a library. */
const PARTS = ["meta", "theme", "themes", "categories", "labels", "texts"] as const;
/** The history records every part but the library name, which is in `meta`. */
const RECORDED = PARTS.filter((part) => part !== "meta");
/** The parts that a store reads together. It reads each category by itself. */
const SMALL_PARTS = PARTS.filter((part) => part !== "categories");
/** The key under which a step of the history holds its number. */
const NUMBER = "number";
/** The origin of a write that is no step of the history. */
const UNRECORDED = "unrecorded";
/** The maps that a category and a node always hold. A write to a missing one goes nowhere. */
const STRUCTURE = new Set(["nodes", "edges", "labels"]);

export interface HistoryOptions {
  /** The most steps the history keeps. */
  steps: number;
  /** Batches closer together than this many milliseconds are one step. */
  pauseMs: number;
}

// The document comes from disk and from peers. A field that is missing or of
// the wrong type takes a default, and an entry that is not an object is left
// out, so no copy can crash the interface or hide the valid entries.
const text = z.string().catch("");
const position = z.number().catch(0);
const entries = <T extends z.ZodType>(entry: T) =>
  z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((raw) => {
      const kept: Record<string, z.output<T>> = {};
      for (const [key, value] of Object.entries(raw)) {
        const parsed = entry.safeParse(value);
        if (parsed.success) kept[key] = parsed.data;
      }
      return kept;
    });
// A colour becomes a CSS value, so only a hex colour is read.
const colour = z.string().regex(HEX_COLOUR);
const look = {
  preset: z.enum(THEME_PRESETS).catch(DEFAULT_THEME.preset),
  // A theme colour that is not a hex colour is left out.
  ...Object.fromEntries(THEME_COLOURS.map((key) => [key, colour.optional().catch(undefined)])),
};
const content = { description: text, labels: entries(z.literal(true)) };
const ref = z.object({ categoryId: z.string(), nodeId: z.string() });
const categorySchema = z.object({
  name: text,
  pinned: z.boolean().catch(false),
  nodes: entries(
    z.union([
      z.object({
        x: position,
        y: position,
        ref,
        // Not `text`: only a merged node has a name, which can be empty.
        name: z.string().optional().catch(undefined),
        ...content,
        carried: z.object(content).optional().catch(undefined),
        order: z.number().optional().catch(undefined),
        hidden: z.literal(true).optional().catch(undefined),
        removed: ref.optional().catch(undefined),
      }),
      z.object({
        name: text,
        ...content,
        x: position,
        y: position,
        shape: z.enum(NODE_SHAPES).optional().catch(undefined),
        // A reference that names no original fails both shapes: it has nothing to show, so it is left out.
        ref: z.never().optional(),
      }),
    ]),
  ),
  edges: entries(z.object({ source: z.string(), target: z.string() })),
});
const smallPartsSchema = z.object({
  meta: z.object({ name: text }),
  theme: z.object({ ...look, grid: z.boolean().catch(DEFAULT_THEME.grid) }),
  themes: entries(z.object({ ...look, name: text })),
  labels: entries(
    z.object({
      name: text,
      sign: text,
      // A label colour that is not a hex colour takes the default.
      colour: colour.catch(DEFAULT_LABEL_COLOUR),
    }),
  ),
  texts: entries(
    z.object({
      categoryId: z.string(),
      text,
      x: position,
      y: position,
      size: z.enum(TEXT_SIZES).catch("note"),
    }),
  ),
});

interface ReadCategory {
  category: CategoryDTO;
  /** What the references of the category hold from a merge, by node id. */
  merged: Record<Id, MergedDTO>;
}

/** Reads a stored category and takes what each reference holds from a merge out of its node. Null for an entry that is no category. */
function readCategory(stored: unknown): ReadCategory | null {
  const { data } = categorySchema.safeParse(
    stored instanceof Y.AbstractType ? stored.toJSON() : stored,
  );
  if (!data) return null;
  const held: Array<[Id, MergedDTO]> = [];
  const nodes = Object.entries(data.nodes).map(([nodeId, node]) => {
    if (!node.ref) return [nodeId, node] as const;
    const { name, description, labels, carried, order, hidden, removed, ...reference } = node;
    // A merged node keeps its name, also with no content. A reference that a person added has none.
    if (name !== undefined) {
      const record = { ...(carried && { carried }), ...(order !== undefined && { order }) };
      const marks = { ...(hidden && { hidden }), ...(removed && { removed }) };
      held.push([nodeId, { description, labels, ...record, ...marks }]);
    }
    return [nodeId, reference] as const;
  });
  return {
    category: { ...data, nodes: Object.fromEntries(nodes) },
    merged: Object.fromEntries(held),
  };
}

function toShared(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const map = new Y.Map<unknown>();
  for (const [key, child] of Object.entries(value)) map.set(key, toShared(child));
  return map;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The target of a reference and the original of a removed node each name a category and a
 * node together, and what a merge carried is one record of one moment, so a write replaces
 * each as one value.
 */
const WHOLE_KEYS = new Set(["ref", "carried", "removed"]);

const LABELS_KEY = "labels";
/** Whether `root` and `keys` are the path of a node: `categories/{category}/nodes/{node}`. */
const isNode = (root: string, keys: readonly string[]): boolean =>
  root === "categories" && keys.length === 3 && keys[1] === "nodes";

/** Makes `map` hold `value` under `key`, and touches only what differs: what a peer put there since stays when undo takes this write back. */
function assign(map: Y.Map<unknown>, key: string, value: unknown): void {
  const held = map.get(key);
  if (!WHOLE_KEYS.has(key) && held instanceof Y.Map && isRecord(value)) mergeInto(held, value);
  else if (held !== value) map.set(key, toShared(value));
}

function mergeInto(map: Y.Map<unknown>, value: Record<string, unknown>): void {
  for (const key of map.keys()) {
    if (!Object.hasOwn(value, key)) map.delete(key);
  }
  for (const [key, child] of Object.entries(value)) assign(map, key, child);
}

/**
 * `node` as a write over `held` stores it. A new node gets a labels map: two
 * devices that each made the map later would keep one and lose a label. A
 * reference over a node keeps what the node holds, so removing `ref` shows it
 * again. All of it counts as carried: the original that arrives is complete.
 * The reference shows, also over a hidden or removed merged node.
 */
function overHeld(node: unknown, held: unknown): unknown {
  if (!isRecord(node)) return node;
  if (!("ref" in node) || !(held instanceof Y.Map)) return { [LABELS_KEY]: {}, ...node };
  const { hidden: _, removed: __, ...kept } = held.toJSON();
  const carried = { description: kept["description"] ?? "", labels: kept[LABELS_KEY] ?? {} };
  return { ...kept, ...carried, carried, ...node };
}

/** `value` with each node that it makes as the write over `held` stores it. */
function withNodes(
  [root, ...keys]: readonly [string, string, ...string[]],
  value: unknown,
  held: unknown,
): unknown {
  if (isNode(root, keys)) return overHeld(value, held);
  if (root !== "categories" || keys.length !== 1) return value;
  if (!isRecord(value) || !isRecord(value["nodes"])) return value;
  const heldNodes = held instanceof Y.Map ? held.get("nodes") : undefined;
  const nodes = Object.entries(value["nodes"]).map(([id, node]) => [
    id,
    overHeld(node, heldNodes instanceof Y.Map ? heldNodes.get(id) : undefined),
  ]);
  return { ...value, nodes: Object.fromEntries(nodes) };
}

function lastKey([, first, ...rest]: readonly [string, string, ...string[]]): string {
  return rest.at(-1) ?? first;
}

class YjsWriter implements StoreWriterProtocol {
  readonly #doc: Y.Doc;

  constructor(doc: Y.Doc) {
    this.#doc = doc;
  }

  put(...[path, value]: StoreWrite): void {
    const parent = this.#parent(path, true);
    if (!parent) return;
    const key = lastKey(path);
    assign(parent, key, withNodes(path, value, parent.get(key)));
  }

  remove(path: StorePath): void {
    this.#parent(path)?.delete(lastKey(path));
  }

  /**
   * The map that holds the last key of `path`, when every map on the way exists.
   * A write of a label also makes the labels map of a node that a store already
   * holds without one, such as a reference from an older copy.
   */
  // shortcut: two devices that each add the first label to such a node keep one map and lose the
  // other label; revisit if people report lost labels.
  #parent(
    [root, ...keys]: readonly [string, string, ...string[]],
    create = false,
  ): Y.Map<unknown> | undefined {
    let map: unknown = this.#doc.getMap(root);
    for (const [depth, key] of keys.slice(0, -1).entries()) {
      if (!(map instanceof Y.Map)) return undefined;
      let next: unknown = map.get(key);
      if (
        next === undefined &&
        create &&
        key === LABELS_KEY &&
        isNode(root, keys.slice(0, depth))
      ) {
        next = new Y.Map<unknown>();
        map.set(key, next);
      }
      map = next;
    }
    return map instanceof Y.Map ? map : undefined;
  }
}

/** What the set of stores does with a store that closes, and with a store that loses its device copy. */
interface Hooks {
  closed(store: YjsLibraryStore): void;
  deleted(store: YjsLibraryStore): void;
}

class YjsLibraryStore implements LibraryStoreProtocol {
  readonly #doc = new Y.Doc();
  readonly #persistence: IndexeddbPersistence;
  readonly #signaling: string[];
  readonly #history: Y.UndoManager;
  readonly #listeners = new Set<() => void>();
  #provider: WebrtcProvider | null = null;
  #snapshot: LibraryDTO | null = null;
  /** What the store read and no write has changed since, so a change reads only its own category again. */
  readonly #categories = new Map<Id, ReadCategory | null>();
  #smallParts: z.output<typeof smallPartsSchema> | null = null;
  #peerHolders: Set<unknown> | null = null;
  /** The step that a move is taking back. What it brought in belongs to this device, not to a peer. */
  #moving: Y.UndoManager["undoStack"][number] | undefined;
  /** The listeners wait for the end of a move: until then the history can hold only a part of its steps. */
  #travelling = false;
  #updates = 0;
  #steps = 0;
  readonly #hooks: Hooks;
  #loaded: Promise<void>;

  constructor(id: Id, signaling: string[], { steps, pauseMs }: HistoryOptions, hooks: Hooks) {
    this.#signaling = signaling;
    this.#hooks = hooks;
    this.#persistence = new IndexeddbPersistence(databaseName(id), this.#doc);
    this.#loaded = this.#persistence.whenSynced.then(() => undefined);
    // The browser sends this event when a tab asks to delete the database.
    void this.#persistence.whenSynced.then(({ db }) =>
      db?.addEventListener("versionchange", () => this.#hooks.deleted(this)),
    );
    // The history records the writes with no origin. The device copy and the peers write with an origin of their own.
    this.#history = new Y.UndoManager(
      RECORDED.map((root) => this.#doc.getMap(root)),
      {
        captureTimeout: pauseMs,
        // Undoing the creation of a map must not delete what a peer put inside it since, nor the lists that map needs.
        deleteFilter: (item) => !this.#survives(item),
      },
    );
    this.#history.on("stack-item-added", ({ stackItem, type }) => {
      if (type === "undo") stackItem.meta.set(NUMBER, (this.#steps += 1));
      // The document holds what a dropped step deleted until a reload. Yjs frees it no sooner for a history that it clears itself.
      if (this.#history.undoStack.length > steps) this.#history.undoStack.shift();
    });
    this.#doc.getMap("categories").observeDeep((events) => {
      for (const event of events) {
        // The path is empty when a category itself is added, replaced or removed.
        const [inside] = event.path;
        const changed = inside === undefined ? event.keys.keys() : [String(inside)];
        for (const categoryId of changed) this.#categories.delete(categoryId);
      }
    });
    for (const part of SMALL_PARTS) {
      this.#doc.getMap(part).observeDeep(() => {
        this.#smallParts = null;
      });
    }
    this.#doc.on("update", () => {
      this.#updates += 1;
      this.#snapshot = null;
      this.#peerHolders = null;
      if (!this.#travelling) this.#notify();
    });
  }

  /** Whether undo must leave `item` in place: a map with content of a peer, or a list inside such a map. */
  #survives(item: Y.Item): boolean {
    if (!(item.content instanceof Y.ContentType)) return false;
    if (this.#holdsPeer(item.content.type)) return true;
    return (
      item.parentSub !== null &&
      STRUCTURE.has(item.parentSub) &&
      item.parent instanceof Y.AbstractType &&
      this.#holdsPeer(item.parent)
    );
  }

  /** Whether a live item of another client sits in `type`, at any depth. */
  #holdsPeer(type: Y.AbstractType<unknown>): boolean {
    this.#peerHolders ??= this.#indexPeerHolders();
    return this.#peerHolders.has(type);
  }

  /** The live item that an undo made from `item`, which was deleted. Yjs links a deleted item to its copy. */
  #restoredFrom(item: Y.Item): Y.Item | undefined {
    let at = item;
    while (at.redone !== null) {
      at = Y.getItem(this.#doc.store, at.redone);
    }
    return at !== item && !at.deleted ? at : undefined;
  }

  /** Whether the step in motion brought `item` in, so that taking the step back deletes it again. */
  #movesAway(item: Y.Item): boolean {
    return this.#moving !== undefined && Y.isDeleted(this.#moving.insertions, item.id);
  }

  /** Every type that has a live item of another client at any depth. An item that an undo brought back from a peer still counts as the peer's. */
  #indexPeerHolders(): Set<unknown> {
    const owners = new Map<unknown, Y.Item>();
    const peerParents = new Set<unknown>();
    for (const structs of this.#doc.store.clients.values()) {
      for (const struct of structs) {
        if (!(struct instanceof Y.Item)) continue;
        if (struct.deleted) {
          if (struct.id.client !== this.#doc.clientID) {
            const restored = this.#restoredFrom(struct);
            if (restored && !this.#movesAway(restored)) peerParents.add(restored.parent);
          }
          continue;
        }
        if (struct.content instanceof Y.ContentType) owners.set(struct.content.type, struct);
        if (struct.id.client !== this.#doc.clientID) peerParents.add(struct.parent);
      }
    }
    const holders = new Set<unknown>();
    for (const start of peerParents) {
      for (let at = start; at !== undefined; at = owners.get(at)?.parent) holders.add(at);
    }
    return holders;
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  /**
   * Runs a move through the history, then tells the listeners, because the
   * history can change when the content does not. Tells whether the content
   * changed.
   */
  #travel(stack: Y.UndoManager["undoStack"], move: () => void): boolean {
    const before = this.#updates;
    this.#moving = stack.at(-1);
    this.#peerHolders = null;
    this.#travelling = true;
    try {
      move();
    } finally {
      this.#travelling = false;
      this.#moving = undefined;
      this.#peerHolders = null;
    }
    // A listener can write, so the answer is read before the listeners run.
    const changed = this.#updates !== before;
    this.#notify();
    return changed;
  }

  read(): LibraryDTO {
    this.#snapshot ??= this.#assemble();
    return this.#snapshot;
  }

  #assemble(): LibraryDTO {
    this.#smallParts ??= smallPartsSchema.parse(
      Object.fromEntries(SMALL_PARTS.map((part) => [part, this.#doc.getMap(part).toJSON()])),
    );
    const categories: LibraryDTO["categories"] = {};
    const merged: LibraryDTO["merged"] = {};
    for (const [id, stored] of this.#doc.getMap("categories")) {
      // An assignment to this key would replace the prototype of the record.
      if (id === "__proto__") continue;
      let read = this.#categories.get(id);
      if (read === undefined) {
        read = readCategory(stored);
        this.#categories.set(id, read);
      }
      if (!read) continue;
      categories[id] = read.category;
      if (Object.keys(read.merged).length > 0) merged[id] = read.merged;
    }
    return { ...this.#smallParts, categories, merged };
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  batch(write: (writer: StoreWriterProtocol) => void): void {
    this.#doc.transact(() => write(new YjsWriter(this.#doc)));
  }

  batchUnrecorded(write: (writer: StoreWriterProtocol) => void): void {
    this.#doc.transact(() => write(new YjsWriter(this.#doc)), UNRECORDED);
  }

  history(): HistoryDTO {
    return {
      undo: this.#history.undoStack.length > 0,
      redo: this.#history.redoStack.length > 0,
    };
  }

  endStep(): number {
    this.#history.stopCapturing();
    const top = this.#history.undoStack.at(-1);
    return top ? this.#numberOf(top) : 0;
  }

  #numberOf(step: Y.UndoManager["undoStack"][number]): number {
    return Number(step.meta.get(NUMBER));
  }

  undo(after = 0): boolean {
    const stack = this.#history.undoStack;
    const first = stack.findIndex((step) => this.#numberOf(step) > after);
    if (first === -1) return false;
    return this.#travel(stack, () => {
      // Yjs drops a step with no effect and goes on to the one below, so the steps up to `after` stay out of its reach.
      const below = stack.splice(0, first);
      try {
        this.#history.undo();
      } finally {
        stack.unshift(...below);
      }
    });
  }

  redo(): void {
    this.#travel(this.#history.redoStack, () => this.#history.redo());
  }

  share(room: string, key: string, onPeers: (count: number) => void): void {
    this.stopSharing();
    this.#provider = new WebrtcProvider(room, this.#doc, {
      signaling: this.#signaling,
      password: key,
    });
    this.#provider.on("peers", ({ webrtcPeers, bcPeers }) => {
      onPeers(webrtcPeers.length + bcPeers.length);
    });
  }

  stopSharing(): void {
    // `destroy` leaves the document only after its key resolves, and keeps the signaling connection open.
    this.#provider?.disconnect();
    this.#provider?.destroy();
    this.#provider = null;
  }

  async loaded(): Promise<void> {
    await this.#loaded;
  }

  close(): void {
    this.stopSharing();
    this.#listeners.clear();
    // The first change after the return is a step of its own.
    this.#history.stopCapturing();
    this.#hooks.closed(this);
  }

  /** Opens a closed store again. Another tab can write to the device copy in the meantime, so the store reads it again. */
  reopen(): void {
    this.#loaded = this.#reread();
  }

  async #reread(): Promise<void> {
    await this.#persistence.whenSynced;
    await fetchUpdates(this.#persistence);
  }

  /** Lets go of the device copy and ends the history. */
  end(): void {
    void this.#persistence.destroy();
    this.#doc.destroy();
  }
}

/** The most closed libraries that the stores keep in memory with their history. */
const KEPT_CLOSED = 8;

export class YjsLibraryStores implements LibraryStoresProtocol {
  readonly #signaling: string[];
  readonly #history: HistoryOptions;
  readonly #closed = new Map<Id, YjsLibraryStore>();
  /** Open stores whose device copy another tab deleted. They end when they close. */
  readonly #doomed = new WeakSet<YjsLibraryStore>();

  constructor(signaling: string[], history: HistoryOptions) {
    this.#signaling = signaling;
    this.#history = history;
  }

  /** The tab holds one open store for each library. */
  open(id: Id): LibraryStoreProtocol {
    const kept = this.#closed.get(id);
    if (!kept) return new YjsLibraryStore(id, this.#signaling, this.#history, this.#hooks(id));
    this.#closed.delete(id);
    kept.reopen();
    return kept;
  }

  #hooks(id: Id): Hooks {
    return {
      closed: (store) => {
        if (this.#doomed.has(store)) store.end();
        else this.#keep(id, store);
      },
      deleted: (store) => {
        if (this.#closed.get(id) !== store) {
          this.#doomed.add(store);
          return;
        }
        this.#closed.delete(id);
        store.end();
      },
    };
  }

  /** Keeps a closed store for the next open of its library. The store that closed longest ago makes room. */
  #keep(id: Id, store: YjsLibraryStore): void {
    this.#closed.set(id, store);
    if (this.#closed.size <= KEPT_CLOSED) return;
    for (const [oldest, kept] of this.#closed) {
      kept.end();
      this.#closed.delete(oldest);
      break;
    }
  }

  destroy(id: Id): Promise<void> {
    this.#closed.get(id)?.end();
    this.#closed.delete(id);
    return new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName(id));
      request.addEventListener("success", () => resolve());
      request.addEventListener("error", () => reject(request.error));
    });
  }
}
