import { type Id } from "../../../pacts/common";
import { InvalidFileError, type CategoryDTO } from "../../../pacts/library";
import { useEditor } from "./canvas";
import { besideSidebar, useOverlays, type MenuItem } from "./overlays";
import { useSavedItems } from "./Saved";
import { useServices, useWorkspace } from "./services";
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
export function useCategoryItems(categoryId: Id, category: CategoryDTO | undefined): MenuItem[] {
  const { service } = useEditor();
  const { workspace } = useServices();
  const { confirm, rename } = useOverlays();

  if (!category) return [];

  const nodeCount = Object.keys(category.nodes).length;
  return [
    { label: "Rename", onSelect: () => rename({ kind: "category", id: categoryId }) },
    {
      label: "Pinned to the board",
      checked: category.pinned,
      onSelect: () => service.setPinned(categoryId, !category.pinned),
    },
    { label: "Export to a file", onSelect: () => workspace.exportCategory(categoryId) },
    {
      label: "Delete",
      danger: true,
      separated: true,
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
  ];
}

/**
 * The library menu in two groups: the libraries, then the actions of the open
 * one. The command menu lists the same actions.
 */
export function useLibraryItems(): MenuItem[] {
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
    ...libraries.map((ref, index) => ({
      id: ref.id,
      heading: index === 0 ? "Libraries" : undefined,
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
    ...savedItems.list,
    {
      label: "Rename",
      heading: library.meta.name || "Untitled library",
      onSelect: () => rename({ kind: "library" }),
    },
    {
      label: "Theme…",
      onSelect: () => popover(besideSidebar(), <ThemePanel />),
    },
    { label: "Export to a file", onSelect: () => workspace.exportLibrary() },
    { label: "Import from a file…", onSelect: importFile },
    ...savedItems.save,
    {
      label: "Delete from this device",
      danger: true,
      separated: true,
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
  ];
}
