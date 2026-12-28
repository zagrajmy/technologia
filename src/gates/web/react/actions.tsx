import { InvalidFileError, type CategoryDTO, type Id } from "../../../pacts";
import { besideSidebar, useOverlays, type MenuItem } from "./overlays";
import { useSavedItems } from "./Saved";
import { useServices, useWorkspace } from "./services";
import { ThemePanel } from "./ThemePanel";

/** The actions of a category, for its menu in the sidebar and for the command menu. */
export function useCategoryItems(categoryId: Id, category: CategoryDTO | undefined): MenuItem[] {
  const { library: service, workspace } = useServices();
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

/** The libraries and the actions of the open one, for the library menu and for the command menu. */
export function useLibraryItems(): MenuItem[] {
  const { workspace } = useServices();
  const { libraries, currentId, library } = useWorkspace();
  const { confirm, rename, popover, toast } = useOverlays();
  const savedItems = useSavedItems();

  const importFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.hidden = true;
    input.addEventListener("cancel", () => input.remove());
    input.addEventListener("change", async () => {
      input.remove();
      const file = input.files?.[0];
      if (!file) return;
      try {
        workspace.importFile(await file.text());
        toast(`Added the content of ${file.name}.`);
      } catch (error) {
        if (!(error instanceof InvalidFileError)) throw error;
        toast(error.message);
      }
    });
    // Safari on iOS reports the chosen file only for a field that is in the page.
    document.body.append(input);
    input.click();
  };

  return [
    ...libraries.map((ref) => ({
      id: ref.id,
      label: ref.name || "Untitled library",
      checked: ref.id === currentId,
      onSelect: () => workspace.openLibrary(ref.id),
    })),
    {
      label: "New library",
      separated: true,
      onSelect: () => {
        workspace.createLibrary("New library");
        rename({ kind: "library" });
      },
    },
    { label: "Rename", onSelect: () => rename({ kind: "library" }) },
    {
      label: "Theme…",
      onSelect: () => popover(besideSidebar(), <ThemePanel />),
    },
    { label: "Export to a file", onSelect: () => workspace.exportLibrary() },
    { label: "Import from a file…", onSelect: importFile },
    ...savedItems,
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
