/**
 * The motion runtime: plain browser code, started once by <MotionRuntime>.
 *
 * It does four things and nothing else:
 *  1. finds the elements the motion primitives marked with `data-m`, as they
 *     appear (first load, streamed content, client-side navigation);
 *  2. watches the in-view ones with one IntersectionObserver and sets
 *     `data-m-in` when half of an element is visible, once;
 *  3. drives the two scroll-linked effects from one passive scroll listener,
 *     at most once per animation frame, from cached positions (no layout is
 *     read while scrolling);
 *  4. smooths mouse-wheel scrolling with lenis on devices with a fine pointer.
 *
 * All styling is in src/app/styles/motion.css. Under "reduce motion" nothing
 * here runs: the page is static and scrolling is the browser's own.
 */

import type Lenis from "lenis";

type Kind = "rise" | "blur" | "lines" | "scrub" | "panel";

type ScrubTextItem = {
  kind: "scrub";
  el: HTMLElement;
  chars: HTMLElement[];
  rest: number;
  top: number;
  height: number;
  /** Lit characters at the last update, as a fraction (3.5 = three and a half). */
  lit: number | null;
};

type ScrubPanelItem = {
  kind: "panel";
  el: HTMLElement;
  top: number;
  progress: number | null;
};

type ScrubItem = ScrubTextItem | ScrubPanelItem;

type MotionWindow = Window & { __coahMotion?: { lenis: Lenis | null } };

const REDUCE = "(prefers-reduced-motion: reduce)";
/** A mouse or trackpad is the main pointer: the only case in which the wheel is smoothed. */
const FINE_POINTER = "(hover: hover) and (pointer: fine)";
/** In view = half of the element, or (for very tall elements) this share of the window height. */
const IN_VIEW_RATIO = 0.5;
const IN_VIEW_WINDOW_SHARE = 0.4;
/** The statement lights up while its top goes from 80% of the window height to its bottom at 30%. */
const SCRUB_START = 0.8;
const SCRUB_END = 0.3;
/** Headline lines are 200ms apart; a very long cascade is cut off here. */
const MAX_LINES = 8;
/** Keys that scroll the page or move focus: a wheel glide in progress gives way to them. */
const SCROLL_KEYS = new Set([" ", "Spacebar", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", "Tab"]);

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

export function startMotion(options: { smoothScroll: boolean }): () => void {
  const win = window as MotionWindow;
  if (win.__coahMotion) return () => {};
  const state: { lenis: Lenis | null } = { lenis: null };
  win.__coahMotion = state;

  const root = document.documentElement;
  const reduce = window.matchMedia(REDUCE);
  const finePointer = window.matchMedia(FINE_POINTER);

  let disposed = false;
  let active = false;
  let observer: IntersectionObserver | null = null;
  let mutations: MutationObserver | null = null;
  let resizes: ResizeObserver | null = null;
  const waiting = new Set<Element>();
  let scrubs: ScrubItem[] = [];
  let frame = 0;
  let stale = false;
  let path = window.location.pathname;
  let loadingLenis = false;
  let windowHeight = window.innerHeight;
  let maxScroll = 0;

  /* ------------------------------------------------------------ in view */

  function onIntersect(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      const el = entry.target;
      if (!el.isConnected) {
        release(el);
        continue;
      }
      // Already scrolled past (a page opened at an anchor, a restored scroll position): show it, no entrance.
      if (!entry.isIntersecting && entry.boundingClientRect.bottom <= 0) {
        el.setAttribute("data-m-in", "0");
        release(el);
        continue;
      }
      if (!entry.isIntersecting) continue;
      const windowHeight = entry.rootBounds?.height ?? window.innerHeight;
      if (
        entry.intersectionRatio >= IN_VIEW_RATIO ||
        entry.intersectionRect.height >= windowHeight * IN_VIEW_WINDOW_SHARE
      ) {
        el.setAttribute("data-m-in", "1");
        release(el);
      }
    }
  }

  function release(el: Element) {
    observer?.unobserve(el);
    waiting.delete(el);
  }

  /* ------------------------------------------------------ scroll-linked */

  /** The only place where layout is read for the scroll-linked effects. */
  function measureAll() {
    stale = false;
    scrubs = scrubs.filter((item) => item.el.isConnected);
    const scrollY = window.scrollY;
    windowHeight = window.innerHeight;
    maxScroll = Math.max(0, root.scrollHeight - windowHeight);
    for (const item of scrubs) {
      const rect = item.el.getBoundingClientRect();
      item.top = rect.top + scrollY;
      if (item.kind === "scrub") item.height = rect.height;
    }
  }

  /** Writes only: positions come from the cache, the scroll offset is the one value read. */
  function update() {
    const scrollY = window.scrollY;

    for (const item of scrubs) {
      if (item.kind === "scrub") {
        // From "top edge at 80% of the window" to "bottom edge at 30%"; a block too close to
        // the end of the page to get there finishes when the page does.
        const start = item.top - SCRUB_START * windowHeight;
        const end = Math.min(item.top + item.height - SCRUB_END * windowHeight, maxScroll);
        const progress = end > start ? clamp01((scrollY - start) / (end - start)) : 1;
        const count = item.chars.length;
        const lit = progress * count;
        if (lit === item.lit) continue;
        const from = item.lit === null ? 0 : Math.max(0, Math.floor(Math.min(item.lit, lit)) - 1);
        const to = item.lit === null ? count : Math.min(count, Math.ceil(Math.max(item.lit, lit)) + 1);
        for (let index = from; index < to; index++) {
          const strength = item.rest + (1 - item.rest) * clamp01(lit - index);
          item.chars[index].style.opacity = strength >= 1 ? "" : strength.toFixed(3);
        }
        item.lit = lit;
      } else {
        // 0 when the top edge is at the bottom of the window, 1 when it reaches the top
        // (or when the page cannot scroll any further).
        const start = item.top - windowHeight;
        const end = Math.min(item.top, maxScroll);
        const progress = end > start ? clamp01((scrollY - start) / (end - start)) : 1;
        if (progress === item.progress) continue;
        item.el.style.setProperty("--m-p", progress.toFixed(4));
        item.el.toggleAttribute("data-m-moving", progress > 0 && progress < 1);
        item.progress = progress;
      }
    }
  }

  function onFrame() {
    frame = 0;
    if (!active) return;
    if (stale) measureAll();
    update();
  }

  function requestFrame() {
    if (frame === 0 && scrubs.length > 0) frame = window.requestAnimationFrame(onFrame);
  }

  function onScroll() {
    // Something other than the wheel moved the page while a smoothed scroll was still gliding
    // (keyboard, an anchor, find-in-page, focus, the scrollbar): let go at once, the page stays put.
    const lenis = state.lenis;
    if (lenis && lenis.isScrolling === "smooth" && Math.abs(window.scrollY - lenis.animatedScroll) > 2) {
      lenis.reset();
    }
    requestFrame();
  }

  function onLayoutChange() {
    stale = true;
    requestFrame();
  }

  /* --------------------------------------------------- finding elements */

  function scan() {
    if (!active) return;

    if (window.location.pathname !== path) {
      path = window.location.pathname;
      // The header does not drop in again and title words start sooner (see motion.css).
      root.setAttribute("data-m-nav", "");
      state.lenis?.reset();
    }

    for (const el of waiting) if (!el.isConnected) release(el);
    if (scrubs.some((item) => !item.el.isConnected)) scrubs = scrubs.filter((item) => item.el.isConnected);

    const fresh = Array.from(document.querySelectorAll<HTMLElement>("[data-m]:not([data-m-armed])"));
    if (fresh.length === 0) return;

    // Read everything first ...
    const found = fresh.map((el) => {
      const kind = el.getAttribute("data-m") as Kind;
      if (kind === "rise" || kind === "blur") {
        // If the failsafe has already let it show (the scripts were slow), leave it alone.
        return { el, kind, shown: parseFloat(getComputedStyle(el).opacity) > 0.01 };
      }
      if (kind === "lines") {
        const words = Array.from(el.querySelectorAll<HTMLElement>(":scope > .m-w"));
        const shown = words.length === 0 || parseFloat(getComputedStyle(words[0]).opacity) > 0.01;
        return { el, kind, shown, words, tops: words.map((word) => word.offsetTop) };
      }
      if (kind === "scrub") {
        const rest = parseFloat(getComputedStyle(el).getPropertyValue("--opacity-statement-rest"));
        return { el, kind, rest: Number.isFinite(rest) ? rest : 0.4 };
      }
      if (kind === "panel") {
        return { el, kind, background: getComputedStyle(el).backgroundColor };
      }
      return { el, kind: null };
    });

    // ... then write.
    for (const item of found) {
      const { el } = item;
      el.setAttribute("data-m-armed", "");
      if (item.kind === "rise" || item.kind === "blur") {
        if (item.shown) {
          el.setAttribute("data-m-in", "0");
        } else if (!el.hasAttribute("data-m-in")) {
          waiting.add(el);
          observer?.observe(el);
        }
      } else if (item.kind === "lines") {
        let line = -1;
        let lastTop: number | null = null;
        item.words.forEach((word, index) => {
          const top = item.tops[index];
          if (top !== lastTop) {
            lastTop = top;
            line++;
          }
          word.style.setProperty("--m-line", String(Math.min(line, MAX_LINES)));
        });
        if (!el.hasAttribute("data-m-in")) el.setAttribute("data-m-in", item.shown ? "0" : "1");
      } else if (item.kind === "scrub") {
        const chars = Array.from(el.querySelectorAll<HTMLElement>(".m-c"));
        scrubs.push({ kind: "scrub", el, chars, rest: item.rest, top: 0, height: 0, lit: null });
        resizes?.observe(el);
      } else if (item.kind === "panel") {
        const { background } = item;
        if (background && background !== "transparent" && background !== "rgba(0, 0, 0, 0)") {
          el.style.setProperty("--m-panel-bg", background);
        }
        scrubs.push({ kind: "panel", el, top: 0, progress: null });
        resizes?.observe(el);
      }
    }

    if (scrubs.length > 0) {
      // New scroll-linked elements start in the right state in this same frame.
      measureAll();
      update();
    }
  }

  /* ---------------------------------------------------- smooth scrolling */

  function wantsSmoothScroll() {
    return options.smoothScroll && !reduce.matches && finePointer.matches;
  }

  /** Stops a glide in progress, so that whatever scrolls next (a key, focus, a jump) is not overruled. */
  function letGo() {
    const lenis = state.lenis;
    if (lenis && lenis.isScrolling === "smooth") lenis.reset();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (SCROLL_KEYS.has(event.key)) letGo();
  }

  async function syncSmoothScroll() {
    if (!wantsSmoothScroll()) {
      state.lenis?.destroy();
      state.lenis = null;
      return;
    }
    if (state.lenis || loadingLenis) return;
    loadingLenis = true;
    try {
      const { default: LenisClass } = await import("lenis");
      if (disposed || state.lenis || !wantsSmoothScroll()) return;
      state.lenis = new LenisClass({
        // The reference's feel: one wheel notch glides for two seconds on an exponential ease-out
        // (the library's default curve), half of the distance in the first quarter of a second.
        duration: 2,
        // Runs an animation frame loop only while a glide is in progress.
        autoRaf: true,
        smoothWheel: true,
        // Touch, keyboard and everything else scroll natively.
        syncTouch: false,
        smoothKeyboard: false,
        // Scrollable boxes inside the page (a wide table, a text area) keep their own scrolling.
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
      });
    } catch {
      // Without the library the page simply scrolls natively.
    } finally {
      loadingLenis = false;
    }
  }

  /* ---------------------------------------------------------- lifecycle */

  function start() {
    if (active || disposed) return;
    active = true;

    observer = new IntersectionObserver(onIntersect, {
      threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
    });
    resizes = new ResizeObserver(onLayoutChange);
    resizes.observe(document.body);
    mutations = new MutationObserver(scan);
    mutations.observe(document.body, { childList: true, subtree: true });

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onLayoutChange, { passive: true });
    window.addEventListener("keydown", onKeyDown, { capture: true, passive: true });
    window.addEventListener("focusin", letGo, { capture: true, passive: true });
    window.addEventListener("hashchange", letGo);
    window.addEventListener("popstate", letGo);

    scan();
  }

  function stop() {
    if (!active) return;
    active = false;

    observer?.disconnect();
    resizes?.disconnect();
    mutations?.disconnect();
    observer = resizes = mutations = null;
    waiting.clear();
    if (frame !== 0) window.cancelAnimationFrame(frame);
    frame = 0;

    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onLayoutChange);
    window.removeEventListener("keydown", onKeyDown, { capture: true });
    window.removeEventListener("focusin", letGo, { capture: true });
    window.removeEventListener("hashchange", letGo);
    window.removeEventListener("popstate", letGo);

    // Hand the scroll-linked elements back in their finished state.
    for (const item of scrubs) {
      if (item.kind === "scrub") for (const char of item.chars) char.style.opacity = "";
      else {
        item.el.style.removeProperty("--m-p");
        item.el.style.removeProperty("--m-panel-bg");
        item.el.removeAttribute("data-m-moving");
      }
    }
    scrubs = [];
    // Everything that was waiting is looked at again if motion comes back.
    for (const el of document.querySelectorAll("[data-m][data-m-armed]:not([data-m-in])")) {
      el.removeAttribute("data-m-armed");
    }
    for (const el of document.querySelectorAll('[data-m="scrub"], [data-m="panel"]')) {
      el.removeAttribute("data-m-armed");
    }
  }

  function onPreferenceChange() {
    if (reduce.matches) stop();
    else start();
    void syncSmoothScroll();
  }

  reduce.addEventListener("change", onPreferenceChange);
  finePointer.addEventListener("change", onPreferenceChange);
  onPreferenceChange();

  return () => {
    disposed = true;
    reduce.removeEventListener("change", onPreferenceChange);
    finePointer.removeEventListener("change", onPreferenceChange);
    stop();
    state.lenis?.destroy();
    state.lenis = null;
    if (win.__coahMotion === state) delete win.__coahMotion;
  };
}
