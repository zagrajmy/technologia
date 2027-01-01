import { bindPersistentLayer } from "@ui-sdk/core";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { CheckMark } from "./CheckMark";
import { Button } from "./ui/button";

export interface MenuItem {
  label: string;
  /** Tells the item from another one with its label. Two libraries can have one name. */
  id?: string;
  onSelect: () => void;
  danger?: boolean;
  /** Present on items that switch something on and off. */
  checked?: boolean;
  /** Shows the item faint and makes it do nothing. */
  disabled?: boolean;
}

/** The button of a toast. A click runs it and closes the toast. */
export interface ToastAction {
  label: string;
  onSelect: () => void;
}

/** A list of items under one label. The right-click menu opens it as a second menu, and the command menu shows each item of it. */
export interface NestedItems {
  label: string;
  items: MenuItem[];
}

export type MenuEntry = MenuItem | NestedItems;

/** A part of a menu. The menu draws the title over the group and a line between two groups. */
export interface MenuGroup {
  title?: string;
  items: MenuEntry[];
}

/** A group as the menu draws it, with no nested list. */
interface ItemGroup {
  title?: string;
  items: MenuItem[];
}

/** Gives every item that runs an action, with each nested list in the place of its label. */
export const itemsOf = (groups: MenuGroup[]): MenuItem[] =>
  groups.flatMap((group) => group.items.flatMap((item) => ("items" in item ? item.items : [item])));

export interface Point {
  x: number;
  y: number;
}

interface Question {
  title: string;
  body?: string;
  /** What the question is about, under the body. */
  details?: ReactNode;
  /** The text of the confirming button. */
  action: string;
  /** The text of the other button, when "Cancel" would mislead. */
  cancel?: string;
  danger?: boolean;
}

/** Names one text that can be renamed in place. The id of a node or of a text on the canvas is its canvas id. */
export type RenameKey =
  | { kind: "library"; id?: undefined }
  | { kind: "category" | "node" | "text"; id: string };

export const sameRenameKey = (a: RenameKey | null, b: RenameKey) =>
  a?.kind === b.kind && a.id === b.id;

interface Overlays {
  menu(at: Point, groups: MenuGroup[]): void;
  popover(at: Point, content: ReactNode): void;
  close(): void;
  /** Closes the open layer only when it is a menu, not a panel that keeps what the user typed. */
  closeMenu(): void;
  confirm(question: Question): Promise<boolean>;
  /** Counts a modal window as open until the result is called. */
  holdModal(): () => void;
  /** True while a question waits for its answer or a modal window is held. Reading it does not redraw the reader. */
  isModalOpen(): boolean;
  /** Shows a message for a few seconds. `action` puts one button beside it. */
  toast(message: string, action?: ToastAction): void;
  /** The text that is being renamed in place. */
  renaming: RenameKey | null;
  rename(key: RenameKey | null): void;
}

const OverlaysContext = createContext<Overlays | null>(null);

export function useOverlays(): Overlays {
  const overlays = use(OverlaysContext);
  if (!overlays) throw new Error("OverlaysProvider is missing.");
  return overlays;
}

/** Shows a dialog as a modal window, and counts it as open while it is on the page. */
export function useModalDialog(ref: RefObject<HTMLDialogElement | null>) {
  const { holdModal } = useOverlays();
  // Closing before React removes the dialog lets the browser give focus back to the opener.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.showModal();
    // An open sheet makes the page inert. This keeps the dialog usable above it.
    const release = bindPersistentLayer(element);
    const letGo = holdModal();
    return () => {
      letGo();
      release();
      element.close();
    };
  }, [ref, holdModal]);
}

/** The point just under an element, for a menu that drops from a button. */
export function below(element: Element): Point {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.bottom + 4 };
}

/**
 * The point beside the sidebar, so the canvas stays in sight under a panel.
 * With a button of the sidebar, the point is level with the bottom of that button.
 * The layer then moves the panel up until it fits, so the panel ends by the button.
 */
export function besideSidebar(by?: Element): Point {
  const sidebar = document.querySelector('[data-sidebar="sidebar"]')?.getBoundingClientRect();
  return { x: (sidebar?.right ?? 0) + 8, y: by?.getBoundingClientRect().bottom ?? 16 };
}

const TOAST_MS = 6000;

/** Stands for the question in the set of open modal windows. */
const QUESTION = Symbol("question");

export function OverlaysProvider({ children }: { children: ReactNode }) {
  const [layer, setLayer] = useState<{
    id: number;
    at: Point;
    content: ReactNode;
    isMenu: boolean;
  } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [toast, setToast] = useState<{ message: string; action?: ToastAction } | null>(null);
  const [renaming, setRenaming] = useState<RenameKey | null>(null);
  const answer = useRef<(confirmed: boolean) => void>(() => {});
  const modals = useRef(new Set<symbol>());
  const nextId = useRef(0);

  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const actions = useMemo(() => {
    const show = (at: Point, content: ReactNode, isMenu: boolean) => {
      nextId.current += 1;
      setLayer({ id: nextId.current, at, content, isMenu });
    };
    const close = () => setLayer(null);
    const showItems = (at: Point, groups: ItemGroup[]) => {
      // A group with no item would draw a line with nothing under it, and no group an empty box.
      const filled = groups.filter((group) => group.items.length > 0);
      if (filled.length > 0) show(at, <MenuList groups={filled} onDone={close} />, true);
    };
    return {
      popover: (at: Point, content: ReactNode) => show(at, content, false),
      close,
      closeMenu: () => setLayer((open) => (open?.isMenu ? null : open)),
      menu: (at: Point, groups: MenuGroup[]) =>
        showItems(
          at,
          groups.map(({ title, items }) => ({
            title,
            items: items.map((item): MenuItem =>
              "items" in item
                ? { label: item.label, onSelect: () => showItems(at, [{ items: item.items }]) }
                : item,
            ),
          })),
        ),
      holdModal: () => {
        const held = Symbol("modal");
        modals.current.add(held);
        return () => {
          modals.current.delete(held);
        };
      },
      isModalOpen: () => modals.current.size > 0,
      confirm: (asked: Question) => {
        // Added here, because the dialog holds its own entry only after it is drawn.
        modals.current.add(QUESTION);
        setQuestion(asked);
        return new Promise<boolean>((resolve) => {
          answer.current = resolve;
        });
      },
      toast: (message: string, action?: ToastAction) => setToast({ message, action }),
      rename: setRenaming,
    };
  }, []);
  const overlays = useMemo(() => ({ ...actions, renaming }), [actions, renaming]);

  const settle = (confirmed: boolean) => {
    modals.current.delete(QUESTION);
    setQuestion(null);
    answer.current(confirmed);
  };

  return (
    <OverlaysContext value={overlays}>
      {children}
      {layer && (
        <Layer key={layer.id} at={layer.at} asking={question !== null} onClosed={actions.close}>
          {layer.content}
        </Layer>
      )}
      {question && <ConfirmDialog question={question} onSettle={settle} />}
      {toast !== null && (
        <div className="toast" role="alert">
          {toast.message}
          {toast.action && (
            <Button
              variant="outline"
              // The message is dark on a light page and light on a dark one, so the button takes its colours from the message.
              className="border-current bg-transparent hover:bg-current/15 hover:text-inherit dark:border-current dark:bg-transparent dark:hover:bg-current/15"
              onClick={() => {
                // Closed first, so a message that the action shows stays.
                setToast(null);
                toast.action?.onSelect();
              }}
            >
              {toast.action.label}
            </Button>
          )}
        </div>
      )}
    </OverlaysContext>
  );
}

function Layer(props: {
  at: Point;
  /** A question stands above the layer, and its answer must not close the layer that asked. */
  asking: boolean;
  onClosed: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(props.at);
  // A ref, so a question that opens or closes does not run the effect again and move the focus.
  const asking = useRef(props.asking);
  useEffect(() => {
    asking.current = props.asking;
  }, [props.asking]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.showPopover();
    const place = () => {
      const rect = element.getBoundingClientRect();
      setAt({
        x: Math.max(8, Math.min(props.at.x, innerWidth - rect.width - 8)),
        y: Math.max(8, Math.min(props.at.y, innerHeight - rect.height - 8)),
      });
    };
    place();
    // A panel grows when its content arrives, and must stay on the page.
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [props.at]);

  // The browser's own dismissal closes a popover on the pointer release that
  // follows a right click, so the layer listens for the next press instead.
  const { onClosed } = props;
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (asking.current) return;
      if (event.target instanceof Node && !ref.current?.contains(event.target)) onClosed();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || asking.current) return;
      // A prevented Escape does not reach the sheet underneath, so only the layer closes.
      event.preventDefault();
      onClosed();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    // An open sheet makes the page inert. This keeps the layer usable above it.
    const release = ref.current ? bindPersistentLayer(ref.current) : undefined;
    ref.current?.querySelector<HTMLElement>("button, input, textarea")?.focus();
    return () => {
      release?.();
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClosed]);

  return (
    <div ref={ref} popover="manual" className="layer" style={{ left: at.x, top: at.y }}>
      {props.children}
    </div>
  );
}

function stepThroughMenu(event: KeyboardEvent<HTMLDivElement>) {
  const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (delta === 0) return;
  event.preventDefault();
  const buttons = [...event.currentTarget.querySelectorAll("button")];
  const index = buttons.findIndex((button) => button === document.activeElement);
  buttons[(index + delta + buttons.length) % buttons.length]?.focus();
}

const keyOf = (item: MenuItem) => item.id ?? item.label;

function MenuList({ groups, onDone }: { groups: ItemGroup[]; onDone: () => void }) {
  const button = (item: MenuItem) => (
    <button
      key={keyOf(item)}
      type="button"
      role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={item.checked}
      aria-disabled={item.disabled || undefined}
      className={item.danger ? "danger" : undefined}
      onClick={() => {
        if (item.disabled) return;
        onDone();
        item.onSelect();
      }}
    >
      <CheckMark checked={item.checked} />
      {item.label}
    </button>
  );

  return (
    <div className="menu" role="menu" tabIndex={-1} onKeyDown={stepThroughMenu}>
      {groups.map((group) => (
        <fieldset
          // Two groups can have one title: a library can have the name "Libraries".
          key={group.items.map(keyOf).join("\n")}
          className="menu-group"
          aria-label={group.title}
        >
          {group.title !== undefined && (
            <p className="menu-title" aria-hidden="true">
              {group.title}
            </p>
          )}
          {group.items.map(button)}
        </fieldset>
      ))}
    </div>
  );
}

function ConfirmDialog(props: { question: Question; onSettle: (confirmed: boolean) => void }) {
  const { question, onSettle } = props;
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);

  return (
    <dialog ref={ref} className="confirm" onCancel={() => onSettle(false)}>
      <h2>{question.title}</h2>
      {question.body && <p>{question.body}</p>}
      {question.details}
      <div className="confirm-actions">
        <Button variant="outline" onClick={() => onSettle(false)}>
          {question.cancel ?? "Cancel"}
        </Button>
        <Button
          variant={question.danger ? "destructive" : "default"}
          onClick={() => onSettle(true)}
        >
          {question.action}
        </Button>
      </div>
    </dialog>
  );
}
