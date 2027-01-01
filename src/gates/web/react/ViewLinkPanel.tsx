import { useCallback, useEffect, useState, type ReactNode } from "react";

import { type OwnerAccessDTO } from "../../../pacts/owners";
import { ViewLinkNameError, type ListedLibraryDTO } from "../../../pacts/saved";
import { appAddress } from "./address";
import { CopyLink } from "./CopyLink";
import { askUntilTaken, useAskViewLinkName } from "./questions";
import { useSaveOnline } from "./SaveOnline";
import { useLogin, useServices, useWorkspace } from "./services";
import { buildNamedViewLink, buildViewLink } from "./sharelink";
import { useSignUp } from "./signup";
import { useBusy, useSaveService, type Change } from "./useSaveService";

/** What the view link of a saved library needs to know of it. */
type LinkedLibrary = Pick<ListedLibraryDTO, "id" | "viewToken" | "viewName">;

/** What the save service holds of the open library, as far as the share panel knows. */
type Found =
  | { kind: "asking" }
  | { kind: "failed" }
  | { kind: "unsaved" }
  | { kind: "saved"; library: LinkedLibrary };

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
    return saved ? { kind: "saved", library: saved } : { kind: "unsaved" };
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
          <ViewLinkName library={null} busy={busy} change={change} />
        </>
      );
      break;
    case "saved":
      body = (
        <>
          <ViewLinkStep library={state.library} busy={busy} change={change} />
          {state.library.viewToken !== null && (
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

/** The view link of a saved library: turns it on, shows and copies it, and turns it off. */
export function ViewLinkStep({
  library,
  busy,
  change,
  close,
}: {
  library: LinkedLibrary;
  busy: boolean;
  change: Change;
  /** Leaves the step. Absent where the step is always in sight. */
  close?: () => void;
}) {
  const { workspace } = useServices();
  const { id, viewToken } = library;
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
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => change(() => workspace.openViewLink(id))}
        >
          Turn on the view link
        </button>
        <ViewLinkName library={library} busy={busy} change={change} />
        {closeButton}
      </>
    );
  }

  return (
    <>
      <CopyLink link={buildViewLink(appAddress(), viewToken)} label="View link" />
      <ViewLinkName library={library} busy={busy} change={change} />
      <p>The link shows the copy of the last save. Turn it off, and it stops working for good.</p>
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={() => change(() => workspace.closeViewLink(id))}
      >
        Turn off the view link
      </button>
      {closeButton}
    </>
  );
}

/**
 * The name of a view link, for an owner who may name view links or who gave
 * this link a name: shows and copies the address with the name, and changes
 * the name. Inactive while the library has no view link that is on: `library`
 * is null for a library that is not saved. Absent for any other owner.
 */
function ViewLinkName({
  library,
  busy,
  change,
}: {
  library: LinkedLibrary | null;
  busy: boolean;
  change: Change;
}) {
  const viewName = library?.viewName ?? null;
  const { workspace, login } = useServices();
  const run = useSaveService();
  const askName = useAskViewLinkName();
  const [access, setAccess] = useState<OwnerAccessDTO | null>(null);

  useEffect(() => {
    let current = true;
    void run(() => login.access()).then((found) => {
      if (current && found) setAccess(found.value);
    });
    return () => {
      current = false;
    };
  }, [run, login]);

  // An owner who lost the right can still take a name away.
  if (!access || (!access.namesViewLinks && viewName === null)) return null;
  if (access.nickname === null) {
    return <p>To give this link a name, first choose a nickname under “Logged in”.</p>;
  }
  if (!library || library.viewToken === null) {
    return (
      <>
        <button type="button" disabled>
          Name the link
        </button>
        <p>Only a view link that is on can have a name.</p>
      </>
    );
  }
  const { id } = library;

  const rename = () =>
    change(() =>
      askUntilTaken(
        askName,
        (name) => workspace.nameViewLink(id, name),
        ViewLinkNameError,
        viewName ?? "",
      ),
    );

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
      <button type="button" disabled={busy} onClick={rename}>
        {viewName === null ? "Name the link" : "Change the name"}
      </button>
    </>
  );
}
