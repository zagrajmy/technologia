import { useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { useServices } from "./services";

/** What a key press asks of the history: Ctrl+Z undoes, and Ctrl+Y or Ctrl+Shift+Z redoes. */
export function historyMove(event: KeyboardEvent | ReactKeyboardEvent): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  // A layout without Latin letters, such as Cyrillic, types another character: the physical key names the letter then.
  const typed = event.key.toLowerCase();
  const key = /^[a-z]$/.test(typed) ? typed : event.code.replace(/^Key/, "").toLowerCase();
  if (key !== "z" && key !== "y") return null;
  return key === "z" && !event.shiftKey ? "undo" : "redo";
}

/**
 * The handlers of a field that writes to the library on each keystroke. The
 * undo of the browser would reach the library as new typing, and so as new
 * steps. The shortcuts move through the history of the library instead, among
 * the steps made since the field took the focus.
 */
export function useFieldHistory() {
  const { workspace } = useServices();
  const start = useRef(0);
  const undone = useRef(0);
  return {
    onFocus: () => {
      start.current = workspace.step();
      undone.current = 0;
    },
    onKeyDown: (event: ReactKeyboardEvent) => {
      const move = historyMove(event);
      if (!move) return;
      event.preventDefault();
      if (move === "undo") {
        if (workspace.undoSince(start.current)) undone.current += 1;
      } else if (undone.current > 0) {
        undone.current -= 1;
        workspace.redo();
      }
    },
  };
}
