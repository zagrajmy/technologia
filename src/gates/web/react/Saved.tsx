import { useCallback, useEffect, useState } from "react";

import { RefusalError, type Id, type LoadMode, type SavedLibraryRefDTO } from "../../../pacts";
import { besideSidebar, useOverlays, type MenuItem } from "./overlays";
import { useLogin, useServices, useWorkspace } from "./services";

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
        if (error instanceof RefusalError) {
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

/** The actions of the library menu that use the save service. A person with no login sees none. */
export function useSavedItems(): MenuItem[] {
  const { workspace } = useServices();
  const { libraries, currentId, library } = useWorkspace();
  const { confirm, popover, toast } = useOverlays();
  const owner = useLogin()?.owner;
  const runSave = useSaveService();
  const title = library.meta.name || "Untitled library";
  const seen = libraries.find((ref) => ref.id === currentId)?.revision;

  if (!owner) return [];
  return [
    {
      label: "Save online",
      separated: true,
      onSelect: async () => {
        // A first save puts nothing out of place, so it asks nothing.
        const agreed =
          seen === undefined ||
          (await confirm({
            title: `Save “${title}” online?`,
            body: "It takes the place of the copy that is saved online.",
            action: "Save",
          }));
        // Another tab can delete the library while the person is still being asked.
        const same = workspace.state().currentId === currentId;
        if (agreed && same && (await runSave(() => workspace.saveOnline()))) {
          toast(`“${title}” is saved online.`);
        }
      },
    },
    { label: "Saved libraries…", onSelect: () => popover(besideSidebar(), <SavedPanel />) },
  ];
}

/** The libraries the save service keeps for the owner, each with its actions. */
export function SavedPanel() {
  const { workspace } = useServices();
  const { libraries } = useWorkspace();
  const { close, rename } = useOverlays();
  const run = useSaveService();
  const [saved, setSaved] = useState<SavedLibraryRefDTO[] | null>(null);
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
        {saved.map(({ id, name }) => (
          <SavedRow
            key={id}
            title={name || "Untitled library"}
            onDevice={libraries.some((ref) => ref.id === id)}
            busy={busy}
            load={(mode) => load(id, mode)}
            remove={() => remove(id)}
          />
        ))}
      </ul>
    </div>
  );
}

/** One saved library, with its actions and the question that one of them waits on. */
function SavedRow({
  title,
  onDevice,
  busy,
  load,
  remove,
}: {
  title: string;
  /** This device holds a copy of the library. */
  onDevice: boolean;
  busy: boolean;
  load: (mode: LoadMode) => Promise<void>;
  remove: () => Promise<void>;
}) {
  /** The action that waits for an answer. */
  const [asked, setAsked] = useState<"load" | "delete" | null>(null);

  const answer = async (action: () => Promise<void>) => {
    await action();
    setAsked(null);
  };

  return (
    <li>
      <span className="saved-name">{title}</span>
      {asked === null && (
        <div className="panel-actions">
          <button
            type="button"
            disabled={busy}
            aria-label={`Load ${title}`}
            onClick={() => (onDevice ? setAsked("load") : load("replace"))}
          >
            Load
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            aria-label={`Delete ${title}`}
            onClick={() => setAsked("delete")}
          >
            Delete
          </button>
        </div>
      )}
      {asked === "load" && (
        <>
          <p>This device holds a copy of this library. What do you want to do?</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => answer(() => load("replace"))}
          >
            Replace the copy on this device
          </button>
          <button type="button" disabled={busy} onClick={() => answer(() => load("copy"))}>
            Add a new library
          </button>
        </>
      )}
      {asked === "delete" && (
        <>
          <p>The saved copy goes for good. The copy on this device stays.</p>
          <button
            type="button"
            className="primary danger"
            disabled={busy}
            onClick={() => answer(remove)}
          >
            Delete saved library
          </button>
        </>
      )}
      {asked !== null && (
        <button type="button" disabled={busy} onClick={() => setAsked(null)}>
          Cancel
        </button>
      )}
    </li>
  );
}
