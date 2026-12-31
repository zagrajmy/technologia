import { describe, expect, it, vi } from "vitest";

import type { CategoryDTO, StoreWriterProtocol } from "../../src/pacts/library";

import { arrange } from "../../src/mills/layout";
import {
  detachReferences,
  highlights,
  loopingEdges,
  nearLink,
  neighbours,
  origin,
  referenceRepairs,
  replaceWithOriginals,
  search,
  settleMerges,
  textsByCategory,
  textsOf,
  withMerges,
  withRestored,
  wouldCreateCycle,
} from "../../src/mills/nodes";
import { LINK_OFFER_GAP, NODE_HEIGHT, NODE_WIDTH } from "../../src/specs";
import { category, library, many, named, node, reference, text, withReference } from "./helpers";

describe("wouldCreateCycle", () => {
  const edges = [
    { source: "a", target: "b" },
    { source: "b", target: "c" },
  ];

  it("rejects an edge back to an ancestor", () => {
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
  });

  it("rejects an edge from a node to itself", () => {
    expect(wouldCreateCycle(edges, "a", "a")).toBe(true);
  });

  it("allows a second path forward", () => {
    expect(wouldCreateCycle(edges, "a", "c")).toBe(false);
  });

  it("follows every link out of a node", () => {
    const fork = [
      { source: "a", target: "b" },
      { source: "a", target: "c" },
      { source: "b", target: "d" },
      { source: "c", target: "e" },
    ];
    expect(wouldCreateCycle(fork, "d", "a")).toBe(true);
    expect(wouldCreateCycle(fork, "e", "a")).toBe(true);
  });

  it("ends on a stored loop that the new link does not touch", () => {
    const looped = [
      { source: "a", target: "b" },
      { source: "b", target: "a" },
    ];
    expect(wouldCreateCycle(looped, "x", "a")).toBe(false);
  });

  it("allows a link when two paths meet and neither leads back", () => {
    const diamond = [
      { source: "a", target: "b" },
      { source: "a", target: "c" },
      { source: "b", target: "d" },
      { source: "c", target: "d" },
    ];
    expect(wouldCreateCycle(diamond, "x", "a")).toBe(false);
  });
});

describe("loopingEdges", () => {
  it("removes the later of two opposite links", () => {
    expect(
      loopingEdges(
        category({}, [
          ["b", "a"],
          ["a", "b"],
        ]).edges,
      ),
    ).toEqual(["b>a"]);
  });

  it("removes one link of a longer loop and keeps the links outside it", () => {
    const { edges } = category({}, [
      ["a", "b"],
      ["b", "c"],
      ["c", "a"],
      ["c", "d"],
    ]);
    expect(loopingEdges(edges)).toEqual(["c>a"]);
  });

  it("removes a link from a node to itself", () => {
    expect(loopingEdges(category({}, [["a", "a"]]).edges)).toEqual(["a>a"]);
  });

  it("removes nothing from a tree without loops", () => {
    expect(
      loopingEdges(
        category({}, [
          ["a", "b"],
          ["a", "c"],
          ["b", "d"],
          ["c", "d"],
        ]).edges,
      ),
    ).toEqual([]);
  });
});

describe("origin", () => {
  const dim = { step: "dim", relation: null };
  const skill = node(0, 0, ["owned"]);
  const lib = library({
    categories: {
      combat: category({ skill, again: reference("magic", "ref") }),
      magic: category({
        ref: reference("combat", "skill"),
        lost: reference("combat", "gone"),
        chained: reference("combat", "again"),
      }),
    },
  });

  it("gives a plain node as its own origin", () => {
    expect(origin(lib, "combat", "skill")).toEqual({
      categoryId: "combat",
      nodeId: "skill",
      node: skill,
    });
  });

  it("gives the original of a reference", () => {
    expect(origin(lib, "magic", "ref")).toEqual({
      categoryId: "combat",
      nodeId: "skill",
      node: skill,
    });
  });

  it("gives nothing for a missing node and a lost original", () => {
    expect(origin(lib, "magic", "nowhere")).toBeNull();
    expect(origin(lib, "magic", "lost")).toBeNull();
  });

  it("follows a chain of references to the final original", () => {
    expect(origin(lib, "magic", "chained")).toEqual({
      categoryId: "combat",
      nodeId: "skill",
      node: skill,
    });
  });

  it("gives nothing for a chain that ends in the category of the reference", () => {
    expect(origin(lib, "combat", "again")).toBeNull();
  });

  it("shows the end of a chain whose first step stays in the category of the reference", () => {
    const stays = library({
      categories: {
        a: category({ r: reference("a", "x"), x: reference("b", "y") }),
        b: category({ y: node() }),
      },
    });
    expect(origin(stays, "a", "r")).toEqual({
      categoryId: "b",
      nodeId: "y",
      node: node(),
    });
  });

  it("gives nothing for a chain that ends on a lost original", () => {
    const broken = library({
      categories: {
        a: category({ r: reference("b", "r") }),
        b: category({ r: reference("c", "gone") }),
      },
    });
    expect(origin(broken, "a", "r")).toBeNull();
  });

  it("gives nothing for a ring of references and for a reference that leads into one", () => {
    const ring = library({
      categories: {
        a: category({ r: reference("b", "r"), tail: reference("b", "r") }),
        b: category({ r: reference("c", "r") }),
        c: category({ r: reference("b", "r") }),
      },
    });
    expect(origin(ring, "b", "r")).toBeNull();
    expect(origin(ring, "a", "tail")).toBeNull();
  });

  it("gives nothing for a reference to a node of its own category", () => {
    const own = library({
      categories: { a: category({ s: node(), r: reference("a", "s") }) },
    });
    expect(origin(own, "a", "r")).toBeNull();
  });

  it("does not follow an id that names a built-in object property", () => {
    const odd = library({
      categories: {
        a: category({
          s: node(),
          toCategory: reference("constructor", "s"),
          toNode: reference("b", "constructor"),
        }),
        b: category({ t: node() }),
      },
    });
    expect(origin(odd, "a", "toCategory")).toBeNull();
    expect(origin(odd, "a", "toNode")).toBeNull();
    expect(origin(odd, "a", "constructor")).toBeNull();
    expect(highlights(odd, "a", "owned", null)).toEqual({
      nodes: { s: dim, toCategory: dim, toNode: dim },
      edges: {},
    });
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

  it("adds each paragraph once, and none that the original holds or a merge took", () => {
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
      description: "Held\n\nOne\n\nTwo",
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

const writer = () => ({
  put: vi.fn<StoreWriterProtocol["put"]>(),
  remove: vi.fn<StoreWriterProtocol["remove"]>(),
});

describe("settleMerges", () => {
  it("stores a paragraph with no label, and a label with no paragraph, that no merge took", () => {
    const w = writer();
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
      [["categories", "c1", "nodes", "a", "carried"], { description: "About A", labels: {} }],
      [["categories", "c1", "nodes", "b", "carried"], { description: "", labels: { lb: true } }],
      [["categories", "c3", "nodes", "c", "description"], "About C\n\nAbout A"],
      [["categories", "c3", "nodes", "c", "labels", "lb"], true],
    ]);
  });

  it("stores nothing for a reference to a node of another category with the same id", () => {
    const w = writer();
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
    const w = writer();
    settleMerges(w, lib, place("c2", "b"));
    settleMerges(w, lib, place("c2", "gone"));
    expect(w.put).not.toHaveBeenCalled();
  });
});

describe("detachReferences", () => {
  it("leaves a reference that names a node that goes, which is no reference", () => {
    const w = writer();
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

const runReplace = (categories: Record<string, CategoryDTO>, ids: [string, string, string][]) => {
  const w = {
    put: vi.fn<StoreWriterProtocol["put"]>(),
    remove: vi.fn<StoreWriterProtocol["remove"]>(),
  };
  replaceWithOriginals(
    w,
    categories,
    ids.map(([categoryId, nodeId, originalId]) => ({ categoryId, nodeId, originalId })),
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

describe("textsOf", () => {
  it("gives the texts of one category with their ids, and no text of another category", () => {
    const texts = { t1: text("c1", 1), t2: text("c2", 2), t3: text("c1", 3) };
    expect(textsOf(texts, "c1")).toEqual({ t1: texts.t1, t3: texts.t3 });
    expect(textsOf(texts, "c3")).toEqual({});
  });
});

describe("textsByCategory", () => {
  it("groups the texts by their category", () => {
    const texts = { t1: text("c1", 1), t2: text("c2", 2), t3: text("c1", 3) };
    expect(textsByCategory(texts)).toEqual(
      new Map([
        ["c1", [texts.t1, texts.t3]],
        ["c2", [texts.t2]],
      ]),
    );
  });
});

describe("neighbours", () => {
  it("returns what a node requires and what it unlocks", () => {
    const c = category({ a: node(), b: node(), c: node(), d: node() }, [
      ["a", "b"],
      ["b", "c"],
      ["b", "d"],
    ]);
    expect(neighbours(c, "b")).toEqual({ requires: ["a"], unlocks: ["c", "d"] });
  });
});

describe("highlights", () => {
  const plain = { step: null, relation: null };
  const chain = category(
    { a: node(0, 0, ["owned"]), b: node(0, 0, ["owned"]), c: node(), d: node() },
    [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
    ],
  );
  const lib = library({ categories: { c: chain } });

  it("marks nothing without a label and without a selected node", () => {
    expect(highlights(lib, "c", null, null)).toEqual({
      nodes: { a: plain, b: plain, c: plain, d: plain },
      edges: { "a>b": plain, "b>c": plain, "c>d": plain },
    });
  });

  it("marks the next steps, dims the rest and leaves the nodes with the label alone", () => {
    expect(highlights(lib, "c", "owned", null)).toEqual({
      nodes: {
        a: plain,
        b: plain,
        c: { step: "next", relation: null },
        d: { step: "dim", relation: null },
      },
      edges: {
        "a>b": { step: "dim", relation: null },
        "b>c": { step: "next", relation: null },
        "c>d": { step: "dim", relation: null },
      },
    });
  });

  it("gives a link of the selected node the relation of the node at its other end", () => {
    expect(highlights(lib, "c", null, "b")).toEqual({
      nodes: {
        a: { step: null, relation: "requires" },
        b: plain,
        c: { step: null, relation: "unlocks" },
        d: plain,
      },
      edges: {
        "a>b": { step: null, relation: "requires" },
        "b>c": { step: null, relation: "unlocks" },
        "c>d": plain,
      },
    });
  });

  it("marks for the label and for the selected node at once", () => {
    const { nodes, edges } = highlights(lib, "c", "owned", "c");
    expect(nodes.b).toEqual({ step: null, relation: "requires" });
    expect(nodes.d).toEqual({ step: "dim", relation: "unlocks" });
    expect(edges["b>c"]).toEqual({ step: "next", relation: "requires" });
  });

  it("takes a node that the selected node both requires and unlocks as unlocked", () => {
    const both = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    const unlocks = { step: null, relation: "unlocks" };
    expect(highlights(library({ categories: { c: both } }), "c", null, "a")).toEqual({
      nodes: { a: plain, b: unlocks },
      edges: { "a>b": unlocks, "b>a": unlocks },
    });
  });

  it("counts the labels of the original on a reference", () => {
    expect(highlights(withReference(["owned"]), "magic", "owned", null)).toEqual({
      nodes: { ref: plain, spell: { step: "next", relation: null } },
      edges: { "ref>spell": { step: "next", relation: null } },
    });
  });

  it("leaves out a link to a node that is gone", () => {
    const loose = category({ a: node() }, [["a", "gone"]]);
    expect(highlights(library({ categories: { c: loose } }), "c", null, "a")).toEqual({
      nodes: { a: plain },
      edges: {},
    });
  });

  it("marks an unlabelled node with a labelled prerequisite, and the link there", () => {
    const c = category(
      { a: node(0, 0, ["owned"]), b: node(), c: node(), d: node(0, 0, ["owned"]), e: node() },
      [
        ["a", "b"],
        ["c", "b"],
        ["a", "d"],
        ["b", "e"],
      ],
    );
    const dim = { step: "dim", relation: null };
    expect(highlights(library({ categories: { c } }), "c", "owned", null)).toEqual({
      nodes: { a: plain, b: { step: "next", relation: null }, c: dim, d: plain, e: dim },
      edges: {
        "a>b": { step: "next", relation: null },
        "c>b": dim,
        "a>d": dim,
        "b>e": dim,
      },
    });
  });

  it("ignores other labels", () => {
    const c = category({ a: node(0, 0, ["memorized"]), b: node() }, [["a", "b"]]);
    const dim = { step: "dim", relation: null };
    expect(highlights(library({ categories: { c } }), "c", "owned", null)).toEqual({
      nodes: { a: dim, b: dim },
      edges: { "a>b": dim },
    });
  });

  it("takes a reference without an original as a node without the label", () => {
    const lost = library({
      categories: {
        c1: category({ a: node(0, 0, ["owned"]), r: reference("gone", "x") }, [["a", "r"]]),
      },
    });
    const next = { step: "next", relation: null };
    expect(highlights(lost, "c1", "owned", null)).toEqual({
      nodes: { a: plain, r: next },
      edges: { "a>r": next },
    });
  });

  it("takes an empty id as a node like any other", () => {
    const c = category({ "": node(), b: node() }, [["", "b"]]);
    const unlocks = { step: null, relation: "unlocks" };
    expect(highlights(library({ categories: { c } }), "c", null, "")).toEqual({
      nodes: { "": plain, b: unlocks },
      edges: { ">b": unlocks },
    });
  });

  it("marks no relation when the selected node is not in the category", () => {
    expect(highlights(lib, "c", null, "elsewhere")).toEqual(highlights(lib, "c", null, null));
  });

  it("gives nothing for a category that is gone", () => {
    expect(highlights(library({}), "gone", "owned", "a")).toEqual({ nodes: {}, edges: {} });
  });
});

describe("search", () => {
  const lib = library({
    categories: {
      tools: {
        ...category({ axe: named("Stone axe", "Cuts wood"), fire: named("Fire") }),
        name: "Tools",
      },
      wood: {
        ...category({
          plank: named("Plank", "Sawn WOOD"),
          bow: named("Wooden bow", "wood and string"),
        }),
        name: "Woodwork",
      },
    },
  });

  it("returns categories apart from nodes, and nodes by name first", () => {
    expect(search(lib, " Wood ")).toEqual({
      categories: [{ categoryId: "wood", start: 0, length: 4 }],
      nodes: [
        { categoryId: "wood", nodeId: "bow", field: "name", start: 0, length: 4 },
        { categoryId: "tools", nodeId: "axe", field: "description", start: 5, length: 4 },
        { categoryId: "wood", nodeId: "plank", field: "description", start: 5, length: 4 },
      ],
    });
  });

  it("matches nothing for an empty query or a text the library does not hold", () => {
    expect(search(lib, "  ")).toEqual({ categories: [], nodes: [] });
    expect(search(lib, "iron")).toEqual({ categories: [], nodes: [] });
  });

  it("gives the match offsets in the text as written", () => {
    const turkish = library({
      categories: { road: { ...category({ way: named("İstanbul road") }), name: "İX" } },
    });
    expect(search(turkish, "X").categories).toEqual([{ categoryId: "road", start: 1, length: 1 }]);
    expect(search(turkish, "ROAD").nodes).toEqual([
      { categoryId: "road", nodeId: "way", field: "name", start: 9, length: 4 },
    ]);
  });

  it("leaves out a reference, even one that holds a text of its own", () => {
    const stray = Object.assign(reference("tools", "axe"), { name: "Stone axe" });
    const withStray = library({
      categories: { ...lib.categories, camp: category({ stray }) },
    });
    expect(search(withStray, "Stone").nodes).toEqual([
      { categoryId: "tools", nodeId: "axe", field: "name", start: 0, length: 5 },
    ]);
  });

  it("matches the query as plain text", () => {
    const symbols = library({
      categories: { c: { ...category({ n: named("a+b (c)") }), name: "" } },
    });
    expect(search(symbols, "+b (").nodes).toEqual([
      { categoryId: "c", nodeId: "n", field: "name", start: 1, length: 4 },
    ]);
  });
});

describe("nearLink", () => {
  const below = NODE_HEIGHT + LINK_OFFER_GAP;

  it("offers a link from the upper node to the lower one", () => {
    const c = category({ a: node(), b: node() });
    expect(nearLink(c, "a", { x: 0, y: below })).toEqual({ source: "b", target: "a" });
    expect(nearLink(c, "a", { x: 0, y: -below })).toEqual({ source: "a", target: "b" });
  });

  it("measures from the place where the node is held, not from its saved place", () => {
    const c = category({ a: node(5000, 5000), b: node() });
    expect(nearLink(c, "a", { x: 0, y: below })).toEqual({ source: "b", target: "a" });
    expect(nearLink(category({ a: node(0, below), b: node() }), "a", { x: 5000, y: 0 })).toBeNull();
  });

  it("measures sideways from the node, wherever the category sits", () => {
    const c = category({ a: node(), b: node(5000, 0) });
    expect(nearLink(c, "a", { x: 5000, y: below })).toEqual({ source: "b", target: "a" });
  });

  it("offers no link from the held node to its saved place", () => {
    const c = category({ b: node(), a: node(0, below) });
    expect(nearLink(c, "a", { x: 0, y: below })).toEqual({ source: "b", target: "a" });
  });

  it("offers nothing past the gap", () => {
    const c = category({ a: node(), b: node() });
    expect(nearLink(c, "a", { x: 0, y: below + 1 })).toBeNull();
    expect(nearLink(c, "a", { x: NODE_WIDTH + LINK_OFFER_GAP + 1, y: 0 })).toBeNull();
  });

  it("takes the nearest node", () => {
    const c = category({ a: node(), b: node(), c: node(0, below - 10) });
    expect(nearLink(c, "a", { x: 0, y: below })).toEqual({ source: "c", target: "a" });
  });

  it("offers nothing for a link that exists or would close a loop", () => {
    const nodes = { a: node(), b: node() };
    const held = { x: 0, y: below };
    expect(nearLink(category(nodes, [["b", "a"]]), "a", held)).toBeNull();
    expect(nearLink(category(nodes, [["a", "b"]]), "a", held)).toBeNull();
  });

  it("offers nothing for a small move in an arranged category", () => {
    const nodes = many(13);
    const links = Object.keys(nodes)
      .slice(1)
      .map((id): [string, string] => ["n0", id]);
    const at = arrange(category(nodes, links), { x: 0, y: 0, width: 900, height: 600 });
    const arranged = category(
      Object.fromEntries(Object.entries(at).map(([id, p]) => [id, node(p.x, p.y)])),
      links,
    );
    for (const [id, p] of Object.entries(at)) {
      expect(nearLink(arranged, id, { x: p.x, y: p.y + 5 })).toBeNull();
    }
  });
});
