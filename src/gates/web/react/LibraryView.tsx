import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { InvalidFileError, type Id } from "../../../pacts";
import { Board } from "./Board";
import { CanvasContext, useCanvas, type CanvasState } from "./canvas";
import { CategoryEditor, CategoryReader } from "./CategoryEditor";
import { CommandMenu } from "./CommandMenu";
import { flowId } from "./flowid";
import { useIsMobile } from "./hooks/use-mobile";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { originName } from "./origin";
import { useOverlays } from "./overlays";
import { useServices } from "./services";
import { Sidebar, type SidebarParts } from "./Sidebar";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { SidebarProvider, SidebarTrigger } from "./ui/sidebar";
import { useSelectedNode, useView, ViewContext, type View, type ViewState } from "./view";

/**
 * The page of one library: the sidebar, the canvas, the side panel and the
 * search. On a canvas that is not editable the page shows no control that
 * changes the library.
 */
export function LibraryView({ canvas, sidebar }: { canvas: CanvasState; sidebar: SidebarParts }) {
  const { workspace } = useServices();
  const { library, service, editable } = canvas;
  const { rename, toast } = useOverlays();
  const [chosen, setChosen] = useState<View | null>(null);
  const [nextLabel, setNextLabel] = useState<Id | null>(null);
  const [selected, select] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      // The menu must not cover a question that waits for its answer.
      setCommandsOpen((open) => !open && !document.querySelector("dialog[open]"));
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!editable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      // A text field undoes its own typing, and a question that waits must not see the library change under it.
      const { target } = event;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable]")) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (key === "z" && !event.shiftKey) workspace.undo();
      else workspace.redo();
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [editable, workspace]);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      workspace.importFile(await file.text());
      toast(`Added the content of ${file.name}.`);
    } catch (error) {
      if (!(error instanceof InvalidFileError)) throw error;
      toast(error.message);
    }
  };

  const view = useMemo<View | null>(() => {
    if (chosen?.kind === "board") return chosen;
    if (chosen && chosen.categoryId in library.categories) return chosen;
    const first = Object.keys(library.categories)[0];
    return first === undefined ? null : { kind: "category", categoryId: first };
  }, [chosen, library.categories]);

  const navigate = useCallback((next: View, nodeId: string | null) => {
    setChosen(next);
    select(nodeId);
    setFocus(nodeId === null ? null : { id: nodeId });
  }, []);

  const state = useMemo<ViewState>(
    () => ({
      view,
      show: (next) => navigate(next, null),
      nextLabel: nextLabel !== null && nextLabel in library.labels ? nextLabel : null,
      setNextLabel,
      selected,
      select,
      jump: (categoryId, nodeId) =>
        navigate({ kind: "category", categoryId }, flowId(categoryId, nodeId)),
      focus,
      newCategory: () => {
        const categoryId = service.addCategory("New category");
        setChosen({ kind: "category", categoryId });
        rename({ kind: "category", id: categoryId });
      },
      commandsOpen,
      openCommands: () => setCommandsOpen(true),
      closeCommands: () => setCommandsOpen(false),
      importFile: () => fileInput.current?.click(),
    }),
    [view, navigate, nextLabel, selected, focus, commandsOpen, library.labels, service, rename],
  );
  return (
    <ViewContext value={state}>
      <CanvasContext value={canvas}>
        <SidebarProvider className="h-svh">
          <Sidebar {...sidebar} />
          <div className="flex min-w-0 flex-1 flex-col">
            <PhoneHeader />
            {view ? (
              view.kind === "board" ? (
                <Board />
              ) : editable ? (
                <CategoryEditor key={view.categoryId} categoryId={view.categoryId} />
              ) : (
                <CategoryReader key={view.categoryId} categoryId={view.categoryId} />
              )
            ) : (
              <main className="blank">
                <h2>Nothing here yet</h2>
                {editable ? (
                  <>
                    <p>A category is one canvas. Each group of linked nodes on it is a tree.</p>
                    <button type="button" className="primary" onClick={state.newCategory}>
                      New category
                    </button>
                  </>
                ) : (
                  <p>This library has no category.</p>
                )}
              </main>
            )}
          </div>
          {!isMobile && (
            <aside className="side" aria-label={SIDE_PANEL_LABEL}>
              <Legend />
              <NodePanel />
            </aside>
          )}
        </SidebarProvider>
        {/* The canvas shows the menu when there is one: it adds its own actions. */}
        {!view && commandsOpen && <CommandMenu />}
        {editable && (
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            aria-label="Import from a file"
            hidden
            onChange={(event) => {
              void importFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        )}
      </CanvasContext>
    </ViewContext>
  );
}

const SIDE_PANEL_LABEL = "Labels and the selected node";

/** The bar above the canvas on a phone. Its button opens the side panel as a sheet. */
function PhoneHeader() {
  const { library, service } = useCanvas();
  const { view } = useView();
  const selection = useSelectedNode();
  const isMobile = useIsMobile();
  const [panelOpen, setPanelOpen] = useState(false);
  if (!isMobile) return null;

  const title =
    view?.kind === "category"
      ? library.categories[view.categoryId]?.name || "Untitled"
      : view
        ? "Pinned board"
        : library.meta.name;

  return (
    <header className="flex items-center gap-2 border-b bg-card p-2">
      <SidebarTrigger size="icon" />
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
      <Button
        variant="outline"
        className="max-w-[45%]"
        aria-haspopup="dialog"
        onClick={() => setPanelOpen(true)}
      >
        <span className="truncate">
          {selection
            ? originName(service.origin(selection.categoryId, selection.nodeId))
            : "Labels"}
        </span>
      </Button>
      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="bottom" className="max-h-[80svh] gap-5 overflow-y-auto p-4 text-base">
          <SheetHeader className="sr-only">
            <SheetTitle>{SIDE_PANEL_LABEL}</SheetTitle>
          </SheetHeader>
          <Legend />
          <NodePanel />
        </SheetContent>
      </Sheet>
    </header>
  );
}
