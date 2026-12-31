import { EllipsisIcon, PlusIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react";

import type { Id } from "../../../pacts/common";
import type { CategoryDTO } from "../../../pacts/library";

import { About } from "./About";
import { OwnerAccess } from "./Access";
import { useCategoryItems, useLibraryItems, useNewCategory } from "./actions";
import { clearLink } from "./address";
import { useCanvas, useEditor } from "./canvas";
import { useCommands } from "./CommandMenu";
import { CopyLink } from "./CopyLink";
import { EditableText } from "./EditableText";
import { below, useOverlays, type Point, type RenameKey } from "./overlays";
import { OpenLibraryViewLink, useBusy } from "./Saved";
import { useLogin, useServices, useWorkspace } from "./services";
import { buildShareLink } from "./sharelink";
import { useSignUp } from "./signup";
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
  text: false,
};

/** What a page puts in the sidebar around the list of categories. */
export interface SidebarParts {
  /** Shown under the app name. */
  header: ReactNode;
  /** One category of the list. */
  Row: ComponentType<{ categoryId: Id; category: CategoryDTO }>;
  /** Shown above "About". */
  footer: ReactNode;
}

/** The sidebar of the page that changes the open library. */
export const EDITOR_SIDEBAR: SidebarParts = {
  header: (
    <>
      <LibraryButton />
      <ShareButton />
      <LoginButton />
      <HistoryButtons />
      <CommandsButton>Search and actions</CommandsButton>
    </>
  ),
  Row: CategoryItem,
  footer: <NewCategoryButton />,
};

export function Sidebar({ header, Row, footer }: SidebarParts) {
  const { library } = useCanvas();
  const { view } = useView();
  const { commandsOpen } = useCommands();
  const { isMobile, setOpenMobile } = useSidebar();
  const go = useGo();
  const { renaming } = useOverlays();
  const categories = Object.entries(library.categories);

  // On a phone the names live in a closed sheet: a rename must open it first.
  // The effect watches the request itself: a request left set by a vanished input
  // must not hide the next one.
  useEffect(() => {
    if (isMobile && renaming !== null && RENAMED_IN_SIDEBAR[renaming.kind]) setOpenMobile(true);
  }, [isMobile, renaming, setOpenMobile]);

  // The command menu takes over the screen from the phone sidebar.
  useEffect(() => {
    if (commandsOpen) setOpenMobile(false);
  }, [commandsOpen, setOpenMobile]);

  return (
    <SidebarShell>
      <nav aria-label="Library" className="flex min-h-0 flex-1 flex-col">
        <SidebarHeader className="gap-2 p-3">
          <a
            className="px-2 text-2xl font-semibold tracking-tight"
            href={location.pathname + location.search}
            onClick={(event) => {
              // The browser opens a new tab or window, or saves the link.
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              // A load of the address would end a share and the undo history, so the page only drops the hash.
              event.preventDefault();
              clearLink();
            }}
          >
            Technologia
          </a>
          {header}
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
                <Row key={categoryId} categoryId={categoryId} category={category} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="p-3">
          {footer}
          <About />
        </SidebarFooter>
      </nav>
    </SidebarShell>
  );
}

/** Opens the menu that holds the search, and the actions of the page. */
export function CommandsButton({ children }: { children: ReactNode }) {
  const { openCommands } = useCommands();
  return (
    <Button
      variant="outline"
      className="justify-between text-muted-foreground"
      onClick={openCommands}
    >
      {children}
      <kbd className="font-sans text-xs">Ctrl K</kbd>
    </Button>
  );
}

/** Undo and redo for the open library, for a screen with no keyboard. */
function HistoryButtons() {
  const { workspace } = useServices();
  const { history } = useWorkspace();
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        variant="outline"
        className="justify-between"
        disabled={!history.undo}
        onClick={() => workspace.undo()}
      >
        Undo
        <Undo2Icon aria-hidden="true" className="size-4" />
      </Button>
      <Button
        variant="outline"
        className="justify-between"
        disabled={!history.redo}
        onClick={() => workspace.redo()}
      >
        Redo
        <Redo2Icon aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}

function NewCategoryButton() {
  const newCategory = useNewCategory();
  return (
    <Button variant="outline" className="border-dashed" onClick={newCategory}>
      <PlusIcon />
      New category
    </Button>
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

/** Opens a category. The props of a button add what the editor does with it. */
function CategoryButton({
  categoryId,
  category,
  ...props
}: { categoryId: Id; category: CategoryDTO } & ComponentProps<typeof SidebarMenuButton>) {
  const { view } = useView();
  const go = useGo();
  const current = view?.kind === "category" && view.categoryId === categoryId;
  return (
    <SidebarMenuButton
      className="text-base"
      isActive={current}
      aria-current={current ? "page" : undefined}
      onClick={() => go({ kind: "category", categoryId })}
      {...props}
    >
      <span className="min-w-0 flex-1 truncate">{category.name || "Untitled"}</span>
      {category.pinned && <span className="text-xs text-muted-foreground">pinned</span>}
    </SidebarMenuButton>
  );
}

/** A category that the page can only open. */
export function CategoryRow({ categoryId, category }: { categoryId: Id; category: CategoryDTO }) {
  return (
    <SidebarMenuItem>
      <CategoryButton categoryId={categoryId} category={category} />
    </SidebarMenuItem>
  );
}

function CategoryItem({ categoryId, category }: { categoryId: Id; category: CategoryDTO }) {
  const { service } = useEditor();
  const { menu, rename } = useOverlays();
  const editKey: RenameKey = { kind: "category", id: categoryId };
  const items = useCategoryItems(categoryId, category);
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
            <CategoryButton
              categoryId={categoryId}
              category={category}
              title="Double-click to rename"
              onDoubleClick={() => rename(editKey)}
              onContextMenu={onContextMenu}
            />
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
  const { library } = useWorkspace();
  const { menu } = useOverlays();
  const items = useLibraryItems();

  return (
    <div className="library">
      <EditableText
        editKey={LIBRARY_KEY}
        value={library.meta.name}
        placeholder="Untitled library"
        label="Library name"
        onCommit={(name) => workspace.renameLibrary(name)}
        idle={
          <Button
            variant="outline"
            className="w-full justify-between font-semibold"
            aria-haspopup="menu"
            onClick={(event) => menu(below(event.currentTarget), items)}
          >
            <span className="min-w-0 flex-1 truncate text-left">
              {library.meta.name || "Untitled library"}
            </span>
            <span aria-hidden="true">▾</span>
          </Button>
        }
      />
    </div>
  );
}

function ShareButton() {
  const { share } = useWorkspace();
  const { popover } = useOverlays();

  return (
    <Button
      variant={share ? "highlighter" : "outline"}
      className="justify-between"
      onClick={(event) => popover(below(event.currentTarget), <SharePanel />)}
    >
      {share ? `Sharing with ${share.peers}` : "Share"}
    </Button>
  );
}

function SharePanel() {
  const { workspace } = useServices();
  const { share } = useWorkspace();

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
        <OpenLibraryViewLink />
      </div>
    );
  }

  const link = buildShareLink(location.origin + location.pathname, share.ticket);
  return (
    <div className="panel">
      <h2>
        {share.peers === 1 ? "1 other person is here" : `${share.peers} other people are here`}
      </h2>
      <CopyLink link={link} label="Share link">
        <button type="button" onClick={() => workspace.stopSharing()}>
          Stop sharing
        </button>
      </CopyLink>
      <p>A new link is made each time you start sharing.</p>
      <OpenLibraryViewLink />
    </div>
  );
}

/** Absent while no save service answers. */
function LoginButton() {
  const login = useLogin();
  const { popover } = useOverlays();

  if (!login) return null;
  return (
    <Button
      variant="outline"
      className="justify-between"
      onClick={(event) => popover(below(event.currentTarget), <LoginPanel />)}
    >
      {login.owner ? "Logged in" : "Log in"}
    </Button>
  );
}

function LoginPanel() {
  const { login } = useServices();
  const owner = useLogin()?.owner;
  const signUp = useSignUp();
  // One flag for the whole panel, so no action starts while another runs.
  const { busy, act } = useBusy();
  const [code, setCode] = useState("");

  if (owner) {
    return (
      <div className="panel">
        <h2>You are logged in</h2>
        <p>Your passkey logs you in on every device that holds it.</p>
        <OwnerAccess busy={busy} act={act} />
        <button type="button" disabled={busy} onClick={() => act(() => login.logout())}>
          Log out
        </button>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>Log in without a password</h2>
      <p>
        You log in with a passkey. Your device keeps it and asks for your fingerprint, your face or
        your screen lock when you log in.
      </p>
      <p>
        A phone, a computer, a password manager or a USB security key can keep a passkey. Sign up
        once to make one.
      </p>
      <p>
        The service keeps no name, no email and no password. When you sign up, you get recovery
        codes. A code logs you in if you lose the passkey.
      </p>
      <div className="panel-actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => act(() => login.login())}
        >
          Log in
        </button>
        <button type="button" disabled={busy} onClick={() => act(signUp)}>
          Sign up
        </button>
      </div>
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => login.recover(code));
        }}
      >
        <input
          aria-label="Recovery code"
          placeholder="Recovery code"
          autoComplete="off"
          required
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <button type="submit" disabled={busy}>
          Use the code
        </button>
      </form>
    </div>
  );
}
