import {
  type CategoryHitDTO,
  type NodeHitDTO,
  ConflictError,
  FILE_VERSION,
  type AreaDTO,
  type BoardCategoryDTO,
  type CategoryDTO,
  type EdgeDTO,
  type FilePortProtocol,
  type Id,
  type LabelDTO,
  type LibraryDTO,
  type LibraryFileDTO,
  type LibraryIndexProtocol,
  type LibraryRefDTO,
  type LibraryServiceProtocol,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type NeighboursDTO,
  type NextStepsDTO,
  type NodeDTO,
  type NodeRefDTO,
  type OriginDTO,
  type PaletteDTO,
  type ReferenceDTO,
  type SearchResultDTO,
  type ShareDTO,
  type ShareTicketDTO,
  type StorePath,
  type StoreWriterProtocol,
  THEME_COLOURS,
  type ThemeChoicesDTO,
  type ThemeColour,
  type ThemeDTO,
  type ThemePreset,
  type UpdateLabelDict,
  type UpdateNodeDict,
  type WorkspaceDTO,
  type WorkspaceServiceProtocol,
} from "./pacts";
import {
  ARRANGE_MAX_SCALE,
  ARRANGE_MAX_STEP_X,
  ARRANGE_MAX_STEP_Y,
  ARRANGE_MAX_SWEPT_LINKS,
  ARRANGE_MIN_GAP_X,
  ARRANGE_MIN_GAP_Y,
  ARRANGE_SWEEPS,
  BOARD_GAP,
  DEFAULT_LIBRARY_NAME,
  JOINED_LIBRARY_NAME,
  MIN_LINE_CONTRAST,
  MIN_TEXT_CONTRAST,
  NODE_HEIGHT,
  NODE_WIDTH,
  THEMES,
  UNSAVED_THEME_ID,
} from "./specs";

function addSuccessor(successors: Map<Id, Id[]>, { source, target }: EdgeDTO): void {
  successors.set(source, [...(successors.get(source) ?? []), target]);
}

function leadsTo(successors: Map<Id, Id[]>, from: Id, to: Id): boolean {
  const seen = new Set<Id>();
  const queue = [from];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    queue.push(...(successors.get(node) ?? []));
  }
  return false;
}

/** True when `target` already leads to `source`, so the new edge would close a loop. */
export function wouldCreateCycle(edges: Iterable<EdgeDTO>, source: Id, target: Id): boolean {
  const successors = new Map<Id, Id[]>();
  for (const edge of edges) addSuccessor(successors, edge);
  return leadsTo(successors, target, source);
}

/**
 * The edges to remove so that no loop is left. Edges are taken in id order and
 * an edge is removed when the edges kept before it already lead from its
 * target to its source. Every peer with the same edges removes the same ones.
 */
export function loopingEdges(edges: Record<Id, EdgeDTO>): Id[] {
  const successors = new Map<Id, Id[]>();
  const looping: Id[] = [];
  const ordered = Object.entries(edges).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [id, edge] of ordered) {
    if (leadsTo(successors, edge.target, edge.source)) looping.push(id);
    else addSuccessor(successors, edge);
  }
  return looping;
}

/**
 * `category` without the links that miss a node. A peer can receive a link
 * before its node, and cannot tell that from a link to a deleted node, so
 * such a link stays in the store and every reader leaves it out.
 */
// shortcut: a link to a deleted node stays in the store forever, and the loop
// check still counts it; clean such links up if people report a refused link.
function withoutLooseLinks(category: CategoryDTO): CategoryDTO {
  const { nodes } = category;
  const edges = Object.fromEntries(
    Object.entries(category.edges).filter(
      ([, edge]) => Object.hasOwn(nodes, edge.source) && Object.hasOwn(nodes, edge.target),
    ),
  );
  return { ...category, edges };
}

function withoutLooseLinksIn(library: LibraryDTO): LibraryDTO {
  const categories = Object.fromEntries(
    Object.entries(library.categories).map(([id, category]) => [id, withoutLooseLinks(category)]),
  );
  return { ...library, categories };
}

/** Ids come from files and peers, so a name like "constructor" must not reach a built-in property. */
function nodeAt(
  categories: LibraryDTO["categories"],
  categoryId: Id,
  nodeId: Id,
): NodeDTO | ReferenceDTO | undefined {
  const nodes = Object.hasOwn(categories, categoryId) ? categories[categoryId]?.nodes : undefined;
  return nodes && Object.hasOwn(nodes, nodeId) ? nodes[nodeId] : undefined;
}

export function origin(library: LibraryDTO, categoryId: Id, nodeId: Id): OriginDTO | null {
  const node = nodeAt(library.categories, categoryId, nodeId);
  if (!node) return null;
  if (!("ref" in node)) return { categoryId, nodeId, node };
  // A reference to a node of its own category shows nothing, as the file format says.
  if (node.ref.categoryId === categoryId) return null;
  const original = nodeAt(library.categories, node.ref.categoryId, node.ref.nodeId);
  // A file or a peer can point a reference at a reference, even in a loop: such a chain shows nothing.
  return original && !("ref" in original) ? { ...node.ref, node: original } : null;
}

/**
 * The links that end on a reference. A merge on another peer can leave one
 * behind. A node in `restored` stops being a reference, so links into it stay.
 */
function linksIntoReferences(category: CategoryDTO, restored: ReadonlySet<Id>): Id[] {
  return Object.entries(withoutLooseLinks(category).edges)
    .filter(
      ([, edge]) => "ref" in (category.nodes[edge.target] ?? {}) && !restored.has(edge.target),
    )
    .map(([id]) => id);
}

/**
 * The references that name each other in a ring. Two peers can each merge one
 * of two nodes into the other, so both become references to each other. A
 * node keeps its own data when it becomes a reference, so in each ring the
 * reference with the least place stops being one and its data shows again.
 * Every peer with the same nodes picks the same one.
 */
function referenceRings(categories: LibraryDTO["categories"]): StorePath[] {
  const done = new Set<string>();
  const rings: StorePath[] = [];
  for (const [categoryId, category] of Object.entries(categories)) {
    for (const nodeId of Object.keys(category.nodes)) {
      const walked = new Map<string, [Id, Id]>();
      let at: [Id, Id] | undefined = [categoryId, nodeId];
      while (at && !done.has(JSON.stringify(at))) {
        const key = JSON.stringify(at);
        if (walked.has(key)) {
          const ring = [...walked.values()].slice([...walked.keys()].indexOf(key));
          const [least] = ring.toSorted(([c1, n1], [c2, n2]) =>
            c1 === c2 ? (n1 < n2 ? -1 : 1) : c1 < c2 ? -1 : 1,
          );
          if (least) rings.push(["categories", least[0], "nodes", least[1], "ref"]);
          break;
        }
        walked.set(key, at);
        const node = nodeAt(categories, at[0], at[1]);
        at = node && "ref" in node ? [node.ref.categoryId, node.ref.nodeId] : undefined;
      }
      for (const key of walked.keys()) done.add(key);
    }
  }
  return rings;
}

/** A reference carries the labels of its original. */
export function nextSteps(library: LibraryDTO, categoryId: Id, labelId: Id): NextStepsDTO {
  const category = library.categories[categoryId];
  if (!category) return { nodes: [], edges: [] };
  const has = (nodeId: Id) => origin(library, categoryId, nodeId)?.node.labels[labelId] === true;
  const nodes = new Set<Id>();
  const edges: Id[] = [];
  for (const [id, edge] of Object.entries(withoutLooseLinks(category).edges)) {
    if (has(edge.source) && !has(edge.target)) {
      nodes.add(edge.target);
      edges.push(id);
    }
  }
  return { nodes: [...nodes], edges };
}

export function neighbours(category: CategoryDTO, nodeId: Id): NeighboursDTO {
  const edges = Object.values(category.edges);
  return {
    requires: edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source),
    unlocks: edges.filter((edge) => edge.source === nodeId).map((edge) => edge.target),
  };
}

export function search(library: LibraryDTO, query: string): SearchResultDTO {
  const wanted = query.trim();
  if (wanted === "") return { categories: [], nodes: [] };
  // Matched on the text as written: lower-casing can change its length and shift the offsets.
  const pattern = new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
  const find = (text: string) => {
    const match = pattern.exec(text);
    return match ? { start: match.index, length: match[0].length } : null;
  };
  const categories: CategoryHitDTO[] = [];
  const names: NodeHitDTO[] = [];
  const descriptions: NodeHitDTO[] = [];
  for (const [categoryId, category] of Object.entries(library.categories)) {
    const inCategory = find(category.name);
    if (inCategory) categories.push({ categoryId, ...inCategory });
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      // A reference has no text of its own: the search finds its original instead.
      if ("ref" in node) continue;
      const inName = find(node.name);
      const found = inName ?? find(node.description);
      if (!found) continue;
      const field = inName ? "name" : "description";
      (inName ? names : descriptions).push({ categoryId, nodeId, field, ...found });
    }
  }
  return { categories, nodes: [...names, ...descriptions] };
}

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

const edgeId = (source: Id, target: Id) => `${source}>${target}`;

/** The WCAG relative luminance of a `#rrggbb` colour. */
function luminance(colour: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Each colour that lies on another one, and the contrast the pair needs. */
const CONTRAST_PAIRS: Array<[ThemeColour, ThemeColour, number]> = [
  ["text", "node", MIN_TEXT_CONTRAST],
  ["link", "background", MIN_LINE_CONTRAST],
  ["ink", "background", MIN_TEXT_CONTRAST],
  ["selected", "background", MIN_LINE_CONTRAST],
  ["requires", "background", MIN_LINE_CONTRAST],
  ["unlocks", "background", MIN_LINE_CONTRAST],
];

/**
 * The colours a theme paints with: those of its pre-made theme, with the
 * replaced ones on top. The `device` preset ignores replaced colours, because
 * a fixed colour cannot fit both the light and the dark look.
 */
export function palette(theme: ThemeDTO): PaletteDTO {
  if (theme.preset === "device") return { colours: null, lowContrast: [] };
  const colours: Record<ThemeColour, string> = { ...THEMES[theme.preset] };
  for (const colour of THEME_COLOURS) colours[colour] = theme[colour] ?? colours[colour];
  return {
    colours,
    lowContrast: CONTRAST_PAIRS.filter(
      ([over, under, least]) => contrast(colours[over], colours[under]) < least,
    ).map(([over, under]) => [over, under]),
  };
}

type ThemeLook = Pick<ThemeDTO, "preset" | ThemeColour>;

/** Equal for two themes that paint the same. The `device` preset ignores replaced colours. */
function lookKey(theme: ThemeLook): string {
  if (theme.preset === "device") return theme.preset;
  return [theme.preset, ...THEME_COLOURS.map((colour) => theme[colour]?.toLowerCase())].join();
}

/** Which pre-made or saved theme the colours in use match, and whether unsaved colours exist. */
export function themeChoices({ theme, themes }: LibraryDTO): ThemeChoicesDTO {
  const key = lookKey(theme);
  const preset = key === theme.preset ? theme.preset : null;
  const { [UNSAVED_THEME_ID]: kept, ...named } = themes;
  let matched = preset !== null;
  const saved = Object.entries(named)
    .toSorted(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([id, { name, ...look }]) => {
      const current = !matched && lookKey(look) === key;
      matched ||= current;
      return { id, name, current };
    });
  return { preset, saved, unsaved: matched ? (kept ? "kept" : null) : "current" };
}

/** Keeps the colours in use as the one unsaved theme, when they match no pre-made and no saved theme. */
function keepUnsaved(w: StoreWriterProtocol, library: LibraryDTO): void {
  if (themeChoices(library).unsaved !== "current") return;
  const { grid: _, ...look } = library.theme;
  w.put(["themes", UNSAVED_THEME_ID], { name: "", ...look });
}

/** A theme replaces the one before it whole: a colour it does not name goes back to its preset. */
function writeTheme(
  w: StoreWriterProtocol,
  theme: Partial<ThemeDTO> & Pick<ThemeDTO, "preset">,
): void {
  w.put(["theme", "preset"], theme.preset);
  if (theme.grid !== undefined) w.put(["theme", "grid"], theme.grid);
  for (const colour of THEME_COLOURS) w.remove(["theme", colour]);
  for (const colour of THEME_COLOURS) {
    const value = theme[colour];
    if (value !== undefined) w.put(["theme", colour], value);
  }
}

export class LibraryService implements LibraryServiceProtocol {
  readonly #store: () => LibraryStoreProtocol;

  constructor(store: () => LibraryStoreProtocol) {
    this.#store = store;
  }

  addCategory(name: string): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) =>
      w.put(["categories", id], { name, pinned: false, nodes: {}, edges: {} }),
    );
    return id;
  }

  renameCategory(id: Id, name: string): void {
    this.#store().batch((w) => w.put(["categories", id, "name"], name));
  }

  setPinned(id: Id, pinned: boolean): void {
    this.#store().batch((w) => w.put(["categories", id, "pinned"], pinned));
  }

  deleteCategory(id: Id): void {
    this.#store().batch((w) => w.remove(["categories", id]));
  }

  addNode(categoryId: Id, at: { x: number; y: number }): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) =>
      w.put(["categories", categoryId, "nodes", id], {
        name: "New node",
        description: "",
        ...at,
        labels: {},
      }),
    );
    return id;
  }

  addReference(categoryId: Id, original: NodeRefDTO, at: { x: number; y: number }): Id {
    const { categoryId: fromId, nodeId } = original;
    const { categories } = this.#store().read();
    if (!Object.hasOwn(categories, categoryId))
      throw new ConflictError("The category of this reference is gone.");
    const node = nodeAt(categories, fromId, nodeId);
    if (!node || "ref" in node || fromId === categoryId) {
      throw new ConflictError("A reference needs a node of another category.");
    }
    const id = crypto.randomUUID();
    this.#store().batch((w) =>
      w.put(["categories", categoryId, "nodes", id], {
        ...at,
        ref: { categoryId: fromId, nodeId },
      }),
    );
    return id;
  }

  mergeNodes(original: NodeRefDTO, duplicate: NodeRefDTO): void {
    const store = this.#store();
    const { categories } = store.read();
    const kept = nodeAt(categories, original.categoryId, original.nodeId);
    const merged = nodeAt(categories, duplicate.categoryId, duplicate.nodeId);
    const home = kept && categories[original.categoryId];
    const from = merged && categories[duplicate.categoryId];
    if (
      !home ||
      !from ||
      "ref" in kept ||
      "ref" in merged ||
      original.categoryId === duplicate.categoryId
    ) {
      throw new ConflictError("A merge needs two nodes of different categories.");
    }
    const ends = Object.entries(from.edges).filter(([, edge]) => edge.target === duplicate.nodeId);
    if (ends.some(([, edge]) => Object.hasOwn(from.nodes, edge.source))) {
      throw new ConflictError(
        "A reference cannot have prerequisites. Remove the prerequisites of the duplicate, or merge the other way round.",
      );
    }
    const ref = { categoryId: original.categoryId, nodeId: original.nodeId };
    const isCopy = (node: NodeDTO | ReferenceDTO): node is ReferenceDTO =>
      "ref" in node &&
      node.ref.categoryId === duplicate.categoryId &&
      node.ref.nodeId === duplicate.nodeId;
    const path = ["categories", original.categoryId, "nodes", original.nodeId] as const;
    const duplicatePath = ["categories", duplicate.categoryId, "nodes", duplicate.nodeId] as const;
    store.batch((w) => {
      if (merged.description !== "" && merged.description !== kept.description) {
        const both = [kept.description, merged.description].filter(Boolean).join("\n\n");
        w.put([...path, "description"], both);
      }
      for (const labelId of Object.keys(merged.labels)) w.put([...path, "labels", labelId], true);
      // The duplicate keeps its own data under the reference, so two merges in opposite directions lose nothing.
      w.put([...duplicatePath, "ref"], ref);
      // A hidden link that ends on the duplicate would end on a reference when its node arrives.
      for (const [id] of ends) w.remove(["categories", duplicate.categoryId, "edges", id]);

      for (const [categoryId, category] of Object.entries(categories)) {
        if (categoryId === original.categoryId) continue;
        for (const [nodeId, node] of Object.entries(category.nodes)) {
          if (isCopy(node)) w.put(["categories", categoryId, "nodes", nodeId, "ref"], ref);
        }
      }

      // A reference cannot name a node of its own category: the original takes its place.
      const links = Object.values(home.edges);
      for (const [nodeId, node] of Object.entries(home.nodes)) {
        if (!isCopy(node)) continue;
        w.remove(["categories", original.categoryId, "nodes", nodeId]);
        for (const [id, { source, target }] of Object.entries(home.edges)) {
          if (source !== nodeId && target !== nodeId) continue;
          w.remove(["categories", original.categoryId, "edges", id]);
          const loops =
            target === original.nodeId || wouldCreateCycle(links, original.nodeId, target);
          if (source !== nodeId || loops) continue;
          const link = { source: original.nodeId, target };
          w.put(["categories", original.categoryId, "edges", edgeId(link.source, target)], link);
          links.push(link);
        }
      }
    });
  }

  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void {
    const path = ["categories", categoryId, "nodes", nodeId] as const;
    const renames = data.name !== undefined || data.description !== undefined;
    if (renames && this.#isReference(categoryId, nodeId)) {
      throw new ConflictError(
        "A reference has no name or description of its own. Change the original.",
      );
    }
    this.#store().batch((w) => {
      for (const field of ["name", "description"] as const) {
        const value = data[field];
        if (value !== undefined) w.put([...path, field], value);
      }
      for (const field of ["x", "y"] as const) {
        const value = data[field];
        if (value !== undefined) w.put([...path, field], value);
      }
    });
  }

  deleteNode(categoryId: Id, nodeId: Id): void {
    const store = this.#store();
    const edges = Object.entries(store.read().categories[categoryId]?.edges ?? {});
    store.batch((w) => {
      w.remove(["categories", categoryId, "nodes", nodeId]);
      for (const [id, edge] of edges) {
        if (edge.source === nodeId || edge.target === nodeId) {
          w.remove(["categories", categoryId, "edges", id]);
        }
      }
    });
  }

  canConnect(categoryId: Id, source: Id, target: Id): boolean {
    return this.#linkRefusal(categoryId, source, target) === null;
  }

  connect(categoryId: Id, source: Id, target: Id): void {
    const refusal = this.#linkRefusal(categoryId, source, target);
    if (refusal !== null) throw new ConflictError(refusal);
    this.#store().batch((w) =>
      w.put(["categories", categoryId, "edges", edgeId(source, target)], { source, target }),
    );
  }

  disconnect(categoryId: Id, id: Id): void {
    this.#store().batch((w) => w.remove(["categories", categoryId, "edges", id]));
  }

  arrangeNodes(categoryId: Id, area: AreaDTO): void {
    const category = this.#category(categoryId);
    if (!category) return;
    this.#store().batch((w) => {
      for (const [nodeId, at] of Object.entries(arrange(category, area))) {
        w.put(["categories", categoryId, "nodes", nodeId, "x"], at.x);
        w.put(["categories", categoryId, "nodes", nodeId, "y"], at.y);
      }
    });
  }

  addLabel(data: LabelDTO): Id {
    const id = crypto.randomUUID();
    this.#store().batch((w) => w.put(["labels", id], { ...data }));
    return id;
  }

  updateLabel(id: Id, data: UpdateLabelDict): void {
    this.#store().batch((w) => {
      for (const field of ["name", "sign", "colour"] as const) {
        const value = data[field];
        if (value !== undefined) w.put(["labels", id, field], value);
      }
    });
  }

  deleteLabel(id: Id): void {
    const store = this.#store();
    const categories = Object.entries(store.read().categories);
    store.batch((w) => {
      w.remove(["labels", id]);
      for (const [categoryId, category] of categories) {
        for (const [nodeId, node] of Object.entries(category.nodes)) {
          if (!("ref" in node) && node.labels[id]) {
            w.remove(["categories", categoryId, "nodes", nodeId, "labels", id]);
          }
        }
      }
    });
  }

  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void {
    if (this.#isReference(categoryId, nodeId)) {
      throw new ConflictError("A reference has no labels of its own. Change the original.");
    }
    const path = ["categories", categoryId, "nodes", nodeId, "labels", labelId] as const;
    this.#store().batch((w) => (on ? w.put(path, true) : w.remove(path)));
  }

  origin(categoryId: Id, nodeId: Id): OriginDTO | null {
    return origin(this.#store().read(), categoryId, nodeId);
  }

  nextSteps(categoryId: Id, labelId: Id): NextStepsDTO {
    return nextSteps(this.#store().read(), categoryId, labelId);
  }

  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO {
    const category = this.#category(categoryId);
    return category ? neighbours(category, nodeId) : { requires: [], unlocks: [] };
  }

  search(query: string): SearchResultDTO {
    return search(this.#store().read(), query);
  }

  setThemePreset(preset: ThemePreset): void {
    const store = this.#store();
    store.batch((w) => {
      keepUnsaved(w, store.read());
      writeTheme(w, { preset });
    });
  }

  setSavedTheme(id: Id): void {
    this.#takeTheme(id, true);
  }

  restoreUnsavedTheme(): void {
    // Unsaved colours in use are newer than the kept ones, so they stay.
    if (this.themeChoices().unsaved !== "kept") return;
    this.#takeTheme(UNSAVED_THEME_ID, false);
  }

  #takeTheme(id: Id, keep: boolean): void {
    const store = this.#store();
    const library = store.read();
    const saved = library.themes[id];
    if (!saved) return;
    const { name: _, ...look } = saved;
    store.batch((w) => {
      if (keep) keepUnsaved(w, library);
      writeTheme(w, look);
    });
  }

  saveTheme(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    const store = this.#store();
    const { theme, themes } = store.read();
    const { grid: _, ...look } = theme;
    const id =
      Object.keys(themes).find(
        (key) => key !== UNSAVED_THEME_ID && themes[key]?.name === trimmed,
      ) ?? crypto.randomUUID();
    store.batch((w) => {
      w.put(["themes", id], { name: trimmed, ...look });
      w.remove(["themes", UNSAVED_THEME_ID]);
    });
  }

  deleteTheme(id: Id): void {
    this.#store().batch((w) => w.remove(["themes", id]));
  }

  themeChoices(): ThemeChoicesDTO {
    return themeChoices(this.#store().read());
  }

  setThemeColour(colour: ThemeColour, value: string | null): void {
    this.#store().batch((w) => {
      if (value === null) w.remove(["theme", colour]);
      else w.put(["theme", colour], value);
    });
  }

  setGrid(on: boolean): void {
    this.#store().batch((w) => w.put(["theme", "grid"], on));
  }

  palette(): PaletteDTO {
    return palette(this.#store().read().theme);
  }

  board(): BoardCategoryDTO[] {
    return boardLayout(
      Object.entries(this.#store().read().categories).filter(([, category]) => category.pinned),
    );
  }

  #category(id: Id): CategoryDTO | undefined {
    const category = this.#store().read().categories[id];
    return category && withoutLooseLinks(category);
  }

  #isReference(categoryId: Id, nodeId: Id): boolean {
    const node = nodeAt(this.#store().read().categories, categoryId, nodeId);
    return node !== undefined && "ref" in node;
  }

  /** Why a link from `source` to `target` is refused, or null when it is allowed. */
  #linkRefusal(categoryId: Id, source: Id, target: Id): string | null {
    const category = this.#store().read().categories[categoryId];
    if (!category) return "The category of this link is gone.";
    if (this.#isReference(categoryId, target)) {
      return "A reference cannot have prerequisites. Add them to the original.";
    }
    // Stored links, hidden ones too: their missing node can still arrive.
    if (wouldCreateCycle(Object.values(category.edges), source, target)) {
      return "This link would make a loop of prerequisites.";
    }
    return null;
  }
}

type ListEdit = (libraries: LibraryRefDTO[]) => LibraryRefDTO[];

export class WorkspaceService implements WorkspaceServiceProtocol {
  readonly #index: LibraryIndexProtocol;
  readonly #stores: LibraryStoresProtocol;
  readonly #files: FilePortProtocol;
  readonly #listeners = new Set<() => void>();
  #libraries: LibraryRefDTO[];
  #currentId: Id;
  #store: LibraryStoreProtocol;
  #unsubscribe: () => void;
  #share: ShareDTO | null = null;
  #state: WorkspaceDTO | null = null;
  /** The name the open library's content had when `#changed` last ran. */
  #seenName: string | null = null;

  constructor(index: LibraryIndexProtocol, stores: LibraryStoresProtocol, files: FilePortProtocol) {
    this.#index = index;
    this.#stores = stores;
    this.#files = files;
    this.#libraries = index.libraries();
    const savedId = index.currentId();
    const current = this.#libraries.find((ref) => ref.id === savedId) ?? this.#libraries[0];
    [this.#currentId, this.#store] = current
      ? this.#open(current.id)
      : this.#create(DEFAULT_LIBRARY_NAME);
    index.saveCurrentId(this.#currentId);
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
    index.subscribe(() => this.#reload());
    this.#changed();
  }

  /** The store of the open library. */
  store(): LibraryStoreProtocol {
    return this.#store;
  }

  state(): WorkspaceDTO {
    if (!this.#state) {
      const library = withoutLooseLinksIn(this.#store.read());
      // The list holds a name another tab gave, which this tab's content may not hold yet.
      const listed = this.#libraries.find((ref) => ref.id === this.#currentId);
      this.#state = {
        libraries: this.#libraries,
        currentId: this.#currentId,
        library: { ...library, meta: { ...library.meta, name: listed?.name || library.meta.name } },
        share: this.#share,
      };
    }
    return this.#state;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  createLibrary(name: string): void {
    this.#switch(this.#create(name));
  }

  openLibrary(id: Id): void {
    this.#refresh();
    if (id === this.#currentId || !this.#libraries.some((ref) => ref.id === id)) return;
    this.#switch(this.#open(id));
  }

  renameLibrary(name: string): void {
    this.#seenName = null;
    this.#store.batch((w) => w.put(["meta", "name"], name));
  }

  async deleteLibrary(id: Id): Promise<void> {
    // Another tab can delete it while the person is still being asked.
    this.#refresh();
    if (!this.#libraries.some((ref) => ref.id === id)) return;
    this.#edit((libraries) => libraries.filter((ref) => ref.id !== id));
    if (id === this.#currentId) {
      const next = this.#libraries[0];
      this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
    } else {
      this.#changed();
    }
    await this.#stores.destroy(id);
  }

  share(): void {
    this.#connect({
      lib: this.#currentId,
      room: crypto.randomUUID(),
      key: crypto.randomUUID(),
    });
  }

  stopSharing(): void {
    this.#store.stopSharing();
    this.#share = null;
    this.#changed();
  }

  join(ticket: ShareTicketDTO): void {
    this.#add({ id: ticket.lib, name: JOINED_LIBRARY_NAME });
    if (ticket.lib !== this.#currentId) this.#switch(this.#open(ticket.lib));
    this.#connect(ticket);
  }

  exportLibrary(): void {
    const { meta, ...content } = this.state().library;
    this.#download(meta.name, content);
  }

  exportCategory(categoryId: Id): void {
    const { categories, labels } = this.state().library;
    const category = categories[categoryId];
    if (!category) return;
    // The theme belongs to the library, so a file of one category must not carry it into another library.
    this.#download(category.name, { categories: { [categoryId]: category }, labels });
  }

  importFile(text: string): void {
    const file = this.#files.parse(text);
    const { theme } = file;
    this.#store.batch((w) => {
      if (theme) writeTheme(w, theme);
      for (const [id, saved] of Object.entries(file.themes ?? {})) w.put(["themes", id], saved);
      for (const [id, category] of Object.entries(file.categories))
        w.put(["categories", id], category);
      for (const [id, label] of Object.entries(file.labels)) w.put(["labels", id], label);
    });
  }

  #download(name: string, content: Omit<LibraryFileDTO, "version">): void {
    const slug = name.trim().replaceAll(/[^\p{L}\p{N}]+/gu, "-") || "library";
    this.#files.download(`${slug}.technologia.json`, { version: FILE_VERSION, ...content });
  }

  #create(name: string): [Id, LibraryStoreProtocol] {
    const id = crypto.randomUUID();
    this.#add({ id, name });
    const opened = this.#open(id);
    opened[1].batch((w) => w.put(["meta", "name"], name));
    return opened;
  }

  #open(id: Id): [Id, LibraryStoreProtocol] {
    return [id, this.#stores.open(id)];
  }

  /** Closes the open library and makes `opened` the open one. */
  #switch(opened: [Id, LibraryStoreProtocol]): void {
    this.#unsubscribe();
    this.#store.close();
    this.#share = null;
    this.#seenName = null;
    [this.#currentId, this.#store] = opened;
    this.#index.saveCurrentId(this.#currentId);
    this.#unsubscribe = this.#store.subscribe(() => this.#updated());
    this.#changed();
  }

  #connect(ticket: ShareTicketDTO): void {
    this.#store.stopSharing();
    this.#share = { ticket, peers: 0 };
    this.#store.share(ticket.room, ticket.key, (peers) => {
      this.#share = { ticket, peers };
      this.#changed();
    });
    this.#changed();
  }

  /**
   * Removes what two peers can combine into a state the rules forbid, then
   * reports the change: the links that close a loop, the links that end on a
   * reference, and one reference of each ring of references. Imported files
   * can break the same rules. The loop check leaves out the links that miss a
   * node and the links into a reference, so a hidden or forbidden link removes
   * no other link. A link into a node that a ring gives back stays.
   */
  #updated(): void {
    const { categories } = this.#store.read();
    const rings = referenceRings(categories);
    const removals: StorePath[] = [
      ...Object.entries(categories).flatMap(([categoryId, category]) => {
        const restored = new Set(
          rings.filter((path) => path[1] === categoryId).map((path) => String(path[3])),
        );
        const forbidden = linksIntoReferences(category, restored);
        const forbiddenIds = new Set(forbidden);
        const { edges } = withoutLooseLinks(category);
        const allowed = Object.fromEntries(
          Object.entries(edges).filter(([id]) => !forbiddenIds.has(id)),
        );
        return [...new Set([...loopingEdges(allowed), ...forbidden])].map(
          (id) => ["categories", categoryId, "edges", id] as const,
        );
      }),
      ...rings,
    ];
    if (removals.length > 0) {
      this.#store.batch((w) => {
        for (const path of removals) w.remove(path);
      });
    }
    this.#changed();
  }

  /** Takes the list from the store. Every decision about the list starts from this. */
  #refresh(): void {
    this.#libraries = this.#index.libraries();
  }

  /**
   * Takes the list another tab saved. When that tab deleted the open library,
   * opens another one, as a delete in this tab does.
   */
  #reload(): void {
    this.#refresh();
    if (this.#libraries.some((ref) => ref.id === this.#currentId)) {
      this.#notify();
      return;
    }
    const next = this.#libraries[0];
    this.#switch(next ? this.#open(next.id) : this.#create(DEFAULT_LIBRARY_NAME));
  }

  /** Applies `edit` to the list from the store and saves the result. */
  #edit(edit: ListEdit): void {
    const edited = edit(this.#index.libraries());
    this.#index.saveLibraries(edited);
    this.#libraries = edited;
  }

  #add(added: LibraryRefDTO): void {
    this.#edit((libraries) =>
      libraries.some((ref) => ref.id === added.id) ? libraries : [...libraries, added],
    );
  }

  /**
   * Copies the library's own name into the list of libraries, then notifies.
   * Copies only a name that changed in the content, so a name from another tab
   * that this tab's content has not received stays in the list.
   */
  #changed(): void {
    const name = this.#store.read().meta.name;
    const renamed = name !== this.#seenName;
    this.#seenName = name;
    const id = this.#currentId;
    const listed = this.#libraries.find((ref) => ref.id === id);
    if (renamed && name && listed && listed.name !== name) {
      this.#edit((libraries) => libraries.map((ref) => (ref.id === id ? { ...ref, name } : ref)));
    }
    this.#notify();
  }

  #notify(): void {
    this.#state = null;
    for (const listener of this.#listeners) listener();
  }
}
