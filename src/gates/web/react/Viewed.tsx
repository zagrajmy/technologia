import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import type { CanvasState } from "./canvas";

import { RefusalError } from "../../../pacts/library";
import { type LibraryCopyDTO } from "../../../pacts/saved";
import { type ReadOnlyLibraryProtocol } from "../../../pacts/services";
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
  | { kind: "loaded"; viewed: ReadOnlyLibraryProtocol };

/**
 * The page of a view link: the saved library as the app shows a library, with
 * no control that changes its content. A person can move the nodes and the
 * texts and change the theme, and the page keeps none of it. The one action
 * that keeps something copies the library, as the page shows it, to this device.
 */
export function Viewed({ token, leave }: { token: string; leave: () => void }) {
  const services = useServices();
  const { close, toast } = useOverlays();
  const mounted = useRef(false);
  const [step, setStep] = useState<Step>({ kind: "asking" });
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    // A panel of the app that was open must not stay above the page.
    close();
    let current = true;
    services.workspace.view(token).then(
      (copy) => {
        if (!current) return;
        setStep(copy ? { kind: "loaded", viewed: services.readOnly(copy) } : { kind: "missing" });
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
    };
  }, [services, token, close]);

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
    if (mounted.current) leave();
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
      const { viewed } = step;
      return (
        <ViewedLibrary
          viewed={viewed}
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
function ViewedLibrary({ viewed, footer }: { viewed: ReadOnlyLibraryProtocol; footer: ReactNode }) {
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
