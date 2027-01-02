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

/** True for a merged node that no reader shows: a merge hid it, or a person removed it. */
export function isHidden(merged: LibraryDTO["merged"], categoryId: Id, nodeId: Id): boolean {
  const held = mergedAt(merged, categoryId, nodeId);
  return Boolean(held?.hidden || held?.removed);
}

/** `category` without its hidden merged nodes. Its links stay as stored. */
export function withoutHiddenNodes(
  { merged }: Pick<LibraryDTO, "merged">,
  categoryId: Id,
  category: CategoryDTO,
): CategoryDTO {
  const nodes = Object.fromEntries(
    Object.entries(category.nodes).filter(([nodeId]) => !isHidden(merged, categoryId, nodeId)),
  );
  return { ...category, nodes };
}

/**
 * `library` as every reader takes it: without the hidden merged nodes, the
 * links that miss a node and the texts that miss their category. A peer can
 * add a text to a category while another peer deletes the category, and the
 * text then stays in the store.
 */
export function withoutLooseItems(library: LibraryDTO): LibraryDTO {
  const categories = Object.fromEntries(
    Object.entries(library.categories).map(([id, category]) => [
      id,
      withoutLooseLinks(withoutHiddenNodes(library, id, category)),
    ]),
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

/** The node at the end of a chain, and the count of references to it. */
type Chain = { end: OriginDTO; distance: number } | null;

const chains = new WeakMap<LibraryDTO["categories"], Map<string, Chain>>();

/**
 * The node at the end of the references that start at a node: that node itself
 * when it is no reference. Null for a ring and for a lost original.
 * Every reference on one walk has the same end, kept as long as `categories`
 * lives, so `categories` must not change after its first walk.
 */
function chain(categories: LibraryDTO["categories"], categoryId: Id, nodeId: Id): Chain {
  const known = chains.get(categories) ?? new Map<string, Chain>();
  chains.set(categories, known);
  const walked: string[] = [];
  let at: NodeRefDTO = { categoryId, nodeId };
  let found: Chain = null;
  for (;;) {
    const node = nodeAt(categories, at.categoryId, at.nodeId);
    if (!node) break;
    if (!("ref" in node)) {
      found = { end: { categoryId: at.categoryId, nodeId: at.nodeId, node }, distance: 0 };
      break;
    }
    const key = placeKey(at);
    const held = known.get(key);
    if (held !== undefined) {
      found = held;
      break;
    }
    // Null until the walk ends, so a ring that comes back here ends as null.
    known.set(key, null);
    walked.push(key);
    at = node.ref;
  }
  for (const key of walked.toReversed()) {
    found &&= { end: found.end, distance: found.distance + 1 };
    known.set(key, found);
  }
  return found;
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
  const end = chain(library.categories, categoryId, nodeId)?.end;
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

/** `content` plus the paragraphs and labels of a merged node that its merge did not carry. */
function withLate(content: ContentDTO, { description, labels, carried }: MergedDTO): ContentDTO {
  if (!carried) return content;
  const added = Object.entries(labels).filter(([id]) => !Object.hasOwn(carried.labels, id));
  return {
    description: joinParagraphs(content.description, description, carried.description),
    labels: { ...content.labels, ...Object.fromEntries(added) },
  };
}

/** What the store holds under the reference at a place, if a merge left it there. */
export function mergedAt(
  merged: LibraryDTO["merged"],
  categoryId: Id,
  nodeId: Id,
): MergedDTO | undefined {
  const nodes = Object.hasOwn(merged, categoryId) ? merged[categoryId] : undefined;
  return nodes && Object.hasOwn(nodes, nodeId) ? nodes[nodeId] : undefined;
}

/** The order of the next merge into a node: above each merge that the node has. */
export function nextMergeOrder({ categories, merged }: LibraryDTO, at: NodeRefDTO): number {
  let last = 0;
  for (const [categoryId, nodes] of Object.entries(merged)) {
    for (const [nodeId, { order = 0 }] of Object.entries(nodes)) {
      const node = nodeAt(categories, categoryId, nodeId);
      if (node && "ref" in node && placeKey(node.ref) === placeKey(at))
        last = Math.max(last, order);
    }
  }
  return last + 1;
}

/** The merged content that originals miss, in the order that readers add it. */
export function owedContent({ categories, merged }: LibraryDTO) {
  const owed = Object.entries(merged).flatMap(([categoryId, nodes]) =>
    Object.entries(nodes).flatMap(([nodeId, missed]) => {
      const found = chain(categories, categoryId, nodeId);
      // At distance 0 the node is no reference. A hidden or removed node shows nowhere, so its
      // content counts also when its original is of its own category.
      if (!found?.distance) return [];
      const shows = !missed.hidden && !missed.removed;
      if (shows && leadsBackIntoOwnCategory(found.end, categoryId, nodeId)) return [];
      const at = { categoryId, nodeId };
      const place = placeKey(at);
      return [{ at, original: found.end.node, distance: found.distance, place, missed }];
    }),
  );
  // A node merged straight into the original comes first, then the earlier merge. The place
  // settles a tie, so every device shows the same order.
  return owed.toSorted(
    (a, b) =>
      a.distance - b.distance ||
      (a.missed.order ?? 0) - (b.missed.order ?? 0) ||
      (a.place < b.place ? -1 : 1),
  );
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
  // Keyed by the node object, which is at one place only.
  const late = new Map<NodeDTO, ContentDTO>();
  for (const { original, missed } of owedContent(library)) {
    late.set(original, withLate(late.get(original) ?? original, missed));
  }
  const shown = (categoryId: Id, nodeId: Id, node: NodeDTO | ReferenceDTO) => {
    if (!("ref" in node)) {
      const content = late.get(node);
      return content ? { ...node, ...content } : node;
    }
    const end = origin(library, categoryId, nodeId);
    return end ? { ...node, ref: { categoryId: end.categoryId, nodeId: end.nodeId } } : node;
  };
  const categories = Object.fromEntries(
    Object.entries(library.categories).map(([categoryId, category]) => {
      const nodes = Object.entries(category.nodes).map(
        ([nodeId, node]) => [nodeId, shown(categoryId, nodeId, node)] as const,
      );
      return [categoryId, { ...category, nodes: Object.fromEntries(nodes) }];
    }),
  );
  const view = { ...library, categories };
  mergedViews.set(library, view);
  return view;
}

/**
 * Stores on the node `at` what the view adds to it. Each merged node records its labels, and
 * those of its paragraphs that `written` lacks: a person removed them, and the view would add
 * them again. A paragraph that `written` holds gets no record, so the view adds it again when
 * the write of another person replaces `written`.
 * `written` is the description that the caller writes to `at`. Without it, `at` gets what it shows.
 * `labelsOnly` leaves the description: it is one value, and a write of it would
 * replace the edit that another person makes at the same time.
 */
export function settleMerges(
  w: StoreWriterProtocol,
  library: LibraryDTO,
  at: NodeRefDTO,
  labelsOnly = false,
  written?: string,
): void {
  const { categories } = withMerges(library);
  const stored = nodeAt(library.categories, at.categoryId, at.nodeId);
  if (!stored || "ref" in stored) return;
  const original = { ...stored, ...nodeAt(categories, at.categoryId, at.nodeId) };
  const text = written ?? original.description;
  let labelsOwed = false;
  for (const [categoryId, nodes] of Object.entries(library.merged)) {
    for (const [nodeId, { description, labels, carried }] of Object.entries(nodes)) {
      const node = nodeAt(categories, categoryId, nodeId);
      if (!node || !("ref" in node)) continue;
      if (node.ref.categoryId !== at.categoryId || node.ref.nodeId !== at.nodeId) continue;
      if (!carried) continue;
      const owesLabels = Object.keys(labels).some((id) => !Object.hasOwn(carried.labels, id));
      const removed = labelsOnly ? carried.description : joinParagraphs("", description, text);
      if (!owesLabels && removed === carried.description) continue;
      labelsOwed ||= owesLabels;
      w.put(["categories", categoryId, "nodes", nodeId, "carried"], {
        description: removed,
        labels,
      });
    }
  }
  const path = ["categories", at.categoryId, "nodes", at.nodeId] as const;
  // A write of the description that the node holds already would replace the edit that
  // another person makes at the same time.
  if (!labelsOnly && written === undefined && text !== stored.description) {
    w.put([...path, "description"], text);
  }
  if (!labelsOwed) return;
  for (const labelId of Object.keys(original.labels)) w.put([...path, "labels", labelId], true);
}

/**
 * Call before removing the nodes that are `gone`. Settles each original that a
 * going reference reaches, and repoints every reference that names a going one.
 * A merged node that a person removed goes with its original: it would become
 * a node again. The original is the one that it named when the person removed
 * it. A later merge of that original takes the reference on, and when the end of
 * that line goes, the reference names the original again.
 */
// shortcut: the removal of a category, or of a reference that a person added, writes the
// description of the original when a merged node still owes it text, so an edit that another
// person makes to it at the same time can be lost. Hide the merged nodes of the category, as
// a merge does (`MergedDTO.hidden`), if people report lost edits.
export function detachReferences(
  w: StoreWriterProtocol,
  library: LibraryDTO,
  gone: (at: NodeRefDTO) => boolean,
): void {
  const view = withMerges(library);
  // True when the node at `at` is gone, or is a removed merged node that goes in this pass.
  const goes = (at: NodeRefDTO, seen = new Set<string>()): boolean => {
    const node = nodeAt(view.categories, at.categoryId, at.nodeId);
    if (!node || gone(at)) return true;
    const from = mergedAt(library.merged, at.categoryId, at.nodeId)?.removed;
    const key = placeKey(at);
    // Marks of two peers can name each other, so each node is read once.
    if (!from || !("ref" in node) || !gone(node.ref) || seen.has(key)) return false;
    return goes(from, seen.add(key));
  };
  for (const [categoryId, category] of Object.entries(library.categories)) {
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      const seen = nodeAt(view.categories, categoryId, nodeId);
      if (!("ref" in node) || !seen || !("ref" in seen)) continue;
      const { ref } = seen;
      if (gone({ categoryId, nodeId })) {
        settleMerges(w, library, ref);
        continue;
      }
      const from = mergedAt(library.merged, categoryId, nodeId)?.removed;
      if (from && gone(ref)) {
        if (goes(from)) w.remove(["categories", categoryId, "nodes", nodeId]);
        // The original that the person removed it from stays, and becomes a node again.
        else if (placeKey(from) !== placeKey(node.ref)) {
          w.put(["categories", categoryId, "nodes", nodeId, "ref"], from);
        }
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
