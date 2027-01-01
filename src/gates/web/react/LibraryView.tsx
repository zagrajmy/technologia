import { useCallback, useMemo, useState, type ReactNode } from "react";

import type { Id } from "../../../pacts/common";
import type { NodeRefDTO } from "../../../pacts/library";
import type { FlowItem } from "./flowid";

import { useNewCategory } from "./actions";
import { Board } from "./Board";
import { CanvasContext, type CanvasState } from "./canvas";
import { CategoryEditor, ViewedCategory } from "./CategoryEditor";
import { CommandsProvider } from "./CommandMenu";
import { useIsMobile } from "./hooks/use-mobile";
import { Sidebar, type SidebarParts } from "./Sidebar";
import { SidePanel } from "./SidePanel";
import { TopBar } from "./TopBar";
import { Button } from "./ui/button";
import { SidebarProvider } from "./ui/sidebar";
import { ViewContext, type View, type ViewState } from "./view";

/**
 * The page of one library: the sidebar, the bar over the canvas, the canvas,
 * the side panel and the search. On a canvas that is not editable the page shows
 * no control that changes the library.
 */
export function LibraryView({
  canvas,
  sidebar,
  bar,
}: {
  canvas: CanvasState;
  sidebar: SidebarParts;
  /** The controls at the end of the bar over the canvas. */
  bar: ReactNode;
}) {
  const { library, editable } = canvas;
  const [chosen, setChosen] = useState<View | null>(null);
  const [nextLabel, setNextLabel] = useState<Id | null>(null);
  const [selectedItem, select] = useState<FlowItem | null>(null);
  const isMobile = useIsMobile();
  const [focus, setFocus] = useState<NodeRefDTO | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  const view = useMemo<View | null>(() => {
    if (chosen?.kind === "board") return chosen;
    if (chosen && chosen.categoryId in library.categories) return chosen;
    const first = Object.keys(library.categories)[0];
    return first === undefined ? null : { kind: "category", categoryId: first };
  }, [chosen, library.categories]);

  const selected = selectedItem?.kind === "node" ? selectedItem : null;

  const navigate = useCallback((next: View, node: NodeRefDTO | null) => {
    setChosen(next);
    select(node && { kind: "node", ...node });
    setFocus(node);
  }, []);

  const state = useMemo<ViewState>(
    () => ({
      view,
      show: (next) => navigate(next, null),
      nextLabel: nextLabel !== null && nextLabel in library.labels ? nextLabel : null,
      setNextLabel,
      selectedItem,
      selected,
      select,
      jump: ({ categoryId, nodeId }) =>
        navigate({ kind: "category", categoryId }, { categoryId, nodeId }),
      focus,
      actionsSlot,
    }),
    [view, navigate, nextLabel, selectedItem, selected, focus, actionsSlot, library.labels],
  );
  return (
    <ViewContext value={state}>
      <CanvasContext value={canvas}>
        <CommandsProvider>
          <SidebarProvider className="h-svh">
            <Sidebar {...sidebar} />
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar actionsRef={setActionsSlot} controls={bar} />
              {view ? (
                view.kind === "board" ? (
                  <Board />
                ) : editable ? (
                  <CategoryEditor key={view.categoryId} categoryId={view.categoryId} />
                ) : (
                  <ViewedCategory key={view.categoryId} categoryId={view.categoryId} />
                )
              ) : (
                <main className="blank">
                  <h2>Nothing here yet</h2>
                  {editable ? (
                    <>
                      <p>
                        A category is one canvas. Each group of nodes that lines join is a tree.
                      </p>
                      <NewCategoryButton />
                    </>
                  ) : (
                    <p>This library has no category.</p>
                  )}
                </main>
              )}
            </div>
            {!isMobile && <SidePanel />}
          </SidebarProvider>
        </CommandsProvider>
      </CanvasContext>
    </ViewContext>
  );
}

/** The button of a library with no category. Only an editable page shows it. */
function NewCategoryButton() {
  const newCategory = useNewCategory();
  return <Button onClick={newCategory}>New category</Button>;
}
