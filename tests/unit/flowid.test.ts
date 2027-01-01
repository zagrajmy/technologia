import { expect, it } from "vitest";

import { flowId, parseNodeFlowId, textFlowId } from "../../src/gates/web/react/flowid";

it("gives the node of a node id and refuses the id of a text", () => {
  expect(parseNodeFlowId(flowId("cat-1", "node-1"))).toEqual({
    categoryId: "cat-1",
    nodeId: "node-1",
  });
  expect(() => parseNodeFlowId(textFlowId("text-1"))).toThrow("text:text-1");
});
