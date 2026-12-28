import { afterEach, expect, it, vi } from "vitest";

import page from "../../../docs/file-format.md?raw";
import { BrowserFilePort } from "../../../src/links/file/browser";
import { InvalidFileError, type LibraryFileDTO } from "../../../src/pacts";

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

function pickerField(files: unknown) {
  const listeners = new Map<string, () => void>();
  const field = {
    type: "",
    accept: "",
    files,
    click: vi.fn<() => void>(),
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
  };
  vi.stubGlobal("document", { createElement: vi.fn<(tag: string) => unknown>(() => field) });
  return { field, fire: (type: string) => listeners.get(type)?.() };
}

it("asks for a JSON file and reads the one that the person chooses", async () => {
  const chosen = new File(["{}"], "magic.json");
  const { field, fire } = pickerField([chosen]);
  const picked = new BrowserFilePort().pick();
  expect(field).toMatchObject({ type: "file", accept: "application/json,.json" });
  expect(field.click).toHaveBeenCalledOnce();
  fire("change");
  await expect(picked).resolves.toEqual({ name: "magic.json", text: "{}" });
});

it("gives null when the person cancels the file dialog", async () => {
  const { fire } = pickerField([]);
  const picked = new BrowserFilePort().pick();
  fire("cancel");
  await expect(picked).resolves.toBeNull();
});

it("gives null when the dialog closes with no file", async () => {
  const { fire } = pickerField([]);
  const picked = new BrowserFilePort().pick();
  fire("change");
  await expect(picked).resolves.toBeNull();
});

it("rejects when the chosen file cannot be read", async () => {
  const broken = { name: "x.json", text: () => Promise.reject(new Error("unreadable")) };
  const { fire } = pickerField([broken]);
  const picked = new BrowserFilePort().pick();
  fire("change");
  await expect(picked).rejects.toThrow("unreadable");
});

it("parses a file it would export", () => {
  expect(new BrowserFilePort().parse(JSON.stringify(file))).toEqual(file);
});

it("parses a file with a theme", () => {
  const themed = {
    ...file,
    theme: { preset: "night", grid: false, node: "#12AB56" },
    themes: { t1: { name: "Mine", preset: "paper", link: "#abcdef" } },
  };
  expect(new BrowserFilePort().parse(JSON.stringify(themed))).toEqual(themed);
});

it.each([
  ["text that is not JSON", "not json"],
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
