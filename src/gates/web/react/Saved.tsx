import { useCallback, useEffect, useState, type ReactNode } from "react";

import { RefusalError, type Id } from "../../../pacts/common";
import { type OwnerAccessDTO } from "../../../pacts/owners";
import {
  ViewLinkNameError,
  type ChangeDTO,
  type LoadMode,
  type ListedLibraryDTO,
  type ReviewDTO,
} from "../../../pacts/saved";
import { appAddress } from "./address";
import { CopyLink } from "./CopyLink";
import { besideSidebar, useOverlays, type MenuItem } from "./overlays";
import { useLogin, useServices, useWorkspace } from "./services";
import { buildNamedViewLink, buildViewLink } from "./sharelink";
import { useAskViewLinkName, useSignUp } from "./signup";

/**
 * Gives a function that runs one action of the save service. It returns the
 * result of the action in an object, or null when the action failed. A refusal
 * or a failure of the service shows as a message.
 */
export function useSaveService() {
  const { toast } = useOverlays();
  return useCallback(
    async <T,>(action: () => Promise<T>): Promise<{ value: T } | null> => {
      try {
        return { value: await action() };
      } catch (error) {
        if (error instanceof RefusalError) {
          toast(error.message);
        } else {
          console.error(error);
          toast("The save service did not answer. Try again.");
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
  const act = async <T,>(action: () => Promise<T>, after?: () => Promise<void>) => {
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
type Change = ReturnType<typeof useBusy>["change"];

const ITEMS: Record<Exclude<ChangeDTO["what"], "name" | "theme">, string> = {
  category: "Category",
  node: "Node",
  reference: "Reference",
  text: "Text",
  edge: "Link",
  label: "Label",
};

const quoted = (name: string | null) => `“${name === null ? "Missing node" : name || "Untitled"}”`;

function describe(change: ChangeDTO): string {
  switch (change.what) {
    case "theme":
      return "Theme";
    case "name":
      return `Library name: ${quoted(change.name)}`;
    case "category":
    case "label":
      return `${ITEMS[change.what]} ${quoted(change.name)}`;
    case "node":
    case "reference":
    case "text":
      return `${ITEMS[change.what]} ${quoted(change.name)} in ${quoted(change.category)}`;
    case "edge":
      return `${ITEMS.edge} ${quoted(change.name)} → ${quoted(change.target)} in ${quoted(change.category)}`;
  }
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

/**
 * Gives a function that saves the open library online. It lists what the save
 * changes in the saved copy and asks first. It resolves to true when the saved
 * copy then holds what the open library holds.
 */
function useSaveOnline() {
  const { workspace } = useServices();
  const { currentId, library } = useWorkspace();
  const { confirm, toast } = useOverlays();
  const runSave = useSaveService();
  const title = library.meta.name || "Untitled library";

  return async (): Promise<boolean> => {
    const review = (await runSave(() => workspace.reviewSave()))?.value;
    if (!review) return false;
    const { revision, unseen, changes } = review;
    if (revision !== null && changes.length === 0) {
      toast(`“${title}” matches the copy that is saved online. Nothing is saved.`);
      return true;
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
    if (!agreed || !same || !(await runSave(() => workspace.saveOnline(revision)))) return false;
    toast(`“${title}” is saved online.`);
    return true;
  };
}

/** The actions of the library menu that use the save service. A person with no login sees none. */
export function useSavedItems(): MenuItem[] {
  const { popover } = useOverlays();
  const owner = useLogin()?.owner;
  const save = useSaveOnline();

  if (!owner) return [];
  return [
    { label: "Save online", separated: true, onSelect: save },
    { label: "Saved libraries…", onSelect: () => popover(besideSidebar(), <SavedPanel />) },
  ];
}

/** What the save service holds of the open library, as far as the share panel knows. */
type Found =
  | { kind: "asking" }
  | { kind: "failed" }
  | { kind: "unsaved" }
  | { kind: "saved"; viewToken: string | null; viewName: string | null };

/**
 * The view link of the open library, for the share panel: logs in, saves the
 * library, and turns the link on and off. Absent while no save service answers.
 */
export function OpenLibraryViewLink() {
  const { currentId } = useWorkspace();
  // The panel lives in the overlay layer and outlives a switch of library. A new key drops the old state and its late answers.
  return <ViewLinkOfLibrary key={currentId} />;
}

function ViewLinkOfLibrary() {
  const { workspace, login } = useServices();
  const { currentId } = useWorkspace();
  const loginState = useLogin();
  const loggedIn = Boolean(loginState?.owner);
  const run = useSaveService();
  const save = useSaveOnline();
  const signUp = useSignUp();
  const [found, setFound] = useState<Found>({ kind: "asking" });

  const ask = useCallback(async (): Promise<Found> => {
    const listed = await run(() => workspace.savedLibraries());
    if (!listed) return { kind: "failed" };
    const saved = listed.value.find((library) => library.id === currentId);
    return saved
      ? { kind: "saved", viewToken: saved.viewToken, viewName: saved.viewName }
      : { kind: "unsaved" };
  }, [run, workspace, currentId]);

  const refresh = async () => setFound(await ask());

  useEffect(() => {
    if (loggedIn) void ask().then(setFound);
  }, [loggedIn, ask]);

  const { busy, act, change } = useBusy(refresh);

  if (!loginState) return null;
  const state: Found | { kind: "loggedOut" } = loggedIn ? found : { kind: "loggedOut" };

  let body: ReactNode;
  switch (state.kind) {
    case "loggedOut":
      body = (
        <>
          <p>
            A view link shows a saved copy of the library to everyone who has the link. Nobody can
            change the library through it. Log in with a passkey to make one.
          </p>
          <div className="panel-actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => act(() => login.login())}
            >
              Log in
            </button>
            <button type="button" disabled={busy} onClick={() => act(signUp)}>
              Sign up
            </button>
          </div>
        </>
      );
      break;
    case "asking":
      body = <p>Asking the save service…</p>;
      break;
    case "failed":
      body = (
        <button type="button" disabled={busy} onClick={() => act(refresh)}>
          Ask the save service again
        </button>
      );
      break;
    case "unsaved":
      body = (
        <>
          <p>
            A view link shows a saved copy of the library to everyone who has the link. Nobody can
            change the library through it. This library is not saved online yet.
          </p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() =>
              change(async () => {
                if (await save()) await workspace.openViewLink(currentId);
              })
            }
          >
            Save and make a view link
          </button>
        </>
      );
      break;
    case "saved":
      body = (
        <>
          <ViewLinkStep
            viewToken={state.viewToken}
            viewName={state.viewName}
            busy={busy}
            change={change}
            openViewLink={() => change(() => workspace.openViewLink(currentId))}
            closeViewLink={() => change(() => workspace.closeViewLink(currentId))}
            nameViewLink={(name) => workspace.nameViewLink(currentId, name)}
          />
          {state.viewToken !== null && (
            <button type="button" disabled={busy} onClick={() => act(save)}>
              Save again
            </button>
          )}
        </>
      );
      break;
  }

  return (
    <>
      <hr />
      <h2>Show this library to anyone</h2>
      {body}
    </>
  );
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
        {saved.map(({ id, name, viewToken, viewName }) => (
          <SavedRow
            key={id}
            title={name || "Untitled library"}
            onDevice={libraries.some((ref) => ref.id === id)}
            viewToken={viewToken}
            viewName={viewName}
            change={change}
            openViewLink={() => change(() => workspace.openViewLink(id))}
            closeViewLink={() => change(() => workspace.closeViewLink(id))}
            nameViewLink={(linkName) => workspace.nameViewLink(id, linkName)}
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
  title,
  onDevice,
  viewToken,
  viewName,
  change,
  openViewLink,
  closeViewLink,
  nameViewLink,
  busy,
  review,
  load,
  remove,
}: {
  title: string;
  /** This device holds a copy of the library. */
  onDevice: boolean;
  /** The token of the view link that shows the saved copy to anyone. Null while the link is off. */
  viewToken: string | null;
  /** The name of the view link. Null while the link has none. */
  viewName: string | null;
  change: Change;
  openViewLink: () => Promise<void>;
  closeViewLink: () => Promise<void>;
  nameViewLink: (name: string) => Promise<void>;
  busy: boolean;
  /** What a load changes in the copy on this device. Null when there is nothing to ask. */
  review: () => Promise<ReviewDTO | null>;
  load: (mode: LoadMode, reviewed: string | null) => Promise<void>;
  remove: () => Promise<void>;
}) {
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
    <button type="button" disabled={busy} onClick={() => setStep(IDLE)}>
      Cancel
    </button>
  );

  return (
    <li>
      <span className="saved-name">{title}</span>
      {step.kind === "idle" && (
        <div className="panel-actions">
          <button
            type="button"
            disabled={busy}
            aria-label={`Load ${title}`}
            onClick={() => (onDevice ? setStep({ kind: "load" }) : load("replace", null))}
          >
            Load
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`View link of ${title}`}
            onClick={() => setStep({ kind: "viewLink" })}
          >
            {viewToken === null ? "View link" : "View link: on"}
          </button>
          <button
            type="button"
            className="danger"
            disabled={busy}
            aria-label={`Delete ${title}`}
            onClick={() => setStep({ kind: "delete" })}
          >
            Delete
          </button>
        </div>
      )}
      {step.kind === "load" && (
        <>
          <p>This device holds a copy of this library. What do you want to do?</p>
          <button type="button" className="primary" disabled={busy} onClick={startReview}>
            Replace the copy on this device
          </button>
          <button type="button" disabled={busy} onClick={() => answer(() => load("copy", null))}>
            Add a new library
          </button>
          {cancel}
        </>
      )}
      {step.kind === "viewLink" && (
        <ViewLinkStep
          viewToken={viewToken}
          viewName={viewName}
          busy={busy}
          change={change}
          openViewLink={openViewLink}
          closeViewLink={closeViewLink}
          nameViewLink={nameViewLink}
          close={() => setStep(IDLE)}
        />
      )}
      {step.kind === "delete" && (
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
          {cancel}
        </>
      )}
      {step.kind === "review" && step.found.changes.length === 0 && (
        <>
          <p>The copy on this device matches the saved copy. Nothing is loaded.</p>
          {cancel}
        </>
      )}
      {step.kind === "review" && step.found.changes.length > 0 && (
        <>
          <p>The load changes this in the copy on this device:</p>
          <Changes changes={step.found.changes} />
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => answer(() => load("replace", step.found.revision))}
          >
            Replace the copy on this device
          </button>
          {cancel}
        </>
      )}
    </li>
  );
}

/** The view link of a saved library: turns it on, shows and copies it, and turns it off. */
function ViewLinkStep({
  viewToken,
  viewName,
  busy,
  change,
  openViewLink,
  closeViewLink,
  nameViewLink,
  close,
}: {
  /** Null while the view link is off. */
  viewToken: string | null;
  /** Null while the view link has no name. */
  viewName: string | null;
  busy: boolean;
  change: Change;
  openViewLink: () => Promise<void>;
  closeViewLink: () => Promise<void>;
  /** Gives the link a name, or none with the empty text. */
  nameViewLink: (name: string) => Promise<void>;
  /** Leaves the step. Absent where the step is always in sight. */
  close?: () => void;
}) {
  const closeButton = close && (
    <button type="button" disabled={busy} onClick={close}>
      Close
    </button>
  );

  if (viewToken === null) {
    return (
      <>
        <p>
          A view link shows the saved copy to everyone who has the link. Nobody can change the copy
          through it.
        </p>
        <button type="button" className="primary" disabled={busy} onClick={openViewLink}>
          Turn on the view link
        </button>
        {closeButton}
      </>
    );
  }

  return (
    <>
      <CopyLink link={buildViewLink(appAddress(), viewToken)} label="View link" />
      <ViewLinkName viewName={viewName} busy={busy} change={change} nameViewLink={nameViewLink} />
      <p>The link shows the copy of the last save. Turn it off, and it stops working for good.</p>
      <button type="button" className="danger" disabled={busy} onClick={closeViewLink}>
        Turn off the view link
      </button>
      {closeButton}
    </>
  );
}

/**
 * The name of a view link, for an owner who may name view links or who gave
 * this link a name: shows and copies the address with the name, and changes
 * the name. Absent for any other owner.
 */
function ViewLinkName({
  viewName,
  busy,
  change,
  nameViewLink,
}: {
  viewName: string | null;
  busy: boolean;
  change: Change;
  nameViewLink: (name: string) => Promise<void>;
}) {
  const { login } = useServices();
  const askName = useAskViewLinkName();
  const [access, setAccess] = useState<OwnerAccessDTO | null>(null);

  useEffect(() => {
    let current = true;
    login.access().then(
      (found) => {
        if (current) setAccess(found);
      },
      // The link works without a name, so a failure only leaves the name out.
      (error: unknown) => console.error(error),
    );
    return () => {
      current = false;
    };
  }, [login]);

  // An owner who lost the right can still take a name away.
  if (!access || (!access.namesViewLinks && viewName === null)) return null;
  if (access.nickname === null) {
    return <p>To give this link a name, first choose a nickname under “Logged in”.</p>;
  }

  // A refusal brings the question back, with the reason and the typed name.
  const rename = async (current: string, refusal?: string): Promise<void> => {
    const name = await askName(current, refusal);
    if (name === null) return;
    try {
      await nameViewLink(name);
    } catch (error) {
      if (!(error instanceof ViewLinkNameError)) throw error;
      await rename(name, error.message);
    }
  };

  return (
    <>
      {viewName !== null && (
        <>
          <CopyLink
            link={buildNamedViewLink(location.origin, access.nickname, viewName)}
            label="Named view link"
          />
          <p>Anyone can guess this address, so the library is public. Both links work.</p>
        </>
      )}
      <button type="button" disabled={busy} onClick={() => change(() => rename(viewName ?? ""))}>
        {viewName === null ? "Name the link" : "Change the name"}
      </button>
    </>
  );
}
