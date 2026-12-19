/**
 * Operator details and consent wording.
 *
 * Everything a lawyer or the site owner needs to review lives here and in
 * src/app/privacy and src/app/terms. Safe to import from client and server code.
 */

/**
 * Marks a value the owner must fill in before launch. Unfilled values are
 * shown highlighted on the site and listed by `npm run check:launch`.
 */
export const todo = (what: string): string => `[[TODO: ${what}]]`;
export const isTodo = (value: string): boolean => value.includes("[[TODO:");

export const operator = {
  brandName: "Core of a Human",
  shortName: "COAH",
  /** The person or company legally responsible for the site and the mailing list. */
  legalName: todo("legal name of the person or company that runs Core of a Human"),
  /** Required in every marketing email (US CAN-SPAM, Canada CASL) and in the Privacy Policy. */
  postalAddress: todo("postal address: street or P.O. box, city, region, postcode, country"),
  contactEmail: todo("contact email address"),
  privacyEmail: todo("email address for privacy requests"),
  governingLaw: todo("governing law, for example: the State of California, USA"),
  /** Minimum age to join. 16 is the highest digital age of consent under the GDPR. */
  minimumAge: 16,
} as const;

/**
 * Bump this whenever any wording in `consent` changes. The version and the
 * exact wording a visitor saw are stored with their sign-up as proof of consent.
 */
export const CONSENT_VERSION = "2026-12-19";

export const consent = {
  version: CONSENT_VERSION,
  /** Shown as a statement next to the form. Joining the waitlist is the request itself, so no checkbox. */
  waitlist:
    "Join the waitlist and we'll email you about your place and when the community opens.",
  /** Optional, never pre-ticked. */
  newsletter:
    "Also send me the Core of a Human newsletter: stories, ideas and news from our channels. Optional.",
  /** Required. Rendered with links on the words "Terms" and "Privacy Policy". */
  terms: `I'm ${operator.minimumAge} or older and I agree to the Terms. I've read the Privacy Policy.`,
  /** Shown under the button. */
  footnote: "We'll send one email to confirm your address. You can unsubscribe at any time.",
} as const;

/** Dates shown at the top of the legal pages. Update when the documents change. */
export const legalDocuments = {
  privacyLastUpdated: "2026-12-19",
  termsLastUpdated: "2026-12-19",
} as const;

/** How long data is kept. The Privacy Policy states these numbers; the server enforces them. */
export const retention = {
  /** Sign-ups that never confirm their email are deleted after this many days. */
  unconfirmedDays: 30,
  /** A confirmation link stops working after this many days. */
  confirmationLinkDays: 7,
} as const;
