import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocalStorageLibraryIndex } from "../../../src/links/index/localstorage";

const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  vi.stubGlobal("window", new EventTarget());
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

it("keeps the stored copy that the device last saw of a library", () => {
  const index = new LocalStorageLibraryIndex();
  const seen = [
    { id: "A", name: "a", revision: "r1" },
    { id: "B", name: "b" },
  ];
  index.saveLibraries(seen);
  expect(index.libraries()).toEqual(seen);
});

it("has no open library when nothing is stored", () => {
  expect(new LocalStorageLibraryIndex().currentId()).toBeNull();
});

it("reads back the list and the open library it saved", () => {
  const index = new LocalStorageLibraryIndex();
  index.saveLibraries(libraries);
  index.saveCurrentId("B");
  expect(new LocalStorageLibraryIndex().libraries()).toEqual(libraries);
  expect(new LocalStorageLibraryIndex().currentId()).toBe("B");
});

it("has no open library in a version 0.1.0 list that names none", () => {
  values.set("technologia:libraries", JSON.stringify({ libraries }));
  expect(new LocalStorageLibraryIndex().currentId()).toBeNull();
});

it("reads a list that is not a list of libraries as nothing stored", () => {
  values.set("technologia:libraries", JSON.stringify([{ id: 1 }]));
  expect(new LocalStorageLibraryIndex().libraries()).toBeNull();
});

it("reads text that is not JSON as nothing stored", () => {
  values.set("technologia:libraries", "{");
  expect(new LocalStorageLibraryIndex().libraries()).toBeNull();
});

it("reads nothing stored as no list, and a stored empty list as an empty list", () => {
  expect(new LocalStorageLibraryIndex().libraries()).toBeNull();
  values.set("technologia:libraries", "[]");
  expect(new LocalStorageLibraryIndex().libraries()).toEqual([]);
});

/** What the browser sends to this tab when another tab saves `key`. */
const saved = (key: string) => window.dispatchEvent(Object.assign(new Event("storage"), { key }));

it("tells a listener when another tab saves the list, until the listener leaves", () => {
  const listener = vi.fn<() => void>();
  const leave = new LocalStorageLibraryIndex().subscribe(listener);

  saved("technologia:current-library");
  expect(listener).not.toHaveBeenCalled();
  saved("technologia:libraries");
  expect(listener).toHaveBeenCalledOnce();

  leave();
  saved("technologia:libraries");
  expect(listener).toHaveBeenCalledOnce();
});
