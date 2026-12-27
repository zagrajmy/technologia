import { expect, it } from "vitest";

import { readOnlyLibrary } from "../../src/mills/readonly";
import { category, node } from "./helpers";

const COPY = {
  name: "Online",
  file: {
    version: 1 as const,
    categories: { c1: category({ a: node() }, [["a", "gone"]], true), c2: category({}) },
    labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
  },
};

it("shows the content of a copy, without the links that miss a node", () => {
  const { library, service } = readOnlyLibrary(COPY);
  expect(library).toEqual({
    meta: { name: "Online" },
    theme: { preset: "device", grid: true },
    themes: {},
    // Only the category that the owner pinned stays pinned.
    categories: { c1: category({ a: node() }, [], true), c2: category({}) },
    labels: COPY.file.labels,
  });
  expect(service.board().map(({ categoryId }) => categoryId)).toEqual(["c1"]);
  expect(service.origin("c1", "a")?.node).toEqual(node());
});

it("shows the theme and the saved themes of the copy", () => {
  const theme = { preset: "night" as const, grid: false };
  const themes = { t1: { name: "Dusk", preset: "paper" as const } };
  const { library } = readOnlyLibrary({ ...COPY, file: { ...COPY.file, theme, themes } });
  expect(library).toEqual(expect.objectContaining({ theme, themes }));
});

it("pins every category of a copy that has none pinned", () => {
  const categories = { c1: category({ a: node() }), c2: category({}) };
  const { library, service } = readOnlyLibrary({ ...COPY, file: { ...COPY.file, categories } });
  expect(library.categories).toEqual({
    c1: category({ a: node() }, [], true),
    c2: category({}, [], true),
  });
  expect(service.board().map(({ categoryId }) => categoryId)).toEqual(["c1", "c2"]);
});

it("raises on a change", () => {
  const { library, service } = readOnlyLibrary(COPY);
  expect(() => service.renameCategory("c1", "Mine")).toThrow(
    new Error("A read-only library takes no change."),
  );
  expect(library.categories.c1?.name).toBe(COPY.file.categories.c1.name);
});
