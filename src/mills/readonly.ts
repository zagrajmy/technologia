import { DEFAULT_THEME, type LibraryDTO, type LibraryStoreProtocol } from "../pacts/library";
import { type LibraryCopyDTO } from "../pacts/saved";
import { type LibraryViewerProtocol, type ReadOnlyLibraryProtocol } from "../pacts/services";
import { LibraryService } from "./library";
import { withoutLooseItems } from "./nodes";

const refuse = (): never => {
  throw new Error("A read-only library takes no change.");
};

type Tree = Record<string, unknown>;

/** True for the theme and the saved themes, and for a number that is the place of a node or a text. */
const mayWrite = (path: readonly string[], value?: unknown): boolean =>
  path[0] === "theme" ||
  path[0] === "themes" ||
  (typeof value === "number" && (path.at(-1) === "x" || path.at(-1) === "y"));

const isTree = (value: unknown): value is Tree => typeof value === "object" && value !== null;

/** The record that holds the last key of the path. A spare record when a parent on the path is gone, so a write there changes nothing. */
function holderOf(library: LibraryDTO, path: readonly string[]): Tree {
  // Every path has two keys or more, so a write never lands in this copy of the root.
  let at: Tree = { ...library };
  for (const key of path.slice(0, -1)) {
    // Ids come from files, so a name like "constructor" must not reach a built-in property.
    const child = Object.hasOwn(at, key) ? at[key] : undefined;
    at = isTree(child) ? child : {};
  }
  return at;
}

/**
 * A store in memory. A batch can give a node or a text a new place, and can
 * change the theme and the saved themes. Every other write raises, and so does
 * every other call, so a missed check fails loudly.
 */
function readOnlyStore(content: LibraryDTO): LibraryStoreProtocol {
  let library = content;
  const listeners = new Set<() => void>();
  return {
    read: () => library,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    batch: (write) => {
      // The writes go to a copy, so a batch that raises leaves the library as it was.
      const next = structuredClone(library);
      write({
        put: (...[path, value]) => {
          if (!mayWrite(path, value)) refuse();
          holderOf(next, path)[String(path.at(-1))] = value;
        },
        remove: (path) => {
          if (!mayWrite(path)) refuse();
          delete holderOf(next, path)[String(path.at(-1))];
        },
      });
      library = next;
      for (const listener of listeners) listener();
    },
    batchUnrecorded: refuse,
    history: refuse,
    undo: refuse,
    redo: refuse,
    share: refuse,
    stopSharing: refuse,
    loaded: refuse,
    close: refuse,
  };
}

/**
 * The content of a copy in a library that takes no change but a new place for
 * a node or a text, and a change of the theme.
 */
export function readOnlyLibrary({ name, file }: LibraryCopyDTO): ReadOnlyLibraryProtocol {
  const store = readOnlyStore(
    withoutLooseItems({
      meta: { name },
      theme: file.theme ?? DEFAULT_THEME,
      themes: file.themes ?? {},
      categories: file.categories,
      labels: file.labels,
      texts: file.texts ?? {},
    }),
  );
  const service = new LibraryService(() => store);
  const moves: Pick<LibraryViewerProtocol, "moveNode" | "moveText"> = {
    moveNode: (categoryId, nodeId, { x, y }) => service.updateNode(categoryId, nodeId, { x, y }),
    moveText: (id, { x, y }) => service.updateText(id, { x, y }),
  };
  return {
    read: store.read,
    subscribe: store.subscribe,
    copy: () => {
      const { meta: _, ...content } = store.read();
      return { name, file: { ...file, ...content } };
    },
    service: Object.assign(service, moves),
  };
}
