import { vi } from "vitest";

import type {
  CategoryDTO,
  LibraryDTO,
  LibraryStoreProtocol,
  NodeDTO,
  ReferenceDTO,
  StoreWriterProtocol,
  TextDTO,
} from "../../src/pacts/library";

export const node = (x = 0, y = 0, labels: string[] = []): NodeDTO => ({
  name: "n",
  description: "",
  x,
  y,
  labels: Object.fromEntries(labels.map((id) => [id, true as const])),
});

export const reference = (categoryId: string, nodeId: string): ReferenceDTO => ({
  x: 0,
  y: 0,
  ref: { categoryId, nodeId },
});

export const text = (categoryId: string, x = 0, y = 0): TextDTO => ({
  categoryId,
  text: "t",
  x,
  y,
  size: "note",
});

export const named = (name: string, description = ""): NodeDTO => ({
  ...node(),
  name,
  description,
});

export const category = (
  nodes: Record<string, NodeDTO | ReferenceDTO>,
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

export const library = (content: Partial<LibraryDTO>): LibraryDTO => ({
  meta: { name: "lib" },
  theme: { preset: "device", grid: true },
  themes: {},
  categories: {},
  labels: {},
  texts: {},
  merged: {},
  ...content,
});

/** "spell" in "magic" requires "skill" of "combat" through the reference "ref". */
export const withReference = (skillLabels: string[] = []) =>
  library({
    categories: {
      combat: category({ skill: node(0, 0, skillLabels) }),
      magic: category({ ref: reference("combat", "skill"), spell: node() }, [["ref", "spell"]]),
    },
  });

export const many = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`n${i}`, node(i)]));

export const fakeWriter = () => ({
  put: vi.fn<StoreWriterProtocol["put"]>(),
  remove: vi.fn<StoreWriterProtocol["remove"]>(),
});

export function fakeStore(content: LibraryDTO) {
  const writer = fakeWriter();
  const listeners = new Set<() => void>();
  const run: LibraryStoreProtocol["batch"] = (write) => {
    write(writer);
    for (const listener of listeners) listener();
  };
  const store = {
    read: vi.fn<LibraryStoreProtocol["read"]>(() => content),
    subscribe: vi.fn<LibraryStoreProtocol["subscribe"]>((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    // Notifies inside the write, as the real store does.
    batch: vi.fn<LibraryStoreProtocol["batch"]>(run),
    batchUnrecorded: vi.fn<LibraryStoreProtocol["batchUnrecorded"]>(run),
    history: vi.fn<LibraryStoreProtocol["history"]>(() => ({ undo: false, redo: false })),
    endStep: vi.fn<LibraryStoreProtocol["endStep"]>(() => 0),
    undo: vi.fn<LibraryStoreProtocol["undo"]>(() => false),
    redo: vi.fn<LibraryStoreProtocol["redo"]>(),
    share: vi.fn<LibraryStoreProtocol["share"]>(),
    stopSharing: vi.fn<LibraryStoreProtocol["stopSharing"]>(),
    loaded: vi.fn<LibraryStoreProtocol["loaded"]>(async () => {}),
    close: vi.fn<LibraryStoreProtocol["close"]>(),
  };
  return { store, writer };
}
