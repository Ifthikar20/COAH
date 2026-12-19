import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { MotionRuntime } from "@/components/motion";
import { site, socials } from "@/content/site";
import { getConfig } from "@/lib/config";
import "./globals.css";
import "./styles/motion.css";
import "./styles/chrome.css";
import "./styles/home.css";
import "./styles/pages.css";
import "./styles/flows.css";

/*
 * Inter Variable (weight and optical-size axes), self-hosted from ./fonts under the
 * SIL Open Font License (./fonts/Inter-OFL.txt). Nothing is fetched from a font CDN.
 *
 * The whole site is set in Inter's display cut ("Inter Display"), which in the
 * variable font is the optical-size axis at 32. globals.css pins the axis there
 * (body: font-variation-settings), so no separate display font file is needed.
 *
 * The family is split into two files by `unicode-range`, so the browser downloads the
 * extended-Latin file only on a page that contains such characters (a name or a postal
 * address, for example). The ranges are the ones the files were subset with.
 */
const interLatin = localFont({
  src: "./fonts/inter-latin-opsz-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
    },
  ],
});

const interLatinExt = localFont({
  src: "./fonts/inter-latin-ext-opsz-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter-ext",
  // Rarely needed, so not worth a preload or a second metrics-matched fallback face.
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF",
    },
  ],
});

/*
 * IBM Plex Mono Medium, for the few small uppercase labels ("JOIN" in the phone
 * header, "SOON" next to a channel). The Latin file of the official @ibm/plex-mono
 * package, self-hosted under the SIL Open Font License (./fonts/IBMPlexMono-OFL.txt).
 */
const plexMono = localFont({
  src: "./fonts/ibm-plex-mono-latin-500-normal.woff2",
  weight: "500",
  style: "normal",
  display: "swap",
  variable: "--font-plex-mono",
  // Only small labels use it, and not on every screen size: not worth a preload.
  preload: false,
  adjustFontFallback: false,
});

const { siteUrl } = getConfig();
const title = `${site.name} — ${site.tagline}`;
const xHandle = socials.find((channel) => channel.id === "x")?.handle ?? undefined;

export const metadata: Metadata = {
  // Resolves relative URLs in metadata (the canonical link, for example) against the public origin.
  metadataBase: URL.canParse(siteUrl) ? new URL(siteUrl) : undefined,
  title: {
    default: title,
    template: `%s — ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  openGraph: {
    type: "website",
    siteName: site.name,
    title,
    description: site.description,
  },
  // A text-only card: there is no share image.
  twitter: {
    card: "summary",
    title,
    description: site.description,
    site: xHandle,
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  // Keep in step with --color-bg in globals.css.
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The motion runtime and lenis mark <html> after hydration (data-m-nav, class "lenis").
    <html
      suppressHydrationWarning
      lang={site.locale}
      className={`${interLatin.variable} ${interLatinExt.variable} ${plexMono.variable}`}
    >
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        {children}
        {/* Everything that moves: in-view and scroll-linked effects, smooth wheel scrolling. */}
        <MotionRuntime />
      </body>
    </html>
  );
}
