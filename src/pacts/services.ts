import {
  type Id,
  type LabelDTO,
  type NodeRefDTO,
  type NodeShape,
  type EdgeDTO,
  type TextSize,
  type ThemePreset,
  type ThemeColour,
  type LibraryDTO,
  type NeighboursDTO,
  type HighlightsDTO,
  type OriginDTO,
  type SearchResultDTO,
  type BoardCategoryDTO,
  type PaletteDTO,
  type ThemeChoicesDTO,
  type AreaDTO,
  type UpdateNodeDict,
  type UpdateLabelDict,
  type UpdateTextDict,
} from "./library";
import {
  type OwnerDTO,
  type OwnerAccessDTO,
  type LoginDTO,
  type NewOwnerDTO,
  type LoginStateDTO,
} from "./owners";
import {
  type ListedLibraryDTO,
  type SavedLibraryDTO,
  type LoadMode,
  type LibraryCopyDTO,
  type ReviewDTO,
} from "./saved";
import { type ShareTicketDTO, type WorkspaceDTO } from "./workspace";

export interface WorkspaceServiceProtocol {
  /** The same object until anything in the workspace changes. */
  state(): WorkspaceDTO;
  subscribe(listener: () => void): () => void;
  createLibrary(name: string): void;
  openLibrary(id: Id): void;
  renameLibrary(name: string): void;
  /** Takes back the last step that this device made in the open library, when there is one. */
  undo(): void;
  /** Makes the change of the last undo again, when there is one. */
  redo(): void;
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
  /**
   * Asks the person for a file and adds its content to the open library.
   * Returns the file name, or null when the person cancels. Raises `InvalidFileError`.
   */
  importFile(): Promise<string | null>;
  /** The libraries the save service keeps for the logged-in owner. Rejects with `NotLoggedInError`. */
  savedLibraries(): Promise<ListedLibraryDTO[]>;
  /**
   * What a save of the open library changes in the stored copy. Null when
   * another library opens before the device gives its copy. Rejects with
   * `NotLoggedInError`.
   */
  reviewSave(): Promise<ReviewDTO | null>;
  /**
   * Saves the open library to the save service, in place of the stored copy
   * `reviewed`, which is null when the review found none. Saves nothing when
   * another library opens before the device gives its copy. Rejects with
   * `StaleCopyError` when the service holds another copy, or when the open
   * library changed after the last review compared it, or with
   * `SaveLimitError` or `NotLoggedInError`.
   */
  saveOnline(reviewed: string | null): Promise<void>;
  /**
   * Opens a library that this device holds, and tells what a load of its
   * saved library changes in it. Null when this device does not hold it, or
   * when another library opens before the device gives its copy. Rejects with
   * `NotSavedError` or `NotLoggedInError`.
   */
  reviewLoad(id: Id): Promise<ReviewDTO | null>;
  /**
   * Opens a saved library. Rejects with `NotSavedError` when the save service
   * no longer holds it, with `StaleCopyError` when it holds another copy than
   * `reviewed`, or when a replace finds the copy on this device changed after
   * the last review compared it, or with `NotLoggedInError`. `reviewed` is
   * null when no review compared a copy, and then a replace needs none.
   */
  loadSaved(id: Id, mode: LoadMode, reviewed: string | null): Promise<void>;
  /** Deletes a library from the save service. The copy on this device stays. Rejects with `NotLoggedInError`. */
  deleteSaved(id: Id): Promise<void>;
  /**
   * Turns the view link of a saved library on and gives its token. A link
   * that is turned on again has a new token. Rejects with `NotSavedError` or
   * `NotLoggedInError`.
   */
  openViewLink(id: Id): Promise<string>;
  /** Turns the view link of a saved library off. Rejects with `NotSavedError` or `NotLoggedInError`. */
  closeViewLink(id: Id): Promise<void>;
  /**
   * The saved library of a view link. Null when no link has `token`. Rejects
   * with `TooManyViewsError`.
   */
  view(token: string): Promise<LibraryCopyDTO | null>;
  /** Opens a new library on this device that holds the content of `copy`. */
  addCopy(copy: LibraryCopyDTO): Promise<void>;
  /** Opens a new library on this device that holds the example library. */
  addExample(): Promise<void>;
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

/** The owners of the save service. */
export interface OwnerServiceProtocol {
  /** The options for a new passkey. Raises `TooManyOwnersError`. */
  beginCreation(address: string): Promise<object>;
  /**
   * Creates the owner with a set of recovery codes and logs them in. The
   * passkey gets `label`, without the spaces around it and cut to
   * `PASSKEY_LABEL_LETTERS`. Raises `TooManyOwnersError` or `PasskeyError`.
   */
  finishCreation(address: string, response: unknown, label: string): Promise<NewOwnerDTO>;
  /** The options to log in with any passkey of the site. */
  beginLogin(): Promise<object>;
  /** Raises `PasskeyError`. */
  finishLogin(response: unknown): Promise<LoginDTO>;
  /** Logs in the owner of a recovery code. The code works once. Raises `RecoveryCodeError`. */
  loginWithCode(code: string): Promise<LoginDTO>;
  access(ownerId: Id): Promise<OwnerAccessDTO>;
  /** The options for one more passkey of the owner. */
  beginPasskey(ownerId: Id): Promise<object>;
  /** Saves the passkey with `label`, cut as in `finishCreation`. Raises `PasskeyError`. */
  finishPasskey(ownerId: Id, response: unknown, label: string): Promise<void>;
  /** Gives a passkey of the owner another label, cut as in `finishCreation`. */
  labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void>;
  /** Removes any passkey of the owner but the last. Raises `LastPasskeyError`. */
  removePasskey(ownerId: Id, credentialId: string): Promise<void>;
  /** Makes a new set of recovery codes and cancels the old set. */
  newCodes(ownerId: Id): Promise<string[]>;
  /** The owner a login token proves. Null when the login is unknown or ended. */
  owner(token: string): Promise<OwnerDTO | null>;
  logout(token: string): Promise<void>;
}

/** The saved libraries of the save service. */
export interface SavedLibraryServiceProtocol {
  list(ownerId: Id): Promise<ListedLibraryDTO[]>;
  /**
   * Stores `text`, an export file, in place of the stored copy that `seen`
   * names, and gives the revision of the new copy. Raises `InvalidFileError`,
   * `SaveLimitError`, or `StaleCopyError` when the service holds another copy.
   */
  save(ownerId: Id, id: Id, name: string, seen: string | null, text: string): Promise<string>;
  load(ownerId: Id, id: Id): Promise<SavedLibraryDTO | null>;
  delete(ownerId: Id, id: Id): Promise<void>;
  /**
   * Turns the view link of a saved library on and gives its token. A link
   * that is turned on again has a new token. Raises `NotSavedError`.
   */
  openView(ownerId: Id, id: Id): Promise<string>;
  /** Turns the view link of a saved library off. Raises `NotSavedError`. */
  closeView(ownerId: Id, id: Id): Promise<void>;
  /**
   * The library a view link shows. Null when no link has `token`. Raises
   * `TooManyViewsError` when `address` asked too often.
   */
  view(address: string, token: string): Promise<LibraryCopyDTO | null>;
}

/** The login of the app at the save service. */
export interface LoginServiceProtocol {
  /** The same object until the login changes. */
  state(): LoginStateDTO;
  subscribe(listener: () => void): () => void;
  /**
   * Creates an owner with a new passkey that has `label`, and logs them in.
   * Gives the recovery codes, or null when the person cancels. Rejects with
   * `TooManyOwnersError` or `PasskeyError`.
   */
  create(label: string): Promise<string[] | null>;
  /** Rejects with `PasskeyError`. */
  login(): Promise<void>;
  /** Logs in with a recovery code. Rejects with `RecoveryCodeError`. */
  recover(code: string): Promise<void>;
  logout(): Promise<void>;
  access(): Promise<OwnerAccessDTO>;
  /** False when the person cancels. Rejects with `PasskeyError`. */
  addPasskey(label: string): Promise<boolean>;
  labelPasskey(id: string, label: string): Promise<void>;
  /** Rejects with `LastPasskeyError`. */
  removePasskey(id: string): Promise<void>;
  newCodes(): Promise<string[]>;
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
export interface LibraryViewerProtocol
  extends
    LibraryReaderProtocol,
    LibraryThemeProtocol,
    Pick<LibraryServiceProtocol, "arrangeNodes"> {
  moveNode(categoryId: Id, nodeId: Id, at: { x: number; y: number }): void;
  moveText(id: Id, at: { x: number; y: number }): void;
}

/**
 * A library whose content takes no change, such as the one of a view link.
 * Its nodes and its texts move and its theme changes in memory, and nothing
 * keeps these changes.
 */
export interface ReadOnlyLibraryProtocol {
  /** The same object until a node or a text moves, or the theme changes. */
  read(): LibraryDTO;
  /** The listener runs after every move and every change of the theme. */
  subscribe(listener: () => void): () => void;
  /** The library as it now stands, with the moves and the theme. */
  copy(): LibraryCopyDTO;
  service: LibraryViewerProtocol;
}

export interface ServicesProtocol {
  workspace: WorkspaceServiceProtocol;
  library: LibraryServiceProtocol;
  login: LoginServiceProtocol;
  /** Shows the content of `copy` in a library that takes no change but a move and a change of the theme. */
  readOnly(copy: LibraryCopyDTO): ReadOnlyLibraryProtocol;
}
