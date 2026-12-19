/**
 * Brand facts and channel links. Safe to import from client and server code.
 * Edit this file to change the site's name, tagline or social links.
 */

export type SocialChannel = {
  id: "x" | "youtube" | "tiktok";
  label: string;
  /** Public handle, shown next to the label when set. */
  handle: string | null;
  /** Full profile URL. `null` means the channel is not live yet and is shown as "Soon". */
  url: string | null;
};

export const site = {
  name: "Core of a Human",
  shortName: "COAH",
  tagline: "A society of human thought.",
  description:
    "Core of a Human is a media company making videos and stories about what humans are capable of in the age of AI. Sign up to be in a video.",
  locale: "en",
} as const;

export const socials: readonly SocialChannel[] = [
  { id: "x", label: "X", handle: "@coreofahuman", url: "https://x.com/coreofahuman" },
  { id: "youtube", label: "YouTube", handle: null, url: null },
  { id: "tiktok", label: "TikTok", handle: null, url: null },
];

/** Site-wide motion switches. Set `smoothScroll` to false to turn smooth wheel scrolling off. */
export const motion = { smoothScroll: true } as const;

export type NavItem = { label: string; href: string };

/** The pages named in the header, in order. The footer's "Pages" list is Home plus these. */
export const navigation: readonly NavItem[] = [
  { label: "About", href: "/about" },
  { label: "Channels", href: "/channels" },
  { label: "Newsletter", href: "/newsletter" },
  { label: "Contact", href: "/contact" },
];

/**
 * The header's call to action. It points at the sign-up panel on the home page
 * (the element with id "join"). `shortLabel` is what a phone shows.
 */
export const joinLink = {
  label: "Be in a video",
  shortLabel: "Sign up",
  href: "/#join",
} as const;

/** Words and link lists of the footer. The "Channels" list is built from `socials`. */
export const footer = {
  /** The closing line, in large type. Keep it to one short sentence. */
  headline: "Reflect on what humans are capable of.",
  pages: {
    title: "Pages",
    links: [{ label: "Home", href: "/" }, ...navigation] as readonly NavItem[],
  },
  channels: {
    title: "Channels",
    /** Shown next to a channel that has no URL yet. */
    pendingLabel: "Soon",
  },
  legal: {
    title: "Legal",
    links: [
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Email preferences", href: "/preferences" },
    ] as readonly NavItem[],
  },
} as const;

/**
 * Copy for the home page. Every line here is a statement about the project as it
 * stands today: no dates, numbers or promises that are not decided yet.
 */
export const home = {
  /** Small label above the headline. */
  label: "Casting open",
  headline: site.tagline,
  intro:
    "Core of a Human is a media company making videos and stories about what humans are capable of in the age of AI. Casting is open.",
  /** Short facts shown under the sign-up card. The channels fact is built from `socials`. */
  facts: [
    { term: "Casting", value: "Open now", note: "Your email address is all we ask for." },
    { term: "Newsletter", value: "Planned", note: "It's optional. Opt in on the card above." },
  ],
} as const;
