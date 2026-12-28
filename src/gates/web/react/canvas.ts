import { createContext, use } from "react";

import type { LibraryDTO, LibraryReaderProtocol, LibraryServiceProtocol } from "../../../pacts";

/** The library of a page that may change it. */
export interface EditorState {
  library: LibraryDTO;
  /** Reads `library` and changes it. */
  service: LibraryServiceProtocol;
  editable: true;
}

/** The library of a page that may not change it, such as the page of a view link. */
export interface ReaderState {
  library: LibraryDTO;
  /** Reads `library`. */
  service: LibraryReaderProtocol;
  /** The page shows no control that changes the library. */
  editable: false;
}

/** The library a page shows. The page gives it to its canvas and to the panels around it. */
export type CanvasState = EditorState | ReaderState;

export const CanvasContext = createContext<CanvasState | null>(null);

export function useCanvas(): CanvasState {
  const state = use(CanvasContext);
  if (!state) throw new Error("CanvasContext has no value.");
  return state;
}

/** The library of the page, for a part that changes it. Raises on a page that may not change its library. */
export function useEditor(): EditorState {
  const state = useCanvas();
  if (!state.editable) throw new Error("This page may not change its library.");
  return state;
}
