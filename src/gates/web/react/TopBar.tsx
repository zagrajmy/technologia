import { createContext, use, useState, type ReactNode } from "react";

import { useCanvas } from "./canvas";
import { useIsMobile } from "./hooks/use-mobile";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { originName } from "./origin";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { SidebarTrigger } from "./ui/sidebar";
import { useSelectedNode, useView } from "./view";

/** The controls of the page, which stand at the end of the bar. */
export const BarContext = createContext<ReactNode>(null);

export const SIDE_PANEL_LABEL = "Labels and the selected node";

/**
 * The bar over the canvas: the name of what the canvas shows, the actions of
 * the canvas, then the controls of the page.
 */
export function TopBar({ children }: { children?: ReactNode }) {
  const { library } = useCanvas();
  const { view } = useView();
  const controls = use(BarContext);
  const isMobile = useIsMobile();

  const title =
    view?.kind === "category"
      ? library.categories[view.categoryId]?.name || "Untitled"
      : view
        ? "Pinned board"
        : library.meta.name;

  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
      {isMobile && <SidebarTrigger size="icon" />}
      <h1 className="min-w-0 truncate text-lg font-semibold md:mr-2">{title}</h1>
      {children}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {controls}
        {isMobile && <SidePanelButton />}
      </div>
    </header>
  );
}

/** Opens the side panel as a sheet, on a phone. */
function SidePanelButton() {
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
            <SheetTitle>{SIDE_PANEL_LABEL}</SheetTitle>
          </SheetHeader>
          <Legend />
          <NodePanel />
        </SheetContent>
      </Sheet>
    </>
  );
}
