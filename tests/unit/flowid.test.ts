import { expect, it } from "vitest";

import {
  flowId,
  parseEdgeFlowId,
  parseNodeFlowId,
  parseTextFlowId,
  textFlowId,
} from "../../src/gates/web/react/flowid";

it("gives the node of a node id and refuses the id of a text", () => {
  expect(parseNodeFlowId(flowId("cat-1", "node-1"))).toEqual({
    categoryId: "cat-1",
    nodeId: "node-1",
  });
  expect(() => parseNodeFlowId(textFlowId("text-1"))).toThrow("text:text-1");
});

it("gives the text of a text id and refuses the id of a node", () => {
  expect(parseTextFlowId(textFlowId("text-1"))).toBe("text-1");
  expect(() => parseTextFlowId(flowId("cat-1", "node-1"))).toThrow("cat-1/node-1");
});

it("reads the id of a link as its category and the link", () => {
  expect(parseEdgeFlowId(flowId("cat-1", "edge-1"))).toEqual({
    categoryId: "cat-1",
    edgeId: "edge-1",
  });
});

it("raises on an id with no slash", () => {
  expect(() => parseNodeFlowId("abc")).toThrow("abc");
  expect(() => parseEdgeFlowId("abc")).toThrow("abc");
});
