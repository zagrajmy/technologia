import { type Id, type LibraryDTO, type HistoryDTO } from "./library";

export interface LibraryRefDTO {
  id: Id;
  name: string;
  /** The stored copy of the save service that this device last saved or loaded. */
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
