import { Redo2Icon, SearchIcon, Undo2Icon } from "lucide-react";

import { useCommands } from "./CommandMenu";
import { SaveState } from "./SaveOnline";
import { useServices, useWorkspace } from "./services";
import { ShareButton } from "./SharePanel";
import { Button } from "./ui/button";

/** The controls in the bar of the page that changes the open library. */
export const EDITOR_BAR = (
  <>
    <CommandsButton label="Search and actions" />
    <HistoryButtons />
    <SaveState />
    <ShareButton />
  </>
);

/** Opens the menu that holds the search, and the actions of the page. */
export function CommandsButton({ label }: { label: string }) {
  const { openCommands } = useCommands();
  // A phone has no room for the field and no keyboard for the shortcut.
  return (
    <Button
      variant="outline"
      className="max-md:size-8 max-md:px-0 md:w-56 md:max-w-full md:justify-between md:text-muted-foreground"
      aria-label={label}
      onClick={openCommands}
    >
      <SearchIcon aria-hidden="true" className="md:hidden" />
      <span className="max-md:hidden">{label}</span>
      <kbd className="font-sans text-xs max-md:hidden">Ctrl K</kbd>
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
