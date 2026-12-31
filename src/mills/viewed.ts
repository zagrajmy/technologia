import { DEFAULT_THEME, type LibraryDTO, type LibraryStoreProtocol } from "../pacts/library";
import { type LibraryCopyDTO, type ViewedLibraryProtocol } from "../pacts/saved";
import { copyOf } from "./files";
import { LibraryService } from "./library";
import { nodeAt, withoutLooseItems } from "./nodes";

const refuse = (): never => {
  throw new Error("A viewed library takes only moves and changes of the theme.");
};

/**
 * A store in memory. A batch can give a node or a text a new place, and can
 * change the theme and the saved themes. Every other write raises, and so does
 * every other call, so a missed check fails loudly.
 */
export function viewedStore(content: LibraryDTO): LibraryStoreProtocol {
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
          if (path[0] === "theme") {
            Object.assign(next.theme, { [path[1]]: value });
          } else if (path[0] === "themes") {
            Object.assign(next.themes, { [path[1]]: value });
          } else if (
            typeof value === "number" &&
            path[0] === "categories" &&
            path.length === 5 &&
            path[2] === "nodes" &&
            (path[4] === "x" || path[4] === "y")
          ) {
            const node = nodeAt(next.categories, path[1], path[3]);
            if (node) node[path[4]] = value;
          } else if (
            typeof value === "number" &&
            path[0] === "texts" &&
            path.length === 3 &&
            (path[2] === "x" || path[2] === "y")
          ) {
            // Ids come from files, so a name like "constructor" must not reach a built-in property.
            const text = Object.hasOwn(next.texts, path[1]) ? next.texts[path[1]] : undefined;
            if (text) text[path[2]] = value;
          } else {
            refuse();
          }
        },
        remove: (path) => {
          if (path[0] === "theme") delete next.theme[path[1]];
          else if (path[0] === "themes") delete next.themes[path[1]];
          else refuse();
        },
      });
      library = next;
      for (const listener of listeners) listener();
    },
    batchUnrecorded: refuse,
    history: refuse,
    endStep: refuse,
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
export function viewedLibrary({ name, file }: LibraryCopyDTO): ViewedLibraryProtocol {
  const store = viewedStore(
    withoutLooseItems({
      meta: { name },
      theme: file.theme ?? DEFAULT_THEME,
      themes: file.themes ?? {},
      categories: file.categories,
      labels: file.labels,
      texts: file.texts ?? {},
      merged: {},
    }),
  );
  return {
    read: store.read,
    subscribe: store.subscribe,
    copy: () => copyOf(store.read()),
    service: new LibraryService(() => store),
  };
}
