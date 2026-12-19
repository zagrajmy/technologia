import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { CategoryHitDTO, MatchDTO, NodeHitDTO, NodeRefDTO } from "../../../pacts";
import type { MenuGroup } from "./overlays";

import { useCategoryItems, useLibraryItems } from "./actions";
import { useServices, useWorkspace } from "./services";
import { useView } from "./view";

interface Row {
  key: string;
  text: ReactNode;
  /** Faint text at the end of the row. */
  detail?: string;
  checked?: boolean;
  danger?: boolean;
  run: () => void;
}

interface Section {
  title: string;
  rows: Row[];
}

/** How much of a description stays before the match. */
const LEAD = 24;

function Marked({ text, hit }: { text: string; hit: MatchDTO }) {
  const end = hit.start + hit.length;
  return (
    <>
      {text.slice(0, hit.start)}
      <mark>{text.slice(hit.start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** The search alone, to choose the original of a reference among the nodes of the other categories. */
interface Pick {
  onPick(original: NodeRefDTO): void;
  onClose(): void;
}

/**
 * Every action of the app, and a search through the categories and nodes of
 * the library. `canvas` gives the actions that only the canvas can do. With
 * `pick`, the menu holds only the nodes that a reference can point to.
 */
export function CommandMenu({ canvas, pick }: { canvas?: () => MenuGroup[]; pick?: Pick }) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { view, show, jump, newCategory, nextLabel, setNextLabel, closeCommands } = useView();
  const close = pick?.onClose ?? closeCommands;
  const prompt = pick
    ? "Search for the node to reference"
    : "Search the library, or name an action";
  const libraryItems = useLibraryItems();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Closing before React removes the dialog lets the browser give focus back to the opener.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const openId = view?.kind === "category" ? view.categoryId : "";
  // An imported category can have the id "", so the fallback id is not safe to look up.
  const open = view?.kind === "category" ? library.categories[openId] : undefined;
  const categoryItems = useCategoryItems(openId, open);
  const groups: MenuGroup[] = [
    ...(canvas?.() ?? []),
    ...(open ? [{ title: `Category: ${open.name || "Untitled"}`, items: categoryItems }] : []),
    {
      title: `Library: ${library.meta.name || "Untitled library"}`,
      items: [
        { label: "New category", onSelect: newCategory },
        { label: "Open the pinned board", onSelect: () => show({ kind: "board" }) },
        ...libraryItems,
      ],
    },
    {
      title: "Highlight the next steps",
      items: Object.entries(library.labels).map(([labelId, label]) => ({
        label: label.name,
        checked: nextLabel === labelId,
        onSelect: () => setNextLabel(nextLabel === labelId ? null : labelId),
      })),
    },
  ];

  const wanted = query.trim().toLowerCase();
  const hits = service.search(query);
  const categoryRow = (hit: CategoryHitDTO): Row | null => {
    const category = library.categories[hit.categoryId];
    if (!category) return null;
    return {
      key: hit.categoryId,
      text: <Marked text={category.name} hit={hit} />,
      run: () => show({ kind: "category", categoryId: hit.categoryId }),
    };
  };
  const nodeRow = (hit: NodeHitDTO): Row | null => {
    const category = library.categories[hit.categoryId];
    const node = category?.nodes[hit.nodeId];
    if (!category || !node) return null;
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
      run: () => (pick ? pick.onPick(hit) : jump(hit.categoryId, hit.nodeId)),
    };
  };

  const filled: Section[] = [
    ...(pick ? [] : groups).map((group) => ({
      title: group.title,
      rows: group.items
        .filter((item) => item.label.toLowerCase().includes(wanted))
        // Labels can share a name with each other or with an action.
        .map((item, position) => ({
          key: String(position),
          text: item.label,
          checked: item.checked,
          danger: item.danger,
          run: item.onSelect,
        })),
    })),
    {
      title: "Categories",
      rows: pick ? [] : hits.categories.map(categoryRow).filter((row) => row !== null),
    },
    {
      title: "Nodes",
      rows: hits.nodes
        .filter((hit) => !pick || hit.categoryId !== openId)
        .map(nodeRow)
        .filter((row) => row !== null),
    },
  ].filter((section) => section.rows.length > 0);
  // The rows of all the sections in one list, for the keyboard. `start` places a section in it.
  const rows: Row[] = [];
  const sections = filled.map((section) => {
    const start = rows.length;
    rows.push(...section.rows);
    return Object.assign(section, { start });
  });
  // A peer's edit can shorten the list while the menu is open.
  const current = Math.min(active, rows.length - 1);

  // The arrow keys can move the active row out of sight.
  useEffect(() => {
    list.current?.querySelectorAll(".command")[current]?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    close();
    row.run();
  };

  return (
    <dialog
      ref={dialog}
      // nokey: React Flow must not delete the selected node on Backspace in a row.
      className="commands nokey"
      aria-label={pick ? "Choose a node to reference" : "Search and actions"}
      onCancel={close}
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
        {sections.map((section) => (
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
        {rows.length === 0 && (
          <p className="command-empty">
            {pick && wanted === ""
              ? "Type the name of a node in another category."
              : `Nothing matches “${query.trim()}”.`}
          </p>
        )}
      </div>
    </dialog>
  );
}
