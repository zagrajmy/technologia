import { describe, expect, it } from "vitest";

import type { CategoryDTO, NodeDTO } from "../../src/pacts/library";

import {
  arrange,
  boardLayout,
  boxesOf,
  crossings,
  follow,
  spotAbove,
} from "../../src/mills/layout";
import {
  ARRANGE_MAX_STEP_X,
  ARRANGE_MAX_STEP_Y,
  BOARD_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  TEXT_WIDTH,
} from "../../src/specs";
import { category, many, node, text } from "./helpers";

const box = (x: number, y: number, width = NODE_WIDTH) => ({ x, y, width });

describe("boxesOf", () => {
  it("measures a node by the width of a node, and a text by the width of a text", () => {
    expect(boxesOf(category({ a: node(1, 2) }), [text("c1", 3, 4)])).toEqual([
      { x: 1, y: 2, width: NODE_WIDTH },
      { x: 3, y: 4, width: TEXT_WIDTH },
    ]);
  });

  it("gives no box for a category without nodes or texts", () => {
    expect(boxesOf(category({}), [])).toEqual([]);
  });
});

describe("boardLayout", () => {
  it("puts categories side by side without overlap", () => {
    const [one, two] = boardLayout([
      ["c1", [box(100, 50), box(300, 200)]],
      ["c2", [box(-40, 0)]],
    ]);
    expect(one).toMatchObject({ categoryId: "c1", x: 0, y: 0, dx: -100 });
    // The heading sits at the corner; the top node starts one node height below it.
    expect(50 + (one?.dy ?? 0)).toBe(NODE_HEIGHT);
    expect(two?.x).toBe(-40 + (two?.dx ?? 0));
    const firstRight = 300 + (one?.dx ?? 0) + NODE_WIDTH;
    expect(-40 + (two?.dx ?? 0)).toBe(firstRight + BOARD_GAP);
  });

  it("gives a category without a box the room of one node", () => {
    expect(
      boardLayout([
        ["c1", []],
        ["c2", []],
      ]),
    ).toEqual([
      { categoryId: "c1", x: 0, y: 0, dx: 0, dy: NODE_HEIGHT },
      {
        categoryId: "c2",
        x: NODE_WIDTH + BOARD_GAP,
        y: 0,
        dx: NODE_WIDTH + BOARD_GAP,
        dy: NODE_HEIGHT,
      },
    ]);
  });

  it("ends a category at the right edge of its widest box", () => {
    const [, two] = boardLayout([
      ["c1", [box(0, 0), box(0, 0, 500)]],
      ["c2", []],
    ]);
    expect(two?.x).toBe(500 + BOARD_GAP);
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
/** How many pairs of links cross at these places. */
const crossingsOf = ({ edges }: CategoryDTO, at: Record<string, { x: number; y: number }>) =>
  crossings(Object.values(edges).map(({ source, target }) => [at[source]!, at[target]!] as const));

const line = (x1: number, y1: number, x2: number, y2: number) =>
  [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ] as const;

describe("crossings", () => {
  it("counts each pair of crossing lines once", () => {
    expect(crossings([line(0, 0, 2, 2), line(0, 2, 2, 0)])).toBe(1);
    expect(crossings([line(5, 7, 7, 9), line(5, 9, 7, 7)])).toBe(1);
    expect(crossings([line(0, 0, 2, 2), line(0, 2, 2, 0), line(0, 1, 2, 1)])).toBe(3);
  });

  it.each([
    ["share an end", line(1, 1, 3, 1), line(1, 1, 2, 5)],
    ["meet where the second one ends", line(1, 1, 5, 1), line(3, 1, 3, 4)],
    ["meet where the second one starts", line(1, 1, 5, 1), line(3, -2, 3, 1)],
    ["meet where the first one ends", line(3, 1, 3, 4), line(1, 4, 5, 4)],
    ["meet where the first one starts", line(3, 4, 3, 1), line(1, 4, 5, 4)],
    ["would cross only if the first one were longer", line(1, 1, 3, 1), line(6, 0, 6, 2)],
    ["would cross only if the second one were longer", line(6, 0, 6, 2), line(1, 1, 3, 1)],
    ["run side by side", line(1, 1, 5, 1), line(1, 3, 5, 3)],
  ])("counts no crossing for two lines that %s", (_case, first, second) => {
    expect(crossings([first, second])).toBe(0);
  });
});

/** The ids of each row from left to right, one row after the other. */
const order = (at: Record<string, { x: number; y: number }>) => {
  const rows = new Map<number, Array<[string, number]>>();
  for (const [id, { x, y }] of Object.entries(at)) rows.set(y, [...(rows.get(y) ?? []), [id, x]]);
  return [...rows]
    .toSorted(([a], [b]) => a - b)
    .map(([, row]) =>
      row
        .toSorted(([, a], [, b]) => a - b)
        .map(([id]) => id)
        .join(" "),
    )
    .join(" / ");
};

/** Every place as one line of text, in the order of the ids. */
const places = (at: Record<string, { x: number; y: number }>) =>
  Object.entries(at)
    .map(([id, p]) => `${id} ${p.x},${p.y}`)
    .toSorted()
    .join(" | ");

/** A top node named after `name` with two nodes under it. */
const fork = (name: string, y: number): [Record<string, NodeDTO>, Array<[string, string]>] => [
  { [`${name}0`]: node(0, y), [`${name}1`]: node(0, y + 1), [`${name}2`]: node(1, y + 1) },
  [
    [`${name}0`, `${name}1`],
    [`${name}0`, `${name}2`],
  ],
];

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
    expect(crossingsOf(c, at)).toBe(0);
  });

  it("removes a crossing in a tree that holds a loop from another copy", () => {
    const c = category(
      {
        p1: node(0),
        p2: node(1),
        q1: node(0, 9),
        q2: node(1, 9),
        b: node(2, 9),
        a: node(0, 18),
      },
      [
        ["p1", "q2"],
        ["p2", "q1"],
        ["p1", "b"],
        ["p2", "b"],
        ["a", "b"],
        ["b", "a"],
      ],
    );
    const at = arrange(c, area);
    expect(apart(at)).toBe(true);
    expect(crossingsOf(c, at)).toBe(0);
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

  it("puts a chain in the middle of the area, one node under the other", () => {
    const at = arrange(category({ a: node(), b: node() }, [["a", "b"]]), area);
    // The block is one node wide and two rows high: 70 + 170 of the 600.
    expect(at).toEqual({ a: { x: 510, y: 230 }, b: { x: 510, y: 400 } });
  });

  it("gives each tree a block, the higher one first, and the nodes without links one block", () => {
    const c = category(
      {
        lowB: node(0, 1),
        lowA: node(0, 0),
        highC: node(5, 2),
        highB: node(5, 1),
        highA: node(5, 0),
        loneB: node(9, 9),
        loneA: node(8, 9),
        loneC: node(7, 10),
      },
      [
        ["lowA", "lowB"],
        ["highA", "highB"],
        ["highB", "highC"],
      ],
    );
    expect(places(arrange(c, { ...area, width: 2000 }))).toMatchInlineSnapshot(
      `"highA 410,145 | highB 410,315 | highC 410,485 | loneA 1090,145 | loneB 1350,145 | loneC 1610,145 | lowA 750,145 | lowB 750,315"`,
    );
  });

  it("reads the current order from top to bottom, then from left to right", () => {
    const c = category({ d: node(3, 1), c: node(1, 2), b: node(2, 1), a: node(9, 0) });
    expect(places(arrange(c, area))).toMatchInlineSnapshot(
      `"a 120,315 | b 380,315 | c 900,315 | d 640,315"`,
    );
  });

  it("continues a long row on the next row, around the middle", () => {
    const children = ["c1", "c2", "c3", "c4", "c5", "c6"];
    const c = category(
      { top: node(), ...Object.fromEntries(children.map((id, i) => [id, node(i, 1)])) },
      children.map((id): [string, string] => ["top", id]),
    );
    expect(places(arrange(c, area))).toMatchInlineSnapshot(
      `"c1 120,315 | c2 380,315 | c3 640,315 | c4 900,315 | c5 380,485 | c6 640,485 | top 510,145"`,
    );
  });

  it("measures a block by its longest row", () => {
    const c = category(
      {
        a: node(0, 0),
        b1: node(0, 1),
        b2: node(1, 1),
        b3: node(2, 1),
        other: node(9, 0),
        under: node(9, 1),
      },
      [
        ["a", "b1"],
        ["a", "b2"],
        ["a", "b3"],
        ["other", "under"],
      ],
    );
    expect(places(arrange(c, { ...area, width: 2000 }))).toMatchInlineSnapshot(
      `"a 840,230 | b1 580,400 | b2 840,400 | b3 1100,400 | other 1440,230 | under 1440,400"`,
    );
  });

  it("goes below its deepest prerequisite, also when two paths lead to one node", () => {
    const c = category(
      {
        a: node(0, 0),
        b: node(0, 1),
        c: node(1, 1),
        d: node(0, 2),
        e: node(0, 3),
        x: node(1, 3),
        f: node(0, 4),
        g: node(0, 5),
      },
      [
        ["a", "b"],
        ["a", "c"],
        ["b", "d"],
        ["c", "d"],
        ["d", "e"],
        ["d", "x"],
        ["x", "f"],
        ["e", "g"],
        ["f", "g"],
      ],
    );
    expect(places(arrange(c, { ...area, height: 2000 }))).toMatchInlineSnapshot(
      `"a 510,590 | b 380,760 | c 640,760 | d 510,930 | e 380,1100 | f 510,1270 | g 510,1440 | x 640,1100"`,
    );
  });

  it.each([
    [
      "two blocks that fill the width exactly",
      { ...area, width: 520 },
      "a 100,230 | b 100,400 | c 440,230 | d 440,400",
    ],
    [
      "two blocks in an area one unit too narrow for them",
      { ...area, width: 519 },
      "a 156,258 | b 156,372 | c 384,258 | d 384,372",
    ],
    [
      "a chain that fills the height exactly",
      { ...area, height: 240 },
      "a 340,50 | b 340,220 | c 680,50 | d 680,220",
    ],
    [
      "a chain in an area one unit too low for it",
      { ...area, height: 239 },
      "a 396,78 | b 396,192 | c 624,78 | d 624,192",
    ],
    [
      "an area as wide as one node",
      { ...area, width: 180, height: 2000 },
      "a 100,710 | b 100,880 | c 100,1150 | d 100,1320",
    ],
    [
      "an area narrower than a node",
      { ...area, width: 100, height: 2000 },
      "a 60,822 | b 60,936 | c 60,1094 | d 60,1208",
    ],
    [
      "an area too small at every size",
      { x: 0, y: 0, width: 1, height: 1 },
      "a -89,-227 | b -89,-113 | c -89,45 | d -89,159",
    ],
  ])("places %s", (_case, within, expected) => {
    const c = category({ a: node(0, 0), b: node(0, 1), c: node(5, 0), d: node(5, 1) }, [
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(places(arrange(c, within))).toBe(expected);
  });

  it("puts blocks that do not fit side by side below each other", () => {
    const [first, second] = [fork("p", 0), fork("q", 5)];
    const c = category({ ...first[0], ...second[0] }, [...first[1], ...second[1]]);
    expect(places(arrange(c, { ...area, width: 700, height: 2000 }))).toMatchInlineSnapshot(
      `"p0 360,710 | p1 230,880 | p2 490,880 | q0 360,1150 | q1 230,1320 | q2 490,1320"`,
    );
    expect(places(arrange(c, { ...area, width: 700 }))).toMatchInlineSnapshot(
      `"p0 360,122 | p1 258,236 | p2 462,236 | q0 360,394 | q1 258,508 | q2 462,508"`,
    );
  });

  it("keeps the best order it tried when no order is free of crossings", () => {
    const tops = ["t1", "t2", "t3"];
    const lows = ["u3", "u1", "u2"];
    const c = category(
      {
        ...Object.fromEntries(tops.map((id, i) => [id, node(i, 0)])),
        ...Object.fromEntries(lows.map((id, i) => [id, node(i, 1)])),
        tail: node(0, 2),
      },
      [...tops.flatMap((top) => lows.map((low): [string, string] => [top, low])), ["u1", "tail"]],
    );
    expect(places(arrange(c, area))).toMatchInlineSnapshot(
      `"t1 250,145 | t2 510,145 | t3 770,145 | tail 510,485 | u1 510,315 | u2 770,315 | u3 250,315"`,
    );
  });

  // Each id names the row and the place of the node before it is arranged: `r1n0` is the first node of the second row.
  // The expected text lists the ids of each row from left to right, one row after the other.
  it.each<[string, Record<string, [number, number]>, string[], string]>([
    [
      "moves a node to the middle of its prerequisites, not to their sum",
      { r0n0: [0, 0], r1n0: [0, 1], r1n1: [1, 1], r2n0: [0, 2], r2n1: [1, 2] },
      ["r0n0>r1n0", "r0n0>r1n1", "r1n0>r2n0", "r0n0>r2n0", "r1n0>r2n1"],
      "r0n0 / r1n0 r1n1 / r2n1 r2n0",
    ],
    [
      "keeps a node without a neighbour on the swept side where it is",
      {
        r0n0: [0, 0],
        r1n0: [0, 1],
        r2n0: [0, 2],
        r2n1: [1, 2],
        r2n2: [2, 2],
        r2n3: [3, 2],
        r3n0: [0, 3],
      },
      ["r0n0>r1n0", "r1n0>r2n0", "r0n0>r2n1", "r1n0>r2n1", "r1n0>r2n2", "r1n0>r2n3", "r2n0>r3n0"],
      "r0n0 / r1n0 / r2n1 r2n0 r2n2 r2n3 / r3n0",
    ],
    [
      "reorders the lower row before the upper one",
      { r0n0: [0, 0], r0n1: [1, 0], r1n0: [0, 1], r1n1: [1, 1] },
      ["r0n1>r1n0", "r0n1>r1n1", "r0n0>r1n1"],
      "r0n0 r0n1 / r1n1 r1n0",
    ],
    [
      "sweeps down again after it swept up",
      { r0n0: [0, 0], r0n1: [1, 0], r0n2: [2, 0], r1n0: [0, 1], r1n1: [1, 1], r1n2: [2, 1] },
      ["r0n1>r1n0", "r0n1>r1n1", "r0n0>r1n1", "r0n2>r1n2", "r0n0>r1n2"],
      "r0n1 r0n0 r0n2 / r1n0 r1n1 r1n2",
    ],
    [
      "keeps the first order with the fewest crossings",
      { r0n0: [0, 0], r0n1: [1, 0], r1n0: [0, 1], r2n0: [0, 2], r2n1: [1, 2] },
      ["r0n1>r1n0", "r1n0>r2n0", "r1n0>r2n1", "r0n0>r2n1"],
      "r0n0 r0n1 / r1n0 / r2n0 r2n1",
    ],
    [
      "keeps the current order when a later order has as many crossings",
      { r0n0: [0, 0], r0n1: [1, 0], r1n0: [0, 1], r1n1: [1, 1], r2n0: [0, 2], r2n1: [1, 2] },
      ["r0n0>r1n0", "r0n0>r1n1", "r0n1>r1n0", "r0n1>r2n1", "r1n0>r2n0", "r1n1>r2n1"],
      "r0n0 r0n1 / r1n0 r1n1 / r2n0 r2n1",
    ],
  ])("%s", (_case, spots, links, expected) => {
    const c = category(
      Object.fromEntries(Object.entries(spots).map(([id, [x, y]]) => [id, node(x, y)])),
      links.map((link): [string, string] => {
        const [source = "", target = ""] = link.split(">");
        return [source, target];
      }),
    );
    expect(order(arrange(c, { ...area, width: 3000, height: 2000 }))).toBe(expected);
  });

  it("counts the crossings of a row that continues on the next one", () => {
    const tops = Object.fromEntries(["t0", "t1"].map((id, i) => [id, node(i, 0)]));
    const lows = Object.fromEntries(
      ["u0", "u1", "u2", "u3", "u4"].map((id, i) => [id, node(i, 1)]),
    );
    const c = category({ ...tops, ...lows }, [
      ["t0", "u0"],
      ["t0", "u2"],
      ["t1", "u3"],
      ["t1", "u2"],
      ["t0", "u4"],
      ["t0", "u1"],
    ]);
    expect(places(arrange(c, { ...area, width: 700, height: 2000 }))).toMatchInlineSnapshot(
      `"t0 490,845 | t1 230,845 | u0 620,1015 | u1 230,1185 | u2 360,1015 | u3 100,1015 | u4 490,1185"`,
    );
  });

  it("keeps a node that only links to itself in the block of the nodes without links", () => {
    const c = category({ a: node(0), b: node(1) }, [["a", "a"]]);
    expect(places(arrange(c, area))).toMatchInlineSnapshot(`"a 510,400 | b 510,230"`);
  });

  it("gives no place to a node that a link names and the category lacks", () => {
    const c = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["missing", "a"],
    ]);
    expect(Object.keys(arrange(c, area)).toSorted()).toEqual(["a", "b"]);
  });

  it("gives no places for a category without nodes", () => {
    expect(arrange(category({}), area)).toEqual({});
  });
});

describe("follow", () => {
  it("keeps a text as far from the node nearest to it as it was", () => {
    const nodes = { a: { x: 0, y: 0 }, b: { x: 600, y: 0 } };
    const moved = { a: { x: 10, y: 300 }, b: { x: -500, y: 40 } };
    expect(follow({ above: { x: 0, y: -80 }, beside: { x: 800, y: 20 } }, nodes, moved)).toEqual({
      above: { x: 10, y: 220 },
      beside: { x: -300, y: 60 },
    });
  });

  it("measures from the corner of the text to the edge of each node", () => {
    const nodes = { a: { x: 0, y: 0 }, b: { x: 0, y: 200 } };
    const moved = { a: { x: 1000, y: 0 }, b: { x: 0, y: 2000 } };
    // Right of `a` and below `a`, each nearer to the edge of `a` than to `b`.
    const right = { x: NODE_WIDTH + 90, y: NODE_HEIGHT };
    const below = { x: NODE_WIDTH, y: NODE_HEIGHT + 60 };
    // Left of `b` and above `b`: the corner of `a` is farther than the edge of `b`.
    const left = { x: -30, y: 200 + NODE_HEIGHT };
    const over = { x: 0, y: 200 - 60 };
    // Inside `b`.
    const inside = { x: NODE_WIDTH, y: 200 + NODE_HEIGHT };
    expect(follow({ right, below, left, over, inside }, nodes, moved)).toEqual({
      right: { x: right.x + 1000, y: right.y },
      below: { x: below.x + 1000, y: below.y },
      left: { x: left.x, y: left.y + 1800 },
      over: { x: over.x, y: over.y + 1800 },
      inside: { x: inside.x, y: inside.y + 1800 },
    });
  });

  it("measures a slanted distance in a straight line", () => {
    const nodes = { a: { x: 0, y: 0 }, b: { x: NODE_WIDTH + 180, y: 100 } };
    const moved = { a: { x: 0, y: 100 }, b: { x: NODE_WIDTH + 180, y: 1000 } };
    // 80 right and 80 below `a` is 113 away. `b` is 100 to the right.
    const at = { x: NODE_WIDTH + 80, y: NODE_HEIGHT + 80 };
    expect(follow({ t: at }, nodes, moved)).toEqual({ t: { x: at.x, y: at.y + 900 } });
  });

  it("counts no height for a text that is level with a node", () => {
    // `a` is 100 to the left, level with its top edge. `b` is 101 to the right, level with its middle.
    const nodes = { a: { x: 0, y: 0 }, b: { x: NODE_WIDTH + 201, y: -NODE_HEIGHT / 2 } };
    const moved = { a: { x: 0, y: 1000 }, b: { x: NODE_WIDTH + 201, y: 5000 } };
    expect(follow({ t: { x: NODE_WIDTH + 100, y: 0 } }, nodes, moved)).toEqual({
      t: { x: NODE_WIDTH + 100, y: 1000 },
    });
  });

  it("follows the first of two nodes at the same distance", () => {
    const nodes = { a: { x: 0, y: 0 }, b: { x: NODE_WIDTH + 100, y: 0 } };
    const moved = { a: { x: 0, y: 500 }, b: { x: 0, y: 900 } };
    expect(follow({ t: { x: NODE_WIDTH + 50, y: 0 } }, nodes, moved)).toEqual({
      t: { x: NODE_WIDTH + 50, y: 500 },
    });
  });

  it("follows no node that has a new place and no old one", () => {
    const nodes = { a: { x: 0, y: 0 } };
    const moved = { late: { x: 900, y: 900 }, a: { x: 0, y: 50 } };
    expect(follow({ t: { x: 0, y: -80 } }, nodes, moved)).toEqual({ t: { x: 0, y: -30 } });
  });

  it("leaves out a text when no node moves", () => {
    expect(follow({ t: { x: 5, y: 6 } }, { a: { x: 0, y: 0 } }, {})).toEqual({});
  });
});

describe("spotAbove", () => {
  const start = { x: 100, y: 400 };
  const above = { x: 100, y: 400 - ARRANGE_MAX_STEP_Y };

  it("gives the place one row above the node", () => {
    expect(spotAbove([start], start)).toEqual(above);
  });

  it("goes right, one step at a time, past each place that a node covers", () => {
    const next = { x: above.x + ARRANGE_MAX_STEP_X, y: above.y };
    expect(spotAbove([start, above], start)).toEqual(next);
    expect(spotAbove([next, above], start)).toEqual({
      x: above.x + 2 * ARRANGE_MAX_STEP_X,
      y: above.y,
    });
  });

  it.each([
    ["to the left", { x: above.x - NODE_WIDTH + 1, y: above.y }],
    ["to the right", { x: above.x + NODE_WIDTH - 1, y: above.y }],
    ["higher", { x: above.x, y: above.y - NODE_HEIGHT + 1 }],
    ["lower", { x: above.x, y: above.y + NODE_HEIGHT - 1 }],
  ])("counts a node %s that covers a part of the place", (_side, other) => {
    expect(spotAbove([other], start)).not.toEqual(above);
  });

  it.each([
    ["to the left", { x: above.x - NODE_WIDTH, y: above.y }],
    ["to the right", { x: above.x + NODE_WIDTH, y: above.y }],
    ["higher", { x: above.x, y: above.y - NODE_HEIGHT }],
    ["lower", { x: above.x, y: above.y + NODE_HEIGHT }],
  ])("takes a place that a node %s only touches", (_side, other) => {
    expect(spotAbove([other], start)).toEqual(above);
  });
});
