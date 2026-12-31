import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { NodeDTO } from "../../../src/pacts/library";

import { YjsLibraryStores } from "../../../src/links/library/yjs";
import { LibraryService } from "../../../src/mills/library";
import { origin } from "../../../src/mills/nodes";
import { workspaceOn } from "../workspace";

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

/** One device: its own stores, its own list of libraries, its own copy of the library and the cleanup that runs on each change. */
function peer() {
  const workspace = workspaceOn(new YjsLibraryStores([], { steps: 3, pauseMs: 0 }));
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
/** What a node holds under its reference after the merges of the named nodes into it, its own name first. */
const kept = (...names: string[]) => ({
  description: names.map((name) => `About ${name}`).join("\n\n"),
  labels: Object.fromEntries(names.map((name) => [`l${name.toLowerCase()}`, true])),
});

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
const C = { categoryId: "c3", nodeId: "c" };

/** Gives every peer node A, B and C, each in a category of its own. */
type Peer = ReturnType<typeof peer>;

function seed(all: [Peer, ...Peer[]]): void {
  all[0].store.batch((w) => {
    for (const [{ categoryId, nodeId }, name] of [
      [A, "A"],
      [B, "B"],
      [C, "C"],
    ] as const) {
      w.put(["categories", categoryId], {
        name: "",
        pinned: false,
        nodes: { [nodeId]: node(name, `l${nodeId}`) },
        edges: {},
      });
    }
  });
  sync(all);
}

it("keeps one original when two peers merge the same two nodes in opposite directions", () => {
  const [first, second] = [peer(), peer()];
  seed([first, second]);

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
    expect(categories.c2?.nodes).toEqual({ b: { x: 0, y: 0, ref: A, kept: kept("B", "A") } });
    expect(origin({ categories }, "c2", "b")?.node.name).toBe("A");
  }
});

it("shows the final original on each node when two peers merge three nodes in a line", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  sync(all);

  for (const { store } of all) {
    const { categories } = store.read();
    // A reached C through B, so C takes what A kept and A names C itself.
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: C, kept: kept("A") },
    });
    expect(categories.c2?.nodes).toEqual({ b: { x: 0, y: 0, ref: C, kept: kept("B", "A") } });
    for (const { categoryId, nodeId } of [A, B, C]) {
      expect(origin({ categories }, categoryId, nodeId)).toMatchObject({
        ...C,
        node: { name: "C", ...kept("C", "B", "A") },
      });
    }
  }
});

it("leaves out a paragraph that a person removes from the original after the cleanup of a line of merges", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);
  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  sync(all);

  first.library.updateNode("c3", "c", { description: "About C" });
  first.library.setNodeLabel("c3", "c", "la", false);
  sync(all);

  for (const { store } of all) {
    expect(store.read().categories.c3?.nodes.c).toMatchObject({
      description: "About C",
      labels: { lb: true, lc: true },
    });
  }
});

it("shows one original on each node when three peers merge three nodes in a ring", () => {
  const [first, second, third] = [peer(), peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second, third];
  seed(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  third.library.mergeNodes(A, C);
  sync(all);

  // The cleanup turns one node back into a node, and it takes what the other two kept.
  // The order in which the merges arrive decides which node: here it is B.
  for (const { store } of all) {
    const { categories } = store.read();
    for (const { categoryId, nodeId } of [A, B, C]) {
      expect(origin({ categories }, categoryId, nodeId)).toMatchObject({
        ...B,
        node: { name: "B", ...kept("B", "A", "C") },
      });
    }
  }
});

const D = { categoryId: "c1", nodeId: "d" };
const E = { categoryId: "c2", nodeId: "e" };

/** Gives every peer node D next to A, and node E next to B. */
function seedSecondNodes(all: [Peer, ...Peer[]]): void {
  seed(all);
  all[0].store.batch((w) => {
    w.put(["categories", "c1", "nodes", "d"], node("D", "ld"));
    w.put(["categories", "c2", "nodes", "e"], node("E", "le"));
  });
  sync(all);
}

const full = (name: string, merged: string) => ({ name, x: 0, y: 0, ...kept(name, merged) });

it("undoes the last merge when two peers merge into the category of the first node", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seedSecondNodes(all);
  first.store.batch((w) => {
    w.put(["categories", "c1", "edges", "a>d"], { source: "a", target: "d" });
  });
  sync(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(D, B);
  sync(all);

  // A led to D of its own category through B, so B is a node again and A leads to B. No node and no link goes.
  for (const { store } of all) {
    const { categories } = store.read();
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: B, kept: kept("A") },
      d: full("D", "B"),
    });
    expect(categories.c1?.edges).toEqual({ "a>d": { source: "a", target: "d" } });
    expect(categories.c2?.nodes).toMatchObject({ b: full("B", "A") });
    expect(origin({ categories }, "c1", "a")).toMatchObject({ ...B, node: { name: "B" } });
  }
});

it("keeps the original of a reference that one peer adds while another merges the original back", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seedSecondNodes(all);

  const added = first.library.addReference("c1", B, { x: 5, y: 5 });
  second.library.mergeNodes(D, B);
  sync(all);

  // The added reference holds no data of its own, so it stays a reference and B is a node again.
  for (const { store } of all) {
    const { categories } = store.read();
    expect(categories.c1?.nodes[added]).toEqual({ x: 5, y: 5, ref: B });
    expect(categories.c2?.nodes).toMatchObject({ b: { name: "B" } });
    expect(origin({ categories }, "c1", added)).toMatchObject({ ...B, node: { name: "B" } });
  }
});

it("shows an original on each node when three peers merge four nodes in a line that ends in the first category", () => {
  const [first, second, third] = [peer(), peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second, third];
  seedSecondNodes(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(A, C);
  third.library.mergeNodes(D, B);
  sync(all);

  // The first peer to see A lead to D removes no node, so the reference from C that arrives later still finds A.
  for (const { store } of all) {
    const { categories } = store.read();
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: B, kept: kept("A", "C") },
      d: full("D", "B"),
    });
    // C reached B through A, so B takes what C kept and C names B itself.
    expect(categories.c3?.nodes).toEqual({ c: { x: 0, y: 0, ref: B, kept: kept("C") } });
    for (const { categoryId, nodeId } of [A, B, C]) {
      expect(origin({ categories }, categoryId, nodeId)).toMatchObject({
        ...B,
        node: { name: "B", ...kept("B", "A", "C") },
      });
    }
  }
});

it("leaves every node readable when four peers merge four nodes of two categories in a ring", () => {
  const all: [Peer, Peer, Peer, Peer] = [peer(), peer(), peer(), peer()];
  seedSecondNodes(all);

  all[0].library.mergeNodes(B, A);
  all[1].library.mergeNodes(D, B);
  all[2].library.mergeNodes(E, D);
  all[3].library.mergeNodes(A, E);
  sync(all);

  // Each peer first sees a part of the ring, as a chain that ends in its own category. Each one undoes a merge and removes no node, so no peer removes the original of another.
  for (const { store } of all) {
    const { categories } = store.read();
    expect(categories.c1?.nodes).toEqual({
      a: full("A", "E"),
      d: { x: 0, y: 0, ref: E, kept: kept("D", "B") },
    });
    expect(categories.c2?.nodes).toEqual({ b: full("B", "A"), e: full("E", "D") });
    expect(origin({ categories }, "c1", "d")).toMatchObject({ ...E, node: { name: "E" } });
  }
});
