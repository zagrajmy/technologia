import type { Id } from "../pacts/common";
import type {
  CategoryDTO,
  CategoryHitDTO,
  ContentDTO,
  EdgeDTO,
  HighlightDTO,
  HighlightsDTO,
  LibraryDTO,
  MergedDTO,
  NodeDTO,
  NeighboursDTO,
  NodeHitDTO,
  NodeRefDTO,
  OriginDTO,
  ReferenceDTO,
  SearchResultDTO,
  StoreWriterProtocol,
  TextDTO,
} from "../pacts/library";

import { LINK_OFFER_GAP, NODE_HEIGHT, NODE_WIDTH } from "../specs";

export const placeKey = ({ categoryId, nodeId }: NodeRefDTO) =>
  JSON.stringify([categoryId, nodeId]);

export function addSuccessor(successors: Map<Id, Id[]>, { source, target }: EdgeDTO): void {
  const targets = successors.get(source);
  if (targets) targets.push(target);
  else successors.set(source, [target]);
}

export function leadsTo(successors: Map<Id, Id[]>, from: Id, to: Id): boolean {
  const seen = new Set<Id>();
  const queue = [from];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    const next = successors.get(node);
    if (next) queue.push(...next);
  }
  return false;
}

/** True when `target` already leads to `source`, so the new edge would close a loop. */
export function wouldCreateCycle(edges: Iterable<EdgeDTO>, source: Id, target: Id): boolean {
  const successors = new Map<Id, Id[]>();
  for (const edge of edges) addSuccessor(successors, edge);
  return leadsTo(successors, target, source);
}

export const edgeId = (source: Id, target: Id) => `${source}>${target}`;

/**
 * The link to offer when `nodeId` is dropped at `at`: from the nearest node
 * within reach, the upper one first. Null when that link exists or would
 * close a loop.
 */
export function nearLink(
  category: CategoryDTO,
  nodeId: Id,
  at: { x: number; y: number },
): EdgeDTO | null {
  let nearest: { id: Id; y: number } | null = null;
  let nearestGap = LINK_OFFER_GAP;
  for (const [id, node] of Object.entries(category.nodes)) {
    if (id === nodeId) continue;
    const gap = Math.hypot(
      Math.max(0, Math.abs(node.x - at.x) - NODE_WIDTH),
      Math.max(0, Math.abs(node.y - at.y) - NODE_HEIGHT),
    );
    if (gap <= nearestGap) {
      nearest = { id, y: node.y };
      nearestGap = gap;
    }
  }
  if (!nearest) return null;
  const [source, target] = nearest.y < at.y ? [nearest.id, nodeId] : [nodeId, nearest.id];
  return edgeId(source, target) in category.edges ||
    wouldCreateCycle(Object.values(category.edges), source, target)
    ? null
    : { source, target };
}

/**
 * What the link rules read of a category. A node that a repair restores is here
 * without its `ref`, and with no name, description or labels.
 */
export interface LinkedCategory {
  nodes: Record<Id, Pick<ReferenceDTO, "x" | "y"> | ReferenceDTO>;
  edges: Record<Id, EdgeDTO>;
}

/**
 * `category` without the links that miss a node. A peer can receive a link
 * before its node, and cannot tell that from a link to a deleted node, so
 * such a link stays in the store and every reader leaves it out.
 */
// shortcut: a link to a deleted node stays in the store forever, and the loop check
// still counts the link; clean it up if people report a refused link or stored
// libraries grow from them. A text that a peer adds while its category is deleted
// stays too (see `withoutLooseItems`).
export function withoutLooseLinks<Category extends LinkedCategory>(category: Category): Category {
  const { nodes } = category;
  const edges = Object.fromEntries(
    Object.entries(category.edges).filter(
      ([, edge]) => Object.hasOwn(nodes, edge.source) && Object.hasOwn(nodes, edge.target),
    ),
  );
  return { ...category, edges };
}

/**
 * `library` as every reader takes it: without the links that miss a node and
 * the texts that miss their category. A peer can add a text to a category
 * while another peer deletes the category, and the text then stays in the store.
 */
export function withoutLooseItems(library: LibraryDTO): LibraryDTO {
  const categories = Object.fromEntries(
    Object.entries(library.categories).map(([id, category]) => [id, withoutLooseLinks(category)]),
  );
  const texts = Object.fromEntries(
    Object.entries(library.texts).filter(([, text]) =>
      Object.hasOwn(library.categories, text.categoryId),
    ),
  );
  return { ...library, categories, texts };
}

/** Ids come from files and peers, so a name like "constructor" must not reach a built-in property. */
// Index signatures, not `Record`: through `Record`, TypeScript 7 with several checkers can infer `Node` as `unknown`.
export function nodeAt<Node>(
  categories: { [id: Id]: { nodes: { [id: Id]: Node } } },
  categoryId: Id,
  nodeId: Id,
): Node | undefined {
  const category = Object.hasOwn(categories, categoryId) ? categories[categoryId] : undefined;
  return category && Object.hasOwn(category.nodes, nodeId) ? category.nodes[nodeId] : undefined;
}

const chainEnds = new WeakMap<LibraryDTO["categories"], Map<string, OriginDTO | null>>();

/**
 * The node at the end of the references that start at a node: that node itself
 * when it is no reference. Null for a ring and for a lost original.
 * Every reference on one walk has the same end, kept as long as `categories`
 * lives, so `categories` must not change after its first walk.
 */
function chain(categories: LibraryDTO["categories"], categoryId: Id, nodeId: Id): OriginDTO | null {
  const ends = chainEnds.get(categories) ?? new Map<string, OriginDTO | null>();
  chainEnds.set(categories, ends);
  const walked: string[] = [];
  let at: NodeRefDTO = { categoryId, nodeId };
  let end: OriginDTO | null = null;
  for (;;) {
    const node = nodeAt(categories, at.categoryId, at.nodeId);
    if (!node) break;
    if (!("ref" in node)) {
      end = { categoryId: at.categoryId, nodeId: at.nodeId, node };
      break;
    }
    const key = placeKey(at);
    const known = ends.get(key);
    if (known !== undefined) {
      end = known;
      break;
    }
    // Null until the walk ends, so a ring that comes back here ends as null.
    ends.set(key, null);
    walked.push(key);
    at = node.ref;
  }
  for (const key of walked) ends.set(key, end);
  return end;
}

/** The texts of one category, by id. */
export const textsOf = (texts: LibraryDTO["texts"], categoryId: Id): Record<Id, TextDTO> =>
  Object.fromEntries(Object.entries(texts).filter(([, text]) => text.categoryId === categoryId));

/** The texts of every category that has one, found in one pass. */
export function textsByCategory(texts: LibraryDTO["texts"]): Map<Id, TextDTO[]> {
  const groups = new Map<Id, TextDTO[]>();
  for (const text of Object.values(texts)) {
    const group = groups.get(text.categoryId);
    if (group) group.push(text);
    else groups.set(text.categoryId, [text]);
  }
  return groups;
}

/**
 * The node whose name and labels a node shows. Merges on two peers can point
 * a reference at a reference, so the walk follows references until it reaches
 * a node. A ring, a lost original and an original in the category of the
 * reference show nothing.
 */
export function origin(
  library: Pick<LibraryDTO, "categories">,
  categoryId: Id,
  nodeId: Id,
): OriginDTO | null {
  const end = chain(library.categories, categoryId, nodeId);
  return end && !leadsBackIntoOwnCategory(end, categoryId, nodeId) ? end : null;
}

/** True when a reference at a node ends in the category of that node, on another node. */
function leadsBackIntoOwnCategory(end: OriginDTO, categoryId: Id, nodeId: Id): boolean {
  return end.categoryId === categoryId && end.nodeId !== nodeId;
}

const bare = (paragraph: string) => paragraph.replace(/^\n|\n$/g, "");

/**
 * `description` plus each paragraph of `added` that neither it nor `taken` holds.
 * Repeats inside `added` stay. A line break around a paragraph does not count:
 * the description box saves a stray one as typed.
 */
export function joinParagraphs(description: string, added: string, ...taken: string[]): string {
  const known = new Set([...taken, description].flatMap((held) => held.split("\n\n").map(bare)));
  const late = added.split("\n\n").filter((part) => bare(part) !== "" && !known.has(bare(part)));
  return [description, ...late].filter(Boolean).join("\n\n");
}

const NOTHING: ContentDTO = { description: "", labels: {} };

/** `content` plus the paragraphs and labels of a merged node that its merge did not carry. */
function withLate(content: ContentDTO, { description, labels, carried }: MergedDTO): ContentDTO {
  if (!carried) return content;
  const added = Object.entries(labels).filter(([id]) => !Object.hasOwn(carried.labels, id));
  return {
    description: joinParagraphs(content.description, description, carried.description),
    labels: { ...content.labels, ...Object.fromEntries(added) },
  };
}

/** The count of references from `node` to the node at the end. Call only for a chain that ends. */
function hops(categories: LibraryDTO["categories"], node: ReferenceDTO): number {
  let count = 1;
  let next = nodeAt(categories, node.ref.categoryId, node.ref.nodeId);
  while (next && "ref" in next) {
    count += 1;
    next = nodeAt(categories, next.ref.categoryId, next.ref.nodeId);
  }
  return count;
}

const mergedViews = new WeakMap<LibraryDTO, LibraryDTO>();

/**
 * The view that readers take. Merges on two peers can point a reference at a
 * reference: the view points it at the node at the end, and shows on that node
 * what no merge carried. Derived, never written: a repair would overwrite the
 * keys that the merge wrote, and undo could not take the merge back.
 * A ring, a lost original and a chain into its own category stay as stored.
 */
export function withMerges(library: LibraryDTO): LibraryDTO {
  const held = mergedViews.get(library);
  if (held) return held;
  const categories = Object.fromEntries(
    Object.entries(library.categories).map(([id, category]) => [
      id,
      { ...category, nodes: { ...category.nodes } },
    ]),
  );
  // What each original is owed, by its place.
  const late = new Map<string, { original: NodeDTO; owed: Array<[number, MergedDTO]> }>();
  for (const [categoryId, category] of Object.entries(categories)) {
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      if (!("ref" in node)) continue;
      const end = chain(library.categories, categoryId, nodeId);
      if (!end || leadsBackIntoOwnCategory(end, categoryId, nodeId)) continue;
      const ref = { categoryId: end.categoryId, nodeId: end.nodeId };
      category.nodes[nodeId] = { ...node, ref };
      const merged = Object.hasOwn(library.merged, categoryId) ? library.merged[categoryId] : null;
      const missed = merged && Object.hasOwn(merged, nodeId) ? merged[nodeId] : null;
      if (!missed) continue;
      const entry = late.get(placeKey(ref)) ?? { original: end.node, owed: [] };
      late.set(placeKey(ref), entry);
      entry.owed.push([hops(library.categories, node), missed]);
    }
  }
  for (const [categoryId, category] of Object.entries(categories)) {
    for (const nodeId of Object.keys(category.nodes)) {
      const entry = late.get(placeKey({ categoryId, nodeId }));
      if (!entry) continue;
      // The node merged straight into the original comes first, as when one person merges a line.
      entry.owed.sort(([a], [b]) => a - b);
      let content: ContentDTO = entry.original;
      for (const [, missed] of entry.owed) content = withLate(content, missed);
      category.nodes[nodeId] = { ...entry.original, ...content };
    }
  }
  const view = { ...library, categories };
  mergedViews.set(library, view);
  return view;
}

/**
 * Stores on the node `at` what the view adds to it, and marks it carried.
 * Without this, content that a person removes would come back from the view.
 */
export function settleMerges(w: StoreWriterProtocol, library: LibraryDTO, at: NodeRefDTO): void {
  const { categories } = withMerges(library);
  const original = nodeAt(categories, at.categoryId, at.nodeId);
  if (!original || "ref" in original) return;
  let owed = false;
  for (const [categoryId, nodes] of Object.entries(library.merged)) {
    for (const [nodeId, { description, labels, carried }] of Object.entries(nodes)) {
      const node = nodeAt(categories, categoryId, nodeId);
      if (!node || !("ref" in node)) continue;
      if (node.ref.categoryId !== at.categoryId || node.ref.nodeId !== at.nodeId) continue;
      const late = withLate(NOTHING, { description, labels, carried });
      if (late.description === "" && Object.keys(late.labels).length === 0) continue;
      owed = true;
      w.put(["categories", categoryId, "nodes", nodeId, "carried"], { description, labels });
    }
  }
  if (!owed) return;
  const path = ["categories", at.categoryId, "nodes", at.nodeId] as const;
  w.put([...path, "description"], original.description);
  for (const labelId of Object.keys(original.labels)) w.put([...path, "labels", labelId], true);
}

/**
 * Call before removing the nodes that are `gone`. Settles each original that a
 * going reference reaches, and repoints every reference that names a going one.
 */
export function detachReferences(
  w: StoreWriterProtocol,
  library: LibraryDTO,
  gone: (at: NodeRefDTO) => boolean,
): void {
  const view = withMerges(library);
  for (const [categoryId, category] of Object.entries(library.categories)) {
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      const seen = nodeAt(view.categories, categoryId, nodeId);
      if (!("ref" in node) || !seen || !("ref" in seen)) continue;
      const { ref } = seen;
      if (gone({ categoryId, nodeId })) {
        settleMerges(w, library, ref);
        continue;
      }
      const next = nodeAt(library.categories, node.ref.categoryId, node.ref.nodeId);
      if (next && "ref" in next && gone(node.ref)) {
        w.put(["categories", categoryId, "nodes", nodeId, "ref"], ref);
      }
    }
  }
}

/** A reference carries the labels of its original. */
const carries = (library: LibraryDTO, categoryId: Id, nodeId: Id, labelId: Id) =>
  origin(library, categoryId, nodeId)?.node.labels[labelId] === true;

/** What a node requires and what it unlocks. Nothing for no node. */
export function neighbours(category: CategoryDTO, nodeId: Id | null): NeighboursDTO {
  const edges = Object.values(category.edges);
  return {
    requires: edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source),
    unlocks: edges.filter((edge) => edge.source === nodeId).map((edge) => edge.target),
  };
}

export function highlights(
  library: LibraryDTO,
  categoryId: Id,
  labelId: Id | null,
  selectedNodeId: Id | null,
): HighlightsDTO {
  const found = library.categories[categoryId];
  if (!found) return { nodes: {}, edges: {} };
  const category = withoutLooseLinks(found);

  const { requires, unlocks } = neighbours(category, selectedNodeId);
  const requiring = new Set(requires);
  const unlocking = new Set(unlocks);
  const relation = (id: Id): HighlightDTO["relation"] =>
    unlocking.has(id) ? "unlocks" : requiring.has(id) ? "requires" : null;

  // Null when no label is chosen. Both ends of a link are nodes, as the loose links are gone.
  const carriers =
    labelId === null
      ? null
      : new Set(
          Object.keys(category.nodes).filter((id) => carries(library, categoryId, id, labelId)),
        );
  const nextNodes = new Set<Id>();
  const nextEdges = new Set<Id>();
  for (const [id, { source, target }] of Object.entries(category.edges)) {
    if (carriers?.has(source) && !carriers.has(target)) {
      nextNodes.add(target);
      nextEdges.add(id);
    }
  }
  const nodeStep = (id: Id): HighlightDTO["step"] =>
    !carriers || carriers.has(id) ? null : nextNodes.has(id) ? "next" : "dim";
  const edgeStep = (id: Id): HighlightDTO["step"] =>
    !carriers ? null : nextEdges.has(id) ? "next" : "dim";
  const edgeRelation = (source: Id, target: Id) =>
    source === selectedNodeId
      ? relation(target)
      : target === selectedNodeId
        ? relation(source)
        : null;

  return {
    nodes: Object.fromEntries(
      Object.keys(category.nodes).map((id) => [id, { step: nodeStep(id), relation: relation(id) }]),
    ),
    edges: Object.fromEntries(
      Object.entries(category.edges).map(([id, { source, target }]) => [
        id,
        { step: edgeStep(id), relation: edgeRelation(source, target) },
      ]),
    ),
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
