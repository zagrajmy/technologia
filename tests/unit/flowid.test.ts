import { expect, it } from "vitest";

import { flowId, linkEndNodeId, textFlowId } from "../../src/gates/web/react/flowid";

it("gives the node of a node id and refuses the id of a text", () => {
  expect(linkEndNodeId(flowId("cat-1", "node-1"))).toBe("node-1");
  expect(() => linkEndNodeId(textFlowId("text-1"))).toThrow("text:text-1");
});
