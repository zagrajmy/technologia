import "fake-indexeddb/auto";
import type { Doc } from "yjs";

import { expect, it, vi } from "vitest";
import * as Y from "yjs";
import * as z from "zod";

import type { StoreWriterProtocol } from "../../../src/pacts/library";

import { YjsLibraryStores } from "../../../src/links/library/yjs";

interface Peers {
  webrtcPeers: string[];
  bcPeers: string[];
}

// y-webrtc allows one provider for each room in a process, so two real peers cannot meet in one test.
const providers = vi.hoisted(() => {
  class FakeProvider {
    static readonly made: FakeProvider[] = [];
    readonly room: string;
    readonly doc: Doc;
    readonly options: unknown;
    readonly disconnect = vi.fn<() => void>();
    readonly destroy = vi.fn<() => void>();
    peers: (event: Peers) => void = () => {};

    constructor(room: string, doc: Doc, options: unknown) {
      this.room = room;
      this.doc = doc;
      this.options = options;
      FakeProvider.made.push(this);
    }

    on(event: string, handler: (event: Peers) => void): void {
      if (event === "peers") this.peers = handler;
    }
  }
  return FakeProvider;
});

vi.mock("y-webrtc", () => ({ WebrtcProvider: providers }));

const stores = new YjsLibraryStores(["wss://signaling.example"], { steps: 3, pauseMs: 0 });

it("shares a library under a room and a key, and counts the peers of both kinds", () => {
  const store = stores.open(crypto.randomUUID());
  const onPeers = vi.fn<(count: number) => void>();

  store.share("room", "key", onPeers);

  const provider = providers.made.at(-1);
  expect(provider?.room).toBe("room");
  expect(provider?.options).toEqual({ signaling: ["wss://signaling.example"], password: "key" });
  provider?.peers({ webrtcPeers: ["a", "b"], bcPeers: ["c"] });
  expect(onPeers).toHaveBeenCalledExactlyOnceWith(3);
  store.close();
});

it("ends a sharing session before it starts the next one, and when the library closes", () => {
  const store = stores.open(crypto.randomUUID());
  store.share("first", "key", () => {});
  const first = providers.made.at(-1);
  store.share("second", "key", () => {});
  const second = providers.made.at(-1);

  // `destroy` alone leaves the document a moment later; `disconnect` leaves it at once.
  expect(first?.disconnect).toHaveBeenCalledOnce();
  expect(first?.destroy).toHaveBeenCalledOnce();
  expect(second?.disconnect).not.toHaveBeenCalled();
  expect(second?.destroy).not.toHaveBeenCalled();
  store.close();
  expect(second?.disconnect).toHaveBeenCalledOnce();
  expect(second?.destroy).toHaveBeenCalledOnce();
});

it("keeps the document of a library that closes, and destroys it with the library", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.share("room", "key", () => {});
  const doc = providers.made.at(-1)?.doc;
  store.close();
  expect(doc?.isDestroyed).toBe(false);
  await stores.destroy(id);
  expect(doc?.isDestroyed).toBe(true);
});

it("destroys the document of the closed library that makes room for a ninth one", () => {
  const tab = new YjsLibraryStores([], { steps: 3, pauseMs: 0 });
  const docs = Array.from({ length: 9 }, () => {
    const store = tab.open(crypto.randomUUID());
    store.share("room", "key", () => {});
    store.close();
    return providers.made.at(-1)?.doc;
  });
  expect(docs.map((doc) => doc?.isDestroyed)).toEqual([
    true,
    ...Array.from({ length: 8 }, () => false),
  ]);
});

it("destroys the document of a closed library that another tab destroys", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.share("room", "key", () => {});
  const doc = providers.made.at(-1)?.doc;
  await store.loaded();
  store.close();

  await new YjsLibraryStores([], { steps: 3, pauseMs: 0 }).destroy(id);
  expect(doc?.isDestroyed).toBe(true);
});

it.each([
  ["an open library", false],
  ["a library that opened again", true],
])(
  "keeps the document of %s that another tab destroys, until the library closes",
  async (_, again) => {
    const id = crypto.randomUUID();
    const store = stores.open(id);
    store.share("room", "key", () => {});
    const doc = providers.made.at(-1)?.doc;
    await store.loaded();
    if (again) {
      store.close();
      stores.open(id);
      await store.loaded();
    }

    await new YjsLibraryStores([], { steps: 3, pauseMs: 0 }).destroy(id);
    expect(doc?.isDestroyed).toBe(false);
    store.close();
    expect(doc?.isDestroyed).toBe(true);
  },
);

it("leaves the change of a peer in place when it undoes its own step", () => {
  const store = stores.open(crypto.randomUUID());
  store.share("room", "key", () => {});
  const provider = providers.made.at(-1);
  const label = { name: "Peer", sign: "", colour: "#112233" };

  provider?.doc.transact(() => provider.doc.getMap("labels").set("theirs", label), provider);
  expect(store.history()).toEqual({ undo: false, redo: false });

  store.batch((w) => w.put(["labels", "mine"], label));
  provider?.doc.transact(() => provider.doc.getMap("labels").set("later", label), provider);
  store.undo();
  expect(Object.keys(store.read().labels).toSorted()).toEqual(["later", "theirs"]);
  expect(store.history()).toEqual({ undo: false, redo: true });
  store.close();
});

/** A shared store and its document, which meets no other until a test hands it an update. */
function shareStore() {
  const store = stores.open(crypto.randomUUID());
  store.share("room", "key", () => {});
  const doc = providers.made.at(-1)?.doc;
  if (!doc) throw new Error("The store made no provider.");
  return { store, doc };
}

/** A shared store and a second document that syncs with it at once, as a peer would. */
function meetPeer() {
  const { store, doc: local } = shareStore();
  const peer = new Y.Doc();
  local.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "peer") Y.applyUpdate(peer, update, "peer");
  });
  peer.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "peer") Y.applyUpdate(local, update, "peer");
  });
  return { store, peer };
}

const newCategory = { name: "New", pinned: false, nodes: {}, edges: {} };
const mine = { name: "Mine", description: "", x: 0, y: 0, labels: {} };

/** The nodes of the category `c1` as a peer holds them. */
function nodesOf(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  const nodes = doc.getMap<Y.Map<unknown>>("categories").get("c1")?.get("nodes");
  if (!(nodes instanceof Y.Map)) throw new Error("The peer did not receive the category.");
  return nodes as Y.Map<Y.Map<unknown>>;
}

function peerAddsNode(peer: Y.Doc): void {
  const nodes = nodesOf(peer);
  const node = new Y.Map<unknown>();
  node.set("name", "Theirs");
  node.set("description", "");
  node.set("x", 0);
  node.set("y", 0);
  node.set("labels", new Y.Map());
  nodes.set("n1", node);
}

it("keeps what a peer put into a category when the creation of the category is undone", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  peerAddsNode(peer);

  store.undo();

  const category = store.read().categories["c1"];
  expect(category?.name).toBe("");
  expect(Object.keys(category?.nodes ?? {})).toEqual(["n1"]);
  expect(store.history()).toEqual({ undo: false, redo: true });
  store.close();
});

it("keeps the lists of a category that a peer renamed, so a node added later is stored", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  peer.getMap<Y.Map<unknown>>("categories").get("c1")?.set("name", "Renamed");

  store.undo();
  store.batch((w) => w.put(["categories", "c1", "nodes", "n2"], mine));

  store.batch((w) => w.put(["categories", "c1", "edges", "e"], { source: "n2", target: "n2" }));

  expect(Object.keys(store.read().categories["c1"]?.nodes ?? {})).toEqual(["n2"]);
  expect(Object.keys(store.read().categories["c1"]?.edges ?? {})).toEqual(["e"]);
  store.close();
});

/** The node `n1` of the category `c1` as a peer holds it. */
const nodeOf = (doc: Y.Doc) => {
  const found = nodesOf(doc).get("n1");
  if (!found) throw new Error("The peer did not receive the node.");
  return found;
};

it("keeps the labels list of a node that a peer renamed, so a label that a peer adds meanwhile is stored", () => {
  const { store, peer } = meetPeer();
  store.batchUnrecorded((w) => w.put(["categories", "c1"], newCategory));
  store.batch((w) => w.put(["categories", "c1", "nodes", "n1"], mine));
  nodeOf(peer).set("name", "Renamed");
  // A second peer adds a label before it hears of the undo.
  const away = new Y.Doc();
  Y.applyUpdate(away, Y.encodeStateAsUpdate(peer));
  const labels = nodeOf(away).get("labels");
  if (!(labels instanceof Y.Map)) throw new Error("The peer did not receive the labels list.");
  labels.set("L", true);

  store.undo();
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(away));

  expect(store.read().categories["c1"]?.nodes["n1"]).toMatchObject({
    name: "Renamed",
    labels: { L: true },
  });
  store.close();
});

it("makes the labels map of each reference that arrives with its category", () => {
  const { store, peer } = meetPeer();
  const reference = { x: 1, y: 2, ref: { categoryId: "c2", nodeId: "o" } };
  store.batch((w) => w.put(["categories", "c1"], { ...newCategory, nodes: { n1: reference } }));

  expect(nodeOf(peer).toJSON()).toEqual({ ...reference, labels: {} });
  expect(store.read().categories["c1"]?.nodes).toEqual({ n1: reference });

  store.close();
});

it("makes no labels map in a field of a node or in a link", () => {
  const { store, peer } = meetPeer();
  const reference = { x: 1, y: 2, ref: { categoryId: "c2", nodeId: "o" } };
  store.batch((w) => w.put(["categories", "c1"], { ...newCategory, nodes: { n1: reference } }));

  // A field with its own `nodes` record looks like a category.
  const ref = { ...reference.ref, nodes: { n: {} } };
  const link = { source: "n1", target: "n1" };
  store.batch((w) => {
    w.put(["categories", "c1", "nodes", "n1", "ref"], ref);
    w.put(["categories", "c1", "edges", "e"], link);
  });
  expect(nodeOf(peer).toJSON()).toEqual({ ...reference, ref, labels: {} });
  const category = peer.getMap<Y.Map<unknown>>("categories").get("c1")?.toJSON();
  expect(category?.["edges"]).toEqual({ e: link });
  store.close();
});

it("makes the labels map of a node that an older copy holds without one", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  const bare = new Y.Map<unknown>();
  bare.set("x", 1);
  bare.set("y", 2);
  nodesOf(peer).set("n1", bare);

  store.batch((w) => w.put(["categories", "c1", "nodes", "n1", "labels", "L"], true));

  expect(store.read().categories["c1"]?.nodes).toEqual({
    n1: { name: "", description: "", x: 1, y: 2, labels: { L: true } },
  });
  store.close();
});

it("changes nothing for the removal of a label from a node that holds no labels map", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  const bare = new Y.Map<unknown>();
  bare.set("x", 1);
  bare.set("y", 2);
  nodesOf(peer).set("n1", bare);
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.batch((w) => w.remove(["categories", "c1", "nodes", "n1", "labels", "L"]));

  expect(listener).not.toHaveBeenCalled();
  expect(nodeOf(peer).toJSON()).toEqual({ x: 1, y: 2 });
  store.close();
});

it("takes back a category whose node a peer removed after an undo restored it", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  peerAddsNode(peer);
  store.batch((w) => w.remove(["categories", "c1", "nodes", "n1"]));
  store.undo();
  nodesOf(peer).delete("n1");

  store.undo();

  expect(store.read().categories).toEqual({});
  store.close();
});

it("keeps a node that a peer added when the category is restored and its creation is undone", () => {
  const { store, peer } = meetPeer();
  store.batch((w) => w.put(["categories", "c1"], newCategory));
  peerAddsNode(peer);
  store.batch((w) => w.remove(["categories", "c1"]));

  store.undo();
  expect(Object.keys(store.read().categories["c1"]?.nodes ?? {})).toEqual(["n1"]);
  store.undo();

  expect(Object.keys(store.read().categories["c1"]?.nodes ?? {})).toEqual(["n1"]);
  expect(Object.keys(peer.getMap("categories").toJSON())).toEqual(["c1"]);
  store.close();
});

it("leaves a category that a peer made and removed out of what undo keeps", () => {
  const { store, peer } = meetPeer();
  const categories = peer.getMap<Y.Map<unknown>>("categories");
  const theirs = new Y.Map<unknown>();
  theirs.set("nodes", new Y.Map());
  categories.set("c2", theirs);
  categories.delete("c2");
  store.batch((w) => w.put(["categories", "c1"], newCategory));

  store.undo();

  expect(store.read().categories).toEqual({});
  store.close();
});

const target = (json: unknown) => z.object({ ref: z.unknown() }).parse(json).ref;

const refPath = ["categories", "c1", "nodes", "r"] as const;
const refRetarget = { categoryId: "new", nodeId: "b" };

it.each<[string, (w: StoreWriterProtocol) => void]>([
  ["the target alone", (w) => w.put([...refPath, "ref"], refRetarget)],
  ["the whole reference", (w) => w.put(refPath, { x: 0, y: 0, ref: refRetarget })],
])(
  "takes back the target of a reference as a whole when a peer changed a part of it, after a write of %s",
  (_, write) => {
    const { store, peer } = meetPeer();
    store.batchUnrecorded((w) =>
      w.put(["categories", "c1"], {
        name: "C",
        pinned: false,
        nodes: { r: { x: 0, y: 0, ref: { categoryId: "old", nodeId: "a" } } },
        edges: {},
      }),
    );
    store.batch(write);
    const ref = peer
      .getMap<Y.Map<Y.Map<Y.Map<Y.Map<unknown>>>>>("categories")
      .get("c1")
      ?.get("nodes")
      ?.get("r")
      ?.get("ref");
    ref?.set("nodeId", "c");

    store.undo();

    const expected = { categoryId: "old", nodeId: "a" };
    expect(target(store.read().categories["c1"]?.nodes["r"])).toEqual(expected);
    expect(target(peer.getMap<Y.Map<unknown>>("categories").toJSON()["c1"].nodes.r)).toEqual(
      expected,
    );
    store.close();
  },
);

const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from), "peer");

it("keeps what a merge carried whole when two devices write it at once", () => {
  const [first, second] = [shareStore(), shareStore()];
  const r = { x: 0, y: 0, name: "Merged", ref: { categoryId: "c2", nodeId: "a" } };
  first.store.batch((w) => {
    w.put(["categories", "c1"], { ...newCategory, nodes: { r } });
    w.put([...refPath, "description"], "Held");
    w.put([...refPath, "carried"], { description: "", labels: {} });
  });
  send(first.doc, second.doc);

  const ours = { description: "Ours", labels: { l1: true as const } };
  const theirs = { description: "Theirs", labels: { l2: true as const } };
  first.store.batch((w) => w.put([...refPath, "carried"], ours));
  second.store.batch((w) => w.put([...refPath, "carried"], theirs));
  send(first.doc, second.doc);
  send(second.doc, first.doc);

  const held = first.store.read().merged["c1"]?.["r"]?.carried;
  expect([ours, theirs]).toContainEqual(held);
  expect(second.store.read().merged["c1"]?.["r"]?.carried).toEqual(held);
  first.store.close();
  second.store.close();
});

const kept = (json: unknown) => {
  const c1 = z.object({ name: z.string(), nodes: z.record(z.string(), z.unknown()) }).parse(json);
  return { name: c1.name, nodes: Object.keys(c1.nodes).toSorted() };
};

it("keeps a node that a peer added to a category that a load replaced, when the load is undone", () => {
  const { store, peer } = meetPeer();
  const spark = { name: "Spark", description: "", x: 1, y: 2, labels: {} };
  const category = (name: string, id: string) => ({
    name,
    pinned: false,
    nodes: { [id]: spark },
    edges: {},
  });
  store.batchUnrecorded((w) => w.put(["categories", "c1"], category("Old", "a")));
  store.batch((w) => w.put(["categories", "c1"], category("Loaded", "b")));
  peerAddsNode(peer);

  store.undo();

  const expected = { name: "Old", nodes: ["a", "n1"] };
  expect(kept(store.read().categories["c1"])).toEqual(expected);
  expect(kept(peer.getMap("categories").toJSON()["c1"])).toEqual(expected);

  store.redo();
  expect(kept(store.read().categories["c1"])).toEqual({ name: "Loaded", nodes: ["b", "n1"] });
  store.close();
});
