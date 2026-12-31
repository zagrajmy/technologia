import { useEffect, useState } from "react";
import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";

import "./ui.css";
import { LibraryView } from "./LibraryView";
import { OverlaysProvider, useOverlays } from "./overlays";
import { useOpenLibrary, useServices, useWorkspace } from "./services";
import { DEMO_HASH, parseShareHash, parseViewHash } from "./sharelink";
import { EDITOR_SIDEBAR } from "./Sidebar";
import { Viewed } from "./Viewed";

export function App() {
  return (
    <OverlaysProvider>
      <JoinFromLink />
      <DemoFromLink />
      <Shown />
    </OverlaysProvider>
  );
}

/** The library of a view link while the address names one, and the open library otherwise. */
function Shown() {
  const [token, setToken] = useState(() => parseViewHash(location.hash));

  useEffect(() => {
    const onHashChange = () => setToken(parseViewHash(location.hash));
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);

  if (token === null) return <Library />;
  return (
    <Viewed
      // A new key asks again for the library of another link.
      key={token}
      token={token}
      leave={() => {
        history.replaceState(null, "", location.pathname + location.search);
        setToken(null);
      }}
    />
  );
}

/** Asks before it joins: a link must not connect a library to strangers by itself. */
function JoinFromLink() {
  const { workspace } = useServices();
  const { confirm } = useOverlays();

  useEffect(() => {
    const joinFromHash = async () => {
      const ticket = parseShareHash(location.hash);
      if (!ticket) return;
      // The key leaves the address bar before anything can copy or log the URL.
      history.replaceState(null, "", location.pathname + location.search);
      const known = workspace.state().libraries.find((ref) => ref.id === ticket.lib);
      const agreed = await confirm(
        known
          ? {
              title: `Share “${known.name}” through this link?`,
              body: "The link points to a library that is already on this device. Everyone who has the link will see it and can change it.",
              action: "Share",
            }
          : {
              title: "Open the shared library?",
              body: "It is saved on this device next to your own libraries. Everyone who has the link can change it.",
              action: "Open",
            },
      );
      if (agreed) workspace.join(ticket);
    };
    void joinFromHash();
    const onHashChange = () => void joinFromHash();
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, [workspace, confirm]);

  return null;
}

/** Adds the example library as a new library of this device. It joins no share, so each visitor changes only their own copy. */
function DemoFromLink() {
  const { workspace } = useServices();
  const { toast } = useOverlays();

  useEffect(() => {
    const addFromHash = () => {
      if (location.hash !== DEMO_HASH) return;
      // The address must not add the library again when the person reloads the page.
      history.replaceState(null, "", location.pathname + location.search);
      workspace.addExample().catch((error: unknown) => {
        console.error(error);
        toast("The example library did not load.");
      });
    };
    addFromHash();
    addEventListener("hashchange", addFromHash);
    return () => removeEventListener("hashchange", addFromHash);
  }, [workspace, toast]);

  return null;
}

function Library() {
  const { currentId } = useWorkspace();
  const canvas = useOpenLibrary();
  return (
    <>
      <HistoryKeys />
      {/* A new key drops the view of the library that was open before. */}
      <LibraryView key={currentId} canvas={canvas} sidebar={EDITOR_SIDEBAR} />
    </>
  );
}

/** The elements that take typing. A colour picker or a checkbox does not. */
const NON_TEXT_INPUTS = "color checkbox radio range button submit reset file image".split(" ");
const TEXT_FIELD = `input:not(${NON_TEXT_INPUTS.map((type) => `[type=${type}]`).join(",")}), textarea, [contenteditable]`;

/** Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes, on the page of the open library. */
function HistoryKeys() {
  const { workspace } = useServices();
  const { closeMenu } = useOverlays();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      // A layout without Latin letters, such as Cyrillic, types another character: the physical key names the letter then.
      const typed = event.key.toLowerCase();
      const key = /^[a-z]$/.test(typed) ? typed : event.code.replace(/^Key/, "").toLowerCase();
      if (key !== "z" && key !== "y") return;
      // A text field undoes its own typing, and a question that waits must not see the library change under it.
      const { target } = event;
      if (target instanceof Element && target.closest(TEXT_FIELD)) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      // An open menu holds the items as they were when it opened, so Redo would stay greyed out.
      closeMenu();
      if (key === "z" && !event.shiftKey) workspace.undo();
      else workspace.redo();
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [workspace, closeMenu]);

  return null;
}
