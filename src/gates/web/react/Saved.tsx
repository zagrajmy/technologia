import { useCallback, useEffect, useState } from "react";

import { type Id } from "../../../pacts/common";
import { type LoadMode, type ListedLibraryDTO, type ReviewDTO } from "../../../pacts/saved";
import { besideSidebar, useOverlays, type MenuItem } from "./overlays";
import { Changes, useSaveOnline } from "./SaveOnline";
import { useLogin, useServices, useWorkspace } from "./services";
import { Button } from "./ui/button";
import { useBusy, useSaveService, type Change } from "./useSaveService";
import { ViewLinkStep } from "./ViewLinkPanel";

/**
 * The actions of the library menu that use the save service: `list` goes with
 * the libraries, `save` with the open library. A person with no login gets none.
 */
export function useSavedItems(): { list: MenuItem[]; save: MenuItem[] } {
  const { popover } = useOverlays();
  const owner = useLogin()?.owner;
  const save = useSaveOnline();

  if (!owner) return { list: [], save: [] };
  return {
    list: [{ label: "Online copies…", onSelect: () => popover(besideSidebar(), <SavedPanel />) }],
    save: [{ label: "Save online", onSelect: save }],
  };
}

/** The libraries the save service keeps for the owner, each with its actions. */
export function SavedPanel() {
  const { workspace } = useServices();
  const { libraries } = useWorkspace();
  const { close, rename } = useOverlays();
  const run = useSaveService();
  const [saved, setSaved] = useState<ListedLibraryDTO[] | null>(null);

  const refresh = useCallback(async () => {
    const listed = await run(async () => setSaved(await workspace.savedLibraries()));
    if (!listed) close();
  }, [run, workspace, close]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { busy, act, change } = useBusy(refresh);

  const review = async (id: Id) => (await act(() => workspace.reviewLoad(id)))?.value ?? null;

  const load = async (id: Id, mode: LoadMode, reviewed: string | null) => {
    if (!(await act(() => workspace.loadSaved(id, mode, reviewed)))) return;
    close();
    if (mode === "copy") rename({ kind: "library" });
  };

  const remove = (id: Id) => change(() => workspace.deleteSaved(id));

  if (!saved) {
    return (
      <div className="panel">
        <h2>Online copies</h2>
        <p>Loading…</p>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>Online copies</h2>
      {saved.length === 0 && (
        <p>
          You have no online copy yet. Choose “Save online” in the library menu to save the open
          library.
        </p>
      )}
      <ul className="saved-list">
        {saved.map((library) => (
          <SavedRow
            key={library.id}
            library={library}
            onDevice={libraries.some((ref) => ref.id === library.id)}
            busy={busy}
            change={change}
            review={() => review(library.id)}
            load={(mode, reviewed) => load(library.id, mode, reviewed)}
            remove={() => remove(library.id)}
          />
        ))}
      </ul>
    </div>
  );
}

/** Where a saved library stands: no question, a question that waits, or the changes that a replace waits on. */
type RowStep =
  | { kind: "idle" }
  | { kind: "load" }
  | { kind: "delete" }
  | { kind: "viewLink" }
  | { kind: "review"; found: ReviewDTO };

const IDLE: RowStep = { kind: "idle" };

/** One saved library, with its actions and the question that one of them waits on. */
function SavedRow({
  library,
  onDevice,
  busy,
  change,
  review,
  load,
  remove,
}: {
  library: ListedLibraryDTO;
  /** This device holds a copy of the library. */
  onDevice: boolean;
  busy: boolean;
  change: Change;
  /** What a load changes in the copy on this device. Null when there is nothing to ask. */
  review: () => Promise<ReviewDTO | null>;
  load: (mode: LoadMode, reviewed: string | null) => Promise<void>;
  remove: () => Promise<void>;
}) {
  const title = library.name || "Untitled library";
  const [step, setStep] = useState<RowStep>(IDLE);

  const startReview = async () => {
    const found = await review();
    setStep(found ? { kind: "review", found } : IDLE);
  };

  const answer = async (action: () => Promise<void>) => {
    await action();
    setStep(IDLE);
  };

  const cancel = (
    <Button variant="outline" disabled={busy} onClick={() => setStep(IDLE)}>
      Cancel
    </Button>
  );

  return (
    <li>
      <span className="saved-name">{title}</span>
      {step.kind === "idle" && (
        <div className="panel-actions">
          <Button
            variant="outline"
            disabled={busy}
            aria-label={`Load ${title}`}
            onClick={() => (onDevice ? setStep({ kind: "load" }) : load("replace", null))}
          >
            Load
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            aria-label={`View link of ${title}`}
            onClick={() => setStep({ kind: "viewLink" })}
          >
            {library.viewToken === null ? "View link" : "View link: on"}
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            aria-label={`Delete ${title}`}
            onClick={() => setStep({ kind: "delete" })}
          >
            Delete
          </Button>
        </div>
      )}
      {step.kind === "load" && (
        <>
          <p>This device holds a copy of this library. What do you want to do?</p>
          <Button disabled={busy} onClick={startReview}>
            Replace the copy on this device
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => answer(() => load("copy", null))}
          >
            Add a new library
          </Button>
          {cancel}
        </>
      )}
      {step.kind === "viewLink" && (
        <ViewLinkStep library={library} busy={busy} change={change} close={() => setStep(IDLE)} />
      )}
      {step.kind === "delete" && (
        <>
          <p>The online copy goes for good. The copy on this device stays.</p>
          <Button variant="destructive" disabled={busy} onClick={() => answer(remove)}>
            Delete the online copy
          </Button>
          {cancel}
        </>
      )}
      {step.kind === "review" && step.found.changes.length === 0 && (
        <>
          <p>The copy on this device matches the online copy. Nothing is loaded.</p>
          {cancel}
        </>
      )}
      {step.kind === "review" && step.found.changes.length > 0 && (
        <>
          <p>The load changes this in the copy on this device:</p>
          <Changes changes={step.found.changes} />
          <Button
            disabled={busy}
            onClick={() => answer(() => load("replace", step.found.revision))}
          >
            Replace the copy on this device
          </Button>
          {cancel}
        </>
      )}
    </li>
  );
}
