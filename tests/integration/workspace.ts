import type { LibraryStoresProtocol } from "../../src/pacts/library";
import type { SavedLibrariesGatewayProtocol } from "../../src/pacts/saved";
import type { LibraryRefDTO } from "../../src/pacts/workspace";

import { WorkspaceService } from "../../src/mills/workspace";

/** These tests touch no file, so each method of the file port fails when called. */
function noFile(): never {
  throw new Error("The test must not use the file port.");
}

/** One device: its own list of libraries, on the given stores. `gateway` replaces methods of a save service that holds nothing. */
export function workspaceOn(
  stores: LibraryStoresProtocol,
  gateway: Partial<SavedLibrariesGatewayProtocol> = {},
): WorkspaceService {
  let libraries: LibraryRefDTO[] = [];
  return new WorkspaceService(
    {
      libraries: () => libraries,
      saveLibraries: (saved) => {
        libraries = saved;
      },
      currentId: () => null,
      saveCurrentId: () => {},
      subscribe: () => () => {},
    },
    stores,
    { choose: noFile, parse: noFile, download: noFile },
    {
      list: async () => [],
      save: async () => "",
      load: async () => null,
      delete: async () => {},
      openViewLink: async () => "",
      closeViewLink: async () => {},
      loadViewed: async () => null,
      nameViewLink: async () => {},
      ...gateway,
    },
    {
      load: () => {
        throw new Error("The test must not use the example library.");
      },
    },
  );
}
