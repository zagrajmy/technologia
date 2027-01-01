import { type Id, RefusalError } from "./common";
import { type LibraryDTO, type LibraryFileDTO, type ViewedLibraryServiceProtocol } from "./library";

// The save service and the app share these shapes.

/** A library the save service keeps for an owner, without its content. */
export interface SavedLibraryRefDTO {
  id: Id;
  name: string;
  /** Names one stored copy. Every save makes a new one. */
  revision: string;
}

/** A saved library in the list of its owner. */
export interface ListedLibraryDTO extends SavedLibraryRefDTO {
  /** The token of the view link. Null while the link is off. */
  viewToken: string | null;
  /** The name that the owner gave the view link. Null while the link has none. */
  viewName: string | null;
}

export interface SavedLibraryDTO extends SavedLibraryRefDTO {
  file: LibraryFileDTO;
}

/** A saved library as the save service keeps it. `content` is the export file as JSON text. */
export interface StoredLibraryDTO extends SavedLibraryRefDTO {
  content: string;
}

/** The saved library of a view link, as the save service keeps it. */
export interface StoredViewDTO extends StoredLibraryDTO {
  /** The nickname of the owner. Null while the owner has none. */
  curator: string | null;
}

/** The most that one owner may keep: libraries, and bytes of their content together. */
export interface SaveLimitsDTO {
  libraries: number;
  bytes: number;
}

export type SaveOutcome = "saved" | "stale" | "too-many" | "too-large";

export type ViewNameOutcome = "set" | "refused" | "taken";

/** How a saved library comes to this device: in place of the copy with its id, or as a new library. */
export type LoadMode = "replace" | "copy";

/** A library as a save or a load moves it: the name and the export file. */
export type LibraryCopyDTO = Pick<SavedLibraryDTO, "name" | "file">;

/** The library that a view link shows. */
export interface ViewedCopyDTO extends LibraryCopyDTO {
  /** The nickname of the owner. Null while the owner has none. */
  curator: string | null;
}

export type ChangeKind = "added" | "changed" | "removed";

interface ChangeBase {
  /** Tells the change from every other change of one review. */
  id: string;
  kind: ChangeKind;
}

/**
 * One difference between two copies of a library. Each kind of change holds
 * the fields that it fills in. A node name is null when the node is missing.
 */
export type ChangeDTO =
  | (ChangeBase & { what: "theme" })
  | (ChangeBase & { what: "name" | "category" | "label"; name: string })
  | (ChangeBase & {
      what: "node" | "reference" | "text";
      /** The name of a node, or what a text says. */
      name: string | null;
      /** The name of the category that holds the item. */
      category: string;
    })
  | (ChangeBase & {
      what: "edge";
      /** The name of the node that the link starts from. */
      name: string | null;
      /** The name of the node that the link leads to. */
      target: string | null;
      /** The name of the category that holds the link. */
      category: string;
    });

/** What a save or a load would replace, for the owner to confirm. */
export interface ReviewDTO {
  /** The stored copy that was compared. Null when the save service holds none. */
  revision: string | null;
  /**
   * The stored copy is not the one that this device last saved, loaded or
   * found equal to its own in a review.
   */
  unseen: boolean;
  /** What the replace changes in the copy that it replaces. */
  changes: ChangeDTO[];
}

/** The save service holds a copy of the library that this device did not see. */
export class StaleCopyError extends RefusalError {}

/** The save service holds no saved library with that id. */
export class NotSavedError extends RefusalError {}

/** The library is too large, or the owner keeps as much as one owner may. */
export class SaveLimitError extends RefusalError {}

/** An owner asked for a name of a view link that has a wrong shape or is reserved, that another of their links has, or that this link cannot take. */
export class ViewLinkNameError extends RefusalError {}

/** The address made as many view-link requests as one address may in a minute. */
export class TooManyViewLinkRequestsError extends RefusalError {}

/** What the save service keeps of saved libraries. */
export interface SavedLibraryStoreProtocol {
  /** In name order. */
  list(ownerId: Id): Promise<ListedLibraryDTO[]>;
  /**
   * Stores the copy when the owner stays within `limits` and the store holds
   * none of the library or the copy that `seen` names. The limits count the
   * other libraries of the owner and the bytes of all of them with this copy.
   * Saves of one owner run one after the other. `stale` means the store holds
   * another copy, which stays.
   */
  save(
    ownerId: Id,
    library: StoredLibraryDTO,
    seen: string | null,
    limits: SaveLimitsDTO,
  ): Promise<SaveOutcome>;
  load(ownerId: Id, id: Id): Promise<StoredLibraryDTO | null>;
  delete(ownerId: Id, id: Id): Promise<void>;
  /** Sets the token of the view link, or turns the link off with null. False when the store holds no such library. */
  setViewToken(ownerId: Id, id: Id, token: string | null): Promise<boolean>;
  /**
   * Gives the view link a name, or none with null. `refused` means that the
   * name stays as it was: the store holds no such library, its view link is
   * off, or the owner has no nickname or may not name view links. `taken`
   * means that another library of the owner has the name.
   */
  setViewName(ownerId: Id, id: Id, name: string | null): Promise<ViewNameOutcome>;
  /** The library whose view link has `token`, whoever owns it. */
  viewed(token: string): Promise<StoredViewDTO | null>;
  /** The library whose view link has `name`, of the owner who has `nickname`. */
  viewedByName(nickname: string, name: string): Promise<StoredViewDTO | null>;
}

/** The saved libraries of the logged-in owner, as the app reaches them. Every method but `loadViewed` and `loadNamed` rejects with `NotLoggedInError`. */
export interface SavedLibrariesGatewayProtocol {
  list(): Promise<ListedLibraryDTO[]>;
  /**
   * The revision of the new stored copy. `seen` is the stored copy this device
   * last saw. Rejects with `StaleCopyError` or `SaveLimitError`.
   */
  save(id: Id, name: string, seen: string | null, file: LibraryFileDTO): Promise<string>;
  /** Null when the service holds no such library. */
  load(id: Id): Promise<SavedLibraryDTO | null>;
  delete(id: Id): Promise<void>;
  /** Turns the view link on and gives its token. Rejects with `NotSavedError`. */
  openViewLink(id: Id): Promise<string>;
  /** Turns the view link off. Rejects with `NotSavedError`. */
  closeViewLink(id: Id): Promise<void>;
  /** Gives the view link a name, or none with the empty text. Rejects with `ViewLinkNameError`. */
  nameViewLink(id: Id, name: string): Promise<void>;
  /**
   * The library a view link shows. Needs no login. Null when no link has
   * `token`. Rejects with `TooManyViewLinkRequestsError`.
   */
  loadViewed(token: string): Promise<ViewedCopyDTO | null>;
  /**
   * The library that the view link `name` of the owner `nickname` shows. Needs
   * no login. Null when no such link exists. Rejects with
   * `TooManyViewLinkRequestsError`.
   */
  loadNamed(nickname: string, name: string): Promise<ViewedCopyDTO | null>;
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
  openViewLink(ownerId: Id, id: Id): Promise<string>;
  /** Turns the view link of a saved library off. Raises `NotSavedError`. */
  closeViewLink(ownerId: Id, id: Id): Promise<void>;
  /**
   * Gives the view link of a saved library a name, in small letters and
   * without the spaces around it, or none with the empty text. The token of
   * the link works as before. Raises `ViewLinkNameError` when the name has a
   * wrong shape or is reserved, when another library of the owner has it, and
   * when the link cannot take a name: it is off, or the owner has no nickname
   * or may not name view links.
   */
  nameViewLink(ownerId: Id, id: Id, name: string): Promise<void>;
  /**
   * The library a view link shows. Null when no link has `token`. Raises
   * `TooManyViewLinkRequestsError` when `address` asked too often.
   */
  loadViewed(address: string, token: string): Promise<ViewedCopyDTO | null>;
  /**
   * The library that the view link `name` of the owner `nickname` shows. Null
   * when no such link exists. Counts against the same limit as `loadViewed`.
   */
  loadNamed(address: string, nickname: string, name: string): Promise<ViewedCopyDTO | null>;
}

/**
 * A library whose content takes no change, such as the one of a view link.
 * Its nodes and its texts move and its theme changes in memory, and nothing
 * keeps these changes.
 */
export interface ViewedLibraryProtocol {
  /** The same object until a node or a text moves, or the theme changes. */
  read(): LibraryDTO;
  /** The listener runs after every move and every change of the theme. */
  subscribe(listener: () => void): () => void;
  /** The library as it now stands, with the moves and the theme. */
  copy(): LibraryCopyDTO;
  service: ViewedLibraryServiceProtocol;
}
