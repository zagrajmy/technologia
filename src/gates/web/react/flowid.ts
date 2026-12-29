import type { Id, NodeRefDTO } from "../../../pacts";

// Canvas ids carry the category, so the board can hold many categories on one canvas.
export const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;

// A text has an id of its own kind, so it cannot take the canvas id of a node.
const TEXT = "text:";
export const textFlowId = (id: Id) => `${TEXT}${id}`;

export const nodeFlowId = ({ categoryId, nodeId }: NodeRefDTO) => flowId(categoryId, nodeId);

/** Splits `<category>/<item>`. Raises on an id with no slash. */
function split(id: string): [categoryId: Id, itemId: Id] {
  const cut = id.indexOf("/");
  if (cut < 0) throw new Error(`The canvas id ${id} has no category.`);
  return [id.slice(0, cut), id.slice(cut + 1)];
}

/** For the id of a link. */
export function parseEdgeFlowId(id: string): { categoryId: Id; edgeId: Id } {
  const [categoryId, edgeId] = split(id);
  return { categoryId, edgeId };
}

/** For an id that the caller knows is the id of a node. Raises on the id of a text. */
export function parseNodeFlowId(id: string): NodeRefDTO {
  if (id.startsWith(TEXT)) throw new Error(`The canvas id ${id} names no node.`);
  const [categoryId, nodeId] = split(id);
  return { categoryId, nodeId };
}

/** For an id that the caller knows is the id of a text. Raises on the id of a node. */
export function parseTextFlowId(id: string): Id {
  if (!id.startsWith(TEXT)) throw new Error(`The canvas id ${id} names no text.`);
  return id.slice(TEXT.length);
}
