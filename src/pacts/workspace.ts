import { type Id } from "./common";
import { type LibraryDTO, type HistoryDTO } from "./library";
import {
  type ListedLibraryDTO,
  type LoadMode,
  type LibraryCopyDTO,
  type ReviewDTO,
  type ViewedCopyDTO,
  type ViewLink,
} from "./saved";

export interface LibraryRefDTO {
  id: Id;
  name: string;
  /** The stored copy of the save service that this device last saved, loaded or found equal to its own. */
  revision?: string;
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
  history: HistoryDTO;
}

/** The list and the open library are stored apart, so opening a library does not rewrite the list. */
export interface LibraryIndexProtocol {
  /** The stored list, or `null` when nothing readable is stored. An empty list is a list. */
  libraries(): LibraryRefDTO[] | null;
  saveLibraries(libraries: LibraryRefDTO[]): void;
  currentId(): Id | null;
  saveCurrentId(id: Id): void;
  /** Calls `listener` when another tab saves the list of libraries. */
  subscribe(listener: () => void): () => void;
}

/** Undo and redo among the steps made since a field took the focus, and among no other. */
export interface FieldHistoryProtocol {
  undo(): void;
  /** Makes the change of the last undo of this field again, when there is one. */
  redo(): void;
}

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
   * Runs `change` as a step of its own and gives the undo of that step, or null
   * when `change` wrote nothing. The undo does nothing after a later step, or
   * while another library is open.
   */
  stepUndo(change: () => void): (() => void) | null;
  /** Starts the history of one field of the open library, when the field takes the focus. */
  fieldHistory(): FieldHistoryProtocol;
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
   * The saved library of a view link. Null when no such link exists. Rejects
   * with `TooManyRequestsError`.
   */
  loadViewed(link: ViewLink): Promise<ViewedCopyDTO | null>;
  /**
   * Gives the view link of a saved library a name, or none with the empty
   * text. Rejects with `ViewLinkNameError`, `NotNameableError`,
   * `NotSavedError` or `NotLoggedInError`.
   */
  nameViewLink(id: Id, name: string): Promise<void>;
  /** Opens a new library on this device that holds the content of `copy`. */
  addCopy(copy: LibraryCopyDTO): Promise<void>;
  /** Opens a new library on this device that holds the example library. */
  addExample(): Promise<void>;
}
