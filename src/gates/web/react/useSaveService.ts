import { useCallback, useState } from "react";

import { RefusalError } from "../../../pacts/common";
import { useOverlays } from "./overlays";

/**
 * Gives a function that runs one action of the save service. It returns the
 * result of the action in an object, or null when the action failed. A refusal
 * or a failure of the service shows as a message.
 */
export function useSaveService() {
  const { toast } = useOverlays();
  return useCallback(
    async <T>(action: () => Promise<T>): Promise<{ value: T } | null> => {
      try {
        return { value: await action() };
      } catch (error) {
        if (error instanceof RefusalError) {
          toast(error.message);
        } else {
          console.error(error);
          toast("The online service did not answer. Try again.");
        }
        return null;
      }
    },
    [toast],
  );
}

/**
 * Runs actions of the save service through `useSaveService`. `busy` is true
 * while one runs, so the buttons stay off. `change` also runs `refresh` after
 * an action that succeeds, and the buttons stay off until it ends.
 */
export function useBusy(refresh?: () => Promise<void>) {
  const run = useSaveService();
  const [busy, setBusy] = useState(false);
  const act = async <T>(action: () => Promise<T>, after?: () => Promise<void>) => {
    setBusy(true);
    const done = await run(action);
    if (done && after) await after();
    setBusy(false);
    return done;
  };
  const change = async (action: () => Promise<unknown>) => {
    await act(action, refresh);
  };
  return { busy, act, change };
}

export type Act = ReturnType<typeof useBusy>["act"];
export type Change = ReturnType<typeof useBusy>["change"];
