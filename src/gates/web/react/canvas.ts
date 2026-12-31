import { createContext, use } from "react";

import type { LibraryDTO } from "../../../pacts/library";
import type { LibraryServiceProtocol, LibraryViewerProtocol } from "../../../pacts/services";

/** The library of a page that may change it. */
export interface EditorState {
  library: LibraryDTO;
  /** Reads `library` and changes it. */
  service: LibraryServiceProtocol;
  editable: true;
}

/**
 * The library of a page that may not change it, such as the page of a view link.
 * The page may move the nodes and the texts and change the theme, and nothing keeps these changes.
 */
export interface ReaderState {
  library: LibraryDTO;
  /** Reads `library`, moves its nodes and its texts, and changes its theme. */
  service: LibraryViewerProtocol;
  /** The page shows no control that changes the library, but the controls that move a node or a text. */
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

/** The library of the page, for a part that only moves its nodes and its texts. Raises on a page that may change its library. */
export function useReader(): ReaderState {
  const state = useCanvas();
  if (state.editable) throw new Error("This page may change its library.");
  return state;
}
