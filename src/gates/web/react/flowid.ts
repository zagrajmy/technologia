import type { Id } from "../../../pacts";

// Canvas ids carry the category, so the board can hold many categories on one canvas.
export const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;

export function parseFlowId(id: string): [categoryId: Id, id: Id] {
  const cut = id.indexOf("/");
  return [id.slice(0, cut), id.slice(cut + 1)];
}
