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
  /** Opens a category, selects one of its nodes and brings the node into sight. */
  jump(categoryId: Id, nodeId: Id): void;
  /** The canvas id of the node the last jump went to. */
  focus: string | null;
  /** How many jumps ran. The canvas brings the focus into sight when this grows. */
  jumps: number;
  /** Makes a category, opens it and starts renaming it. */
  newCategory(): void;
  /** True while the menu that holds the search and every action is open. */
  commandsOpen: boolean;
  openCommands(): void;
  closeCommands(): void;
  /** Asks for a file and adds its content to the library. */
  importFile(): void;
}

export const ViewContext = createContext<ViewState | null>(null);

export function useView(): ViewState {
  const state = use(ViewContext);
  if (!state) throw new Error("ViewContext has no value.");
  return state;
}
