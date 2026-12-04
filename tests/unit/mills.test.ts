import { describe, expect, it, vi } from "vitest";

import {
  boardLayout,
  LibraryService,
  nextNodes,
  WorkspaceService,
  wouldCreateCycle,
} from "../../src/mills";
import {
  ConflictError,
  type CategoryDTO,
  type FilePortProtocol,
  type LibraryDTO,
  type LibraryIndexDTO,
  type LibraryIndexProtocol,
  type LibraryStoreProtocol,
  type LibraryStoresProtocol,
  type NodeDTO,
  type StoreWriterProtocol,
} from "../../src/pacts";
import { BOARD_GAP, NODE_HEIGHT, NODE_WIDTH } from "../../src/specs";

const node = (x = 0, y = 0, labels: string[] = []): NodeDTO => ({
  name: "n",
  description: "",
  x,
  y,
  labels: Object.fromEntries(labels.map((id) => [id, true as const])),
});

const category = (
  nodes: Record<string, NodeDTO>,
  links: Array<[string, string]> = [],
  pinned = false,
): CategoryDTO => ({
  name: "c",
  pinned,
  nodes,
  edges: Object.fromEntries(
    links.map(([source, target]) => [`${source}>${target}`, { source, target }]),
  ),
});

const library = (content: Partial<LibraryDTO>): LibraryDTO => ({
  meta: { name: "lib" },
  categories: {},
  labels: {},
  ...content,
});

function fakeStore(content: LibraryDTO) {
  const writer = {
    put: vi.fn<StoreWriterProtocol["put"]>(),
    remove: vi.fn<StoreWriterProtocol["remove"]>(),
  };
  const listeners = new Set<() => void>();
  const store = {
    read: vi.fn<LibraryStoreProtocol["read"]>(() => content),
    subscribe: vi.fn<LibraryStoreProtocol["subscribe"]>((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    // Notifies inside the write, as the real store does.
    batch: vi.fn<LibraryStoreProtocol["batch"]>((write) => {
      write(writer);
      for (const listener of listeners) listener();
    }),
    share: vi.fn<LibraryStoreProtocol["share"]>(),
    stopSharing: vi.fn<LibraryStoreProtocol["stopSharing"]>(),
    close: vi.fn<LibraryStoreProtocol["close"]>(),
  };
  return { store, writer };
}

function setupWorkspace(
  saved: LibraryIndexDTO = { libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" },
) {
  const opened = new Map<string, ReturnType<typeof fakeStore>>();
  const index = {
    load: vi.fn<LibraryIndexProtocol["load"]>(() => saved),
    save: vi.fn<LibraryIndexProtocol["save"]>(),
  };
  const stores = {
    open: vi.fn<LibraryStoresProtocol["open"]>((id) => {
      const fake = fakeStore(library({ meta: { name: "" } }));
      opened.set(id, fake);
      return fake.store;
    }),
    destroy: vi.fn<LibraryStoresProtocol["destroy"]>(async () => {}),
  };
  const files = {
    parse: vi.fn<FilePortProtocol["parse"]>(),
    download: vi.fn<FilePortProtocol["download"]>(),
  };
  const service = new WorkspaceService(index, stores, files);
  return { service, index, stores, files, opened };
}

describe("wouldCreateCycle", () => {
  const edges = [
    { source: "a", target: "b" },
    { source: "b", target: "c" },
  ];

  it("rejects an edge back to an ancestor", () => {
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
  });

  it("rejects an edge from a node to itself", () => {
    expect(wouldCreateCycle(edges, "a", "a")).toBe(true);
  });

  it("allows a second path forward", () => {
    expect(wouldCreateCycle(edges, "a", "c")).toBe(false);
  });
});

describe("nextNodes", () => {
  it("returns unlabelled nodes with at least one labelled prerequisite", () => {
    const c = category(
      { a: node(0, 0, ["owned"]), b: node(), c: node(), d: node(0, 0, ["owned"]), e: node() },
      [
        ["a", "b"],
        ["c", "b"],
        ["a", "d"],
        ["b", "e"],
      ],
    );
    expect(nextNodes(c, "owned")).toEqual(["b"]);
  });

  it("ignores other labels and edges to deleted nodes", () => {
    const c = category({ a: node(0, 0, ["memorized"]), b: node(), c: node(0, 0, ["owned"]) }, [
      ["a", "b"],
      ["c", "gone"],
    ]);
    expect(nextNodes(c, "owned")).toEqual([]);
  });
});

describe("boardLayout", () => {
  it("puts categories side by side without overlap", () => {
    const first = category({ a: node(100, 50), b: node(300, 200) });
    const second = category({ c: node(-40, 0) });
    const [one, two] = boardLayout([
      ["c1", first],
      ["c2", second],
    ]);
    expect(one).toMatchObject({ categoryId: "c1", x: 0, y: 0, dx: -100 });
    // The heading sits at the corner; the top node starts one node height below it.
    expect(50 + (one?.dy ?? 0)).toBe(NODE_HEIGHT);
    expect(two?.x).toBe(-40 + (two?.dx ?? 0));
    const firstRight = 300 + (one?.dx ?? 0) + NODE_WIDTH;
    expect(-40 + (two?.dx ?? 0)).toBe(firstRight + BOARD_GAP);
  });

  it("gives an empty category a slot", () => {
    expect(boardLayout([["c1", category({})]])).toEqual([
      { categoryId: "c1", x: 0, y: 0, dx: 0, dy: expect.any(Number) },
    ]);
  });
});

describe("LibraryService", () => {
  it("refuses a link that closes a loop", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }, [["a", "b"]]) } }),
    );
    const service = new LibraryService(() => store);
    expect(service.canConnect("c1", "b", "a")).toBe(false);
    expect(() => service.connect("c1", "b", "a")).toThrow(ConflictError);
    expect(writer.put).not.toHaveBeenCalled();
  });

  it("stores a link under an id made of both ends", () => {
    const { store, writer } = fakeStore(
      library({ categories: { c1: category({ a: node(), b: node() }) } }),
    );
    new LibraryService(() => store).connect("c1", "a", "b");
    expect(writer.put).toHaveBeenCalledExactlyOnceWith(["categories", "c1", "edges", "a>b"], {
      source: "a",
      target: "b",
    });
  });

  it("deletes a node together with its links", () => {
    const { store, writer } = fakeStore(
      library({
        categories: {
          c1: category({ a: node(), b: node(), c: node() }, [
            ["a", "b"],
            ["b", "c"],
            ["a", "c"],
          ]),
        },
      }),
    );
    new LibraryService(() => store).deleteNode("c1", "b");
    expect(writer.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "b"]],
      [["categories", "c1", "edges", "a>b"]],
      [["categories", "c1", "edges", "b>c"]],
    ]);
  });

  it("deletes a label together with its marks on nodes", () => {
    const { store, writer } = fakeStore(
      library({
        categories: { c1: category({ a: node(0, 0, ["owned"]), b: node(0, 0, ["other"]) }) },
      }),
    );
    new LibraryService(() => store).deleteLabel("owned");
    expect(writer.remove.mock.calls).toEqual([
      [["labels", "owned"]],
      [["categories", "c1", "nodes", "a", "labels", "owned"]],
    ]);
  });

  it("puts only pinned categories on the board", () => {
    const { store } = fakeStore(
      library({ categories: { c1: category({}, [], true), c2: category({}, [], false) } }),
    );
    expect(new LibraryService(() => store).board().map((item) => item.categoryId)).toEqual(["c1"]);
  });
});

describe("WorkspaceService", () => {
  it("creates a first library on an empty device", () => {
    const { service, opened } = setupWorkspace({ libraries: [], currentId: null });
    const { libraries, currentId } = service.state();
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(opened.get(currentId)?.writer.put).toHaveBeenCalledWith(["meta", "name"], "My library");
  });

  it("keeps a joined library apart from the open one", () => {
    const { service, opened } = setupWorkspace();
    service.join({ lib: "theirs", room: "r", key: "k" });
    const state = service.state();
    expect(state.currentId).toBe("theirs");
    expect(state.libraries.map((ref) => ref.id)).toEqual(["lib1", "theirs"]);
    expect(state.share).toEqual({ ticket: { lib: "theirs", room: "r", key: "k" }, peers: 0 });
    expect(opened.get("lib1")?.store.close).toHaveBeenCalled();
    expect(opened.get("theirs")?.store.share).toHaveBeenCalledWith("r", "k", expect.any(Function));
    // A joining device writes nothing, so it cannot overwrite the host's name.
    expect(opened.get("theirs")?.writer.put).not.toHaveBeenCalled();
  });

  it("makes a new room and key for each sharing session", () => {
    const { service } = setupWorkspace();
    service.share();
    const first = service.state().share?.ticket;
    service.stopSharing();
    expect(service.state().share).toBeNull();
    service.share();
    const second = service.state().share?.ticket;
    expect(first?.lib).toBe("lib1");
    expect(second?.room).not.toBe(first?.room);
    expect(second?.key).not.toBe(first?.key);
  });

  it("reports the peer count the store sends", () => {
    const { service, opened } = setupWorkspace();
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    service.share();
    opened.get("lib1")?.store.share.mock.lastCall?.[2](2);
    expect(service.state().share?.peers).toBe(2);
    expect(listener).toHaveBeenCalled();
  });

  it("imports a file by id, so a second import overwrites", () => {
    const { service, files, opened } = setupWorkspace();
    const c = category({ a: node() });
    const owned = { name: "owned", sign: "★", colour: "#fff" };
    files.parse.mockReturnValue({ version: 1, categories: { c1: c }, labels: { l1: owned } });
    service.importFile("{}");
    service.importFile("{}");
    expect(opened.get("lib1")?.writer.put.mock.calls).toEqual([
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
    ]);
  });

  it("exports one category with every label", () => {
    const { service, files, opened } = setupWorkspace();
    const fire = { ...category({ a: node() }), name: "Fire magic" };
    const labels = { l1: { name: "owned", sign: "★", colour: "#fff" } };
    opened
      .get("lib1")
      ?.store.read.mockReturnValue(library({ categories: { c1: fire, c2: category({}) }, labels }));
    service.exportCategory("c1");
    expect(files.download).toHaveBeenCalledExactlyOnceWith("Fire-magic.technologia.json", {
      version: 1,
      categories: { c1: fire },
      labels,
    });
  });

  it("deletes the open library from the device and opens another", async () => {
    const { service, stores } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
      ],
      currentId: "lib1",
    });
    await service.deleteLibrary();
    expect(service.state().currentId).toBe("lib2");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(stores.destroy).toHaveBeenCalledExactlyOnceWith("lib1");
  });
});
