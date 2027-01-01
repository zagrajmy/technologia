import {
  ChevronDownIcon,
  CircleUserIcon,
  EllipsisIcon,
  PlusIcon,
  Redo2Icon,
  SearchIcon,
  Undo2Icon,
} from "lucide-react";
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
import { appAddress, appPath, clearLink } from "./address";
import { useCanvas, useEditor } from "./canvas";
import { useCommands } from "./CommandMenu";
import { CopyLink } from "./CopyLink";
import { EditableText } from "./EditableText";
import { useIsMobile } from "./hooks/use-mobile";
import { below, useOverlays, type Point, type RenameKey } from "./overlays";
import { useSaveOnline } from "./SaveOnline";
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
import { useBusy } from "./useSaveService";
import { useView, type View } from "./view";
import { OpenLibraryViewLink } from "./ViewLinkPanel";

const RENAMED_IN_SIDEBAR: Record<RenameKey["kind"], boolean> = {
  library: true,
  category: true,
  node: false,
  text: false,
};

/** What a page puts in the sidebar around the list of categories, and in the bar over the canvas. */
export interface PageParts {
  /** Shown under the app name. */
  header: ReactNode;
  /** One category of the list. */
  Row: ComponentType<{ categoryId: Id; category: CategoryDTO }>;
  /** Shown above "About". */
  footer: ReactNode;
  /** The controls at the end of the bar over the canvas. */
  bar: ReactNode;
}

/** The parts of the page that changes the open library. */
export const EDITOR_PARTS: PageParts = {
  header: (
    <>
      <LibraryButton />
    </>
  ),
  Row: CategoryItem,
  footer: (
    <>
      <NewCategoryButton />
      <LoginButton />
    </>
  ),
  bar: (
    <>
      <CommandsButton>Search and actions</CommandsButton>
      <HistoryButtons />
      <SaveState />
      <ShareButton />
    </>
  ),
};

export function Sidebar({ header, Row, footer }: Omit<PageParts, "bar">) {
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
            className="px-2 text-xl font-semibold tracking-tight"
            href={appPath() + location.search}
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
  // A phone has no room for the field and no keyboard for the shortcut.
  if (useIsMobile()) {
    return (
      <Button variant="outline" size="icon" aria-label={String(children)} onClick={openCommands}>
        <SearchIcon aria-hidden="true" />
      </Button>
    );
  }
  return (
    <Button
      variant="outline"
      className="w-56 max-w-full justify-between text-muted-foreground"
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
    <>
      <Button
        variant="outline"
        size="icon"
        aria-label="Undo"
        title="Undo"
        disabled={!history.undo}
        onClick={() => workspace.undo()}
      >
        <Undo2Icon aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label="Redo"
        title="Redo"
        disabled={!history.redo}
        onClick={() => workspace.redo()}
      >
        <Redo2Icon aria-hidden="true" />
      </Button>
    </>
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
          <ChevronDownIcon aria-hidden="true" />
        </Button>
      }
    />
  );
}

function ShareButton() {
  const { share } = useWorkspace();
  const { popover } = useOverlays();

  return (
    <Button
      variant={share ? "highlighter" : "outline"}
      onClick={(event) => popover(below(event.currentTarget), <SharePanel />)}
    >
      {share ? `Sharing with ${share.peers}` : "Share"}
    </Button>
  );
}

const SHARE_TABS = [
  { id: "together", label: "Edit together" },
  { id: "view", label: "View link" },
] as const;

/** The two ways to share, one tab each. With no save service the panel has no view link and no tabs. */
function SharePanel() {
  const hasViewLinks = useLogin() !== null;
  const [tab, setTab] = useState<(typeof SHARE_TABS)[number]["id"]>("together");

  return (
    <div className="panel">
      {hasViewLinks && (
        <div className="tabs" role="tablist" aria-label="Ways to share">
          {SHARE_TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {tab === "together" ? <ShareTogether /> : <OpenLibraryViewLink />}
    </div>
  );
}

function ShareTogether() {
  const { workspace } = useServices();
  const { share } = useWorkspace();

  if (!share) {
    return (
      <>
        <h2>Work on this library together</h2>
        <p>
          You get an invite link. Everyone who opens it sees the whole library and can change it.
          The link works while you keep this page open.
        </p>
        <Button onClick={() => workspace.share()}>Make an invite link</Button>
      </>
    );
  }

  const link = buildShareLink(appAddress(), share.ticket);
  return (
    <>
      <h2>
        {share.peers === 1 ? "1 other person is here" : `${share.peers} other people are here`}
      </h2>
      <CopyLink link={link} label="Invite link">
        <Button variant="outline" onClick={() => workspace.stopSharing()}>
          Stop sharing
        </Button>
      </CopyLink>
      <p>Each time you start sharing, you get a new invite link.</p>
    </>
  );
}

/**
 * Where the open library is kept, and the button that saves it online. Absent
 * while no save service answers.
 */
function SaveState() {
  const login = useLogin();
  const { libraries, currentId } = useWorkspace();
  const save = useSaveOnline();
  if (!login) return null;

  const hasOnlineCopy =
    login.owner !== null && libraries.some((ref) => ref.id === currentId && ref.revision);
  return (
    <>
      <span
        className="rounded-pill border px-3 py-1 text-sm whitespace-nowrap text-muted-foreground max-md:hidden"
        title={
          hasOnlineCopy
            ? "This browser keeps the library, and the save service keeps a copy."
            : "Only this browser keeps the library."
        }
      >
        {hasOnlineCopy ? "Has an online copy" : "On this device"}
      </span>
      {login.owner && (
        <Button variant="outline" onClick={() => void save()}>
          Save online
        </Button>
      )}
    </>
  );
}

/** Absent while no save service answers. */
function LoginButton() {
  const login = useLogin();
  const { popover } = useOverlays();

  if (!login) return null;
  return (
    <Button
      variant="ghost"
      className="justify-start"
      aria-haspopup="dialog"
      onClick={(event) => popover(below(event.currentTarget), <LoginPanel />)}
    >
      <CircleUserIcon aria-hidden="true" />
      {login.owner ? "Account" : "Log in"}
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
        <div className="row">
          <h2>Account</h2>
          <Button variant="outline" disabled={busy} onClick={() => act(() => login.logout())}>
            Log out
          </Button>
        </div>
        <OwnerAccess key={owner.id} busy={busy} act={act} />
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
        Technologia keeps no name, no email and no password. When you sign up, you get recovery
        codes. A code logs you in if you lose the passkey.
      </p>
      <div className="panel-actions">
        <Button disabled={busy} onClick={() => act(() => login.login())}>
          Log in
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => act(signUp)}>
          Sign up
        </Button>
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
        <Button variant="outline" type="submit" disabled={busy}>
          Use the code
        </Button>
      </form>
    </div>
  );
}
