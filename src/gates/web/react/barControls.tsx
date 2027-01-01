import type { ReactNode } from "react";

import { Redo2Icon, Undo2Icon } from "lucide-react";

import { appAddress } from "./address";
import { useCommands } from "./CommandMenu";
import { CopyLink } from "./CopyLink";
import { below, useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { buildShareLink } from "./sharelink";
import { Button } from "./ui/button";
import { OpenLibraryViewLink } from "./ViewLinkPanel";

/** The controls in the bar of the page that changes the open library. */
export const EDITOR_BAR = (
  <>
    <CommandsButton>Search and actions</CommandsButton>
    <HistoryButtons />
    <ShareButton />
  </>
);

/** Opens the menu that holds the search, and the actions of the page. */
export function CommandsButton({ children }: { children: ReactNode }) {
  const { openCommands } = useCommands();
  return (
    <Button
      variant="outline"
      className="w-56 max-w-full justify-between text-muted-foreground"
      onClick={openCommands}
    >
      {children}
      <kbd className="font-sans text-xs">Ctrl K</kbd>
    </Button>
  );
}

/** Undo and redo for the open library, for a screen with no keyboard. */
function HistoryButtons() {
  const { workspace } = useServices();
  const { history } = useWorkspace();
  return (
    <>
      <Button
        variant="outline"
        size="icon"
        aria-label="Undo"
        title="Undo"
        disabled={!history.undo}
        onClick={() => workspace.undo()}
      >
        <Undo2Icon aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label="Redo"
        title="Redo"
        disabled={!history.redo}
        onClick={() => workspace.redo()}
      >
        <Redo2Icon aria-hidden="true" />
      </Button>
    </>
  );
}

function ShareButton() {
  const { share } = useWorkspace();
  const { popover } = useOverlays();

  return (
    <Button
      variant={share ? "highlighter" : "outline"}
      onClick={(event) => popover(below(event.currentTarget), <SharePanel />)}
    >
      {share ? `Sharing with ${share.peers}` : "Share"}
    </Button>
  );
}

function SharePanel() {
  const { workspace } = useServices();
  const { share } = useWorkspace();

  if (!share) {
    return (
      <div className="panel">
        <h2>Work on this library together</h2>
        <p>
          You get an invite link. Everyone who opens it sees the whole library and can change it.
          The link works while you keep this page open.
        </p>
        <Button onClick={() => workspace.share()}>Make an invite link</Button>
        <OpenLibraryViewLink />
      </div>
    );
  }

  const link = buildShareLink(appAddress(), share.ticket);
  return (
    <div className="panel">
      <h2>
        {share.peers === 1 ? "1 other person is here" : `${share.peers} other people are here`}
      </h2>
      <CopyLink link={link} label="Invite link">
        <Button variant="outline" onClick={() => workspace.stopSharing()}>
          Stop sharing
        </Button>
      </CopyLink>
      <p>Each time you start sharing, you get a new invite link.</p>
      <OpenLibraryViewLink />
    </div>
  );
}
