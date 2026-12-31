import type { Id } from "../pacts/common";
import type { AreaDTO, BoardCategoryDTO, CategoryDTO, TextDTO } from "../pacts/library";

import {
  ARRANGE_MAX_SCALE,
  ARRANGE_MAX_STEP_X,
  ARRANGE_MAX_STEP_Y,
  ARRANGE_MAX_SWEPT_LINKS,
  ARRANGE_MIN_GAP_X,
  ARRANGE_MIN_GAP_Y,
  ARRANGE_SWEEPS,
  BOARD_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  TEXT_WIDTH,
} from "../specs";

/** The place and the width of one item that a category holds on its canvas. */
export interface Box {
  x: number;
  y: number;
  width: number;
}

/** The box of every node of `category` and of every text in `texts`, which are its texts. */
export const boxesOf = (category: CategoryDTO, texts: readonly TextDTO[]): Box[] => [
  ...Object.values(category.nodes).map(({ x, y }) => ({ x, y, width: NODE_WIDTH })),
  ...texts.map(({ x, y }) => ({ x, y, width: TEXT_WIDTH })),
];

/** Puts the categories side by side. `held` is the boxes of every item of a category. */
export function boardLayout(
  categories: ReadonlyArray<readonly [Id, readonly Box[]]>,
): BoardCategoryDTO[] {
  let cursor = 0;
  return categories.map(([categoryId, held]) => {
    // A category that holds nothing takes the room of one node.
    const items = held.length > 0 ? held : [{ x: 0, y: 0, width: NODE_WIDTH }];
    const left = Math.min(...items.map((item) => item.x));
    const right = Math.max(...items.map((item) => item.x + item.width));
    const top = Math.min(...items.map((item) => item.y));
    const placed = { categoryId, x: cursor, y: 0, dx: cursor - left, dy: NODE_HEIGHT - top };
    cursor += right - left + BOARD_GAP;
    return placed;
  });
}

type Point = { x: number; y: number };

/** Which side of the line from `a` to `b` the point `c` is on. */
const side = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

/** How many pairs of lines cross. Two lines that only touch, as at a shared end, do not cross. */
export function crossings(lines: ReadonlyArray<readonly [Point, Point]>): number {
  let count = 0;
  for (const [index, [p, q]] of lines.entries()) {
    for (const [r, s] of lines.slice(index + 1)) {
      if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) count += 1;
    }
  }
  return count;
}

/** A node while it is arranged. `x` is measured from the middle of its block, `y` from the top. */
interface Vertex extends Point {
  id: Id;
  parents: Vertex[];
  children: Vertex[];
  /** The top node of the tree that holds this node. A node without links has none. */
  tree?: Vertex;
  /** How many ranks lie above this node. */
  depth?: number;
}

/** How wide a row can be and how far apart the nodes stand. */
interface Grid {
  perRow: number;
  stepX: number;
  stepY: number;
}

/** The grid with as many nodes in a row as `width` holds. */
const gridOf = (stepX: number, stepY: number, width: number): Grid => ({
  perRow: Math.max(1, Math.floor((width - NODE_WIDTH) / stepX) + 1),
  stepX,
  stepY,
});

function depthOf(vertex: Vertex, path: Set<Vertex>): number {
  if (vertex.depth !== undefined) return vertex.depth;
  // A loop cannot be stored through the service; a copy from a peer could hold one.
  if (path.has(vertex)) return 0;
  path.add(vertex);
  vertex.depth = Math.max(-1, ...vertex.parents.map((parent) => depthOf(parent, path))) + 1;
  return vertex.depth;
}

/** The rows of a tree: a node goes below its deepest prerequisite, and keeps the order of `tree`. */
function rowsOf(tree: Vertex[]): Vertex[][] {
  const ranks: Vertex[][] = [];
  for (const vertex of tree) (ranks[depthOf(vertex, new Set())] ??= []).push(vertex);
  // A loop can leave a depth without a node.
  return ranks.filter(Boolean);
}

/** A rank longer than `perRow` continues on the next row; each row stands around the middle. */
function slotX({ perRow, stepX }: Grid, index: number, count: number): number {
  const start = index - (index % perRow);
  return (index - start - (Math.min(perRow, count - start) - 1) / 2) * stepX;
}

/** Gives each node its place in the block, and returns the number of rows. */
function place(grid: Grid, order: Vertex[][]): number {
  let rows = 0;
  for (const rank of order) {
    for (const [index, vertex] of rank.entries()) {
      vertex.x = slotX(grid, index, rank.length);
      vertex.y = (rows + Math.floor(index / grid.perRow)) * grid.stepY;
    }
    rows += Math.ceil(rank.length / grid.perRow);
  }
  return rows;
}

/**
 * One pass over the ranks: each node moves to the middle of its neighbours in the rank before.
 * It moves `x` only, which the next rank reads; `place` gives the new order its places.
 */
function sweep(grid: Grid, order: Vertex[][], down: boolean): Vertex[][] {
  const settle = (before: Vertex[]) => {
    const rank = before
      .map((vertex) => {
        const xs = (down ? vertex.parents : vertex.children).map((beside) => beside.x);
        // A node without neighbours on that side keeps its place.
        const middle = xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : vertex.x;
        return [vertex, middle] as const;
      })
      .toSorted(([, a], [, b]) => a - b)
      .map(([vertex]) => vertex);
    for (const [index, vertex] of rank.entries()) vertex.x = slotX(grid, index, rank.length);
    return rank;
  };
  return down ? order.map(settle) : order.toReversed().map(settle).toReversed();
}

/** A pass down the ranks, then a pass up, and so on. */
const SWEEPS = Array.from({ length: 2 * ARRANGE_SWEEPS }, (_, pass) => pass % 2 === 0);

/** The order inside the rows with the fewest crossing links among the tried ones. */
function untangle(grid: Grid, tree: Vertex[]): Vertex[][] {
  // The current order comes first, so a layout without a better one stays as it is.
  let order = rowsOf(tree);
  let best = order;
  const links = tree.flatMap((vertex) => vertex.children.map((child) => [vertex, child] as const));
  if (links.length > ARRANGE_MAX_SWEPT_LINKS) return best;
  place(grid, order);
  let fewest = crossings(links);
  for (const down of SWEEPS) {
    if (fewest === 0) break;
    order = sweep(grid, order, down);
    place(grid, order);
    const count = crossings(links);
    if (count < fewest) [best, fewest] = [order, count];
  }
  return best;
}

/**
 * Each tree is a block of rows: a node goes below its deepest prerequisite. The
 * order inside the rows is the one with the fewest crossing links among a few
 * tried orders, so it is not always the least possible. Nodes without links
 * share one block. A row wider than the area continues on the
 * next row. Blocks stand side by side, and start a new line when the area is
 * full. When the nodes cannot fit, the layout grows in the shape of the area,
 * so one zoom step shows all of it.
 */
export function arrange(category: CategoryDTO, area: AreaDTO): Record<Id, Point> {
  // In the order of the current places, which every order below starts from.
  const vertices = Object.entries(category.nodes)
    .toSorted(([, a], [, b]) => a.y - b.y || a.x - b.x)
    .map(([id]): Vertex => ({ id, parents: [], children: [], x: 0, y: 0 }));
  const byId = new Map(vertices.map((vertex) => [vertex.id, vertex]));
  for (const { source, target } of Object.values(category.edges)) {
    const from = byId.get(source);
    const to = byId.get(target);
    // A link can arrive before its node.
    if (!from || !to) continue;
    from.children.push(to);
    to.parents.push(from);
  }

  for (const top of vertices) {
    // A copy from a peer could link a node to itself. Such a link joins it to no other node.
    const linked = [...top.parents, ...top.children].some((beside) => beside !== top);
    const queue = linked ? [top] : [];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (next.tree) continue;
      next.tree = top;
      queue.push(...next.parents, ...next.children);
    }
  }

  // The blocks stand in the order of their first nodes. The nodes without a tree share one block.
  const blocks = new Map<Vertex | undefined, Vertex[]>();
  for (const vertex of vertices) {
    const block = blocks.get(vertex.tree);
    if (block) block.push(vertex);
    else blocks.set(vertex.tree, [vertex]);
  }

  // The row order of each tree is worked out at the first size and kept for the larger ones.
  const first = gridOf(ARRANGE_MAX_STEP_X, ARRANGE_MAX_STEP_Y, area.width);
  const orders = Array.from(blocks.values(), (tree) => untangle(first, tree));

  /** Lays the blocks out in an area `scale` times the size of the real one. */
  const pack = (stepX: number, stepY: number, scale: number) => {
    const width = area.width * scale;
    const grid = gridOf(stepX, stepY, width);
    const gapX = 2 * (stepX - NODE_WIDTH);
    const gapY = 2 * (stepY - NODE_HEIGHT);
    const placed = orders
      .map((order) => {
        const rows = place(grid, order);
        const longest = Math.max(...order.map((rank) => rank.length));
        return {
          at: order.flat().map(({ id, x, y }) => ({ id, x, y })),
          width: (Math.min(grid.perRow, longest) - 1) * stepX + NODE_WIDTH,
          height: (rows - 1) * stepY + NODE_HEIGHT,
        };
      })
      .toSorted((a, b) => b.height - a.height);

    const lines: (typeof placed)[] = [];
    let used = 0;
    for (const next of placed) {
      const line = lines.at(-1);
      if (line && used + gapX + next.width <= width) {
        line.push(next);
        used += gapX + next.width;
      } else {
        lines.push([next]);
        used = next.width;
      }
    }

    const at: Record<Id, Point> = {};
    let y = 0;
    let widest = 0;
    for (const line of lines) {
      const lineWidth = line.reduce((sum, b) => sum + b.width, (line.length - 1) * gapX);
      let x = -lineWidth / 2;
      for (const block of line) {
        for (const p of block.at) at[p.id] = { x: x + block.width / 2 + p.x, y: y + p.y };
        x += block.width + gapX;
      }
      widest = Math.max(widest, lineWidth);
      y += Math.max(...line.map((b) => b.height)) + gapY;
    }
    const height = y - gapY;
    return { at, height, fits: widest <= width && height <= area.height * scale };
  };

  let layout = pack(ARRANGE_MAX_STEP_X, ARRANGE_MAX_STEP_Y, 1);
  for (let scale = 1; !layout.fits && scale < ARRANGE_MAX_SCALE; scale *= 1.2) {
    layout = pack(NODE_WIDTH + ARRANGE_MIN_GAP_X, NODE_HEIGHT + ARRANGE_MIN_GAP_Y, scale);
  }

  const left = area.x + area.width / 2 - NODE_WIDTH / 2;
  const top = area.y + (area.height - layout.height) / 2;
  return Object.fromEntries(
    Object.entries(layout.at).map(([id, p]) => [
      id,
      { x: Math.round(left + p.x), y: Math.round(top + p.y) },
    ]),
  );
}

/** How far a point is from the nearest edge of the node at `node`. A point inside the node is at 0. */
const gap = (point: Point, node: Point) =>
  Math.hypot(
    Math.max(node.x - point.x, 0, point.x - node.x - NODE_WIDTH),
    Math.max(node.y - point.y, 0, point.y - node.y - NODE_HEIGHT),
  );

/**
 * Where each text goes when the nodes go from `nodes` to `moved`: it stays as
 * far from the node nearest to its corner as it was, so a heading stays above
 * its tree and a note beside its node. Without a moved node a text gets no place.
 */
export function follow(
  texts: Record<Id, Point>,
  nodes: Record<Id, Point>,
  moved: Record<Id, Point>,
): Record<Id, Point> {
  const moves = Object.entries(moved).flatMap(([id, to]) => {
    const from = nodes[id];
    return from ? [{ from, to }] : [];
  });
  const at: Record<Id, Point> = {};
  for (const [id, text] of Object.entries(texts)) {
    let nearest: (typeof moves)[number] | undefined;
    for (const move of moves) {
      if (!nearest || gap(text, move.from) < gap(text, nearest.from)) nearest = move;
    }
    if (!nearest) continue;
    at[id] = {
      x: text.x + nearest.to.x - nearest.from.x,
      y: text.y + nearest.to.y - nearest.from.y,
    };
  }
  return at;
}

/**
 * A free place for a prerequisite of the node at `node`: one row above it, or
 * the first place to the right of that which no node of `nodes` covers.
 */
export function spotAbove(nodes: readonly Point[], node: Point): Point {
  const y = node.y - ARRANGE_MAX_STEP_Y;
  let { x } = node;
  const covered = () =>
    nodes.some(
      (other) => Math.abs(other.x - x) < NODE_WIDTH && Math.abs(other.y - y) < NODE_HEIGHT,
    );
  while (covered()) x += ARRANGE_MAX_STEP_X;
  return { x, y };
}
