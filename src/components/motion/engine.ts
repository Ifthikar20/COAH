/**
 * The motion runtime: plain browser code, started once by <MotionRuntime>.
 *
 * It does four things and nothing else:
 *  1. finds the elements the motion primitives marked with `data-m`, as they
 *     appear (first load, streamed content, client-side navigation);
 *  2. holds the in-view ones in their start state and plays their entrance
 *     when half of an element is visible, once (one IntersectionObserver);
 *  3. drives the two scroll-linked effects from one passive scroll listener,
 *     at most once per animation frame, from cached positions (no layout is
 *     read while scrolling);
 *  4. smooths mouse-wheel scrolling with lenis on devices with a fine pointer.
 *
 * It never writes an attribute, a class or an inline style on an element that
 * React rendered: every effect is a Web Animations API animation (held paused
 * in its start state, then played, or scrubbed by setting its current time).
 * So it can start before every part of the page has hydrated (streamed
 * Suspense boundaries hydrate later) without React ever seeing a difference
 * between the server's HTML and its own. Until it takes over, the start
 * states are held by CSS (see section 2 of src/app/styles/motion.css), which
 * lets go by itself after a failsafe delay if the script never arrives.
 *
 * Timings and curves are read from the tokens in motion.css. Under "reduce
 * motion" nothing here runs: the page is static and scrolling is the
 * browser's own.
 */

import type Lenis from "lenis";

type Kind = "rise" | "blur" | "lines" | "scrub" | "panel";

type ScrubTextItem = {
  kind: "scrub";
  el: HTMLElement;
  /** One paused animation per character, from the resting strength to full; its time is 0 to 1. */
  chars: Animation[];
  top: number;
  height: number;
  /** Lit characters at the last update, as a fraction (3.5 = three and a half). */
  lit: number | null;
};

type ScrubPanelItem = {
  kind: "panel";
  el: HTMLElement;
  /** Paused animations of the tile and the parts that close in; their time is 0 to 1. */
  parts: Animation[];
  top: number;
  progress: number | null;
};

type ScrubItem = ScrubTextItem | ScrubPanelItem;

type Tokens = {
  easeStd: string;
  easeTeam: string;
  springSoft: string;
  durLoad: number;
  durInView: number;
  durSpringSoft: number;
  delayInView: number;
  staggerWord: number;
  staggerBlur: number;
  riseToken: string;
  riseBlock: string;
  statementRest: number;
};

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
/** The closing panel's headline and button start this far from their places (the reference's 100px). */
const PANEL_TRAVEL = 100;
/** Keys that scroll the page or move focus: a wheel glide in progress gives way to them. */
const SCROLL_KEYS = new Set([" ", "Spacebar", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", "Tab"]);
/** The CSS animations that hold a start state until the runtime takes over (motion.css, section 2). */
const HOLDS = new Set(["m-hold", "m-hold-dim"]);
const FALLBACK_EASE = "cubic-bezier(0.44, 0, 0.56, 1)";

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

function readMs(style: CSSStyleDeclaration, name: string, fallback: number): number {
  const raw = style.getPropertyValue(name).trim();
  const value = parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return raw.endsWith("ms") ? value : raw.endsWith("s") ? value * 1000 : value;
}

function readTokens(): Tokens {
  const style = getComputedStyle(document.documentElement);
  const text = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const rest = parseFloat(style.getPropertyValue("--opacity-statement-rest"));
  return {
    easeStd: text("--ease-std", FALLBACK_EASE),
    easeTeam: text("--ease-team", FALLBACK_EASE),
    springSoft: text("--spring-soft", FALLBACK_EASE),
    durLoad: readMs(style, "--dur-load", 800),
    durInView: readMs(style, "--dur-in-view", 600),
    durSpringSoft: readMs(style, "--dur-spring-soft", 380),
    delayInView: readMs(style, "--delay-in-view", 200),
    staggerWord: readMs(style, "--stagger-word", 200),
    staggerBlur: readMs(style, "--stagger-blur", 50),
    riseToken: text("--rise-token", "10px"),
    riseBlock: text("--rise-block", "40px"),
    statementRest: Number.isFinite(rest) ? rest : 0.4,
  };
}

/** Starts an animation; a curve this browser cannot read falls back to the standard ease. */
function animate(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
  try {
    return el.animate(keyframes, options);
  } catch {
    return el.animate(keyframes, { ...options, easing: FALLBACK_EASE });
  }
}

/*
 * Kept across restarts of the runtime (React runs effects twice in development;
 * "reduce motion" can be switched on and off): which elements the runtime has
 * taken over from their CSS hold, and which have had their entrance.
 */
const taken = new WeakSet<Element>();
const entered = new WeakSet<Element>();

/** Lets go of the CSS hold on an element (after its replacement has been put in place). */
function dropHolds(el: Element) {
  taken.add(el);
  for (const animation of el.getAnimations()) {
    if ("animationName" in animation && HOLDS.has((animation as CSSAnimation).animationName)) animation.cancel();
  }
}

/** Whether an entrance is still to come: not had yet, and still held (by CSS or, before a restart, by the runtime). */
function awaitsEntrance(el: Element) {
  if (entered.has(el)) return false;
  // If the failsafe has already let it show (the scripts were slow), leave it alone.
  return taken.has(el) || parseFloat(getComputedStyle(el).opacity) <= 0.01;
}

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
  let tokens: Tokens | null = null;
  let observer: IntersectionObserver | null = null;
  let mutations: MutationObserver | null = null;
  let resizes: ResizeObserver | null = null;
  /** Everything the runtime has looked at, so nothing is armed twice. */
  let seen = new WeakSet<Element>();
  /** In-view elements waiting for their moment, with the entrance to play then. */
  const waiting = new Map<Element, () => void>();
  /** Every animation the runtime made, so that it can hand the page back untouched. */
  const owned = new Set<Animation>();
  let scrubs: ScrubItem[] = [];
  let frame = 0;
  let scanQueued = 0;
  let stale = false;
  let path = window.location.pathname;
  let loadingLenis = false;
  let windowHeight = window.innerHeight;
  let maxScroll = 0;

  /** Keeps track of an animation until it has played out (scrubbed ones never do: they are let go in stop()). */
  function own(animation: Animation): Animation {
    owned.add(animation);
    animation.addEventListener("finish", () => owned.delete(animation));
    return animation;
  }

  /* ------------------------------------------------------------ in view */

  function onIntersect(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      const el = entry.target;
      const play = waiting.get(el);
      if (!play) continue;
      if (!el.isConnected) {
        release(el);
        continue;
      }
      // Already scrolled past (a page opened at an anchor, a restored scroll position): show it, no entrance.
      if (!entry.isIntersecting && entry.boundingClientRect.bottom <= 0) {
        release(el);
        entered.add(el);
        for (const animation of el.getAnimations()) if (owned.has(animation)) animation.cancel();
        continue;
      }
      if (!entry.isIntersecting) continue;
      const height = entry.rootBounds?.height ?? window.innerHeight;
      if (entry.intersectionRatio >= IN_VIEW_RATIO || entry.intersectionRect.height >= height * IN_VIEW_WINDOW_SHARE) {
        release(el);
        play();
      }
    }
  }

  function release(el: Element) {
    observer?.unobserve(el);
    waiting.delete(el);
  }

  /** Holds `el` in its entrance's start state (the paused animation) and plays it when it comes into view. */
  function armInView(el: HTMLElement, kind: "rise" | "blur", t: Tokens) {
    let entrance: Animation;
    if (kind === "rise") {
      const delay = t.delayInView + readMs(getComputedStyle(el), "--m-delay", 0);
      entrance = animate(
        el,
        [{ opacity: 0.001, transform: `translateY(${t.riseBlock})` }, { opacity: 1, transform: "none" }],
        {
          duration: t.durInView,
          delay,
          easing: el.getAttribute("data-ease") === "heavy" ? t.easeTeam : t.easeStd,
          fill: "backwards",
        },
      );
    } else {
      // The row springs up 40px while its words sharpen in, 50ms apart.
      entrance = animate(
        el,
        [{ opacity: 0.001, transform: `translateY(${t.riseBlock})` }, { opacity: 1, transform: "none" }],
        { duration: t.durSpringSoft, easing: t.springSoft, fill: "backwards" },
      );
    }
    entrance.pause();
    own(entrance);
    dropHolds(el);

    waiting.set(el, () => {
      entered.add(el);
      entrance.play();
      if (kind === "blur") {
        el.querySelectorAll(":scope > .m-w").forEach((word, index) => {
          own(
            animate(
              word,
              [
                { opacity: 0.001, filter: "blur(10px)", transform: `translateY(${t.riseToken})` },
                { opacity: 1, filter: "none", transform: "none" },
              ],
              { duration: t.durLoad, delay: index * t.staggerBlur, easing: t.easeStd, fill: "backwards" },
            ),
          );
        });
      }
    });
    observer?.observe(el);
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

  /** Sets a scrubbed animation to `time` (0 to 1); at the end it is let go, so nothing lingers on the element. */
  function seek(animation: Animation, time: number) {
    if (time >= 1) {
      if (animation.playState !== "idle") animation.cancel();
    } else {
      // On an idle animation this also puts it back in place, paused.
      animation.currentTime = time;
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
        for (let index = from; index < to; index++) seek(item.chars[index], clamp01(lit - index));
        item.lit = lit;
      } else {
        // 0 when the top edge is at the bottom of the window, 1 when it reaches the top
        // (or when the page cannot scroll any further).
        const start = item.top - windowHeight;
        const end = Math.min(item.top, maxScroll);
        const progress = end > start ? clamp01((scrollY - start) / (end - start)) : 1;
        if (progress === item.progress) continue;
        for (const part of item.parts) seek(part, progress);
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

  /** A paused, linear animation whose time runs 0 to 1: the scroll position sets it. */
  function scrubbed(el: Element, keyframes: Keyframe[]): Animation {
    const animation = el.animate(keyframes, { duration: 1, easing: "linear", fill: "both" });
    animation.pause();
    return animation;
  }

  function panelParts(el: HTMLElement): Animation[] {
    const children = Array.from(el.children);
    const tiles = [
      ...children.filter((child) => child.classList.contains("m-panel-tile")),
      ...el.querySelectorAll("[data-m-part='tile']"),
    ];
    const free = children.filter((child) => !child.classList.contains("m-panel-tile") && !child.hasAttribute("data-m-part"));
    // The reference's headline rises 100px into place while the tile grows. Its button comes down to meet
    // it, but there an image sits between the two; here nothing does, so the content rises as one group
    // (a button coming down would run into the headline).
    const fromBelow = [...free, ...el.querySelectorAll("[data-m-part='from-below']")];
    const fromAbove = [...el.querySelectorAll("[data-m-part='from-above']")];
    return [
      ...tiles.map((tile) =>
        scrubbed(tile, [
          { opacity: 0.5, transform: "scale(0.2)" },
          { opacity: 1, transform: "scale(1)" },
        ]),
      ),
      ...fromBelow.map((part) =>
        scrubbed(part, [{ transform: `translateY(${PANEL_TRAVEL}px)` }, { transform: "translateY(0)" }]),
      ),
      ...fromAbove.map((part) =>
        scrubbed(part, [{ transform: `translateY(${-PANEL_TRAVEL}px)` }, { transform: "translateY(0)" }]),
      ),
    ];
  }

  /* --------------------------------------------------- finding elements */

  function queueScan() {
    if (scanQueued === 0) scanQueued = window.requestAnimationFrame(scan);
  }

  function scan() {
    scanQueued = 0;
    if (!active) return;
    const t = (tokens ??= readTokens());

    if (window.location.pathname !== path) {
      path = window.location.pathname;
      // The header does not drop in again and title words start sooner (see motion.css).
      // <html> is hydrated before this runtime starts, and React never re-renders it.
      root.setAttribute("data-m-nav", "");
      state.lenis?.reset();
    }

    for (const el of waiting.keys()) if (!el.isConnected) release(el);
    for (const animation of owned) {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (!target?.isConnected) owned.delete(animation);
    }
    if (scrubs.some((item) => !item.el.isConnected)) scrubs = scrubs.filter((item) => item.el.isConnected);

    const fresh = Array.from(document.querySelectorAll<HTMLElement>("[data-m]")).filter((el) => !seen.has(el));
    if (fresh.length === 0) return;

    // Read everything first ...
    const found = fresh.map((el) => {
      const kind = el.getAttribute("data-m") as Kind;
      if (kind === "rise" || kind === "blur") {
        return { el, kind, shown: !awaitsEntrance(el) };
      }
      if (kind === "lines") {
        const words = Array.from(el.querySelectorAll<HTMLElement>(":scope > .m-w"));
        const shown = words.length === 0 || entered.has(el) || !awaitsEntrance(words[0]);
        return { el, kind, shown, words, tops: words.map((word) => word.offsetTop) };
      }
      return { el, kind };
    });

    // ... then write (animations only; the elements themselves are never touched).
    let addedScrub = false;
    for (const item of found) {
      const { el } = item;
      seen.add(el);
      if (item.kind === "rise" || item.kind === "blur") {
        if (!item.shown) armInView(el, item.kind, t);
      } else if (item.kind === "lines") {
        if (item.shown) continue;
        // Words are grouped by the line they are on, and the lines come in 200ms apart.
        let line = -1;
        let lastTop: number | null = null;
        let last: Animation | null = null;
        item.words.forEach((word, index) => {
          const top = item.tops[index];
          if (top !== lastTop) {
            lastTop = top;
            line++;
          }
          last = own(
            animate(
              word,
              [
                { opacity: 0.001, transform: `translateY(${t.riseToken})` },
                { opacity: 1, transform: "none" },
              ],
              {
                duration: t.durLoad,
                delay: Math.min(line, MAX_LINES) * t.staggerWord,
                easing: t.easeStd,
                fill: "backwards",
              },
            ),
          );
          dropHolds(word);
        });
        // Had once it has played out; if the runtime stops before that, it runs again on restart.
        (last as Animation | null)?.addEventListener("finish", () => entered.add(el));
      } else if (item.kind === "scrub") {
        const chars = Array.from(el.querySelectorAll<HTMLElement>(".m-c")).map((char) => {
          const animation = scrubbed(char, [{ opacity: t.statementRest }, { opacity: 1 }]);
          dropHolds(char);
          return animation;
        });
        chars.forEach(own);
        scrubs.push({ kind: "scrub", el, chars, top: 0, height: 0, lit: null });
        resizes?.observe(el);
        addedScrub = true;
      } else if (item.kind === "panel") {
        const parts = panelParts(el);
        parts.forEach(own);
        scrubs.push({ kind: "panel", el, parts, top: 0, progress: null });
        resizes?.observe(el);
        addedScrub = true;
      }
    }

    if (addedScrub) {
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
    tokens = null;

    observer = new IntersectionObserver(onIntersect, {
      threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
    });
    resizes = new ResizeObserver(onLayoutChange);
    resizes.observe(document.body);
    mutations = new MutationObserver(queueScan);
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
    if (scanQueued !== 0) window.cancelAnimationFrame(scanQueued);
    frame = scanQueued = 0;

    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onLayoutChange);
    window.removeEventListener("keydown", onKeyDown, { capture: true });
    window.removeEventListener("focusin", letGo, { capture: true });
    window.removeEventListener("hashchange", letGo);
    window.removeEventListener("popstate", letGo);

    // Hand everything back in its finished state; it is looked at again if motion comes back.
    for (const animation of Array.from(owned)) animation.cancel();
    owned.clear();
    scrubs = [];
    seen = new WeakSet();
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
