import { createContext, use, useCallback, useMemo, useSyncExternalStore } from "react";

import type { LoginStateDTO } from "../../../pacts/owners";
import type { ServicesProtocol } from "../../../pacts/services";
import type { WorkspaceDTO } from "../../../pacts/workspace";
import type { EditorState } from "./canvas";

export const ServicesContext = createContext<ServicesProtocol | null>(null);

/** The version of the running build. */
export const VersionContext = createContext<string | null>(null);

function useAllServices(): ServicesProtocol {
  const services = use(ServicesContext);
  if (!services) throw new Error("ServicesContext has no value.");
  return services;
}

/**
 * The services, without the one that changes the open library. A part that
 * changes the library of its page takes that service from `useEditor()`.
 */
export function useServices(): Omit<ServicesProtocol, "library"> {
  return useAllServices();
}

export function useVersion(): string {
  const version = use(VersionContext);
  if (version === null) throw new Error("VersionContext has no value.");
  return version;
}

export function useWorkspace(): WorkspaceDTO {
  const { workspace } = useServices();
  return useSyncExternalStore(
    useCallback((listener) => workspace.subscribe(listener), [workspace]),
    () => workspace.state(),
  );
}

export function useLogin(): LoginStateDTO {
  const { login } = useServices();
  return useSyncExternalStore(
    useCallback((listener) => login.subscribe(listener), [login]),
    () => login.state(),
  );
}

/** The open library with the service that changes it. Only the page of the open library calls this. */
export function useOpenLibrary(): EditorState {
  const { library: service } = useAllServices();
  const { library } = useWorkspace();
  return useMemo(() => ({ library, service, editable: true }), [library, service]);
}
