import type { Id } from "../pacts/common";
import type { CategoryDTO } from "../pacts/library";
import type { ChangeDTO, ChangeKind, LibraryCopyDTO } from "../pacts/saved";

import { origin } from "./nodes";

/** Whether two values of library content hold the same data. The order of the keys does not count. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const entries = Object.entries(a);
  const other = new Map(Object.entries(b));
  return (
    entries.length === other.size &&
    entries.every(([key, value]) => other.has(key) && same(value, other.get(key)))
  );
}

/** The nodes and the links of a category are changes of their own. */
const sameCategory = (a: CategoryDTO, b: CategoryDTO) => a.name === b.name && a.pinned === b.pinned;

interface Found<T> {
  id: Id;
  kind: ChangeKind;
  /** The entry that the change leaves, or the entry that it removes. */
  entry: T;
}

/** One change for each id that one side alone holds, or whose two entries differ. */
function compare<T>(
  from: Record<Id, T>,
  to: Record<Id, T>,
  equal: (a: T, b: T) => boolean = same,
): Array<Found<T>> {
  const before = new Map(Object.entries(from));
  const after = new Map(Object.entries(to));
  const found: Array<Found<T>> = [];
  for (const [id, entry] of before) {
    const next = after.get(id);
    if (next === undefined) found.push({ id, kind: "removed", entry });
    else if (!equal(entry, next)) found.push({ id, kind: "changed", entry: next });
  }
  for (const [id, entry] of after) {
    if (!before.has(id)) found.push({ id, kind: "added", entry });
  }
  return found;
}

/**
 * What a replace of `from` by `to` changes. A category that one copy alone
 * holds is one change: its nodes and links are not listed.
 */
export function changes(from: LibraryCopyDTO, to: LibraryCopyDTO): ChangeDTO[] {
  const found: ChangeDTO[] = [];

  if (from.name !== to.name)
    found.push({ id: "name", what: "name", kind: "changed", name: to.name });
  if (
    !same(from.file.theme, to.file.theme) ||
    !same(from.file.themes ?? {}, to.file.themes ?? {})
  ) {
    found.push({ id: "theme", what: "theme", kind: "changed" });
  }

  for (const { id, kind, entry } of compare(
    from.file.categories,
    to.file.categories,
    sameCategory,
  )) {
    found.push({ id: `category:${id}`, what: "category", kind, name: entry.name });
  }

  const befores = new Map(Object.entries(from.file.categories));
  for (const [categoryId, after] of Object.entries(to.file.categories)) {
    const before = befores.get(categoryId);
    if (!before) continue;
    /** The name a node shows in the copy that holds the item of a change. */
    const nameOf = (kind: ChangeKind, nodeId: Id) =>
      origin((kind === "removed" ? from : to).file, categoryId, nodeId)?.node.name ?? null;

    for (const { id, kind, entry } of compare(before.nodes, after.nodes)) {
      const what = "ref" in entry ? "reference" : "node";
      found.push({
        id: JSON.stringify(["node", categoryId, id]),
        what,
        kind,
        name: nameOf(kind, id),
        category: after.name,
      });
    }
    for (const { id, kind, entry } of compare(before.edges, after.edges)) {
      found.push({
        id: JSON.stringify(["edge", categoryId, id]),
        what: "edge",
        kind,
        name: nameOf(kind, entry.source),
        target: nameOf(kind, entry.target),
        category: after.name,
      });
    }
  }

  // A text of a category that one copy alone holds belongs to the change of that category.
  // A text of a category that neither copy holds is out of both lists, so a move into or out of one shows.
  const afters = new Map(Object.entries(to.file.categories));
  const inBoth = (texts: LibraryCopyDTO["file"]["texts"]) =>
    Object.fromEntries(
      Object.entries(texts ?? {}).flatMap(([id, text]) => {
        const category = afters.get(text.categoryId);
        return category && befores.has(text.categoryId)
          ? [[id, { ...text, category: category.name }]]
          : [];
      }),
    );
  for (const { id, kind, entry } of compare(inBoth(from.file.texts), inBoth(to.file.texts))) {
    found.push({
      id: `text:${id}`,
      what: "text",
      kind,
      name: entry.text,
      category: entry.category,
    });
  }

  for (const { id, kind, entry } of compare(from.file.labels, to.file.labels)) {
    found.push({ id: `label:${id}`, what: "label", kind, name: entry.name });
  }
  return found;
}
