export type Id = string;

// Library content. The store snapshot and the export file share these shapes.

export interface LabelDTO {
  name: string;
  /** One emoji or character drawn on a node in place of the label name. */
  sign: string;
  colour: string;
}

export interface NodeDTO {
  name: string;
  description: string;
  x: number;
  y: number;
  /** Set of label ids. */
  labels: Record<Id, true>;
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
  nodes: Record<Id, NodeDTO>;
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

export interface LibraryIndexDTO {
  libraries: LibraryRefDTO[];
  currentId: Id | null;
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

export type Json = string | number | boolean | { [key: string]: Json };
export type Path = readonly string[];

export interface StoreWriterProtocol {
  /** Sets the value at `path`. Does nothing when a parent on the path is gone. */
  put(path: Path, value: Json): void;
  remove(path: Path): void;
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

export interface LibraryIndexProtocol {
  load(): LibraryIndexDTO;
  save(index: LibraryIndexDTO): void;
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
  /** Deletes the open library from this device and opens another one. */
  deleteLibrary(): Promise<void>;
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
  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void;
  deleteNode(categoryId: Id, nodeId: Id): void;
  canConnect(categoryId: Id, source: Id, target: Id): boolean;
  /** Raises `ConflictError` when the edge would close a cycle. */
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
  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void;

  /** Nodes without the label that have at least one prerequisite carrying it. */
  nextNodes(categoryId: Id, labelId: Id): Id[];
  /** Every pinned category, laid out side by side. */
  board(): BoardCategoryDTO[];
}

export interface ServicesProtocol {
  workspace: WorkspaceServiceProtocol;
  library: LibraryServiceProtocol;
}
