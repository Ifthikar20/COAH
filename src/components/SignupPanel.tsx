import { WaitlistCard } from "@/components/WaitlistCard";

/** The sky photograph, exported at two widths in two formats. 2400 × 1500 at full size. */
const PHOTO = {
  webp: "/images/signup-panel/sky-1200.webp 1200w, /images/signup-panel/sky-2400.webp 2400w",
  jpeg: "/images/signup-panel/sky-1200.jpg 1200w, /images/signup-panel/sky-2400.jpg 2400w",
  fallback: "/images/signup-panel/sky-1200.jpg",
  width: 2400,
  height: 1500,
  /** The panel is the window minus 16px each side, and stops growing at 1888px. */
  sizes: "(min-width: 1920px) 1888px, calc(100vw - 32px)",
} as const;

/**
 * The one photograph on the site: a rounded panel with the sign-up card on it.
 * Used on the home page and on the newsletter page, directly under the title.
 *
 * The panel is only as tall as the card plus a band of sky above and below, and
 * the form in it is usable from the first paint: its entrance is a short CSS
 * animation (src/app/styles/home.css) that needs no script and never hides,
 * shrinks or moves the form in response to scrolling.
 *
 * `source` is stored with each sign-up so the owner can tell the two pages apart.
 */
export function SignupPanel({ source = "home" }: { source?: string }) {
  return (
    <section className="signup-panel" id="join" aria-label="Sign up for casting">
      {/* Decoration: all the words are on the card. The blurred placeholder behind it is in the CSS. */}
      <picture className="signup-panel-media">
        <source type="image/webp" srcSet={PHOTO.webp} sizes={PHOTO.sizes} />
        <img
          src={PHOTO.fallback}
          srcSet={PHOTO.jpeg}
          sizes={PHOTO.sizes}
          width={PHOTO.width}
          height={PHOTO.height}
          alt=""
          decoding="async"
          // The largest thing painted on the pages that use it.
          fetchPriority="high"
          draggable={false}
        />
      </picture>
      <WaitlistCard source={source} />
    </section>
  );
}
