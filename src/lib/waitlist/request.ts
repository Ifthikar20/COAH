import { CONSENT_VERSION } from "@/content/legal";
import { cleanText, normalizeEmail } from "@/lib/validation";
import { FIELD, LIMITS, type WaitlistField, type WaitlistFieldError } from "./contract";

/** A sign-up that passed every check and is ready for the waitlist service. */
export type SignupRequest = {
  email: string;
  newsletter: boolean;
  consentVersion: string;
  source: string | null;
};

export type SignupParse =
  | { kind: "valid"; request: SignupRequest }
  /** The hidden field was filled in. Answer as if it worked and do nothing. */
  | { kind: "bot" }
  | { kind: "invalid"; fields: Partial<Record<WaitlistField, WaitlistFieldError>> };

/** A ticked checkbox arrives as "on" from an HTML form and as `true` from the JSON client. */
export function isChecked(value: unknown): boolean {
  return value === true || value === "on" || value === "true";
}

function isFilled(value: unknown): boolean {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

/**
 * Checks the fields of a sign-up, whether they came from JSON or from a form
 * post. See contract.ts for the field names.
 */
export function parseSignup(fields: Record<string, unknown>): SignupParse {
  // First, so a bot learns nothing about which of its other fields were acceptable.
  if (isFilled(fields[FIELD.honeypot])) return { kind: "bot" };

  const errors: Partial<Record<WaitlistField, WaitlistFieldError>> = {};

  const email = normalizeEmail(fields[FIELD.email]);
  if (!email.ok) errors.email = email.reason;

  // Agreeing to the terms cannot be implied: the box has to have been ticked.
  if (!isChecked(fields[FIELD.terms])) errors.terms = "required";

  // The visitor must have seen the wording this server will record as agreed
  // to. A page loaded before the wording changed has to be reloaded.
  if (fields[FIELD.consentVersion] !== CONSENT_VERSION) errors.consentVersion = "invalid";

  if (!email.ok || Object.keys(errors).length > 0) return { kind: "invalid", fields: errors };

  return {
    kind: "valid",
    request: {
      email: email.email,
      // Anything other than an explicit yes is a no: the newsletter is never assumed.
      newsletter: isChecked(fields[FIELD.newsletter]),
      consentVersion: CONSENT_VERSION,
      source: cleanText(fields[FIELD.source], LIMITS.sourceMaxLength),
    },
  };
}
