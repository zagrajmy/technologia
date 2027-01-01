import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import type { CanvasState } from "./canvas";
import type { ViewLink } from "./sharelink";

import { RefusalError } from "../../../pacts/common";
import { type LibraryCopyDTO, type ViewedLibraryProtocol } from "../../../pacts/saved";
import { clearLink } from "./address";
import { LibraryView } from "./LibraryView";
import { besideSidebar, useOverlays } from "./overlays";
import { useServices } from "./services";
import { CategoryRow, CommandsButton } from "./Sidebar";
import { ViewedThemePanel } from "./ThemePanel";
import { Button } from "./ui/button";

/** Where the answer of the save service stands. */
type Step =
  | { kind: "asking" }
  | { kind: "missing" }
  | { kind: "refused"; message: string }
  | { kind: "loaded"; viewed: ViewedLibraryProtocol; curator: string | null };

/**
 * The page of a view link: the saved library as the app shows a library, with
 * no control that changes its content. A person can move the nodes and the
 * texts and change the theme, and the page keeps none of it. The one action
 * that keeps something copies the library, as the page shows it, to this device.
 */
export function Viewed({ link }: { link: ViewLink }) {
  const services = useServices();
  const { close, toast } = useOverlays();
  const mounted = useRef(false);
  const [step, setStep] = useState<Step>({ kind: "asking" });
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    // A panel that another page opened must not stay above this one, nor a panel of this page above the next.
    close();
    let current = true;
    const asked =
      link.kind === "viewLink"
        ? services.workspace.loadViewed(link.token)
        : services.workspace.loadNamed(link.nickname, link.name);
    asked.then(
      (copy) => {
        if (!current) return;
        setStep(
          copy
            ? { kind: "loaded", viewed: services.viewed(copy), curator: copy.curator }
            : { kind: "missing" },
        );
      },
      (error: unknown) => {
        if (!current) return;
        if (!(error instanceof RefusalError)) console.error(error);
        setStep({
          kind: "refused",
          message:
            error instanceof RefusalError ? error.message : "The save service did not answer.",
        });
      },
    );
    return () => {
      current = false;
      close();
    };
  }, [services, link, close]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const copyToDevice = async (copy: LibraryCopyDTO) => {
    setCopying(true);
    try {
      await services.workspace.addCopy(copy);
    } catch (error) {
      console.error(error);
      if (mounted.current) {
        setCopying(false);
        toast("The library was not copied to this device.");
      }
      return;
    }
    // The person may have opened another view link while the copy ran. This page is gone then.
    if (mounted.current) clearLink();
  };

  switch (step.kind) {
    case "asking":
      return (
        <main className="blank h-svh">
          <p>Asking the save service…</p>
        </main>
      );
    case "missing":
      return (
        <main className="blank h-svh">
          <h2>Nothing is here</h2>
          <p>
            No library has this view link. Its owner turned the link off, or the address is wrong.
          </p>
        </main>
      );
    case "refused":
      return (
        <main className="blank h-svh">
          <h2>The library did not load</h2>
          <p>{step.message}</p>
        </main>
      );
    case "loaded": {
      const { viewed, curator } = step;
      return (
        <ViewedLibrary
          viewed={viewed}
          curator={curator}
          footer={
            <Button disabled={copying} onClick={() => copyToDevice(viewed.copy())}>
              Copy to my libraries
            </Button>
          }
        />
      );
    }
  }
}

/** The library of the link, shown again after each move and each change of the theme. */
function ViewedLibrary({
  viewed,
  curator,
  footer,
}: {
  viewed: ViewedLibraryProtocol;
  /** The nickname of the owner. Null while the owner has none. */
  curator: string | null;
  footer: ReactNode;
}) {
  const { popover } = useOverlays();
  const library = useSyncExternalStore(viewed.subscribe, viewed.read);
  const canvas = useMemo<CanvasState>(
    () => ({ library, service: viewed.service, editable: false }),
    [library, viewed],
  );
  return (
    <LibraryView
      canvas={canvas}
      sidebar={{
        header: (
          <>
            <p className="truncate px-2">{library.meta.name || "Untitled library"}</p>
            {curator !== null && (
              <p className="truncate px-2 text-sm text-muted-foreground">Curated by {curator}</p>
            )}
            <CommandsButton>Search</CommandsButton>
            <Button
              variant="outline"
              className="justify-start"
              aria-haspopup="dialog"
              onClick={() => popover(besideSidebar(), <ViewedThemePanel viewed={viewed} />)}
            >
              Theme…
            </Button>
          </>
        ),
        Row: CategoryRow,
        footer,
      }}
    />
  );
}
