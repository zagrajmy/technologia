import { type Id } from "../pacts/common";
import {
  ConflictError,
  type AreaDTO,
  type BoardCategoryDTO,
  type CategoryDTO,
  type EdgeDTO,
  type HighlightsDTO,
  type LabelDTO,
  type LibraryStoreProtocol,
  type NeighboursDTO,
  type NodeDTO,
  type NodeRefDTO,
  type NodeShape,
  type OriginDTO,
  type PaletteDTO,
  type ReferenceDTO,
  type SearchResultDTO,
  type TextSize,
  type ThemeChoicesDTO,
  type ThemeColour,
  type ThemePreset,
  type UpdateLabelDict,
  type UpdateNodeDict,
  type UpdateTextDict,
  type LibraryServiceProtocol,
} from "../pacts/library";
import { UNSAVED_THEME_ID } from "../specs";
import { arrange, boardLayout, boxesOf, follow, spotAbove } from "./layout";
import {
  detachReferences,
  mergedAt,
  edgeId,
  highlights,
  isHidden,
  nearLink,
  neighbours,
  nextMergeOrder,
  owedContent,
  nodeAt,
  origin,
  search,
  settleMerges,
  textsByCategory,
  textsOf,
  withMerges,
  withoutHiddenNodes,
  withoutLooseItems,
  withoutLooseLinks,
  wouldCreateCycle,
} from "./nodes";
import { replaceWithOriginals } from "./repair";
import { keepUnsaved, palette, themeChoices, writeTheme } from "./themes";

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
    const store = this.#store();
    const library = store.read();
    const texts = textsOf(library.texts, id);
    store.batch((w) => {
      detachReferences(w, library, (at) => at.categoryId === id);
      w.remove(["categories", id]);
      for (const textId of Object.keys(texts)) w.remove(["texts", textId]);
    });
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

  requireOriginal(at: NodeRefDTO, original: NodeRefDTO): Id {
    const { categories } = this.#store().read();
    const category = Object.hasOwn(categories, at.categoryId)
      ? categories[at.categoryId]
      : undefined;
    const node = category && nodeAt(categories, at.categoryId, at.nodeId);
    if (!category || !node || "ref" in node) {
      throw new ConflictError("Only a node of this category can require the reference.");
    }
    const shown = withoutHiddenNodes(this.#store().read(), at.categoryId, category);
    const spot = spotAbove(Object.values(shown.nodes), node);
    const id = this.addReference(at.categoryId, original, spot);
    this.connect(at.categoryId, id, at.nodeId);
    return id;
  }

  mergeNodes(original: NodeRefDTO, duplicate: NodeRefDTO): void {
    const store = this.#store();
    const library = store.read();
    const view = withMerges(library);
    const { categories } = view;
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
    // A line from a hidden node shows nowhere, so no person could remove it.
    const required = ends.some(
      ([, { source }]) =>
        Object.hasOwn(from.nodes, source) &&
        !isHidden(library.merged, duplicate.categoryId, source),
    );
    if (required) {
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
    const order = nextMergeOrder(view, ref);
    store.batch((w) => {
      for (const labelId of Object.keys(merged.labels)) w.put([...path, "labels", labelId], true);
      // The duplicate keeps its own data under the reference, so two merges in opposite directions lose nothing.
      w.put([...duplicatePath, "ref"], ref);
      // No write to the description of the original: it is one value, and the merge of another
      // peer at the same time would replace it. The view adds the paragraphs of the duplicate.
      // Labels that another peer adds to the duplicate at the same time are absent from this record.
      w.put([...duplicatePath, "carried"], { description: "", labels: merged.labels });
      w.put([...duplicatePath, "order"], order);
      // A node that was hidden or removed and became a node again can still hold the mark.
      w.remove([...duplicatePath, "hidden"]);
      w.remove([...duplicatePath, "removed"]);
      // A hidden link that ends on the duplicate would end on a reference when its node arrives.
      for (const [id] of ends) w.remove(["categories", duplicate.categoryId, "edges", id]);

      for (const [categoryId, category] of Object.entries(categories)) {
        if (categoryId === original.categoryId) continue;
        for (const [nodeId, node] of Object.entries(category.nodes)) {
          if (!isCopy(node)) continue;
          w.put(["categories", categoryId, "nodes", nodeId, "ref"], ref);
        }
      }

      // What was merged into the duplicate stays after it, in the order that the duplicate showed.
      // From `library`, not `view`: there each reference is at distance 1.
      const held = owedContent(library).filter(({ at }) => {
        const node = nodeAt(categories, at.categoryId, at.nodeId);
        return node && isCopy(node);
      });
      for (const [index, { at }] of held.entries()) {
        w.put(["categories", at.categoryId, "nodes", at.nodeId, "order"], order + 1 + index);
      }

      const copies = Object.entries(home.nodes)
        .filter(([, node]) => isCopy(node))
        .map(([nodeId]) => ({
          categoryId: original.categoryId,
          nodeId,
          originalId: original.nodeId,
        }));
      // The copies of the duplicate in the category of the original cannot name the original.
      replaceWithOriginals(w, categories, copies, library.merged);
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
    const store = this.#store();
    const library = store.read();
    store.batch((w) => {
      if (data.description !== undefined)
        settleMerges(w, library, { categoryId, nodeId }, false, data.description);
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

  moveNode(categoryId: Id, nodeId: Id, { x, y }: { x: number; y: number }): void {
    this.updateNode(categoryId, nodeId, { x, y });
  }

  deleteNode(categoryId: Id, nodeId: Id): void {
    const store = this.#store();
    const library = store.read();
    const edges = Object.entries(library.categories[categoryId]?.edges ?? {});
    const path = ["categories", categoryId, "nodes", nodeId] as const;
    const node = nodeAt(library.categories, categoryId, nodeId);
    const original =
      node && "ref" in node && mergedAt(library.merged, categoryId, nodeId) && node.ref;
    store.batch((w) => {
      if (original) {
        // Its original shows its content. Another person can remove the original at the same
        // time, so the node stays in the store and becomes a node again then.
        w.put([...path, "removed"], original);
      } else {
        detachReferences(w, library, (at) => at.categoryId === categoryId && at.nodeId === nodeId);
        w.remove(path);
      }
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

  nearLink(categoryId: Id, nodeId: Id, at: { x: number; y: number }): EdgeDTO | null {
    const library = this.#store().read();
    const category = library.categories[categoryId];
    // Stored links, hidden ones too, as in `canConnect`.
    return category
      ? nearLink(withoutHiddenNodes(library, categoryId, category), nodeId, at)
      : null;
  }

  arrangeNodes(categoryId: Id, area: AreaDTO): void {
    const category = this.#category(categoryId);
    if (!category) return;
    const store = this.#store();
    const moved = arrange(category, area);
    const texts = textsOf(store.read().texts, categoryId);
    store.batch((w) => {
      for (const [nodeId, at] of Object.entries(moved)) {
        w.put(["categories", categoryId, "nodes", nodeId, "x"], at.x);
        w.put(["categories", categoryId, "nodes", nodeId, "y"], at.y);
      }
      for (const [textId, at] of Object.entries(follow(texts, category.nodes, moved))) {
        w.put(["texts", textId, "x"], at.x);
        w.put(["texts", textId, "y"], at.y);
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
    const { categories: all, merged } = store.read();
    const categories = Object.entries(all);
    store.batch((w) => {
      w.remove(["labels", id]);
      for (const [categoryId, nodes] of Object.entries(merged)) {
        for (const [nodeId, { labels }] of Object.entries(nodes)) {
          if (labels[id]) w.remove(["categories", categoryId, "nodes", nodeId, "labels", id]);
        }
      }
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
    const store = this.#store();
    const library = store.read();
    store.batch((w) => {
      settleMerges(w, library, { categoryId, nodeId }, true);
      if (on) w.put(path, true);
      else w.remove(path);
    });
  }

  addText(categoryId: Id, size: TextSize, at: { x: number; y: number }): Id {
    const id = crypto.randomUUID();
    const text = size === "heading" ? "New heading" : "New note";
    this.#store().batch((w) => w.put(["texts", id], { categoryId, text, ...at, size }));
    return id;
  }

  updateText(id: Id, data: UpdateTextDict): void {
    this.#store().batch((w) => {
      if (data.text !== undefined) w.put(["texts", id, "text"], data.text);
      if (data.size !== undefined) w.put(["texts", id, "size"], data.size);
      for (const field of ["x", "y"] as const) {
        const value = data[field];
        if (value !== undefined) w.put(["texts", id, field], value);
      }
    });
  }

  moveText(id: Id, { x, y }: { x: number; y: number }): void {
    this.updateText(id, { x, y });
  }

  deleteText(id: Id): void {
    this.#store().batch((w) => w.remove(["texts", id]));
  }

  setNodeShape(categoryId: Id, nodeId: Id, shape: NodeShape | undefined): void {
    if (this.#isReference(categoryId, nodeId)) {
      throw new ConflictError("A reference has no shape of its own. Change the original.");
    }
    const path = ["categories", categoryId, "nodes", nodeId, "shape"] as const;
    this.#store().batch((w) => (shape === undefined ? w.remove(path) : w.put(path, shape)));
  }

  origin(categoryId: Id, nodeId: Id): OriginDTO | null {
    return origin(withMerges(this.#store().read()), categoryId, nodeId);
  }

  highlights(categoryId: Id, labelId: Id | null, selectedNodeId: Id | null): HighlightsDTO {
    return highlights(withMerges(this.#store().read()), categoryId, labelId, selectedNodeId);
  }

  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO {
    const category = this.#category(categoryId);
    return category ? neighbours(category, nodeId) : { requires: [], unlocks: [] };
  }

  search(query: string): SearchResultDTO {
    return search(withMerges(this.#store().read()), query);
  }

  setThemePreset(preset: ThemePreset): void {
    const store = this.#store();
    store.batch((w) => {
      keepUnsaved(w, store.read());
      writeTheme(w, { preset });
    });
  }

  setSavedTheme(id: Id): void {
    const store = this.#store();
    const library = store.read();
    const saved = library.themes[id];
    if (!saved) return;
    const { name: _, ...look } = saved;
    store.batch((w) => {
      keepUnsaved(w, library);
      writeTheme(w, look);
    });
  }

  restoreUnsavedTheme(): void {
    // Unsaved colours in use are newer than the kept ones, so they stay.
    if (this.themeChoices().unsaved !== "kept") return;
    this.setSavedTheme(UNSAVED_THEME_ID);
  }

  saveTheme(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    const store = this.#store();
    const { theme, themes } = store.read();
    const { grid: _, ...look } = theme;
    const sameName = Object.entries(themes).find(
      ([key, saved]) => key !== UNSAVED_THEME_ID && saved.name === trimmed,
    );
    const id = sameName?.[0] ?? crypto.randomUUID();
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
    // A hidden or removed merged node takes no room.
    const { categories, texts } = withoutLooseItems(this.#store().read());
    const byCategory = textsByCategory(texts);
    return boardLayout(
      Object.entries(categories)
        .filter(([, category]) => category.pinned)
        .map(([id, category]) => [id, boxesOf(category, byCategory.get(id) ?? [])]),
    );
  }

  #category(id: Id): CategoryDTO | undefined {
    const library = this.#store().read();
    const category = library.categories[id];
    return category && withoutLooseLinks(withoutHiddenNodes(library, id, category));
  }

  #isReference(categoryId: Id, nodeId: Id): boolean {
    const node = nodeAt(this.#store().read().categories, categoryId, nodeId);
    return node !== undefined && "ref" in node;
  }

  /** Why a link from `source` to `target` is refused, or null when it is allowed. */
  #linkRefusal(categoryId: Id, source: Id, target: Id): string | null {
    const category = this.#store().read().categories[categoryId];
    if (!category) return "The category of this line is gone.";
    if (this.#isReference(categoryId, target)) {
      return "A reference cannot have prerequisites. Add them to the original.";
    }
    // Stored links, hidden ones too: their missing node can still arrive.
    if (wouldCreateCycle(Object.values(category.edges), source, target)) {
      return "This line would make a loop of prerequisites.";
    }
    return null;
  }
}
