import { createContext, use } from "react";

import type { CategoryDTO, Id, NodeDTO, ReferenceDTO } from "../../../pacts";
import type { SelectionState } from "./canvas";

import { parseFlowId } from "./flowid";
import { useWorkspace } from "./services";

export type View = { kind: "category"; categoryId: Id } | { kind: "board" };

export interface ViewState extends SelectionState {
  /** Null while the library has no category to show. */
  view: View | null;
  show(view: View): void;
  setNextLabel(labelId: Id | null): void;
  /** The node the canvas brings into sight. Each jump makes a new object. */
  focus: { id: string } | null;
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

export interface SelectedNode {
  categoryId: Id;
  nodeId: Id;
  category: CategoryDTO;
  node: NodeDTO | ReferenceDTO;
}

/** Null when nothing is selected or the selected node is gone. */
export function useSelectedNode(): SelectedNode | null {
  const { library } = useWorkspace();
  const { selected } = useView();
  if (selected === null) return null;
  const [categoryId, nodeId] = parseFlowId(selected);
  const category = library.categories[categoryId];
  const node = category?.nodes[nodeId];
  return category && node ? { categoryId, nodeId, category, node } : null;
}
