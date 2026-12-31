import { useEffect } from "react";
import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";

import type { ShareTicketDTO } from "../../../pacts/workspace";
import type { AppLink } from "./sharelink";

import "./ui.css";
import { clearLink, currentLink, useLink } from "./address";
import { LibraryView } from "./LibraryView";
import { OverlaysProvider, useOverlays } from "./overlays";
import { useOpenLibrary, useServices, useWorkspace } from "./services";
import { EDITOR_SIDEBAR } from "./Sidebar";
import { Viewed } from "./Viewed";

export function App() {
  return (
    <OverlaysProvider>
      <Shown />
    </OverlaysProvider>
  );
}

/** The library of a view link while the address names one, and the open library otherwise. */
function Shown() {
  const link = useLink();
  return (
    <>
      <FollowLink link={link} />
      {link?.kind === "view" ? (
        // A new key asks again for the library of another link.
        <Viewed key={link.token} token={link.token} />
      ) : (
        <Library />
      )}
    </>
  );
}

/** Does what a link asks for once: joins a share, or adds the example library. */
function FollowLink({ link }: { link: AppLink | null }) {
  const { workspace } = useServices();
  const { confirm, toast } = useOverlays();

  useEffect(() => {
    /** Asks before it joins: a link must not connect a library to strangers by itself. */
    const join = async (ticket: ShareTicketDTO) => {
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

    /** The example joins no share, so each visitor changes only their own copy. */
    const addExample = () => {
      workspace.addExample().catch((error: unknown) => {
        console.error(error);
        toast("The example library did not load.");
      });
    };

    // In development React runs this effect twice. The first run clears the address, so the second finds no link.
    const pending = link && currentLink();
    if (pending?.kind === "join") {
      // The key leaves the address bar before anything can copy or log the URL.
      clearLink();
      void join(pending.ticket);
    } else if (pending?.kind === "demo") {
      // The address must not add the library again when the person reloads the page.
      clearLink();
      addExample();
    }
  }, [link, workspace, confirm, toast]);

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
  const { closeMenu, isModalOpen } = useOverlays();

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
      if (isModalOpen()) return;
      event.preventDefault();
      // An open menu holds the items as they were when it opened, so Redo would stay greyed out.
      closeMenu();
      if (key === "z" && !event.shiftKey) workspace.undo();
      else workspace.redo();
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [workspace, closeMenu, isModalOpen]);

  return null;
}
