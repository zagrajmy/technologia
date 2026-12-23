import { createContext, use, useCallback, useSyncExternalStore } from "react";

import type { ServicesProtocol, WorkspaceDTO } from "../../../pacts";

export const ServicesContext = createContext<ServicesProtocol | null>(null);

/** The version of the running build. */
export const VersionContext = createContext("");

export function useServices(): ServicesProtocol {
  const services = use(ServicesContext);
  if (!services) throw new Error("ServicesContext has no value.");
  return services;
}

export function useWorkspace(): WorkspaceDTO {
  const { workspace } = useServices();
  return useSyncExternalStore(
    useCallback((listener) => workspace.subscribe(listener), [workspace]),
    () => workspace.state(),
  );
}
