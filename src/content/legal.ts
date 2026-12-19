/**
 * Operator details and consent wording.
 *
 * Everything a lawyer or the site owner needs to review lives here and in
 * src/app/privacy and src/app/terms. Safe to import from client and server code.
 */

/**
 * Marks a value the owner must fill in before launch. Unfilled values are
 * shown highlighted on the legal pages and listed by `npm run check:launch`.
 */
export const todo = (what: string): string => `[[TODO: ${what}]]`;
export const isTodo = (value: string): boolean => value.includes("[[TODO:");

export const operator = {
  brandName: "Core of a Human",
  shortName: "COAH",
  /** The person or company legally responsible for the site and the mailing list. */
  legalName: todo("legal name of the person or company that runs Core of a Human"),
  /**
   * Must appear in every email (US CAN-SPAM, Canada CASL) and in the Privacy Policy.
   * A P.O. box or registered mailbox is fine.
   */
  postalAddress: todo("postal address: street or P.O. box, city, region, postcode, country"),
  /** A monitored inbox. Replies asking to unsubscribe or delete data must be honoured. */
  contactEmail: todo("contact email address"),
  privacyEmail: todo("email address for privacy requests"),
  /** Country (and state or province) where the operator is based. */
  location: todo("country, and state or province, where the operator is based"),
  governingLaw: todo("governing law for the Terms, for example: the State of California, USA"),
  /**
   * Minimum age to join. 18 keeps the Terms a contract between adults and keeps
   * children's-data rules out of play. 16 is the lowest workable value; never lower.
   */
  minimumAge: 18,
} as const;

/**
 * Bump this whenever any wording in `consent` changes. The version and the
 * exact wording a visitor saw are stored with their sign-up as proof of consent.
 */
export const CONSENT_VERSION = "2026-12-19.2";

export const consent = {
  version: CONSENT_VERSION,
  /**
   * Shown as a statement next to the email field. Joining the waitlist is the
   * request itself, so it is not a checkbox. Waitlist-only members receive
   * exactly what this sentence says and nothing else.
   */
  waitlist:
    "We'll email you only about the waitlist: to confirm your place and to invite you when Core of a Human opens.",
  /** Optional, never pre-ticked, never bundled with the waitlist or the Terms. */
  newsletter:
    "Also email me the Core of a Human newsletter: stories, community news and updates on what we launch. It hasn't started yet. Unsubscribe any time.",
  /** Required. The word "Terms" is rendered as a link to /terms. */
  terms: `I'm ${operator.minimumAge} or older and I agree to the Terms.`,
  /**
   * Shown under the button. "Email preferences" links to /preferences and
   * "Privacy Policy" links to /privacy.
   */
  footnote:
    "We'll send a link to confirm your address. You can withdraw your consent at any time, with the link in any email we send or on the Email preferences page. Our Privacy Policy explains how we use your email.",
} as const;

/** Dates shown at the top of the legal pages. Update when the documents change. */
export const legalDocuments = {
  privacyLastUpdated: "2026-12-19",
  termsLastUpdated: "2026-12-19",
} as const;

/** How long data is kept. The Privacy Policy states these numbers; the server enforces them. */
export const retention = {
  /** Sign-ups that never confirm their email are deleted after this many days. */
  unconfirmedDays: 14,
  /** A confirmation link stops working after this many days. */
  confirmationLinkDays: 7,
} as const;
