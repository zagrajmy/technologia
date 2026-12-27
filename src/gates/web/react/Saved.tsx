import { useCallback, useEffect, useState } from "react";

import {
  InvalidFileError,
  NotLoggedInError,
  SaveLimitError,
  StaleCopyError,
  type Id,
  type LoadMode,
  type SavedLibraryRefDTO,
} from "../../../pacts";
import { useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";

const REFUSALS = [InvalidFileError, NotLoggedInError, SaveLimitError, StaleCopyError];

/**
 * Gives a function that runs one action of the save service and tells whether
 * it worked. A refusal or a failure of the service shows as a message.
 */
export function useSaveService() {
  const { toast } = useOverlays();
  return useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      try {
        await action();
        return true;
      } catch (error) {
        if (error instanceof Error && REFUSALS.some((Refusal) => error instanceof Refusal)) {
          toast(error.message);
        } else {
          console.error(error);
          toast("The save service did not answer. Try again.");
        }
        return false;
      }
    },
    [toast],
  );
}

/** The libraries the save service keeps for the owner, each with its actions. */
export function SavedPanel() {
  const { workspace } = useServices();
  const { libraries } = useWorkspace();
  const { close, rename } = useOverlays();
  const run = useSaveService();
  const [saved, setSaved] = useState<SavedLibraryRefDTO[] | null>(null);
  /** The library whose action waits for an answer. */
  const [asked, setAsked] = useState<{ id: Id; action: "load" | "delete" } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const listed = await run(async () => setSaved(await workspace.savedLibraries()));
    if (!listed) close();
  }, [run, workspace, close]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    const done = await run(action);
    setBusy(false);
    setAsked(null);
    return done;
  };

  const load = async (id: Id, mode: LoadMode) => {
    if (!(await act(() => workspace.loadSaved(id, mode)))) return;
    close();
    if (mode === "copy") rename({ kind: "library" });
  };

  const remove = async (id: Id) => {
    if (await act(() => workspace.deleteSaved(id))) await refresh();
  };

  if (!saved) {
    return (
      <div className="panel">
        <h2>Saved libraries</h2>
        <p>Asking the save service…</p>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>Saved libraries</h2>
      {saved.length === 0 && (
        <p>Nothing is saved yet. Choose “Save online” in the library menu to save the open one.</p>
      )}
      <ul className="saved-list">
        {saved.map(({ id, name }) => {
          const title = name || "Untitled library";
          const onDevice = libraries.some((ref) => ref.id === id);
          return (
            <li key={id}>
              <span className="saved-name">{title}</span>
              {asked?.id !== id && (
                <div className="panel-actions">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Load ${title}`}
                    onClick={() =>
                      onDevice ? setAsked({ id, action: "load" }) : load(id, "replace")
                    }
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={busy}
                    aria-label={`Delete ${title}`}
                    onClick={() => setAsked({ id, action: "delete" })}
                  >
                    Delete
                  </button>
                </div>
              )}
              {asked?.id === id && asked.action === "load" && (
                <>
                  <p>This device holds a copy of this library. What do you want to do?</p>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => load(id, "replace")}
                  >
                    Replace the copy on this device
                  </button>
                  <button type="button" disabled={busy} onClick={() => load(id, "copy")}>
                    Add as a new library
                  </button>
                </>
              )}
              {asked?.id === id && asked.action === "delete" && (
                <>
                  <p>The saved copy goes for good. The copy on this device stays.</p>
                  <button
                    type="button"
                    className="primary danger"
                    disabled={busy}
                    onClick={() => remove(id)}
                  >
                    Delete saved library
                  </button>
                </>
              )}
              {asked?.id === id && (
                <button type="button" disabled={busy} onClick={() => setAsked(null)}>
                  Cancel
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
