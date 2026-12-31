import { afterEach, expect, it, vi } from "vitest";

import page from "../../../docs/file-format.md?raw";
import { BrowserFilePort } from "../../../src/links/file/browser";
import {
  DEFAULT_LABEL_COLOUR,
  InvalidFileError,
  type LibraryFileDTO,
} from "../../../src/pacts/library";

const file: LibraryFileDTO = {
  version: 1,
  categories: {
    c1: {
      name: "Magic",
      pinned: true,
      nodes: {
        a: { name: "Spark", description: "", x: 0, y: 0, labels: { l1: true } },
        b: { name: "Fireball", description: "Big", x: 0, y: 120, labels: {} },
      },
      edges: { "a>b": { source: "a", target: "b" } },
    },
    c2: {
      name: "Combat",
      pinned: false,
      nodes: {
        r: { x: 0, y: 0, ref: { categoryId: "c1", nodeId: "a" } },
      },
      edges: {},
    },
  },
  labels: { l1: { name: "owned", sign: "★", colour: "#d9480f" } },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("downloads a file that it parses back, and frees the address it made", async () => {
  const anchor = { href: "", download: "", click: vi.fn<() => void>() };
  const createElement = vi.fn<(tag: string) => unknown>(() => anchor);
  vi.stubGlobal("document", { createElement });
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made");
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const port = new BrowserFilePort();

  port.download("magic.technologia.json", file);

  expect(createElement).toHaveBeenCalledExactlyOnceWith("a");
  expect(anchor).toMatchObject({ href: "blob:made", download: "magic.technologia.json" });
  expect(anchor.click).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:made");
  const blob = create.mock.lastCall?.[0];
  expect(blob).toBeInstanceOf(Blob);
  expect(blob).toHaveProperty("type", "application/json");
  expect(port.parse(blob instanceof Blob ? await blob.text() : "")).toEqual(file);
});

function fakeInput() {
  return Object.assign(new EventTarget(), {
    type: "",
    accept: "",
    hidden: false,
    files: null as { name: string; text: () => Promise<string> }[] | null,
    remove: vi.fn<() => void>(),
    click: vi.fn<() => void>(),
  });
}

function stubPage() {
  const input = fakeInput();
  const append = vi.fn<(node: unknown) => void>();
  const createElement = vi.fn<(tag: string) => unknown>(() => input);
  vi.stubGlobal("document", { createElement, body: { append } });
  return { input, append, createElement };
}

it("asks for a JSON file in a field that is in the page, and reads the chosen one", async () => {
  const { input, append, createElement } = stubPage();
  const chosen = new BrowserFilePort().choose();

  expect(createElement).toHaveBeenCalledExactlyOnceWith("input");
  expect(input).toMatchObject({ type: "file", accept: "application/json,.json", hidden: true });
  expect(append).toHaveBeenCalledExactlyOnceWith(input);
  expect(input.click).toHaveBeenCalledOnce();

  input.files = [{ name: "magic.json", text: async () => "the text" }];
  input.dispatchEvent(new Event("change"));

  expect(await chosen).toEqual({ name: "magic.json", text: "the text" });
  expect(input.remove).toHaveBeenCalledOnce();
});

it("gives null when the person cancels", async () => {
  const { input } = stubPage();
  const chosen = new BrowserFilePort().choose();

  input.dispatchEvent(new Event("cancel"));

  expect(await chosen).toBeNull();
  expect(input.remove).toHaveBeenCalledOnce();
});

it.each([
  ["an empty list of files", []],
  ["no list of files", null],
])("gives null when the field reports %s", async (_, files) => {
  const { input } = stubPage();
  const chosen = new BrowserFilePort().choose();

  input.files = files;
  input.dispatchEvent(new Event("change"));

  expect(await chosen).toBeNull();
});

it("rejects when the chosen file cannot be read", async () => {
  const { input } = stubPage();
  const chosen = new BrowserFilePort().choose();

  input.files = [{ name: "x.json", text: () => Promise.reject(new Error("unreadable")) }];
  input.dispatchEvent(new Event("change"));

  await expect(chosen).rejects.toThrow("unreadable");
});

it("parses a file it would export", () => {
  expect(new BrowserFilePort().parse(JSON.stringify(file))).toEqual(file);
});

it.each(["url(https://other.example/a.png)", "red", "#fff", ""])(
  "reads the label colour %j as the default colour",
  (colour) => {
    const painted = { ...file, labels: { l1: { ...file.labels.l1, colour } } };
    expect(new BrowserFilePort().parse(JSON.stringify(painted)).labels.l1?.colour).toBe(
      DEFAULT_LABEL_COLOUR,
    );
  },
);

it("parses a file with a theme", () => {
  const themed = {
    ...file,
    theme: { preset: "night", grid: false, node: "#12AB56" },
    themes: { t1: { name: "Mine", preset: "paper", link: "#abcdef" } },
  };
  expect(new BrowserFilePort().parse(JSON.stringify(themed))).toEqual(themed);
});

const withShape = (shape: string) => ({
  ...file,
  categories: {
    ...file.categories,
    c1: { ...file.categories.c1, nodes: { a: { ...file.categories.c1?.nodes.a, shape } } },
  },
});

it("parses a file with a node that has a shape", () => {
  const shaped = withShape("hexagon");
  expect(new BrowserFilePort().parse(JSON.stringify(shaped))).toEqual(shaped);
});

const note = { categoryId: "c1", text: "Requires level 5", x: 200, y: 40, size: "note" };

it("parses a file with texts", () => {
  const written = { ...file, texts: { t1: note, t2: { ...note, size: "heading" } } };
  expect(new BrowserFilePort().parse(JSON.stringify(written))).toEqual(written);
});

it.each([
  ["text that is not JSON", "not json"],
  [
    "a text of a size the app does not have",
    JSON.stringify({ ...file, texts: { t1: { ...note, size: "huge" } } }),
  ],
  [
    "a text without a category",
    JSON.stringify({ ...file, texts: { t1: { ...note, categoryId: undefined } } }),
  ],
  [
    "a text without a position",
    JSON.stringify({ ...file, texts: { t1: { ...note, x: undefined } } }),
  ],
  [
    "a text that says nothing",
    JSON.stringify({ ...file, texts: { t1: { ...note, text: undefined } } }),
  ],
  ["a shape the app does not have", JSON.stringify(withShape("star"))],
  ["another version", JSON.stringify({ ...file, version: 2 })],
  ["a missing collection", JSON.stringify({ version: 1, categories: {} })],
  [
    "a theme the app does not have",
    JSON.stringify({ ...file, theme: { preset: "x", grid: true } }),
  ],
  [
    "a theme colour that is not a hex colour",
    JSON.stringify({ ...file, theme: { preset: "night", grid: true, node: "red;x:url(a)" } }),
  ],
  [
    "a label colour that is not text",
    JSON.stringify({ ...file, labels: { l1: { ...file.labels.l1, colour: 7 } } }),
  ],
  [
    "a node without a position",
    JSON.stringify({
      ...file,
      categories: {
        c1: { ...file.categories.c1, nodes: { a: { name: "Spark", description: "", labels: {} } } },
      },
    }),
  ],
  [
    "a reference without a node id",
    JSON.stringify({
      ...file,
      categories: {
        c2: {
          ...file.categories.c2,
          nodes: { r: { ...file.categories.c2?.nodes.r, ref: { categoryId: "c1" } } },
        },
      },
    }),
  ],
])("rejects %s", (_case, text) => {
  expect(() => new BrowserFilePort().parse(text)).toThrow(InvalidFileError);
});

it("says whether a file is not JSON or is not an export", () => {
  const port = new BrowserFilePort();
  expect(() => port.parse("not json")).toThrow(new InvalidFileError("The file is not JSON."));
  expect(() => port.parse("{}")).toThrow(
    new InvalidFileError("The file is not a Technologia export."),
  );
});

it("parses the example of the file format page and finds its rules kept", () => {
  const example = /```json\n([\s\S]*?)\n```/.exec(page)?.[1] ?? "";

  const parsed = new BrowserFilePort().parse(example);

  // The parser returns only fields it knows, so equality proves the page shows no other field.
  expect(parsed).toEqual(JSON.parse(example));
  for (const category of Object.values(parsed.categories)) {
    for (const [id, edge] of Object.entries(category.edges)) {
      expect(id).toBe(`${edge.source}>${edge.target}`);
      expect(category.nodes).toHaveProperty([edge.source]);
      expect(category.nodes).toHaveProperty([edge.target]);
    }
    for (const node of Object.values(category.nodes)) {
      for (const labelId of Object.keys("ref" in node ? {} : node.labels))
        expect(parsed.labels).toHaveProperty([labelId]);
    }
  }
});
