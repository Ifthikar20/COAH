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
export const CONSENT_VERSION = "2026-12-19.4";

export const consent = {
  version: CONSENT_VERSION,
  /**
   * Shown as a statement next to the email field. Joining the casting list (stored
   * as `waitlist`) is the request itself, so it is not a checkbox. Casting-only
   * members receive exactly what this sentence says and nothing else.
   */
  waitlist:
    "We'll email you only about casting: to confirm your address, and when we're looking for people to be in a video.",
  /** Optional, never pre-ticked, never bundled with the waitlist or the Terms. */
  newsletter:
    "Also email me the Core of a Human newsletter: new videos, stories and updates on what we make. It hasn't started yet. Unsubscribe any time.",
  /** Required. The word "Terms" is rendered as a link to /terms. */
  terms: `I'm ${operator.minimumAge} or older and I agree to the Terms.`,
  /**
   * Shown under the button. "Email preferences" links to /preferences and
   * "Privacy Policy" links to /privacy.
   */
  footnote:
    "We'll send a link to confirm your address. You can withdraw your consent at any time, with the link in any email we send or on the Email preferences page. Our Privacy Policy explains how we use your email.",
  /**
   * The two boxes on the Email preferences page. Ticking one there is a
   * consent of its own, recorded with this wording (label, a colon, the text).
   * Someone who is not on the list also ticks `terms` there.
   */
  preferences: {
    waitlist: {
      label: "Casting calls",
      text: "an email when you're looking for people to be in a video",
    },
    newsletter: {
      label: "Newsletter",
      text: "new videos, stories and updates on what you make, once it starts. Unsubscribe any time",
    },
  },
} as const;

/** A preferences-page choice as it is shown and recorded: "Label: text". */
export const preferenceWording = (choice: { label: string; text: string }): string =>
  `${choice.label}: ${choice.text}`;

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

/** A company that handles personal data for us. One row in the Privacy Policy's provider table. */
export type ServiceProvider = {
  id: "hosting" | "database" | "email" | "newsletter";
  /** What the provider does for us. */
  role: string;
  /** Legal name of the company. */
  company: string;
  /** Country, and region where known, in which it processes the data. */
  location: string;
  /** The personal data it handles. */
  data: string;
  /** How long the provider keeps its own copies, such as logs and backups. */
  keeps: string;
  /** What protects the data when it leaves the EEA, the UK or Switzerland. */
  transferSafeguard: string;
};

/**
 * Everyone who processes personal data for us. The Privacy Policy names them,
 * so change this list BEFORE switching or adding a provider, and accept each
 * provider's data processing agreement before launch.
 */
export const serviceProviders: readonly ServiceProvider[] = [
  {
    id: "hosting",
    role: "Hosts and serves the website",
    company: todo("legal name of the hosting provider"),
    location: todo("country and region where the site is hosted"),
    data: "What your browser sends with every request: IP address, time, the page requested and browser details. Sign-up requests pass through it on their way to the database.",
    keeps: todo("how long the hosting provider keeps request logs"),
    transferSafeguard: todo(
      "transfer safeguard for the hosting provider, for example: EU-US Data Privacy Framework, or Standard Contractual Clauses",
    ),
  },
  {
    id: "database",
    role: "Stores the casting list, the newsletter choices and the consent records",
    company: todo("legal name of the database provider"),
    location: todo("country and region where the database is stored"),
    data: "Everything we store about you: your email address, your choices and the consent record.",
    keeps: todo("how long the database provider keeps backups"),
    transferSafeguard: todo(
      "transfer safeguard for the database provider, for example: EU-US Data Privacy Framework, or Standard Contractual Clauses",
    ),
  },
  {
    id: "email",
    role: "Sends our emails",
    company: "Resend, Inc.",
    location: "United States",
    data: "Your email address and the content of each email we send you.",
    keeps: todo("how long Resend keeps delivery logs on the plan in use"),
    // Check Resend's listing on dataprivacyframework.gov and its data processing addendum before launch.
    transferSafeguard:
      "EU-US Data Privacy Framework with the UK Extension, backed by Standard Contractual Clauses",
  },
  /*
   * beehiiv keeps the newsletter list and sends the newsletter (README,
   * "Saving subscribers to beehiiv"). Remove this entry if you do not connect
   * beehiiv; `npm run check:launch` warns when this entry and the
   * BEEHIIV_API_KEY / BEEHIIV_PUBLICATION_ID settings disagree. If you set
   * BEEHIIV_AUDIENCE=all, change `data` to say that everyone on the list is
   * sent, not only newsletter subscribers.
   */
  {
    id: "newsletter",
    role: "Keeps the newsletter mailing list and sends the newsletter",
    company: todo('legal name of beehiiv, as stated in its terms, for example: "Beehiiv Inc."'),
    location: "United States",
    data:
      "If you opted in to the newsletter, and only after you have joined: your email address, that you signed up on this site, and whether you are subscribed. It also has the content of each newsletter issue it sends you and its delivery records. It is used only to send you the newsletter and to honour your unsubscribe.",
    keeps: todo("how long beehiiv keeps subscriber data and delivery records after someone unsubscribes or is deleted"),
    transferSafeguard: todo(
      "transfer safeguard for beehiiv, from its data processing agreement, for example: Standard Contractual Clauses",
    ),
  },
];

/**
 * An operator outside the EU or the UK that offers its service to people there
 * may have to appoint a local representative (GDPR and UK GDPR, Article 27).
 * Whether to appoint one is the owner's decision, ideally taken with a lawyer;
 * "Not appointed" is a valid entry once that decision is made.
 */
export const representatives = {
  eu: todo('name, address and email of the EU representative, or "Not appointed"'),
  uk: todo('name, address and email of the UK representative, or "Not appointed"'),
} as const;

/** Owner decisions the Terms of Use depend on. */
export const termsSettings = {
  /** The most we can owe one person under the Terms. A small fixed sum is usual for a free service. */
  liabilityCap: todo("limit of liability, for example: 100 US dollars"),
} as const;
