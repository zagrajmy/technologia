import { describe, expect, it } from "vitest";

import type { CategoryDTO, LibraryDTO } from "../../src/pacts/library";

import {
  detachReferences,
  highlights,
  settleMerges,
  withMerges,
  withoutLooseItems,
} from "../../src/mills/nodes";
import {
  referenceRepairs,
  referencesToLostOriginals,
  repair,
  replaceWithOriginals,
  withRestored,
} from "../../src/mills/repair";
import { category, fakeWriter, library, named, node, reference } from "./helpers";

describe("referencesToLostOriginals", () => {
  const held = { description: "", labels: {} };

  it("gives the merged node whose original is gone", () => {
    const categories = { c1: category({ a: reference("c2", "gone") }), c2: category({}) };
    expect(referencesToLostOriginals({ categories, merged: { c1: { a: held } } })).toEqual([
      { categoryId: "c1", nodeId: "a" },
    ]);
  });

  it("gives the merged node whose original was in a category that is gone", () => {
    const categories = { c1: category({ a: reference("c2", "b") }) };
    expect(referencesToLostOriginals({ categories, merged: { c1: { a: held } } })).toEqual([
      { categoryId: "c1", nodeId: "a" },
    ]);
  });

  it("leaves a reference that holds no data of a merge", () => {
    const categories = { c1: category({ a: reference("c2", "gone") }) };
    expect(referencesToLostOriginals({ categories, merged: {} })).toEqual([]);
  });

  it("gives only the reference next to the gap in a chain", () => {
    const categories = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c3", "gone") }),
    };
    const merged = { c1: { a: held }, c2: { b: held } };
    expect(referencesToLostOriginals({ categories, merged })).toEqual([
      { categoryId: "c2", nodeId: "b" },
    ]);
  });

  it("leaves a merged node that has its original, and one that is a node again", () => {
    const categories = {
      c1: category({ a: reference("c2", "b"), back: node() }),
      c2: category({ b: node() }),
    };
    const merged = { c1: { a: held, back: held, absent: held } };
    expect(referencesToLostOriginals({ categories, merged })).toEqual([]);
  });
});

const labelled = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, true as const]));
/** What a node held when it was merged, and what the merge took to the original. */
const mergedNode = (description: string, labels: string[], carried = "", taken: string[] = []) => ({
  description,
  labels: labelled(labels),
  carried: { description: carried, labels: labelled(taken) },
});

const shownAt = (view: ReturnType<typeof withMerges>) => view.categories.c3?.nodes.c;

/** C with a merged node of its own category. */
const withOwn = (hidden: boolean) =>
  library({
    categories: {
      c3: category({ c: named("C", "About C"), h: reference("c3", "c") }),
    },
    merged: { c3: { h: { ...mergedNode("About H", ["lh"]), ...(hidden && { hidden }) } } },
  });

describe("withMerges", () => {
  const original = { categoryId: "c3", nodeId: "c" };

  it("names the original at the end of a chain and shows on it what no merge took", () => {
    const line = library({
      categories: {
        c1: category({ a: reference("c2", "b") }),
        c2: category({ b: reference("c3", "c") }),
        c3: category({
          c: { ...named("C", "About C\n\nAbout B"), labels: labelled(["lc", "lb"]) },
        }),
      },
      merged: {
        c2: { b: mergedNode("About B\n\nAbout A", ["lb", "la"], "About B", ["lb"]) },
      },
    });
    const view = withMerges(line);
    expect(view.categories.c1?.nodes.a).toEqual({ x: 0, y: 0, ref: original });
    expect(shownAt(view)).toMatchObject({
      description: "About C\n\nAbout B\n\nAbout A",
      labels: labelled(["lc", "lb", "la"]),
    });
    expect(line.categories.c1?.nodes.a).toEqual(reference("c2", "b"));
    expect(withMerges(line)).toBe(view);
  });

  it("shows on the original what a hidden merged node of its category holds", () => {
    expect(shownAt(withMerges(withOwn(true)))).toMatchObject({
      description: "About C\n\nAbout H",
      labels: labelled(["lh"]),
    });
    // A merged node that no merge hid waits for the repair.
    expect(shownAt(withMerges(withOwn(false)))).toMatchObject({
      description: "About C",
      labels: {},
    });
  });

  it("walks a chain of thousands of references once", { timeout: 1000 }, () => {
    const length = 4000;
    const steps = Array.from({ length }, (_, i) => [
      `c${i}`,
      category({ r: reference(`c${i + 1}`, i + 1 < length ? "r" : "end") }),
    ]);
    const view = withMerges(
      library({
        categories: { ...Object.fromEntries(steps), [`c${length}`]: category({ end: node() }) },
      }),
    );

    const end = { categoryId: `c${length}`, nodeId: "end" };
    for (const at of ["c0", "c1999", "c3999"]) {
      expect(view.categories[at]?.nodes.r).toMatchObject({ ref: end });
    }
  });

  it("highlights a label over a long chain to a lost original", { timeout: 1000 }, () => {
    const length = 4000;
    const ids = ["c0", "c1"];
    const categories = Object.fromEntries(
      ids.map((id, side) => [
        id,
        category(
          Object.fromEntries(
            Array.from({ length: length / 2 }, (_, half) => {
              const i = half * 2 + side;
              return [`r${i}`, reference(`c${(i + 1) % 2}`, `r${i + 1}`)];
            }),
          ),
        ),
      ]),
    );

    const { nodes } = highlights(withMerges(library({ categories })), "c0", "l1", null);

    expect(Object.values(nodes)).toEqual(
      Array.from({ length: length / 2 }, () => ({ step: "dim", relation: null })),
    );
  });

  it("adds none that the original holds or a merge took, and keeps the repeats of one node", () => {
    const view = withMerges(
      library({
        categories: {
          c1: category({ a: reference("c3", "c"), again: reference("c3", "c") }),
          c3: category({ c: named("C", "Held") }),
        },
        merged: {
          c1: {
            a: mergedNode("One\n\nTaken\n\nOne", ["l1"], "Taken"),
            again: mergedNode("One\n\nTwo\n\nHeld", []),
          },
        },
      }),
    );
    expect(shownAt(view)).toMatchObject({
      description: "Held\n\nOne\n\nOne\n\nTwo",
      labels: labelled(["l1"]),
    });
  });

  it("puts no empty paragraph before the first one", () => {
    const view = withMerges(
      library({
        categories: {
          c1: category({ a: reference("c3", "c") }),
          c3: category({ c: node() }),
        },
        merged: { c1: { a: mergedNode("One", []) } },
      }),
    );
    expect(shownAt(view)).toMatchObject({ description: "One" });
  });

  it("adds nothing for a node merged without a record of what the merge took", () => {
    const view = withMerges(
      library({
        categories: {
          c1: category({ a: reference("c3", "c") }),
          c3: category({ c: node() }),
        },
        merged: { c1: { a: { description: "Old", labels: labelled(["l1"]) } } },
      }),
    );
    expect(shownAt(view)).toEqual(node());
  });

  it("adds no label that the merge took and a person took off the original since", () => {
    const view = withMerges(
      library({
        categories: {
          c1: category({ a: reference("c3", "c") }),
          c3: category({ c: node() }),
        },
        merged: { c1: { a: mergedNode("", ["taken", "late"], "", ["taken"]) } },
      }),
    );
    expect(shownAt(view)).toEqual(node(0, 0, ["late"]));
  });

  it("leaves a ring, a lost original and a chain into its own category to the other repairs", () => {
    const categories = {
      c1: category({
        ring: reference("c2", "ring"),
        lost: reference("c2", "lost"),
        back: reference("c2", "back"),
        d: node(),
      }),
      c2: category({
        ring: reference("c1", "ring"),
        lost: reference("c3", "gone"),
        back: reference("c1", "d"),
      }),
    };
    const late = mergedNode("One", []);
    const view = withMerges(
      library({ categories, merged: { c1: { ring: late, lost: late, back: late } } }),
    );
    expect(view.categories.c1).toEqual(categories.c1);
  });
});

const place = (categoryId: string, nodeId: string) => ({ categoryId, nodeId });

describe("settleMerges", () => {
  it("stores the paragraph and the label that no merge took, and records the label", () => {
    const w = fakeWriter();
    settleMerges(
      w,
      library({
        categories: {
          c1: category({ a: reference("c3", "c"), b: reference("c3", "c") }),
          c3: category({ c: named("C", "About C") }),
        },
        merged: { c1: { a: mergedNode("About A", []), b: mergedNode("", ["lb"]) } },
      }),
      place("c3", "c"),
    );
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "b", "carried"], { description: "", labels: { lb: true } }],
      [["categories", "c3", "nodes", "c", "description"], "About C\n\nAbout A"],
      [["categories", "c3", "nodes", "c", "labels", "lb"], true],
    ]);
  });

  it("records only the paragraphs of a merged node that the written description lacks", () => {
    const content = library({
      categories: {
        c1: category({ a: reference("c3", "c"), b: reference("c3", "c") }),
        c3: category({ c: named("C", "About C\n\nOne\n\nTwo\n\nAbout B") }),
      },
      merged: {
        c1: { a: mergedNode("One\n\nTwo", [], ""), b: mergedNode("About B", [], "About B") },
      },
    });
    const w = fakeWriter();
    settleMerges(w, content, place("c3", "c"), false, "About C\n\nTwo\n\nAbout B");
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a", "carried"], { description: "One", labels: {} }],
      [["categories", "c1", "nodes", "b", "carried"], { description: "", labels: {} }],
    ]);
  });

  it("writes no description that the original holds already", () => {
    const content = library({
      categories: {
        c1: category({ a: reference("c3", "c") }),
        c3: category({ c: named("C", "About C\n\nAbout A") }),
      },
      merged: { c1: { a: mergedNode("About A", []) } },
    });
    const w = fakeWriter();
    settleMerges(w, content, place("c3", "c"));
    expect(w.put).not.toHaveBeenCalled();
  });

  it("leaves the record of the paragraphs for a settle of the labels", () => {
    const content = library({
      categories: {
        c1: category({ a: reference("c3", "c") }),
        c3: category({ c: named("C", "About C") }),
      },
      merged: { c1: { a: mergedNode("About A", ["la"], "About A") } },
    });
    const w = fakeWriter();
    settleMerges(w, content, place("c3", "c"), true);
    expect(w.put.mock.calls).toEqual([
      [
        ["categories", "c1", "nodes", "a", "carried"],
        { description: "About A", labels: { la: true } },
      ],
      [["categories", "c3", "nodes", "c", "labels", "la"], true],
    ]);
  });

  it("stores nothing for a reference to a node of another category with the same id", () => {
    const w = fakeWriter();
    settleMerges(
      w,
      library({
        categories: {
          c1: category({ x: reference("c4", "c") }),
          c3: category({ c: node() }),
          c4: category({ c: node() }),
        },
        merged: { c1: { x: mergedNode("About X", []) } },
      }),
      place("c3", "c"),
    );
    expect(w.put).not.toHaveBeenCalled();
  });

  it("stores nothing on a reference and on a place with no node", () => {
    const lib = library({
      categories: {
        c1: category({ a: reference("c2", "b"), lost: reference("c2", "gone") }),
        c2: category({ b: reference("c1", "a") }),
      },
      merged: { c1: { a: mergedNode("About A", []), lost: mergedNode("About L", []) } },
    });
    const w = fakeWriter();
    settleMerges(w, lib, place("c2", "b"));
    settleMerges(w, lib, place("c2", "gone"));
    expect(w.put).not.toHaveBeenCalled();
  });
});

/** O goes. Each of the other nodes is a merged node that leads to O. */
const removals = (marked: Record<string, "hidden" | "removed">, ref = place("c2", "o")) => {
  const mark = (id: string) => ({
    ...(marked[id] === "hidden" && { hidden: true as const }),
    ...(marked[id] === "removed" && { removed: place("c2", "o") }),
  });
  const w = fakeWriter();
  detachReferences(
    w,
    library({
      categories: {
        c1: category({ far: { ...reference("c2", "o"), ref } }),
        c2: category({ o: node(), own: reference("c2", "o") }),
      },
      merged: {
        c1: { far: { ...mergedNode("About F", []), ...mark("far") } },
        c2: { own: { ...mergedNode("About N", []), ...mark("own") } },
      },
    }),
    ({ categoryId, nodeId }) => categoryId === "c2" && nodeId === "o",
  );
  return w.remove.mock.calls;
};

describe("detachReferences", () => {
  it("leaves a reference that names a node that goes, which is no reference", () => {
    const w = fakeWriter();
    detachReferences(
      w,
      library({
        categories: {
          c1: category({ r: reference("c2", "o") }),
          c2: category({ o: node() }),
        },
      }),
      ({ categoryId, nodeId }) => categoryId === "c2" && nodeId === "o",
    );
    expect(w.put).not.toHaveBeenCalled();
  });

  it("removes a merged node that a person removed, with its original", () => {
    expect(removals({ far: "removed" })).toEqual([[["categories", "c1", "nodes", "far"]]]);
  });

  it("leaves a merged node that shows, and one that a merge hid", () => {
    expect(removals({ own: "hidden" })).toEqual([]);
    expect(removals({ far: "hidden" })).toEqual([]);
  });

  it("leaves a merged node that a person removed when its original stays", () => {
    expect(removals({ far: "removed" }, place("c2", "other"))).toEqual([]);
  });
});

describe("withRestored", () => {
  it("leaves only the place of a restored reference, and every other node as it is", () => {
    const categories = {
      c1: category({ r: { ...reference("c2", "n"), x: 3, y: 4 }, kept: reference("c2", "n") }),
      c2: category({ n: node(), r: reference("c1", "r") }),
    };
    expect(withRestored(categories, [place("c1", "r")])).toEqual({
      c1: { ...categories.c1, nodes: { r: { x: 3, y: 4 }, kept: reference("c2", "n") } },
      c2: categories.c2,
    });
  });
});

describe("referenceRepairs", () => {
  it("restores the least reference of a ring, and puts it in the place of the others of its category", () => {
    const ring = {
      c1: category({ c: reference("c1", "a"), b: reference("c1", "c"), a: reference("c1", "b") }),
    };
    expect(referenceRepairs(ring)).toEqual({
      restored: [place("c1", "a")],
      replaced: [
        { ...place("c1", "c"), originalId: "a" },
        { ...place("c1", "b"), originalId: "a" },
      ],
    });
  });

  it("leaves the other reference of a ring, and a reference that leads into the ring", () => {
    const tailed = {
      c0: category({ tail: reference("c1", "a") }),
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c1", "a") }),
    };
    expect(referenceRepairs(tailed)).toEqual({ restored: [place("c1", "a")], replaced: [] });
  });

  it("picks a node of the least category, even when another category holds a lesser node", () => {
    const ring = {
      c1: category({ z: reference("c2", "a") }),
      c2: category({ a: reference("c1", "z") }),
    };
    expect(referenceRepairs(ring).restored).toEqual([place("c1", "z")]);
  });

  it("picks the reference of the least category of a ring across categories", () => {
    const ring = {
      c3: category({ n: reference("c1", "n") }),
      c2: category({ n: reference("c3", "n") }),
      c1: category({ n: reference("c2", "n") }),
    };
    expect(referenceRepairs(ring)).toEqual({ restored: [place("c1", "n")], replaced: [] });
  });

  it("restores each reference of a ring that a reference of the next category leads to", () => {
    const ring = {
      c1: category({ a: reference("c2", "b"), c: reference("c2", "d") }),
      c2: category({ b: reference("c1", "c"), d: reference("c1", "a") }),
    };
    expect(referenceRepairs(ring)).toEqual({
      restored: [place("c1", "a"), place("c2", "d"), place("c1", "c")],
      replaced: [],
    });
  });

  it("finds once the last reference of the chains that lead back to their own category", () => {
    const back = {
      c1: category({ a: reference("c2", "b"), again: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d") }),
    };
    expect(referenceRepairs(back)).toEqual({ restored: [place("c2", "b")], replaced: [] });
  });

  it("restores every reference of a chain that keeps leading back, in one result", () => {
    const chain = {
      c1: category({ a: reference("c2", "b"), c: reference("c2", "d") }),
      c2: category({ b: reference("c1", "c"), d: node() }),
    };
    expect(referenceRepairs(chain)).toEqual({
      restored: [place("c1", "c"), place("c2", "b")],
      replaced: [],
    });
  });

  it("leaves the references behind a reference that stays", () => {
    const chain = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c3", "c"), far: reference("c3", "c") }),
      c3: category({ c: reference("c4", "d"), d2: reference("c2", "far") }),
      c4: category({ d: node() }),
    };
    expect(referenceRepairs(chain)).toEqual({ restored: [], replaced: [] });
  });

  it("replaces each reference of a chain inside one category by the node at its end", () => {
    const chained = {
      c1: category({ a: reference("c1", "b"), b: reference("c1", "d"), d: node() }),
    };
    expect(referenceRepairs(chained)).toEqual({
      restored: [],
      replaced: [
        { ...place("c1", "b"), originalId: "d" },
        { ...place("c1", "a"), originalId: "d" },
      ],
    });
  });

  it("replaces each of two references that name one node of their category", () => {
    const twice = {
      c1: category({ r: reference("c1", "s"), again: reference("c1", "s"), s: node() }),
    };
    expect(referenceRepairs(twice).replaced).toEqual([
      { ...place("c1", "r"), originalId: "s" },
      { ...place("c1", "again"), originalId: "s" },
    ]);
  });

  it("restores a reference that leads back only after another one is replaced", () => {
    const mixed = {
      c1: category({ a: reference("c2", "b"), c: reference("c1", "d"), d: node() }),
      c2: category({ b: reference("c1", "c") }),
    };
    expect(referenceRepairs(mixed)).toEqual({
      restored: [place("c2", "b")],
      replaced: [{ ...place("c1", "c"), originalId: "d" }],
    });
  });

  it("replaces a reference by a restored reference of its own category", () => {
    const mixed = {
      c1: category({ s: reference("c2", "r"), t: node() }),
      c2: category({ q: reference("c1", "t"), r: reference("c2", "q") }),
    };
    expect(referenceRepairs(mixed)).toEqual({
      restored: [place("c2", "q")],
      replaced: [{ ...place("c2", "r"), originalId: "q" }],
    });
  });

  it("restores a reference for one branch behind it, and leaves the other branch", () => {
    const forked = {
      c1: category({ back: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d") }),
      c3: category({ side: reference("c2", "b"), other: reference("c1", "d") }),
    };
    expect(referenceRepairs(forked)).toEqual({ restored: [place("c2", "b")], replaced: [] });
  });

  it("keeps the categories of a long branch when a short branch joins it", () => {
    const joined = {
      c1: category({ hub: reference("c2", "t") }),
      c3: category({ short: reference("c1", "hub"), mid: reference("c1", "hub") }),
      c2: category({ deep: reference("c3", "mid"), t: node() }),
    };
    expect(referenceRepairs(joined)).toEqual({ restored: [place("c1", "hub")], replaced: [] });
  });

  it("keeps the categories of a branch when a branch of the same length joins it", () => {
    const joined = {
      c3: category({ y: reference("c2", "p") }),
      c4: category({ z: reference("c3", "y") }),
      c2: category({ p: reference("c1", "t") }),
      c1: category({ x: reference("c2", "p"), t: node() }),
    };
    expect(referenceRepairs(joined)).toEqual({ restored: [place("c2", "p")], replaced: [] });
  });

  it("leaves a node, a reference to another category, a lost original and what leads to it", () => {
    const fine = {
      c1: category({
        n: node(),
        out: reference("c2", "m"),
        lost: reference("c2", "gone"),
        toLost: reference("c2", "alsoLost"),
      }),
      c2: category({ m: node(), alsoLost: reference("c1", "lost") }),
    };
    expect(referenceRepairs(fine)).toEqual({ restored: [], replaced: [] });
  });

  it("restores a long chain between two categories from its end to its start", () => {
    const length = 5000;
    const nodes: [CategoryDTO["nodes"], CategoryDTO["nodes"]] = [{}, {}];
    for (let i = 0; i < length; i++) {
      nodes[i % 2]![`n${i}`] =
        i === length - 1 ? node() : reference(`c${((i + 1) % 2) + 1}`, `n${i + 1}`);
    }
    const { restored, replaced } = referenceRepairs({
      c1: category(nodes[0]),
      c2: category(nodes[1]),
    });
    expect(replaced).toEqual([]);
    // The first reference has no reference behind it, so it stays.
    expect(restored.map(({ nodeId }) => nodeId)).toEqual(
      Array.from({ length: length - 2 }, (_, i) => `n${length - 2 - i}`),
    );
  });
});

describe("withoutLooseItems", () => {
  it("leaves out a hidden merged node and its links, and keeps the other merged nodes", () => {
    const held = { description: "", labels: {} };
    const shown = { a: node(), r: reference("c2", "x") };
    const content = library({
      categories: { c1: category({ ...shown, h: reference("c1", "a") }, [["h", "a"]]) },
      merged: { c1: { h: { ...held, hidden: true }, r: held } },
    });
    expect(withoutLooseItems(content).categories).toEqual({ c1: category(shown) });
  });
});

const runReplace = (
  categories: Record<string, CategoryDTO>,
  ids: [string, string, string][],
  merged: LibraryDTO["merged"] = {},
) => {
  const w = fakeWriter();
  replaceWithOriginals(
    w,
    categories,
    ids.map(([categoryId, nodeId, originalId]) => ({ categoryId, nodeId, originalId })),
    merged,
  );
  return w;
};

describe("replaceWithOriginals", () => {
  it("points a reference that named the removed reference at the original", () => {
    const chain = {
      c1: category({ a: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d") }),
      c3: category({ x: reference("c1", "a"), y: reference("c2", "b") }),
    };
    const w = runReplace(chain, [["c1", "a", "d"]]);
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a"]]]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c3", "nodes", "x", "ref"], { categoryId: "c1", nodeId: "d" }],
    ]);
  });

  it("does not point a reference that is removed itself", () => {
    const chain = {
      c1: category({ p: reference("c1", "a"), a: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d") }),
    };
    const w = runReplace(chain, [
      ["c1", "p", "d"],
      ["c1", "a", "d"],
    ]);
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "p"]],
      [["categories", "c1", "nodes", "a"]],
    ]);
    expect(w.put).not.toHaveBeenCalled();
  });

  it("moves the links of the reference to the original", () => {
    const c1 = category({ r: reference("c2", "m"), o: node(), x: node() }, [["r", "x"]]);
    const w = runReplace({ c1, c2: category({ m: reference("c1", "o") }) }, [["c1", "r", "o"]]);
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "r"]],
      [["categories", "c1", "edges", "r>x"]],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o>x"], { source: "o", target: "x" }],
    ]);
  });

  it("moves a link between two replaced references to their originals", () => {
    const c1 = category(
      { r1: reference("c2", "m1"), r2: reference("c2", "m2"), o1: node(), o2: node() },
      [["r1", "r2"]],
    );
    const w = runReplace({ c1, c2: category({}) }, [
      ["c1", "r1", "o1"],
      ["c1", "r2", "o2"],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o1>o2"], { source: "o1", target: "o2" }],
    ]);
  });

  it("checks a moved link against the graph without the removed links", () => {
    // "x>r" goes with "r", so "o>x" closes no loop.
    const c1 = category({ r: reference("c2", "m"), o: node(), x: node() }, [
      ["r", "x"],
      ["r", "o"],
      ["x", "r"],
    ]);
    const w = runReplace({ c1, c2: category({}) }, [["c1", "r", "o"]]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o>x"], { source: "o", target: "x" }],
    ]);
  });

  it("drops a moved link that closes a loop with a link that stays", () => {
    const c1 = category({ r: reference("c2", "m"), o: node(), x: node() }, [
      ["r", "x"],
      ["x", "o"],
    ]);
    const w = runReplace({ c1, c2: category({}) }, [["c1", "r", "o"]]);
    expect(w.put).not.toHaveBeenCalled();
  });

  it("drops a moved link that closes a loop with another moved link", () => {
    const c1 = category(
      { r1: reference("c2", "m1"), r2: reference("c2", "m2"), o1: node(), o2: node() },
      [
        ["r1", "o2"],
        ["r2", "o1"],
      ],
    );
    const w = runReplace({ c1, c2: category({}) }, [
      ["c1", "r1", "o1"],
      ["c1", "r2", "o2"],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o1>o2"], { source: "o1", target: "o2" }],
    ]);
  });

  it("takes the moved links in the order of their ids, not in the order of the store", () => {
    const c1 = category(
      { r1: reference("c2", "m1"), r2: reference("c2", "m2"), o1: node(), o2: node() },
      [
        ["r2", "o1"],
        ["r1", "o2"],
      ],
    );
    const w = runReplace({ c1, c2: category({}) }, [
      ["c1", "r1", "o1"],
      ["c1", "r2", "o2"],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o1>o2"], { source: "o1", target: "o2" }],
    ]);
  });

  it("hides a merged node in place of removing it, and moves its links", () => {
    const own = {
      c1: category({ a: reference("c2", "b"), plain: node(), d: node(), e: node() }, [["a", "e"]]),
    };
    const held = { description: "", labels: {} };
    const w = runReplace(
      own,
      [
        ["c1", "a", "d"],
        ["c1", "plain", "d"],
      ],
      { c1: { a: held, plain: held } },
    );
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "edges", "a>e"]]]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a", "ref"], { categoryId: "c1", nodeId: "d" }],
      [["categories", "c1", "nodes", "a", "hidden"], true],
      [["categories", "c1", "nodes", "plain", "ref"], { categoryId: "c1", nodeId: "d" }],
      [["categories", "c1", "nodes", "plain", "hidden"], true],
      [["categories", "c1", "edges", "d>e"], { source: "d", target: "e" }],
    ]);
  });
  it.each([
    ["a node of another category", reference("c2", "d"), true, "ref"],
    ["another node of its category", reference("c1", "e"), true, "ref"],
    ["its original with no mark", reference("c1", "d"), false, "hidden"],
  ])("writes only what differs on a merged node that names %s", (_, a, hidden, key) => {
    const own = { c1: category({ a, d: node(), e: node() }), c2: category({ d: node() }) };
    const held = { description: "", labels: {}, ...(hidden && { hidden }) };
    const w = runReplace(own, [["c1", "a", "d"]], { c1: { a: held } });
    expect(w.put.mock.calls.map(([path]) => path.at(-1))).toEqual([key]);
    expect(w.remove).not.toHaveBeenCalled();
  });
  it("keeps a link to a node that has not arrived, and ignores it in the loop check", () => {
    const c1 = category({ r: reference("c2", "m"), o: node() }, [
      ["r", "late"],
      ["late", "o"],
    ]);
    const w = runReplace({ c1, c2: category({}) }, [["c1", "r", "o"]]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o>late"], { source: "o", target: "late" }],
    ]);
  });
});

const runRepair = (categories: Record<string, CategoryDTO>, merged: LibraryDTO["merged"] = {}) => {
  const w = fakeWriter();
  repair({ categories, merged })?.(w);
  return w;
};

describe("repair", () => {
  it("removes a loop that two peers close at the same moment", () => {
    const looped = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    const w = runRepair({ c1: looped });
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "edges", "b>a"]]]);
  });

  it("keeps the links that only loop through a missing node", () => {
    // "x" is missing. With it, "a>x" and "x>b" would close a loop with "b>a".
    const through = category({ a: node(), b: node() }, [
      ["a", "x"],
      ["x", "b"],
      ["b", "a"],
    ]);
    expect(repair(library({ categories: { c1: through } }))).toBeNull();
  });

  it("removes a link that ends on a reference after a merge on another peer", () => {
    const merged = category(
      { skill: node(), spell: node(), copy: reference("c1", "skill"), other: node() },
      [
        ["spell", "copy"],
        ["copy", "other"],
        ["skill", "other"],
      ],
    );
    const w = runRepair({ c2: merged });
    expect(w.remove.mock.calls).toEqual([[["categories", "c2", "edges", "spell>copy"]]]);
  });

  it("keeps a link out of a reference when a link into it goes", () => {
    const both = category({ a: node(), r: reference("c2", "o") }, [
      ["a", "r"],
      ["r", "a"],
    ]);
    const w = runRepair({ c1: both });
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "edges", "a>r"]]]);
  });

  it("keeps a link into a reference that a ring turns back into a node", () => {
    const w = runRepair({
      c1: category({ a: reference("c2", "b"), c: node() }, [["c", "a"]]),
      c2: category({ b: reference("c1", "a") }),
    });
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("turns a merged node whose original is gone back into a node", () => {
    // "x>a" ends on a reference that becomes a node again, so it stays.
    const w = runRepair(
      { c1: category({ a: reference("c2", "gone"), x: node() }, [["x", "a"]]) },
      { c1: { a: { description: "", labels: {} } } },
    );
    expect(w.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("gives no repair for a hidden merged node that names its original", () => {
    const own = { c1: category({ a: reference("c1", "d"), d: node() }) };
    const held = { description: "", labels: {}, hidden: true as const };
    expect(repair(library({ categories: own, merged: { c1: { a: held } } }))).toBeNull();
  });

  it("hides a merged node that names a node of its own category", () => {
    const w = runRepair(
      { c1: category({ a: reference("c1", "d"), d: node() }) },
      { c1: { a: { description: "", labels: {} } } },
    );
    expect(w.remove).not.toHaveBeenCalled();
    expect(w.put.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "hidden"], true]]);
  });

  it("takes the mark off a hidden merged node that becomes a node again", () => {
    const w = runRepair(
      { c1: category({ a: reference("c2", "gone") }) },
      { c1: { a: { description: "", labels: {}, hidden: true } } },
    );
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a", "ref"]],
      [["categories", "c1", "nodes", "a", "hidden"]],
    ]);
  });

  it("gives no repair for a chain of references that does not close", () => {
    const chain = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c3", "c") }),
      c3: category({ c: node() }),
    };
    expect(repair(library({ categories: chain }))).toBeNull();
  });

  it("turns the last reference of a chain that leads back to its own category into a node", () => {
    // "x>b" ends on a reference that becomes a node again, so it stays.
    const w = runRepair({
      c1: category({ a: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d"), x: node() }, [["x", "b"]]),
    });
    expect(w.remove.mock.calls).toEqual([[["categories", "c2", "nodes", "b", "ref"]]]);
    expect(w.put).not.toHaveBeenCalled();
  });

  it("keeps a link into each reference of a chain that becomes a node again", () => {
    const w = runRepair({
      c1: category({ a: reference("c2", "b"), c: reference("c2", "d") }),
      c2: category({ b: reference("c1", "c"), d: node(), x: node() }, [["x", "b"]]),
    });
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "c", "ref"]],
      [["categories", "c2", "nodes", "b", "ref"]],
    ]);
  });

  it("makes a node of a reference that named a replaced reference", () => {
    const w = runRepair({
      c1: category({ a: reference("c2", "b"), c: reference("c1", "d"), d: node() }),
      c2: category({ b: reference("c1", "c") }),
    });
    // `b` stops being a reference, so no write gives it the original of `c` to name.
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c2", "nodes", "b", "ref"]],
      [["categories", "c1", "nodes", "c"]],
    ]);
    expect(w.put).not.toHaveBeenCalled();
  });

  it("puts the original in the place of a reference that names a node of its own category", () => {
    const w = runRepair({
      c1: category({ a: reference("c1", "d"), d: node(), e: node(), f: node() }, [
        ["a", "e"],
        ["a", "d"],
        ["e", "f"],
      ]),
    });
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a"]],
      [["categories", "c1", "edges", "a>e"]],
      [["categories", "c1", "edges", "a>d"]],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "d>e"], { source: "d", target: "e" }],
    ]);
  });

  it("moves a link of a displaced reference against the links that the cleanup keeps", () => {
    // "x>r" ends on a reference and goes, so "o>x" closes no loop.
    const w = runRepair({
      c1: category({ r: reference("c1", "o"), o: node(), x: node() }, [
        ["r", "x"],
        ["x", "r"],
      ]),
    });
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o>x"], { source: "o", target: "x" }],
    ]);
  });

  it("moves a link of a displaced reference against the links that are left when a loop goes", () => {
    // "c>a" closes a loop and goes, so "a>c" closes no loop.
    const w = runRepair({
      c1: category({ a: node(), b: node(), c: node(), r: reference("c1", "a") }, [
        ["a", "b"],
        ["b", "c"],
        ["c", "a"],
        ["r", "c"],
      ]),
    });
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c1", "edges", "c>a"]],
      [["categories", "c1", "nodes", "r"]],
      [["categories", "c1", "edges", "r>c"]],
    ]);
    expect(w.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "a>c"], { source: "a", target: "c" }],
    ]);
  });

  it("removes a link into a reference that shares its id with a node that a ring gives back", () => {
    const w = runRepair({
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c1", "a"), plain: node() }),
      c3: category({ a: reference("c2", "plain"), x: node() }, [["x", "a"]]),
    });
    expect(w.remove.mock.calls).toEqual([
      [["categories", "c3", "edges", "x>a"]],
      [["categories", "c1", "nodes", "a", "ref"]],
    ]);
  });
});
