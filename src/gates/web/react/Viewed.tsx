import { useEffect, useRef, useState } from "react";

import type { CanvasState } from "./canvas";

import { RefusalError, type LibraryCopyDTO } from "../../../pacts";
import { LibraryView } from "./LibraryView";
import { useOverlays } from "./overlays";
import { useServices } from "./services";
import { Button } from "./ui/button";

/** Where the answer of the save service stands. A refusal carries its message. */
type Step =
  | "asking"
  | "missing"
  | { refused: string }
  | { copy: LibraryCopyDTO; canvas: CanvasState };

/**
 * The page of a view link: the saved library as the app shows a library, with
 * no control that changes it. The one action copies the library to this device.
 */
export function Viewed({ token, leave }: { token: string; leave: () => void }) {
  const services = useServices();
  const { close, toast } = useOverlays();
  const mounted = useRef(false);
  const [step, setStep] = useState<Step>("asking");
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    // A panel of the app that was open must not stay above the page.
    close();
    let current = true;
    services.workspace.view(token).then(
      (copy) => {
        if (!current) return;
        setStep(
          copy ? { copy, canvas: { ...services.readOnly(copy), editable: false } } : "missing",
        );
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

  if (step === "asking") {
    return (
      <main className="blank h-svh">
        <p>Asking the save service…</p>
      </main>
    );
  }

  if (step === "missing" || "refused" in step) {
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

  const { copy, canvas } = step;
  return (
    <LibraryView
      canvas={canvas}
      action={
        <Button disabled={copying} onClick={() => copyToDevice(copy)}>
          Copy to my libraries
        </Button>
      }
    />
  );
}
