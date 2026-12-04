import { expect, it } from "vitest";

import { BrowserFilePort } from "../../../src/links/file/browser";
import { InvalidFileError, type LibraryFileDTO } from "../../../src/pacts";

const file: LibraryFileDTO = {
  version: 1,
  categories: {
    c1: {
      name: "Magic",
      pinned: true,
      nodes: {
        a: { name: "Spark", description: "", x: 0, y: 0, labels: { l1: true } },
        b: { name: "Fireball", description: "Big", x: 0, y: 120, labels: {} },
      },
      edges: { "a>b": { source: "a", target: "b" } },
    },
  },
  labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
};

it("parses a file it would export", () => {
  expect(new BrowserFilePort().parse(JSON.stringify(file))).toEqual(file);
});

it.each([
  ["text that is not JSON", "not json"],
  ["another version", JSON.stringify({ ...file, version: 2 })],
  ["a missing collection", JSON.stringify({ version: 1, categories: {} })],
  [
    "a node without a position",
    JSON.stringify({
      ...file,
      categories: {
        c1: { ...file.categories.c1, nodes: { a: { name: "Spark", description: "", labels: {} } } },
      },
    }),
  ],
])("rejects %s", (_case, text) => {
  expect(() => new BrowserFilePort().parse(text)).toThrow(InvalidFileError);
});
