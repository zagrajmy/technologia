import { type Id } from "../../../pacts/common";
import { InvalidFileError, type CategoryDTO } from "../../../pacts/library";
import { useEditor } from "./canvas";
import { besideSidebar, useOverlays, type MenuGroup, type MenuItem } from "./overlays";
import { useSavedItems } from "./Saved";
import { useSaveOnline } from "./SaveOnline";
import { useLogin, useServices, useWorkspace } from "./services";
import { ThemePanel } from "./ThemePanel";
import { useView } from "./view";

/** Makes a category, opens it and starts renaming it. Only a part of an editable page calls this. */
export function useNewCategory(): () => void {
  const { service } = useEditor();
  const { show } = useView();
  const { rename } = useOverlays();
  return () => {
    const categoryId = service.addCategory("New category");
    show({ kind: "category", categoryId });
    rename({ kind: "category", id: categoryId });
  };
}

/** The actions of a category, for its menu in the sidebar and for the command menu. */
export function useCategoryGroups(categoryId: Id, category: CategoryDTO | undefined): MenuGroup[] {
  const { service } = useEditor();
  const { workspace } = useServices();
  const { confirm, rename } = useOverlays();

  if (!category) return [];

  const nodeCount = Object.keys(category.nodes).length;
  return [
    {
      items: [
        { label: "Rename", onSelect: () => rename({ kind: "category", id: categoryId }) },
        {
          label: "Pinned to the board",
          checked: category.pinned,
          onSelect: () => service.setPinned(categoryId, !category.pinned),
        },
        { label: "Export to a file", onSelect: () => workspace.exportCategory(categoryId) },
      ],
    },
    {
      items: [
        {
          label: "Delete",
          danger: true,
          onSelect: async () => {
            const agreed = await confirm({
              title: `Delete “${category.name}”?`,
              body:
                nodeCount > 0
                  ? `Its ${nodeCount} ${nodeCount === 1 ? "node goes" : "nodes go"} with it, for everyone who shares this library.`
                  : undefined,
              action: "Delete category",
              danger: true,
            });
            if (agreed) service.deleteCategory(categoryId);
          },
        },
      ],
    },
  ];
}

/** Undo, redo and the online save of the open library, for the command menu. The bar has buttons for them. */
export function useChangeItems(): MenuItem[] {
  const { workspace } = useServices();
  const { history } = useWorkspace();
  const owner = useLogin()?.owner;
  const save = useSaveOnline();

  return [
    { label: "Undo", disabled: !history.undo, onSelect: () => workspace.undo() },
    { label: "Redo", disabled: !history.redo, onSelect: () => workspace.redo() },
    ...(owner ? [{ label: "Save online", onSelect: save }] : []),
  ];
}

/**
 * The library menu: the libraries, the actions of the open one, then its
 * deletion. The command menu lists these actions too.
 */
export function useLibraryGroups(): MenuGroup[] {
  const { workspace } = useServices();
  const { libraries, currentId, library } = useWorkspace();
  const { confirm, rename, popover, toast } = useOverlays();
  const savedItems = useSavedItems();

  const importFile = async () => {
    try {
      const name = await workspace.importFile();
      if (name !== null) toast(`Added the content of ${name}.`);
    } catch (error) {
      if (!(error instanceof InvalidFileError)) throw error;
      toast(error.message);
    }
  };

  return [
    {
      title: "Libraries",
      items: [
        ...libraries.map((ref) => ({
          id: ref.id,
          label: ref.name || "Untitled library",
          checked: ref.id === currentId,
          onSelect: () => workspace.openLibrary(ref.id),
        })),
        {
          label: "New library",
          onSelect: () => {
            workspace.createLibrary("New library");
            rename({ kind: "library" });
          },
        },
        ...savedItems,
      ],
    },
    {
      title: library.meta.name || "Untitled library",
      items: [
        { label: "Rename", onSelect: () => rename({ kind: "library" }) },
        { label: "Theme…", onSelect: () => popover(besideSidebar(), <ThemePanel />) },
        { label: "Export to a file", onSelect: () => workspace.exportLibrary() },
        { label: "Import from a file…", onSelect: importFile },
      ],
    },
    {
      items: [
        {
          label: "Delete from this device",
          danger: true,
          onSelect: async () => {
            const agreed = await confirm({
              title: `Delete “${library.meta.name}” from this device?`,
              body: "People you shared it with keep their copies.",
              action: "Delete library",
              danger: true,
            });
            if (agreed) await workspace.deleteLibrary(currentId);
          },
        },
      ],
    },
  ];
}
