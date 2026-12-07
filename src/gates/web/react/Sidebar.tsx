import { EllipsisIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import { InvalidFileError, type CategoryDTO, type Id } from "../../../pacts";
import { EditableText } from "./EditableText";
import { below, useOverlays, type MenuItem, type Point, type RenameKey } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { buildShareLink } from "./sharelink";
import { Button } from "./ui/button";
import {
  Sidebar as SidebarShell,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";
import { useView, type View } from "./view";

const RENAMED_IN_SIDEBAR: Record<RenameKey["kind"], boolean> = {
  library: true,
  category: true,
  node: false,
};

export function Sidebar() {
  const { library } = useWorkspace();
  const { view, newCategory } = useView();
  const { isMobile, setOpenMobile } = useSidebar();
  const go = useGo();
  const { renaming } = useOverlays();
  const categories = Object.entries(library.categories);

  // On a phone the names live in a closed sheet: a rename must open it first.
  const renamingHere = renaming !== null && RENAMED_IN_SIDEBAR[renaming.kind];
  useEffect(() => {
    if (isMobile && renamingHere) setOpenMobile(true);
  }, [isMobile, renamingHere, setOpenMobile]);

  return (
    <SidebarShell>
      <nav aria-label="Library" className="flex min-h-0 flex-1 flex-col">
        <SidebarHeader className="gap-2 p-3">
          <p className="px-2 text-2xl font-semibold tracking-tight">Technologia</p>
          <LibraryButton />
          <ShareButton />
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu className="gap-0.5">
              <SidebarMenuItem>
                <SidebarMenuButton
                  className="text-base"
                  isActive={view?.kind === "board"}
                  aria-current={view?.kind === "board" ? "page" : undefined}
                  onClick={() => go({ kind: "board" })}
                >
                  <span>Pinned board</span>
                </SidebarMenuButton>
                <SidebarMenuBadge>{categories.filter(([, c]) => c.pinned).length}</SidebarMenuBadge>
              </SidebarMenuItem>
              {categories.map(([categoryId, category]) => (
                <CategoryItem key={categoryId} categoryId={categoryId} category={category} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="p-3">
          <Button variant="outline" className="border-dashed" onClick={newCategory}>
            <PlusIcon />
            New category
          </Button>
        </SidebarFooter>
      </nav>
    </SidebarShell>
  );
}

/** Shows a view and closes the phone sidebar, which would cover it. */
function useGo() {
  const { show } = useView();
  const { setOpenMobile } = useSidebar();
  return (view: View) => {
    show(view);
    setOpenMobile(false);
  };
}

function CategoryItem({ categoryId, category }: { categoryId: Id; category: CategoryDTO }) {
  const { library: service, workspace } = useServices();
  const { view } = useView();
  const { menu, confirm, rename } = useOverlays();
  const go = useGo();
  const editKey: RenameKey = { kind: "category", id: categoryId };
  const nodeCount = Object.keys(category.nodes).length;
  const current = view?.kind === "category" && view.categoryId === categoryId;

  const items: MenuItem[] = [
    { label: "Rename", onSelect: () => rename(editKey) },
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
  const openMenu = (at: Point) => menu(at, items);
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY });
  };

  return (
    <SidebarMenuItem>
      <EditableText
        editKey={editKey}
        className="h-8"
        value={category.name}
        placeholder="Untitled"
        label="Category name"
        onCommit={(name) => service.renameCategory(categoryId, name)}
        idle={
          <>
            <SidebarMenuButton
              className="text-base"
              isActive={current}
              aria-current={current ? "page" : undefined}
              title="Double-click to rename"
              onClick={() => go({ kind: "category", categoryId })}
              onDoubleClick={() => rename(editKey)}
              onContextMenu={onContextMenu}
            >
              <span className="min-w-0 flex-1 truncate">{category.name || "Untitled"}</span>
              {category.pinned && <span className="text-xs text-muted-foreground">pinned</span>}
            </SidebarMenuButton>
            <SidebarMenuAction
              showOnHover
              aria-label={`Actions for ${category.name}`}
              onClick={(event) => openMenu(below(event.currentTarget))}
            >
              <EllipsisIcon />
            </SidebarMenuAction>
          </>
        }
      />
    </SidebarMenuItem>
  );
}

const LIBRARY_KEY: RenameKey = { kind: "library" };

function LibraryButton() {
  const { workspace } = useServices();
  const { libraries, currentId, library } = useWorkspace();
  const { menu, confirm, toast, rename } = useOverlays();
  const fileInput = useRef<HTMLInputElement>(null);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      workspace.importFile(await file.text());
      toast(`Added the content of ${file.name}.`);
    } catch (error) {
      if (!(error instanceof InvalidFileError)) throw error;
      toast(error.message);
    }
  };

  const items: MenuItem[] = [
    ...libraries.map((ref) => ({
      label: ref.name || "Untitled library",
      checked: ref.id === currentId,
      onSelect: () => workspace.openLibrary(ref.id),
    })),
    {
      label: "New library",
      separated: true,
      onSelect: () => {
        workspace.createLibrary("New library");
        rename(LIBRARY_KEY);
      },
    },
    { label: "Rename", onSelect: () => rename(LIBRARY_KEY) },
    { label: "Export to a file", onSelect: () => workspace.exportLibrary() },
    { label: "Import from a file…", onSelect: () => fileInput.current?.click() },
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

  return (
    <div className="library">
      <EditableText
        editKey={LIBRARY_KEY}
        value={library.meta.name}
        placeholder="Untitled library"
        label="Library name"
        onCommit={(name) => workspace.renameLibrary(name)}
        idle={
          <button
            type="button"
            className="library-button"
            aria-haspopup="menu"
            onClick={(event) => menu(below(event.currentTarget), items)}
          >
            <span className="nav-name">{library.meta.name || "Untitled library"}</span>
            <span aria-hidden="true">▾</span>
          </button>
        }
      />
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        aria-label="Import from a file"
        hidden
        onChange={(event) => {
          void importFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}

function ShareButton() {
  const { share } = useWorkspace();
  const { popover } = useOverlays();

  return (
    <button
      type="button"
      className={share ? "share-button live" : "share-button"}
      onClick={(event) => popover(below(event.currentTarget), <SharePanel />)}
    >
      {share ? `Sharing with ${share.peers}` : "Share"}
    </button>
  );
}

function SharePanel() {
  const { workspace } = useServices();
  const { share } = useWorkspace();
  const [copied, setCopied] = useState(false);

  if (!share) {
    return (
      <div className="panel">
        <h2>Work on this library together</h2>
        <p>
          You get a link. Everyone who opens it sees the whole library and can change it. The link
          works while you keep this page open.
        </p>
        <button type="button" className="primary" onClick={() => workspace.share()}>
          Make a link
        </button>
      </div>
    );
  }

  const link = buildShareLink(location.origin + location.pathname, share.ticket);
  return (
    <div className="panel">
      <h2>
        {share.peers === 1 ? "1 other person is here" : `${share.peers} other people are here`}
      </h2>
      <p className="link" aria-label="Share link">
        {link}
      </p>
      <div className="panel-actions">
        <button
          type="button"
          className="primary"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
        <button type="button" onClick={() => workspace.stopSharing()}>
          Stop sharing
        </button>
      </div>
      <p>A new link is made each time you start sharing.</p>
    </div>
  );
}
