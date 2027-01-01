import "fake-indexeddb/auto";
import { expect, it } from "vitest";

import { YjsLibraryStores } from "../../../src/links/library/yjs";
import { LibraryService } from "../../../src/mills/library";
import { category } from "../../unit/helpers";
import { workspaceOn } from "../workspace";

/** One tab with its own list of libraries. */
function tab(pauseMs = 0) {
  const workspace = workspaceOn(new YjsLibraryStores([], { steps: 3, pauseMs }));
  return { workspace, library: new LibraryService(() => workspace.store()) };
}

it("undoes a change to a library after a visit to another library", () => {
  const { workspace, library } = tab();
  const first = workspace.state().currentId;
  const categoryId = library.addCategory("Fire");
  const nodeId = library.addNode(categoryId, { x: 1, y: 2 });
  library.deleteNode(categoryId, nodeId);

  workspace.createLibrary("Second");
  expect(workspace.state().history).toEqual({ undo: false, redo: false });
  library.addCategory("Water");

  workspace.openLibrary(first);
  expect(workspace.state().library.categories[categoryId]?.nodes).toEqual({});
  workspace.undo();
  expect(Object.keys(workspace.state().library.categories[categoryId]?.nodes ?? {})).toEqual([
    nodeId,
  ]);
  expect(workspace.state().history).toEqual({ undo: true, redo: true });
});

it("takes a deletion back with its own undo only while it is the last change", () => {
  const { workspace, library } = tab();
  const first = workspace.state().currentId;
  const categoryId = library.addCategory("Fire");
  const nodeId = library.addNode(categoryId, { x: 1, y: 2 });
  const nodes = () => Object.keys(workspace.state().library.categories[categoryId]?.nodes ?? {});

  const undo = workspace.stepUndo(() => library.deleteNode(categoryId, nodeId));
  workspace.createLibrary("Second");
  library.addCategory("Water");
  undo?.();
  expect(Object.keys(workspace.state().library.categories)).toHaveLength(1);

  workspace.openLibrary(first);
  undo?.();
  expect(nodes()).toEqual([nodeId]);

  const stale = workspace.stepUndo(() => library.deleteNode(categoryId, nodeId));
  library.addCategory("Air");
  stale?.();
  expect(nodes()).toEqual([]);
  expect(Object.keys(workspace.state().library.categories)).toHaveLength(2);
});

it("takes back a deletion of several items, and not the move just before it", () => {
  const { workspace, library } = tab(60_000);
  const categoryId = library.addCategory("Fire");
  const first = library.addNode(categoryId, { x: 1, y: 2 });
  const second = library.addNode(categoryId, { x: 3, y: 4 });
  const places = () =>
    Object.values(workspace.state().library.categories[categoryId]?.nodes ?? {}).map(({ x }) => x);

  library.moveNode(categoryId, first, { x: 500, y: 500 });
  const undo = workspace.stepUndo(() => {
    library.deleteNode(categoryId, first);
    library.deleteNode(categoryId, second);
  });
  expect(places()).toEqual([]);

  undo?.();
  expect(places().toSorted((a, b) => a - b)).toEqual([3, 500]);
});

it("gives no undo for a deletion of what is already gone", () => {
  const { workspace, library } = tab();
  const categoryId = library.addCategory("Fire");
  library.addNode(categoryId, { x: 1, y: 2 });

  expect(workspace.stepUndo(() => library.deleteNode(categoryId, "gone"))).toBeNull();
  expect(workspace.stepUndo(() => library.disconnect(categoryId, "gone"))).toBeNull();
  expect(workspace.stepUndo(() => library.deleteText("gone"))).toBeNull();
});

it("ends the history of a library that it deletes", async () => {
  const { workspace, library } = tab();
  const first = workspace.state().currentId;
  library.addCategory("Fire");
  workspace.createLibrary("Second");

  await workspace.deleteLibrary(first);
  workspace.join({ lib: first, room: "room", key: "key" });
  expect(workspace.state().library.categories).toEqual({});
  expect(workspace.state().history).toEqual({ undo: false, redo: false });
});

it("keeps the content of a copy that the person leaves before the device stored it", async () => {
  const { workspace } = tab();
  const first = workspace.state().currentId;
  const categories = { c1: category({}) };

  await workspace.addCopy({ name: "Online", file: { version: 1, categories, labels: {} } });
  const added = workspace.state().currentId;
  workspace.openLibrary(first);

  const reloaded = new YjsLibraryStores([], { steps: 3, pauseMs: 0 }).open(added);
  await reloaded.loaded();
  expect(reloaded.read().categories).toEqual(categories);
});
