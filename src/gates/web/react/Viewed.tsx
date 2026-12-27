import { useEffect, useMemo, useState } from "react";

import { RefusalError } from "../../../pacts";
import { Board } from "./Board";
import { flowId } from "./flowid";
import { useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { Button } from "./ui/button";
import { ViewContext, type ViewState } from "./view";

/** Where the answer of the save service stands. A refusal carries its message. */
type Step = "asking" | "found" | "missing" | { refused: string };

const nothing = () => {};

/**
 * The page of a view link: the board of the saved library and nothing of the
 * app around it. The one action copies the library to this device.
 */
export function Viewed({ token, leave }: { token: string; leave: () => void }) {
  const { workspace } = useServices();
  const { library, view } = useWorkspace();
  const { close } = useOverlays();
  const [step, setStep] = useState<Step>("asking");
  const [selected, select] = useState<string | null>(null);

  useEffect(() => {
    // A panel of the app that was open must not stay above the page.
    close();
    let current = true;
    workspace.view(token).then(
      (found) => {
        if (current) setStep(found ? "found" : "missing");
      },
      (error: unknown) => {
        if (!current) return;
        if (!(error instanceof RefusalError)) console.error(error);
        setStep({
          refused:
            error instanceof RefusalError ? error.message : "The save service did not answer.",
        });
      },
    );
    return () => {
      current = false;
      workspace.closeView();
    };
  }, [workspace, token, close]);

  const state = useMemo<ViewState>(
    () => ({
      view: { kind: "board" },
      show: nothing,
      nextLabel: null,
      setNextLabel: nothing,
      selected,
      select,
      jump: (categoryId, nodeId) => select(flowId(categoryId, nodeId)),
      focus: null,
      newCategory: nothing,
      commandsOpen: false,
      openCommands: nothing,
      closeCommands: nothing,
      importFile: nothing,
    }),
    [selected],
  );

  if (step === "missing" || typeof step === "object") {
    return (
      <main className="blank h-svh">
        <h2>{step === "missing" ? "Nothing is here" : "The library did not load"}</h2>
        <p>
          {step === "missing"
            ? "No library has this view link. Its owner turned the link off, or the address is wrong."
            : step.refused}
        </p>
      </main>
    );
  }

  // The view ends before the address changes, and the open library must not show as the viewed one.
  if (step === "asking" || view?.token !== token) {
    return (
      <main className="blank h-svh">
        <p>Asking the save service…</p>
      </main>
    );
  }

  return (
    <ViewContext value={state}>
      <div className="flex h-svh flex-col">
        <header className="flex items-center gap-3 border-b bg-card p-2">
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">
            {library.meta.name || "Untitled library"}
          </h1>
          <Button
            onClick={async () => {
              await workspace.copyViewed();
              leave();
            }}
          >
            Copy to my libraries
          </Button>
        </header>
        <Board />
      </div>
    </ViewContext>
  );
}
