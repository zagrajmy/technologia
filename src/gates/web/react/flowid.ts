import type { Id } from "../../../pacts/common";
import type { NodeRefDTO } from "../../../pacts/library";

// Canvas ids carry the category, so the board can hold many categories on one canvas.
export const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;

// A text has an id of its own kind, so it cannot take the canvas id of a node.
const TEXT = "text:";
export const textFlowId = (id: Id) => `${TEXT}${id}`;

export const nodeFlowId = ({ categoryId, nodeId }: NodeRefDTO) => flowId(categoryId, nodeId);

/** What a canvas id names. A reference is a node here. */
export type FlowItem = ({ kind: "node" } & NodeRefDTO) | { kind: "text"; textId: Id };

/** A link is not an item, but its id has the form of a node id. */
export function parseEdgeFlowId(id: string): [categoryId: Id, edgeId: Id] {
  const cut = id.indexOf("/");
  return [id.slice(0, cut), id.slice(cut + 1)];
}

export function parseFlowId(id: string): FlowItem {
  if (id.startsWith(TEXT)) return { kind: "text", textId: id.slice(TEXT.length) };
  const [categoryId, nodeId] = parseEdgeFlowId(id);
  return { kind: "node", categoryId, nodeId };
}

/** For an id that the caller knows is the id of a node. Raises on the id of a text. */
export function parseNodeFlowId(id: string): NodeRefDTO {
  const item = parseFlowId(id);
  if (item.kind !== "node") throw new Error(`The canvas id ${id} names no node.`);
  return { categoryId: item.categoryId, nodeId: item.nodeId };
}

/** For an id that the caller knows is the id of a text. Raises on the id of a node. */
export function parseTextFlowId(id: string): Id {
  const item = parseFlowId(id);
  if (item.kind !== "text") throw new Error(`The canvas id ${id} names no text.`);
  return item.textId;
}
