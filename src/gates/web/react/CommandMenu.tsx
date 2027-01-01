import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { CategoryHitDTO } from "../../../pacts/library";

import { useCategoryItems, useLibraryItems, useNewCategory } from "./actions";
import { useCanvas } from "./canvas";
import { useOverlays, type MenuGroup, type MenuItem } from "./overlays";
import { useSavedItems } from "./Saved";
import { Marked, nodeRow, SearchDialog, type Row, type Section } from "./SearchDialog";
import { useServices, useWorkspace } from "./services";
import { useView, type View } from "./view";

type Groups = () => MenuGroup[];

interface CommandsState {
  /** True while the command menu is open. */
  commandsOpen: boolean;
  openCommands(): void;
  closeCommands(): void;
}

const CommandsContext = createContext<CommandsState | null>(null);

/** Puts the actions of a screen in the menu. The result takes them out. */
type HandOver = (groups: Groups) => () => void;

const HandOverContext = createContext<HandOver | null>(null);

export function useCommands(): CommandsState {
  const state = use(CommandsContext);
  if (!state) throw new Error("CommandsProvider is missing.");
  return state;
}

/** Puts the actions that only this screen has in the command menu, while the menu is open. */
export function useScreenCommands(groups: Groups) {
  const { commandsOpen } = useCommands();
  const handOver = use(HandOverContext);
  if (!handOver) throw new Error("CommandsProvider is missing.");
  // No dependency list: the actions read the library and the selection of each draw.
  // The layout effect puts the actions in the menu before its first paint.
  useLayoutEffect(() => (commandsOpen ? handOver(groups) : undefined));
}

/**
 * Shows the command menu over its children, on Ctrl/Cmd+K or on request. A
 * change of the actions that a screen hands over draws the menu again, and
 * not the children.
 */
export function CommandsProvider({ children }: { children: ReactNode }) {
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [screen, setScreen] = useState<Groups | null>(null);
  const { isModalOpen } = useOverlays();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      // The menu must not cover a question, or a search window such as the node picker.
      const blocked = isModalOpen();
      setCommandsOpen((open) => !open && !blocked);
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [isModalOpen]);

  const handOver = useCallback<HandOver>((groups) => {
    setScreen(() => groups);
    return () => setScreen(null);
  }, []);
  const state = useMemo<CommandsState>(
    () => ({
      commandsOpen,
      openCommands: () => setCommandsOpen(true),
      closeCommands: () => setCommandsOpen(false),
    }),
    [commandsOpen],
  );

  return (
    <HandOverContext value={handOver}>
      <CommandsContext value={state}>
        {children}
        {commandsOpen && <CommandMenu screen={screen} />}
      </CommandsContext>
    </HandOverContext>
  );
}

/**
 * The actions of the library, the open category and the screen, and a search
 * through the categories and nodes of the library. `screen` gives the actions that only the screen can do. A page
 * that is not editable keeps the search and the actions that change nothing.
 */
function CommandMenu({ screen }: { screen: Groups | null }) {
  const groups = screen?.() ?? [];
  return useCanvas().editable ? (
    <EditorCommands groups={groups} />
  ) : (
    <ReaderCommands groups={groups} />
  );
}

function openBoardItem(show: (view: View) => void): MenuItem {
  return { label: "Open the pinned board", onSelect: () => show({ kind: "board" }) };
}

function ReaderCommands({ groups }: { groups: MenuGroup[] }) {
  const { show } = useView();
  return (
    <Commands
      name="Search"
      prompt="Search the library"
      groups={groups}
      libraryItems={[openBoardItem(show)]}
    />
  );
}

function EditorCommands({ groups }: { groups: MenuGroup[] }) {
  const { library } = useCanvas();
  const { view, show } = useView();
  const newCategory = useNewCategory();
  const libraryItems = useLibraryItems();
  const savedItems = useSavedItems();
  const { workspace } = useServices();
  const { history } = useWorkspace();

  const openId = view?.kind === "category" ? view.categoryId : "";
  // An imported category can have the id "", so the fallback id is not safe to look up.
  const open = view?.kind === "category" ? library.categories[openId] : undefined;
  const categoryItems = useCategoryItems(openId, open);
  return (
    <Commands
      name="Search and actions"
      prompt="Search the library, or name an action"
      groups={groups}
      categoryGroups={
        open ? [{ title: `Category: ${open.name || "Untitled"}`, items: categoryItems }] : []
      }
      libraryItems={[
        { label: "New category", onSelect: newCategory },
        openBoardItem(show),
        { label: "Undo", disabled: !history.undo, onSelect: () => workspace.undo() },
        { label: "Redo", disabled: !history.redo, onSelect: () => workspace.redo() },
        ...savedItems.save,
        ...libraryItems,
      ]}
    />
  );
}

const NO_GROUPS: MenuGroup[] = [];

function Commands({
  name,
  prompt,
  groups,
  categoryGroups = NO_GROUPS,
  libraryItems,
}: {
  /** What a screen reader calls the menu. */
  name: string;
  prompt: string;
  /** The actions of the screen: the menu opens on them. */
  groups: MenuGroup[];
  /** The actions of the open category. */
  categoryGroups?: MenuGroup[];
  /** The actions of the library. */
  libraryItems: MenuItem[];
}) {
  const { library, service } = useCanvas();
  const { show, jump, nextLabel, setNextLabel } = useView();
  const { closeCommands } = useCommands();

  const allGroups: MenuGroup[] = [
    ...groups,
    ...categoryGroups,
    {
      title: `Library: ${library.meta.name || "Untitled library"}`,
      items: libraryItems,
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
    // Before the person types, the menu shows only what the screen does: the selection first.
    if (wanted === "") return opening(groups.toReversed().map(sectionOf("")));
    const hits = service.search(query);
    return [
      ...allGroups.map(sectionOf(wanted)),
      {
        title: "Categories",
        rows: hits.categories.map(categoryRow).filter((row) => row !== null),
      },
      {
        title: "Nodes",
        rows: hits.nodes
          .map((hit) => nodeRow(library, hit, () => jump(hit)))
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
      note={(query) =>
        query.trim() === "" ? "Type to find every action, category and node." : null
      }
      empty={(query) => `Nothing matches “${query.trim()}”.`}
    />
  );
}

/** How many actions the menu shows before the person types. */
const OPENING_ROWS = 5;

/** The first rows of the sections, up to `OPENING_ROWS` in all. */
function opening(sections: Section[]): Section[] {
  let left = OPENING_ROWS;
  return sections.map((section) => {
    const rows = section.rows.slice(0, left);
    left -= rows.length;
    return { ...section, rows };
  });
}

/** Gives the section of a group: the actions whose label holds `wanted`. */
function sectionOf(wanted: string) {
  return (group: MenuGroup): Section => ({
    title: group.title,
    rows: group.items
      // A command that cannot run, such as Redo with nothing to redo, is no use in a list to pick from.
      .filter((item) => !item.disabled && item.label.toLowerCase().includes(wanted))
      // Labels can share a name with each other or with an action.
      .map((item, position) => ({
        key: String(position),
        text: item.label,
        checked: item.checked,
        danger: item.danger,
        run: item.onSelect,
      })),
  });
}
