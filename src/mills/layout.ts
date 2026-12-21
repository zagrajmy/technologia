import type { AreaDTO, BoardCategoryDTO, CategoryDTO, Id } from "../pacts";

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
} from "../specs";

export function boardLayout(
  categories: ReadonlyArray<readonly [Id, CategoryDTO]>,
): BoardCategoryDTO[] {
  let cursor = 0;
  return categories.map(([categoryId, category]) => {
    const nodes = Object.values(category.nodes);
    const xs = nodes.length > 0 ? nodes.map((node) => node.x) : [0];
    const left = Math.min(...xs);
    const right = Math.max(...xs) + NODE_WIDTH;
    const top = Math.min(...(nodes.length > 0 ? nodes.map((node) => node.y) : [0]));
    const placed = { categoryId, x: cursor, y: 0, dx: cursor - left, dy: NODE_HEIGHT - top };
    cursor += right - left + BOARD_GAP;
    return placed;
  });
}

type Point = { x: number; y: number };

/** Which side of the line from `a` to `b` the point `c` is on. */
const side = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

/** One tree laid out alone: `x` is measured from the middle of the block, `y` from its top. */
interface Block {
  at: Record<Id, Point>;
  width: number;
  height: number;
  /** The current place of the top node. It keeps the order of the blocks stable. */
  from: Point;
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
  const ids = Object.keys(category.nodes);
  if (ids.length === 0) return {};
  const parents = new Map<Id, Id[]>(ids.map((id) => [id, []]));
  const children = new Map<Id, Id[]>(ids.map((id) => [id, []]));
  const linked = new Map<Id, Id[]>(ids.map((id) => [id, []]));
  for (const { source, target } of Object.values(category.edges)) {
    parents.get(target)?.push(source);
    children.get(source)?.push(target);
    linked.get(source)?.push(target);
    linked.get(target)?.push(source);
  }

  const depths = new Map<Id, number>();
  const depthOf = (id: Id, path: Set<Id>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    // A loop cannot be stored through the service; a copy from a peer could hold one.
    if (path.has(id)) return 0;
    path.add(id);
    const depth = Math.max(-1, ...(parents.get(id) ?? []).map((p) => depthOf(p, path))) + 1;
    path.delete(id);
    depths.set(id, depth);
    return depth;
  };

  const seen = new Set<Id>();
  const groups: Id[][] = [];
  const alone: Id[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const group: Id[] = [];
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      group.push(next);
      queue.push(...(linked.get(next) ?? []));
    }
    if (group.length > 1) groups.push(group);
    else alone.push(id);
  }
  if (alone.length > 0) groups.push(alone);

  /** The row order of each tree, worked out at the first size and kept for the larger ones. */
  const orders = new Map<Id[], Id[][]>();
  const current = (id: Id): Point => category.nodes[id] ?? { x: 0, y: 0 };
  const byPlace = (a: Id, b: Id) => current(a).y - current(b).y || current(a).x - current(b).x;

  const block = (group: Id[], perRow: number, stepX: number, stepY: number): Block => {
    const ranks: Id[][] = [];
    for (const id of group) (ranks[depthOf(id, new Set())] ??= []).push(id);

    /** A rank longer than `perRow` continues on the next row; each row stands around the middle. */
    const slotX = (index: number, count: number) => {
      const start = index - (index % perRow);
      return (index - start - (Math.min(perRow, count - start) - 1) / 2) * stepX;
    };
    const place = (order: Id[][]) => {
      const at: Record<Id, Point> = {};
      let rows = 0;
      for (const rank of order) {
        rank.forEach((id, index) => {
          at[id] = {
            x: slotX(index, rank.length),
            y: (rows + Math.floor(index / perRow)) * stepY,
          };
        });
        rows += Math.ceil(rank.length / perRow);
      }
      return { at, rows };
    };

    const links = group.flatMap((source) =>
      (children.get(source) ?? []).map((target) => [source, target] as const),
    );
    const crossings = (at: Record<Id, Point>) => {
      let count = 0;
      for (let i = 0; i < links.length; i += 1) {
        for (let j = i + 1; j < links.length; j += 1) {
          const [a, b] = links[i]!;
          const [c, d] = links[j]!;
          const [p, q, r, s] = [at[a], at[b], at[c], at[d]];
          if (!p || !q || !r || !s || a === c || b === d || a === d || b === c) continue;
          if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) count += 1;
        }
      }
      return count;
    };

    /** One pass over the ranks: each node moves to the middle of its neighbours in the rank before. */
    const sweep = (order: Id[][], before: Record<Id, Point>, down: boolean) => {
      const beside = down ? parents : children;
      const x = new Map<Id, number>();
      const next = [...order];
      const indexes = order.map((_, index) => (down ? index : order.length - 1 - index));
      for (const index of indexes) {
        const middle = new Map(
          (order[index] ?? []).map((id) => {
            const xs = (beside.get(id) ?? []).flatMap((n) => x.get(n) ?? []);
            // A node without neighbours on that side keeps its place.
            const own = before[id]?.x ?? 0;
            return [id, xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : own];
          }),
        );
        const rank = (order[index] ?? []).toSorted(
          (a, b) => (middle.get(a) ?? 0) - (middle.get(b) ?? 0),
        );
        rank.forEach((id, slot) => x.set(id, slotX(slot, rank.length)));
        next[index] = rank;
      }
      return next;
    };

    const untangle = () => {
      // The current order comes first, so a layout without a better one stays as it is.
      let order = ranks.flatMap((rank) => (rank ? [rank.toSorted(byPlace)] : []));
      let best = order;
      if (links.length > ARRANGE_MAX_SWEPT_LINKS) return best;
      let last = place(order).at;
      let fewest = crossings(last);
      for (let pass = 0; pass < 2 * ARRANGE_SWEEPS && fewest > 0; pass += 1) {
        order = sweep(order, last, pass % 2 === 0);
        last = place(order).at;
        const count = crossings(last);
        if (count < fewest) [best, fewest] = [order, count];
      }
      return best;
    };

    const order = orders.get(group) ?? untangle();
    orders.set(group, order);
    const best = place(order);
    const top = group.toSorted(byPlace)[0];
    return {
      at: best.at,
      width:
        (Math.min(perRow, Math.max(...order.map((rank) => rank.length))) - 1) * stepX + NODE_WIDTH,
      height: (best.rows - 1) * stepY + NODE_HEIGHT,
      from: top === undefined ? { x: 0, y: 0 } : current(top),
    };
  };

  /** Lays the blocks out in an area `scale` times the size of the real one. */
  const pack = (stepX: number, stepY: number, scale: number) => {
    const width = area.width * scale;
    const perRow = Math.max(1, Math.floor((width - NODE_WIDTH) / stepX) + 1);
    const gapX = 2 * (stepX - NODE_WIDTH);
    const gapY = 2 * (stepY - NODE_HEIGHT);
    const blocks = groups
      .map((group) => block(group, perRow, stepX, stepY))
      .toSorted((a, b) => b.height - a.height || a.from.y - b.from.y || a.from.x - b.from.x);

    const lines: Block[][] = [];
    let used = 0;
    for (const next of blocks) {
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
      for (const placed of line) {
        for (const [id, p] of Object.entries(placed.at)) {
          at[id] = { x: x + placed.width / 2 + p.x, y: y + p.y };
        }
        x += placed.width + gapX;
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
