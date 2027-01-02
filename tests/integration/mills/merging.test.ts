import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { NodeDTO } from "../../../src/pacts/library";
import type { SavedLibrariesGatewayProtocol, SavedLibraryDTO } from "../../../src/pacts/saved";

import { YjsLibraryStores } from "../../../src/links/library/yjs";
import { LibraryService } from "../../../src/mills/library";
import { origin } from "../../../src/mills/nodes";
import { ARRANGE_MAX_STEP_Y } from "../../../src/specs";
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
function peer(pauseMs = 0, saved: Partial<SavedLibrariesGatewayProtocol> = {}) {
  const workspace = workspaceOn(new YjsLibraryStores([], { steps: 3, pauseMs }), saved);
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
        // The history records a write with no origin as a step of the device itself.
        if (from !== to) Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc), "peer");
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
/** What a node shows after the merges of the named nodes into it, or holds under its reference after the merges of the named nodes into it, its own name first. */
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

it("keeps the first label of each of two devices on a reference that became a node again", () => {
  const [first, second] = [peer(), peer()];
  first.store.batch((w) => {
    w.put(["categories", "c1"], empty);
    w.put(["categories", "c1", "nodes", "n1"], {
      x: 1,
      y: 2,
      ref: { categoryId: "c2", nodeId: "o" },
    });
    w.remove(["categories", "c1", "nodes", "n1", "ref"]);
  });
  sync([first, second]);

  first.library.setNodeLabel("c1", "n1", "A", true);
  second.library.setNodeLabel("c1", "n1", "B", true);
  sync([first, second]);

  for (const { store } of [first, second]) {
    expect(store.read().categories.c1?.nodes["n1"]).toMatchObject({ labels: { A: true, B: true } });
  }
});

it("gives a reference without a labels map one when a reference is written over it", () => {
  const [first, second] = [peer(), peer()];
  const reference = { x: 1, y: 2, ref: { categoryId: "c2", nodeId: "o" } };
  first.store.batch((w) => {
    w.put(["categories", "c1"], empty);
    w.put(["categories", "c1", "nodes", "n1"], reference);
    // An older copy holds a reference with no labels map.
    Reflect.apply(w.remove, w, [["categories", "c1", "nodes", "n1", "labels"]]);
  });
  first.store.batch((w) => {
    w.put(["categories", "c1", "nodes", "n1"], reference);
    w.remove(["categories", "c1", "nodes", "n1", "ref"]);
  });
  sync([first, second]);

  first.library.setNodeLabel("c1", "n1", "A", true);
  second.library.setNodeLabel("c1", "n1", "B", true);
  sync([first, second]);

  for (const { store } of [first, second]) {
    expect(store.read().categories.c1?.nodes["n1"]).toMatchObject({ labels: { A: true, B: true } });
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
  for (const { workspace } of [first, second]) {
    const { categories } = workspace.state().library;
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

it("shows the final original on each node when two peers merge three nodes in a line", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    // A reached C through B, so C shows what B got from A, and A names C.
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: C },
    });
    expect(categories.c2?.nodes).toEqual({ b: { x: 0, y: 0, ref: C } });
    for (const { categoryId, nodeId } of [A, B, C]) {
      expect(origin({ categories }, categoryId, nodeId)).toMatchObject({
        ...C,
        node: { name: "C", ...kept("C", "B", "A") },
      });
    }
  }
});

it("shows on one original the descriptions of two nodes that two peers merge into it", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(B, C);
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c2?.nodes.b).toMatchObject(kept("B", "A", "C"));
  }
});

it("shows on one original the descriptions of four nodes that two peers merge into it, two each", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);
  first.store.batch((w) => {
    w.put(["categories", "c4"], { ...empty, nodes: { d: node("D", "ld") } });
    w.put(["categories", "c5"], { ...empty, nodes: { e: node("E", "le") } });
  });
  sync(all);

  first.library.mergeNodes(B, A);
  first.library.mergeNodes(B, C);
  second.library.mergeNodes(B, { categoryId: "c4", nodeId: "d" });
  second.library.mergeNodes(B, { categoryId: "c5", nodeId: "e" });
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c2?.nodes.b).toMatchObject(
      // The first merge of each peer, then the second, each pair by the place of the merged node.
      kept("B", "A", "D", "C", "E"),
    );
  }
});

it("shows the merges of one person in their order", () => {
  const first = peer();
  seed([first]);

  first.library.mergeNodes(B, C);
  first.library.mergeNodes(B, A);

  expect(first.workspace.state().library.categories.c2?.nodes.b).toMatchObject(kept("B", "C", "A"));
});

it.each([
  [
    "one description when both nodes hold the same one",
    "Block a blow.",
    "Block a blow.",
    "Block a blow.",
  ],
  [
    "the description of the duplicate alone when the original has none",
    "",
    "Turn a blade.",
    "Turn a blade.",
  ],
  [
    "each paragraph of the duplicate that the original lacks",
    "Block a blow.\n\nShared.",
    "Shared.\n\nTurn a blade.",
    "Block a blow.\n\nShared.\n\nTurn a blade.",
  ],
  [
    "no more when the original holds each paragraph of the duplicate",
    "Block a blow.\n\nShared.",
    "Shared.",
    "Block a blow.\n\nShared.",
  ],
  [
    "each repeat of a paragraph that the duplicate holds",
    "Block a blow.",
    "Turn.\n\n---\n\nStep.\n\n---",
    "Block a blow.\n\nTurn.\n\n---\n\nStep.\n\n---",
  ],
])("shows %s after a merge", (_case, original, duplicate, shown) => {
  const first = peer();
  seed([first]);
  first.library.updateNode("c2", "b", { description: original });
  first.library.updateNode("c1", "a", { description: duplicate });

  first.library.mergeNodes(B, A);

  expect(first.workspace.state().library.categories.c2?.nodes.b).toMatchObject({
    description: shown,
  });
});

it("shows one order of paragraphs on two devices that made the categories apart", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  const put = ({ store }: Peer, categoryId: string, nodeId: string, name: string) =>
    store.batch((w) =>
      w.put(["categories", categoryId], {
        ...empty,
        nodes: { [nodeId]: node(name, `l${nodeId}`) },
      }),
    );
  put(first, "c2", "b", "B");
  sync(all);
  put(first, "c1", "a", "A");
  put(second, "c3", "c", "C");
  sync(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(B, C);
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c2?.nodes.b).toMatchObject(kept("B", "A", "C"));
  }
});

const shownOnB = ({ workspace }: Peer) =>
  origin(workspace.state().library, B.categoryId, B.nodeId)?.node.description;

// The client id picks the winner of two writes of one value at the same time, so each test runs both ways.
describe.each([
  [1, 2],
  [2, 1],
])("two peers with client ids %i and %i", (one, two) => {
  function pair(): [Peer, Peer] {
    const all: [Peer, Peer] = [peer(), peer()];
    seed(all);
    all[0].doc.clientID = one;
    all[1].doc.clientID = two;
    return all;
  }

  it.each([
    {
      act: "switches a label on it",
      change: ({ library }: Peer) => library.setNodeLabel("c2", "b", "lx", true),
      end: B,
    },
    {
      act: "merges it onward",
      change: ({ library }: Peer) => library.mergeNodes(C, B),
      end: C,
    },
  ])("keeps a description that one edits while the other $act", ({ change, end }) => {
    const all = pair();
    all[0].library.mergeNodes(B, A);
    sync(all);

    change(all[0]);
    all[1].library.updateNode("c2", "b", { description: "Edited" });
    sync(all);

    for (const { workspace } of all) {
      const { categories } = workspace.state().library;
      expect(origin({ categories }, end.categoryId, end.nodeId)?.node.description).toContain(
        "Edited",
      );
    }
  });

  it("keeps both merged descriptions when each merges a node and switches a label", () => {
    const all = pair();
    all[0].library.mergeNodes(B, A);
    all[0].library.setNodeLabel("c2", "b", "lx", true);
    all[1].library.mergeNodes(B, C);
    all[1].library.setNodeLabel("c2", "b", "ly", true);
    sync(all);

    for (const { workspace } of all) {
      expect(workspace.state().library.categories.c2?.nodes.b).toMatchObject({
        description: kept("B", "A", "C").description,
      });
    }
  });

  it("keeps both merged descriptions when each merges a node and edits the description", () => {
    const all = pair();
    all[0].library.mergeNodes(B, A);
    all[0].library.updateNode("c2", "b", { description: "About B\n\nAbout A\n\nFirst" });
    all[1].library.mergeNodes(B, C);
    all[1].library.updateNode("c2", "b", { description: "About B\n\nAbout C\n\nSecond" });
    sync(all);

    for (const shown of all.map(shownOnB)) {
      expect(shown).toContain("About A");
      expect(shown).toContain("About C");
    }
    expect(shownOnB(all[0])).toBe(shownOnB(all[1]));
  });

  it("leaves out a merged paragraph that one removes while the other merges a node and edits", () => {
    const all = pair();
    all[0].library.mergeNodes(B, A);
    all[0].library.updateNode("c2", "b", { description: "About B" });
    all[1].library.mergeNodes(B, C);
    all[1].library.updateNode("c2", "b", { description: "About B\n\nAbout C\n\nSecond" });
    sync(all);

    for (const shown of all.map(shownOnB)) {
      expect(shown).not.toContain("About A");
      expect(shown).toContain("About C");
    }
  });

  it("keeps both merged descriptions when one removes a reference and the other edits", () => {
    const all = pair();
    all[0].library.mergeNodes(B, A);
    all[0].library.updateNode("c2", "b", { description: "About B\n\nAbout A\n\nFirst" });
    all[1].library.mergeNodes(B, C);
    const added = all[1].library.addReference("c1", B, { x: 5, y: 5 });
    all[1].library.deleteNode("c1", added);
    sync(all);

    for (const shown of all.map(shownOnB)) {
      expect(shown).toContain("About A");
      expect(shown).toContain("About C");
    }
  });
});

it.each([
  { when: "one after the other", syncBetween: true },
  { when: "at the same time", syncBetween: false },
])(
  "keeps one copy of a paragraph that three nodes share, merged in a line $when",
  ({ syncBetween }) => {
    for (const [a, b, c, joined] of [
      [
        "Shared\n\nAbout a",
        "Shared\n\nAbout b",
        "Shared\n\nAbout c",
        "Shared\n\nAbout c\n\nAbout b\n\nAbout a",
      ],
      // The stray line break at the end of A stays as typed.
      ["A\n", "B", "A\n", "A\n\n\nB"],
    ] as const) {
      const [first, second] = [peer(), peer()];
      const all: [Peer, ...Peer[]] = [first, second];
      seed(all);
      first.library.updateNode("c1", "a", { description: a });
      first.library.updateNode("c2", "b", { description: b });
      first.library.updateNode("c3", "c", { description: c });
      sync(all);

      first.library.mergeNodes(B, A);
      if (syncBetween) sync(all);
      second.library.mergeNodes(C, B);
      sync(all);

      for (const { workspace } of all) {
        expect(workspace.state().library.categories.c3?.nodes.c).toMatchObject({
          description: joined,
        });
      }
    }
  },
);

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

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c3?.nodes.c).toMatchObject({
      description: "About C",
      labels: { lb: true, lc: true },
    });
  }
});

it("keeps the order of the paragraphs when the end of a line of merges is merged again", () => {
  const all = mergeInLine();
  const last = { categoryId: "c4", nodeId: "d" };
  all[0].store.batch((w) => {
    w.put(["categories", "c4"], { ...empty, nodes: { d: node("D", "ld") } });
  });
  sync(all);

  all[0].library.mergeNodes(last, C);
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c4?.nodes.d).toMatchObject(
      kept("D", "C", "B", "A"),
    );
  }
});

/** What each of two peers shows on C after A, B and C, which hold `texts`, merge in a line. */
function descriptions(atOnce: boolean, texts: string[]) {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);
  for (const [index, { categoryId, nodeId }] of [A, B, C].entries()) {
    first.library.updateNode(categoryId, nodeId, { description: texts[index] });
  }
  sync(all);

  first.library.mergeNodes(B, A);
  (atOnce ? second : first).library.mergeNodes(C, B);
  sync(all);

  return all.map(({ workspace }) => {
    const { categories } = workspace.state().library;
    return origin({ categories }, "c3", "c")?.node.description;
  });
}

it("gives one description when one person merges a line of nodes and when two peers merge it at once", () => {
  const texts = ["Shared\n\nAbout A", "Shared\n\nAbout B", "Shared\n\nAbout C"];
  const joined = "Shared\n\nAbout C\n\nAbout B\n\nAbout A";
  expect(descriptions(false, texts)).toEqual([joined, joined]);
  expect(descriptions(true, texts)).toEqual([joined, joined]);
});

it("does not repeat a shared paragraph that ends with a line break", () => {
  const texts = ["Shared\n", "B", "Shared\n"];
  const joined = "Shared\n\n\nB";
  expect(descriptions(false, texts)).toEqual([joined, joined]);
  expect(descriptions(true, texts)).toEqual([joined, joined]);
});

it("shows one original on each node when three peers merge three nodes in a ring", () => {
  const [first, second, third] = [peer(), peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second, third];
  seed(all);

  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  third.library.mergeNodes(A, C);
  sync(all);

  // The cleanup turns one node back into a node, and it shows what the other two hold.
  // It is the reference in the category with the least id: here A.
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    for (const { categoryId, nodeId } of [A, B, C]) {
      expect(origin({ categories }, categoryId, nodeId)).toMatchObject({
        ...A,
        node: { name: "A", ...kept("A", "C", "B") },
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
/** A node that the cleanup took a merge back from: the label that the merge wrote stays, and the text went back with the merged node. */
const left = (name: string, merged: string) => ({
  ...full(name, merged),
  ...kept(name),
  labels: kept(name, merged).labels,
});

/** A save service that holds the last saved copy. */
function savedCopy() {
  let held: SavedLibraryDTO | null = null;
  return {
    save: async (id, name, _seen, file) => {
      held = { id, name, revision: "r1", file: structuredClone(file) };
      return held.revision;
    },
    load: async () => held,
  } satisfies Partial<SavedLibrariesGatewayProtocol>;
}

it("gives a node merged before a load of the saved copy back with its own content", async () => {
  const first = peer(0, savedCopy());
  const second = peer();
  seed([first, second]);

  first.library.mergeNodes(B, A);
  await first.workspace.saveOnline(null);
  await first.workspace.loadSaved(first.workspace.state().currentId, "replace", null);
  second.library.mergeNodes(A, B);
  sync([first, second]);

  // The ring gives A back as a node: it is in the category with the least id.
  for (const { workspace } of [first, second]) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({ a: full("A", "B") });
    expect(categories.c2?.nodes).toEqual({ b: { x: 0, y: 0, ref: A } });
  }
});

it("adds nothing to the original that a load of the saved copy writes", async () => {
  const saved = savedCopy();
  const first = peer(0, saved);
  const second = peer();
  seed([first, second]);
  first.library.mergeNodes(B, A);
  second.library.mergeNodes(C, B);
  sync([first, second]);
  await first.workspace.saveOnline(null);

  // The saved copy is the one where a person removed the merged content from C.
  const copy = await saved.load();
  Object.assign(copy?.file.categories["c3"]?.nodes["c"] ?? {}, kept("C"));
  const id = first.workspace.state().currentId;
  await first.workspace.loadSaved(id, "replace", null);

  expect((await first.workspace.reviewLoad(id))?.changes).toEqual([]);
  expect(first.workspace.state().library.categories.c3?.nodes.c).toEqual({
    name: "C",
    x: 0,
    y: 0,
    ...kept("C"),
  });
});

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
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: B },
      d: left("D", "B"),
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
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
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
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({
      a: { x: 0, y: 0, ref: B },
      d: left("D", "B"),
    });
    // C reached B through A, so B shows what C holds and C names B.
    expect(categories.c3?.nodes).toEqual({ c: { x: 0, y: 0, ref: B } });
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
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({
      a: left("A", "E"),
      d: { x: 0, y: 0, ref: E },
    });
    expect(categories.c2?.nodes).toEqual({
      b: left("B", "A"),
      e: { name: "E", x: 0, y: 0, ...kept("E", "D"), labels: kept("E", "D", "B").labels },
    });
    expect(origin({ categories }, "c1", "d")).toMatchObject({ ...E, node: { name: "E" } });
  }
});

it("keeps each description when two peers merge two nodes into each other and each one on into a third", () => {
  const [first, second] = [peer(), peer()];
  seedSecondNodes([first, second]);

  first.library.mergeNodes(B, A);
  first.library.mergeNodes(D, B);
  second.library.mergeNodes(A, B);
  second.library.mergeNodes(E, A);
  sync([first, second]);

  // Each peer took one node out of the category of its last original. The other peer keeps text under that node, so the node stays in the store.
  for (const { workspace } of [first, second]) {
    const { categories } = workspace.state().library;
    expect(Object.keys(categories.c1?.nodes ?? {})).toEqual(["d"]);
    expect(Object.keys(categories.c2?.nodes ?? {})).toEqual(["e"]);
    const shown = [categories.c1?.nodes["d"], categories.c2?.nodes["e"]]
      .map((item) => (item && "description" in item ? item.description : ""))
      .join("\n\n")
      .split("\n\n");
    expect(shown).toEqual(expect.arrayContaining(["About A", "About B", "About D", "About E"]));
  }
});

it("keeps each description when two peers each merge a node into one node and that node on", () => {
  const [first, second] = [peer(), peer()];
  seedSecondNodes([first, second]);
  first.store.batch((w) => w.put(["categories", "c3", "nodes", "f"], node("F", "lf")));
  sync([first, second]);

  first.library.mergeNodes(A, B);
  first.library.mergeNodes(E, A);
  second.library.mergeNodes(A, C);
  second.library.mergeNodes({ categoryId: "c3", nodeId: "f" }, A);
  sync([first, second]);

  for (const { workspace } of [first, second]) {
    const { categories } = workspace.state().library;
    expect(Object.keys(categories.c2?.nodes ?? {})).toEqual(["e"]);
    expect(Object.keys(categories.c3?.nodes ?? {})).toEqual(["f"]);
    expect(categories.c2?.nodes["e"]).toMatchObject({
      description: expect.stringContaining("About B"),
    });
    expect(categories.c3?.nodes["f"]).toMatchObject({
      description: expect.stringContaining("About C"),
    });
  }
});

it("keeps the merge into a node that a merge on another peer hides", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seedSecondNodes(all);

  first.library.mergeNodes(B, A);
  // A is now a copy of B in the category of D, so this merge hides A.
  first.library.mergeNodes(D, B);
  second.library.mergeNodes(A, C);
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({
      d: { name: "D", x: 0, y: 0, ...kept("D", "B", "C", "A") },
    });
    expect(categories.c3?.nodes.c).toEqual({ x: 0, y: 0, ref: D });
  }
});

it("gives a hidden merged node back when a person deletes its original", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seedSecondNodes(all);

  first.library.mergeNodes(B, A);
  first.library.mergeNodes(D, B);
  expect(Object.keys(first.workspace.state().library.categories.c1?.nodes ?? {})).toEqual(["d"]);
  first.library.deleteNode("c1", "d");
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes.a).toMatchObject(whole("A"));
    expect(categories.c2?.nodes.b).toMatchObject(whole("B"));
  }
});

it("gives a merged node back when a person deletes its original", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(B, A);
  first.library.deleteNode("c2", "b");
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c1?.nodes.a).toMatchObject(whole("A"));
  }
});

it("shows a removed merged node on the end of a line when another person removes its original, a merged node, at the same time", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(C, B);
  first.library.deleteNode("c2", "b");
  second.library.mergeNodes(B, A);
  second.library.deleteNode("c1", "a");
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({});
    expect(categories.c2?.nodes).toEqual({});
    expect(categories.c3?.nodes.c).toMatchObject(whole("C", "B", "A"));
  }
});

it.each(["the original", "its category"])(
  "gives a removed merged node back when another person deletes %s at the same time",
  (deleted) => {
    const [first, second] = [peer(), peer()];
    const all: [Peer, ...Peer[]] = [first, second];
    seed(all);

    if (deleted === "the original") first.library.deleteNode("c2", "b");
    else first.library.deleteCategory("c2");
    second.library.mergeNodes(B, A);
    second.library.deleteNode("c1", "a");
    sync(all);

    for (const { workspace } of all) {
      expect(workspace.state().library.categories.c1?.nodes.a).toMatchObject(whole("A"));
    }
  },
);

it("brings a removed merged node back as a reference on undo", () => {
  const one = peer();
  const { library, workspace, store } = one;
  seed([one]);
  library.mergeNodes(B, A);

  library.deleteNode("c1", "a");
  expect(workspace.state().library.categories.c1?.nodes).toEqual({});
  store.undo();

  expect(workspace.state().library.categories.c1?.nodes.a).toEqual({ x: 0, y: 0, ref: B });
  expect(workspace.state().library.categories.c2?.nodes.b).toMatchObject(whole("B", "A"));
});

it("shows the content of a removed merged node on its original, and no node after the original goes", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);

  first.library.mergeNodes(B, A);
  first.library.deleteNode("c1", "a");
  sync(all);
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({});
    expect(categories.c2?.nodes.b).toMatchObject(whole("B", "A"));
  }

  second.library.deleteNode("c2", "b");
  sync(all);
  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({});
    expect(categories.c2?.nodes).toEqual({});
  }
});

it("gives back a node that a released version merged with no content", () => {
  const { store, library } = peer();
  const bare = { name: "A", description: "", x: 0, y: 0, labels: {} };
  store.batch((w) => {
    w.put(["categories", "c1"], { name: "", pinned: false, nodes: { a: bare }, edges: {} });
    w.put(["categories", "c2"], { name: "", pinned: false, nodes: { b: bare }, edges: {} });
  });
  // A released version writes only the reference, with no record of what it copied.
  store.batch((w) => w.put(["categories", "c1", "nodes", "a", "ref"], B));

  library.deleteNode("c2", "b");

  expect(store.read().categories.c1?.nodes.a).toEqual(bare);
});

/** Two peers merge A into B and B into C at the same time. */
function mergeInLine(): [Peer, Peer] {
  const all: [Peer, Peer] = [peer(), peer()];
  seed(all);
  all[0].library.mergeNodes(B, A);
  all[1].library.mergeNodes(C, B);
  sync(all);
  return all;
}

const whole = (name: string, ...merged: string[]) => ({ name, ...kept(name, ...merged) });

it("takes back the first merge of a line, and redoes it", () => {
  const all = mergeInLine();

  all[0].store.undo();
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes.a).toMatchObject(whole("A"));
    expect(categories.c2?.nodes.b).toMatchObject({ ref: C });
    expect(categories.c3?.nodes.c).toMatchObject(whole("C", "B"));
  }

  all[0].store.redo();
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c3?.nodes.c).toMatchObject(whole("C", "B", "A"));
  }
});

it("takes back the second merge of a line, and redoes it", () => {
  const all = mergeInLine();

  all[1].store.undo();
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes.a).toMatchObject({ ref: B });
    expect(categories.c2?.nodes.b).toMatchObject(whole("B", "A"));
    expect(categories.c3?.nodes.c).toMatchObject(whole("C"));
  }

  all[1].store.redo();
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c3?.nodes.c).toMatchObject(whole("C", "B", "A"));
  }
});

it.each(["About B", "About B\n\nAbout A, fixed"])(
  "keeps what a person removed after a merge out of a later line of merges: %j",
  (description) => {
    const all: [Peer, Peer] = [peer(), peer()];
    seed(all);
    // A fourth category, so the line of merges ends in the category of no reference.
    const last = { categoryId: "c4", nodeId: "d" };
    all[0].store.batch((w) => {
      w.put(["categories", "c4"], { ...empty, nodes: { d: node("D", "ld") } });
    });
    sync(all);
    all[0].library.mergeNodes(B, A);
    all[0].library.updateNode("c2", "b", { description });
    all[0].library.setNodeLabel("c2", "b", "la", false);
    sync(all);

    all[0].library.mergeNodes(C, B);
    all[1].library.mergeNodes(last, C);
    sync(all);

    for (const { workspace } of all) {
      expect(workspace.state().library.categories.c4?.nodes.d).toMatchObject({
        description: `About D\n\nAbout C\n\n${description}`,
        labels: { ld: true, lc: true, lb: true },
      });
    }
  },
);

it.each(["a reference", "its category"])(
  "keeps a line of merges whole when a person deletes %s in the middle of it",
  (deleted) => {
    const all = mergeInLine();

    if (deleted === "a reference") all[0].library.deleteNode("c2", "b");
    else all[0].library.deleteCategory("c2");
    sync(all);

    for (const { workspace } of all) {
      const { categories } = workspace.state().library;
      expect(categories.c1?.nodes.a).toMatchObject({ ref: C });
      expect(categories.c3?.nodes.c).toMatchObject(whole("C", "B", "A"));
    }
  },
);

it("takes back no change from outside a field when a peer overwrote the typed text", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, Peer] = [first, second];
  seed(all);
  const description = ["categories", "c1", "nodes", "a", "description"] as const;

  first.store.batch((w) => w.put(["categories", "c1", "nodes", "a", "x"], 99));
  const field = first.workspace.fieldHistory();
  first.store.batch((w) => w.put(description, "mine"));
  sync(all);
  second.store.batch((w) => w.put(description, "theirs"));
  sync(all);
  field.undo();

  expect(first.store.read().categories.c1?.nodes.a).toMatchObject({
    description: "theirs",
    x: 99,
  });
});

it("takes back the typing in a field that follows another change at once", () => {
  const { store, workspace } = peer(60_000);
  store.batch((w) => w.put(["labels", "l"], { name: "", sign: "", colour: "#495057" }));
  store.batch((w) => w.put(["labels", "l", "sign"], "S"));
  const field = workspace.fieldHistory();
  store.batch((w) => w.put(["labels", "l", "name"], "Typed"));

  field.undo();
  expect(store.read().labels.l).toMatchObject({ name: "", sign: "S" });
  field.redo();
  expect(store.read().labels.l).toMatchObject({ name: "Typed", sign: "S" });
});

/** A node that a merge turned into a reference: its own data stays under the `ref`. */
const merged = (name: string, categoryId: string, nodeId: string) => ({
  ...node(name, `l${name.toLowerCase()}`),
  ref: { categoryId, nodeId },
});

it("keeps the link into a node that a chain of references gives back", () => {
  const { store } = peer();

  store.batch((w) => {
    w.put(["categories", "c1"], {
      ...empty,
      nodes: { a: merged("A", "c2", "b"), c: merged("C", "c2", "d") },
    });
    w.put(["categories", "c2"], {
      ...empty,
      nodes: { b: merged("B", "c1", "c"), d: node("D", "ld"), x: node("X", "lx") },
      edges: { "x>b": { source: "x", target: "b" } },
    });
  });

  const { categories } = store.read();
  expect(categories.c1?.nodes).toEqual({
    a: { x: 0, y: 0, ref: B },
    c: node("C", "lc"),
  });
  expect(categories.c2?.nodes.b).toEqual(node("B", "lb"));
  expect(categories.c2?.edges).toEqual({ "x>b": { source: "x", target: "b" } });
});

it("gives back one node of a chain and hides the next one, which it named", () => {
  const { store } = peer();

  store.batch((w) => {
    w.put(["categories", "c1"], {
      ...empty,
      nodes: { a: merged("A", "c2", "b"), c: merged("C", "c1", "d"), d: node("D", "ld") },
    });
    w.put(["categories", "c2"], { ...empty, nodes: { b: merged("B", "c1", "c") } });
  });

  const { categories, merged: held } = store.read();
  expect(categories.c1?.nodes).toEqual({
    a: { x: 0, y: 0, ref: B },
    c: { x: 0, y: 0, ref: D },
    d: node("D", "ld"),
  });
  expect(held.c1?.c).toMatchObject({ hidden: true });
  expect(categories.c2?.nodes).toEqual({ b: node("B", "lb") });
});

/** One person, with node D next to A. */
function alone() {
  const one = peer();
  seedSecondNodes([one]);
  return { ...one, nodes: () => one.workspace.state().library.categories };
}

it("gives back each node of a line of three merges when a person deletes its end", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.mergeNodes(D, B);
  library.mergeNodes(C, D);

  library.deleteNode("c3", "c");

  expect(nodes().c1?.nodes.a).toMatchObject(whole("A"));
});

it("keeps a removed merged node away when its original is merged on and that node goes", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.mergeNodes(D, B);

  library.deleteNode("c1", "d");

  expect(nodes().c1?.nodes).toEqual({});
  expect(nodes().c2?.nodes.b).toMatchObject(whole("B", "A"));
});

it("keeps the text of a removed merged node on its original when the end of the line goes", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.mergeNodes(C, B);

  library.deleteNode("c3", "c");

  expect(nodes().c1?.nodes.a).toBeUndefined();
  expect(nodes().c2?.nodes.b).toMatchObject(whole("B", "A"));
});

it("removes a line of removed merged nodes with its end", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.mergeNodes(C, B);
  library.deleteNode("c2", "b");

  library.deleteNode("c3", "c");

  expect(nodes().c1?.nodes.a).toBeUndefined();
  expect(nodes().c2?.nodes.b).toBeUndefined();
});

it("offers no line to a removed merged node, and arranges the nodes without it", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.deleteNode("c1", "d");
  const id = library.addNode("c1", { x: 0, y: 80 });

  expect(library.nearLink("c1", id, { x: 0, y: 80 })).toBeNull();
  library.arrangeNodes("c1", { x: 0, y: 0, width: 1000, height: 800 });
  const arranged = nodes().c1?.nodes[id];

  library.deleteCategory("c1");
  const other = library.addCategory("Alone");
  const single = library.addNode(other, { x: 0, y: 80 });
  library.arrangeNodes(other, { x: 0, y: 0, width: 1000, height: 800 });

  expect(arranged).toMatchObject({ x: nodes()[other]?.nodes[single]?.x });
});

it("puts a required reference in the place of a removed merged node", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.deleteNode("c1", "d");
  const target = library.addNode("c1", { x: 0, y: ARRANGE_MAX_STEP_Y });

  const id = library.requireOriginal({ categoryId: "c1", nodeId: target }, C);

  expect(nodes().c1?.nodes[id]).toMatchObject({ x: 0, y: 0 });
});

it("removes a removed merged node whose original went before the end of its line", () => {
  const { library, nodes } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c1", "a");
  library.mergeNodes(C, B);
  library.deleteCategory("c2");

  library.deleteNode("c3", "c");

  expect(nodes().c1?.nodes.a).toBeUndefined();
});

it("keeps a removed merged node away when another person merges its original on, and that end goes", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seed(all);
  first.library.mergeNodes(B, A);
  first.library.deleteNode("c1", "a");
  second.library.mergeNodes(C, B);
  sync(all);

  first.library.deleteNode("c3", "c");
  sync(all);

  for (const { workspace } of all) {
    const { categories } = workspace.state().library;
    expect(categories.c1?.nodes).toEqual({});
    expect(categories.c2?.nodes.b).toMatchObject(whole("B", "A"));
  }
});

it("merges a node that has a line from a node that another person removes at the same time", () => {
  const [first, second] = [peer(), peer()];
  const all: [Peer, ...Peer[]] = [first, second];
  seedSecondNodes(all);
  first.library.mergeNodes(B, A);
  sync(all);

  first.library.deleteNode("c1", "a");
  second.library.connect("c1", "a", "d");
  sync(all);
  first.library.mergeNodes(B, D);
  sync(all);

  for (const { workspace } of all) {
    expect(workspace.state().library.categories.c1?.nodes.d).toEqual({ x: 0, y: 0, ref: B });
  }
});

it("removes a merged node that came back as a node, when a person deletes it", () => {
  const { library, nodes, store } = alone();
  library.mergeNodes(B, A);
  library.deleteNode("c2", "b");
  expect(nodes().c1?.nodes.a).toMatchObject(whole("A"));
  expect(store.read().merged.c1?.a).toBeUndefined();

  library.deleteNode("c1", "a");

  expect(store.read().categories.c1?.nodes.a).toBeUndefined();
});
