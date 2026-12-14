import { useState, type MouseEvent } from "react";

import type { CategoryDTO, Id } from "../../../pacts";

import { useCategoryItems, useLibraryItems } from "./actions";
import { EditableText } from "./EditableText";
import { below, useOverlays, type Point } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { buildShareLink } from "./sharelink";
import { useView } from "./view";

export function Sidebar() {
  const { library } = useWorkspace();
  const { view, show, newCategory, openCommands } = useView();
  const categories = Object.entries(library.categories);

  return (
    <nav className="rail" aria-label="Library">
      <p className="brand">Technologia</p>
      <LibraryButton />
      <ShareButton />
      <button type="button" className="commands-button" onClick={openCommands}>
        Search and actions
        <kbd>Ctrl K</kbd>
      </button>

      <ul className="nav">
        <li>
          <button
            type="button"
            className="nav-item"
            aria-current={view?.kind === "board" ? "page" : undefined}
            onClick={() => show({ kind: "board" })}
          >
            <span className="nav-name">Pinned board</span>
            <span className="count">{categories.filter(([, c]) => c.pinned).length}</span>
          </button>
        </li>
        {categories.map(([categoryId, category]) => (
          <CategoryItem key={categoryId} categoryId={categoryId} category={category} />
        ))}
      </ul>
      <button type="button" className="ghost" onClick={newCategory}>
        + New category
      </button>
    </nav>
  );
}

function CategoryItem({ categoryId, category }: { categoryId: Id; category: CategoryDTO }) {
  const { library: service } = useServices();
  const { view, show } = useView();
  const { menu, rename } = useOverlays();
  const editKey = `category:${categoryId}`;
  const items = useCategoryItems(categoryId, category);
  const openMenu = (at: Point) => menu(at, items);
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY });
  };

  return (
    <li className="nav-row">
      <EditableText
        editKey={editKey}
        className="nav-item"
        value={category.name}
        placeholder="Untitled"
        label="Category name"
        onCommit={(name) => service.renameCategory(categoryId, name)}
        idle={
          <>
            <button
              type="button"
              className="nav-item"
              aria-current={
                view?.kind === "category" && view.categoryId === categoryId ? "page" : undefined
              }
              title="Double-click to rename"
              onClick={() => show({ kind: "category", categoryId })}
              onDoubleClick={() => rename(editKey)}
              onContextMenu={onContextMenu}
            >
              <span className="nav-name">{category.name || "Untitled"}</span>
              {category.pinned && <span className="pin-mark">pinned</span>}
            </button>
            <button
              type="button"
              className="more"
              aria-label={`Actions for ${category.name}`}
              onClick={(event) => openMenu(below(event.currentTarget))}
            >
              ⋯
            </button>
          </>
        }
      />
    </li>
  );
}

function LibraryButton() {
  const { workspace } = useServices();
  const { library } = useWorkspace();
  const { menu } = useOverlays();
  const items = useLibraryItems();

  return (
    <div className="library">
      <EditableText
        editKey="library"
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
