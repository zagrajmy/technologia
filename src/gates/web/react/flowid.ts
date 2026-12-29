import type { Id, NodeRefDTO } from "../../../pacts";

// Canvas ids carry the category, so the board can hold many categories on one canvas.
export const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;

// A text has an id of its own kind, so it cannot take the canvas id of a node.
const TEXT = "text:";
export const textFlowId = (id: Id) => `${TEXT}${id}`;
export const parseTextFlowId = (id: string): Id => id.slice(TEXT.length);

export function parseFlowId(id: string): [categoryId: Id, id: Id] {
  const cut = id.indexOf("/");
  return [id.slice(0, cut), id.slice(cut + 1)];
}

export const nodeFlowId = ({ categoryId, nodeId }: NodeRefDTO) => flowId(categoryId, nodeId);

export function parseNodeFlowId(id: string): NodeRefDTO {
  const [categoryId, nodeId] = parseFlowId(id);
  return { categoryId, nodeId };
}
