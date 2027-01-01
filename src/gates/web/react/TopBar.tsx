import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useCanvas } from "./canvas";
import { useIsMobile } from "./hooks/use-mobile";
import { PanelSheetButton } from "./Panels";
import { SidebarTrigger } from "./ui/sidebar";
import { useView } from "./view";

interface ActionsSlot {
  /** The place in the bar for the actions of the canvas. Null until the bar is on the page. */
  slot: HTMLElement | null;
  setSlot(slot: HTMLElement | null): void;
}

const ActionsSlotContext = createContext<ActionsSlot | null>(null);

function useActionsSlot(): ActionsSlot {
  const state = use(ActionsSlotContext);
  if (!state) throw new Error("BarActionsProvider is missing.");
  return state;
}

/** Lets a canvas put its actions in the bar. It stands above both. */
export function BarActionsProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const state = useMemo(() => ({ slot, setSlot }), [slot]);
  return <ActionsSlotContext value={state}>{children}</ActionsSlotContext>;
}

/** Shows its children in the bar, among the actions of the canvas. */
export function BarActions({ children }: { children: ReactNode }) {
  const { slot } = useActionsSlot();
  return slot && createPortal(children, slot);
}

/** The name of what the canvas shows. */
function useTitle(): string {
  const { library } = useCanvas();
  const { view } = useView();
  if (!view) return library.meta.name || "Untitled library";
  if (view.kind === "board") return "Pinned board";
  return library.categories[view.categoryId]?.name || "Untitled";
}

/**
 * The bar over the canvas: the name of what the canvas shows, the actions of
 * the canvas, then the controls of the page.
 */
export function TopBar({ controls }: { controls: ReactNode }) {
  const { setSlot } = useActionsSlot();
  const title = useTitle();
  const isMobile = useIsMobile();

  return (
    <header className="[anchor-name:--top-bar] flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
      {isMobile && <SidebarTrigger size="icon" />}
      {/* A long name asks for 6rem and grows into the space left on its row, so it moves no button to another row. */}
      <h1 className="max-w-fit min-w-0 grow basis-24 truncate text-lg font-semibold md:mr-2">
        {title}
      </h1>
      <div ref={setSlot} className="contents" />
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {controls}
        <PanelSheetButton />
      </div>
    </header>
  );
}
