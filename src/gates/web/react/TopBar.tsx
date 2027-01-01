import type { ReactNode, Ref } from "react";

import { useCanvas } from "./canvas";
import { useIsMobile } from "./hooks/use-mobile";
import { SidePanelButton } from "./SidePanel";
import { SidebarTrigger } from "./ui/sidebar";
import { useView } from "./view";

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
export function TopBar({
  actionsRef,
  controls,
}: {
  /** Gets the element that the canvas puts its actions in. */
  actionsRef: Ref<HTMLDivElement>;
  controls: ReactNode;
}) {
  const title = useTitle();
  const isMobile = useIsMobile();

  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
      {isMobile && <SidebarTrigger size="icon" />}
      {/* A long name asks for 6rem and grows into the space left on its row, so it moves no button to another row. */}
      <h1 className="max-w-fit min-w-0 grow basis-24 truncate text-lg font-semibold md:mr-2">
        {title}
      </h1>
      <div ref={actionsRef} className="contents" />
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {controls}
        {isMobile && <SidePanelButton />}
      </div>
    </header>
  );
}
