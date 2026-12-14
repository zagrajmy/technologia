import { useEffect, useRef, useState, type ReactNode } from "react";

import type { SearchHitDTO } from "../../../pacts";
import type { MenuGroup } from "./overlays";

import { useServices, useWorkspace } from "./services";
import { useCategoryItems, useLibraryItems } from "./Sidebar";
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

function Marked({ text, hit }: { text: string; hit: SearchHitDTO }) {
  const end = hit.start + hit.length;
  return (
    <>
      {text.slice(0, hit.start)}
      <mark>{text.slice(hit.start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/**
 * Every action of the app, and a search through the categories and nodes of
 * the library. `canvas` gives the actions that only the canvas can do.
 */
export function CommandMenu({ canvas }: { canvas?: () => MenuGroup[] }) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { view, show, jump, newCategory, nextLabel, setNextLabel, closeCommands } = useView();
  const categoryItems = useCategoryItems();
  const libraryItems = useLibraryItems();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const open = view?.kind === "category" ? library.categories[view.categoryId] : undefined;
  const groups: MenuGroup[] = [
    ...(canvas?.() ?? []),
    ...(view?.kind === "category" && open
      ? [
          {
            title: `Category: ${open.name || "Untitled"}`,
            items: categoryItems(view.categoryId, open),
          },
        ]
      : []),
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
  const hitRow = (hit: SearchHitDTO): Row | null => {
    const category = library.categories[hit.categoryId];
    if (!category) return null;
    if (hit.nodeId === null) {
      return {
        key: hit.categoryId,
        text: <Marked text={category.name} hit={hit} />,
        run: () => show({ kind: "category", categoryId: hit.categoryId }),
      };
    }
    const { nodeId } = hit;
    const node = category.nodes[nodeId];
    if (!node) return null;
    const from = Math.max(0, hit.start - LEAD);
    return {
      key: `${hit.categoryId}/${nodeId}`,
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
                hit={{ ...hit, start: hit.start - from }}
              />
            </span>
          </>
        ),
      detail: category.name || "Untitled",
      run: () => jump(hit.categoryId, nodeId),
    };
  };
  const hitRows = (found: SearchHitDTO[]) => found.map(hitRow).filter((row) => row !== null);

  const sections: Section[] = [
    ...groups.map((group) => ({
      title: group.title,
      rows: group.items
        .filter((item) => item.label.toLowerCase().includes(wanted))
        .map((item) => ({
          key: item.label,
          text: item.label,
          checked: item.checked,
          danger: item.danger,
          run: item.onSelect,
        })),
    })),
    { title: "Categories", rows: hitRows(hits.filter((hit) => hit.nodeId === null)) },
    { title: "Nodes", rows: hitRows(hits.filter((hit) => hit.nodeId !== null)) },
  ].filter((section) => section.rows.length > 0);
  const rows = sections.flatMap((section) => section.rows);

  const run = (row: Row | undefined) => {
    if (!row) return;
    closeCommands();
    row.run();
  };

  let index = -1;
  return (
    <dialog
      ref={dialog}
      className="commands"
      aria-label="Search and actions"
      onCancel={closeCommands}
    >
      <input
        type="search"
        aria-label="Search the library, or name an action"
        placeholder="Search the library, or name an action"
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (delta !== 0 && rows.length > 0) {
            event.preventDefault();
            setActive((active + delta + rows.length) % rows.length);
          }
          if (event.key === "Enter") {
            event.preventDefault();
            run(rows[active]);
          }
        }}
      />
      <p className="visually-hidden" aria-live="polite">
        {rows.length === 1 ? "1 result" : `${rows.length} results`}
      </p>
      <div className="command-list">
        {sections.map((section) => (
          <section key={section.title} aria-label={section.title}>
            <p className="command-title" aria-hidden="true">
              {section.title}
            </p>
            {section.rows.map((row) => {
              index += 1;
              const current = index === active;
              return (
                <button
                  key={row.key}
                  // The arrow keys can move the active row out of sight.
                  ref={
                    current ? (element) => element?.scrollIntoView({ block: "nearest" }) : undefined
                  }
                  type="button"
                  aria-current={current || undefined}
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
        {rows.length === 0 && <p className="command-empty">Nothing matches “{query.trim()}”.</p>}
      </div>
    </dialog>
  );
}
