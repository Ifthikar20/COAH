/*
 * Outline of the wordmark, redrawn from the owner's 400×400 logo bitmap. One unit
 * is one pixel of that bitmap and the origin is the top-left corner of the mark.
 *
 * The lettering is monoline, so every glyph is the outline of constant-width
 * strokes with round ends, made of straight lines and circular arcs only:
 * - letters: 8.26 wide strokes on a 65 unit cap height (y 13.62 to 78.62). C and O
 *   share one circle (centre-line radius 28.4); the C is open between ±45°.
 * - brackets: 4.76 wide strokes over the full height, with round outer corners.
 *
 * Round ends on slanted strokes are two quarter arcs through the tip. A single
 * half-circle arc is ill-conditioned there: rounding its end points to two
 * decimals shortens the chord below the diameter, which flattens the end by more
 * than a tenth of a unit.
 *
 * src/app/icon.svg carries a copy of this path (apple-icon.png and favicon.ico
 * are rendered from it), so change them together.
 */
const WORDMARK = [
  // [
  "M0 2.38A2.38 2.38 0 0 1 2.38 0H13.24A2.38 2.38 0 0 1 13.24 4.76H4.76V87.48H13.24A2.38 2.38 0 0 1 13.24 92.24H2.38A2.38 2.38 0 0 1 0 89.86Z",
  // C
  "M88.75 69.12A32.53 32.53 0 1 1 88.75 23.12A4.13 4.13 0 0 1 88.75 28.96A4.13 4.13 0 0 1 82.91 28.96A24.27 24.27 0 1 0 82.91 63.28A4.13 4.13 0 0 1 88.75 63.28A4.13 4.13 0 0 1 88.75 69.12Z",
  // O. Counters are wound against their outer contour, so they stay open under either fill rule.
  "M94.87 46.12A32.53 32.53 0 1 1 159.93 46.12A32.53 32.53 0 1 1 94.87 46.12ZM103.13 46.12A24.27 24.27 0 1 0 151.67 46.12A24.27 24.27 0 1 0 103.13 46.12Z",
  // A
  "M188.72 16.14A4.13 4.13 0 0 1 196.32 16.14L220.36 72.88A4.13 4.13 0 0 1 218.17 78.29A4.13 4.13 0 0 1 212.76 76.1L205.95 60.03H179.09L172.28 76.1A4.13 4.13 0 0 1 166.87 78.29A4.13 4.13 0 0 1 164.68 72.88ZM192.52 28.34L182.59 51.77H202.45Z",
  // H
  "M227.74 17.75A4.13 4.13 0 0 1 236 17.75V41.99H264.89V17.75A4.13 4.13 0 0 1 273.15 17.75V74.49A4.13 4.13 0 0 1 264.89 74.49V50.25H236V74.49A4.13 4.13 0 0 1 227.74 74.49Z",
  // ]
  "M293.12 0H303.98A2.38 2.38 0 0 1 306.36 2.38V89.86A2.38 2.38 0 0 1 303.98 92.24H293.12A2.38 2.38 0 0 1 293.12 87.48H301.6V4.76H293.12A2.38 2.38 0 0 1 293.12 0Z",
].join("");

/**
 * The [COAH] wordmark as inline SVG. Sized by CSS (set a height; the width
 * follows the viewBox) and coloured by `currentColor`.
 */
export function Logo({
  className,
  title = "Core of a Human",
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 306.36 92.24"
      role="img"
      aria-label={title}
      fill="currentColor"
    >
      <path d={WORDMARK} />
    </svg>
  );
}
