import { type Id, RefusalError } from "./common";

// Library content. The store snapshot and the export file share these shapes.

export interface LabelDTO {
  name: string;
  /** One emoji or character drawn on a node in place of the label name. */
  sign: string;
  colour: string;
}

/** The place of a node in the library. */
export interface NodeRefDTO {
  categoryId: Id;
  nodeId: Id;
}

/** The outlines a node can take in place of the rectangle. */
export const NODE_SHAPES = ["pill", "diamond", "hexagon"] as const;

export type NodeShape = (typeof NODE_SHAPES)[number];

export interface NodeDTO {
  name: string;
  description: string;
  x: number;
  y: number;
  /** Set of label ids. */
  labels: Record<Id, true>;
  /** A node without a shape is a rectangle. */
  shape?: NodeShape;
}

/**
 * A node that stands for a node of another category, its original. It shows
 * the name and the labels of the original at its own position.
 */
export interface ReferenceDTO {
  x: number;
  y: number;
  ref: NodeRefDTO;
}

export type ContentDTO = Pick<NodeDTO, "description" | "labels">;

/** What a merged node holds in the store under its reference. No file holds it. */
export interface MergedDTO extends ContentDTO {
  /**
   * What the view does not add to the original for this node. A merge records the labels and
   * no description. An edit of the description of the original and the removal of a reference to
   * it record the labels, and the paragraphs that the description of the original then lacks.
   * A reference written over the node records all that the node held. An edit of the labels of the original records the labels only. Without
   * it, the view adds nothing for this node.
   */
  carried?: ContentDTO;
  /** The place of this node among the merges into its original. Absent counts as 0. */
  order?: number;
  /**
   * Every reader leaves the node out. A merge sets it on a merged node in the category of the
   * new original, which the node cannot name. The node stays in the store: another person can
   * keep text under it at the same time, and a removal would take that text with it.
   */
  hidden?: true;
  /**
   * A person removed the node, and every reader leaves it out. The value is the original that
   * the node named then: the node goes only when that original goes. The node stays in the
   * store until then: another person can remove the original at the same time, and the node
   * then becomes a node again.
   */
  removed?: NodeRefDTO;
}

/** `source` is the prerequisite of `target`. */
export interface EdgeDTO {
  source: Id;
  target: Id;
}

/**
 * One canvas of nodes. A tree is a group of linked nodes on it and has no
 * record of its own: a node without links is a tree of one.
 */
export interface CategoryDTO {
  name: string;
  /** Pinned categories appear together on the board. */
  pinned: boolean;
  /** `"ref" in node` tells a reference from a node. */
  nodes: Record<Id, NodeDTO | ReferenceDTO>;
  edges: Record<Id, EdgeDTO>;
}

/** The sizes of a text on the canvas: a heading names a tree, and a note states a requirement. */
export const TEXT_SIZES = ["heading", "note"] as const;

export type TextSize = (typeof TEXT_SIZES)[number];

/**
 * A text on the canvas of a category. It belongs to no tree and takes no part
 * in prerequisites, labels or the search.
 *
 * The texts of every category stay in one group of the library, and each one
 * names its category. A group inside the category would have to exist before
 * a peer adds its first text, and two peers that create it at once would lose
 * one of the texts.
 */
export interface TextDTO {
  categoryId: Id;
  text: string;
  x: number;
  y: number;
  size: TextSize;
}

/** `device` is the look without a theme: it follows the light or dark setting of the device. */
export const THEME_PRESETS = ["device", "paper", "night", "parchment", "contrast"] as const;

export type ThemePreset = (typeof THEME_PRESETS)[number];

/** The colours of the canvas that a theme sets. */
export const THEME_COLOURS = [
  "background",
  "node",
  "text",
  "link",
  "ink",
  "selected",
  "requires",
  "unlocks",
] as const;

export type ThemeColour = (typeof THEME_COLOURS)[number];

/** A colour of a theme or of a label: `#rrggbb`. */
export const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** The colour that a label reads with when its own is not `#rrggbb`. */
export const DEFAULT_LABEL_COLOUR = "#495057";

/**
 * How the canvas of a library looks. A colour given here, as `#rrggbb`,
 * replaces that colour of the pre-made theme. The `device` preset uses none.
 *
 * The colours stay flat beside `preset` and `grid`, one key each. A nested
 * group would have to exist before a peer sets its first colour, and two peers
 * that create it at once would lose one of the colours.
 */
export interface ThemeDTO extends Partial<Record<ThemeColour, string>> {
  preset: ThemePreset;
  /** Whether the canvas draws its grid. */
  grid: boolean;
}

/** The theme of a library that has not set one. */
export const DEFAULT_THEME: Readonly<ThemeDTO> = Object.freeze({ preset: "device", grid: true });

/** A theme that the library keeps under a name: a pre-made theme and the colours that replace its own. */
export interface SavedThemeDTO extends Partial<Record<ThemeColour, string>> {
  name: string;
  preset: ThemePreset;
}

export interface LibraryDTO {
  meta: { name: string };
  theme: ThemeDTO;
  themes: Record<Id, SavedThemeDTO>;
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
  /** A reader leaves out a text whose category is gone. */
  texts: Record<Id, TextDTO>;
  /** By category id and node id of the reference. A reference that a person added is left out. */
  merged: Record<Id, Record<Id, MergedDTO>>;
}

export const FILE_VERSION = 1;

export interface LibraryFileDTO {
  version: typeof FILE_VERSION;
  /** An export of one category leaves it out, and so does a file from before themes. */
  theme?: ThemeDTO;
  /** An export of one category leaves them out, and so does a file from before saved themes. */
  themes?: Record<Id, SavedThemeDTO>;
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
  /** A file from before texts leaves them out. */
  texts?: Record<Id, TextDTO>;
}

/** Whether the history of a library holds a step to undo, and a step to redo. */
export interface HistoryDTO {
  undo: boolean;
  redo: boolean;
}

/** The nodes linked to one node: the ones it requires and the ones it unlocks. */
export interface NeighboursDTO {
  requires: Id[];
  unlocks: Id[];
}

/** How the canvas marks one node or one link. */
export interface HighlightDTO {
  /**
   * Where it stands for the chosen label: a next step, or neither a next step
   * nor a node with the label. Null when no label is chosen, and on a node
   * that carries the label.
   */
  step: "next" | "dim" | null;
  /**
   * On a node: the selected node requires it, or unlocks it. A link of the
   * selected node takes the relation of the node at its other end.
   */
  relation: keyof NeighboursDTO | null;
}

/** The marks of every node and link of one category, by id. */
export interface HighlightsDTO {
  nodes: Record<Id, HighlightDTO>;
  edges: Record<Id, HighlightDTO>;
}

/** The node that holds what a node shows: the node itself, or the original of a reference. */
export interface OriginDTO extends NodeRefDTO {
  node: NodeDTO;
}

/** The place of a match in a text. */
export interface MatchDTO {
  start: number;
  length: number;
}

/** A category whose name matches a search. */
export interface CategoryHitDTO extends MatchDTO {
  categoryId: Id;
}

/** A node that matches a search. */
export interface NodeHitDTO extends MatchDTO {
  categoryId: Id;
  nodeId: Id;
  /** The text that holds the match. */
  field: "name" | "description";
}

export interface SearchResultDTO {
  categories: CategoryHitDTO[];
  /** Matches by name come before matches by description only. */
  nodes: NodeHitDTO[];
}

/** Where a category sits on the board. */
export interface BoardCategoryDTO {
  categoryId: Id;
  /** The top left corner of the category's area: the place of its heading. */
  x: number;
  y: number;
  /** The offset to add to each node position and each text position of the category. */
  dx: number;
  dy: number;
}

/** What the canvas paints with. */
export interface PaletteDTO {
  /** Null when the canvas follows the device. */
  colours: Record<ThemeColour, string> | null;
  /** Each pair of colours that is hard to tell apart where one lies on the other. */
  lowContrast: Array<[ThemeColour, ThemeColour]>;
}

/** The themes of a library that a person can take beside the pre-made ones. */
export interface ThemeChoicesDTO {
  /** The pre-made theme in use with none of its colours replaced. Null when the colours in use differ from every one. */
  preset: ThemePreset | null;
  /** The saved themes in name order. `current` marks the one whose colours are in use. */
  saved: Array<{ id: Id; name: string; current: boolean }>;
  /**
   * `current`: the colours in use match no pre-made and no saved theme.
   * `kept`: the library keeps such colours from before the last change of theme.
   */
  unsaved: "current" | "kept" | null;
}

/** A rectangle on the canvas, in the units of node positions. */
export interface AreaDTO {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type UpdateNodeDict = Partial<Pick<NodeDTO, "name" | "description" | "x" | "y">>;

export type UpdateLabelDict = Partial<LabelDTO>;

export type UpdateTextDict = Partial<Omit<TextDTO, "categoryId">>;

/** The request breaks a rule of the library: a link that closes a loop. */
export class ConflictError extends RefusalError {}

/** The file is not a library export. */
export class InvalidFileError extends RefusalError {}

/** A place in the library and the value it takes. A path the library does not have is a type error. */
export type StoreWrite =
  | [path: readonly ["meta", "name"], value: string]
  | [path: readonly ["theme", "preset"], value: ThemePreset]
  | [path: readonly ["theme", "grid"], value: boolean]
  | [path: readonly ["theme", ThemeColour], value: string]
  | [path: readonly ["themes", Id], value: SavedThemeDTO]
  | [path: readonly ["categories", Id], value: CategoryDTO]
  | [path: readonly ["categories", Id, "name"], value: string]
  | [path: readonly ["categories", Id, "pinned"], value: boolean]
  | [path: readonly ["categories", Id, "nodes", Id], value: NodeDTO | ReferenceDTO]
  | [path: readonly ["categories", Id, "nodes", Id, "name" | "description"], value: string]
  | [path: readonly ["categories", Id, "nodes", Id, "x" | "y"], value: number]
  | [path: readonly ["categories", Id, "nodes", Id, "labels", Id], value: true]
  | [path: readonly ["categories", Id, "nodes", Id, "shape"], value: NodeShape]
  | [path: readonly ["categories", Id, "nodes", Id, "ref"], value: NodeRefDTO]
  | [path: readonly ["categories", Id, "nodes", Id, "carried"], value: ContentDTO]
  | [path: readonly ["categories", Id, "nodes", Id, "order"], value: number]
  | [path: readonly ["categories", Id, "nodes", Id, "hidden"], value: true]
  | [path: readonly ["categories", Id, "nodes", Id, "removed"], value: NodeRefDTO]
  | [path: readonly ["categories", Id, "edges", Id], value: EdgeDTO]
  | [path: readonly ["labels", Id], value: LabelDTO]
  | [path: readonly ["labels", Id, keyof LabelDTO], value: string]
  | [path: readonly ["texts", Id], value: TextDTO]
  | [path: readonly ["texts", Id, "text"], value: string]
  | [path: readonly ["texts", Id, "x" | "y"], value: number]
  | [path: readonly ["texts", Id, "size"], value: TextSize];

/**
 * A place in the library that holds a whole record, one label of a node, the
 * shape of a node, the original of a reference, a mark of a hidden or removed
 * merged node, or one colour of the theme.
 */
export type StorePath =
  | readonly ["theme", ThemeColour]
  | readonly ["themes", Id]
  | readonly ["categories", Id]
  | readonly ["categories", Id, "nodes", Id]
  | readonly ["categories", Id, "nodes", Id, "labels", Id]
  | readonly ["categories", Id, "nodes", Id, "shape"]
  | readonly ["categories", Id, "nodes", Id, "ref"]
  | readonly ["categories", Id, "nodes", Id, "hidden"]
  | readonly ["categories", Id, "nodes", Id, "removed"]
  | readonly ["categories", Id, "edges", Id]
  | readonly ["labels", Id]
  | readonly ["texts", Id];

export interface StoreWriterProtocol {
  /**
   * Sets the value at the path. Does nothing when a parent on the path is gone.
   * A reference written over a node leaves what that node holds under it, marked as carried.
   */
  put(...write: StoreWrite): void;
  remove(path: StorePath): void;
}

export interface LibraryStoreProtocol {
  /** The same object until the library changes. */
  read(): LibraryDTO;
  /** The listener runs after every change to the content and after every undo and redo. */
  subscribe(listener: () => void): () => void;
  /** Peers receive the writes of one batch together. A batch is one step of the history. */
  batch(write: (writer: StoreWriterProtocol) => void): void;
  /** A batch that is no step of the history, and that leaves the steps to redo in place. */
  batchUnrecorded(write: (writer: StoreWriterProtocol) => void): void;
  history(): HistoryDTO;
  /**
   * Ends the step in progress, so that the next batch is a step of its own.
   * Returns the number of the step that undo would take back, and 0 with no
   * step. A new step gets a higher number than every step before it.
   */
  endStep(): number;
  /**
   * Takes back the last step that changes the content, among the steps with a
   * number above `after`. Leaves the changes of peers in place. Tells whether
   * the content changed.
   */
  undo(after?: number): boolean;
  /** Makes the change of the last undo again. Does nothing with no step. */
  redo(): void;
  /** Ends the sharing session before it, when there is one. */
  share(room: string, key: string, onPeers: (count: number) => void): void;
  stopSharing(): void;
  /** Resolves when the store holds what the device kept of the library. */
  loaded(): Promise<void>;
  /** Ends the sharing session and tells no listener after it. The history stays for the next open, for the last eight libraries that closed. */
  close(): void;
}

export interface LibraryStoresProtocol {
  /** A library that was closed opens with the history it had, and holds what the device kept since. */
  open(id: Id): LibraryStoreProtocol;
  /** Deletes the copy of the library on this device, and its history. */
  destroy(id: Id): Promise<void>;
}

/** A file the person chose to import, before it is checked. */
export interface ChosenFileDTO {
  name: string;
  text: string;
}

export interface FilePortProtocol {
  /** Asks the person for a file. Null when the person cancels. */
  choose(): Promise<ChosenFileDTO | null>;
  /** Raises `InvalidFileError`. */
  parse(text: string): LibraryFileDTO;
  download(filename: string, file: LibraryFileDTO): void;
}

/** The example library that comes with the app. */
export interface ExampleLibraryProtocol {
  load(): Promise<LibraryFileDTO>;
}

/** The operations that read a library and change nothing. */
export interface LibraryReaderProtocol {
  /** False when the edge would close a cycle, or when `target` is a reference. */
  canConnect(categoryId: Id, source: Id, target: Id): boolean;
  /**
   * The link to offer for a node held at `at`: the link with its nearest node,
   * from the upper of the two to the lower. Null when that node is too far,
   * the two are linked already, or the link would close a cycle.
   */
  nearLink(categoryId: Id, nodeId: Id, at: { x: number; y: number }): EdgeDTO | null;
  /** Null when the node is gone, or when it is a reference whose original is gone. */
  origin(categoryId: Id, nodeId: Id): OriginDTO | null;
  /**
   * A next step is a node without the label that has at least one prerequisite
   * carrying it, or a link from such a prerequisite. A reference carries the
   * labels of its original. Empty when the category is gone.
   */
  highlights(categoryId: Id, labelId: Id | null, selectedNodeId: Id | null): HighlightsDTO;
  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO;
  /** Ignores case. An empty query matches nothing. */
  search(query: string): SearchResultDTO;
  /** Every pinned category, laid out side by side. */
  board(): BoardCategoryDTO[];
  themeChoices(): ThemeChoicesDTO;
  palette(): PaletteDTO;
}

/** The operations that read a library and the operations that change it. */
export interface LibraryServiceProtocol extends LibraryReaderProtocol {
  addCategory(name: string): Id;
  renameCategory(id: Id, name: string): void;
  setPinned(id: Id, pinned: boolean): void;
  deleteCategory(id: Id): void;

  addNode(categoryId: Id, at: { x: number; y: number }): Id;
  /**
   * Adds a reference to `original`. Raises `ConflictError` unless `original`
   * is a node of another category that is not a reference itself.
   */
  addReference(categoryId: Id, original: NodeRefDTO, at: { x: number; y: number }): Id;
  /**
   * Adds a reference to `original` as a prerequisite of the node `at`: in a
   * free place one row above the node, with a link to it. Raises
   * `ConflictError` as `addReference` does, and when `at` names no node or a
   * reference.
   */
  requireOriginal(at: NodeRefDTO, original: NodeRefDTO): Id;
  /**
   * Turns `duplicate` into a reference to `original`, and keeps its place and
   * the links from it. `original` gains the labels of `duplicate`. Readers show on it each
   * paragraph of the description of `duplicate` that it lacks. A reference to `duplicate` becomes a
   * reference to `original`. In the category of `original` such a reference
   * goes, and `original` takes the links from it. Raises `ConflictError`
   * unless the two are nodes of different categories and neither is a
   * reference, and when `duplicate` has prerequisites.
   */
  mergeNodes(original: NodeRefDTO, duplicate: NodeRefDTO): void;
  /** Raises `ConflictError` when `data` changes the name or the description of a reference. */
  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void;
  moveNode(categoryId: Id, nodeId: Id, at: { x: number; y: number }): void;
  /** No shape makes the node a rectangle again. Raises `ConflictError` for a reference. */
  setNodeShape(categoryId: Id, nodeId: Id, shape: NodeShape | undefined): void;
  deleteNode(categoryId: Id, nodeId: Id): void;
  /** Raises `ConflictError` when `canConnect` is false. */
  connect(categoryId: Id, source: Id, target: Id): void;
  disconnect(categoryId: Id, edgeId: Id): void;
  /**
   * Moves the nodes of a category into rows: a node sits below everything it
   * requires. The rows fill `area` when the nodes fit in it and run past it
   * when they do not. Each text of the category moves with the node nearest
   * to it.
   */
  arrangeNodes(categoryId: Id, area: AreaDTO): void;

  addLabel(data: LabelDTO): Id;
  updateLabel(id: Id, data: UpdateLabelDict): void;
  deleteLabel(id: Id): void;
  /** Raises `ConflictError` on a reference. */
  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void;

  addText(categoryId: Id, size: TextSize, at: { x: number; y: number }): Id;
  updateText(id: Id, data: UpdateTextDict): void;
  moveText(id: Id, at: { x: number; y: number }): void;
  deleteText(id: Id): void;

  /**
   * Takes the colours of a pre-made theme and drops every replaced colour.
   * Unsaved colours in use stay in the library as the one unsaved theme.
   */
  setThemePreset(preset: ThemePreset): void;
  /** Takes the colours of a saved theme. Unsaved colours in use stay in the library as the one unsaved theme. */
  setSavedTheme(id: Id): void;
  /** Takes the colours of the unsaved theme that the library keeps. Does nothing when the colours in use are unsaved. */
  restoreUnsavedTheme(): void;
  /**
   * Saves the colours in use under `name` and drops the unsaved theme. A saved
   * theme of the same name takes the colours. Does nothing when the name is blank.
   */
  saveTheme(name: string): void;
  /** Deletes a saved theme. The colours in use stay. */
  deleteTheme(id: Id): void;
  /**
   * Replaces one colour of the pre-made theme with `value`, a `#rrggbb` colour.
   * `null` takes the colour of the pre-made theme back.
   */
  setThemeColour(colour: ThemeColour, value: string | null): void;
  setGrid(on: boolean): void;
}

/** The operations that read and change the theme of a library. */
export type LibraryThemeProtocol = Pick<
  LibraryServiceProtocol,
  | "palette"
  | "themeChoices"
  | "setThemePreset"
  | "setSavedTheme"
  | "restoreUnsavedTheme"
  | "saveTheme"
  | "deleteTheme"
  | "setThemeColour"
  | "setGrid"
>;

/**
 * The operations of a person who looks at a library and may not change its
 * content: they read it, move its nodes and its texts, and change its theme.
 */
export type ViewedLibraryServiceProtocol = LibraryReaderProtocol &
  LibraryThemeProtocol &
  Pick<LibraryServiceProtocol, "arrangeNodes" | "moveNode" | "moveText">;
