import { expect, expectTypeOf, it } from "vitest";

import type { LibraryServiceProtocol } from "../../src/pacts";

import { readOnlyLibrary } from "../../src/mills/readonly";
import { category, node, text } from "./helpers";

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
    categories: { c1: category({ a: node() }, [], true), c2: category({}) },
    labels: COPY.file.labels,
    texts: {},
  });
  expect(service.board().map(({ categoryId }) => categoryId)).toEqual(["c1"]);
  expect(service.search("c").categories.map(({ categoryId }) => categoryId)).toEqual(["c1", "c2"]);
  expect(service.origin("c1", "a")?.node).toEqual(node());
});

it("shows the theme and the saved themes of the copy", () => {
  const theme = { preset: "night" as const, grid: false };
  const themes = { t1: { name: "Dusk", preset: "paper" as const } };
  const { library } = readOnlyLibrary({ ...COPY, file: { ...COPY.file, theme, themes } });
  expect(library).toEqual(expect.objectContaining({ theme, themes }));
});

it("shows the texts of the copy, without the texts that miss their category", () => {
  const texts = { t1: text("c1"), t2: text("gone") };
  const { library } = readOnlyLibrary({ ...COPY, file: { ...COPY.file, texts } });
  expect(library.texts).toEqual({ t1: text("c1") });
});

it("has no operation that changes the library", () => {
  expectTypeOf(readOnlyLibrary(COPY).service).not.toHaveProperty("renameCategory");
});

it("raises on a change that goes around the type", () => {
  const { library, service } = readOnlyLibrary(COPY);
  expect(() => (service as LibraryServiceProtocol).renameCategory("c1", "Mine")).toThrow(
    new Error("A read-only library takes no change."),
  );
  expect(library.categories.c1?.name).toBe(COPY.file.categories.c1.name);
});
