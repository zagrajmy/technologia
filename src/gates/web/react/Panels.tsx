import { useState } from "react";

import { useCanvas } from "./canvas";
import { useIsMobile } from "./hooks/use-mobile";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { originName } from "./origin";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { useSelectedNode } from "./view";

const NODE_PANEL_WIDTH = 300;

/** How many pixels at the right edge of the canvas the panel of the selected node covers now. */
export function useCoveredWidth(): number {
  const isMobile = useIsMobile();
  const selection = useSelectedNode();
  return !isMobile && selection ? NODE_PANEL_WIDTH : 0;
}

/**
 * The labels and the panel of the selected node, over the canvas. They take no
 * room from the canvas, so a selection moves nothing on it. A phone shows both
 * in the sheet of `PanelSheetButton` instead.
 */
export function CanvasPanels() {
  const isMobile = useIsMobile();
  const selection = useSelectedNode();
  if (isMobile) return null;
  return (
    <div className="canvas-panels">
      <div className="legend-area">
        <div className="legend-card">
          <Legend />
        </div>
      </div>
      {selection && (
        <div className="side" style={{ width: NODE_PANEL_WIDTH }}>
          <NodePanel selection={selection} />
        </div>
      )}
    </div>
  );
}

/** Opens the labels and the selected node as a sheet, on a phone. */
export function PanelSheetButton() {
  const { service } = useCanvas();
  const isMobile = useIsMobile();
  const selection = useSelectedNode();
  const [open, setOpen] = useState(false);
  if (!isMobile) return null;
  return (
    <>
      <Button
        variant="outline"
        className="w-28"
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
            <SheetTitle>Labels and the selected node</SheetTitle>
          </SheetHeader>
          <Legend />
          {selection ? (
            <NodePanel selection={selection} />
          ) : (
            <p className="side-hint">Click a node to see its details.</p>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
