import { useCallback, useEffect, useState } from "react";

import {
  RefusalError,
  type ChangeDTO,
  type Id,
  type LoadMode,
  type ReviewDTO,
  type SavedLibraryRefDTO,
} from "../../../pacts";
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

const ITEMS: Record<Exclude<ChangeDTO["what"], "name" | "theme">, string> = {
  category: "Category",
  node: "Node",
  reference: "Reference",
  edge: "Link",
  label: "Label",
};

const quoted = (name: string | null | undefined) =>
  `“${name === null || name === undefined ? "Missing node" : name || "Untitled"}”`;

function describe({ what, name, target, category }: ChangeDTO): string {
  if (what === "theme") return "Theme";
  if (what === "name") return `Library name: ${quoted(name)}`;
  const item = what === "edge" ? `${quoted(name)} → ${quoted(target)}` : quoted(name);
  return `${ITEMS[what]} ${item}${category === undefined ? "" : ` in ${quoted(category)}`}`;
}

/** What a save or a load replaces: one line for each change. */
function Changes({ changes }: { changes: ChangeDTO[] }) {
  return (
    <ul className="changes">
      {changes.map((change) => (
        <li key={change.id}>
          <span>{describe(change)}</span>
          <span className="change-kind">{change.kind}</span>
        </li>
      ))}
    </ul>
  );
}

/** The actions of the library menu that use the save service. A person with no login sees none. */
export function useSavedItems(): MenuItem[] {
  const { workspace } = useServices();
  const { currentId, library } = useWorkspace();
  const { confirm, popover, toast } = useOverlays();
  const owner = useLogin()?.owner;
  const runSave = useSaveService();
  const title = library.meta.name || "Untitled library";

  if (!owner) return [];
  return [
    {
      label: "Save online",
      separated: true,
      onSelect: async () => {
        const got: { review?: ReviewDTO | null } = {};
        await runSave(async () => {
          got.review = await workspace.reviewSave();
        });
        const { review } = got;
        if (!review) return;
        const { revision, unseen, changes } = review;
        if (revision !== null && changes.length === 0) {
          toast(`“${title}” matches the copy that is saved online. Nothing is saved.`);
          return;
        }
        // A first save puts nothing out of place, so it asks nothing.
        const agreed =
          revision === null ||
          (await confirm({
            title: `Save “${title}” online?`,
            body: `${unseen ? "Another device saved this library after this device last saw it. " : ""}The save changes this in the copy that is saved online:`,
            details: <Changes changes={changes} />,
            action: "Save",
          }));
        // Another tab can delete the library while the person is still being asked.
        const same = workspace.state().currentId === currentId;
        if (agreed && same && (await runSave(() => workspace.saveOnline(revision)))) {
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

  const review = async (id: Id) => {
    const got: { review?: ReviewDTO | null } = {};
    await act(async () => {
      got.review = await workspace.reviewLoad(id);
    });
    return got.review ?? null;
  };

  const load = async (id: Id, mode: LoadMode, reviewed?: string) => {
    if (!(await act(() => workspace.loadSaved(id, mode, reviewed)))) return;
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
            review={() => review(id)}
            load={(mode, reviewed) => load(id, mode, reviewed)}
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
  review,
  load,
  remove,
}: {
  title: string;
  /** This device holds a copy of the library. */
  onDevice: boolean;
  busy: boolean;
  /** What a load changes in the copy on this device. Null when there is nothing to ask. */
  review: () => Promise<ReviewDTO | null>;
  load: (mode: LoadMode, reviewed?: string) => Promise<void>;
  remove: () => Promise<void>;
}) {
  /** The action that waits for an answer. */
  const [asked, setAsked] = useState<"load" | "delete" | null>(null);
  /** The changes that a replace waits on. */
  const [found, setFound] = useState<ReviewDTO | null>(null);

  const startReview = async () => {
    setFound(await review());
    setAsked(null);
  };

  const answer = async (action: () => Promise<void>) => {
    await action();
    setAsked(null);
    setFound(null);
  };

  return (
    <li>
      <span className="saved-name">{title}</span>
      {asked === null && !found && (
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
          <button type="button" className="primary" disabled={busy} onClick={startReview}>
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
      {found && found.changes.length === 0 && (
        <p>The copy on this device matches the saved copy. Nothing is loaded.</p>
      )}
      {found && found.changes.length > 0 && (
        <>
          <p>The load changes this in the copy on this device:</p>
          <Changes changes={found.changes} />
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => answer(() => load("replace", found.revision ?? undefined))}
          >
            Replace the copy on this device
          </button>
        </>
      )}
      {(asked !== null || found) && (
        <button type="button" disabled={busy} onClick={() => answer(async () => {})}>
          Cancel
        </button>
      )}
    </li>
  );
}
