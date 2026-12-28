import type { CategoryHitDTO } from "../../../pacts";
import type { MenuGroup, MenuItem } from "./overlays";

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
  const groups = canvas?.() ?? [];
  return useCanvas().editable ? (
    <EditorCommands groups={groups} />
  ) : (
    <Commands name="Search" prompt="Search the library" groups={groups} />
  );
}

function EditorCommands({ groups }: { groups: MenuGroup[] }) {
  const { library } = useCanvas();
  const { view, newCategory } = useView();
  const libraryItems = useLibraryItems();

  const openId = view?.kind === "category" ? view.categoryId : "";
  // An imported category can have the id "", so the fallback id is not safe to look up.
  const open = view?.kind === "category" ? library.categories[openId] : undefined;
  const categoryItems = useCategoryItems(openId, open);
  return (
    <Commands
      name="Search and actions"
      prompt="Search the library, or name an action"
      groups={[
        ...groups,
        ...(open ? [{ title: `Category: ${open.name || "Untitled"}`, items: categoryItems }] : []),
      ]}
      beforeBoard={[{ label: "New category", onSelect: newCategory }]}
      afterBoard={libraryItems}
    />
  );
}

function Commands({
  name,
  prompt,
  groups: first,
  beforeBoard,
  afterBoard,
}: {
  /** What a screen reader calls the menu. */
  name: string;
  prompt: string;
  /** The groups before the group of the library. */
  groups: MenuGroup[];
  /** The actions of the library before "Open the pinned board". */
  beforeBoard?: MenuItem[];
  /** The actions of the library after "Open the pinned board". */
  afterBoard?: MenuItem[];
}) {
  const { library, service } = useCanvas();
  const { show, jump, nextLabel, setNextLabel, closeCommands } = useView();

  const openBoard = { label: "Open the pinned board", onSelect: () => show({ kind: "board" }) };
  const groups: MenuGroup[] = [
    ...first,
    {
      title: `Library: ${library.meta.name || "Untitled library"}`,
      items: [...(beforeBoard ?? []), openBoard, ...(afterBoard ?? [])],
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
      label={name}
      prompt={prompt}
      onClose={closeCommands}
      sections={sections}
      empty={(query) => `Nothing matches “${query.trim()}”.`}
    />
  );
}
