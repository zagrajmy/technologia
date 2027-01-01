import { createContext, use, type ReactNode } from "react";

import { useCanvas } from "./canvas";
import { useIsMobile } from "./hooks/use-mobile";
import { PanelSheetButton } from "./Panels";
import { SidebarTrigger } from "./ui/sidebar";
import { useView } from "./view";

/** The controls of the page, which stand at the end of the bar. */
export const BarContext = createContext<ReactNode>(null);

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
        <PanelSheetButton />
      </div>
    </header>
  );
}
