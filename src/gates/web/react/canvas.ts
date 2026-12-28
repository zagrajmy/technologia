import { createContext, use } from "react";

import type { LibraryDTO, LibraryServiceProtocol } from "../../../pacts";

/** The library a page shows. The page gives it to its canvas and to the panels around it. */
export interface CanvasState {
  library: LibraryDTO;
  /** Reads `library`, and changes it when the page is editable. */
  service: LibraryServiceProtocol;
  /** False on the page of a view link: the page shows no control that changes the library. */
  editable: boolean;
}

export const CanvasContext = createContext<CanvasState | null>(null);

export function useCanvas(): CanvasState {
  const state = use(CanvasContext);
  if (!state) throw new Error("CanvasContext has no value.");
  return state;
}
