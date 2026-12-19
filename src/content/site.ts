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
  tagline: "Kind people and story.",
  description:
    "Core of a Human is a community for people who share human thoughts and values. Join the waitlist.",
  locale: "en",
} as const;

export const socials: readonly SocialChannel[] = [
  { id: "x", label: "X", handle: "@coreofahuman", url: "https://x.com/coreofahuman" },
  { id: "youtube", label: "YouTube", handle: null, url: null },
  { id: "tiktok", label: "TikTok", handle: null, url: null },
];

/**
 * Copy for the home page. Every line here is a statement about the project as it
 * stands today: no dates, numbers or promises that are not decided yet.
 */
export const home = {
  /** Small label above the headline. */
  label: "Waitlist open",
  headline: site.tagline,
  intro:
    "Core of a Human is a new community for people who share human thoughts and values. We're not open yet, but the waitlist is.",
  /** Short facts shown under the sign-up card. The channels fact is built from `socials`. */
  facts: [
    { term: "Waitlist", value: "Open now", note: "Your email address is all we ask for." },
    { term: "Newsletter", value: "Planned", note: "It's optional. Opt in on the card above." },
  ],
} as const;
