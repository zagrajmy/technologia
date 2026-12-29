import {
  DEFAULT_THEME,
  type LibraryCopyDTO,
  type LibraryDTO,
  type LibraryStoreProtocol,
  type ReadOnlyLibraryProtocol,
} from "../pacts";
import { LibraryService } from "./library";
import { withoutLooseItems } from "./nodes";

const refuse = (): never => {
  throw new Error("A read-only library takes no change.");
};

/** A store that only reads `library`. Every other call raises, so a missed check fails loudly. */
function readOnlyStore(library: LibraryDTO): LibraryStoreProtocol {
  return {
    read: () => library,
    subscribe: refuse,
    batch: refuse,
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

/** The content of a copy in a library that takes no change. */
export function readOnlyLibrary({ name, file }: LibraryCopyDTO): ReadOnlyLibraryProtocol {
  const library: LibraryDTO = {
    meta: { name },
    theme: file.theme ?? DEFAULT_THEME,
    themes: file.themes ?? {},
    categories: file.categories,
    labels: file.labels,
    texts: file.texts ?? {},
  };
  const store = readOnlyStore(library);
  return { library: withoutLooseItems(library), service: new LibraryService(() => store) };
}
