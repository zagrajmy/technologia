import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";

import { YjsLibraryStores } from "../../../src/links/library/yjs";

const stores = new YjsLibraryStores([]);
const node = { name: "Spark", description: "", x: 1, y: 2, labels: {} };

it("reads an empty library before anything is written", () => {
  const store = stores.open(crypto.randomUUID());
  expect(store.read()).toEqual({ meta: { name: "" }, categories: {}, labels: {} });
  store.close();
});

it("writes nested values, single fields and removals", () => {
  const store = stores.open(crypto.randomUUID());
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.batch((w) => {
    w.put(["categories", "c1"], { name: "Fire", pinned: false, nodes: { a: node }, edges: {} });
    w.put(["categories", "c1", "nodes", "a", "labels", "l1"], true);
    w.put(["categories", "c1", "nodes", "a", "x"], 50);
    w.put(["categories", "c1", "nodes", "b"], node);
    w.remove(["categories", "c1", "nodes", "b"]);
  });

  expect(listener).toHaveBeenCalledOnce();
  expect(store.read().categories).toEqual({
    c1: {
      name: "Fire",
      pinned: false,
      nodes: { a: { ...node, x: 50, labels: { l1: true } } },
      edges: {},
    },
  });
  store.close();
});

it("returns the same snapshot until the library changes", () => {
  const store = stores.open(crypto.randomUUID());
  const before = store.read();
  expect(store.read()).toBe(before);
  store.batch((w) => w.put(["meta", "name"], "Mine"));
  expect(store.read()).not.toBe(before);
  store.close();
});

it("drops a write whose parent is gone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "deleted", "nodes", "a", "x"], 5));
  expect(store.read().categories).toEqual({});
  store.close();
});

it("keeps a library on the device between sessions and forgets a destroyed one", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  first.batch((w) => w.put(["meta", "name"], "Mine"));
  // y-indexeddb writes after the update event; closing at once would lose the write.
  await new Promise((resolve) => setTimeout(resolve, 50));
  first.close();

  const second = stores.open(id);
  await vi.waitFor(() => expect(second.read().meta.name).toBe("Mine"));
  second.close();

  await stores.destroy(id);
  const third = stores.open(id);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(third.read().meta.name).toBe("");
  third.close();
});

it("reads a copy with missing or wrong fields as a complete library", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    // What a copy from an older version, or a careless peer, can hold.
    w.put(["categories", "bare"], { name: "Magic", pinned: false });
    w.put(["categories", "odd"], { name: 7, nodes: { a: { name: "Spark", x: "left" } } });
    w.put(["labels", "l1"], { name: "owned" });
  });

  expect(store.read()).toEqual({
    meta: { name: "" },
    categories: {
      bare: { name: "Magic", pinned: false, nodes: {}, edges: {} },
      odd: {
        name: "",
        pinned: false,
        nodes: { a: { name: "Spark", description: "", x: 0, y: 0, labels: {} } },
        edges: {},
      },
    },
    labels: { l1: { name: "owned", sign: "", colour: "#495057" } },
  });
  store.close();
});

it("accepts new nodes in a category saved without a place for them", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  // The shape an older version saved: no `nodes`, no `edges`.
  first.batch((w) => w.put(["categories", "c1"], { name: "Magic", pinned: false }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  first.close();

  const second = stores.open(id);
  await vi.waitFor(() => expect(second.read().categories.c1?.name).toBe("Magic"));
  second.batch((w) => {
    w.put(["categories", "c1", "nodes", "a"], node);
    w.put(["categories", "c1", "edges", "a>a"], { source: "a", target: "a" });
  });

  expect(second.read().categories.c1).toEqual({
    name: "Magic",
    pinned: false,
    nodes: { a: node },
    edges: { "a>a": { source: "a", target: "a" } },
  });
  second.close();
});
