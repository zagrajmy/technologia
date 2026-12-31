import { expect, it } from "vitest";

import { BundledExampleLibrary } from "../../../src/links/example/bundled";

it("loads the example library and finds the rules of the file format kept", async () => {
  const file = await new BundledExampleLibrary().load();
  const categories = Object.entries(file.categories);

  expect(categories).toHaveLength(9);
  // Each list names what breaks one rule, so a failure shows the ids.
  const badEdges = categories.flatMap(([categoryId, { nodes, edges }]) =>
    Object.entries(edges)
      .filter(
        ([id, { source, target }]) =>
          id !== `${source}>${target}` ||
          !nodes[source] ||
          !nodes[target] ||
          "ref" in nodes[target],
      )
      .map(([id]) => `${categoryId}/${id}`),
  );
  const badNodes = categories.flatMap(([categoryId, { nodes }]) =>
    Object.entries(nodes)
      .filter(([, node]) => {
        if (!("ref" in node)) return Object.keys(node.labels).some((id) => !file.labels[id]);
        const original = file.categories[node.ref.categoryId]?.nodes[node.ref.nodeId];
        return node.ref.categoryId === categoryId || !original || "ref" in original;
      })
      .map(([id]) => `${categoryId}/${id}`),
  );
  const badTexts = Object.entries(file.texts ?? {})
    .filter(([, text]) => !file.categories[text.categoryId])
    .map(([id]) => id);
  expect({ badEdges, badNodes, badTexts }).toEqual({ badEdges: [], badNodes: [], badTexts: [] });
});
