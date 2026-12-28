import { createContext, use } from "react";

import type { Id, LibraryDTO, LibraryServiceProtocol } from "../../../pacts";

/** The library a page shows. The page gives it to its canvas and to the panels around it. */
export interface CanvasState {
  library: LibraryDTO;
  /** Reads `library`, and changes it when the page is editable. */
  service: LibraryServiceProtocol;
  /** False on the page of a view link: the page shows no control that changes the library. */
  editable: boolean;
}

/** What a canvas reads of the selection on the page around it. */
export interface SelectionState {
  /** The label whose next nodes the canvas highlights. */
  nextLabel: Id | null;
  /** The canvas id of the one selected node. */
  selected: string | null;
  select(flowId: string | null): void;
  /** Selects a node and brings it into sight. A page with more than one category also opens its category. */
  jump(categoryId: Id, nodeId: Id): void;
}

export const CanvasContext = createContext<CanvasState | null>(null);

export const SelectionContext = createContext<SelectionState | null>(null);

export function useCanvas(): CanvasState {
  const state = use(CanvasContext);
  if (!state) throw new Error("CanvasContext has no value.");
  return state;
}

export function useSelection(): SelectionState {
  const state = use(SelectionContext);
  if (!state) throw new Error("SelectionContext has no value.");
  return state;
}
