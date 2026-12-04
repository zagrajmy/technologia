import { IndexeddbPersistence } from "y-indexeddb";
import { WebrtcProvider } from "y-webrtc";
import * as Y from "yjs";
import * as z from "zod";

import type {
  Id,
  Json,
  LibraryDTO,
  LibraryStoreProtocol,
  LibraryStoresProtocol,
  Path,
  StoreWriterProtocol,
} from "../../pacts";

const databaseName = (id: Id) => `technologia:${id}`;

// The document comes from disk and from peers. A field that is missing or of
// the wrong type takes a default, so no copy can crash the interface.
const text = z.string().catch("");
const snapshotSchema = z.object({
  meta: z.object({ name: text }).catch({ name: "" }),
  categories: z
    .record(
      z.string(),
      z.object({
        name: text,
        pinned: z.boolean().catch(false),
        nodes: z
          .record(
            z.string(),
            z.object({
              name: text,
              description: text,
              x: z.number().catch(0),
              y: z.number().catch(0),
              labels: z.record(z.string(), z.literal(true)).catch({}),
            }),
          )
          .catch({}),
        edges: z.record(z.string(), z.object({ source: z.string(), target: z.string() })).catch({}),
      }),
    )
    .catch({}),
  labels: z
    .record(z.string(), z.object({ name: text, sign: text, colour: z.string().catch("#495057") }))
    .catch({}),
});

function toShared(value: Json): unknown {
  if (typeof value !== "object") return value;
  const map = new Y.Map<unknown>();
  for (const [key, child] of Object.entries(value)) map.set(key, toShared(child));
  return map;
}

function ensureMap(map: Y.Map<unknown>, key: string): Y.Map<unknown> {
  const held = map.get(key);
  if (held instanceof Y.Map) return held;
  const made = new Y.Map<unknown>();
  map.set(key, made);
  return made;
}

class YjsWriter implements StoreWriterProtocol {
  readonly #doc: Y.Doc;

  constructor(doc: Y.Doc) {
    this.#doc = doc;
  }

  put(path: Path, value: Json): void {
    this.#parent(path)?.set(path.at(-1) ?? "", toShared(value));
  }

  remove(path: Path): void {
    this.#parent(path)?.delete(path.at(-1) ?? "");
  }

  /** The map that holds the last key of `path`, when every map on the way exists. */
  #parent(path: Path): Y.Map<unknown> | undefined {
    const [root, ...keys] = path.slice(0, -1);
    if (root === undefined) return undefined;
    let map: unknown = this.#doc.getMap(root);
    for (const key of keys) {
      if (!(map instanceof Y.Map)) return undefined;
      map = map.get(key);
    }
    return map instanceof Y.Map ? map : undefined;
  }
}

class YjsLibraryStore implements LibraryStoreProtocol {
  readonly #doc = new Y.Doc();
  readonly #persistence: IndexeddbPersistence;
  readonly #signaling: string[];
  readonly #listeners = new Set<() => void>();
  #provider: WebrtcProvider | null = null;
  #snapshot: LibraryDTO | null = null;
  #closed = false;

  constructor(id: Id, signaling: string[]) {
    this.#signaling = signaling;
    this.#persistence = new IndexeddbPersistence(databaseName(id), this.#doc);
    void this.#persistence.whenSynced.then(() => this.#repair());
    this.#doc.on("update", () => {
      this.#snapshot = null;
      for (const listener of this.#listeners) listener();
    });
  }

  /**
   * Gives each category and node the maps a write needs. A copy saved by an
   * older version lacks them, and a write under a missing map is dropped.
   */
  #repair(): void {
    if (this.#closed) return;
    this.#doc.transact(() => {
      for (const category of this.#doc.getMap("categories").values()) {
        if (!(category instanceof Y.Map)) continue;
        ensureMap(category, "edges");
        for (const node of ensureMap(category, "nodes").values()) {
          if (node instanceof Y.Map) ensureMap(node, "labels");
        }
      }
    });
  }

  read(): LibraryDTO {
    // shortcut: serializes the whole library on each change; read per-category
    // once a library is large enough for typing to lag.
    this.#snapshot ??= snapshotSchema.parse({
      meta: this.#doc.getMap("meta").toJSON(),
      categories: this.#doc.getMap("categories").toJSON(),
      labels: this.#doc.getMap("labels").toJSON(),
    });
    return this.#snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  batch(write: (writer: StoreWriterProtocol) => void): void {
    this.#doc.transact(() => write(new YjsWriter(this.#doc)));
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
    this.#provider?.destroy();
    this.#provider = null;
  }

  close(): void {
    this.#closed = true;
    this.stopSharing();
    this.#listeners.clear();
    void this.#persistence.destroy();
    this.#doc.destroy();
  }
}

export class YjsLibraryStores implements LibraryStoresProtocol {
  readonly #signaling: string[];

  constructor(signaling: string[]) {
    this.#signaling = signaling;
  }

  open(id: Id): LibraryStoreProtocol {
    return new YjsLibraryStore(id, this.#signaling);
  }

  destroy(id: Id): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName(id));
      request.addEventListener("success", () => resolve());
      request.addEventListener("error", () => reject(request.error));
    });
  }
}
