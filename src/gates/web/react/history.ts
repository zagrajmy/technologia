import { useRef, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { type FieldHistoryProtocol } from "../../../pacts/workspace";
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
  const session = useRef<{ field: Element; history: FieldHistoryProtocol } | null>(null);
  return {
    onFocus: ({ currentTarget }: FocusEvent) => {
      // A field takes the focus again when its window does, and its session goes on.
      // The element is compared because a field that leaves the page sends no blur to React.
      if (session.current?.field === currentTarget) return;
      session.current = { field: currentTarget, history: workspace.fieldHistory() };
    },
    onBlur: ({ currentTarget }: FocusEvent) => {
      // A window that loses the focus leaves the field the active element.
      if (document.activeElement !== currentTarget) session.current = null;
    },
    onKeyDown: (event: ReactKeyboardEvent) => {
      const move = historyMove(event);
      if (!move) return;
      event.preventDefault();
      session.current?.history[move]();
    },
  };
}
