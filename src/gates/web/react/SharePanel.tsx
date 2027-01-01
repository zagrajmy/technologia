import { appAddress } from "./address";
import { CopyLink } from "./CopyLink";
import { below, useOverlays } from "./overlays";
import { useLogin, useServices, useWorkspace } from "./services";
import { buildShareLink } from "./sharelink";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./ui/tabs";
import { OpenLibraryViewLink } from "./ViewLinkPanel";

/** Opens the share panel, and tells how many people share the open library. */
export function ShareButton() {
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

/** The two ways to share, one tab each. With no save service the panel has no view link and no tabs. */
function SharePanel() {
  if (useLogin() === null) {
    return (
      <div className="panel">
        <ShareTogether />
      </div>
    );
  }

  return (
    <Tabs className="panel" defaultValue="together">
      <TabsList aria-label="Ways to share">
        <TabsTab value="together">Edit together</TabsTab>
        <TabsTab value="view">View link</TabsTab>
      </TabsList>
      <TabsPanel value="together">
        <ShareTogether />
      </TabsPanel>
      <TabsPanel value="view">
        <OpenLibraryViewLink />
      </TabsPanel>
    </Tabs>
  );
}

function ShareTogether() {
  const { workspace } = useServices();
  const { share } = useWorkspace();

  if (!share) {
    return (
      <>
        <h2>Work on this library together</h2>
        <p>
          You get an invite link. Everyone who opens it sees the whole library and can change it.
          The link works while you keep this page open.
        </p>
        <Button onClick={() => workspace.share()}>Make an invite link</Button>
      </>
    );
  }

  const link = buildShareLink(appAddress(), share.ticket);
  return (
    <>
      <h2>
        {share.peers === 1 ? "1 other person is here" : `${share.peers} other people are here`}
      </h2>
      <CopyLink link={link} label="Invite link">
        <Button variant="outline" onClick={() => workspace.stopSharing()}>
          Stop sharing
        </Button>
      </CopyLink>
      <p>Each time you start sharing, you get a new invite link.</p>
    </>
  );
}
