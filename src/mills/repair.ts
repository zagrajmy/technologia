import type { Id } from "../pacts/common";
import type {
  EdgeDTO,
  LibraryDTO,
  NodeRefDTO,
  StorePath,
  StoreWriterProtocol,
} from "../pacts/library";

import {
  addSuccessor,
  edgeId,
  leadsTo,
  type LinkedCategory,
  mergedAt,
  nodeAt,
  placeKey,
  withoutLooseLinks,
} from "./nodes";

/** Sorts the entries of a record by id. Two entries never share an id. */
const byId = ([a]: [Id, unknown], [b]: [Id, unknown]) => (a < b ? -1 : 1);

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

function withoutLinks(category: LinkedCategory, ids: ReadonlySet<Id>): LinkedCategory {
  const edges = Object.fromEntries(Object.entries(category.edges).filter(([id]) => !ids.has(id)));
  return { ...category, edges };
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
 * it stay; run `referencesToLostOriginals` first to restore merged nodes.
 */
export function referenceRepairs(categories: Record<Id, LinkedCategory>): ReferenceRepairs {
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
    const above = behind.get(placeKey(parent)) ?? new Set<Id>();
    for (const categoryId of own) above.add(categoryId);
    behind.set(placeKey(parent), above.add(at.categoryId));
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
 * cannot name it. A reference that a person added goes. A merged node stays in
 * the store and is hidden (`MergedDTO.hidden`), unless a person removed it. A
 * reference that named one of them names the original instead. Each link out of
 * one starts at the original, and ends at the original when it ended on another
 * of them. A link into one goes. The loop check reads the links that stay and
 * the links moved so far, in id order. It leaves out the links that miss a node.
 */
export function replaceWithOriginals(
  w: StoreWriterProtocol,
  categories: Record<Id, LinkedCategory>,
  displaced: readonly OwnCategoryReference[],
  merged: LibraryDTO["merged"],
): void {
  const originals = new Map(displaced.map((at) => [placeKey(at), at.originalId]));
  for (const [categoryId, category] of Object.entries(categories)) {
    const original = (nodeId: Id) => originals.get(placeKey({ categoryId, nodeId }));
    for (const [nodeId, node] of Object.entries(category.nodes)) {
      const own = original(nodeId);
      if (own !== undefined) {
        const path = ["categories", categoryId, "nodes", nodeId] as const;
        const held = mergedAt(merged, categoryId, nodeId);
        if (!held) {
          w.remove(path);
          continue;
        }
        // Only what differs is written, so a library that is repaired gets no further write.
        if (!("ref" in node) || node.ref.categoryId !== categoryId || node.ref.nodeId !== own) {
          w.put([...path, "ref"], { categoryId, nodeId: own });
        }
        if (!held.hidden && !held.removed) w.put([...path, "hidden"], true);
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
 * The merged nodes whose reference names a node that is gone. A merge on
 * another peer can remove the original, and so can a person. A merged node
 * keeps its own data, so it stops being a reference and its data shows again.
 * A reference that a person added holds no data and stays as it is.
 */
// shortcut: an original that has not arrived yet reads as gone, so changes that
// arrive out of order can undo a merge too early, and undoing a deletion does not
// bring the merge back. No content is lost: the original keeps the labels that the
// merge wrote, and the merged node keeps its own data, its description included.
// Revisit if people report merges that come apart after a sync or an undo.
export function referencesToLostOriginals({
  categories,
  merged,
}: Pick<LibraryDTO, "categories" | "merged">): NodeRefDTO[] {
  return Object.entries(merged).flatMap(([categoryId, nodes]) =>
    Object.keys(nodes)
      .filter((nodeId) => {
        const node = nodeAt(categories, categoryId, nodeId);
        return node && "ref" in node && !nodeAt(categories, node.ref.categoryId, node.ref.nodeId);
      })
      .map((nodeId) => ({ categoryId, nodeId })),
  );
}

/**
 * The writes that repair what two peers can combine into a state the rules
 * forbid, or null when the library breaks no rule. Imported files can break the
 * same rules. Each merged node whose original is gone stops being a reference
 * first. The other references get the repairs of `referenceRepairs`. The links
 * that close a loop and the links that end on a reference go. The loop check
 * leaves out the links that miss a node and the links into a reference, so a
 * hidden or forbidden link removes no other link. A link into a node that stops
 * being a reference stays.
 */
export function repair({
  categories,
  merged,
}: Pick<LibraryDTO, "categories" | "merged">): ((w: StoreWriterProtocol) => void) | null {
  const lost = referencesToLostOriginals({ categories, merged });
  const { restored: broken, replaced } = referenceRepairs(withRestored(categories, lost));
  const restored = [...lost, ...broken];
  const removals: StorePath[] = [];
  const kept: Record<Id, LinkedCategory> = {};
  for (const [categoryId, category] of Object.entries(withRestored(categories, restored))) {
    const forbidden = new Set(linksIntoReferences(category));
    const allowed = withoutLinks(withoutLooseLinks(category), forbidden).edges;
    const gone = new Set([...loopingEdges(allowed), ...forbidden]);
    for (const id of gone) removals.push(["categories", categoryId, "edges", id]);
    kept[categoryId] = withoutLinks(category, gone);
  }
  for (const { categoryId, nodeId } of restored) {
    removals.push(["categories", categoryId, "nodes", nodeId, "ref"]);
    const held = mergedAt(merged, categoryId, nodeId);
    for (const mark of ["hidden", "removed"] as const) {
      if (held?.[mark]) removals.push(["categories", categoryId, "nodes", nodeId, mark]);
    }
  }
  // A hidden merged node is replaced in every pass and needs a write only once.
  const writes: Array<(w: StoreWriterProtocol) => void> = [];
  replaceWithOriginals(
    {
      put: (...write) => writes.push((w) => w.put(...write)),
      remove: (path) => writes.push((w) => w.remove(path)),
    },
    kept,
    replaced,
    merged,
  );
  if (removals.length === 0 && writes.length === 0) return null;
  return (w) => {
    for (const path of removals) w.remove(path);
    for (const write of writes) write(w);
  };
}
