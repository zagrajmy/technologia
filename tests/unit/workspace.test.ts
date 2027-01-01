import { describe, expect, it, vi } from "vitest";

import { WorkspaceService } from "../../src/mills/workspace";
import { type Id } from "../../src/pacts/common";
import {
  type FilePortProtocol,
  type ExampleLibraryProtocol,
  type LibraryDTO,
  type LibraryStoresProtocol,
} from "../../src/pacts/library";
import {
  NotSavedError,
  StaleCopyError,
  type SavedLibrariesGatewayProtocol,
} from "../../src/pacts/saved";
import { type LibraryIndexProtocol, type LibraryRefDTO } from "../../src/pacts/workspace";
import { category, fakeStore, library, node, reference, text } from "./helpers";

const TWO_LIBRARIES = {
  libraries: [
    { id: "lib1", name: "Mine" },
    { id: "lib2", name: "Other" },
  ],
  currentId: "lib1",
};

interface Stored {
  /** `null` is storage with no list in it. */
  libraries: LibraryRefDTO[] | null;
  currentId: Id | null;
}

/** What another peer, another tab or the person adds to the open library. */
const addCategory = (fake: ReturnType<typeof fakeStore>, content: LibraryDTO) => {
  fake.store.read.mockReturnValue({
    ...content,
    categories: { ...content.categories, c9: category({}) },
  });
  fake.store.batch(() => {});
  fake.store.batch.mockClear();
};

function setupWorkspace(
  initial: Stored = { libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" },
  /** What each library holds on this device. A library that is not named holds nothing. */
  contents: Record<Id, LibraryDTO> = {},
) {
  const opened = new Map<string, ReturnType<typeof fakeStore>>();
  const otherTabs = new Set<() => void>();
  // The two values of the real storage, shared by every tab.
  let stored = initial;
  const index = {
    libraries: vi.fn<LibraryIndexProtocol["libraries"]>(() => stored.libraries),
    saveLibraries: vi.fn<LibraryIndexProtocol["saveLibraries"]>((libraries) => {
      stored = { ...stored, libraries };
    }),
    currentId: vi.fn<LibraryIndexProtocol["currentId"]>(() => stored.currentId),
    saveCurrentId: vi.fn<LibraryIndexProtocol["saveCurrentId"]>((currentId) => {
      stored = { ...stored, currentId };
    }),
    subscribe: vi.fn<LibraryIndexProtocol["subscribe"]>((listener) => {
      otherTabs.add(listener);
      return () => otherTabs.delete(listener);
    }),
  };
  /** What another tab saved, before this tab hears of it. */
  const changeInOtherTab = (other: Stored) => {
    stored = other;
  };
  /** What another tab does when it saves the list. */
  const saveInOtherTab = (other: Stored) => {
    changeInOtherTab(other);
    tellThisTab();
  };
  /** What the browser sends to this tab when another tab changes the list. */
  const tellThisTab = () => {
    for (const listener of otherTabs) listener();
  };
  /** What happens when something outside the app removes the stored list. No tab hears of it. */
  const clearStorage = () => {
    stored = { ...stored, libraries: null };
  };
  const stores = {
    open: vi.fn<LibraryStoresProtocol["open"]>((id) => {
      const fake = fakeStore(contents[id] ?? library({ meta: { name: "" } }));
      opened.set(id, fake);
      return fake.store;
    }),
    destroy: vi.fn<LibraryStoresProtocol["destroy"]>(async () => {}),
  };
  const files = {
    choose: vi.fn<FilePortProtocol["choose"]>(async () => ({ name: "lib.json", text: "{}" })),
    parse: vi.fn<FilePortProtocol["parse"]>(),
    download: vi.fn<FilePortProtocol["download"]>(),
  };
  const saved = {
    list: vi.fn<SavedLibrariesGatewayProtocol["list"]>(async () => []),
    save: vi.fn<SavedLibrariesGatewayProtocol["save"]>(async () => "rev-new"),
    load: vi.fn<SavedLibrariesGatewayProtocol["load"]>(async () => null),
    delete: vi.fn<SavedLibrariesGatewayProtocol["delete"]>(async () => {}),
    openViewLink: vi.fn<SavedLibrariesGatewayProtocol["openViewLink"]>(async () => "token"),
    closeViewLink: vi.fn<SavedLibrariesGatewayProtocol["closeViewLink"]>(async () => {}),
    loadViewed: vi.fn<SavedLibrariesGatewayProtocol["loadViewed"]>(async () => null),
    nameViewLink: vi.fn<SavedLibrariesGatewayProtocol["nameViewLink"]>(async () => {}),
    loadNamed: vi.fn<SavedLibrariesGatewayProtocol["loadNamed"]>(async () => null),
  };
  const example = {
    load: vi.fn<ExampleLibraryProtocol["load"]>(async () => ({
      version: 1,
      categories: {},
      labels: {},
    })),
  };
  const service = new WorkspaceService(index, stores, files, saved, example);
  return {
    service,
    example,
    index,
    stores,
    files,
    saved,
    opened,
    saveInOtherTab,
    changeInOtherTab,
    tellThisTab,
    clearStorage,
    stored: () => stored,
  };
}

describe("WorkspaceService", () => {
  it("creates a first library on an empty device", () => {
    const { service, opened } = setupWorkspace({ libraries: [], currentId: null });
    const { libraries, currentId } = service.state();
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(opened.get(currentId)?.writer.put).toHaveBeenCalledWith(["meta", "name"], "My library");
  });

  it("creates a first library when no list is stored", () => {
    const { service, stored } = setupWorkspace({ libraries: null, currentId: null });
    const { libraries, currentId } = service.state();
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(stored().libraries).toEqual(libraries);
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
    expect(service.state().share?.peers).toBe(0);
    listener.mockClear();
    opened.get("lib1")?.store.share.mock.lastCall?.[2](2);
    expect(service.state().share?.peers).toBe(2);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("imports a file by id, so a second import overwrites", async () => {
    const { service, files, opened } = setupWorkspace();
    const c = category({ a: node() });
    const owned = { name: "owned", sign: "★", colour: "#fff" };
    const texts = { t1: text("c1") };
    files.parse.mockReturnValue({
      version: 1,
      categories: { c1: c },
      labels: { l1: owned },
      texts,
    });
    await service.importFile();
    await service.importFile();
    expect(opened.get("lib1")?.writer.put.mock.calls).toEqual([
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
      [["texts", "t1"], texts.t1],
      [["categories", "c1"], c],
      [["labels", "l1"], owned],
      [["texts", "t1"], texts.t1],
    ]);
  });

  it("takes the theme of an imported file and drops the colours the file does not replace", async () => {
    const { service, files, opened } = setupWorkspace();
    files.parse.mockReturnValue({
      version: 1,
      theme: { preset: "night", grid: false, node: "#123456" },
      categories: {},
      labels: {},
    });
    await service.importFile();
    const writer = opened.get("lib1")?.writer;
    expect(writer?.put.mock.calls).toEqual([
      [["theme", "preset"], "night"],
      [["theme", "grid"], false],
      [["theme", "node"], "#123456"],
    ]);
    expect(writer?.remove).toHaveBeenCalledTimes(8);
    // The removals come first, so they cannot take the colour of the file away.
    expect(writer?.remove.mock.invocationCallOrder.at(-1)).toBeLessThan(
      writer?.put.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it("imports the text the person chose and names the file", async () => {
    const { service, files } = setupWorkspace();
    files.choose.mockResolvedValue({ name: "magic.json", text: "the text" });
    files.parse.mockReturnValue({ version: 1, categories: {}, labels: {} });
    expect(await service.importFile()).toBe("magic.json");
    expect(files.parse).toHaveBeenCalledExactlyOnceWith("the text");
  });

  it("imports nothing when the person cancels", async () => {
    const { service, files, opened } = setupWorkspace();
    files.choose.mockResolvedValue(null);
    expect(await service.importFile()).toBeNull();
    expect(files.parse).not.toHaveBeenCalled();
    expect(opened.get("lib1")?.writer.put).not.toHaveBeenCalled();
  });

  it("takes the saved themes of an imported file", async () => {
    const { service, files, opened } = setupWorkspace();
    const mine = { name: "Mine", preset: "paper", link: "#abcdef" } as const;
    files.parse.mockReturnValue({ version: 1, themes: { t1: mine }, categories: {}, labels: {} });
    await service.importFile();
    expect(opened.get("lib1")?.writer.put).toHaveBeenCalledExactlyOnceWith(["themes", "t1"], mine);
  });

  it("exports the library with its theme and its saved themes", () => {
    const { service, files, opened } = setupWorkspace();
    const theme = { preset: "parchment", grid: false, link: "#abcdef" } as const;
    const themes = { t1: { name: "Mine", preset: "night" } } as const;
    opened.get("lib1")?.store.read.mockReturnValue(library({ theme, themes }));
    service.exportLibrary();
    expect(files.download).toHaveBeenCalledExactlyOnceWith("Mine.technologia.json", {
      version: 1,
      theme,
      themes,
      categories: {},
      labels: {},
      texts: {},
    });
  });

  it("exports what a merged node adds to its original, and not what it holds", () => {
    const { service, files, opened } = setupWorkspace();
    const categories = { c1: category({ a: reference("c2", "b") }), c2: category({ b: node() }) };
    const held = { description: "About A", labels: {}, carried: { description: "", labels: {} } };
    opened
      .get("lib1")
      ?.store.read.mockReturnValue(library({ categories, merged: { c1: { a: held } } }));
    service.exportLibrary();
    const file = files.download.mock.lastCall?.[1];
    expect(file).not.toHaveProperty("merged");
    expect(file?.categories.c2).toEqual(category({ b: { ...node(), description: "About A" } }));
  });

  it("exports one category with every label and with its own texts", () => {
    const { service, files, opened } = setupWorkspace();
    const fire = { ...category({ a: node() }), name: "Fire magic" };
    const labels = { l1: { name: "owned", sign: "★", colour: "#fff" } };
    const texts = { t1: text("c1"), t2: text("c2") };
    opened
      .get("lib1")
      ?.store.read.mockReturnValue(
        library({ categories: { c1: fire, c2: category({}) }, labels, texts }),
      );
    service.exportCategory("c1");
    expect(files.download).toHaveBeenCalledExactlyOnceWith("Fire-magic.technologia.json", {
      version: 1,
      categories: { c1: fire },
      labels,
      texts: { t1: texts.t1 },
    });
  });

  it("leaves a text that misses its category out of what it reads and exports", () => {
    const { service, files, opened } = setupWorkspace();
    const texts = { t1: text("c1"), t2: text("gone"), t3: text("constructor") };
    opened
      .get("lib1")
      ?.store.read.mockReturnValue(library({ categories: { c1: category({}) }, texts }));
    opened.get("lib1")?.store.subscribe.mock.lastCall?.[0]();
    expect(service.state().library.texts).toEqual({ t1: texts.t1 });
    service.exportLibrary();
    expect(files.download.mock.lastCall?.[1].texts).toEqual({ t1: texts.t1 });
  });

  it("lists a library another tab created and keeps its own open", () => {
    const { service, stores, saveInOtherTab } = setupWorkspace();
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    saveInOtherTab({ ...TWO_LIBRARIES, currentId: "lib2" });
    expect(service.state().currentId).toBe("lib1");
    expect(service.state().libraries.map((ref) => ref.id)).toEqual(["lib1", "lib2"]);
    expect(listener).toHaveBeenCalledOnce();
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("opens another library when another tab deletes the open one", () => {
    const { service, opened, saveInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    saveInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    expect(service.state().currentId).toBe("lib2");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(opened.get("lib1")?.store.close).toHaveBeenCalled();
  });

  it("does not rewrite the list when it opens a library", () => {
    const { service, index, stored } = setupWorkspace(TWO_LIBRARIES);
    service.openLibrary("lib2");
    expect(index.saveLibraries).not.toHaveBeenCalled();
    expect(stored().currentId).toBe("lib2");
  });

  it("keeps a library another tab created a moment before this tab deletes one", async () => {
    const { service, stored, changeInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    changeInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib2", name: "Other" },
        { id: "lib3", name: "Theirs" },
      ],
      currentId: "lib3",
    });
    await service.deleteLibrary("lib2");
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Mine" },
      { id: "lib3", name: "Theirs" },
    ]);
  });

  it("keeps a library another tab created a moment before the library's name is copied", () => {
    const { service, stored, opened, changeInOtherTab } = setupWorkspace();
    changeInOtherTab({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: "lib3", name: "Theirs" },
      ],
      currentId: "lib3",
    });
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Renamed" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Renamed" },
      { id: "lib3", name: "Theirs" },
    ]);
    expect(service.state().libraries).toEqual(stored().libraries);
  });

  it("keeps its list as stored when the browser refuses to save the list", () => {
    const { service, index, stored } = setupWorkspace();
    index.saveLibraries.mockImplementationOnce(() => {
      throw new Error("QuotaExceeded");
    });
    expect(() => service.createLibrary("New")).toThrow("QuotaExceeded");
    expect(service.state().libraries).toEqual(stored().libraries);
  });

  it("does not write its old name over a rename made in another tab", () => {
    const { service, index, stored, opened, saveInOtherTab } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Mine" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    saveInOtherTab({ libraries: [{ id: "lib1", name: "Renamed" }], currentId: "lib1" });
    index.saveLibraries.mockClear();
    // The open library's content changes, but its name stays "Mine".
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(index.saveLibraries).not.toHaveBeenCalled();
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Renamed" }]);
    expect(service.state().library.meta.name).toBe("Renamed");
  });

  it("shows the name another tab gave the open library", () => {
    const { service, saveInOtherTab } = setupWorkspace();
    saveInOtherTab({ libraries: [{ id: "lib1", name: "Renamed" }], currentId: "lib1" });
    expect(service.state().library.meta.name).toBe("Renamed");
  });

  it("renames the open library in the list", () => {
    const { service, stored, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(library({ meta: { name: "Mine" } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    fake?.store.read.mockReturnValue(library({ meta: { name: "Next" } }));
    service.renameLibrary("Next");
    expect(fake?.writer.put).toHaveBeenCalledExactlyOnceWith(["meta", "name"], "Next");
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Next" }]);
  });

  it("keeps a library another tab created a moment before this tab creates one", () => {
    const { service, stored, changeInOtherTab } = setupWorkspace();
    changeInOtherTab({ ...TWO_LIBRARIES, currentId: "lib2" });
    service.createLibrary("New");
    const { currentId } = service.state();
    const expected = [
      { id: "lib1", name: "Mine" },
      { id: "lib2", name: "Other" },
      { id: currentId, name: "New" },
    ];
    expect(stored()).toEqual({ libraries: expected, currentId });
    expect(service.state().libraries).toEqual(expected);
  });

  it("leaves out a library another tab deleted a moment before this tab creates one", () => {
    const { service, stored, changeInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    changeInOtherTab({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    service.createLibrary("New");
    const { currentId } = service.state();
    expect(stored()).toEqual({
      libraries: [
        { id: "lib1", name: "Mine" },
        { id: currentId, name: "New" },
      ],
      currentId,
    });
  });

  it("keeps its libraries when the stored list is cleared before this tab creates one", () => {
    const { service, stored, clearStorage } = setupWorkspace(TWO_LIBRARIES);
    clearStorage();
    service.createLibrary("New");
    const { currentId } = service.state();
    const expected = [...TWO_LIBRARIES.libraries, { id: currentId, name: "New" }];
    expect(stored().libraries).toEqual(expected);
    expect(service.state().libraries).toEqual(expected);
  });

  it("opens a library it holds when the stored list is cleared, and keeps the list", () => {
    const { service, stored, clearStorage } = setupWorkspace(TWO_LIBRARIES);
    clearStorage();
    service.openLibrary("lib2");
    expect(service.state().currentId).toBe("lib2");
    service.createLibrary("New");
    const { currentId } = service.state();
    expect(stored().libraries).toEqual([
      ...TWO_LIBRARIES.libraries,
      { id: currentId, name: "New" },
    ]);
  });

  it("keeps the other libraries when this tab deletes one after the stored list is cleared", async () => {
    const { service, stored, clearStorage } = setupWorkspace(TWO_LIBRARIES);
    clearStorage();
    await service.deleteLibrary("lib2");
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Mine" }]);
    expect(service.state().libraries).toEqual([{ id: "lib1", name: "Mine" }]);
  });

  it("keeps its libraries when the stored list is cleared and the tab hears of it", () => {
    const { service, stored, clearStorage, tellThisTab } = setupWorkspace(TWO_LIBRARIES);
    clearStorage();
    tellThisTab();
    expect(service.state().currentId).toBe("lib1");
    expect(service.state().libraries).toEqual(TWO_LIBRARIES.libraries);
    service.createLibrary("New");
    expect(stored().libraries).toHaveLength(3);
  });

  it("does not reopen a library another tab deleted when this tab deletes the open one", async () => {
    const { service, stored, changeInOtherTab } = setupWorkspace({
      ...TWO_LIBRARIES,
      currentId: "lib2",
    });
    changeInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    await service.deleteLibrary("lib2");
    const { currentId, libraries } = service.state();
    expect(currentId).not.toBe("lib1");
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
    expect(stored()).toEqual({ libraries, currentId });
  });

  it("does not open a library another tab deleted", () => {
    const { service, stores, changeInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    changeInOtherTab({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    service.openLibrary("lib2");
    expect(stores.open).toHaveBeenCalledTimes(1);
    expect(service.state().currentId).toBe("lib1");
  });

  it("removes a loop that two peers close at the same moment", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const looped = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: looped } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = category({ a: node(), b: node() }, [["a", "b"]]);
      fake.store.read.mockReturnValue(library({ categories: { c1: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "edges", "b>a"]]]);
  });

  it("removes a link that ends on a reference after a merge on another peer", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const merged = category(
      { skill: node(), spell: node(), copy: reference("c1", "skill"), other: node() },
      [
        ["spell", "copy"],
        ["copy", "other"],
        ["skill", "other"],
      ],
    );
    fake?.store.read.mockReturnValue(library({ categories: { c2: merged } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...merged, edges: { ...merged.edges } };
      delete kept.edges["spell>copy"];
      fake.store.read.mockReturnValue(library({ categories: { c2: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c2", "edges", "spell>copy"]]]);
  });

  it("keeps a link out of a reference when a link into it goes", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const both = category({ a: node(), r: reference("c2", "o") }, [
      ["a", "r"],
      ["r", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: both } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...both, edges: { ...both.edges } };
      delete kept.edges["a>r"];
      fake.store.read.mockReturnValue(library({ categories: { c1: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "edges", "a>r"]]]);
  });

  it("keeps a link into a reference that a ring turns back into a node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const ring = {
      c1: category({ a: reference("c2", "b"), c: node() }, [["c", "a"]]),
      c2: category({ b: reference("c1", "a") }),
    };
    fake?.store.read.mockReturnValue(library({ categories: ring }));
    fake?.writer.remove.mockImplementation(() => {
      const open = { ...ring, c1: category({ a: node(), c: node() }, [["c", "a"]]) };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("turns the least reference of a ring back into a node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const ring = {
      c1: category({ a: reference("c2", "b"), self: node() }),
      c2: category({ b: reference("c1", "a"), tail: reference("c1", "a") }),
    };
    fake?.store.read.mockReturnValue(library({ categories: ring }));
    fake?.writer.remove.mockImplementation(() => {
      const open = { c1: category({ a: node(), self: node() }), c2: ring.c2 };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c1", "nodes", "a", "ref"]]]);
  });

  it("leaves a chain of references that does not close", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const chain = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c3", "c") }),
      c3: category({ c: node() }),
    };
    fake?.store.read.mockReturnValue(library({ categories: chain }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
  });

  it("turns the last reference of a chain that leads back to its own category into a node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    // "x>b" ends on a reference that becomes a node again, so it stays.
    const back = {
      c1: category({ a: reference("c2", "b"), d: node() }),
      c2: category({ b: reference("c1", "d"), x: node() }, [["x", "b"]]),
    };
    fake?.store.read.mockReturnValue(library({ categories: back }));
    fake?.writer.remove.mockImplementation(() => {
      const open = { ...back, c2: category({ b: node(), x: node() }, [["x", "b"]]) };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([[["categories", "c2", "nodes", "b", "ref"]]]);
    expect(fake?.writer.put).not.toHaveBeenCalled();
  });

  it("keeps a link into each reference of a chain that becomes a node again", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const back = {
      c1: category({ a: reference("c2", "b"), c: reference("c2", "d") }),
      c2: category({ b: reference("c1", "c"), d: node(), x: node() }, [["x", "b"]]),
    };
    fake?.store.read.mockReturnValue(library({ categories: back }));
    fake?.writer.remove.mockImplementation(() => {
      const open = {
        c1: category({ a: reference("c2", "b"), c: node() }),
        c2: category({ b: node(), d: node(), x: node() }, [["x", "b"]]),
      };
      fake.store.read.mockReturnValue(library({ categories: open }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "c", "ref"]],
      [["categories", "c2", "nodes", "b", "ref"]],
    ]);
  });

  it("makes a node of a reference that named a replaced reference", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const mixed = {
      c1: category({ a: reference("c2", "b"), c: reference("c1", "d"), d: node() }),
      c2: category({ b: reference("c1", "c") }),
    };
    fake?.store.read.mockReturnValue(library({ categories: mixed }));
    const calls: string[] = [];
    fake?.writer.put.mockImplementation((...[path]) => void calls.push(`put ${path.join("/")}`));
    fake?.writer.remove.mockImplementation((path) => {
      calls.push(`remove ${path.join("/")}`);
      fake.store.read.mockReturnValue(library({}));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    // `b` stops being a reference, so no write gives it the original of `c` to name.
    expect(calls).toEqual(["remove categories/c2/nodes/b/ref", "remove categories/c1/nodes/c"]);
  });

  it("puts the original in the place of a reference that names a node of its own category", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const back = {
      c1: category({ a: reference("c1", "d"), d: node(), e: node(), f: node() }, [
        ["a", "e"],
        ["a", "d"],
        ["e", "f"],
      ]),
    };
    fake?.store.read.mockReturnValue(library({ categories: back }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...back, c1: category({ d: node(), e: node(), f: node() }, [["e", "f"]]) };
      fake.store.read.mockReturnValue(library({ categories: kept }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([
      [["categories", "c1", "nodes", "a"]],
      [["categories", "c1", "edges", "a>e"]],
      [["categories", "c1", "edges", "a>d"]],
    ]);
    expect(fake?.writer.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "d>e"], { source: "d", target: "e" }],
    ]);
  });

  it("moves a link of a displaced reference against the links that the cleanup keeps", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    // "x>r" ends on a reference and goes, so "o>x" closes no loop.
    const back = {
      c1: category({ r: reference("c1", "o"), o: node(), x: node() }, [
        ["r", "x"],
        ["x", "r"],
      ]),
    };
    fake?.store.read.mockReturnValue(library({ categories: back }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = { ...back, c1: category({ o: node(), x: node() }) };
      fake.store.read.mockReturnValue(library({ categories: kept }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "o>x"], { source: "o", target: "x" }],
    ]);
  });

  it("moves a link of a displaced reference against the links that are left when a loop goes", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    // "c>a" closes a loop and goes, so "a>c" closes no loop.
    const nodes = { a: node(), b: node(), c: node() };
    const back = {
      c1: category({ ...nodes, r: reference("c1", "a") }, [
        ["a", "b"],
        ["b", "c"],
        ["c", "a"],
        ["r", "c"],
      ]),
    };
    fake?.store.read.mockReturnValue(library({ categories: back }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = {
        c1: category(nodes, [
          ["a", "b"],
          ["b", "c"],
          ["a", "c"],
        ]),
      };
      fake.store.read.mockReturnValue(library({ categories: kept }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([
      [["categories", "c1", "edges", "c>a"]],
      [["categories", "c1", "nodes", "r"]],
      [["categories", "c1", "edges", "r>c"]],
    ]);
    expect(fake?.writer.put.mock.calls).toEqual([
      [["categories", "c1", "edges", "a>c"], { source: "a", target: "c" }],
    ]);
  });

  it("hides a link that arrived before its node, and shows it once the node arrives", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const early = category({ a: node() }, [["a", "b"]]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: early } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
    expect(service.state().library.categories.c1?.edges).toEqual({});

    const complete = category({ a: node(), b: node() }, [["a", "b"]]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: complete } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
    expect(service.state().library.categories.c1?.edges).toEqual(complete.edges);
  });

  it("keeps the links that only loop through a missing node", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    // "x" is missing. With it, "a>x" and "x>b" would close a loop with "b>a".
    const through = category({ a: node(), b: node() }, [
      ["a", "x"],
      ["x", "b"],
      ["b", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: through } }));
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove).not.toHaveBeenCalled();
  });

  it("hides a link to a missing node named like a built-in property", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.read.mockReturnValue(
      library({ categories: { c1: category({ a: node() }, [["a", "constructor"]]) } }),
    );
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(service.state().library.categories.c1?.edges).toEqual({});
  });

  it("leaves a link that misses a node out of both exports", () => {
    const { service, files, opened } = setupWorkspace();
    const early = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["a", "x"],
    ]);
    opened.get("lib1")?.store.read.mockReturnValue(library({ categories: { c1: early } }));
    const kept = { c1: { ...early, edges: { "a>b": { source: "a", target: "b" } } } };
    service.exportLibrary();
    service.exportCategory("c1");
    expect(files.download.mock.calls.map(([, file]) => file.categories)).toEqual([kept, kept]);
  });

  it("deletes the open library from the device and opens another", async () => {
    const { service, stores } = setupWorkspace(TWO_LIBRARIES);
    await service.deleteLibrary("lib1");
    expect(service.state().currentId).toBe("lib2");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(stores.destroy).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("deletes nothing when another tab already deleted the confirmed library", async () => {
    const { service, stores, saveInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    saveInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    await service.deleteLibrary("lib1");
    expect(service.state().libraries).toEqual([{ id: "lib2", name: "Other" }]);
    expect(stores.destroy).not.toHaveBeenCalled();
  });

  it("deletes the confirmed library when another one is open by then", async () => {
    const { service, stores, stored } = setupWorkspace(TWO_LIBRARIES);
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    expect(service.state().libraries).toHaveLength(2);
    await service.deleteLibrary("lib2");
    expect(service.state().currentId).toBe("lib1");
    expect(service.state().libraries).toEqual([{ id: "lib1", name: "Mine" }]);
    expect(listener).toHaveBeenCalledOnce();
    expect(stored()).toEqual({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    expect(stores.destroy).toHaveBeenCalledExactlyOnceWith("lib2");
    // The open library stays open: it is not closed and opened again.
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("saves which library is open when it starts", () => {
    const { stored } = setupWorkspace({
      libraries: [{ id: "lib1", name: "Mine" }],
      currentId: null,
    });
    expect(stored().currentId).toBe("lib1");
  });

  it("copies the name that the content holds into the list when it starts", () => {
    const { stored } = setupWorkspace(
      {
        libraries: [
          { id: "lib1", name: "Renamed" },
          { id: "lib2", name: "Other" },
        ],
        currentId: "lib2",
      },
      { lib2: library({ meta: { name: "Renamed" } }) },
    );
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Renamed" },
      { id: "lib2", name: "Renamed" },
    ]);
  });

  it("does not save the list when the content holds the name that the list holds", () => {
    const { index } = setupWorkspace(undefined, { lib1: library({ meta: { name: "Mine" } }) });
    expect(index.saveLibraries).not.toHaveBeenCalled();
  });

  it("gives the same state until something changes", () => {
    const { service } = setupWorkspace();
    expect(service.state()).toBe(service.state());
  });

  it("shows the open library under the name that the list holds for it", () => {
    const { service } = setupWorkspace({ ...TWO_LIBRARIES, currentId: "lib2" });
    expect(service.state().library.meta.name).toBe("Other");
  });

  it("shows the name of the content when another tab took the open library off the list", () => {
    const { service, changeInOtherTab } = setupWorkspace(undefined, {
      lib1: library({ meta: { name: "Mine" } }),
    });
    changeInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    service.openLibrary("gone");
    expect(service.state().library.meta.name).toBe("Mine");
  });

  it("opens another library, tells its listeners and stops following the library before", () => {
    const { service, stores, opened } = setupWorkspace(TWO_LIBRARIES);
    const first = opened.get("lib1");
    expect(service.state().currentId).toBe("lib1");
    const listener = vi.fn<() => void>();
    service.subscribe(listener);

    service.openLibrary("lib1");
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
    expect(listener).not.toHaveBeenCalled();

    service.openLibrary("lib2");
    expect(service.state().currentId).toBe("lib2");
    expect(listener).toHaveBeenCalledOnce();
    first?.store.batch(() => {});
    expect(listener).toHaveBeenCalledOnce();
  });

  it("deletes nothing when another tab deleted the confirmed library and this tab has not heard", async () => {
    const { service, stores, changeInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    changeInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    await service.deleteLibrary("lib1");
    expect(stores.destroy).not.toHaveBeenCalled();
  });

  it("shows a sharing session at once, and ends it in the store", () => {
    const { service, opened } = setupWorkspace();
    expect(service.state().share).toBeNull();
    service.share();
    expect(service.state().share?.ticket.lib).toBe("lib1");
    service.stopSharing();
    expect(opened.get("lib1")?.store.stopSharing).toHaveBeenCalledOnce();
  });

  it("names an exported file after the library, with one dash for each run of other characters", () => {
    const { service, files } = setupWorkspace({
      libraries: [{ id: "lib1", name: " My  first library! " }],
      currentId: "lib1",
    });
    service.exportLibrary();
    expect(files.download).toHaveBeenCalledExactlyOnceWith(
      "My-first-library-.technologia.json",
      expect.objectContaining({ version: 1 }),
    );
  });

  it("removes a link into a reference that shares its id with a node that a ring gives back", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const ring = {
      c1: category({ a: reference("c2", "b") }),
      c2: category({ b: reference("c1", "a"), plain: node() }),
    };
    const linked = category({ a: reference("c2", "plain"), x: node() }, [["x", "a"]]);
    fake?.store.read.mockReturnValue(library({ categories: { ...ring, c3: linked } }));
    fake?.writer.remove.mockImplementation(() => {
      fake.store.read.mockReturnValue(library({}));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.writer.remove.mock.calls).toEqual([
      [["categories", "c3", "edges", "x>a"]],
      [["categories", "c1", "nodes", "a", "ref"]],
    ]);
  });

  it("gives the store of the open library", () => {
    const { service, opened } = setupWorkspace();
    expect(service.store()).toBe(opened.get("lib1")?.store);
  });

  it("stops telling a listener that left", () => {
    const { service } = setupWorkspace();
    const listener = vi.fn<() => void>();
    service.subscribe(listener)();
    service.share();
    expect(listener).not.toHaveBeenCalled();
  });

  it("follows the changes of a library it opened later", () => {
    const { service, opened } = setupWorkspace(TWO_LIBRARIES);
    service.openLibrary("lib2");
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    opened.get("lib2")?.store.subscribe.mock.lastCall?.[0]();
    expect(listener).toHaveBeenCalledOnce();
  });

  it("exports a library without a name as a file named library", () => {
    const { service, files } = setupWorkspace({
      libraries: [{ id: "lib1", name: "" }],
      currentId: "lib1",
    });
    service.exportLibrary();
    expect(files.download).toHaveBeenCalledExactlyOnceWith(
      "library.technologia.json",
      expect.objectContaining({ version: 1 }),
    );
  });

  it("exports nothing for a category that is gone", () => {
    const { service, files } = setupWorkspace();
    service.exportCategory("gone");
    expect(files.download).not.toHaveBeenCalled();
  });

  it("creates a library when another tab deletes the last one", () => {
    const { service, saveInOtherTab } = setupWorkspace();
    saveInOtherTab({ libraries: [], currentId: null });
    const { libraries, currentId } = service.state();
    expect(currentId).not.toBe("lib1");
    expect(libraries).toEqual([{ id: currentId, name: "My library" }]);
  });

  it("lists the libraries that the save service keeps", async () => {
    const { service, saved } = setupWorkspace();
    const listed = [
      { id: "lib9", name: "Online", revision: "r1", viewToken: null, viewName: null },
    ];
    saved.list.mockResolvedValue(listed);
    expect(await service.savedLibraries()).toBe(listed);
  });

  it("saves the open library online as a file, and keeps the copy it made", async () => {
    const content = library({
      meta: { name: "Mine" },
      categories: { c1: category({ a: node() }, [["a", "gone"]]) },
    });
    const { service, saved, stored } = setupWorkspace(TWO_LIBRARIES, { lib1: content });
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    await service.saveOnline(null);
    expect(saved.save).toHaveBeenCalledExactlyOnceWith("lib1", "Mine", null, {
      version: 1,
      theme: content.theme,
      themes: {},
      // A link that misses a node stays out, as in an export.
      categories: { c1: category({ a: node() }) },
      labels: {},
      texts: {},
    });
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Mine", revision: "rev-new" },
      { id: "lib2", name: "Other" },
    ]);
    expect(service.state().libraries).toEqual(stored().libraries);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("saves the library only once the device gave its copy", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES);
    const loaded = opened.get("lib1")?.store.loaded;
    loaded?.mockImplementation(async () => {
      expect(saved.save).not.toHaveBeenCalled();
    });
    await service.saveOnline(null);
    expect(loaded).toHaveBeenCalledOnce();
    expect(saved.save).toHaveBeenCalledOnce();
  });

  it("saves nothing when another library opens before the device gave its copy", async () => {
    const { service, saved, opened, stored } = setupWorkspace(TWO_LIBRARIES);
    opened.get("lib1")?.store.loaded.mockImplementation(async () => service.openLibrary("lib2"));
    await service.saveOnline(null);
    expect(saved.save).not.toHaveBeenCalled();
    expect(stored().libraries).toEqual(TWO_LIBRARIES.libraries);
  });

  it("saves over the stored copy that the owner reviewed, not the one the device last saw", async () => {
    const { service, saved } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine", revision: "r1" },
        { id: "lib2", name: "Other", revision: "r2" },
      ],
      currentId: "lib2",
    });
    await service.reviewSave();
    await service.saveOnline("r9");
    expect(saved.save).toHaveBeenCalledExactlyOnceWith("lib2", "Other", "r9", expect.anything());
  });

  it("keeps the copy it saw when the save service refuses the save", async () => {
    const { service, saved, stored } = setupWorkspace({
      libraries: [{ id: "lib1", name: "Mine", revision: "r1" }],
      currentId: "lib1",
    });
    saved.save.mockRejectedValue(new StaleCopyError("changed"));
    await service.reviewSave();
    await expect(service.saveOnline("r1")).rejects.toThrow(StaleCopyError);
    expect(stored().libraries).toEqual([{ id: "lib1", name: "Mine", revision: "r1" }]);
  });

  const SAVED = {
    id: "lib2",
    name: "Online",
    revision: "r7",
    file: {
      version: 1 as const,
      theme: { preset: "night" as const, grid: false },
      themes: { t1: { name: "Dusk", preset: "night" as const } },
      categories: { c1: category({ a: node() }) },
      labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
    },
  };
  const LOCAL = library({
    meta: { name: "Other" },
    themes: { t1: { name: "Old", preset: "paper" }, t2: { name: "Gone", preset: "paper" } },
    categories: { c1: category({}), c2: category({}) },
    labels: {
      l1: { name: "old", sign: "", colour: "" },
      l2: { name: "gone", sign: "", colour: "" },
    },
  });

  it("puts a saved library in place of the copy on this device, and opens it", async () => {
    const { service, saved, opened, stored } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);

    expect(saved.load).toHaveBeenCalledExactlyOnceWith("lib2");
    expect(service.state().currentId).toBe("lib2");
    const fake = opened.get("lib2");
    expect(fake?.store.loaded).toHaveBeenCalledOnce();
    expect(fake?.store.batch).toHaveBeenCalledOnce();
    expect(fake?.writer.remove.mock.calls).toEqual(
      expect.arrayContaining([[["themes", "t2"]], [["categories", "c2"]], [["labels", "l2"]]]),
    );
    expect(fake?.writer.remove).not.toHaveBeenCalledWith(["themes", "t1"]);
    expect(fake?.writer.remove).not.toHaveBeenCalledWith(["categories", "c1"]);
    expect(fake?.writer.remove).not.toHaveBeenCalledWith(["labels", "l1"]);
    expect(fake?.writer.put.mock.calls).toEqual(
      expect.arrayContaining([
        [["meta", "name"], "Online"],
        [["theme", "preset"], "night"],
        [["theme", "grid"], false],
        [["themes", "t1"], SAVED.file.themes.t1],
        [["categories", "c1"], SAVED.file.categories.c1],
        [["labels", "l1"], SAVED.file.labels.l1],
      ]),
    );
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Mine" },
      { id: "lib2", name: "Other", revision: "r7" },
    ]);
    expect(service.state().libraries).toEqual(stored().libraries);
  });

  it("removes every saved theme when the saved library holds none", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    const { themes: _, ...file } = SAVED.file;
    saved.load.mockResolvedValue({ ...SAVED, file });
    await service.loadSaved("lib2", "replace", null);
    const removed = opened.get("lib2")?.writer.remove.mock.calls;
    expect(removed).toEqual(expect.arrayContaining([[["themes", "t1"]], [["themes", "t2"]]]));
  });

  it("removes every text when the saved library holds none", async () => {
    const local = { ...LOCAL, texts: { t1: text("c1"), t2: text("c1") } };
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: local });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);
    const removed = opened.get("lib2")?.writer.remove.mock.calls;
    expect(removed).toEqual(expect.arrayContaining([[["texts", "t1"]], [["texts", "t2"]]]));
  });

  it("removes an entry whose id is a name every object inherits", async () => {
    const local = library({
      meta: { name: "Other" },
      themes: { constructor: { name: "Old", preset: "paper" as const } },
      categories: { toString: category({}) },
      labels: { valueOf: { name: "old", sign: "", colour: "" } },
    });
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: local });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);
    expect(opened.get("lib2")?.writer.remove.mock.calls).toEqual(
      expect.arrayContaining([
        [["themes", "constructor"]],
        [["categories", "toString"]],
        [["labels", "valueOf"]],
      ]),
    );
  });

  it("replaces the open library without opening it again", async () => {
    const { service, saved, stores, opened } = setupWorkspace(
      { ...TWO_LIBRARIES, currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib2");
    expect(opened.get("lib2")?.store.close).not.toHaveBeenCalled();
    expect(opened.get("lib2")?.writer.remove).toHaveBeenCalledWith(["categories", "c2"]);
  });

  it("loads a saved library that this device does not hold under the id it has", async () => {
    const { service, saved, opened, stored } = setupWorkspace();
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);
    expect(service.state().currentId).toBe("lib2");
    expect(stored().libraries).toEqual([
      { id: "lib1", name: "Mine" },
      { id: "lib2", name: "Online", revision: "r7" },
    ]);
    expect(opened.get("lib2")?.writer.put).toHaveBeenCalledWith(
      ["categories", "c1"],
      SAVED.file.categories.c1,
    );
  });

  it("adds a saved library as a new library under another name, and leaves the copy on this device", async () => {
    const { service, saved, opened, stored } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "copy", null);

    const { currentId } = service.state();
    expect(["lib1", "lib2"]).not.toContain(currentId);
    expect(stored().libraries).toEqual([
      ...TWO_LIBRARIES.libraries,
      { id: currentId, name: "Online (saved copy)" },
    ]);
    expect(opened.has("lib2")).toBe(false);
    const fake = opened.get(currentId);
    expect(fake?.writer.remove.mock.calls.every(([path]) => path[0] === "theme")).toBe(true);
    expect(fake?.writer.put.mock.calls).toEqual(
      expect.arrayContaining([
        [["meta", "name"], "Online (saved copy)"],
        [["categories", "c1"], SAVED.file.categories.c1],
        [["labels", "l1"], SAVED.file.labels.l1],
      ]),
    );
    expect(fake?.writer.put).not.toHaveBeenCalledWith(["meta", "name"], "Online");
  });

  it("refuses a load, and changes nothing, when the save service no longer holds the library", async () => {
    const { service, stores, stored } = setupWorkspace(TWO_LIBRARIES);
    const refusal = new NotSavedError("This library is no longer saved online.");
    await expect(service.loadSaved("lib2", "replace", null)).rejects.toThrow(refusal);
    await expect(service.loadSaved("lib9", "copy", null)).rejects.toBeInstanceOf(NotSavedError);
    expect(service.state().currentId).toBe("lib1");
    expect(stored()).toEqual(TWO_LIBRARIES);
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("leaves a library as it was when the person opens another one before it is loaded", async () => {
    const { service, saved, stores, stored } = setupWorkspace(TWO_LIBRARIES);
    saved.load.mockResolvedValue(SAVED);
    const fake = fakeStore(LOCAL);
    fake.store.loaded.mockImplementation(async () => service.openLibrary("lib1"));
    stores.open.mockImplementationOnce(() => fake.store);
    await service.loadSaved("lib2", "replace", null);
    expect(service.state().currentId).toBe("lib1");
    expect(fake.store.batch).not.toHaveBeenCalled();
    expect(stored().libraries).toEqual(TWO_LIBRARIES.libraries);
  });

  it("tells what a save changes in the stored copy", async () => {
    const { service, saved, opened } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Other", revision: "r7" }], currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    const review = await service.reviewSave();
    expect(saved.load).toHaveBeenCalledExactlyOnceWith("lib2");
    expect(opened.get("lib2")?.store.loaded).toHaveBeenCalledOnce();
    expect(review?.revision).toBe("r7");
    expect(review?.unseen).toBe(false);
    // The stored copy is the side that the save replaces.
    expect(review?.changes).toEqual(
      expect.arrayContaining([
        { id: "name", what: "name", kind: "changed", name: "Other" },
        { id: "category:c2", what: "category", kind: "added", name: "c" },
        { id: "label:l2", what: "label", kind: "added", name: "gone" },
        { id: '["node","c1","a"]', what: "node", kind: "removed", name: "n", category: "c" },
      ]),
    );
  });

  it("finds nothing to change when the save service holds no copy", async () => {
    const { service } = setupWorkspace(TWO_LIBRARIES, { lib1: LOCAL });
    expect(await service.reviewSave()).toEqual({ revision: null, unseen: false, changes: [] });
  });

  it.each([
    ["saved or loaded another copy", "r1"],
    ["never saw a copy", undefined],
  ])("marks a stored copy as unseen when the device %s", async (_, revision) => {
    const { service, saved } = setupWorkspace({
      libraries: [{ id: "lib2", name: "Other", revision }],
      currentId: "lib2",
    });
    saved.load.mockResolvedValue(SAVED);
    expect((await service.reviewSave())?.unseen).toBe(true);
  });

  const EQUAL = library({
    meta: { name: SAVED.name },
    theme: SAVED.file.theme,
    themes: SAVED.file.themes,
    categories: SAVED.file.categories,
    labels: SAVED.file.labels,
  });

  it("reviews a save of an open library that another tab took off the list", async () => {
    const { service, saved, changeInOtherTab } = setupWorkspace(undefined, { lib1: LOCAL });
    changeInOtherTab({ libraries: [{ id: "lib2", name: "Other" }], currentId: "lib2" });
    service.openLibrary("gone");
    saved.load.mockResolvedValue(SAVED);
    expect(await service.reviewSave()).toMatchObject({ revision: SAVED.revision, unseen: true });
  });

  it("keeps a stored copy as seen when a review of a save finds it equal to the open library", async () => {
    const { service, saved, stored } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Online", revision: "r1" }], currentId: "lib2" },
      { lib2: EQUAL },
    );
    saved.load.mockResolvedValue(SAVED);
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    expect(await service.reviewSave()).toEqual({ revision: "r7", unseen: true, changes: [] });
    expect(stored().libraries).toEqual([{ id: "lib2", name: "Online", revision: "r7" }]);
    expect(listener).toHaveBeenCalledOnce();
    expect((await service.reviewSave())?.unseen).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("keeps a stored copy as seen when a review of a load finds it equal to the copy on this device", async () => {
    const { service, saved, stored } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Online" }], currentId: "lib2" },
      { lib2: EQUAL },
    );
    saved.load.mockResolvedValue(SAVED);
    expect((await service.reviewLoad("lib2"))?.changes).toEqual([]);
    expect(stored().libraries).toEqual([{ id: "lib2", name: "Online", revision: "r7" }]);
  });

  it("does not keep a stored copy as seen when a review finds changes", async () => {
    const { service, saved, stored } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Other", revision: "r1" }], currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    await service.reviewSave();
    expect(stored().libraries).toEqual([{ id: "lib2", name: "Other", revision: "r1" }]);
  });

  it("does not take the copy that the device saw of another library for the one of the open library", async () => {
    const { service, saved } = setupWorkspace(
      {
        libraries: [
          { id: "lib1", name: "Mine", revision: "r7" },
          { id: "lib2", name: "Other" },
        ],
        currentId: "lib2",
      },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    expect((await service.reviewSave())?.unseen).toBe(true);
  });

  it("reviews no save when another library opens before the device gave its copy", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES);
    opened.get("lib1")?.store.loaded.mockImplementation(async () => service.openLibrary("lib2"));
    expect(await service.reviewSave()).toBeNull();
    expect(saved.load).not.toHaveBeenCalled();
  });

  it("opens a library and tells what a load changes in it", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    const review = await service.reviewLoad("lib2");
    expect(service.state().currentId).toBe("lib2");
    expect(opened.get("lib2")?.store.loaded).toHaveBeenCalledOnce();
    expect(opened.get("lib2")?.store.batch).not.toHaveBeenCalled();
    expect(review?.revision).toBe("r7");
    expect(review?.unseen).toBe(true);
    // The copy on this device is the side that the load replaces.
    expect(review?.changes).toEqual(
      expect.arrayContaining([
        { id: "name", what: "name", kind: "changed", name: "Online" },
        { id: "category:c2", what: "category", kind: "removed", name: "c" },
        { id: "label:l2", what: "label", kind: "removed", name: "gone" },
        { id: '["node","c1","a"]', what: "node", kind: "added", name: "n", category: "c" },
      ]),
    );
  });

  it("reviews a load of the open library without opening it again", async () => {
    const { service, saved, stores } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Other", revision: "r7" }], currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    expect((await service.reviewLoad("lib2"))?.unseen).toBe(false);
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib2");
  });

  it("reviews no load of a library that this device does not hold", async () => {
    const { service, saved, stores } = setupWorkspace();
    saved.load.mockResolvedValue(SAVED);
    expect(await service.reviewLoad("lib2")).toBeNull();
    expect(service.state().currentId).toBe("lib1");
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("reviews no load of a library that another tab deleted", async () => {
    const { service, saved, changeInOtherTab } = setupWorkspace(TWO_LIBRARIES);
    saved.load.mockResolvedValue(SAVED);
    changeInOtherTab({ libraries: [{ id: "lib1", name: "Mine" }], currentId: "lib1" });
    expect(await service.reviewLoad("lib2")).toBeNull();
    expect(service.state().currentId).toBe("lib1");
  });

  it("reviews no load when the person opens another library before it is loaded", async () => {
    const { service, saved, stores } = setupWorkspace(TWO_LIBRARIES);
    saved.load.mockResolvedValue(SAVED);
    const fake = fakeStore(LOCAL);
    fake.store.loaded.mockImplementation(async () => service.openLibrary("lib1"));
    stores.open.mockImplementationOnce(() => fake.store);
    expect(await service.reviewLoad("lib2")).toBeNull();
  });

  it("refuses the review of a load when the save service no longer holds the library", async () => {
    const { service } = setupWorkspace(TWO_LIBRARIES);
    await expect(service.reviewLoad("lib2")).rejects.toThrow(
      new NotSavedError("This library is no longer saved online."),
    );
    expect(service.state().currentId).toBe("lib1");
  });

  it("loads the stored copy that the owner reviewed", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.reviewLoad("lib2");
    await service.loadSaved("lib2", "replace", "r7");
    expect(opened.get("lib2")?.store.batch).toHaveBeenCalledOnce();
  });

  it("refuses a load, and changes nothing, when the copy on this device changed after the review", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.reviewLoad("lib2");
    const fake = opened.get("lib2")!;
    addCategory(fake, LOCAL);
    await expect(service.loadSaved("lib2", "replace", "r7")).rejects.toThrow(
      new StaleCopyError("This library changed on this device after the review. Review it again."),
    );
    expect(fake.store.batch).not.toHaveBeenCalled();
    expect(fake.writer.remove).not.toHaveBeenCalled();
  });

  it("refuses a load that no review of the copy on this device came before", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await expect(service.loadSaved("lib2", "replace", "r7")).rejects.toThrow(StaleCopyError);
    expect(opened.get("lib2")?.store.batch).not.toHaveBeenCalled();
  });

  it("uses a review for one load only", async () => {
    const { service, saved } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.reviewLoad("lib2");
    await service.loadSaved("lib2", "replace", "r7");
    await expect(service.loadSaved("lib2", "replace", "r7")).rejects.toThrow(StaleCopyError);
  });

  it("refuses a save, and sends nothing, when the open library changed after the review", async () => {
    const { service, saved, opened } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Other", revision: "r7" }], currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    await service.reviewSave();
    addCategory(opened.get("lib2")!, LOCAL);
    await expect(service.saveOnline("r7")).rejects.toThrow(
      new StaleCopyError("This library changed on this device after the review. Review it again."),
    );
    expect(saved.save).not.toHaveBeenCalled();
  });

  it("saves what the owner reviewed when the open library did not change", async () => {
    const { service, saved } = setupWorkspace(
      { libraries: [{ id: "lib2", name: "Other", revision: "r7" }], currentId: "lib2" },
      { lib2: LOCAL },
    );
    saved.load.mockResolvedValue(SAVED);
    await service.reviewSave();
    await service.saveOnline("r7");
    expect(saved.save).toHaveBeenCalledOnce();
  });

  it("refuses a load, and changes nothing, when the stored copy is not the one the owner reviewed", async () => {
    const { service, saved, stores, stored } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await expect(service.loadSaved("lib2", "replace", "r6")).rejects.toThrow(
      new StaleCopyError("The saved copy changed on another device. Load it again."),
    );
    expect(stored()).toEqual(TWO_LIBRARIES);
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  it("deletes a saved library and forgets the copy it saw, and keeps the library on this device", async () => {
    const { service, saved, stores, stored } = setupWorkspace({
      libraries: [
        { id: "lib1", name: "Mine", revision: "r1" },
        { id: "lib2", name: "Other", revision: "r2" },
      ],
      currentId: "lib1",
    });
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    await service.deleteSaved("lib1");
    expect(saved.delete).toHaveBeenCalledExactlyOnceWith("lib1");
    expect(JSON.parse(JSON.stringify(stored().libraries))).toStrictEqual([
      { id: "lib1", name: "Mine" },
      { id: "lib2", name: "Other", revision: "r2" },
    ]);
    expect(stores.destroy).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledOnce();
  });

  it("shares the open library through a ticket for it, and lists it once", () => {
    const { service, stores, opened } = setupWorkspace();
    service.join({ lib: "lib1", room: "r", key: "k" });
    expect(service.state().libraries).toEqual([{ id: "lib1", name: "Mine" }]);
    expect(stores.open).toHaveBeenCalledExactlyOnceWith("lib1");
    expect(opened.get("lib1")?.store.share).toHaveBeenCalledWith("r", "k", expect.any(Function));
  });

  it("turns the view link of a saved library on and off", async () => {
    const { service, saved } = setupWorkspace();
    expect(await service.openViewLink("lib1")).toBe("token");
    expect(saved.openViewLink).toHaveBeenCalledExactlyOnceWith("lib1");
    await service.closeViewLink("lib1");
    expect(saved.closeViewLink).toHaveBeenCalledExactlyOnceWith("lib1");
  });

  const VIEWED = {
    name: "Online",
    file: {
      version: 1 as const,
      categories: { c1: category({ a: node() }, [], true), c2: category({}) },
      labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
    },
    curator: null,
  };

  it("gives the library of a named view link and leaves the open library as it was", async () => {
    const { service, saved, opened } = setupWorkspace();
    saved.loadNamed.mockResolvedValue(VIEWED);
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    expect(await service.loadNamed("calm-otter-7", "magic")).toBe(VIEWED);
    expect(saved.loadNamed).toHaveBeenCalledExactlyOnceWith("calm-otter-7", "magic");
    expect(listener).not.toHaveBeenCalled();
    expect(opened.get("lib1")?.store.batch).not.toHaveBeenCalled();
  });

  it("gives a view link the name that the owner asks for", async () => {
    const { service, saved } = setupWorkspace();
    await service.nameViewLink("lib1", "magic");
    expect(saved.nameViewLink).toHaveBeenCalledExactlyOnceWith("lib1", "magic");
  });

  it("gives the library of a view link and leaves the open library as it was", async () => {
    const { service, saved, opened } = setupWorkspace();
    saved.loadViewed.mockResolvedValue(VIEWED);
    const listener = vi.fn<() => void>();
    service.subscribe(listener);
    expect(await service.loadViewed("token")).toBe(VIEWED);
    expect(saved.loadViewed).toHaveBeenCalledExactlyOnceWith("token");
    expect(listener).not.toHaveBeenCalled();
    expect(service.state().library.meta.name).toBe("Mine");
    expect(opened.get("lib1")?.store.batch).not.toHaveBeenCalled();
  });

  it("adds a copy as a new library, also when this device holds the library", async () => {
    const { service, opened, stored } = setupWorkspace(TWO_LIBRARIES);
    await service.addCopy(VIEWED);

    const { currentId } = service.state();
    expect(["lib1", "lib2"]).not.toContain(currentId);
    expect(stored().libraries).toEqual([
      ...TWO_LIBRARIES.libraries,
      { id: currentId, name: "Online (saved copy)" },
    ]);
    expect(opened.get(currentId)?.writer.put.mock.calls).toEqual(
      expect.arrayContaining([
        [["categories", "c1"], VIEWED.file.categories.c1],
        [["categories", "c2"], VIEWED.file.categories.c2],
        [["labels", "l1"], VIEWED.file.labels.l1],
      ]),
    );
  });

  it("adds the example library as a new library with the name of the example", async () => {
    const { service, example, opened, stored } = setupWorkspace(TWO_LIBRARIES);
    example.load.mockResolvedValue(VIEWED.file);
    await service.addExample();

    const { currentId } = service.state();
    expect(stored().libraries).toEqual([
      ...TWO_LIBRARIES.libraries,
      { id: currentId, name: "Example library" },
    ]);
    expect(opened.get(currentId)?.writer.put.mock.calls).toEqual(
      expect.arrayContaining([
        [["categories", "c1"], VIEWED.file.categories.c1],
        [["labels", "l1"], VIEWED.file.labels.l1],
      ]),
    );
  });

  it("adds no library when the example does not load", async () => {
    const { service, example, stored } = setupWorkspace(TWO_LIBRARIES);
    example.load.mockRejectedValue(new Error("offline"));

    await expect(service.addExample()).rejects.toThrow("offline");
    expect(stored().libraries).toEqual(TWO_LIBRARIES.libraries);
    expect(service.state().currentId).toBe("lib1");
  });

  it.each<[what: string, add: (service: WorkspaceService) => Promise<void>]>([
    ["a copy", (service) => service.addCopy(VIEWED)],
    ["the example", (service) => service.addExample()],
  ])("fills the new library of %s with no wait to open another one in", async (_, add) => {
    const { service, stores, example, opened } = setupWorkspace(TWO_LIBRARIES);
    example.load.mockResolvedValue(VIEWED.file);
    const fake = fakeStore(library({}));
    fake.store.loaded.mockImplementation(async () => service.openLibrary("lib1"));
    stores.open.mockImplementationOnce(() => fake.store);

    await add(service);
    expect(fake.writer.put).toHaveBeenCalledWith(["categories", "c1"], VIEWED.file.categories.c1);
    expect(opened.get("lib1")?.writer.put).not.toHaveBeenCalled();
  });

  it("shows the history that the store of the open library holds", () => {
    const { service, opened } = setupWorkspace();
    opened.get("lib1")?.store.history.mockReturnValue({ undo: true, redo: false });
    expect(service.state().history).toEqual({ undo: true, redo: false });
  });

  it("undoes and redoes in the store of the open library", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");

    service.undo();
    expect(fake?.store.undo).toHaveBeenCalledOnce();
    expect(fake?.store.redo).not.toHaveBeenCalled();

    service.redo();
    expect(fake?.store.redo).toHaveBeenCalledOnce();
    expect(fake?.store.undo).toHaveBeenCalledOnce();
  });

  it("keeps the undo of a field above the step that the field started on", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.endStep.mockReturnValue(7);

    service.fieldHistory().undo();
    expect(fake?.store.undo).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("redoes in a field as many steps as the field took back", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.history.mockReturnValue({ undo: true, redo: true });
    const field = service.fieldHistory();

    field.undo();
    field.redo();
    expect(fake?.store.redo).not.toHaveBeenCalled();

    fake?.store.undo.mockReturnValue(true);
    field.undo();
    field.undo();
    field.redo();
    field.redo();
    field.redo();
    expect(fake?.store.redo).toHaveBeenCalledTimes(2);
  });

  it("forgets what a field took back once a new step leaves nothing to redo", () => {
    const { service, opened } = setupWorkspace();
    const fake = opened.get("lib1");
    fake?.store.history.mockReturnValue({ undo: true, redo: true });
    fake?.store.undo.mockReturnValue(true);
    const field = service.fieldHistory();
    field.undo();

    fake?.store.history.mockReturnValue({ undo: true, redo: false });
    field.redo();
    expect(fake?.store.redo).not.toHaveBeenCalled();
    field.undo();

    fake?.store.history.mockReturnValue({ undo: true, redo: true });
    field.redo();
    field.redo();
    expect(fake?.store.redo).toHaveBeenCalledOnce();
  });

  it("keeps the repair of a loop out of the history", () => {
    const { opened } = setupWorkspace();
    const fake = opened.get("lib1");
    const looped = category({ a: node(), b: node() }, [
      ["a", "b"],
      ["b", "a"],
    ]);
    fake?.store.read.mockReturnValue(library({ categories: { c1: looped } }));
    fake?.writer.remove.mockImplementation(() => {
      const kept = category({ a: node(), b: node() }, [["a", "b"]]);
      fake.store.read.mockReturnValue(library({ categories: { c1: kept } }));
    });
    fake?.store.subscribe.mock.lastCall?.[0]();
    expect(fake?.store.batchUnrecorded).toHaveBeenCalledOnce();
    expect(fake?.store.batch).not.toHaveBeenCalled();
  });

  it("makes an import one step of the history", async () => {
    const { service, files, opened } = setupWorkspace();
    files.parse.mockReturnValue({ version: 1, categories: { c1: category({}) }, labels: {} });
    await service.importFile();
    expect(opened.get("lib1")?.store.batch).toHaveBeenCalledOnce();
    expect(opened.get("lib1")?.store.batchUnrecorded).not.toHaveBeenCalled();
  });

  it("makes a load that replaces the copy on this device one step of the history", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "replace", null);
    expect(opened.get("lib2")?.store.batch).toHaveBeenCalledOnce();
    expect(opened.get("lib2")?.store.batchUnrecorded).not.toHaveBeenCalled();
  });

  it("keeps the content of a saved library that it adds as a new library out of the history", async () => {
    const { service, saved, opened } = setupWorkspace(TWO_LIBRARIES, { lib2: LOCAL });
    saved.load.mockResolvedValue(SAVED);
    await service.loadSaved("lib2", "copy", null);
    const fake = opened.get(service.state().currentId);
    expect(fake?.store.batchUnrecorded).toHaveBeenCalledOnce();
    // The one recorded batch holds the name, which the history leaves out.
    expect(fake?.writer.put.mock.calls[0]).toEqual([["meta", "name"], "Online (saved copy)"]);
    expect(fake?.store.batch).toHaveBeenCalledOnce();
  });
});
