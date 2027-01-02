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
  /** B records its paragraphs that the description of the original lacks. */
  const record = (removed: string) => [
    ["categories", "c2", "nodes", "b", "carried"],
    { ...held, description: removed },
  ];
  const labels = [
    [[...original, "labels", "lb"], true],
    [[...original, "labels", "la"], true],
  ];
  const settled = [
    record(""),
    [[...original, "description"], "About C\n\nAbout B\n\nAbout A"],
    ...labels,
  ];
  const edited = [record(held.description), ...labels, [[...original, "description"], "Mine"]];

  it("records the merged paragraphs that the description of a person lacks", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).updateNode("c3", "c", { description: "Mine" });
    expect(writer.put.mock.calls).toEqual(edited);
  });

  it("stores nothing more for a new name", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).updateNode("c3", "c", { name: "Mine" });
    expect(writer.put.mock.calls).toEqual([[[...original, "name"], "Mine"]]);
  });

  it("stores the labels and no description before a person takes a label off the original", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).setNodeLabel("c3", "c", "la", false);
    expect(writer.put.mock.calls).toEqual([
      [
        ["categories", "c2", "nodes", "b", "carried"],
        { description: "About B", labels: held.labels },
      ],
      [[...original, "labels", "lb"], true],
      [[...original, "labels", "la"], true],
    ]);
    expect(writer.remove.mock.calls).toEqual([[[...original, "labels", "la"]]]);
  });

  it("stores nothing for a label switch when a merged node owes only a paragraph", () => {
    const content = line();
    content.merged.c2!.b!.carried = { description: "About B", labels: held.labels };
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).setNodeLabel("c3", "c", "la", true);
    expect(writer.put.mock.calls).toEqual([[[...original, "labels", "la"], true]]);
  });

  it("stores nothing for a merged node with no record of what its merge carried", () => {
    const content = line();
    delete content.merged.c2!.b!.carried;
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).updateNode("c3", "c", { description: "Mine" });
    expect(writer.put.mock.calls).toEqual([[[...original, "description"], "Mine"]]);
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

  it("hides a merged node that a person removes, and removes its links", () => {
    const content = line();
    content.categories.c2 = category({ ...content.categories.c2!.nodes, x: named("X") }, [
      ["b", "x"],
    ]);
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).deleteNode("c2", "b");
    expect(writer.put.mock.calls).toEqual([[["categories", "c2", "nodes", "b", "hidden"], true]]);
    expect(writer.remove.mock.calls).toEqual([[["categories", "c2", "edges", "b>x"]]]);
  });

  it("removes a reference that a person added, and stores what its original shows", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteNode("c1", "a");
    expect(writer.put.mock.calls).toEqual(settled);
    expect(writer.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a"]]]);
  });

  it("removes a node that was a merged node before", () => {
    const content = line();
    content.merged.c3 = { c: held };
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).deleteNode("c3", "c");
    expect(writer.put).not.toHaveBeenCalled();
    expect(writer.remove.mock.calls).toEqual([[["categories", "c3", "nodes", "c"]]]);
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
    expect(writer.put.mock.calls).toEqual(edited);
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

  it("writes nothing on the original in a merge, so a merge on another device replaces no text", () => {
    const { store, writer } = fakeStore(withX());
    new LibraryService(() => store).mergeNodes(c, x);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c4", "nodes", "x", "ref"], c],
      [["categories", "c4", "nodes", "x", "carried"], { description: "", labels: {} }],
      [["categories", "c4", "nodes", "x", "order"], 1],
    ]);
  });

  it("writes no description of a duplicate, which another person can be editing", () => {
    const shown = { description: "About C\n\nAbout B\n\nAbout A", labels: { lb: true, la: true } };
    const { store, writer } = fakeStore(withX());
    new LibraryService(() => store).mergeNodes(x, c);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c4", "nodes", "x", "labels", "lb"], true],
      [["categories", "c4", "nodes", "x", "labels", "la"], true],
      [[...original, "ref"], x],
      [[...original, "carried"], { description: "", labels: shown.labels }],
      [[...original, "order"], 1],
      [["categories", "c1", "nodes", "a", "ref"], x],
      [["categories", "c2", "nodes", "b", "ref"], x],
      [["categories", "c2", "nodes", "b", "order"], 2],
    ]);
  });

  it("hides a merged node in the category of the original, and orders it after the duplicate", () => {
    const content = line();
    content.categories.c2!.nodes.y = named("Y");
    const y = { categoryId: "c2", nodeId: "y" };
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).mergeNodes(y, c);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "c2", "nodes", "y", "labels", "lb"], true],
      [["categories", "c2", "nodes", "y", "labels", "la"], true],
      [[...original, "ref"], y],
      [[...original, "carried"], { description: "", labels: held.labels }],
      [[...original, "order"], 1],
      [["categories", "c1", "nodes", "a", "ref"], y],
      [["categories", "c2", "nodes", "b", "order"], 2],
      [["categories", "c2", "nodes", "b", "ref"], y],
      [["categories", "c2", "nodes", "b", "hidden"], true],
    ]);
    // A removal would take the text that another person keeps under the node at the same time.
    expect(writer.remove.mock.calls).toEqual([[[...original, "hidden"]]]);
  });

  it("stores no description before a merge that removes a reference a person added", () => {
    const content = line();
    content.categories.c1!.nodes.z = named("Z");
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).mergeNodes({ categoryId: "c1", nodeId: "z" }, c);
    expect(writer.put.mock.calls.filter(([path]) => path.at(-1) === "description")).toEqual([]);
  });

  it("orders a merge after each merge into the original, and what came with it after that", () => {
    const content = withX();
    const carried = { description: "", labels: {} };
    content.categories.c1!.nodes.d = reference("c4", "x");
    content.categories.c1!.nodes.far = reference("c2", "far");
    content.categories.c2!.nodes.far = named("Far");
    content.merged.c1 = {
      d: { ...carried, carried, order: 3 },
      far: { ...carried, carried, order: 9 },
    };
    content.merged.c2!.b!.order = 2;
    const { store, writer } = fakeStore(content);
    new LibraryService(() => store).mergeNodes(x, c);
    expect(writer.put.mock.calls.filter(([path]) => path.at(-1) === "order")).toEqual([
      [[...original, "order"], 4],
      [["categories", "c2", "nodes", "b", "order"], 5],
    ]);
  });

  it("keeps the labels of a merged node that another deletion does not name", () => {
    const { store, writer } = fakeStore(line());
    new LibraryService(() => store).deleteLabel("none");
    expect(writer.remove.mock.calls).toEqual([[["labels", "none"]]]);
  });
});
