import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";

import type { StoreWriterProtocol } from "../../../src/pacts/library";

import { YjsLibraryStores } from "../../../src/links/library/yjs";

/** Writes what the store's types refuse: what an older copy or a careless peer can hold. */
const putRaw = (w: StoreWriterProtocol, path: string[], value: unknown): void => {
  Reflect.apply(w.put, w, [path, value]);
};

/** One tab: it keeps in memory the libraries that it closed. */
const tab = (pauseMs = 0) => new YjsLibraryStores([], { steps: 3, pauseMs });
const stores = tab();
const node = { name: "Spark", description: "", x: 1, y: 2, labels: {} };

it("reads an empty library before anything is written", () => {
  const store = stores.open(crypto.randomUUID());
  expect(store.read()).toEqual({
    merged: {},
    meta: { name: "" },
    theme: { preset: "device", grid: true },
    themes: {},
    categories: {},
    labels: {},
    texts: {},
  });
  store.close();
});

it("writes a text, changes its fields, reads no other size, and removes it", () => {
  const store = stores.open(crypto.randomUUID());
  const heading = { categoryId: "c1", text: "Fire", x: 1, y: 2, size: "heading" as const };
  store.batch((w) => {
    w.put(["texts", "t1"], heading);
    w.put(["texts", "t2"], heading);
    w.put(["texts", "t1", "text"], "Flame");
    w.put(["texts", "t1", "x"], 50);
    w.put(["texts", "t1", "size"], "note");
    w.remove(["texts", "t2"]);
  });
  expect(store.read().texts).toStrictEqual({
    t1: { categoryId: "c1", text: "Flame", x: 50, y: 2, size: "note" },
  });

  store.batch((w) => {
    putRaw(w, ["texts", "t1", "size"], "huge");
    putRaw(w, ["texts", "t3"], { categoryId: "c1" });
    putRaw(w, ["texts", "bad"], { text: "No category" });
  });
  // A left-out entry has no key at all, which only the strict comparison checks.
  expect(store.read().texts).toStrictEqual({
    t1: { categoryId: "c1", text: "Flame", x: 50, y: 2, size: "note" },
    t3: { categoryId: "c1", text: "", x: 0, y: 0, size: "note" },
  });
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

it("reads again only the category that a change touches", () => {
  const store = stores.open(crypto.randomUUID());
  const empty = { name: "Fire", pinned: false, nodes: {}, edges: {} };
  const reference = { x: 1, y: 2, ref: { categoryId: "c1", nodeId: "a" } };
  store.batch((w) => {
    w.put(["categories", "c1"], { ...empty, nodes: { a: node } });
    w.put(["categories", "c2"], { ...empty, nodes: { b: node } });
    w.put(["categories", "c2", "nodes", "b"], reference);
    w.put(["labels", "l1"], { name: "Hot", sign: "H", colour: "#ff0000" });
  });
  const before = store.read();

  store.batch((w) => w.put(["categories", "c1", "nodes", "a", "labels", "l1"], true));
  const labelled = store.read();
  expect(labelled.categories.c1?.nodes.a).toEqual({ ...node, labels: { l1: true } });
  expect(labelled.categories.c2).toBe(before.categories.c2);
  expect(labelled.merged.c2).toBe(before.merged.c2);
  expect(labelled.labels).toBe(before.labels);

  store.batch((w) => w.put(["labels", "l1", "name"], "Warm"));
  const renamed = store.read();
  expect(renamed.labels.l1?.name).toBe("Warm");
  expect(renamed.categories.c1).toBe(labelled.categories.c1);

  store.batch((w) => w.remove(["categories", "c1"]));
  expect(Object.keys(store.read().categories)).toEqual(["c2"]);
  store.undo();
  expect(store.read().categories.c1).toEqual(renamed.categories.c1);
  store.close();
});

it("leaves out an entry that is no category, and one with the name of the prototype", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    putRaw(w, ["categories", "bad"], "Fire");
    putRaw(w, ["categories", "__proto__"], { name: "Fire" });
  });
  const { categories, merged } = store.read();
  expect(categories).toStrictEqual({});
  expect(Object.getPrototypeOf(categories)).toBe(Object.prototype);
  expect(merged).toStrictEqual({});
  store.close();
});

it("writes the shape of a node, reads no other shape, and removes it", () => {
  const store = stores.open(crypto.randomUUID());
  const shape = ["categories", "c1", "nodes", "a", "shape"] as const;
  const nodes = () => store.read().categories.c1?.nodes;
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "Fire", pinned: false, nodes: { a: node }, edges: {} });
    w.put(shape, "pill");
  });
  expect(nodes()).toStrictEqual({ a: { ...node, shape: "pill" } });

  store.batch((w) => putRaw(w, [...shape], "star"));
  expect(nodes()).toEqual({ a: node });

  store.batch((w) => w.remove(shape));
  expect(nodes()).toStrictEqual({ a: node });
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

it("makes no labels map under a node that is gone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "", pinned: false, nodes: {}, edges: {} });
    w.put(["categories", "c1", "nodes", "gone", "labels", "L"], true);
  });
  expect(store.read().categories.c1?.nodes).toEqual({});
  store.close();
});

it("makes no labels map where a record is named labels and is gone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "", pinned: false, nodes: {}, edges: {} });
    w.put(["categories", "c1", "nodes", "labels", "labels", "L"], true);
    w.put(["categories", "labels", "nodes", "a", "labels", "L"], true);
  });
  expect(store.read().categories).toEqual({
    c1: { name: "", pinned: false, nodes: {}, edges: {} },
  });
  store.close();
});

it("drops a removal whose parent is gone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.remove(["categories", "deleted", "nodes", "a"]));
  expect(store.read().categories).toEqual({});
  store.close();
});

it("keeps a library on the device between sessions and forgets a destroyed one", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  first.batch((w) => w.put(["meta", "name"], "Mine"));
  // A library that closes before the device gave its copy loses the write.
  await first.loaded();
  first.close();

  const second = tab().open(id);
  await vi.waitFor(() => expect(second.read().meta.name).toBe("Mine"));
  second.close();

  const other = stores.open(crypto.randomUUID());
  await other.loaded();
  expect(other.read().meta.name).toBe("");
  other.close();

  await stores.destroy(id);
  const third = tab().open(id);
  await third.loaded();
  expect(third.read().meta.name).toBe("");
  third.close();
});

const label = { name: "Mine", sign: "", colour: "#112233" };

it("keeps the history of a library that closes, and makes the first change after the return a step of its own", () => {
  const paused = tab(60_000);
  const id = crypto.randomUUID();
  const store = paused.open(id);
  store.batch((w) => w.put(["labels", "before"], label));
  store.close();

  const back = paused.open(id);
  expect(back.history()).toEqual({ undo: true, redo: false });
  back.batch((w) => w.put(["labels", "after"], label));
  back.undo();
  expect(Object.keys(back.read().labels)).toEqual(["before"]);
  back.undo();
  expect(back.read().labels).toEqual({});
  expect(back.history()).toEqual({ undo: false, redo: true });
  back.close();
});

it("keeps the history of the last eight closed libraries and ends that of the older ones", () => {
  const paused = tab(60_000);
  const ids = Array.from({ length: 9 }, () => crypto.randomUUID());
  for (const id of ids) {
    const store = paused.open(id);
    store.batch((w) => w.put(["labels", "l1"], label));
    store.close();
  }

  const histories = ids.toReversed().map((id) => {
    const back = paused.open(id);
    const { undo } = back.history();
    back.close();
    return undo;
  });
  expect(histories).toEqual([...Array.from({ length: 8 }, () => true), false]);
});

it("tells the listeners of a library that opened again, and not those from before", () => {
  const id = crypto.randomUUID();
  const before = vi.fn<() => void>();
  const store = stores.open(id);
  store.subscribe(before);
  store.close();

  const after = vi.fn<() => void>();
  const back = stores.open(id);
  back.subscribe(after);
  back.batch((w) => w.put(["labels", "l1"], label));
  expect(before).not.toHaveBeenCalled();
  expect(after).toHaveBeenCalledOnce();
  back.close();
});

it("gives a library that opens again what another tab wrote, and undo leaves it in place", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.batch((w) => w.put(["labels", "mine"], label));
  await store.loaded();
  store.close();

  const other = tab().open(id);
  await other.loaded();
  other.batch((w) => w.put(["labels", "theirs"], label));

  // The write of the other tab reaches the device a moment later.
  await vi.waitFor(async () => {
    const third = tab().open(id);
    await third.loaded();
    const kept = Object.keys(third.read().labels);
    third.close();
    expect(kept).toContain("theirs");
  });
  const back = stores.open(id);
  expect(back.read().labels.theirs).toBeUndefined();
  await back.loaded();
  expect(back.read().labels.theirs).toEqual(label);
  back.undo();
  expect(Object.keys(back.read().labels)).toEqual(["theirs"]);
  expect(back.history()).toEqual({ undo: false, redo: true });
  back.close();
  other.close();
});

it("ends the history of a library that it destroys", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.batch((w) => w.put(["labels", "l1"], label));
  await store.loaded();
  store.close();

  await stores.destroy(id);
  const back = stores.open(id);
  await back.loaded();
  expect(back).not.toBe(store);
  expect(back.read().labels).toEqual({});
  expect(back.history()).toEqual({ undo: false, redo: false });
  back.close();
});

it("ends a closed library that another tab destroys", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.batch((w) => w.put(["labels", "l1"], label));
  await store.loaded();
  store.close();

  await tab().destroy(id);
  const back = stores.open(id);
  await back.loaded();
  expect(back.read().labels).toEqual({});
  expect(back.history()).toEqual({ undo: false, redo: false });
  back.close();
});

it("ends an open library that another tab destroys once it closes", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  store.batch((w) => w.put(["labels", "l1"], label));
  await store.loaded();
  await tab().destroy(id);

  store.close();
  const back = stores.open(id);
  await back.loaded();
  expect(back).not.toBe(store);
  expect(back.read().labels).toEqual({});
  expect(back.history()).toEqual({ undo: false, redo: false });
  back.close();
});

it("opens a library again after one read of the device copy failed", async () => {
  const id = crypto.randomUUID();
  const store = stores.open(id);
  await store.loaded();
  store.close();

  const refuse = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementationOnce(() => {
    throw new Error("The device refused the read.");
  });
  const failed = stores.open(id);
  await expect(failed.loaded()).rejects.toThrow("The device refused the read.");
  refuse.mockRestore();
  failed.close();

  const back = stores.open(id);
  await expect(back.loaded()).resolves.toBeUndefined();
  back.close();
});

it("reads a copy with missing or wrong fields as a complete library", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    putRaw(w, ["categories", "bare"], { name: "Magic", pinned: false });
    putRaw(w, ["categories", "odd"], { name: 7, nodes: { a: { name: "Spark", x: "left" } } });
    putRaw(w, ["labels", "l1"], { name: "owned" });
    putRaw(w, ["meta", "name"], null);
  });

  expect(store.read()).toEqual({
    merged: {},
    meta: { name: "" },
    theme: { preset: "device", grid: true },
    themes: {},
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
    texts: {},
  });
  store.close();
});

it("leaves out a malformed entry and keeps the valid ones beside it", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    putRaw(w, ["categories", "good"], {
      name: "Fire",
      pinned: false,
      nodes: { a: node, bad: 7 },
      edges: { "a>b": { source: "a", target: "b" }, broken: { source: "a" } },
    });
    putRaw(w, ["categories", "bad"], 7);
    putRaw(w, ["labels", "l1"], { name: "owned", sign: "★", colour: "#d9480f" });
    putRaw(w, ["labels", "url"], { name: "", sign: "", colour: "url(https://other.example/a)" });
    putRaw(w, ["labels", "bad"], "owned");
  });

  // A left-out entry has no key at all, which only the strict comparison checks.
  expect(store.read()).toStrictEqual({
    merged: {},
    meta: { name: "" },
    theme: { preset: "device", grid: true },
    themes: {},
    categories: {
      good: {
        name: "Fire",
        pinned: false,
        nodes: { a: node },
        edges: { "a>b": { source: "a", target: "b" } },
      },
    },
    // A label colour becomes a CSS value, so one that is not a hex colour reads as the default.
    labels: {
      l1: { name: "owned", sign: "★", colour: "#d9480f" },
      url: { name: "", sign: "", colour: "#495057" },
    },
    texts: {},
  });
  store.close();
});

it("keeps a reference with its original and leaves out one that names no node", () => {
  const store = stores.open(crypto.randomUUID());
  const reference = { x: 1, y: 2, ref: { categoryId: "c1", nodeId: "a" } };
  store.batch((w) => {
    w.put(["categories", "c2"], { name: "", pinned: false, nodes: { r: reference }, edges: {} });
    putRaw(w, ["categories", "c2", "nodes", "old"], { ...node, ...reference, name: "" });
    putRaw(w, ["categories", "c2", "nodes", "bad"], { ...node, ref: { categoryId: "c1" } });
    putRaw(w, ["categories", "c2", "nodes", "told"], { ...node, ...reference, description: "d" });
    putRaw(w, ["categories", "c2", "nodes", "marked"], {
      ...node,
      ...reference,
      labels: { l: true },
    });
    putRaw(w, ["categories", "c2", "nodes", "full"], {
      ...reference,
      name: "",
      description: "d",
      carried: { description: "c", labels: { l: true } },
    });
    putRaw(w, ["categories", "c2", "nodes", "bare"], {
      ...reference,
      name: "",
      carried: { description: "", labels: {} },
    });
  });

  // A merged node keeps its data under its reference, and the snapshot holds it apart from the node.
  expect(store.read().categories.c2?.nodes).toEqual({
    r: reference,
    old: reference,
    told: reference,
    marked: reference,
    full: reference,
    bare: reference,
  });
  expect(store.read().merged).toEqual({
    c2: {
      old: { description: "", labels: {} },
      told: { description: "d", labels: {} },
      marked: { description: "", labels: { l: true } },
      full: { description: "d", labels: {}, carried: { description: "c", labels: { l: true } } },
      // A merged node keeps its name, so one with no content is listed too.
      bare: { description: "", labels: {}, carried: { description: "", labels: {} } },
    },
  });
  store.close();
});

it("keeps the data of a node under its reference and shows it again when the reference goes", () => {
  const store = stores.open(crypto.randomUUID());
  const original = { categoryId: "c1", nodeId: "a" };
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "", pinned: false, nodes: { a: node }, edges: {} });
    w.put(["categories", "c2"], { name: "", pinned: false, nodes: { b: node }, edges: {} });
    w.put(["categories", "c2", "nodes", "b", "ref"], original);
  });
  expect(store.read().categories.c2?.nodes.b).toEqual({ x: 1, y: 2, ref: original });

  store.batch((w) => w.remove(["categories", "c2", "nodes", "b", "ref"]));
  expect(store.read().categories.c2?.nodes.b).toEqual(node);
  store.close();
});

it("holds nothing under a reference that is written over a reference", () => {
  const store = stores.open(crypto.randomUUID());
  const reference = { x: 1, y: 2, ref: { categoryId: "c1", nodeId: "a" } };
  const category = { name: "", pinned: false, nodes: { b: reference }, edges: {} };
  store.batch((w) => w.put(["categories", "c2"], category));
  store.batch((w) => w.put(["categories", "c2"], category));
  expect(store.read().merged).toEqual({});
  store.close();
});

it("counts an empty description as carried when a reference is written over a node without one", () => {
  const store = stores.open(crypto.randomUUID());
  const reference = { x: 1, y: 2, ref: { categoryId: "c1", nodeId: "a" } };
  const category = { name: "", pinned: false, nodes: { b: reference }, edges: {} };
  store.batch((w) => w.put(["categories", "c2"], category));
  store.batch((w) => w.put(["categories", "c2"], category));

  store.batch((w) => w.put(["categories", "c2", "nodes", "b", "name"], "Spark"));
  const held = { description: "", labels: {} };
  expect(store.read().merged).toEqual({ c2: { b: { ...held, carried: held } } });
  store.close();
});

it("keeps the data of a node when a reference is written over it", () => {
  const store = stores.open(crypto.randomUUID());
  const original = { categoryId: "c1", nodeId: "a" };
  const full = { ...node, description: "d", labels: { l: true as const } };
  const carried = { description: "c", labels: {} };
  const reference = { x: 3, y: 4, ref: original };
  const written = { name: "", pinned: false, nodes: { b: reference, ref: node }, edges: {} };
  store.batch((w) => {
    w.put(["categories", "c2"], { ...written, nodes: { b: full, gone: node, ref: node } });
    w.put(["categories", "c2", "nodes", "b", "ref"], original);
    w.put(["categories", "c2", "nodes", "b", "carried"], carried);
  });

  store.batch((w) => w.put(["categories", "c2"], written));
  // A node that the written category does not hold goes, also beside a node with the id `ref`.
  expect(store.read().categories.c2?.nodes).toEqual({ b: reference, ref: node });
  expect(store.read().merged).toEqual({
    c2: {
      b: {
        description: "d",
        labels: { l: true },
        carried: { description: "d", labels: { l: true } },
      },
    },
  });

  store.batch((w) => w.put(["categories", "c2", "nodes", "b"], reference));
  store.batch((w) => w.remove(["categories", "c2", "nodes", "b", "ref"]));
  expect(store.read().categories.c2?.nodes.b).toEqual({ ...full, x: 3, y: 4 });
  store.close();
});

it("reads the mark of a hidden merged node, and shows a reference that is written over the node", () => {
  const store = stores.open(crypto.randomUUID());
  const reference = { x: 1, y: 2, ref: { categoryId: "c1", nodeId: "a" } };
  const held = { description: "", labels: {} };
  const written = { name: "", pinned: false, nodes: { b: reference, c: reference }, edges: {} };
  store.batch((w) => {
    w.put(["categories", "c2"], { ...written, nodes: { b: node, c: node } });
    for (const id of ["b", "c"]) {
      w.put(["categories", "c2", "nodes", id, "ref"], reference.ref);
      w.put(["categories", "c2", "nodes", id, "hidden"], true);
    }
    putRaw(w, ["categories", "c2", "nodes", "c", "hidden"], "yes");
  });
  // A mark that is not `true` is no mark.
  expect(store.read().merged).toEqual({ c2: { b: { ...held, hidden: true }, c: held } });

  store.batch((w) => w.remove(["categories", "c2", "nodes", "b", "hidden"]));
  expect(store.read().merged.c2?.b).toEqual(held);

  store.batch((w) => {
    w.put(["categories", "c2", "nodes", "b", "hidden"], true);
    w.put(["categories", "c2"], written);
  });
  expect(store.read().merged.c2?.b).toEqual({ ...held, carried: held });
  store.close();
});

it("keeps a theme, takes a replaced colour back, and reads a broken theme as the look of today", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["theme", "preset"], "night");
    w.put(["theme", "grid"], false);
    w.put(["theme", "node"], "#123456");
    w.put(["theme", "text"], "#ffffff");
    w.remove(["theme", "text"]);
  });
  expect(store.read().theme).toEqual({ preset: "night", grid: false, node: "#123456" });

  store.batch((w) => {
    putRaw(w, ["theme", "preset"], "neon");
    putRaw(w, ["theme", "grid"], "no");
    putRaw(w, ["theme", "node"], "red;x:url(a)");
  });
  expect(store.read().theme).toEqual({ preset: "device", grid: true });
  store.close();
});

it("keeps a saved theme and deletes it", () => {
  const store = stores.open(crypto.randomUUID());
  const mine = { name: "Mine", preset: "paper", link: "#abcdef" } as const;
  store.batch((w) => w.put(["themes", "t1"], mine));
  expect(store.read().themes).toEqual({ t1: mine });
  store.batch((w) => w.remove(["themes", "t1"]));
  expect(store.read().themes).toEqual({});
  store.close();
});

it("holds what the device kept once it is loaded", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  first.batch((w) => w.put(["meta", "name"], "Kept"));
  await first.loaded();
  // The write reaches the device a moment after the document.
  await vi.waitFor(async () => {
    const again = tab().open(id);
    await again.loaded();
    const { name } = again.read().meta;
    again.close();
    expect(name).toBe("Kept");
  });
  first.close();
});

it("tells no listener after it closes", () => {
  const store = stores.open(crypto.randomUUID());
  const listener = vi.fn<() => void>();
  store.subscribe(listener);
  store.close();
  store.batch((w) => w.put(["meta", "name"], "Mine"));
  expect(listener).not.toHaveBeenCalled();
});

it("tells no further listener once one of them closes the library", () => {
  const store = stores.open(crypto.randomUUID());
  const listener = vi.fn<() => void>();
  store.subscribe(() => store.close());
  store.subscribe(listener);
  store.batch((w) => w.put(["meta", "name"], "Mine"));
  expect(listener).not.toHaveBeenCalled();
});

it("stops telling a listener that left", () => {
  const store = stores.open(crypto.randomUUID());
  const listener = vi.fn<() => void>();
  store.subscribe(listener)();
  store.batch((w) => w.put(["meta", "name"], "Mine"));
  expect(listener).not.toHaveBeenCalled();
  store.close();
});

it("drops a write under a value that holds no fields", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["meta", "name"], "Mine");
    putRaw(w, ["meta", "name", "first"], "M");
  });
  expect(store.read().meta).toEqual({ name: "Mine" });
  store.close();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("fails to forget a library when the browser refuses to delete its data", async () => {
  const refused = new Error("refused");
  const request = Object.assign(new EventTarget(), { error: refused });
  vi.stubGlobal("indexedDB", {
    deleteDatabase: () => {
      queueMicrotask(() => request.dispatchEvent(new Event("error")));
      return request;
    },
  });
  await expect(stores.destroy(crypto.randomUUID())).rejects.toBe(refused);
});

const fire = { name: "Fire", pinned: false, nodes: { a: node, b: node }, edges: {} };

it("has no step in a new library, and undo and redo then change nothing", () => {
  const store = stores.open(crypto.randomUUID());
  const before = store.read();
  expect(store.history()).toEqual({ undo: false, redo: false });
  store.undo();
  store.redo();
  expect(store.read()).toBe(before);
  store.close();
});

it("undoes the removal of a node with its links, and redoes it", () => {
  const store = stores.open(crypto.randomUUID());
  const linked = { ...fire, edges: { e: { source: "a", target: "b" } } };
  store.batch((w) => w.put(["categories", "c1"], linked));
  store.batch((w) => {
    w.remove(["categories", "c1", "nodes", "b"]);
    w.remove(["categories", "c1", "edges", "e"]);
  });
  expect(store.read().categories.c1).toEqual({ ...fire, nodes: { a: node } });
  expect(store.history()).toEqual({ undo: true, redo: false });

  store.undo();
  expect(store.read().categories.c1).toEqual(linked);
  expect(store.history()).toEqual({ undo: true, redo: true });

  store.redo();
  expect(store.read().categories.c1).toEqual({ ...fire, nodes: { a: node } });
  expect(store.history()).toEqual({ undo: true, redo: false });
  store.close();
});

it("undoes a batch as one step in every part of the content, and leaves the library name", () => {
  const store = stores.open(crypto.randomUUID());
  const empty = store.read();
  store.batch((w) => {
    w.put(["meta", "name"], "Mine");
    w.put(["theme", "preset"], "night");
    w.put(["themes", "t1"], { preset: "paper", name: "Calm" });
    w.put(["categories", "c1"], fire);
    w.put(["labels", "l1"], { name: "Done", sign: "", colour: "#112233" });
  });

  store.undo();
  expect(store.read()).toEqual({ ...empty, meta: { name: "Mine" } });
  expect(store.history()).toEqual({ undo: false, redo: true });
  store.close();
});

it("records no step for a change of the library name alone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["meta", "name"], "Mine"));
  expect(store.history()).toEqual({ undo: false, redo: false });
  store.close();
});

it("leaves an unrecorded batch out of the history, and keeps the step to redo", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  store.undo();
  store.batchUnrecorded((w) =>
    w.put(["labels", "l1"], { name: "Fix", sign: "", colour: "#112233" }),
  );
  expect(store.history()).toEqual({ undo: false, redo: true });

  store.redo();
  expect(Object.keys(store.read().categories)).toEqual(["c1"]);
  store.undo();
  expect(store.read().categories).toEqual({});
  expect(Object.keys(store.read().labels)).toEqual(["l1"]);
  store.close();
});

it("tells its listeners about an undo and a redo that change nothing in the content", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  store.batchUnrecorded((w) => w.remove(["categories", "c1"]));
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.undo();
  expect(listener).toHaveBeenCalledOnce();
  expect(store.history()).toEqual({ undo: false, redo: false });

  store.redo();
  expect(listener).toHaveBeenCalledTimes(2);
  store.close();
});

it("tells its listeners once about an undo that changes the content", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.undo();
  expect(listener).toHaveBeenCalledOnce();
  store.redo();
  expect(listener).toHaveBeenCalledTimes(2);
  // A write after a move through the history reaches the listeners again.
  store.batch((w) => w.put(["categories", "c1", "name"], "Embers"));
  expect(listener).toHaveBeenCalledTimes(3);
  store.close();
});

it("changes nothing when a write of one field holds the value that the field already has", () => {
  const store = stores.open(crypto.randomUUID());
  store.batchUnrecorded((w) => w.put(["categories", "c1"], fire));
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.batch((w) => w.put(["categories", "c1", "name"], fire.name));

  expect(listener).not.toHaveBeenCalled();
  expect(store.history()).toEqual({ undo: false, redo: false });
  store.close();
});

it("drops the steps to redo when a new step follows an undo", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  store.undo();
  store.batch((w) => w.put(["categories", "c2"], fire));
  expect(store.history()).toEqual({ undo: true, redo: false });
  store.close();
});

it("keeps only the last steps, up to its limit", () => {
  const store = stores.open(crypto.randomUUID());
  for (const id of ["c1", "c2", "c3", "c4"]) store.batch((w) => w.put(["categories", id], fire));
  store.undo();
  store.undo();
  expect(store.history().undo).toBe(true);
  store.undo();
  expect(store.history()).toEqual({ undo: false, redo: true });
  expect(Object.keys(store.read().categories)).toEqual(["c1"]);
  store.close();
});

it("makes one step of the batches that follow one another within the pause", async () => {
  // Yjs reads a clock that fake timers do not reach, so the test waits for real.
  const store = new YjsLibraryStores([], { steps: 3, pauseMs: 200 }).open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  store.batch((w) => w.put(["categories", "c2"], fire));
  await new Promise((resolve) => setTimeout(resolve, 250));
  store.batch((w) => w.put(["categories", "c3"], fire));

  store.undo();
  expect(Object.keys(store.read().categories)).toEqual(["c1", "c2"]);
  store.undo();
  expect(store.read().categories).toEqual({});
  expect(store.history().undo).toBe(false);
  store.close();
});

it("numbers each step, and names the step that undo would take back", () => {
  const store = stores.open(crypto.randomUUID());
  expect(store.endStep()).toBe(0);
  store.batch((w) => w.put(["categories", "c1"], fire));
  const first = store.endStep();
  expect(first).toBeGreaterThan(0);
  store.batchUnrecorded((w) => w.put(["categories", "c0"], fire));
  expect(store.endStep()).toBe(first);
  store.batch((w) => w.put(["categories", "c2"], fire));
  const second = store.endStep();
  expect(second).toBeGreaterThan(first);

  store.undo();
  expect(store.endStep()).toBe(first);
  store.redo();
  expect(store.endStep()).toBeGreaterThan(second);
  store.undo();
  store.undo();
  expect(store.endStep()).toBe(0);
  store.close();
});

it("starts a new step after the end of one, within the pause too", () => {
  const store = tab(60_000).open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  const first = store.endStep();
  store.batch((w) => w.put(["categories", "c2"], fire));
  store.batch((w) => w.put(["categories", "c3"], fire));
  expect(store.endStep()).toBeGreaterThan(first);
  store.undo();
  expect(Object.keys(store.read().categories)).toEqual(["c1"]);
  store.close();
});

it("takes back no step up to the given one, and keeps them all", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  const first = store.endStep();
  expect(store.undo(first)).toBe(false);
  store.batch((w) => w.put(["categories", "c2"], fire));
  // The step above the bound has no effect left, and the listeners still see the steps below it.
  store.batchUnrecorded((w) => w.remove(["categories", "c2"]));
  const seen: boolean[] = [];
  store.subscribe(() => seen.push(store.history().undo));

  expect(store.undo(first)).toBe(false);
  expect(seen).toEqual([true]);
  expect(store.endStep()).toBe(first);
  expect(store.undo()).toBe(true);
  expect(store.read().categories).toEqual({});
  store.close();
});

it("records no step for what the device kept", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  first.batch((w) => w.put(["categories", "c1"], fire));
  await first.loaded();
  await vi.waitFor(async () => {
    const again = tab().open(id);
    await again.loaded();
    const kept = Object.keys(again.read().categories);
    const history = again.history();
    again.close();
    expect(kept).toEqual(["c1"]);
    expect(history).toEqual({ undo: false, redo: false });
  });
  first.close();
});

it("redoes the removal of a node after a reload, and leaves no empty node", async () => {
  const id = crypto.randomUUID();
  const first = stores.open(id);
  first.batch((w) => w.put(["categories", "c1"], fire));
  await first.loaded();
  const again = await vi.waitFor(async () => {
    const reopened = tab().open(id);
    await reopened.loaded();
    if (!reopened.read().categories.c1) {
      reopened.close();
      throw new Error("not saved yet");
    }
    return reopened;
  });

  again.batch((w) => w.remove(["categories", "c1", "nodes", "a"]));
  again.undo();
  expect(again.read().categories.c1?.nodes.a).toEqual(node);

  again.redo();
  expect(again.read().categories.c1?.nodes).toEqual({ b: node });
  again.close();
  first.close();
});

it("writes over an existing category: it holds what was put, and an equal write changes nothing", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => w.put(["categories", "c1"], fire));
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.batch((w) => w.put(["categories", "c1"], fire));
  expect(listener).not.toHaveBeenCalled();

  const moved = { ...node, x: 9, labels: { l1: true as const } };
  store.batch((w) => w.put(["categories", "c1"], { ...fire, name: "Ice", nodes: { a: moved } }));
  expect(store.read().categories.c1).toEqual({ ...fire, name: "Ice", nodes: { a: moved } });

  const ref = { x: 3, y: 4, ref: { categoryId: "c2", nodeId: "z" } };
  store.batch((w) => w.put(["categories", "c1", "nodes", "a"], ref));
  expect(store.read().categories.c1?.nodes).toEqual({ a: ref });
  store.close();
});

it("puts a value that holds no fields in the place of a category", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["categories", "c1"], fire);
    w.put(["categories", "c2"], fire);
  });
  store.batch((w) => {
    putRaw(w, ["categories", "c1"], 7);
    putRaw(w, ["categories", "c2"], null);
  });
  expect(store.read().categories).toEqual({});
  store.close();
});

it("changes nothing for a write that is no label, under a list that is gone", () => {
  const store = stores.open(crypto.randomUUID());
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "", pinned: false, nodes: {}, edges: {} });
    // A write of the whole list makes the node as an older copy did, with no labels list.
    putRaw(w, ["categories", "c1", "nodes"], { a: { x: 1, y: 2 } });
    putRaw(w, ["texts", "t1"], { categoryId: "c1", nodes: { a: {} } });
  });
  const listener = vi.fn<() => void>();
  store.subscribe(listener);

  store.batch((w) => {
    putRaw(w, ["categories", "c1", "nodes", "a", "marks", "L"], true);
    putRaw(w, ["texts", "t1", "nodes", "a", "labels", "L"], true);
  });
  expect(listener).not.toHaveBeenCalled();
  store.close();
});

it("undoes the creation of a node after it undid the removal of that node", () => {
  const store = stores.open(crypto.randomUUID());
  const a = ["categories", "c1", "nodes", "a"] as const;
  store.batchUnrecorded((w) => w.put(["categories", "c1"], { ...fire, nodes: {} }));
  store.batch((w) => w.put(a, node));
  store.batch((w) => w.remove(a));

  store.undo();
  expect(store.read().categories.c1?.nodes).toEqual({ a: node });
  store.undo();
  expect(store.read().categories.c1?.nodes).toEqual({});
  store.close();
});
