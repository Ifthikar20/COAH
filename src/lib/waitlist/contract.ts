/**
 * The contract between the sign-up form (browser) and the API (server).
 * Keep this file free of server-only imports: the form imports it too.
 */

/** Where the sign-up form posts. Accepts JSON (fetch) and form-encoded (no-JavaScript fallback). */
export const WAITLIST_ENDPOINT = "/api/waitlist";

/** Form field names. The same names are used for JSON keys and form-encoded posts. */
export const FIELD = {
  email: "email",
  /** Optional newsletter opt-in. Checkbox: "on" / absent in form posts, boolean in JSON. */
  newsletter: "newsletter",
  /**
   * Required: old enough to join (operator.minimumAge in src/content/legal.ts) and agreement
   * to the Terms. Checkbox: "on" / absent in form posts, boolean in JSON.
   */
  terms: "terms",
  /** The version of the consent wording the visitor actually saw. */
  consentVersion: "consentVersion",
  /** Where on the site the form was submitted from, e.g. "home". */
  source: "source",
  /**
   * Honeypot. Real visitors never see or fill this field. The name is
   * deliberately meaningless: a name such as "company" or "website" invites
   * browser autofill, which would make a real visitor look like a bot.
   */
  honeypot: "coah_hp",
} as const;

export const LIMITS = {
  emailMaxLength: 254,
  sourceMaxLength: 64,
} as const;

export type WaitlistRequest = {
  email: string;
  newsletter: boolean;
  terms: boolean;
  consentVersion: string;
  source?: string;
  /** The honeypot (FIELD.honeypot). Always empty for a real visitor. */
  coah_hp?: string;
};

export type WaitlistField = "email" | "terms" | "consentVersion";
export type WaitlistFieldError = "required" | "invalid" | "too_long";

export type WaitlistSuccess = {
  ok: true;
  /**
   * "confirmation_sent": we emailed a confirmation link (double opt-in). Tell the visitor to check their inbox.
   * "joined": confirmation emails are not configured, the address was added directly.
   */
  status: "confirmation_sent" | "joined";
};

export type WaitlistFailure =
  | { ok: false; error: "invalid"; fields: Partial<Record<WaitlistField, WaitlistFieldError>> }
  | { ok: false; error: "rate_limited"; retryAfterSeconds: number }
  /** The address was saved but the confirmation email could not be sent. Retrying is safe. */
  | { ok: false; error: "email_failed" }
  /** Sign-ups are not configured on this deployment (no database or secret). */
  | { ok: false; error: "unavailable" }
  | { ok: false; error: "server_error" };

export type WaitlistResponse = WaitlistSuccess | WaitlistFailure;

/**
 * Pages the API redirects to (HTTP 303) after a form-encoded post, i.e. when
 * JavaScript is unavailable or for the plain HTML forms on the token pages.
 */
export const ROUTES = {
  home: "/",
  thanks: "/thanks",
  confirm: "/confirm",
  unsubscribe: "/unsubscribe",
  preferences: "/preferences",
  privacy: "/privacy",
  terms: "/terms",
} as const;
