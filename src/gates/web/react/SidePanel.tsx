import { useState } from "react";

import { useCanvas } from "./canvas";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { originName } from "./origin";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { useSelectedNode } from "./view";

const LABEL = "Labels and the selected node";

function Content() {
  return (
    <>
      <Legend />
      <NodePanel />
    </>
  );
}

/** The side panel next to the canvas, on a wide screen. */
export function SidePanel() {
  return (
    <aside className="side" aria-label={LABEL}>
      <Content />
    </aside>
  );
}

/** Opens the side panel as a sheet, on a phone. */
export function SidePanelButton() {
  const { service } = useCanvas();
  const selection = useSelectedNode();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        className="max-w-40"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="truncate">
          {selection
            ? originName(service.origin(selection.categoryId, selection.nodeId))
            : "Labels"}
        </span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[80svh] gap-6 overflow-y-auto p-4 text-base">
          <SheetHeader className="sr-only">
            <SheetTitle>{LABEL}</SheetTitle>
          </SheetHeader>
          <Content />
        </SheetContent>
      </Sheet>
    </>
  );
}
