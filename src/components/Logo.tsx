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
      viewBox="0 0 306 92"
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
      fill="currentColor"
    >
      <text
        x="153"
        y="78"
        textAnchor="middle"
        fontFamily="system-ui, sans-serif"
        fontSize="84"
        fontWeight="300"
        letterSpacing="2"
      >
        [COAH]
      </text>
    </svg>
  );
}
