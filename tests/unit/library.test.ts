import { describe, expect, it } from "vitest";

import { LibraryService } from "../../src/mills/library";
import { ConflictError, type LibraryDTO } from "../../src/pacts/library";
import {
  ARRANGE_MAX_STEP_X,
  ARRANGE_MAX_STEP_Y,
  BOARD_GAP,
  NODE_HEIGHT,
  TEXT_WIDTH,
} from "../../src/specs";
import {
  category,
  fakeStore,
  library,
  named,
  node,
  reference,
  text,
  withReference,
} from "./helpers";

/** "copy" in "magic" repeats "skill" of "combat", and "spell" requires it. */
const withDuplicate = (more: Partial<LibraryDTO["categories"]> = {}) =>
  library({
    categories: {
      combat: category({ skill: named("Parry", "Block a blow.") }),
      magic: category(
        {
          copy: { ...named("Parry", "Turn a blade."), x: 3, y: 4, labels: { owned: true } },
          spell: node(),
        },
        [["copy", "spell"]],
      ),
      ...more,
    },
  });
const needsTwo = "A merge needs two nodes of different categories.";
const parry = { categoryId: "combat", nodeId: "skill" };
const parryCopy = { categoryId: "magic", nodeId: "copy" };

describe("LibraryService", () => {
  it("writes arranged positions in one batch", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) } }),
    );
    new LibraryService(() => store).arrangeNodes("c1", { x: 0, y: 0, width: 800, height: 600 });
    expect(store.batch).toHaveBeenCalledOnce();
    expect(writer.put.mock.calls.map(([path]) => path.join("/"))).toEqual([
      "categories/c1/nodes/a/x",
      "categories/c1/nodes/a/y",
      "categories/c1/nodes/b/x",
      "categories/c1/nodes/b/y",
    ]);
  });

  it("moves each text of the category with the node nearest to it", () => {
    const { store, writer } = fakeStore(
      library({
        categories: { c1: category({ a: node(0, 0), b: node(0, 500) }, [["a", "b"]]) },
        texts: { above: text("c1", 0, -80), below: text("c1", 40, 600), other: text("c2", 0, -80) },
      }),
    );
    new LibraryService(() => store).arrangeNodes("c1", { x: 0, y: 0, width: 800, height: 600 });
    const put = new Map(writer.put.mock.calls.map(([path, value]) => [path.join("/"), value]));
    const at = (id: string) => ({
      x: Number(put.get(`categories/c1/nodes/${id}/x`)),
      y: Number(put.get(`categories/c1/nodes/${id}/y`)),
    });
    expect(put.get("texts/above/x")).toBe(at("a").x);
    expect(put.get("texts/above/y")).toBe(at("a").y - 80);
    expect(put.get("texts/below/x")).toBe(at("b").x + 40);
    expect(put.get("texts/below/y")).toBe(at("b").y + 100);
    expect([...put.keys()].filter((path) => path.startsWith("texts/other"))).toEqual([]);
    expect(store.batch).toHaveBeenCalledOnce();
  });

  it("refuses a link that closes a loop", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) } }),
    );
    const service = new LibraryService(() => store);
    expect(service.canConnect("c1", "b", "a")).toBe(false);
    expect(() => service.connect("c1", "b", "a")).toThrow(
      new ConflictError("This link would make a loop of prerequisites."),
    );
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("stores a link under an id made of both ends", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }) } }),
    );
    const service = new LibraryService(() => store);
    expect(service.canConnect("c1", "a", "b")).toBe(true);
    // A link can arrive before its node, so a missing end is no reason to refuse.
    expect(service.canConnect("c1", "a", "later")).toBe(true);
    service.connect("c1", "a", "b");
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["categories", "c1", "edges", "a>b"], {
      source: "a",
      target: "b",
    });
  });

  it("deletes a node together with its links", () => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          c1: category({ a: node(), b: node(), c: node() }, [
            ["a", "b"],
            ["b", "c"],
            ["a", "c"],
          ]),
        },
      }),
    );
    new LibraryService(() => store).deleteNode("c1", "b");
    expect(writer.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "b"]],
      [["categories", "c1", "edges", "a>b"]],
      [["categories", "c1", "edges", "b>c"]],
    ]);
  });

  it("deletes a label together with its marks on nodes", () => {
    const { store, writer } = fakeStore(
      library({
        categories: { c1: category({ a: node(0, 0, ["owned"]), b: node(0, 0, ["other"]) }) },
      }),
    );
    new LibraryService(() => store).deleteLabel("owned");
    expect(writer.remove.mock.calls).toEqual([
      [["labels", "owned"]],
      [["categories", "c1", "nodes", "a", "labels", "owned"]],
    ]);
  });

  it("deletes a label in a library that holds a reference", () => {
    const { store, writer } = fakeStore(withReference(["owned"]));
    new LibraryService(() => store).deleteLabel("owned");
    expect(writer.remove.mock.calls).toEqual([
      [["labels", "owned"]],
      [["categories", "combat", "nodes", "skill", "labels", "owned"]],
    ]);
  });

  it("leaves the links that miss a node out of what it reads and arranges", () => {
    // "x" is missing. "b>x" and "x>a" lead from "b" to "a" only through it.
    const { store, writer } = fakeStore(
      library({
        categories: {
          c1: category({ a: node(), b: node() }, [
            ["b", "x"],
            ["x", "a"],
          ]),
        },
      }),
    );
    const service = new LibraryService(() => store);
    expect(service.neighbours("c1", "a")).toEqual({ requires: [], unlocks: [] });
    // The missing node can still arrive, so the loop check counts its links.
    expect(service.canConnect("c1", "a", "b")).toBe(false);
    expect(service.nearLink("c1", "a", { x: 0, y: 0 })).toBeNull();
    service.arrangeNodes("c1", { x: 0, y: 0, width: 800, height: 600 });
    expect(writer.put.mock.calls.map(([path]) => path.join("/"))).toEqual([
      "categories/c1/nodes/a/x",
      "categories/c1/nodes/a/y",
      "categories/c1/nodes/b/x",
      "categories/c1/nodes/b/y",
    ]);
  });

  it("offers no link in a category that does not exist", () => {
    const { store } = fakeStore(library({}));
    expect(new LibraryService(() => store).nearLink("missing", "a", { x: 0, y: 0 })).toBeNull();
  });

  it("stores a reference as a node that names its original", () => {
    const { store, writer } = fakeStore(withReference());
    const id = new LibraryService(() => store).addReference(
      "magic",
      { categoryId: "combat", nodeId: "skill" },
      { x: 5, y: 6 },
    );
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["categories", "magic", "nodes", id], {
      x: 5,
      y: 6,
      ref: { categoryId: "combat", nodeId: "skill" },
    });
  });

  it.each([
    ["a node of the same category", "magic", { categoryId: "magic", nodeId: "spell" }],
    ["another reference", "combat", { categoryId: "magic", nodeId: "ref" }],
    ["a missing node", "magic", { categoryId: "combat", nodeId: "gone" }],
  ])("refuses a reference to %s", (_case, categoryId, original) => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(() => service.addReference(categoryId, original, { x: 0, y: 0 })).toThrow(
      new ConflictError("A reference needs a node of another category."),
    );
    expect(writer.put).not.toHaveBeenCalled();
  });

  it.each(["gone", "constructor"])(
    "refuses a reference into the category %s that is gone",
    (id) => {
      const { store, writer } = fakeStore(withReference());
      const service = new LibraryService(() => store);
      expect(() =>
        service.addReference(id, { categoryId: "combat", nodeId: "skill" }, { x: 0, y: 0 }),
      ).toThrow(new ConflictError("The category of this reference is gone."));
      expect(writer.put).not.toHaveBeenCalled();
    },
  );

  it("puts a reference above the node that requires it, and links the two", () => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          combat: category({ skill: node() }),
          magic: category({ spell: node(100, 400), base: node(100, 400 - ARRANGE_MAX_STEP_Y) }),
        },
      }),
    );
    const id = new LibraryService(() => store).requireOriginal(
      { categoryId: "magic", nodeId: "spell" },
      { categoryId: "combat", nodeId: "skill" },
    );
    expect(writer.put.mock.calls).toEqual([
      [
        ["categories", "magic", "nodes", id],
        {
          x: 100 + ARRANGE_MAX_STEP_X,
          y: 400 - ARRANGE_MAX_STEP_Y,
          ref: { categoryId: "combat", nodeId: "skill" },
        },
      ],
      [["categories", "magic", "edges", `${id}>spell`], { source: id, target: "spell" }],
    ]);
  });

  it.each([
    ["a missing node", { categoryId: "magic", nodeId: "gone" }],
    ["a reference", { categoryId: "magic", nodeId: "ref" }],
    ["a node of a missing category", { categoryId: "gone", nodeId: "spell" }],
    ["a node of a category named as a built-in", { categoryId: "constructor", nodeId: "spell" }],
  ])("refuses a reference that %s requires", (_case, at) => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(() => service.requireOriginal(at, { categoryId: "combat", nodeId: "skill" })).toThrow(
      new ConflictError("Only a node of this category can require the reference."),
    );
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("refuses a required reference to a node of the same category", () => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(() =>
      service.requireOriginal(
        { categoryId: "magic", nodeId: "spell" },
        { categoryId: "magic", nodeId: "spell" },
      ),
    ).toThrow(new ConflictError("A reference needs a node of another category."));
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("merges a duplicate into the original and leaves a reference in its place", () => {
    const { store, writer } = fakeStore(withDuplicate());
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "combat", "nodes", "skill", "description"], "Block a blow.\n\nTurn a blade."],
      [["categories", "combat", "nodes", "skill", "labels", "owned"], true],
      [["categories", "magic", "nodes", "copy", "ref"], parry],
      [
        ["categories", "magic", "nodes", "copy", "carried"],
        { description: "Turn a blade.", labels: { owned: true } },
      ],
    ]);
    expect(writer.remove).not.toHaveBeenCalled();
  });

  it("keeps the description of the original when the duplicate has none", () => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          combat: category({ skill: named("Parry", "Block a blow.") }),
          magic: category({ copy: named("Parry") }),
        },
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "magic", "nodes", "copy", "ref"], parry],
      [["categories", "magic", "nodes", "copy", "carried"], { description: "", labels: {} }],
    ]);
  });

  it.each([
    ["no description when both nodes hold the same one", "Block a blow.", "Block a blow.", []],
    [
      "the description of the duplicate alone when the original has none",
      "",
      "Turn a blade.",
      ["Turn a blade."],
    ],
  ])("writes %s", (_case, original, duplicate, written) => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          combat: category({ skill: named("Parry", original) }),
          magic: category({ copy: named("Parry", duplicate) }),
        },
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    const descriptions = writer.put.mock.calls.filter(([path]) => path.at(-1) === "description");
    expect(descriptions.map(([, value]) => value)).toEqual(written);
  });

  it("leaves the references to other nodes as they are", () => {
    const { store, writer } = fakeStore(
      withDuplicate({
        combat: category({
          skill: named("Parry", "Block a blow."),
          otherNode: reference("magic", "spell"),
          otherCategory: reference("craft", "copy"),
        }),
        craft: category({
          copy: node(),
          otherNode: reference("magic", "spell"),
          otherCategory: reference("lore", "copy"),
        }),
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.put.mock.calls.filter(([path]) => path.at(-1) === "ref")).toEqual([
      [["categories", "magic", "nodes", "copy", "ref"], parry],
    ]);
    expect(writer.remove).not.toHaveBeenCalled();
  });

  it("removes a link into a reference that the original replaces, and makes no link from it", () => {
    const { store, writer } = fakeStore(
      withDuplicate({
        combat: category({ skill: node(), old: reference("magic", "copy"), before: node() }, [
          ["before", "old"],
        ]),
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.remove.mock.calls).toEqual([
      [["categories", "combat", "nodes", "old"]],
      [["categories", "combat", "edges", "before>old"]],
    ]);
    expect(writer.put.mock.calls.filter(([path]) => path[2] === "edges")).toEqual([]);
  });

  it("removes a hidden link that ends on a merged duplicate", () => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          combat: category({ skill: named("Parry") }),
          magic: category({ copy: named("Parry") }, [["missing", "copy"]]),
        },
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith([
      "categories",
      "magic",
      "edges",
      "missing>copy",
    ]);
  });

  it("points the references to a merged duplicate at the original", () => {
    const { store, writer } = fakeStore(
      withDuplicate({
        combat: category(
          { skill: node(), old: reference("magic", "copy"), strike: node(), guard: node() },
          [
            ["old", "strike"],
            ["old", "skill"],
            ["guard", "skill"],
            ["old", "guard"],
          ],
        ),
        craft: category({ far: { ...reference("magic", "copy"), x: 8 } }),
      }),
    );
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.put).toHaveBeenCalledWith(["categories", "craft", "nodes", "far", "ref"], parry);
    // The reference in the category of the original goes, so it takes no new original.
    expect(writer.put).not.toHaveBeenCalledWith(
      ["categories", "combat", "nodes", "old", "ref"],
      parry,
    );
    // The original takes the links of the reference in its own category, but no link that closes a loop.
    expect(writer.remove.mock.calls).toEqual([
      [["categories", "combat", "nodes", "old"]],
      [["categories", "combat", "edges", "old>strike"]],
      [["categories", "combat", "edges", "old>skill"]],
      [["categories", "combat", "edges", "old>guard"]],
    ]);
    const links = writer.put.mock.calls.filter(([path]) => path[2] === "edges");
    expect(links).toEqual([
      [["categories", "combat", "edges", "skill>strike"], { source: "skill", target: "strike" }],
    ]);
  });

  it.each([
    ["a node of the same category", parry, { categoryId: "combat", nodeId: "skill" }, needsTwo],
    ["a reference", parry, { categoryId: "craft", nodeId: "far" }, needsTwo],
    ["into a reference", { categoryId: "craft", nodeId: "far" }, parry, needsTwo],
    ["a missing node", parry, { categoryId: "magic", nodeId: "gone" }, needsTwo],
    [
      "a duplicate that has prerequisites",
      parryCopy,
      { categoryId: "craft", nodeId: "needy" },
      "A reference cannot have prerequisites. Remove the prerequisites of the duplicate, or merge the other way round.",
    ],
  ])("refuses to merge %s", (_case, original, duplicate, why) => {
    const { store, writer } = fakeStore(
      withDuplicate({
        craft: category({ far: reference("magic", "copy"), base: node(), needy: node() }, [
          ["base", "needy"],
        ]),
      }),
    );
    const service = new LibraryService(() => store);
    expect(() => service.mergeNodes(original, duplicate)).toThrow(new ConflictError(why));
    expect(writer.put).not.toHaveBeenCalled();
    expect(writer.remove).not.toHaveBeenCalled();
  });

  it("highlights the node behind a reference only when the original carries the label", () => {
    const locked = new LibraryService(() => fakeStore(withReference()).store);
    const unlocked = new LibraryService(() => fakeStore(withReference(["owned"])).store);
    expect(locked.highlights("magic", "owned", null)).toEqual({
      nodes: { ref: { step: "dim", relation: null }, spell: { step: "dim", relation: null } },
      edges: { "ref>spell": { step: "dim", relation: null } },
    });
    expect(unlocked.highlights("magic", "owned", "ref")).toEqual({
      nodes: { ref: { step: null, relation: null }, spell: { step: "next", relation: "unlocks" } },
      edges: { "ref>spell": { step: "next", relation: "unlocks" } },
    });
  });

  it("refuses a link that ends on a reference", () => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(service.canConnect("magic", "spell", "ref")).toBe(false);
    expect(() => service.connect("magic", "spell", "ref")).toThrow(
      new ConflictError("A reference cannot have prerequisites. Add them to the original."),
    );
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("moves a reference", () => {
    const { store, writer } = fakeStore(withReference());
    new LibraryService(() => store).updateNode("magic", "ref", { x: 7 });
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(
      ["categories", "magic", "nodes", "ref", "x"],
      7,
    );
  });

  it("moves a node and writes nothing but its place", () => {
    const { store, writer } = fakeStore(withReference());
    const at = { x: 7, y: 0, name: "Mine" };
    new LibraryService(() => store).moveNode("magic", "spell", at);
    expect(store.batch).toHaveBeenCalledOnce();
    expect(writer.put.mock.calls).toEqual([
      [["categories", "magic", "nodes", "spell", "x"], 7],
      [["categories", "magic", "nodes", "spell", "y"], 0],
    ]);
  });

  it("refuses a name, a description and a label on a reference", () => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    const noText = new ConflictError(
      "A reference has no name or description of its own. Change the original.",
    );
    expect(() => service.updateNode("magic", "ref", { name: "Mine", x: 7 })).toThrow(noText);
    expect(() => service.updateNode("magic", "ref", { description: "Copy" })).toThrow(noText);
    expect(() => service.setNodeLabel("magic", "ref", "owned", true)).toThrow(
      new ConflictError("A reference has no labels of its own. Change the original."),
    );
    expect(() => service.setNodeShape("magic", "ref", "diamond")).toThrow(
      new ConflictError("A reference has no shape of its own. Change the original."),
    );
    expect(writer.put).not.toHaveBeenCalled();
    expect(writer.remove).not.toHaveBeenCalled();
  });

  it("drops every replaced colour when it takes a pre-made theme", () => {
    const { store, writer } = fakeStore(library({}));
    new LibraryService(() => store).setThemePreset("night");
    expect(store.batch).toHaveBeenCalledOnce();
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["theme", "preset"], "night");
    expect(writer.remove.mock.calls.map(([path]) => path.join("/"))).toEqual([
      "theme/background",
      "theme/node",
      "theme/text",
      "theme/link",
      "theme/ink",
      "theme/selected",
      "theme/requires",
      "theme/unlocks",
    ]);
  });

  it("keeps unsaved colours when it takes another theme", () => {
    const { store, writer } = fakeStore(
      library({ theme: { preset: "parchment", grid: true, background: "#ffffff" } }),
    );
    const service = new LibraryService(() => store);
    expect(service.themeChoices()).toEqual({ preset: null, saved: [], unsaved: "current" });
    service.setThemePreset("night");
    expect(writer.put.mock.calls).toEqual([
      [["themes", "unsaved"], { name: "", preset: "parchment", background: "#ffffff" }],
      [["theme", "preset"], "night"],
    ]);
  });

  it("keeps nothing when the colours in use match a saved theme, and takes the unsaved theme back", () => {
    const mine = { name: "Mine", preset: "parchment", background: "#ffffff" } as const;
    const { store, writer } = fakeStore(
      library({
        theme: { preset: "parchment", grid: true, background: "#FFFFFF" },
        themes: { t1: mine, unsaved: { name: "", preset: "night", node: "#123456" } },
      }),
    );
    const service = new LibraryService(() => store);
    expect(service.themeChoices()).toEqual({
      preset: null,
      saved: [{ id: "t1", name: "Mine", current: true }],
      unsaved: "kept",
    });
    service.restoreUnsavedTheme();
    expect(writer.put.mock.calls).toEqual([
      [["theme", "preset"], "night"],
      [["theme", "node"], "#123456"],
    ]);
  });

  it("leaves unsaved colours in use when a person takes the unsaved theme", () => {
    const { store } = fakeStore(
      library({
        theme: { preset: "paper", grid: true, node: "#654321" },
        themes: { unsaved: { name: "", preset: "night", node: "#123456" } },
      }),
    );
    new LibraryService(() => store).restoreUnsavedTheme();
    expect(store.batch).not.toHaveBeenCalled();
  });

  it("saves the colours in use under a name, over a saved theme of that name", () => {
    const { store, writer } = fakeStore(
      library({
        theme: { preset: "paper", grid: false, link: "#abcdef" },
        themes: { t1: { name: "Mine", preset: "night" } },
      }),
    );
    const service = new LibraryService(() => store);
    service.saveTheme("  ");
    expect(store.batch).not.toHaveBeenCalled();
    service.saveTheme(" Mine ");
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["themes", "t1"], {
      name: "Mine",
      preset: "paper",
      link: "#abcdef",
    });
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["themes", "unsaved"]);
  });

  it("replaces one colour of the theme and takes it back", () => {
    const { store, writer } = fakeStore(library({}));
    const service = new LibraryService(() => store);
    service.setThemeColour("node", "#123456");
    service.setThemeColour("node", null);
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["theme", "node"], "#123456");
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["theme", "node"]);
  });

  it("puts only pinned categories on the board", () => {
    const { store } = fakeStore(
      library({ categories: { c1: category({}, [], true), c2: category({}, [], false) } }),
    );
    // A category with no node and no text takes the room of one node.
    expect(new LibraryService(() => store).board()).toEqual([
      { categoryId: "c1", x: 0, y: 0, dx: 0, dy: NODE_HEIGHT },
    ]);
  });

  it("adds a category, renames it, pins it and deletes it", () => {
    const { store, writer } = fakeStore(library({}));
    const service = new LibraryService(() => store);
    const id = service.addCategory("Magic");
    service.renameCategory(id, "Fire");
    service.setPinned(id, true);
    service.deleteCategory(id);
    expect(writer.put.mock.calls).toEqual([
      [["categories", id], { name: "Magic", pinned: false, nodes: {}, edges: {} }],
      [["categories", id, "name"], "Fire"],
      [["categories", id, "pinned"], true],
    ]);
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["categories", id]);
  });

  it("deletes a category together with its texts", () => {
    const { store, writer } = fakeStore(
      library({
        categories: { c1: category({}), c2: category({}) },
        texts: { t1: text("c1"), t2: text("c2"), t3: text("c1") },
      }),
    );
    new LibraryService(() => store).deleteCategory("c1");
    expect(store.batch).toHaveBeenCalledOnce();
    expect(writer.remove.mock.calls).toEqual([
      [["categories", "c1"]],
      [["texts", "t1"]],
      [["texts", "t3"]],
    ]);
  });

  it("adds a heading and a note at a place, each under a text of its size", () => {
    const { store, writer } = fakeStore(library({ categories: { c1: category({}) } }));
    const service = new LibraryService(() => store);
    const heading = service.addText("c1", "heading", { x: 3, y: 4 });
    const note = service.addText("c1", "note", { x: 5, y: 6 });
    expect(heading).not.toBe(note);
    expect(writer.put.mock.calls).toEqual([
      [["texts", heading], { categoryId: "c1", text: "New heading", x: 3, y: 4, size: "heading" }],
      [["texts", note], { categoryId: "c1", text: "New note", x: 5, y: 6, size: "note" }],
    ]);
  });

  it("writes only the fields of a text that it is given, and deletes a text", () => {
    const { store, writer } = fakeStore(library({ texts: { t1: text("c1") } }));
    const service = new LibraryService(() => store);
    service.updateText("t1", { text: "Requires level 5" });
    service.updateText("t1", { size: "heading" });
    service.updateText("t1", { x: 0, y: 9 });
    service.deleteText("t1");
    expect(writer.put.mock.calls).toEqual([
      [["texts", "t1", "text"], "Requires level 5"],
      [["texts", "t1", "size"], "heading"],
      [["texts", "t1", "x"], 0],
      [["texts", "t1", "y"], 9],
    ]);
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["texts", "t1"]);
  });

  it("moves a text and writes nothing but its place", () => {
    const { store, writer } = fakeStore(library({ texts: { t1: text("c1") } }));
    const at = { x: 0, y: 9, text: "Mine" };
    new LibraryService(() => store).moveText("t1", at);
    expect(store.batch).toHaveBeenCalledOnce();
    expect(writer.put.mock.calls).toEqual([
      [["texts", "t1", "x"], 0],
      [["texts", "t1", "y"], 9],
    ]);
  });

  it("counts the texts of a category in its area on the board, and no text of another category", () => {
    const { store } = fakeStore(
      library({
        categories: {
          c1: category({ a: node(100, 50) }, [], true),
          c2: category({}, [], true),
        },
        texts: {
          t1: text("c1", 40, 10),
          t2: text("c1", 400, 90),
          t3: text("c2", 7, 9),
          t4: text("c3", -900, -900),
        },
      }),
    );
    const [one, two] = new LibraryService(() => store).board();
    // The text to the left and above the node sets the corner of the first category.
    expect(one).toEqual({ categoryId: "c1", x: 0, y: 0, dx: -40, dy: NODE_HEIGHT - 10 });
    // The text to the right ends the first category. A category with one text is not empty.
    const firstRight = 400 - 40 + TEXT_WIDTH;
    expect(two).toEqual({
      categoryId: "c2",
      x: firstRight + BOARD_GAP,
      y: 0,
      dx: firstRight + BOARD_GAP - 7,
      dy: NODE_HEIGHT - 9,
    });
  });

  it("adds a node at a place, without a description or labels", () => {
    const { store, writer } = fakeStore(library({ categories: { c1: category({}) } }));
    const id = new LibraryService(() => store).addNode("c1", { x: 3, y: 4 });
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["categories", "c1", "nodes", id], {
      name: "New node",
      description: "",
      x: 3,
      y: 4,
      labels: {},
    });
  });

  it("writes only the fields of a node that it is given", () => {
    const { store, writer } = fakeStore(library({ categories: { c1: category({ a: node() }) } }));
    new LibraryService(() => store).updateNode("c1", "a", { name: "Spark" });
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(
      ["categories", "c1", "nodes", "a", "name"],
      "Spark",
    );
  });

  it("removes a link by its id", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) } }),
    );
    new LibraryService(() => store).disconnect("c1", "a>b");
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["categories", "c1", "edges", "a>b"]);
  });

  it("links, arranges and reads nothing in a category that is gone", () => {
    const { store, writer } = fakeStore(library({}));
    const service = new LibraryService(() => store);
    expect(service.canConnect("gone", "a", "b")).toBe(false);
    expect(() => service.connect("gone", "a", "b")).toThrow(
      new ConflictError("The category of this link is gone."),
    );
    expect(service.neighbours("gone", "a")).toEqual({ requires: [], unlocks: [] });
    service.arrangeNodes("gone", { x: 0, y: 0, width: 800, height: 600 });
    expect(store.batch).not.toHaveBeenCalled();
    service.deleteNode("gone", "a");
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["categories", "gone", "nodes", "a"]);
  });

  it("adds a label and changes only the fields it is given", () => {
    const { store, writer } = fakeStore(library({}));
    const service = new LibraryService(() => store);
    const owned = { name: "owned", sign: "★", colour: "#fff" };
    const id = service.addLabel(owned);
    service.updateLabel(id, { sign: "✓" });
    expect(writer.put.mock.calls).toEqual([
      [["labels", id], owned],
      [["labels", id, "sign"], "✓"],
    ]);
  });

  it("puts a label on a node and takes it off", () => {
    const { store, writer } = fakeStore(library({ categories: { c1: category({ a: node() }) } }));
    const service = new LibraryService(() => store);
    const path = ["categories", "c1", "nodes", "a", "labels", "l1"];
    service.setNodeLabel("c1", "a", "l1", true);
    service.setNodeLabel("c1", "a", "l1", false);
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(path, true);
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(path);
  });

  it("sets the shape of a node and removes it for a rectangle", () => {
    const { store, writer } = fakeStore(library({ categories: { c1: category({ a: node() }) } }));
    const service = new LibraryService(() => store);
    const path = ["categories", "c1", "nodes", "a", "shape"];
    service.setNodeShape("c1", "a", "diamond");
    service.setNodeShape("c1", "a", undefined);
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(path, "diamond");
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(path);
  });

  it("reads the origin of a node, the search results and the palette from the store", () => {
    const { store } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(service.origin("magic", "ref")).toEqual({
      categoryId: "combat",
      nodeId: "skill",
      node: node(),
    });
    expect(service.search("c").categories).toEqual([
      { categoryId: "combat", start: 0, length: 1 },
      { categoryId: "magic", start: 0, length: 1 },
    ]);
    expect(service.palette()).toEqual({ colours: null, lowContrast: [] });
  });

  it("lists the saved themes by name", () => {
    const { store } = fakeStore(
      library({
        theme: { preset: "paper", grid: true, link: "#abcdef" },
        themes: {
          t1: { name: "Zed", preset: "paper", link: "#abcdef" },
          t2: { name: "Alpha", preset: "night" },
          t3: { name: "Beta", preset: "paper", link: "#000000" },
        },
      }),
    );
    expect(new LibraryService(() => store).themeChoices()).toEqual({
      preset: null,
      saved: [
        { id: "t2", name: "Alpha", current: false },
        { id: "t3", name: "Beta", current: false },
        { id: "t1", name: "Zed", current: true },
      ],
      unsaved: null,
    });
  });

  it("takes a saved theme and keeps the unsaved colours, and takes nothing for a theme that is gone", () => {
    const { store, writer } = fakeStore(
      library({
        theme: { preset: "paper", grid: true, node: "#654321" },
        themes: { t1: { name: "Mine", preset: "night", link: "#abcdef" } },
      }),
    );
    const service = new LibraryService(() => store);
    service.setSavedTheme("gone");
    expect(store.batch).not.toHaveBeenCalled();
    service.setSavedTheme("t1");
    expect(writer.put.mock.calls).toEqual([
      [["themes", "unsaved"], { name: "", preset: "paper", node: "#654321" }],
      [["theme", "preset"], "night"],
      [["theme", "link"], "#abcdef"],
    ]);
  });

  it("does not save over the kept unsaved theme, whatever name a file gave it", () => {
    const { store, writer } = fakeStore(
      library({ themes: { unsaved: { name: "Mine", preset: "night" } } }),
    );
    new LibraryService(() => store).saveTheme("Mine");
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(
      ["themes", expect.not.stringMatching(/^unsaved$/)],
      { name: "Mine", preset: "device" },
    );
  });

  it("saves the colours in use under a new name", () => {
    const { store, writer } = fakeStore(
      library({ themes: { t1: { name: "Mine", preset: "night" } } }),
    );
    new LibraryService(() => store).saveTheme("Other");
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(
      ["themes", expect.not.stringMatching(/^t1$/)],
      {
        name: "Other",
        preset: "device",
      },
    );
  });

  it("deletes a saved theme and switches the grid off", () => {
    const { store, writer } = fakeStore(library({}));
    const service = new LibraryService(() => store);
    service.deleteTheme("t1");
    service.setGrid(false);
    expect(writer.remove).toHaveBeenCalledExactlyOnceWith(["themes", "t1"]);
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["theme", "grid"], false);
  });
});

describe("LibraryService after two merges at once", () => {
  const original = ["categories", "c3", "nodes", "c"] as const;
  const held = {
    description: "About B\n\nAbout A",
    labels: { lb: true as const, la: true as const },
  };
  /** B was merged into C by a device that had not seen A merged into B. */
  const line = () =>
    library({
      categories: {
        c1: category({ a: reference("c2", "b") }),
        c2: category({ b: reference("c3", "c") }),
        c3: category({ c: { ...named("C", "About C\n\nAbout B"), labels: { lb: true } } }),
      },
      merged: {
        c2: { b: { ...held, carried: { description: "About B", labels: { lb: true } } } },
      },
    });
  const settled = [
    [["categories", "c2", "nodes", "b", "carried"], held],
    [[...original, "description"], "About C\n\nAbout B\n\nAbout A"],
    [[...original, "labels", "lb"], true],
    [[...original, "labels", "la"], true],
  ];

  it("stores what the original shows before a person writes its description", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).updateNode("c3", "c", { description: "Mine" });
    expect(writer.put.mock.calls).toEqual([...settled, [[...original, "description"], "Mine"]]);
  });

  it("stores nothing more for a new name", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).updateNode("c3", "c", { name: "Mine" });
    expect(writer.put.mock.calls).toEqual([[[...original, "name"], "Mine"]]);
  });

  it("stores what the original shows before a person takes a label off it", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).setNodeLabel("c3", "c", "la", false);
    expect(writer.put.mock.calls).toEqual(settled);
    expect(writer.remove.mock.calls).toEqual([[[...original, "labels", "la"]]]);
  });

  it("stores nothing for an edit of another node", () => {
    const content = line();
    content.categories.c1!.nodes.other = named("Other");
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).updateNode("c1", "other", { description: "Mine" });
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "other", "description"], "Mine"],
    ]);
  });

  it("points past a reference that goes, and stores what came through it", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteNode("c2", "b");
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a", "ref"], { categoryId: "c3", nodeId: "c" }],
      ...settled,
    ]);
  });

  it("points past the references of a category that goes", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteCategory("c2");
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a", "ref"], { categoryId: "c3", nodeId: "c" }],
      ...settled,
    ]);
  });

  it("takes a deleted label off what a merged node holds", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteLabel("la");
    expect(writer.remove.mock.calls).toEqual([
      [["labels", "la"]],
      [["categories", "c2", "nodes", "b", "labels", "la"]],
    ]);
  });

  it("reads the original with what no merge took", () => {
    const { store } = fakeStore(line());
    const service = new LibraryService(() => store);
    expect(service.origin("c1", "a")?.node.description).toBe("About C\n\nAbout B\n\nAbout A");
    expect(service.search("About A").nodes).toMatchObject([{ categoryId: "c3", nodeId: "c" }]);
    expect(service.highlights("c3", "la", null).nodes.c).toEqual({ step: null, relation: null });
  });

  it("stores only what reaches the edited node and no merge took", () => {
    const content = line();
    content.categories.c1!.nodes.elsewhere = reference("c3", "d");
    content.categories.c1!.nodes.taken = reference("c3", "c");
    content.categories.c3!.nodes.d = named("D");
    const taken = { description: "About E", labels: {} };
    content.merged.c1 = {
      elsewhere: { ...taken, carried: { description: "", labels: {} } },
      taken: { ...taken, carried: taken },
      // An entry with no reference at its place.
      restored: { ...taken, carried: taken },
    };
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).updateNode("c3", "c", { description: "Mine" });
    expect(writer.put.mock.calls).toEqual([...settled, [[...original, "description"], "Mine"]]);
  });

  it("stores nothing for an edit of a reference that another one names", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).setNodeLabel("c3", "gone", "la", true);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c3", "nodes", "gone", "labels", "la"], true],
    ]);
  });

  it.each([
    ["c3", "other"],
    ["c9", "b"],
    ["c2", "other"],
  ])(
    "leaves a chain that does not pass through the node that goes: %s, %s",
    (categoryId, nodeId) => {
      const { store, writer } = fakeStore(line());
      new LibraryService(() => store).deleteNode(categoryId, nodeId);
      expect(writer.put).not.toHaveBeenCalled();
    },
  );

  /** The line with X, a node that no merge names. */
  const withX = () => {
    const content = line();
    content.categories.c4 = category({ x: named("X") });
    return content;
  };

  it("stores what the original and the duplicate show before a merge", () => {
    const x = { categoryId: "c4", nodeId: "x" };
    const c = { categoryId: "c3", nodeId: "c" };
    const into = fakeStore(withX());
    new LibraryService(() => into.store).mergeNodes(c, x);
    expect(into.writer.put.mock.calls).toEqual([
      ...settled,
      [["categories", "c4", "nodes", "x", "ref"], c],
      [["categories", "c4", "nodes", "x", "carried"], { description: "", labels: {} }],
    ]);

    const shown = { description: "About C\n\nAbout B\n\nAbout A", labels: { lb: true, la: true } };
    const out = fakeStore(withX());
    new LibraryService(() => out.store).mergeNodes(x, c);
    expect(out.writer.put.mock.calls).toEqual([
      ...settled,
      [["categories", "c4", "nodes", "x", "description"], shown.description],
      [["categories", "c4", "nodes", "x", "labels", "lb"], true],
      [["categories", "c4", "nodes", "x", "labels", "la"], true],
      [[...original, "ref"], x],
      [[...original, "carried"], shown],
      [["categories", "c1", "nodes", "a", "ref"], x],
      [["categories", "c2", "nodes", "b", "ref"], x],
    ]);
  });

  it("keeps the labels of a merged node that another deletion does not name", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteLabel("none");
    expect(writer.remove.mock.calls).toEqual([[["labels", "none"]]]);
  });
});
