import { createContext, use } from "react";

import type { Id } from "../../../pacts";

export type View = { kind: "category"; categoryId: Id } | { kind: "board" };

export interface ViewState {
  /** Null while the library has no category to show. */
  view: View | null;
  show(view: View): void;
  /** The label whose next nodes the canvas highlights. */
  nextLabel: Id | null;
  setNextLabel(labelId: Id | null): void;
  /** The canvas id of the one selected node. */
  selected: string | null;
  select(flowId: string | null): void;
  /** Makes a category, opens it and starts renaming it. */
  newCategory(): void;
}

export const ViewContext = createContext<ViewState | null>(null);

export function useView(): ViewState {
  const state = use(ViewContext);
  if (!state) throw new Error("ViewContext has no value.");
  return state;
}
