import type { Id } from "../../../pacts/common";
import type { NodeRefDTO } from "../../../pacts/library";

// Canvas ids carry the category, so the board can hold many categories on one canvas.
export const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;

// A text has an id of its own kind, so it cannot take the canvas id of a node.
const TEXT = "text:";
export const textFlowId = (id: Id) => `${TEXT}${id}`;

export const nodeFlowId = ({ categoryId, nodeId }: NodeRefDTO) => flowId(categoryId, nodeId);

/** What a canvas node names. A reference is a node here. */
export type FlowItem = ({ kind: "node" } & NodeRefDTO) | { kind: "text"; textId: Id };

export const itemFlowId = (item: FlowItem) =>
  item.kind === "text" ? textFlowId(item.textId) : nodeFlowId(item);

/** For the end of a link in a connect event, which has no data. Raises on the id of a text. */
export function parseNodeFlowId(id: string): NodeRefDTO {
  if (id.startsWith(TEXT)) throw new Error(`The canvas id ${id} names no node.`);
  const cut = id.indexOf("/");
  return { categoryId: id.slice(0, cut), nodeId: id.slice(cut + 1) };
}
