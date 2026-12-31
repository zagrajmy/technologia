import { expect, expectTypeOf, it, vi } from "vitest";

import type {
  StoreWrite,
  LibraryServiceProtocol,
  ViewedLibraryServiceProtocol,
} from "../../src/pacts/library";

import { viewedLibrary, viewedStore } from "../../src/mills/viewed";
import { category, library, node, text } from "./helpers";

/** The service with the operations that its type leaves out. */
const unchecked = (service: ViewedLibraryServiceProtocol) =>
  service as unknown as LibraryServiceProtocol;

const REFUSAL = new Error("A viewed library takes only moves and changes of the theme.");

const COPY = {
  name: "Online",
  file: {
    version: 1 as const,
    categories: { c1: category({ a: node() }, [["a", "gone"]], true), c2: category({}) },
    labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
  },
};

it("shows the content of a copy, without the links that miss a node", () => {
  const { read, service } = viewedLibrary(COPY);
  expect(read()).toEqual({
    meta: { name: "Online" },
    theme: { preset: "device", grid: true },
    themes: {},
    categories: { c1: category({ a: node() }, [], true), c2: category({}) },
    labels: COPY.file.labels,
    texts: {},
    merged: {},
  });
  expect(service.board().map(({ categoryId }) => categoryId)).toEqual(["c1"]);
  expect(service.search("c").categories.map(({ categoryId }) => categoryId)).toEqual(["c1", "c2"]);
  expect(service.origin("c1", "a")?.node).toEqual(node());
});

it("shows the theme and the saved themes of the copy", () => {
  const theme = { preset: "night" as const, grid: false };
  const themes = { t1: { name: "Dusk", preset: "paper" as const } };
  const { read } = viewedLibrary({ ...COPY, file: { ...COPY.file, theme, themes } });
  expect(read()).toEqual(expect.objectContaining({ theme, themes }));
});

it("shows the texts of the copy, without the texts that miss their category", () => {
  const texts = { t1: text("c1"), t2: text("gone") };
  const { read } = viewedLibrary({ ...COPY, file: { ...COPY.file, texts } });
  expect(read().texts).toEqual({ t1: text("c1") });
});

it("has no operation that changes the library", () => {
  expectTypeOf(viewedLibrary(COPY).service).not.toHaveProperty("renameCategory");
});

it("raises on a change that goes around the type", () => {
  const { read, service } = viewedLibrary(COPY);
  expect(() => unchecked(service).renameCategory("c1", "Mine")).toThrow(REFUSAL);
  expect(read().categories.c1?.name).toBe(COPY.file.categories.c1.name);
});

it("moves a node and a text in memory and tells the listeners", () => {
  const texts = { t1: text("c1") };
  const { read, subscribe, service } = viewedLibrary({ ...COPY, file: { ...COPY.file, texts } });
  const before = read();
  const listener = vi.fn<() => void>();
  const stop = subscribe(listener);

  service.moveNode("c1", "a", { x: 30, y: 40 });
  service.moveText("t1", { x: 5, y: 6 });

  expect(read().categories.c1?.nodes.a).toEqual(node(30, 40));
  expect(read().texts.t1).toEqual(text("c1", 5, 6));
  expect(listener).toHaveBeenCalledTimes(2);
  expect(before.categories.c1?.nodes.a).toEqual(node());
  expect(COPY.file.categories.c1.nodes.a).toEqual(node());

  stop();
  service.moveNode("c1", "a", { x: 0, y: 0 });
  expect(listener).toHaveBeenCalledTimes(2);
});

it("arranges the nodes of a category in memory", () => {
  const file = {
    ...COPY.file,
    categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) },
  };
  const { read, service } = viewedLibrary({ ...COPY, file });
  service.arrangeNodes("c1", { x: 0, y: 0, width: 800, height: 600 });
  const { a, b } = read().categories.c1?.nodes ?? {};
  expect(b?.y).toBeGreaterThan(a?.y ?? Infinity);
});

it("moves nothing that the library does not hold", () => {
  const { read, service } = viewedLibrary(COPY);
  service.moveNode("c1", "gone", { x: 1, y: 2 });
  service.moveNode("gone", "a", { x: 1, y: 2 });
  service.moveText("constructor", { x: 1, y: 2 });
  expect(read().categories).toEqual({ c1: category({ a: node() }, [], true), c2: category({}) });
  expect(read().texts).toEqual({});
  expect(Object).not.toHaveProperty("x");
});

it("raises on a change that comes with a move, and keeps the place", () => {
  const { read, service } = viewedLibrary(COPY);
  expect(() => unchecked(service).updateNode("c1", "a", { x: 9, name: "Mine" })).toThrow(REFUSAL);
  expect(() => unchecked(service).deleteNode("c1", "a")).toThrow(REFUSAL);
  expect(read().categories.c1?.nodes.a).toEqual(node());
});

it.each<[path: string[], value: unknown]>([
  [["categories", "c1", "nodes", "a", "x"], "9"],
  [["categories", "c1", "nodes", "a", "width"], 9],
  [["categories", "c1", "nodes", "a", "x", "min"], 9],
  [["categories", "c1", "areas", "a", "x"], 9],
  [["labels", "c1", "nodes", "a", "x"], 9],
  [["texts", "t1", "x"], "9"],
  [["texts", "t1", "width"], 9],
  [["texts", "t1", "x", "min"], 9],
  [["labels", "t1", "x"], 9],
])("raises on a write to %j of %j, which is no place of a node or a text", (path, value) => {
  const content = library({
    categories: { c1: category({ a: node() }) },
    texts: { t1: text("c1") },
  });
  const store = viewedStore(content);
  // The model has no such write, so the types refuse it too.
  const write = [path, value] as unknown as StoreWrite;
  expect(() => store.batch((w) => w.put(...write))).toThrow(REFUSAL);
  expect(store.read()).toBe(content);
});

it("changes the theme and the saved themes in memory", () => {
  const { read, service } = viewedLibrary(COPY);
  service.setThemePreset("night");
  service.setThemeColour("node", "#112233");
  service.setGrid(false);
  expect(read().theme).toEqual({ preset: "night", grid: false, node: "#112233" });

  service.saveTheme("Dusk");
  expect(Object.values(read().themes)).toEqual([
    { name: "Dusk", preset: "night", node: "#112233" },
  ]);

  service.setThemeColour("node", null);
  expect(read().theme).toEqual({ preset: "night", grid: false });
  service.deleteTheme(Object.keys(read().themes)[0] ?? "");
  expect(read().themes).toEqual({});
});

it("raises on a removal outside the theme", () => {
  const { read, service } = viewedLibrary(COPY);
  expect(() => unchecked(service).deleteCategory("c2")).toThrow(REFUSAL);
  expect(Object.keys(read().categories)).toEqual(["c1", "c2"]);
});

it("gives a copy of the library as it now stands", () => {
  const texts = { t1: text("c1") };
  const { copy, service } = viewedLibrary({ ...COPY, file: { ...COPY.file, texts } });
  service.moveNode("c1", "a", { x: 30, y: 40 });
  service.moveText("t1", { x: 5, y: 6 });
  service.setThemePreset("paper");
  expect(copy()).toEqual({
    name: "Online",
    file: {
      version: 1,
      theme: { preset: "paper", grid: true },
      themes: {},
      categories: { c1: category({ a: node(30, 40) }, [], true), c2: category({}) },
      labels: COPY.file.labels,
      texts: { t1: text("c1", 5, 6) },
    },
  });
});
