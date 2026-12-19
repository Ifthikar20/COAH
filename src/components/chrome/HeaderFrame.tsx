"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

/**
 * The interactive part of the header: the phone menu. Everything else in the
 * header is rendered on the server and passed in as children.
 *
 * Below 810px the bar is clipped to its first row. Opening the menu lets the
 * bar grow (with a spring, in chrome.css) to show the page links underneath.
 * Without JavaScript the links are simply shown: see the <noscript> rule in
 * SiteHeader.tsx.
 */

type Menu = {
  open: boolean;
  toggle: () => void;
  menuId: string;
};

const MenuContext = createContext<Menu | null>(null);

/** Where the tablet layout starts; keep in step with the media queries in chrome.css. */
const WIDE_LAYOUT = "(min-width: 810px)";

/** The reference closes its menu this long after a link is tapped. */
const CLOSE_AFTER_LINK_MS = 100;

export function HeaderFrame({ className, children }: { className?: string; children: ReactNode }) {
  // Generated, not fixed: the framework can keep the page just left in the document, hidden, with its own header.
  const menuId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);

  const setMenu = useCallback((next: boolean) => {
    const header = headerRef.current;
    // The bar animates between two fixed heights, so the open height is measured, not "auto".
    if (header) header.style.setProperty("--menu-height", `${header.scrollHeight}px`);
    setOpen(next);
  }, []);

  const toggle = useCallback(() => setMenu(!open), [open, setMenu]);

  // Leaving the phone layout closes the menu, so the button never claims to be expanded while hidden.
  useEffect(() => {
    const wide = window.matchMedia(WIDE_LAYOUT);
    const onChange = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  // A page that is left (or kept, hidden, for the Back button) while a close is pending closes at once.
  useEffect(
    () => () => {
      if (closeTimer.current === null) return;
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
      setOpen(false);
    },
    [],
  );

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || !open) return;
    setMenu(false);
    // Focus goes back to the button: the link it may have been on is about to be hidden.
    event.currentTarget.querySelector<HTMLButtonElement>(`[aria-controls="${menuId}"]`)?.focus();
  }

  // Tabbing past the last link closes the menu, so it does not stay open over the page.
  function onBlur(event: FocusEvent<HTMLElement>) {
    const next = event.relatedTarget;
    if (open && next instanceof Node && !event.currentTarget.contains(next)) setMenu(false);
  }

  function onClick(event: MouseEvent<HTMLElement>) {
    if (!open || !(event.target instanceof Element) || !event.target.closest("a")) return;
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setMenu(false);
    }, CLOSE_AFTER_LINK_MS);
  }

  return (
    <MenuContext value={{ open, toggle, menuId }}>
      <header
        ref={headerRef}
        className={className}
        data-menu={open ? "open" : "closed"}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onClick={onClick}
      >
        {children}
      </header>
    </MenuContext>
  );
}

/** The page links. On a phone this is the region the menu button opens and closes. */
export function MenuRegion({
  className,
  label,
  children,
}: {
  className?: string;
  label: string;
  children: ReactNode;
}) {
  const menu = use(MenuContext);
  if (!menu) throw new Error("MenuRegion must be rendered inside HeaderFrame.");

  return (
    <nav id={menu.menuId} className={className} aria-label={label}>
      {children}
    </nav>
  );
}

/** The phone menu button: three lines that slide out for a cross while the menu is open. */
export function MenuButton({ label }: { label: string }) {
  const menu = use(MenuContext);
  if (!menu) throw new Error("MenuButton must be rendered inside HeaderFrame.");

  return (
    <button
      type="button"
      className="menu-button"
      aria-expanded={menu.open}
      aria-controls={menu.menuId}
      onClick={menu.toggle}
    >
      <span className="visually-hidden">{label}</span>
      <span className="menu-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </span>
    </button>
  );
}
