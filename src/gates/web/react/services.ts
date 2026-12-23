import { createContext, use, useCallback, useSyncExternalStore } from "react";

import type { LoginStateDTO, ServicesProtocol, WorkspaceDTO } from "../../../pacts";

export const ServicesContext = createContext<ServicesProtocol | null>(null);

/** The version of the running build. */
export const VersionContext = createContext<string | null>(null);

export function useServices(): ServicesProtocol {
  const services = use(ServicesContext);
  if (!services) throw new Error("ServicesContext has no value.");
  return services;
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
