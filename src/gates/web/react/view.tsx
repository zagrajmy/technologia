import { createContext, use } from "react";

import type { Id } from "../../../pacts/common";
import type { CategoryDTO, NodeDTO, NodeRefDTO, ReferenceDTO } from "../../../pacts/library";
import type { FlowItem } from "./flowid";

import { useCanvas } from "./canvas";

export type View = { kind: "category"; categoryId: Id } | { kind: "board" };

export interface ViewState {
  /** The label whose next nodes the canvas highlights. */
  nextLabel: Id | null;
  /** The one selected node, reference or text. */
  selectedItem: FlowItem | null;
  /** The selected node or reference. Null while a text or nothing is selected. */
  selected: NodeRefDTO | null;
  /** Selects an item, or nothing. */
  select(item: FlowItem | null): void;
  /** Selects a node, opens its category and brings it into sight. */
  jump(node: NodeRefDTO): void;
  /** Null while the library has no category and the board is not chosen. */
  view: View | null;
  show(view: View): void;
  setNextLabel(labelId: Id | null): void;
  /** The node the canvas brings into sight. Each jump makes a new object. */
  focus: NodeRefDTO | null;
  /** The place in the bar for the actions of the canvas. Null until the bar is on the page. */
  actionsSlot: HTMLElement | null;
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
  const { library } = useCanvas();
  const { selected } = useView();
  if (selected === null) return null;
  const { categoryId, nodeId } = selected;
  const category = library.categories[categoryId];
  const node = category?.nodes[nodeId];
  return category && node ? { categoryId, nodeId, category, node } : null;
}
