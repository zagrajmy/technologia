import type { CategoryDTO, Id } from "../../../pacts";

import { useOverlays, type MenuItem, type Point } from "./overlays";
import { SavedPanel, useSaveService } from "./Saved";
import { useLogin, useServices, useWorkspace } from "./services";
import { ThemePanel } from "./ThemePanel";
import { useView } from "./view";

/** The point beside the sidebar, so the canvas stays in sight under a panel. */
function besideSidebar(): Point {
  const sidebar = document.querySelector('[data-sidebar="sidebar"]')?.getBoundingClientRect();
  return { x: (sidebar?.right ?? 0) + 8, y: 16 };
}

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
  const { importFile } = useView();
  const owner = useLogin()?.owner;
  const runSave = useSaveService();
  const title = library.meta.name || "Untitled library";
  const seen = libraries.find((ref) => ref.id === currentId)?.revision;

  // A person with no login sees no action of the save service.
  const savedItems: MenuItem[] = owner
    ? [
        {
          label: "Save online",
          separated: true,
          onSelect: async () => {
            // A first save puts nothing out of place, so it asks nothing.
            const agreed =
              seen === undefined ||
              (await confirm({
                title: `Save “${title}” online?`,
                body: "It takes the place of the copy that is saved online.",
                action: "Save",
              }));
            if (agreed && (await runSave(() => workspace.saveOnline()))) {
              toast(`“${title}” is saved online.`);
            }
          },
        },
        { label: "Saved libraries…", onSelect: () => popover(besideSidebar(), <SavedPanel />) },
      ]
    : [];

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
