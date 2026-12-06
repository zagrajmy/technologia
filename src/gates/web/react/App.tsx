import { useEffect, useMemo, useState } from "react";

import { useIsMobile } from "@/gates/web/react/hooks/use-mobile";

import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";

import "./ui.css";

import { Button } from "@/gates/web/react/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/gates/web/react/ui/sheet";
import { SidebarProvider, SidebarTrigger } from "@/gates/web/react/ui/sidebar";

import type { Id } from "../../../pacts";

import { Canvas } from "./Canvas";
import { parseFlowId } from "./flowid";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { OverlaysProvider, useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { parseShareHash } from "./sharelink";
import { Sidebar } from "./Sidebar";
import { ViewContext, type View, type ViewState } from "./view";

export function App() {
  return (
    <OverlaysProvider>
      <JoinFromLink />
      <Library />
    </OverlaysProvider>
  );
}

/** Asks before it joins: a link must not connect a library to strangers by itself. */
function JoinFromLink() {
  const { workspace } = useServices();
  const { confirm } = useOverlays();

  useEffect(() => {
    const joinFromHash = async () => {
      const ticket = parseShareHash(location.hash);
      if (!ticket) return;
      // The key leaves the address bar before anything can copy or log the URL.
      history.replaceState(null, "", location.pathname + location.search);
      const known = workspace.state().libraries.find((ref) => ref.id === ticket.lib);
      const agreed = await confirm(
        known
          ? {
              title: `Share “${known.name}” through this link?`,
              body: "The link points to a library that is already on this device. Everyone who has the link will see it and can change it.",
              action: "Share",
            }
          : {
              title: "Open the shared library?",
              body: "It is saved on this device next to your own libraries. Everyone who has the link can change it.",
              action: "Open",
            },
      );
      if (agreed) workspace.join(ticket);
    };
    void joinFromHash();
    const onHashChange = () => void joinFromHash();
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, [workspace, confirm]);

  return null;
}

function Library() {
  const { currentId } = useWorkspace();
  // A new key drops the view of the library that was open before.
  return <LibraryView key={currentId} />;
}

function LibraryView() {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { rename } = useOverlays();
  const [chosen, setChosen] = useState<View | null>(null);
  const [nextLabel, setNextLabel] = useState<Id | null>(null);
  const [selected, select] = useState<string | null>(null);

  const view = useMemo<View | null>(() => {
    if (chosen?.kind === "board") return chosen;
    if (chosen && chosen.categoryId in library.categories) return chosen;
    const first = Object.keys(library.categories)[0];
    return first === undefined ? null : { kind: "category", categoryId: first };
  }, [chosen, library.categories]);

  const state = useMemo<ViewState>(
    () => ({
      view,
      show: (next) => {
        setChosen(next);
        select(null);
      },
      nextLabel: nextLabel !== null && nextLabel in library.labels ? nextLabel : null,
      setNextLabel,
      selected,
      select,
      newCategory: () => {
        const categoryId = service.addCategory("New category");
        setChosen({ kind: "category", categoryId });
        rename(`category:${categoryId}`);
      },
    }),
    [view, nextLabel, selected, library.labels, service, rename],
  );

  const [panelOpen, setPanelOpen] = useState(false);
  const title =
    view?.kind === "category"
      ? library.categories[view.categoryId]?.name || "Untitled"
      : view
        ? "Pinned board"
        : library.meta.name;
  const [selectedCategory, selectedNode] = selected === null ? ["", ""] : parseFlowId(selected);
  const selectedName = library.categories[selectedCategory]?.nodes[selectedNode]?.name;

  return (
    <ViewContext value={state}>
      <SidebarProvider className="h-svh">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 border-b bg-card p-2 md:hidden">
            <SidebarTrigger size="icon" />
            <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
            <Button
              variant="outline"
              className="max-w-[45%]"
              aria-haspopup="dialog"
              onClick={() => setPanelOpen(true)}
            >
              <span className="truncate">{selectedName ?? "Labels"}</span>
            </Button>
          </header>
          {view ? (
            <Canvas key={view.kind === "board" ? "board" : view.categoryId} view={view} />
          ) : (
            <main className="blank">
              <h2>Nothing here yet</h2>
              <p>A category is one canvas. Each group of linked nodes on it is a tree.</p>
              <button type="button" className="primary" onClick={state.newCategory}>
                New category
              </button>
            </main>
          )}
        </div>
        <SidePanel open={panelOpen} onOpenChange={setPanelOpen} />
      </SidebarProvider>
    </ViewContext>
  );
}

const SIDE_PANEL_LABEL = "Labels and the selected node";

/** A column next to the canvas. On a phone, a sheet that the header button opens. */
function SidePanel(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const isMobile = useIsMobile();

  if (!isMobile) {
    return (
      <aside className="side" aria-label={SIDE_PANEL_LABEL}>
        <Legend />
        <NodePanel />
      </aside>
    );
  }
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="bottom" className="max-h-[80svh] gap-5 overflow-y-auto p-4 text-base">
        <SheetHeader className="sr-only">
          <SheetTitle>{SIDE_PANEL_LABEL}</SheetTitle>
        </SheetHeader>
        <Legend />
        <NodePanel />
      </SheetContent>
    </Sheet>
  );
}
