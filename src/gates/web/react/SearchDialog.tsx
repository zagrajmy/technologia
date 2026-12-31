import { bindPersistentLayer } from "@ui-sdk/core";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { LibraryDTO, MatchDTO, NodeHitDTO } from "../../../pacts/library";

import { useOverlays } from "./overlays";

export interface Row {
  key: string;
  text: ReactNode;
  /** Faint text at the end of the row. */
  detail?: string;
  checked?: boolean;
  danger?: boolean;
  run: () => void;
}

export interface Section {
  title: string;
  rows: Row[];
}

/** How much of a description stays before the match. */
const LEAD = 24;

export function Marked({ text, hit }: { text: string; hit: MatchDTO }) {
  const end = hit.start + hit.length;
  return (
    <>
      {text.slice(0, hit.start)}
      <mark>{text.slice(hit.start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** The row of a node that matches a search, with the match marked. Null when the node is gone. */
export function nodeRow(library: LibraryDTO, hit: NodeHitDTO, run: () => void): Row | null {
  const category = library.categories[hit.categoryId];
  const node = category?.nodes[hit.nodeId];
  if (!category || !node || "ref" in node) return null;
  const from = Math.max(0, hit.start - LEAD);
  return {
    key: `${hit.categoryId}/${hit.nodeId}`,
    text:
      hit.field === "name" ? (
        <Marked text={node.name} hit={hit} />
      ) : (
        <>
          {node.name || "Untitled"}
          <span className="command-excerpt">
            {from > 0 && "…"}
            <Marked
              text={node.description.slice(from)}
              hit={{ start: hit.start - from, length: hit.length }}
            />
          </span>
        </>
      ),
    detail: category.name || "Untitled",
    run,
  };
}

/**
 * A modal search box over a list of rows in sections. The arrow keys move
 * through the rows of every section, and Enter runs the active one.
 */
export function SearchDialog({
  label,
  prompt,
  initial = "",
  onClose,
  sections,
  empty,
}: {
  label: string;
  prompt: string;
  /** The text the search box starts with. */
  initial?: string;
  onClose(): void;
  /** The rows for the text in the search box. */
  sections(query: string): Section[];
  /** What the list says when no row matches the text in the search box. */
  empty(query: string): string;
}) {
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const { holdModal } = useOverlays();
  const list = useRef<HTMLDivElement>(null);

  // Closing before React removes the dialog lets the browser give focus back to the opener.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    // An open sheet makes the page inert. This keeps the dialog usable above it.
    const release = bindPersistentLayer(element);
    const letGo = holdModal();
    return () => {
      letGo();
      release();
      element.close();
    };
  }, [holdModal]);

  // The rows of all the sections in one list, for the keyboard. `start` places a section in it.
  const rows: Row[] = [];
  const shown = sections(query)
    .filter((section) => section.rows.length > 0)
    .map((section) => {
      const start = rows.length;
      rows.push(...section.rows);
      return Object.assign(section, { start });
    });
  // A peer's edit can shorten the list while the dialog is open.
  const current = Math.min(active, rows.length - 1);

  // The arrow keys can move the active row out of sight.
  useEffect(() => {
    list.current?.querySelectorAll(".command")[current]?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    row.run();
  };

  return (
    <dialog
      ref={dialog}
      // nokey: React Flow must not delete the selected node on Backspace in a row.
      className="commands nokey"
      aria-label={label}
      onCancel={onClose}
    >
      <input
        type="search"
        aria-label={prompt}
        placeholder={prompt}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          list.current?.scrollTo({ top: 0 });
        }}
        onKeyDown={(event) => {
          // Enter and the arrows belong to the input method while it composes a word.
          if (event.nativeEvent.isComposing) return;
          const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (delta !== 0 && rows.length > 0) {
            event.preventDefault();
            setActive((current + delta + rows.length) % rows.length);
          }
          if (event.key === "Enter") {
            event.preventDefault();
            run(rows[current]);
          }
        }}
      />
      <p className="visually-hidden" aria-live="polite">
        {rows.length === 1 ? "1 result" : `${rows.length} results`}
      </p>
      <div ref={list} className="command-list">
        {shown.map((section) => (
          <section key={section.title} aria-label={section.title}>
            <p className="command-title" aria-hidden="true">
              {section.title}
            </p>
            {section.rows.map((row, offset) => {
              const highlighted = section.start + offset === current;
              return (
                <button
                  key={row.key}
                  type="button"
                  aria-current={highlighted || undefined}
                  aria-pressed={row.checked}
                  className={row.danger ? "command danger" : "command"}
                  onClick={() => run(row)}
                >
                  <span className="check" aria-hidden="true">
                    {row.checked ? "✓" : ""}
                  </span>
                  <span className="command-text">{row.text}</span>
                  {row.detail && <span className="command-detail">{row.detail}</span>}
                </button>
              );
            })}
          </section>
        ))}
        {rows.length === 0 && <p className="command-empty">{empty(query)}</p>}
      </div>
    </dialog>
  );
}
