import { Fragment } from "react";
import type { ComponentPropsWithoutRef, CSSProperties, ElementType, ReactNode } from "react";
import * as siteContent from "@/content/site";
import { MotionClient } from "./runtime";

/**
 * Motion primitives: the Framer-style effects of the site, in one place.
 * Pages only import from this file; they never animate anything themselves.
 *
 * Every primitive is a Server Component that renders its content in full and
 * only adds classes, data attributes and custom properties. The styles are in
 * src/app/styles/motion.css; one small client runtime (<MotionRuntime>) wires
 * the in-view and scroll-linked effects. With JavaScript off, with "reduce
 * motion" switched on, or in print, everything is simply there.
 *
 * WHAT TO USE WHEN
 *
 * MotionRuntime   Mount once, in the root layout, anywhere inside <body>.
 *                 Wires in-view reveals, scroll-linked effects and smooth
 *                 wheel scrolling (switch: `motion.smoothScroll` in
 *                 src/content/site.ts; missing means on).
 *
 * RollText        The label of a link or button: on hover and on keyboard
 *                 focus each character rolls up one line while a copy comes in
 *                 from below. Put it INSIDE the <a> / <button>; the label must
 *                 be a short string (it does not wrap). `variant="nav"` is the
 *                 header timing. The element keeps the size of the plain text.
 *
 * RollLine        A whole line that rolls at once with the bouncy spring, for
 *                 the title of a card. Put it inside the card's link.
 *
 * TitleReveal     A heading that reveals itself when the page loads.
 *                 `mode="words"` (default): word by word, for titles.
 *                 `mode="lines"`: line by line, for a large intro sentence.
 *                 `mode="block"`: the whole heading rises once, for short
 *                 titles on utility pages. One per page top, not for body text.
 *
 * Reveal          Wraps a row, card or block: it fades in and rises 40px when
 *                 half of it is in view, once. `delay` (ms) staggers
 *                 neighbours (the reference uses 100ms steps for cards).
 *                 `ease="heavy"` is the slower start used for big cards.
 *                 Never give the sign-up form a long delay.
 *
 * BlurInText      The text of a bare list row: the row springs up and its
 *                 words sharpen in, 50ms apart, when it scrolls into view.
 *
 * ScrubText       One big statement: its characters go from faint to full
 *                 strength as the block travels through the window. Reversible,
 *                 tied to scrolling. Do not nest it inside <Reveal>.
 *
 * ScrubPanel      A closing call-to-action panel: give it a background colour
 *                 and a radius as usual; while its section scrolls up, a tile
 *                 in that colour scales 0.2 to 1 behind the content, the first
 *                 child comes down into place and the last one comes up.
 *                 To choose the parts yourself, mark descendants with
 *                 `data-m-part="from-above" | "from-below" | "tile" | "none"`.
 *                 Dark text only (the content is briefly outside the tile).
 *                 NEVER put a form inside it.
 *
 * motionClass     Class names for effects that need no wrapper:
 *                 `headerDrop` (the header's drop-in on page load), `card` +
 *                 `cardZoom` (card hover), `fadeLink` (footer links: half
 *                 strength at rest, full on hover and focus).
 *
 * TIMING TOKENS (defined in motion.css, usable in any style sheet)
 *   --ease-std, --ease-contact, --ease-team, --ease-navroll
 *   --spring-flat (no overshoot; 800ms or 400ms)
 *   --spring-soft + --dur-spring-soft (380ms): phone menu, cards, rows.
 *     Shorthand: `transition: height var(--transition-spring-soft);`
 *   --spring-softer + --dur-spring-softer (390ms): footer link fade-in
 *   --dur-load 800ms, --dur-in-view 600ms, --dur-hover 400ms
 * Wrap your own transitions in `@media (prefers-reduced-motion: no-preference)`.
 */

type Vars = CSSProperties & Record<`--${string}`, string | number>;

function cx(...names: (string | false | null | undefined)[]): string | undefined {
  const joined = names.filter(Boolean).join(" ");
  return joined === "" ? undefined : joined;
}

/** Splits on ordinary white space only, so words joined by a no-break space stay together. */
function splitWords(text: string): string[] {
  return text.split(/[ \t\r\n]+/).filter((word) => word !== "");
}

/** Each word in its own inline block, with real spaces in between: still plain text to readers and to copy and paste. */
function Words({ words }: { words: string[] }) {
  return words.map((word, index) => (
    <Fragment key={index}>
      {index > 0 ? " " : null}
      <span className="m-w" style={{ "--i": index } as Vars}>
        {word}
      </span>
    </Fragment>
  ));
}

/** Class names for effects that are applied with a class instead of a wrapper. */
export const motionClass = {
  /** On the header bar: fades in and drops 80px, 800ms after a 500ms delay, on a full page load only. */
  headerDrop: "m-header-drop",
  /** On a card's link; with `cardZoom` on the layer that fills the card's rounded frame. */
  card: "m-card",
  /** The layer inside a card frame that grows to 1.05 on hover or focus of the `card`. */
  cardZoom: "m-card-zoom",
  /** On a link over the dark footer: half strength at rest, full on hover and focus. */
  fadeLink: "m-fade-link",
} as const;

/** Shows everything at once when JavaScript is switched off. */
const noScriptStyles =
  ".m-header-drop,.m-words>.m-w,.m-lines>.m-w,.m-block,.m-rise,.m-blur,.m-blur>.m-w,.m-scrub .m-c" +
  "{opacity:1!important;filter:none!important;transform:none!important;animation:none!important}";

function smoothScrollSwitch(): boolean {
  // Read through a plain record so the build does not depend on the export being there yet.
  const content: Record<string, unknown> = siteContent;
  const config = content["motion"];
  if (typeof config === "object" && config !== null && "smoothScroll" in config) {
    return config.smoothScroll !== false;
  }
  return true;
}

/** Mount once in the root layout: wires the in-view and scroll-linked effects and smooth wheel scrolling. */
export function MotionRuntime() {
  return (
    <>
      <noscript>
        <style dangerouslySetInnerHTML={{ __html: noScriptStyles }} />
      </noscript>
      <MotionClient smoothScroll={smoothScrollSwitch()} />
    </>
  );
}

/**
 * Text whose characters roll up one line when the enclosing link or button is
 * hovered or focused. Put it INSIDE the link or button. `variant="nav"` uses
 * the header's timing.
 */
export function RollText({
  children,
  variant = "default",
}: {
  children: string;
  variant?: "nav" | "default";
}) {
  const label = String(children);
  const chars = Array.from(label);
  return (
    <span className="m-roll" data-variant={variant} style={{ "--n": Math.max(chars.length, 1) } as Vars}>
      <span className="m-roll-text">{label}</span>
      <span className="m-roll-chars" aria-hidden="true">
        {chars.map((char, index) => (
          <span key={index} data-c={char} style={{ "--i": index } as Vars} />
        ))}
      </span>
    </span>
  );
}

/**
 * A line that rolls up as a whole, with a slight bounce, when the enclosing
 * link is hovered or focused: the title of a card.
 */
export function RollLine({ children, className }: { children: string; className?: string }) {
  const label = String(children);
  return (
    <span className={cx("m-rollline", className)}>
      <span className="m-rollline-text">{label}</span>
      <span className="m-rollline-copy" aria-hidden="true" data-c={label} />
    </span>
  );
}

/**
 * A heading that reveals itself when the page loads: word by word
 * (`mode="words"`, for titles), line by line (`mode="lines"`, for intro
 * sentences) or as one rising block (`mode="block"`). Assistive technology
 * reads the text once, as written.
 */
export function TitleReveal({
  as: Tag = "h1",
  text,
  mode = "words",
  className,
  id,
}: {
  as?: "h1" | "h2" | "h3" | "p";
  text: string;
  mode?: "words" | "lines" | "block";
  className?: string;
  id?: string;
}) {
  if (mode === "block") {
    return (
      <Tag className={cx("m-block", className)} id={id}>
        {text}
      </Tag>
    );
  }

  const words = splitWords(text);

  if (mode === "lines") {
    return (
      <Tag className={cx("m-lines", className)} id={id} data-m="lines">
        <Words words={words} />
      </Tag>
    );
  }

  // 200ms between words, as measured; a long title shares 800ms so its last word is not kept waiting.
  const step = words.length > 5 ? Math.round(800 / (words.length - 1)) : null;
  return (
    <Tag
      className={cx("m-words", className)}
      id={id}
      style={step === null ? undefined : ({ "--m-step": `${step}ms` } as Vars)}
    >
      <Words words={words} />
    </Tag>
  );
}

/**
 * Fades and rises its content when it scrolls into view, once. `delay` (in
 * milliseconds) staggers neighbours. Never wrap the sign-up form in a long delay.
 */
export function Reveal<T extends ElementType = "div">({
  as,
  delay,
  ease,
  children,
  ...rest
}: {
  as?: T;
  delay?: number;
  /** `heavy` starts more slowly: the reference uses it for its large cards. */
  ease?: "standard" | "heavy";
  children: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "children">) {
  const Tag: ElementType = as ?? "div";
  const { className, style, ...others } = rest as { className?: string; style?: CSSProperties };
  const vars: CSSProperties | undefined =
    delay && delay > 0 ? ({ ...style, "--m-delay": `${Math.round(delay)}ms` } as Vars) : style;
  return (
    <Tag
      {...others}
      className={cx("m-rise", className)}
      style={vars}
      data-m="rise"
      data-ease={ease === "heavy" ? "heavy" : undefined}
    >
      {children}
    </Tag>
  );
}

/**
 * Big statement text whose characters go from faint to full strength as the
 * block scrolls through the viewport.
 */
export function ScrubText({
  as: Tag = "p",
  text,
  className,
}: {
  as?: "p" | "h2" | "h3";
  text: string;
  className?: string;
}) {
  // Characters stay inline, so words break and kern exactly as in plain text.
  // Readers get the sentence once, from the hidden copy; the split copy is for the eye.
  const pieces = text.split(/(\s+)/);
  return (
    <Tag className={cx("m-scrub", className)} data-m="scrub">
      <span className="m-sr">{text}</span>
      <span aria-hidden="true">
        {pieces.map((piece, index) =>
          index % 2 === 1 ? (
            <Fragment key={index}>{piece}</Fragment>
          ) : (
            Array.from(piece).map((char, charIndex) => (
              <span className="m-c" key={`${index}-${charIndex}`}>
                {char}
              </span>
            ))
          ),
        )}
      </span>
    </Tag>
  );
}

/**
 * A panel that scales up into place as its section scrolls to the top of the
 * window, for closing call-to-action panels. Never wrap a form in it.
 */
export function ScrubPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cx("m-panel", className)} data-m="panel">
      <span className="m-panel-tile" aria-hidden="true" />
      {children}
    </div>
  );
}

/** List-row text that sharpens in, word by word, when it scrolls into view. */
export function BlurInText({
  as: Tag = "span",
  text,
  className,
}: {
  as?: "span" | "p" | "h3";
  text: string;
  className?: string;
}) {
  return (
    <Tag className={cx("m-blur", className)} data-m="blur">
      <Words words={splitWords(text)} />
    </Tag>
  );
}
