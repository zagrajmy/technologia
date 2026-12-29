import "fake-indexeddb/auto";
import type { Doc } from "yjs";

import { expect, it, vi } from "vitest";
import * as Y from "yjs";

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

it("destroys the document when the library closes", () => {
  const store = stores.open(crypto.randomUUID());
  store.share("room", "key", () => {});
  const doc = providers.made.at(-1)?.doc;
  expect(doc?.isDestroyed).toBe(false);
  store.close();
  expect(doc?.isDestroyed).toBe(true);
});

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

it("keeps what a peer put into a category when the creation of the category is undone", () => {
  const store = stores.open(crypto.randomUUID());
  store.share("room", "key", () => {});
  const local = providers.made.at(-1)?.doc;
  const peer = new Y.Doc();
  if (!local) throw new Error("The store made no provider.");
  local.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "peer") Y.applyUpdate(peer, update, "peer");
  });
  peer.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "peer") Y.applyUpdate(local, update, "peer");
  });

  store.batch((w) =>
    w.put(["categories", "c1"], { name: "New", pinned: false, nodes: {}, edges: {} }),
  );
  const nodes = peer.getMap<Y.Map<unknown>>("categories").get("c1")?.get("nodes");
  if (!(nodes instanceof Y.Map)) throw new Error("The peer did not receive the category.");
  const node = new Y.Map<unknown>();
  node.set("name", "Theirs");
  node.set("description", "");
  node.set("x", 0);
  node.set("y", 0);
  node.set("labels", new Y.Map());
  nodes.set("n1", node);

  store.undo();

  const category = store.read().categories["c1"];
  expect(category?.name).toBe("");
  expect(Object.keys(category?.nodes ?? {})).toEqual(["n1"]);
  expect(store.history()).toEqual({ undo: false, redo: true });
  store.close();
});
