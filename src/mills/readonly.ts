import {
  DEFAULT_THEME,
  type LibraryCopyDTO,
  type LibraryDTO,
  type LibraryStoreProtocol,
  type ReadOnlyLibraryProtocol,
} from "../pacts";
import { LibraryService } from "./library";
import { withoutLooseLinksIn } from "./nodes";

const refuse = (): never => {
  throw new Error("A read-only library takes no change.");
};

/** A store that only reads `library`. Every other call raises, so a missed check fails loudly. */
function readOnlyStore(library: LibraryDTO): LibraryStoreProtocol {
  return {
    read: () => library,
    subscribe: refuse,
    batch: refuse,
    share: refuse,
    stopSharing: refuse,
    loaded: refuse,
    close: refuse,
  };
}

/**
 * The content of a copy in a library that takes no change. The board shows
 * the pinned categories and a view link shows the whole library, so every
 * category is pinned here.
 */
export function readOnlyLibrary({ name, file }: LibraryCopyDTO): ReadOnlyLibraryProtocol {
  const library: LibraryDTO = {
    meta: { name },
    theme: file.theme ?? DEFAULT_THEME,
    themes: file.themes ?? {},
    categories: Object.fromEntries(
      Object.entries(file.categories).map(([id, category]) => [id, { ...category, pinned: true }]),
    ),
    labels: file.labels,
  };
  const store = readOnlyStore(library);
  return { library: withoutLooseLinksIn(library), service: new LibraryService(() => store) };
}
