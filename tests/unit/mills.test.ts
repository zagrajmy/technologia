import { describe, expect, it, vi } from "vitest";

import { arrange, boardLayout } from "../../src/mills/layout";
import { LibraryService } from "../../src/mills/library";
import {
  loopingEdges,
  nearLink,
  neighbours,
  nextSteps,
  origin,
  search,
  wouldCreateCycle,
} from "../../src/mills/nodes";
import { palette } from "../../src/mills/themes";
import { WorkspaceService } from "../../src/mills/workspace";
import {
  ConflictError,
  type CategoryDTO,
  type FilePortProtocol,
  type Id,
  type LibraryDTO,
  type LibraryIndexProtocol,
  type LibraryRefDTO,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type NodeDTO,
  type ReferenceDTO,
  type StoreWriterProtocol,
  THEME_PRESETS,
} from "../../src/pacts";
import { BOARD_GAP, LINK_OFFER_GAP, NODE_HEIGHT, NODE_WIDTH, THEMES } from "../../src/specs";

const node = (x = 0, y = 0, labels: string[] = []): NodeDTO => ({
  name: "n",
  description: "",
  x,
  y,
  labels: Object.fromEntries(labels.map((id) => [id, true as const])),
});

const reference = (categoryId: string, nodeId: string): ReferenceDTO => ({
  x: 0,
  y: 0,
  ref: { categoryId, nodeId },
});

/** "spell" in "magic" requires "skill" of "combat" through the reference "ref". */
const withReference = (skillLabels: string[] = []) =>
  library({
    categories: {
      combat: category({ skill: node(0, 0, skillLabels) }),
      magic: category({ ref: reference("combat", "skill"), spell: node() }, [["ref", "spell"]]),
    },
  });

const named = (name: string, description = ""): NodeDTO => ({ ...node(), name, description });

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
const parry = { categoryId: "combat", nodeId: "skill" };
const parryCopy = { categoryId: "magic", nodeId: "copy" };

const category = (
  nodes: Record<string, NodeDTO | ReferenceDTO>,
  links: Array<[string, string]> = [],
  pinned = false,
): CategoryDTO => ({
  name: "c",
  pinned,
  nodes,
  edges: Object.fromEntries(
    links.map(([source, target]) => [`${source}>${target}`, { source, target }]),
  ),
});

const library = (content: Partial<LibraryDTO>): LibraryDTO => ({
  meta: { name: "lib" },
  theme: { preset: "device", grid: true },
  themes: {},
  categories: {},
  labels: {},
  ...content,
});

function fakeStore(content: LibraryDTO) {
  const writer = {
    put: vi.fn<StoreWriterProtocol["put"]>(),
    remove: vi.fn<StoreWriterProtocol["remove"]>(),
  };
  const listeners = new Set<() => void>();
  const store = {
    read: vi.fn<LibraryStoreProtocol["read"]>(() => content),
    subscribe: vi.fn<LibraryStoreProtocol["subscribe"]>((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    // Notifies inside the write, as the real store does.
    batch: vi.fn<LibraryStoreProtocol["batch"]>((write) => {
      write(writer);
      for (const listener of listeners) listener();
    }),
    share: vi.fn<LibraryStoreProtocol["share"]>(),
    stopSharing: vi.fn<LibraryStoreProtocol["stopSharing"]>(),
    close: vi.fn<LibraryStoreProtocol["close"]>(),
  };
  return { store, writer };
}

interface Stored {
  libraries: LibraryRefDTO[];
  currentId: Id | null;
}

function setupWorkspace(
  initial: Stored = { libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" },
) {
  const opened = new Map<string, ReturnType<typeof fakeStore>>();
  const otherTabs = new Set<() => void>();
  // The two values of the real storage, shared by every tab.
  let stored = initial;
  const index = {
    libraries: vi.fn<LibraryIndexProtocol["libraries"]>(() => stored.libraries),
    saveLibraries: vi.fn<LibraryIndexProtocol["saveLibraries"]>((libraries) => {
      stored = { ...stored, libraries };
    }),
    currentId: vi.fn<LibraryIndexProtocol["currentId"]>(() => stored.currentId),
    saveCurrentId: vi.fn<LibraryIndexProtocol["saveCurrentId"]>((currentId) => {
      stored = { ...stored, currentId };
    }),
    subscribe: vi.fn<LibraryIndexProtocol["subscribe"]>((listener) => {
      otherTabs.add(listener);
      return () => otherTabs.delete(listener);
    }),
  };
  /** What another tab saved, before this tab hears of it. */
  const changeInOtherTab = (other: Stored) => {
    stored = other;
  };
  /** What another tab does when it saves the list. */
  const saveInOtherTab = (other: Stored) => {
    changeInOtherTab(other);
    for (const listener of otherTabs) listener();
  };
  const stores = {
    open: vi.fn<LibraryStoresProtocol["open"]>((id) => {
      const fake = fakeStore(library({ meta: { name: "" } }));
      opened.set(id, fake);
      return fake.store;
    }),
    destroy: vi.fn<LibraryStoresProtocol["destroy"]>(async () => {}),
  };
  const files = {
    parse: vi.fn<FilePortProtocol["parse"]>(),
    download: vi.fn<FilePortProtocol["download"]>(),
  };
  const service = new WorkspaceService(index, stores, files);
  return {
    service,
    index,
    stores,
    files,
    opened,
    saveInOtherTab,
    changeInOtherTab,
    stored: () => stored,
  };
}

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

describe("nextSteps", () => {
  it("returns unlabelled nodes with at least one labelled prerequisite, and the links there", () => {
    const c = category(
      { a: node(0, 0, ["owned"]), b: node(), c: node(), d: node(0, 0, ["owned"]), e: node() },
      [
        ["a", "b"],
        ["c", "b"],
        ["a", "d"],
        ["b", "e"],
      ],
    );
    expect(nextSteps(library({ categories: { c } }), "c", "owned")).toEqual({
      nodes: ["b"],
      edges: ["a>b"],
    });
  });

  it("ignores other labels", () => {
    const c = category({ a: node(0, 0, ["memorized"]), b: node() }, [["a", "b"]]);
    expect(nextSteps(library({ categories: { c } }), "c", "owned")).toEqual({
      nodes: [],
      edges: [],
    });
  });

  it("counts the labels of the original on a reference", () => {
    expect(nextSteps(withReference(["owned"]), "magic", "owned")).toEqual({
      nodes: ["spell"],
      edges: ["ref>spell"],
    });
  });
});

describe("origin", () => {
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

  it("gives nothing for a missing node, a lost original and a reference to a reference", () => {
    expect(origin(lib, "magic", "nowhere")).toBeNull();
    expect(origin(lib, "magic", "lost")).toBeNull();
    expect(origin(lib, "magic", "chained")).toBeNull();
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
    expect(nextSteps(odd, "a", "owned")).toEqual({ nodes: [], edges: [] });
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

describe("palette", () => {
  it("gives no colours to a library that follows the device, whatever it replaced", () => {
    expect(palette({ preset: "device", grid: true, text: "#ffffff" })).toEqual({
      colours: null,
      lowContrast: [],
    });
  });

  it("puts a replaced colour on top of the pre-made theme", () => {
    expect(palette({ preset: "night", grid: true, background: "#101010" }).colours).toEqual({
      ...THEMES.night,
      background: "#101010",
    });
  });

  it.each(THEME_PRESETS)("finds every pair of the %s theme easy to read", (preset) => {
    expect(palette({ preset, grid: true }).lowContrast).toEqual([]);
  });

  it("names each pair that is hard to tell apart", () => {
    const theme = { preset: "paper", grid: true, text: "#fefefe", unlocks: "#e0e6ee" } as const;
    expect(palette(theme).lowContrast).toEqual([
      ["text", "node"],
      ["unlocks", "background"],
    ]);
  });
});

describe("boardLayout", () => {
  it("puts categories side by side without overlap", () => {
    const first = category({ a: node(100, 50), b: node(300, 200) });
    const second = category({ c: node(-40, 0) });
    const [one, two] = boardLayout([
      ["c1", first],
      ["c2", second],
    ]);
    expect(one).toMatchObject({ categoryId: "c1", x: 0, y: 0, dx: -100 });
    // The heading sits at the corner; the top node starts one node height below it.
    expect(50 + (one?.dy ?? 0)).toBe(NODE_HEIGHT);
    expect(two?.x).toBe(-40 + (two?.dx ?? 0));
    const firstRight = 300 + (one?.dx ?? 0) + NODE_WIDTH;
    expect(-40 + (two?.dx ?? 0)).toBe(firstRight + BOARD_GAP);
  });

  it("gives an empty category a slot", () => {
    expect(boardLayout([["c1", category({})]])).toEqual([
      { categoryId: "c1", x: 0, y: 0, dx: 0, dy: expect.any(Number) },
    ]);
  });
});

const apart = (at: Record<string, { x: number; y: number }>) => {
  const all = Object.values(at);
  return all.every((p, i) =>
    all
      .slice(i + 1)
      .every((q) => Math.abs(p.x - q.x) >= NODE_WIDTH || Math.abs(p.y - q.y) >= NODE_HEIGHT),
  );
};
/** How many pairs of links cross. Links that share a node do not count. */
const crossings = ({ edges }: CategoryDTO, at: Record<string, { x: number; y: number }>) => {
  type Point = { x: number; y: number };
  const side = (a: Point, b: Point, c: Point) =>
    Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const lines = Object.values(edges).map(
    ({ source, target }) => [at[source]!, at[target]!] as const,
  );
  return lines.flatMap(([p, q], i) =>
    lines
      .slice(i + 1)
      .filter(([r, s]) => side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0),
  ).length;
};
const many = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`n${i}`, node(i)]));

describe("arrange", () => {
  const area = { x: 100, y: 50, width: 1000, height: 600 };
  const inside = (at: { x: number; y: number } | undefined) =>
    at !== undefined &&
    at.x >= area.x &&
    at.x + NODE_WIDTH <= area.x + area.width &&
    at.y >= area.y &&
    at.y + NODE_HEIGHT <= area.y + area.height;

  it("puts a node below everything it requires", () => {
    const c = category({ a: node(), b: node(), c: node() }, [
      ["a", "b"],
      ["b", "c"],
      ["a", "c"],
    ]);
    const at = arrange(c, area);
    expect(at.a?.y).toBeLessThan(at.b?.y ?? 0);
    expect(at.b?.y).toBeLessThan(at.c?.y ?? 0);
  });

  it("keeps every node inside the area when they fit", () => {
    const c = category({ a: node(), b: node(), c: node(), d: node(), lone: node(900) }, [
      ["a", "b"],
      ["a", "c"],
      ["c", "d"],
    ]);
    expect(Object.values(arrange(c, area)).every(inside)).toBe(true);
  });

  it("runs past a small area before it lets nodes overlap", () => {
    const c = category({ a: node(0), b: node(1), c: node(2), d: node(), e: node() }, [
      ["a", "d"],
      ["d", "e"],
    ]);
    const at = arrange(c, { x: 0, y: 0, width: 200, height: 100 });
    expect(apart(at)).toBe(true);
    expect((at.d?.y ?? 0) - (at.a?.y ?? 0)).toBeGreaterThanOrEqual(NODE_HEIGHT);
    expect((at.e?.y ?? 0) - (at.d?.y ?? 0)).toBeGreaterThanOrEqual(NODE_HEIGHT);
  });

  it("wraps a row that is wider than the area", () => {
    const at = arrange(category(many(14)), area);
    expect(Object.keys(at)).toHaveLength(14);
    expect(Object.values(at).every(inside)).toBe(true);
    expect(apart(at)).toBe(true);
  });

  it("puts trees side by side, and below each other when the area is full", () => {
    const nodes = many(16);
    const links = Array.from({ length: 8 }, (_, i): [string, string] => [`n${i}`, `n${i + 8}`]);
    const at = arrange(category(nodes, links), area);
    expect(Object.keys(at)).toHaveLength(16);
    expect(Object.values(at).every(inside)).toBe(true);
    expect(apart(at)).toBe(true);
    expect(at.n8?.y).toBeGreaterThan(at.n0?.y ?? 0);
  });

  it("keeps the shape of the area when the nodes cannot fit", () => {
    const at = arrange(category(many(100)), area);
    const xs = Object.values(at).map((p) => p.x);
    const ys = Object.values(at).map((p) => p.y);
    const width = Math.max(...xs) - Math.min(...xs) + NODE_WIDTH;
    const height = Math.max(...ys) - Math.min(...ys) + NODE_HEIGHT;
    expect(apart(at)).toBe(true);
    expect(width / height).toBeGreaterThan(1);
    expect(width / height).toBeLessThan(3);
  });

  it("gives the same places when it runs twice", () => {
    const nodes = many(16);
    const links = Array.from({ length: 5 }, (_, i): [string, string] => [`n${i}`, `n${i + 8}`]);
    const once = arrange(category(nodes, links), area);
    const moved = Object.fromEntries(
      Object.entries(nodes).map(([id, n]) => [id, { ...n, ...once[id] }]),
    );
    expect(arrange(category(moved, links), area)).toEqual(once);
  });

  it("stands a node under its own prerequisite, so links do not cross", () => {
    const c = category(
      { left: node(0), right: node(500), underRight: node(0), underLeft: node(500) },
      [
        ["right", "underRight"],
        ["left", "underLeft"],
      ],
    );
    const at = arrange(c, area);
    expect(at.left?.x).toBeLessThan(at.right?.x ?? 0);
    expect(at.underLeft?.x).toBeLessThan(at.underRight?.x ?? 0);
  });

  it("reorders the top row when that removes a crossing", () => {
    const c = category(
      { a: node(0), b: node(1), c: node(2), d: node(0, 9), e: node(1, 9), f: node(0, 18) },
      [
        ["a", "d"],
        ["c", "d"],
        ["b", "e"],
        ["d", "f"],
        ["e", "f"],
      ],
    );
    const at = arrange(c, area);
    expect(apart(at)).toBe(true);
    expect(crossings(c, at)).toBe(0);
  });

  it("keeps the current order of a tree with too many links to untangle", () => {
    const leaves = Array.from({ length: 1000 }, (_, i) => `leaf${i}`);
    const c = category(
      {
        a: node(0),
        b: node(1),
        underB: node(0, 9),
        underA: node(1, 9),
        ...Object.fromEntries(leaves.map((id, i) => [id, node(i + 2, 9)])),
      },
      [
        ["a", "underA"],
        ["b", "underB"],
        ["b", "leaf0"],
        ...leaves.map((id): [string, string] => ["a", id]),
      ],
    );
    const at = arrange(c, area);
    expect(at.underB?.y).toBe(at.underA?.y);
    expect(at.underB?.x).toBeLessThan(at.underA?.x ?? 0);
  });

  it("ends on a loop that came from another copy", () => {
    const c = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    expect(Object.keys(arrange(c, area)).toSorted()).toEqual(["a", "b"]);
  });
});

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

  it("refuses a link that closes a loop", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) } }),
    );
    const service = new LibraryService(() => store);
    expect(service.canConnect("c1", "b", "a")).toBe(false);
    expect(() => service.connect("c1", "b", "a")).toThrow(ConflictError);
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("stores a link under an id made of both ends", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }) } }),
    );
    new LibraryService(() => store).connect("c1", "a", "b");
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
    expect(() => service.addReference(categoryId, original, { x: 0, y: 0 })).toThrow(ConflictError);
    expect(writer.put).not.toHaveBeenCalled();
  });

  it.each(["gone", "constructor"])(
    "refuses a reference into the category %s that is gone",
    (id) => {
      const { store, writer } = fakeStore(withReference());
      const service = new LibraryService(() => store);
      expect(() =>
        service.addReference(id, { categoryId: "combat", nodeId: "skill" }, { x: 0, y: 0 }),
      ).toThrow(ConflictError);
      expect(writer.put).not.toHaveBeenCalled();
    },
  );

  it("merges a duplicate into the original and leaves a reference in its place", () => {
    const { store, writer } = fakeStore(withDuplicate());
    new LibraryService(() => store).mergeNodes(parry, parryCopy);
    expect(writer.put.mock.calls).toEqual([
      [["categories", "combat", "nodes", "skill", "description"], "Block a blow.\n\nTurn a blade."],
      [["categories", "combat", "nodes", "skill", "labels", "owned"], true],
      [["categories", "magic", "nodes", "copy", "ref"], parry],
    ]);
    expect(writer.remove).not.toHaveBeenCalled();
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
    ["a node of the same category", parry, { categoryId: "combat", nodeId: "skill" }],
    ["a reference", parry, { categoryId: "craft", nodeId: "far" }],
    ["a missing node", parry, { categoryId: "magic", nodeId: "gone" }],
    ["a duplicate that has prerequisites", parryCopy, { categoryId: "craft", nodeId: "needy" }],
  ])("refuses to merge %s", (_case, original, duplicate) => {
    const { store, writer } = fakeStore(
      withDuplicate({
        craft: category({ far: reference("magic", "copy"), base: node(), needy: node() }, [
          ["base", "needy"],
        ]),
      }),
    );
    const service = new LibraryService(() => store);
    expect(() => service.mergeNodes(original, duplicate)).toThrow(ConflictError);
    expect(writer.put).not.toHaveBeenCalled();
    expect(writer.remove).not.toHaveBeenCalled();
  });

  it("highlights the node behind a reference only when the original carries the label", () => {
    const locked = new LibraryService(() => fakeStore(withReference()).store);
    const unlocked = new LibraryService(() => fakeStore(withReference(["owned"])).store);
    expect(locked.nextSteps("magic", "owned")).toEqual({ nodes: [], edges: [] });
    expect(unlocked.nextSteps("magic", "owned")).toEqual({
      nodes: ["spell"],
      edges: ["ref>spell"],
    });
  });

  it("refuses a link that ends on a reference", () => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(service.canConnect("magic", "spell", "ref")).toBe(false);
    expect(() => service.connect("magic", "spell", "ref")).toThrow(ConflictError);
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

  it("refuses a name, a description and a label on a reference", () => {
    const { store, writer } = fakeStore(withReference());
    const service = new LibraryService(() => store);
    expect(() => service.updateNode("magic", "ref", { name: "Mine", x: 7 })).toThrow(ConflictError);
    expect(() => service.updateNode("magic", "ref", { description: "Copy" })).toThrow(
      ConflictError,
    );
    expect(() => service.setNodeLabel("magic", "ref", "owned", true)).toThrow(ConflictError);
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
    expect(new LibraryService(() => store).board().map((item) => item.categoryId)).toEqual(["c1"]);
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

describe("WorkspaceService", () => {
  it("creates a first library on an empty device", () => {
    const { service, opened } = setupWorkspace({ libraries: [], currentId: null });
    const { libraries, currentId } = service.state();
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(opened.get(currentId)?.writer.put).toHaveBeenCalledWith(["meta", "name"], "My library");
  });

  it("keeps a joined library apart from the open one", () => {
    const { service, opened } = setupWorkspace();
    service.join({ lib: "theirs", room: "r", key: "k" });
    const state = service.state();
    expect(state.currentId).toBe("theirs");
    expect(state.libraries.map((ref) => ref.id)).toEqual(["lib1", "theirs"]);
    expect(state.share).toEqual({ ticket: { lib: "theirs", room: "r", key: "k" }, peers: 0 });
    expect(opened.get("lib1")?.store.close).toHaveBeenCalled();
    expect(opened.get("theirs")?.store.share).toHaveBeenCalledWith("r", "k", expect.any(Function));
    // A joining device writes nothing, so it cannot overwrite the host's name.
    expect(opened.get("theirs")?.writer.put).not.toHaveBeenCalled();
  });

  it("makes a new room and key for each sharing session", () => {
    const { service } = setupWorkspace();
    service.share();
    const first = service.state().share?.ticket;
    service.stopSharing();
    expect(service.state().share).toBeNull();
    service.share();
    const second = service.state().share?.ticket;
    expect(first?.lib).toBe("lib1");
    expect(second?.room).not.toBe(first?.room);
    expect(second?.key).not.toBe(first?.key);
  });

  it("reports the peer count the store sends", () => {
    const { service, opened } = setupWorkspace();
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    service.share();
    opened.get("lib1")?.store.share.mock.lastCall?.[2](2);
    expect(service.state().share?.peers).toBe(2);
    expect(listener).toHaveBeenCalled();
  });

  it("imports a file by id, so a second import overwrites", () => {
    const { service, files, opened } = setupWorkspace();
    const c = category({ a: node() });
    const owned = { name: "owned", sign: "★", colour: "#fff" };
    files.parse.mockReturnValue({ version: 1, categories: { c1: c }, labels: { l1: owned } });
    service.importFile("{}");
    service.importFile("{}");
    expect(opened.get("lib1")?.writer.put.mock.calls).toEqual([
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
    ]);
  });

  it("takes the theme of an imported file and drops the colours the file does not replace", () => {
    const { service, files, opened } = setupWorkspace();
    files.parse.mockReturnValue({
      version: 1,
      theme: { preset: "night", grid: false, node: "#123456" },
      categories: {},
      labels: {},
    });
    service.importFile("{}");
    const writer = opened.get("lib1")?.writer;
    expect(writer?.put.mock.calls).toEqual([
      [["theme", "preset"], "night"],
      [["theme", "grid"], false],
      [["theme", "node"], "#123456"],
    ]);
    expect(writer?.remove).toHaveBeenCalledTimes(8);
    // The removals come first, so they cannot take the colour of the file away.
    expect(writer?.remove.mock.invocationCallOrder.at(-1)).toBeLessThan(
      writer?.put.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it("exports the library with its theme and its saved themes", () => {
    const { service, files, opened } = setupWorkspace();
    const theme = { preset: "parchment", grid: false, link: "#abcdef" } as const;
    const themes = { t1: { name: "Mine", preset: "night" } } as const;
    opened.get("lib1")?.store.read.mockReturnValue(library({ theme, themes }));
    service.exportLibrary();
    expect(files.download).toHaveBeenCalledExactlyOnceWith("Mine.technologia.json", {
      version: 1,
      theme,
      themes,
      categories: {},
      labels: {},
    });
  });

  it("exports one category with every label", () => {
    const { service, files, opened } = setupWorkspace();
    const fire = { ...category({ a: node() }), name: "Fire magic" };
    const labels = { l1: { name: "owned", sign: "★", colour: "#fff" } };
    opened
      .get("lib1")
      ?.store.read.mockReturnValue(library({ categories: { c1: fire, c2: category({}) }, labels }));
    service.exportCategory("c1");
    expect(files.download).toHaveBeenCalledExactlyOnceWith("Fire-magic.technologia.json", {
      version: 1,
      categories: { c1: fire },
      labels,
    });
  });

  it("lists a library another tab created and keeps its own open", () => {
    const { service, saveInOtherTab } = setupWorkspace();
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    saveInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib2",
    });
    expect(service.state().currentId).toBe("lib1");
    expect(service.state().libraries.map((ref) => ref.id)).toEqual(["lib1", "lib2"]);
    expect(listener).toHaveBeenCalled();
  });

  it("opens another library when another tab deletes the open one", () => {
    const { service, opened, saveInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    saveInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    expect(service.state().currentId).toBe("lib2");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(opened.get("lib1")?.store.close).toHaveBeenCalled();
  });

  it("does not rewrite the list when it opens a library", () => {
    const { service, index, stored } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    service.openLibrary("lib2");
    expect(index.saveLibraries).not.toHaveBeenCalled();
    expect(stored().currentId).toBe("lib2");
  });

  it("keeps a library another tab created a moment before this tab deletes one", async () => {
    const { service, stored, changeInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    changeInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
        { id: "lib3", name: "Theirs" },
      ],
      currentId: "lib3",
    });
    await service.deleteLibrary("lib2");
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Mine" },
      { id: "lib3", name: "Theirs" },
    ]);
  });

  it("keeps a library another tab created a moment before the library's name is copied", () => {
    const { service, stored, opened, changeInOtherTab } = setupWorkspace();
    changeInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib3", name: "Theirs" },
      ],
      currentId: "lib3",
    });
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Renamed" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Renamed" },
      { id: "lib3", name: "Theirs" },
    ]);
    expect(service.state().libraries).toEqual(stored().libraries);
  });

  it("keeps its list as stored when the browser refuses to save the list", () => {
    const { service, index, stored } = setupWorkspace();
    index.saveLibraries.mockImplementationOnce(() => {
      throw new Error("QuotaExceeded");
    });
    expect(() => service.createLibrary("New")).toThrow("QuotaExceeded");
    expect(service.state().libraries).toEqual(stored().libraries);
  });

  it("does not write its old name over a rename made in another tab", () => {
    const { service, index, stored, opened, saveInOtherTab } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Mine" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    saveInOtherTab({ libraries: [{ id: "lib1", name: "Renamed" }], currentId: "lib1" });
    index.saveLibraries.mockClear();
    // The open library's content changes, but its name stays "Mine".
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(index.saveLibraries).not.toHaveBeenCalled();
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Renamed" }]);
    expect(service.state().library.meta.name).toBe("Renamed");
  });

  it("shows the name another tab gave the open library", () => {
    const { service, saveInOtherTab } = setupWorkspace();
    saveInOtherTab({ libraries: [{ id: "lib1", name: "Renamed" }], currentId: "lib1" });
    expect(service.state().library.meta.name).toBe("Renamed");
  });

  it("renames the open library in the list", () => {
    const { service, stored, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Mine" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    fake?.store.read.mockReturnValue(library({ meta: { name: "Next" } }));
    service.renameLibrary("Next");
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Next" }]);
  });

  it("keeps a library another tab created a moment before this tab creates one", () => {
    const { service, stored, changeInOtherTab } = setupWorkspace();
    changeInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib2",
    });
    service.createLibrary("New");
    const { currentId } = service.state();
    const expected = [
      { id: "lib1", name: "Mine" },
      { id: "lib2", name: "Other" },
      { id: currentId, name: "New" },
    ];
    expect(stored()).toEqual({ libraries: expected, currentId });
    expect(service.state().libraries).toEqual(expected);
  });

  it("leaves out a library another tab deleted a moment before this tab creates one", () => {
    const { service, stored, changeInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    changeInOtherTab({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    service.createLibrary("New");
    const { currentId } = service.state();
    expect(stored()).toEqual({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: currentId, name: "New" },
      ],
      currentId,
    });
  });

  it("does not reopen a library another tab deleted when this tab deletes the open one", async () => {
    const { service, stored, changeInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib2",
    });
    changeInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    await service.deleteLibrary("lib2");
    const { currentId, libraries } = service.state();
    expect(currentId).not.toBe("lib1");
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(stored()).toEqual({ libraries, currentId });
  });

  it("does not open a library another tab deleted", () => {
    const { service, stores, changeInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    changeInOtherTab({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    service.openLibrary("lib2");
    expect(stores.open).toHaveBeenCalledTimes(1);
    expect(service.state().currentId).toBe("lib1");
  });

  it("removes a loop that two peers close at the same moment", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const looped = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: looped } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = category({ a: node(), b: node() }, [["a", "b"]]);
      fake.store.read.mockReturnValue(library({ categories: { c1: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "edges", "b>a"]]]);
  });

  it("removes a link that ends on a reference after a merge on another peer", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const merged = category(
      { skill: node(), spell: node(), copy: reference("c1", "skill"), other: node() },
      [
        ["spell", "copy"],
        ["copy", "other"],
        ["skill", "other"],
      ],
    );
    fake?.store.read.mockReturnValue(library({ categories: { c2: merged } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...merged, edges: { ...merged.edges } };
      delete kept.edges["spell>copy"];
      fake.store.read.mockReturnValue(library({ categories: { c2: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c2", "edges", "spell>copy"]]]);
  });

  it("keeps a link out of a reference when a link into it goes", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const both = category({ a: node(), r: reference("c2", "o") }, [
      ["a", "r"],
      ["r", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: both } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...both, edges: { ...both.edges } };
      delete kept.edges["a>r"];
      fake.store.read.mockReturnValue(library({ categories: { c1: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "edges", "a>r"]]]);
  });

  it("keeps a link into a reference that a ring turns back into a node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const ring = {
      c1: category({ a: reference("c2", "b"), c: node() }, [["c", "a"]]),
      c2: category({ b: reference("c1", "a") }),
    };
    fake?.store.read.mockReturnValue(library({ categories: ring }));
    fake?.writer.remove.mockImplementation(() => {
      const open = { ...ring, c1: category({ a: node(), c: node() }, [["c", "a"]]) };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("turns the least reference of a ring back into a node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const ring = {
      c1: category({ a: reference("c2", "b"), self: node() }),
      c2: category({ b: reference("c1", "a"), tail: reference("c1", "a") }),
    };
    fake?.store.read.mockReturnValue(library({ categories: ring }));
    fake?.writer.remove.mockImplementation(() => {
      const open = { c1: category({ a: node(), self: node() }), c2: ring.c2 };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("leaves a chain of references that does not close", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const chain = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c3", "c") }),
      c3: category({ c: node() }),
    };
    fake?.store.read.mockReturnValue(library({ categories: chain }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
  });

  it("hides a link that arrived before its node, and shows it once the node arrives", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const early = category({ a: node() }, [["a", "b"]]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: early } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
    expect(service.state().library.categories.c1?.edges).toEqual({});

    const complete = category({ a: node(), b: node() }, [["a", "b"]]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: complete } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
    expect(service.state().library.categories.c1?.edges).toEqual(complete.edges);
  });

  it("keeps the links that only loop through a missing node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    // "x" is missing. With it, "a>x" and "x>b" would close a loop with "b>a".
    const through = category({ a: node(), b: node() }, [
      ["a", "x"],
      ["x", "b"],
      ["b", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: through } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
  });

  it("hides a link to a missing node named like a built-in property", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(
      library({ categories: { c1: category({ a: node() }, [["a", "constructor"]]) } }),
    );
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(service.state().library.categories.c1?.edges).toEqual({});
  });

  it("leaves a link that misses a node out of both exports", () => {
    const { service, files, opened } = setupWorkspace();
    const early = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["a", "x"],
    ]);
    opened.get("lib1")?.store.read.mockReturnValue(library({ categories: { c1: early } }));
    const kept = { c1: { ...early, edges: { "a>b": { source: "a", target: "b" } } } };
    service.exportLibrary();
    service.exportCategory("c1");
    expect(files.download.mock.calls.map(([, file]) => file.categories)).toEqual([kept, kept]);
  });

  it("deletes the open library from the device and opens another", async () => {
    const { service, stores } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    await service.deleteLibrary("lib1");
    expect(service.state().currentId).toBe("lib2");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(stores.destroy).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("deletes nothing when another tab already deleted the confirmed library", async () => {
    const { service, stores, saveInOtherTab } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    saveInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    await service.deleteLibrary("lib1");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(stores.destroy).not.toHaveBeenCalled();
  });

  it("deletes the confirmed library when another one is open by then", async () => {
    const { service, stores, stored } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    await service.deleteLibrary("lib2");
    expect(service.state().currentId).toBe("lib1");
    expect(stored()).toEqual({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    expect(stores.destroy).toHaveBeenCalledExactlyOnceWith("lib2");
  });
});
