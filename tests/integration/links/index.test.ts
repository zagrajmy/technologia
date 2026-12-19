import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocalStorageLibraryIndex } from "../../../src/links/index/localstorage";

const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const libraries = [
  { id: "A", name: "a" },
  { id: "B", name: "b" },
];

it("reads the open library from the version 0.1.0 format", () => {
  values.set("technologia:libraries", JSON.stringify({ libraries, currentId: "B" }));
  const index = new LocalStorageLibraryIndex();
  expect(index.libraries()).toEqual(libraries);
  expect(index.currentId()).toBe("B");
});

it("prefers the saved open library over the one in the old format", () => {
  values.set("technologia:libraries", JSON.stringify({ libraries, currentId: "B" }));
  values.set("technologia:current-library", "A");
  expect(new LocalStorageLibraryIndex().currentId()).toBe("A");
});

it("has no open library when nothing is stored", () => {
  expect(new LocalStorageLibraryIndex().currentId()).toBeNull();
});
