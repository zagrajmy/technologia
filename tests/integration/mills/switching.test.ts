import "fake-indexeddb/auto";
import { expect, it } from "vitest";

import type { LibraryRefDTO } from "../../../src/pacts";

import { YjsLibraryStores } from "../../../src/links/library/yjs";
import { LibraryService } from "../../../src/mills/library";
import { WorkspaceService } from "../../../src/mills/workspace";

/** The switching test touches no file, so each method of the file port fails when called. */
function noFile(): never {
  throw new Error("The switching test must not use the file port.");
}

/** One tab with its own list of libraries. */
function tab() {
  let libraries: LibraryRefDTO[] = [];
  const workspace = new WorkspaceService(
    {
      libraries: () => libraries,
      saveLibraries: (saved) => {
        libraries = saved;
      },
      currentId: () => null,
      saveCurrentId: () => {},
      subscribe: () => () => {},
    },
    new YjsLibraryStores([], { steps: 3, pauseMs: 0 }),
    { choose: noFile, parse: noFile, download: noFile },
    {
      list: async () => [],
      save: async () => "",
      load: async () => null,
      delete: async () => {},
      openView: async () => "",
      closeView: async () => {},
      view: async () => null,
    },
  );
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
