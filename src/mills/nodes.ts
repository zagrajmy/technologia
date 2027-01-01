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
  NeighboursDTO,
  NodeDTO,
  NodeHitDTO,
  NodeRefDTO,
  OriginDTO,
  ReferenceDTO,
  SearchResultDTO,
  StorePath,
  StoreWriterProtocol,
  TextDTO,
} from "../pacts/library";

import { LINK_OFFER_GAP, NODE_HEIGHT, NODE_WIDTH } from "../specs";

const placeKey = ({ categoryId, nodeId }: NodeRefDTO) => JSON.stringify([categoryId, nodeId]);

function addSuccessor(successors: Map<Id, Id[]>, { source, target }: EdgeDTO): void {
  const targets = successors.get(source);
  if (targets) targets.push(target);
  else successors.set(source, [target]);
}

function leadsTo(successors: Map<Id, Id[]>, from: Id, to: Id): boolean {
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

/** Sorts the entries of a record by id. Two entries never share an id. */
const byId = ([a]: [Id, unknown], [b]: [Id, unknown]) => (a < b ? -1 : 1);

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
 * The edges to remove so that no loop is left. Edges are taken in id order and
 * an edge is removed when the edges kept before it already lead from its
 * target to its source. Every peer with the same edges removes the same ones.
 */
export function loopingEdges(edges: Record<Id, EdgeDTO>): Id[] {
  const successors = new Map<Id, Id[]>();
  const looping: Id[] = [];
  for (const [id, edge] of Object.entries(edges).toSorted(byId)) {
    if (leadsTo(successors, edge.target, edge.source)) looping.push(id);
    else addSuccessor(successors, edge);
  }
  return looping;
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
export function nodeAt(
  categories: LibraryDTO["categories"],
  categoryId: Id,
  nodeId: Id,
): NodeDTO | ReferenceDTO | undefined {
  const category = Object.hasOwn(categories, categoryId) ? categories[categoryId] : undefined;
  return category && Object.hasOwn(category.nodes, nodeId) ? category.nodes[nodeId] : undefined;
}

/**
 * The node at the end of the references that start at a node: that node itself
 * when it is no reference. Null for a ring and for a lost original.
 */
function chain(categories: LibraryDTO["categories"], categoryId: Id, nodeId: Id): OriginDTO | null {
  const walked = new Set<string>();
  let at: NodeRefDTO = { categoryId, nodeId };
  let node = nodeAt(categories, categoryId, nodeId);
  while (node && "ref" in node) {
    const key = placeKey(at);
    if (walked.has(key)) return null;
    walked.add(key);
    at = node.ref;
    node = nodeAt(categories, at.categoryId, at.nodeId);
  }
  return node ? { categoryId: at.categoryId, nodeId: at.nodeId, node } : null;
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

export type OwnCategoryReference = NodeRefDTO & { originalId: Id };

export interface ReferenceRepairs {
  /** The references that stop being one, so their own data shows again. */
  restored: NodeRefDTO[];
  /** The references that go, each with the node of its category that takes its place. */
  replaced: OwnCategoryReference[];
}

/**
 * The references that break a rule, with the repair of each one. A file can
 * hold them, and so can the merges of two peers.
 * - In each ring, the reference with the least place is restored. Every peer
 *   with the same nodes picks the same one.
 * - A reference that names a node of its own category is replaced by that
 *   node, which it cannot name.
 * - A reference that names a node of another category is restored when a
 *   reference behind it is of the category of that node. The first peer merges
 *   a node into a node of another category while the second merges that node
 *   back.
 *
 * A restored reference counts as a node for the references that name it, and
 * a replaced one counts as its original. So one walk lists each reference after
 * the one it names, and one pass in that order gives the state that needs no
 * further repair. A link into a restored reference is then known to stay before
 * any link goes. A restored reference keeps its node, so a reference that a peer
 * has not sent yet still finds its original. A lost original and what leads to
 * it stay.
 */
export function referenceRepairs(categories: LibraryDTO["categories"]): ReferenceRepairs {
  const restored: NodeRefDTO[] = [];
  // The node that stands at a place once the repair is done.
  const stands = new Map<string, Id>();
  // Each reference with the place it names, after the reference at that place.
  const order: Array<{ at: NodeRefDTO; parent: NodeRefDTO }> = [];
  const listed = new Set<string>();
  const list = (start: NodeRefDTO) => {
    const path = new Map<string, { at: NodeRefDTO; parent: NodeRefDTO }>();
    let at = start;
    for (let key = placeKey(at); !stands.has(key) && !listed.has(key); key = placeKey(at)) {
      if (path.has(key)) {
        // A ring: its least reference becomes a node, and the walk starts again to end there.
        const ring = [...path].slice([...path.keys()].indexOf(key));
        const [least, { at: place }] = ring.reduce((a, b) => (b[0] < a[0] ? b : a));
        stands.set(least, place.nodeId);
        restored.push(place);
        path.clear();
        at = start;
        continue;
      }
      const node = nodeAt(categories, at.categoryId, at.nodeId);
      if (!node) break;
      if (!("ref" in node)) {
        stands.set(key, at.nodeId);
        break;
      }
      path.set(key, { at, parent: node.ref });
      at = node.ref;
    }
    for (const [key, step] of [...path].toReversed()) {
      listed.add(key);
      order.push(step);
    }
  };
  for (const [categoryId, category] of Object.entries(categories)) {
    for (const nodeId of Object.keys(category.nodes)) list({ categoryId, nodeId });
  }

  // The categories of the references behind each place, filled from the far ends back.
  // `back` holds each reference with a reference of the category of its original behind it.
  const behind = new Map<string, Set<Id>>();
  const back = new Set<string>();
  for (const { at, parent } of order.toReversed()) {
    const own = behind.get(placeKey(at)) ?? new Set<Id>();
    if (own.has(parent.categoryId)) back.add(placeKey(at));
    const above = behind.get(placeKey(parent));
    // The smaller set goes into the larger one, so a long chain stays cheap.
    const [from, into] = above && above.size > own.size ? [own, above] : [above ?? [], own];
    for (const categoryId of from) into.add(categoryId);
    behind.set(placeKey(parent), into.add(at.categoryId));
  }

  const replaced: OwnCategoryReference[] = [];
  for (const { at, parent } of order) {
    const original = stands.get(placeKey(parent));
    if (original === undefined) continue;
    if (at.categoryId === parent.categoryId) {
      replaced.push({ ...at, originalId: original });
      stands.set(placeKey(at), original);
    } else if (back.has(placeKey(at))) {
      restored.push(at);
      stands.set(placeKey(at), at.nodeId);
    }
  }
  return { restored, replaced };
}

/** `categories` with each node in `restored` no longer a reference. */
export function withRestored(
  categories: LibraryDTO["categories"],
  restored: readonly NodeRefDTO[],
): Record<Id, LinkedCategory> {
  const places = new Set(restored.map(placeKey));
  return Object.fromEntries(
    Object.entries(categories).map(([categoryId, category]) => {
      const nodes = Object.entries(category.nodes).map(([nodeId, node]) => [
        nodeId,
        places.has(placeKey({ categoryId, nodeId })) ? { x: node.x, y: node.y } : node,
      ]);
      return [categoryId, { ...category, nodes: Object.fromEntries(nodes) }];
    }),
  );
}

/**
 * Puts the original in the place of each reference of its own category, which
 * cannot name it. The references go. A reference that named one of them names
 * the original instead. Each link out of one starts at the original, and ends
 * at the original when it ended on another of them. A link into one goes. The
 * loop check reads the links that stay and the links moved so far, in id
 * order. It leaves out the links that miss a node.
 */
export function replaceWithOriginals(
  w: StoreWriterProtocol,
  categories: Record<Id, LinkedCategory>,
  displaced: readonly OwnCategoryReference[],
): void {
  const originals = new Map(displaced.map((at) => [placeKey(at), at.originalId]));
  for (const [categoryId, category] of Object.entries(categories)) {
    const original = (nodeId: Id) => originals.get(placeKey({ categoryId, nodeId }));
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      if (original(nodeId) !== undefined) {
        w.remove(["categories", categoryId, "nodes", nodeId]);
      } else if ("ref" in node) {
        const end = originals.get(placeKey(node.ref));
        if (end === undefined) continue;
        w.put(["categories", categoryId, "nodes", nodeId, "ref"], {
          categoryId: node.ref.categoryId,
          nodeId: end,
        });
      }
    }

    const links = Object.entries(category.edges);
    const touched = links.filter(
      ([, { source, target }]) => original(source) !== undefined || original(target) !== undefined,
    );
    for (const [id] of touched) w.remove(["categories", categoryId, "edges", id]);

    const successors = new Map<Id, Id[]>();
    for (const link of Object.values(withoutLooseLinks(category).edges)) {
      if (original(link.source) === undefined && original(link.target) === undefined) {
        addSuccessor(successors, link);
      }
    }
    for (const [, { source, target }] of touched.toSorted(byId)) {
      const from = original(source);
      if (from === undefined) continue;
      const to = original(target) ?? target;
      // A link from a node to itself counts as a loop.
      if (leadsTo(successors, to, from)) continue;
      const link = { source: from, target: to };
      w.put(["categories", categoryId, "edges", edgeId(from, to)], link);
      addSuccessor(successors, link);
    }
  }
}

/**
 * The links that end on a reference. A merge on another peer can leave one
 * behind.
 */
export function linksIntoReferences(category: LinkedCategory): Id[] {
  const references = new Set(
    Object.entries(category.nodes)
      .filter(([, node]) => "ref" in node)
      .map(([id]) => id),
  );
  return Object.entries(withoutLooseLinks(category).edges)
    .filter(([, edge]) => references.has(edge.target))
    .map(([id]) => id);
}

/**
 * The write that repairs what two peers can combine into a state the rules
 * forbid, or `null` when `categories` break no rule. Imported files can break
 * the same rules. The references get the repairs of `referenceRepairs`. The
 * links that close a loop and the links that end on a reference go. The loop
 * check leaves out the links that miss a node and the links into a reference,
 * so a hidden or forbidden link removes no other link. A link into a node that
 * stops being a reference stays.
 */
export function syncRepair(
  categories: LibraryDTO["categories"],
): ((w: StoreWriterProtocol) => void) | null {
  const { restored, replaced } = referenceRepairs(categories);
  const repaired = withRestored(categories, restored);
  const removals: StorePath[] = [];
  for (const [categoryId, category] of Object.entries(repaired)) {
    const forbidden = linksIntoReferences(category);
    const forbiddenIds = new Set(forbidden);
    const { edges } = withoutLooseLinks(category);
    const allowed = Object.fromEntries(
      Object.entries(edges).filter(([id]) => !forbiddenIds.has(id)),
    );
    for (const id of new Set([...loopingEdges(allowed), ...forbidden])) {
      removals.push(["categories", categoryId, "edges", id]);
    }
  }
  for (const { categoryId, nodeId } of restored) {
    removals.push(["categories", categoryId, "nodes", nodeId, "ref"]);
  }
  if (removals.length === 0 && replaced.length === 0) return null;
  const removed = new Set(removals.map((path) => JSON.stringify(path)));
  const kept = Object.fromEntries(
    Object.entries(repaired).map(([categoryId, category]) => [
      categoryId,
      {
        ...category,
        edges: Object.fromEntries(
          Object.entries(category.edges).filter(
            ([id]) => !removed.has(JSON.stringify(["categories", categoryId, "edges", id])),
          ),
        ),
      },
    ]),
  );
  return (w) => {
    for (const path of removals) w.remove(path);
    replaceWithOriginals(w, kept, replaced);
  };
}

const bare = (paragraph: string) => paragraph.replace(/^\n|\n$/g, "");

/**
 * `description` plus each paragraph of `added` that neither it nor `taken` holds.
 * Repeats inside `added` stay. A line break around a paragraph does not count:
 * the description box saves a stray one as typed.
 */
export function joinParagraphs(description: string, added: string, taken = ""): string {
  const known = new Set([taken, description].flatMap((held) => held.split("\n\n").map(bare)));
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
  for (const [categoryId, category] of Object.entries(categories)) {
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      if (!("ref" in node)) continue;
      const end = chain(library.categories, categoryId, nodeId);
      if (!end || leadsBackIntoOwnCategory(end, categoryId, nodeId)) continue;
      const ref = { categoryId: end.categoryId, nodeId: end.nodeId };
      category.nodes[nodeId] = { ...node, ref };
      const merged = Object.hasOwn(library.merged, categoryId) ? library.merged[categoryId] : null;
      const missed = merged && Object.hasOwn(merged, nodeId) ? merged[nodeId] : null;
      const target = categories[end.categoryId];
      const original = target?.nodes[end.nodeId];
      if (!missed || !target || !original || "ref" in original) continue;
      target.nodes[end.nodeId] = { ...original, ...withLate(original, missed) };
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
