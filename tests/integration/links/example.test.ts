import { expect, it } from "vitest";

import { BundledExampleLibrary } from "../../../src/links/example/bundled";
import { withoutLooseItems } from "../../../src/mills/nodes";
import { linksIntoReferences, loopingEdges, referenceRepairs } from "../../../src/mills/repair";
import { library } from "../../unit/helpers";

it("loads the example library and finds the rules of the file format kept", async () => {
  const file = await new BundledExampleLibrary().load();
  const categories = Object.entries(file.categories);
  const content = library({ categories: file.categories, texts: file.texts ?? {} });

  expect(categories).toHaveLength(9);
  // No link misses a node and no text misses its category.
  expect(withoutLooseItems(content)).toEqual(content);
  expect(referenceRepairs(file.categories)).toEqual({ restored: [], replaced: [] });
  // Each list names what breaks one rule, so a failure shows the ids.
  const badEdges = categories.flatMap(([categoryId, category]) => {
    const { edges } = category;
    const misnamed = Object.entries(edges)
      .filter(([id, { source, target }]) => id !== `${source}>${target}`)
      .map(([id]) => id);
    return [...misnamed, ...loopingEdges(edges), ...linksIntoReferences(category)].map(
      (id) => `${categoryId}/${id}`,
    );
  });
  const badNodes = categories.flatMap(([categoryId, { nodes }]) =>
    Object.entries(nodes)
      .filter(([, node]) => {
        if (!("ref" in node)) return Object.keys(node.labels).some((id) => !file.labels[id]);
        const original = file.categories[node.ref.categoryId]?.nodes[node.ref.nodeId];
        return !original || "ref" in original;
      })
      .map(([id]) => `${categoryId}/${id}`),
  );
  expect({ badEdges, badNodes }).toEqual({ badEdges: [], badNodes: [] });
});
