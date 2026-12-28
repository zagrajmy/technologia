import type { CategoryHitDTO } from "../../../pacts";
import type { MenuGroup } from "./overlays";

import { useCategoryItems, useLibraryItems } from "./actions";
import { useCanvas } from "./canvas";
import { Marked, nodeRow, SearchDialog, type Row, type Section } from "./SearchDialog";
import { useView } from "./view";

/**
 * Every action of the app, and a search through the categories and nodes of
 * the library. `canvas` gives the actions that only the canvas can do. A page
 * that is not editable keeps the search and the actions that change nothing.
 */
export function CommandMenu({ canvas }: { canvas?: () => MenuGroup[] }) {
  const { library, service, editable } = useCanvas();
  const { view, show, jump, newCategory, nextLabel, setNextLabel, closeCommands } = useView();
  const libraryItems = useLibraryItems();

  const openId = view?.kind === "category" ? view.categoryId : "";
  // An imported category can have the id "", so the fallback id is not safe to look up.
  const open = view?.kind === "category" ? library.categories[openId] : undefined;
  const categoryItems = useCategoryItems(openId, open);
  const openBoard = { label: "Open the pinned board", onSelect: () => show({ kind: "board" }) };
  const groups: MenuGroup[] = [
    ...(canvas?.() ?? []),
    ...(open && editable
      ? [{ title: `Category: ${open.name || "Untitled"}`, items: categoryItems }]
      : []),
    {
      title: `Library: ${library.meta.name || "Untitled library"}`,
      items: editable
        ? [{ label: "New category", onSelect: newCategory }, openBoard, ...libraryItems]
        : [openBoard],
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

  const categoryRow = (hit: CategoryHitDTO): Row | null => {
    const category = library.categories[hit.categoryId];
    if (!category) return null;
    return {
      key: hit.categoryId,
      text: <Marked text={category.name} hit={hit} />,
      run: () => show({ kind: "category", categoryId: hit.categoryId }),
    };
  };

  const sections = (query: string): Section[] => {
    const wanted = query.trim().toLowerCase();
    const hits = service.search(query);
    return [
      ...groups.map((group) => ({
        title: group.title,
        rows: group.items
          .filter((item) => item.label.toLowerCase().includes(wanted))
          // Labels can share a name with each other or with an action.
          .map((item, position) => ({
            key: String(position),
            text: item.label,
            checked: item.checked,
            danger: item.danger,
            disabled: item.disabled,
            run: item.onSelect,
          })),
      })),
      {
        title: "Categories",
        rows: hits.categories.map(categoryRow).filter((row) => row !== null),
      },
      {
        title: "Nodes",
        rows: hits.nodes
          .map((hit) => nodeRow(library, hit, () => jump(hit.categoryId, hit.nodeId)))
          .filter((row) => row !== null),
      },
    ];
  };

  return (
    <SearchDialog
      label={editable ? "Search and actions" : "Search"}
      prompt={editable ? "Search the library, or name an action" : "Search the library"}
      onClose={closeCommands}
      sections={sections}
      empty={(query) => `Nothing matches “${query.trim()}”.`}
    />
  );
}
