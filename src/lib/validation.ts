import { LIMITS, type WaitlistFieldError } from "@/lib/waitlist/contract";

/**
 * Email address checks. Pure string work (no DNS lookups), safe to run in the
 * browser as well as on the server.
 */

export type EmailResult = { ok: true; email: string } | { ok: false; reason: WaitlistFieldError };

const LOCAL_PART_MAX_LENGTH = 64;
/** The DNS limit for one label of a host name. */
const DOMAIN_LABEL_MAX_LENGTH = 63;

/**
 * Whitespace, plus every Unicode "other" category: control characters and the
 * invisible ones (zero-width characters, direction overrides, unassigned code
 * points). None of them belong in an address, and they are how a line break
 * would be smuggled into a mail header.
 */
const WHITESPACE_OR_INVISIBLE = /[\s\p{C}]/u;

/**
 * Characters that structure mail headers ("a, b", "Name <a@b>"). They are only
 * legal in a quoted local part, which no real mailbox uses, and letting them
 * through risks a mail system reading one address as several.
 */
const HEADER_SPECIALS = /[()<>[\]:;,\\"]/;

/** Letters (any script, with their combining marks), digits and hyphens. */
const DOMAIN_LABEL = /^[\p{L}\p{M}\p{Nd}-]+$/u;
const ALL_DIGITS = /^\p{Nd}+$/u;

/**
 * Trims, lower-cases and NFC-normalises an address, then checks its shape.
 * Plus-tags and dots are kept exactly as typed: they are part of the address.
 */
export function normalizeEmail(input: unknown): EmailResult {
  if (typeof input !== "string") return { ok: false, reason: "required" };
  const email = input.trim().toLowerCase().normalize("NFC");
  if (email === "") return { ok: false, reason: "required" };
  if (email.length > LIMITS.emailMaxLength) return { ok: false, reason: "too_long" };
  return isWellFormed(email) ? { ok: true, email } : { ok: false, reason: "invalid" };
}

function isWellFormed(email: string): boolean {
  const at = email.indexOf("@");
  if (at === -1 || at !== email.lastIndexOf("@")) return false;
  if (WHITESPACE_OR_INVISIBLE.test(email)) return false;

  const local = email.slice(0, at);
  if (local.length < 1 || local.length > LOCAL_PART_MAX_LENGTH) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (HEADER_SPECIALS.test(local)) return false;

  // Splitting on dots also catches leading, trailing and doubled dots in the
  // domain: each of them leaves an empty label.
  const labels = email.slice(at + 1).split(".");
  if (labels.length < 2) return false;
  const labelsAreValid = labels.every(
    (label) =>
      label.length <= DOMAIN_LABEL_MAX_LENGTH &&
      DOMAIN_LABEL.test(label) &&
      !label.startsWith("-") &&
      !label.endsWith("-"),
  );
  if (!labelsAreValid) return false;

  // A real top-level domain has at least two characters and is never a number
  // (which also rules out bare IP addresses).
  const topLevel = labels[labels.length - 1];
  return topLevel.length >= 2 && !ALL_DIGITS.test(topLevel);
}

/**
 * Free text from a request (a form's `source`, a User-Agent header), made safe
 * to store: control and invisible characters are removed, including the NUL
 * characters and broken surrogate pairs that Postgres refuses to store, and
 * the result is cut to `maxLength` characters. Returns null when nothing is left.
 */
export function cleanText(input: unknown, maxLength: number): string | null {
  if (typeof input !== "string") return null;
  const visible = input.replace(/\p{C}/gu, "").trim();
  // Array.from splits by code point, so the cut never lands inside a character.
  const cleaned = Array.from(visible).slice(0, maxLength).join("");
  return cleaned === "" ? null : cleaned;
}

/** For display and logs: `j•••@example.com`. Never show or log the full address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  // Array.from splits by code point, so an emoji or other astral first character is not cut in half.
  const first = Array.from(email.slice(0, at))[0] ?? "";
  return `${first}•••${email.slice(at)}`;
}
