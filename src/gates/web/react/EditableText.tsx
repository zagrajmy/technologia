import { useEffect, useRef, type ReactNode } from "react";

import { sameRenameKey, useOverlays, type RenameKey } from "./overlays";

interface EditableTextProps {
  /** Names this text among all texts that can be renamed. */
  editKey: RenameKey;
  value: string;
  placeholder: string;
  label: string;
  className?: string;
  /** Shown in place of the plain text while no rename is in progress. */
  idle?: ReactNode;
  onCommit: (value: string) => void;
}

/** About one second of frames. */
const FOCUS_TRIES = 60;

/** Text that turns into an input on double click, or when a menu asks for a rename. */
export function EditableText(props: EditableTextProps) {
  const { editKey, value, placeholder, label, className = "", idle, onCommit } = props;
  const { renaming, rename } = useOverlays();
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const editing = sameRenameKey(renaming, editKey);

  useEffect(() => {
    if (!editing) return;
    cancelled.current = false;
    let frame = 0;
    let triesLeft = FOCUS_TRIES;
    // React Flow hides a new node until it has measured it, and a hidden input takes no focus.
    // An input that still has no focus after the tries ends the rename: no blur would.
    const focus = () => {
      const field = input.current;
      if (!field) return;
      field.focus();
      if (document.activeElement === field) field.select();
      else if (triesLeft-- > 0) frame = requestAnimationFrame(focus);
      else rename(null);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, [editing, rename]);

  if (!editing) {
    return (
      idle ?? (
        <span
          className={`editable ${className}`}
          title="Double-click to rename"
          onDoubleClick={(event) => {
            event.stopPropagation();
            rename(editKey);
          }}
        >
          {value || placeholder}
        </span>
      )
    );
  }

  return (
    <input
      ref={input}
      // React Flow reads these classes: typing must not drag the node or pan the canvas.
      className={`editing nodrag nopan ${className}`}
      aria-label={label}
      defaultValue={value}
      onBlur={(event) => {
        const next = event.target.value.trim();
        if (!cancelled.current && next && next !== value) onCommit(next);
        rename(null);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") cancelled.current = true;
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}
