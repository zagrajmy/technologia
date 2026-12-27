import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "@fontsource/barlow-semi-condensed/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";

import "./ui.css";
import { InvalidFileError, type Id } from "../../../pacts";
import { Board } from "./Board";
import { CanvasContext, SelectionContext, type CanvasState } from "./canvas";
import { CategoryEditor } from "./CategoryEditor";
import { CommandMenu } from "./CommandMenu";
import { flowId } from "./flowid";
import { useIsMobile } from "./hooks/use-mobile";
import { Legend } from "./Legend";
import { NodePanel } from "./NodePanel";
import { originName } from "./origin";
import { OverlaysProvider, useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { parseShareHash, parseViewHash } from "./sharelink";
import { Sidebar } from "./Sidebar";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { SidebarProvider, SidebarTrigger } from "./ui/sidebar";
import { useSelectedNode, useView, ViewContext, type View, type ViewState } from "./view";
import { Viewed } from "./Viewed";

export function App() {
  return (
    <OverlaysProvider>
      <JoinFromLink />
      <Shown />
    </OverlaysProvider>
  );
}

/** The library of a view link while the address names one, and the open library otherwise. */
function Shown() {
  const [token, setToken] = useState(() => parseViewHash(location.hash));

  useEffect(() => {
    const onHashChange = () => setToken(parseViewHash(location.hash));
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);

  if (token === null) return <Library />;
  return (
    <Viewed
      // A new key asks again for the library of another link.
      key={token}
      token={token}
      leave={() => {
        history.replaceState(null, "", location.pathname + location.search);
        setToken(null);
      }}
    />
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
  const { library: service, workspace } = useServices();
  const { library } = useWorkspace();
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
  const canvas = useMemo<CanvasState>(
    () => ({ library, service, editable: true }),
    [library, service],
  );

  return (
    <ViewContext value={state}>
      <SelectionContext value={state}>
        <CanvasContext value={canvas}>
          <SidebarProvider className="h-svh">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
              <PhoneHeader />
              {view ? (
                view.kind === "board" ? (
                  <Board />
                ) : (
                  <CategoryEditor key={view.categoryId} categoryId={view.categoryId} />
                )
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
            {!isMobile && (
              <aside className="side" aria-label={SIDE_PANEL_LABEL}>
                <Legend />
                <NodePanel />
              </aside>
            )}
          </SidebarProvider>
          {/* The canvas shows the menu when there is one: it adds its own actions. */}
          {!view && commandsOpen && <CommandMenu />}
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
        </CanvasContext>
      </SelectionContext>
    </ViewContext>
  );
}

const SIDE_PANEL_LABEL = "Labels and the selected node";

/** The bar above the canvas on a phone. Its button opens the side panel as a sheet. */
function PhoneHeader() {
  const { library: service } = useServices();
  const { library } = useWorkspace();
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
