import { describe, expect, it } from "vitest";

import { LibraryService } from "../../src/mills/library";
import { category, fakeStore, library, named, reference } from "./helpers";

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

  const x = { categoryId: "c4", nodeId: "x" };
  const c = { categoryId: "c3", nodeId: "c" };

  it("stores what the original shows before a merge", () => {
    const { store, writer } = fakeStore(withX());
    new LibraryService(() => store).mergeNodes(c, x);
    expect(writer.put.mock.calls).toEqual([
      ...settled,
      [["categories", "c4", "nodes", "x", "ref"], c],
      [["categories", "c4", "nodes", "x", "carried"], { description: "", labels: {} }],
    ]);
  });

  it("stores what the duplicate shows before a merge", () => {
    const shown = { description: "About C\n\nAbout B\n\nAbout A", labels: { lb: true, la: true } };
    const { store, writer } = fakeStore(withX());
    new LibraryService(() => store).mergeNodes(x, c);
    expect(writer.put.mock.calls).toEqual([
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
