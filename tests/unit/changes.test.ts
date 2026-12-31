import { expect, it } from "vitest";

import type { LibraryFileDTO } from "../../src/pacts/library";
import type { LibraryCopyDTO } from "../../src/pacts/saved";

import { changes } from "../../src/mills/changes";
import { category, named, node, reference, text } from "./helpers";

const copy = (file: Partial<LibraryFileDTO> = {}, name = "Mine"): LibraryCopyDTO => ({
  name,
  file: { version: 1, categories: {}, labels: {}, ...file },
});

const THEME = { preset: "night" as const, grid: true, node: "#112233" };
const LABEL = { name: "owned", sign: "★", colour: "#d9480f" };

it("finds no change between two copies that hold the same data", () => {
  const file = {
    theme: THEME,
    themes: { t1: { name: "Dusk", preset: "night" as const } },
    categories: { c1: category({ a: named("Axe"), r: reference("c2", "b") }, [["a", "r"]]) },
    labels: { l1: LABEL },
    texts: { t1: text("c1") },
  };
  expect(changes(copy(file), copy(structuredClone(file)))).toEqual([]);
});

it("does not count the order of the keys", () => {
  const from = copy({ theme: { preset: "night", grid: true }, labels: { l1: LABEL } });
  const to = copy({
    theme: { grid: true, preset: "night" },
    labels: { l1: { colour: "#d9480f", sign: "★", name: "owned" } },
  });
  expect(changes(from, to)).toEqual([]);
});

it("tells the new name of the library", () => {
  expect(changes(copy({}, "Old"), copy({}, "New"))).toEqual([
    { id: "name", what: "name", kind: "changed", name: "New" },
  ]);
});

it.each<[string, Partial<LibraryFileDTO>, Partial<LibraryFileDTO>]>([
  ["a colour differs", { theme: THEME }, { theme: { ...THEME, node: "#445566" } }],
  ["a colour is gone", { theme: THEME }, { theme: { preset: "night", grid: true } }],
  ["a colour is new", { theme: { preset: "night", grid: true } }, { theme: THEME }],
  ["a value is another key's", { theme: THEME }, { theme: { ...THEME, link: "#112233" } }],
  ["one copy holds no theme", { theme: THEME }, {}],
  ["the other copy holds no theme", {}, { theme: THEME }],
  ["a saved theme is new", {}, { themes: { t1: { name: "Dusk", preset: "night" } } }],
  ["a saved theme is gone", { themes: { t1: { name: "Dusk", preset: "night" } } }, { themes: {} }],
  [
    "a saved theme differs",
    { themes: { t1: { name: "Dusk", preset: "night" } } },
    { themes: { t1: { name: "Dawn", preset: "night" } } },
  ],
])("tells that the theme changed, in one line, when %s", (_, from, to) => {
  expect(changes(copy(from), copy(to))).toEqual([{ id: "theme", what: "theme", kind: "changed" }]);
});

it("counts no saved themes as the same as a missing list of them", () => {
  expect(changes(copy({ themes: {} }), copy())).toEqual([]);
  expect(changes(copy(), copy({ themes: {} }))).toEqual([]);
});

it("tells a category that one copy alone holds as one change, without its nodes and links", () => {
  const full = { ...category({ a: node(), b: node() }, [["a", "b"]]), name: "Combat" };
  expect(changes(copy(), copy({ categories: { c1: full } }))).toEqual([
    { id: "category:c1", what: "category", kind: "added", name: "Combat" },
  ]);
  expect(changes(copy({ categories: { c1: full } }), copy())).toEqual([
    { id: "category:c1", what: "category", kind: "removed", name: "Combat" },
  ]);
});

it("tells a category as changed when its name or its pin differs, under the new name", () => {
  const from = copy({ categories: { c1: category({}), c2: category({}) } });
  const to = copy({
    categories: { c1: { ...category({}), name: "Magic" }, c2: category({}, [], true) },
  });
  expect(changes(from, to)).toEqual([
    { id: "category:c1", what: "category", kind: "changed", name: "Magic" },
    { id: "category:c2", what: "category", kind: "changed", name: "c" },
  ]);
});

it("tells the nodes of a category that are added, changed or removed", () => {
  const from = copy({
    categories: { c1: category({ a: named("Axe"), b: named("Bow"), c: named("Club") }) },
  });
  const to = copy({
    categories: {
      c1: {
        ...category({ a: named("Axe"), b: named("Bow", "Shoots"), d: named("Dart") }),
        name: "Combat",
      },
    },
  });
  expect(changes(from, to)).toEqual([
    { id: "category:c1", what: "category", kind: "changed", name: "Combat" },
    { id: '["node","c1","b"]', what: "node", kind: "changed", name: "Bow", category: "Combat" },
    { id: '["node","c1","c"]', what: "node", kind: "removed", name: "Club", category: "Combat" },
    { id: '["node","c1","d"]', what: "node", kind: "added", name: "Dart", category: "Combat" },
  ]);
});

it.each([
  ["moves", { ...named("Axe"), x: 5 }],
  ["gets a label", { ...named("Axe"), labels: { l1: true as const } }],
  ["gets another name", named("Adze")],
])("tells a node as changed when it %s", (_, after) => {
  const from = copy({ categories: { c1: category({ a: named("Axe") }) } });
  const to = copy({ categories: { c1: category({ a: after }) } });
  expect(changes(from, to)).toEqual([
    { id: '["node","c1","a"]', what: "node", kind: "changed", name: after.name, category: "c" },
  ]);
});

it("gives two changes different ids when the ids inside them hold colons", () => {
  const from = copy({ categories: { "a:b": category({}), a: category({}) } });
  const to = copy({
    categories: { "a:b": category({ c: named("One") }), a: category({ "b:c": named("Two") }) },
  });
  const ids = changes(from, to).map(({ id }) => id);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
});

it("tells a node as changed when one copy holds nothing where the other holds a set", () => {
  // No checked file holds this, so the text of a file stands in for one.
  const empty: LibraryFileDTO = JSON.parse(
    '{"version":1,"labels":{},"categories":{"c1":{"name":"c","pinned":false,"edges":{},"nodes":{"a":{"name":"Axe","description":"","x":0,"y":0,"labels":null}}}}}',
  );
  const set = copy({ categories: { c1: category({ a: named("Axe") }) } });
  const changed = [
    { id: '["node","c1","a"]', what: "node", kind: "changed", name: "Axe", category: "c" },
  ];
  expect(changes(copy(empty), set)).toEqual(changed);
  expect(changes(set, copy(empty))).toEqual(changed);
});

it("names a reference by its original in the copy that holds it", () => {
  const from = copy({
    categories: {
      c1: category({ r: reference("c2", "a"), gone: reference("c2", "a") }),
      c2: category({ a: named("Old") }),
    },
  });
  const to = copy({
    categories: {
      c1: category({ r: { ...reference("c2", "a"), x: 9 }, lost: reference("c2", "none") }),
      c2: category({ a: named("New") }),
    },
  });
  expect(changes(from, to)).toEqual([
    { id: '["node","c1","r"]', what: "reference", kind: "changed", name: "New", category: "c" },
    { id: '["node","c1","gone"]', what: "reference", kind: "removed", name: "Old", category: "c" },
    { id: '["node","c1","lost"]', what: "reference", kind: "added", name: null, category: "c" },
    { id: '["node","c2","a"]', what: "node", kind: "changed", name: "New", category: "c" },
  ]);
});

it("tells a link by the names of its two nodes", () => {
  const nodes = { a: named("Axe"), b: named("Bow"), c: named("Club") };
  const from = copy({
    categories: {
      c1: category(nodes, [
        ["a", "b"],
        ["b", "c"],
      ]),
    },
  });
  const to = copy({
    categories: {
      c1: {
        ...category(nodes, [["a", "c"]]),
        edges: { "a>c": { source: "a", target: "c" }, "a>b": { source: "b", target: "a" } },
      },
    },
  });
  expect(changes(from, to)).toEqual([
    {
      id: '["edge","c1","a>b"]',
      what: "edge",
      kind: "changed",
      name: "Bow",
      target: "Axe",
      category: "c",
    },
    {
      id: '["edge","c1","b>c"]',
      what: "edge",
      kind: "removed",
      name: "Bow",
      target: "Club",
      category: "c",
    },
    {
      id: '["edge","c1","a>c"]',
      what: "edge",
      kind: "added",
      name: "Axe",
      target: "Club",
      category: "c",
    },
  ]);
});

it("names the ends of a removed link as the copy that held it names them", () => {
  const from = copy({
    categories: { c1: category({ a: named("Old"), b: named("Bow") }, [["a", "b"]]) },
  });
  const to = copy({ categories: { c1: category({ a: named("Old"), b: named("Bow") }) } });
  const renamed = copy({ categories: { c1: category({ a: named("New"), b: named("Bow") }) } });
  expect(changes(from, to)).toEqual([
    {
      id: '["edge","c1","a>b"]',
      what: "edge",
      kind: "removed",
      name: "Old",
      target: "Bow",
      category: "c",
    },
  ]);
  expect(changes(from, renamed)).toContainEqual({
    id: '["edge","c1","a>b"]',
    what: "edge",
    kind: "removed",
    name: "Old",
    target: "Bow",
    category: "c",
  });
});

it("tells the labels that are added, changed or removed", () => {
  const from = copy({ labels: { l1: LABEL, l2: { ...LABEL, name: "gone" }, l3: LABEL } });
  const to = copy({
    labels: { l1: { ...LABEL, sign: "!" }, l3: LABEL, l4: { ...LABEL, name: "new" } },
  });
  expect(changes(from, to)).toEqual([
    { id: "label:l1", what: "label", kind: "changed", name: "owned" },
    { id: "label:l2", what: "label", kind: "removed", name: "gone" },
    { id: "label:l4", what: "label", kind: "added", name: "new" },
  ]);
});

it("tells the texts that are added, changed or removed, under the name of their category", () => {
  const fire = { ...category({}), name: "Fire" };
  const from = copy({
    categories: { c1: fire },
    texts: { t1: text("c1"), t2: { ...text("c1"), text: "gone" }, t3: text("c1") },
  });
  const to = copy({
    categories: { c1: { ...fire, name: "Flame" } },
    texts: { t1: text("c1", 5), t3: text("c1"), t4: { ...text("c1"), text: "new" } },
  });
  expect(changes(from, to).filter((change) => change.what === "text")).toEqual([
    { id: "text:t1", what: "text", kind: "changed", name: "t", category: "Flame" },
    { id: "text:t2", what: "text", kind: "removed", name: "gone", category: "Flame" },
    { id: "text:t4", what: "text", kind: "added", name: "new", category: "Flame" },
  ]);
});

it("counts no texts as the same as a missing list of them", () => {
  expect(changes(copy({ texts: {} }), copy())).toEqual([]);
  expect(changes(copy(), copy({ texts: {} }))).toEqual([]);
});

it("tells no text of a category that one copy alone holds", () => {
  const texts = { t1: text("c1"), t2: text("constructor") };
  const both = copy({ categories: { c1: category({}) }, texts });
  const none = copy();
  expect(changes(none, both).map((change) => change.what)).toEqual(["category"]);
  expect(changes(both, none).map((change) => change.what)).toEqual(["category"]);
  // The text names a category that neither copy holds.
  expect(changes(copy({ texts: { t2: text("gone") } }), none)).toEqual([]);
});

it("tells a text that moves to or from a category that neither copy holds", () => {
  const categories = { c1: { ...category({}), name: "Fire" } };
  const inside = copy({ categories, texts: { t1: text("c1") } });
  const outside = copy({ categories, texts: { t1: text("gone") } });
  expect(changes(inside, outside)).toEqual([
    { id: "text:t1", what: "text", kind: "removed", name: "t", category: "Fire" },
  ]);
  expect(changes(outside, inside)).toEqual([
    { id: "text:t1", what: "text", kind: "added", name: "t", category: "Fire" },
  ]);
});

it("compares an entry whose id is a name every object inherits", () => {
  const from = copy({ labels: { constructor: LABEL } });
  expect(changes(from, copy())).toEqual([
    { id: "label:constructor", what: "label", kind: "removed", name: "owned" },
  ]);
  expect(changes(copy(), from)).toEqual([
    { id: "label:constructor", what: "label", kind: "added", name: "owned" },
  ]);
});

it("lists the name, the theme, the categories, their items and the labels in that order", () => {
  const from = copy({ categories: { c1: category({}) } }, "Old");
  const to = copy(
    {
      theme: THEME,
      categories: { c1: category({ a: node() }), c2: category({}) },
      labels: { l1: LABEL },
      texts: { t1: text("c1") },
    },
    "New",
  );
  expect(changes(from, to).map((change) => change.what)).toEqual([
    "name",
    "theme",
    "category",
    "node",
    "text",
    "label",
  ]);
});
