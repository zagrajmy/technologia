export type Id = string;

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

export interface NodeDTO {
  name: string;
  description: string;
  x: number;
  y: number;
  /** Set of label ids. */
  labels: Record<Id, true>;
}

/**
 * A node that stands for a node of another category, its original. It shows
 * the name and the labels of the original and keeps only its own position.
 */
export interface ReferenceDTO {
  x: number;
  y: number;
  ref: NodeRefDTO;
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

export interface LibraryDTO {
  meta: { name: string };
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
}

export const FILE_VERSION = 1;

export interface LibraryFileDTO {
  version: typeof FILE_VERSION;
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
}

// Workspace: the libraries on this device and the open one.

export interface LibraryRefDTO {
  id: Id;
  name: string;
}

/** What a share link carries. `room` and `key` live for one sharing session. */
export interface ShareTicketDTO {
  lib: Id;
  room: string;
  key: string;
}

export interface ShareDTO {
  ticket: ShareTicketDTO;
  peers: number;
}

export interface WorkspaceDTO {
  libraries: LibraryRefDTO[];
  currentId: Id;
  library: LibraryDTO;
  share: ShareDTO | null;
}

/** What a label leads to next: the nodes, and the links that lead to them. */
export interface NextStepsDTO {
  nodes: Id[];
  edges: Id[];
}

/** The nodes linked to one node: the ones it requires and the ones it unlocks. */
export interface NeighboursDTO {
  requires: Id[];
  unlocks: Id[];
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
  /** The offset to add to each node position of the category. */
  dx: number;
  dy: number;
}

/** A rectangle on the canvas, in the units of node positions. */
export interface AreaDTO {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Write shapes

export type UpdateNodeDict = Partial<Pick<NodeDTO, "name" | "description" | "x" | "y">>;
export type UpdateLabelDict = Partial<LabelDTO>;

// Errors

/** The request breaks a rule of the library: a link that closes a loop. */
export class ConflictError extends Error {}

/** The file is not a library export. */
export class InvalidFileError extends Error {}

// Store protocols

/** A place in the library and the value it takes. A path the library does not have is a type error. */
export type StoreWrite =
  | [path: readonly ["meta", "name"], value: string]
  | [path: readonly ["categories", Id], value: CategoryDTO]
  | [path: readonly ["categories", Id, "name"], value: string]
  | [path: readonly ["categories", Id, "pinned"], value: boolean]
  | [path: readonly ["categories", Id, "nodes", Id], value: NodeDTO | ReferenceDTO]
  | [path: readonly ["categories", Id, "nodes", Id, "name" | "description"], value: string]
  | [path: readonly ["categories", Id, "nodes", Id, "x" | "y"], value: number]
  | [path: readonly ["categories", Id, "nodes", Id, "labels", Id], value: true]
  | [path: readonly ["categories", Id, "nodes", Id, "ref"], value: NodeRefDTO]
  | [path: readonly ["categories", Id, "edges", Id], value: EdgeDTO]
  | [path: readonly ["labels", Id], value: LabelDTO]
  | [path: readonly ["labels", Id, keyof LabelDTO], value: string];

/** A place in the library that holds a whole record, one label of a node, or the original of a reference. */
export type StorePath =
  | readonly ["categories", Id]
  | readonly ["categories", Id, "nodes", Id]
  | readonly ["categories", Id, "nodes", Id, "labels", Id]
  | readonly ["categories", Id, "nodes", Id, "ref"]
  | readonly ["categories", Id, "edges", Id]
  | readonly ["labels", Id];

export interface StoreWriterProtocol {
  /** Sets the value at the path. Does nothing when a parent on the path is gone. */
  put(...write: StoreWrite): void;
  remove(path: StorePath): void;
}

export interface LibraryStoreProtocol {
  /** The same object until the library changes. */
  read(): LibraryDTO;
  subscribe(listener: () => void): () => void;
  /** Peers receive the writes of one batch together. */
  batch(write: (writer: StoreWriterProtocol) => void): void;
  share(room: string, key: string, onPeers: (count: number) => void): void;
  stopSharing(): void;
  close(): void;
}

export interface LibraryStoresProtocol {
  open(id: Id): LibraryStoreProtocol;
  /** Deletes the copy of the library on this device. */
  destroy(id: Id): Promise<void>;
}

/** The list and the open library are stored apart, so opening a library does not rewrite the list. */
export interface LibraryIndexProtocol {
  libraries(): LibraryRefDTO[];
  saveLibraries(libraries: LibraryRefDTO[]): void;
  currentId(): Id | null;
  saveCurrentId(id: Id): void;
  /** Calls `listener` when another tab saves the list of libraries. */
  subscribe(listener: () => void): () => void;
}

export interface FilePortProtocol {
  /** Raises `InvalidFileError`. */
  parse(text: string): LibraryFileDTO;
  download(filename: string, file: LibraryFileDTO): void;
}

// Service protocols

export interface WorkspaceServiceProtocol {
  /** The same object until anything in the workspace changes. */
  state(): WorkspaceDTO;
  subscribe(listener: () => void): () => void;
  createLibrary(name: string): void;
  openLibrary(id: Id): void;
  renameLibrary(name: string): void;
  /**
   * Deletes a library from this device, and opens another one when it was the
   * open one. Does nothing when the list no longer holds `id`.
   */
  deleteLibrary(id: Id): Promise<void>;
  share(): void;
  stopSharing(): void;
  /** Opens the library a share link names and connects to its peers. */
  join(ticket: ShareTicketDTO): void;
  exportLibrary(): void;
  exportCategory(categoryId: Id): void;
  /** Adds the file's content to the open library. Raises `InvalidFileError`. */
  importFile(text: string): void;
}

export interface LibraryServiceProtocol {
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
   * Turns `duplicate` into a reference to `original`, and keeps its place and
   * the links from it. `original` gains the labels of `duplicate`, and its
   * description when the two differ. A reference to `duplicate` becomes a
   * reference to `original`. In the category of `original` such a reference
   * goes, and `original` takes the links from it. Raises `ConflictError`
   * unless the two are nodes of different categories and neither is a
   * reference, and when `duplicate` has prerequisites.
   */
  mergeNodes(original: NodeRefDTO, duplicate: NodeRefDTO): void;
  /** Raises `ConflictError` when `data` changes the name or the description of a reference. */
  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void;
  deleteNode(categoryId: Id, nodeId: Id): void;
  /** False when the edge would close a cycle, or when `target` is a reference. */
  canConnect(categoryId: Id, source: Id, target: Id): boolean;
  /** Raises `ConflictError` when `canConnect` is false. */
  connect(categoryId: Id, source: Id, target: Id): void;
  disconnect(categoryId: Id, edgeId: Id): void;
  /**
   * Moves the nodes of a category into rows: a node sits below everything it
   * requires. The rows fill `area` when the nodes fit in it and run past it
   * when they do not.
   */
  arrangeNodes(categoryId: Id, area: AreaDTO): void;

  addLabel(data: LabelDTO): Id;
  updateLabel(id: Id, data: UpdateLabelDict): void;
  deleteLabel(id: Id): void;
  /** Raises `ConflictError` on a reference. */
  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void;

  /** Null when the node is gone, or when it is a reference whose original is gone. */
  origin(categoryId: Id, nodeId: Id): OriginDTO | null;
  /**
   * Nodes without the label that have at least one prerequisite carrying it,
   * and the links from those prerequisites. A reference carries the labels of
   * its original.
   */
  nextSteps(categoryId: Id, labelId: Id): NextStepsDTO;
  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO;
  /** Ignores case. An empty query matches nothing. */
  search(query: string): SearchResultDTO;
  /** Every pinned category, laid out side by side. */
  board(): BoardCategoryDTO[];
}

export interface ServicesProtocol {
  workspace: WorkspaceServiceProtocol;
  library: LibraryServiceProtocol;
}
