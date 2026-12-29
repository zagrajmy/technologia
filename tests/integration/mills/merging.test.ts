import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { LibraryRefDTO, NodeDTO } from "../../../src/pacts";

import { YjsLibraryStores } from "../../../src/links/library/yjs";
import { LibraryService } from "../../../src/mills/library";
import { origin } from "../../../src/mills/nodes";
import { WorkspaceService } from "../../../src/mills/workspace";

// y-webrtc allows one provider for each room in a process, so the test carries the changes between the documents itself.
const documents = vi.hoisted((): Y.Doc[] => []);

vi.mock("y-webrtc", () => ({
  WebrtcProvider: class {
    constructor(_room: string, doc: Y.Doc) {
      documents.push(doc);
    }
    on(): void {}
    disconnect(): void {}
    destroy(): void {}
  },
}));

const stores = new YjsLibraryStores([]);

/** The merging test touches no file, so each method of the file port fails when called. */
function noFile(): never {
  throw new Error("The merging test must not use the file port.");
}

/** One device: its own list of libraries, its own copy of the library and the cleanup that runs on each change. */
function peer() {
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
    stores,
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
  workspace.share();
  const doc = documents.at(-1);
  if (!doc) throw new Error("The store made no provider.");
  return {
    doc,
    workspace,
    store: workspace.store(),
    library: new LibraryService(() => workspace.store()),
  };
}

/** Gives each peer what the others hold, and repeats until a round changes nothing. */
function sync(peers: Array<{ doc: Y.Doc }>): void {
  const vectors = () => peers.map(({ doc }) => Y.encodeStateVector(doc).join()).join("|");
  let before: string;
  do {
    before = vectors();
    for (const from of peers) {
      for (const to of peers) {
        if (from !== to) Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc));
      }
    }
  } while (vectors() !== before);
}

const node = (name: string, label: string): NodeDTO => ({
  name,
  description: `About ${name}`,
  x: 0,
  y: 0,
  labels: { [label]: true },
});
const empty = { name: "", pinned: false, nodes: {}, edges: {} };

it("keeps the first text of each of two peers in a category made before texts", () => {
  const [first, second] = [peer(), peer()];
  first.store.batch((w) => w.put(["categories", "c1"], empty));
  sync([first, second]);

  const mine = first.library.addText("c1", "heading", { x: 1, y: 2 });
  const theirs = second.library.addText("c1", "note", { x: 3, y: 4 });
  sync([first, second]);

  for (const { store } of [first, second]) {
    expect(store.read().texts).toEqual({
      [mine]: { categoryId: "c1", text: "New heading", x: 1, y: 2, size: "heading" },
      [theirs]: { categoryId: "c1", text: "New note", x: 3, y: 4, size: "note" },
    });
  }
});

it("hides a text that one peer adds to a category that another peer deletes", () => {
  const [first, second] = [peer(), peer()];
  first.store.batch((w) => w.put(["categories", "c1"], empty));
  sync([first, second]);

  first.library.deleteCategory("c1");
  const late = second.library.addText("c1", "note", { x: 0, y: 0 });
  sync([first, second]);

  for (const { store, workspace } of [first, second]) {
    expect(Object.keys(store.read().texts)).toEqual([late]);
    expect(workspace.state().library.texts).toEqual({});
  }
});

const A = { categoryId: "c1", nodeId: "a" };
const B = { categoryId: "c2", nodeId: "b" };

it("keeps one original when two peers merge the same two nodes in opposite directions", () => {
  const [first, second] = [peer(), peer()];
  first.store.batch((w) => {
    w.put(["categories", "c1"], {
      name: "",
      pinned: false,
      nodes: { a: node("A", "la") },
      edges: {},
    });
    w.put(["categories", "c2"], {
      name: "",
      pinned: false,
      nodes: { b: node("B", "lb") },
      edges: {},
    });
  });
  sync([first, second]);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(A, B);
  sync([first, second]);

  // The node in the category with the least id stays the original, so A stays a full node and B becomes a reference to A.
  for (const { store } of [first, second]) {
    const { categories } = store.read();
    expect(categories.c1?.nodes).toEqual({
      a: {
        name: "A",
        description: "About A\n\nAbout B",
        x: 0,
        y: 0,
        labels: { la: true, lb: true },
      },
    });
    expect(categories.c2?.nodes).toEqual({ b: { x: 0, y: 0, ref: A } });
    expect(origin({ categories }, "c2", "b")?.node.name).toBe("A");
  }
});
