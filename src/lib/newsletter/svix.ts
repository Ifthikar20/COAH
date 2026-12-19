import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a webhook delivered through Svix, which is how beehiiv sends its
 * webhooks. The scheme:
 *
 * - The signed content is `<svix-id>.<svix-timestamp>.<raw body>`, over the
 *   body exactly as received (never re-serialised JSON).
 * - The signature is HMAC-SHA256 of that content, keyed with the bytes behind
 *   the `whsec_…` secret, in base64.
 * - `svix-signature` holds one or more space-separated `v1,<signature>`
 *   entries (several while a secret is being rotated); one match is enough.
 * - A timestamp more than five minutes away from our clock is refused, which
 *   limits how long a captured delivery could be replayed.
 */

export const SVIX_TOLERANCE_SECONDS = 5 * 60;
const MAX_ID_LENGTH = 256;
const MAX_SIGNATURE_HEADER_LENGTH = 4096;

export type SvixHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

export type SvixVerification =
  | { ok: true; id: string; timestamp: Date }
  | { ok: false; reason: "missing_headers" | "malformed_headers" | "stale_timestamp" | "bad_signature" };

export function verifySvixSignature(input: {
  secret: Buffer;
  headers: SvixHeaders;
  /** The raw body. A string is taken as its UTF-8 bytes. */
  body: Buffer | string;
  now: Date;
  toleranceSeconds?: number;
}): SvixVerification {
  const { id, timestamp, signature } = input.headers;
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (
    id.length > MAX_ID_LENGTH ||
    !/^[\x21-\x7e]+$/.test(id) ||
    !/^\d{1,12}$/.test(timestamp) ||
    signature.length > MAX_SIGNATURE_HEADER_LENGTH
  ) {
    return { ok: false, reason: "malformed_headers" };
  }

  const sentAt = Number(timestamp);
  const tolerance = input.toleranceSeconds ?? SVIX_TOLERANCE_SECONDS;
  if (Math.abs(input.now.getTime() / 1000 - sentAt) > tolerance) {
    return { ok: false, reason: "stale_timestamp" };
  }

  const expected = createHmac("sha256", input.secret)
    .update(`${id}.${timestamp}.`, "utf8")
    .update(typeof input.body === "string" ? Buffer.from(input.body, "utf8") : input.body)
    .digest();

  let matched = false;
  for (const entry of signature.split(" ")) {
    const comma = entry.indexOf(",");
    if (comma === -1 || entry.slice(0, comma) !== "v1") continue;
    const encoded = entry.slice(comma + 1);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) continue;
    const candidate = Buffer.from(encoded, "base64");
    // timingSafeEqual needs equal lengths; a different length cannot match anyway.
    // Every entry is checked, so the time taken does not say which one matched.
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) matched = true;
  }
  return matched
    ? { ok: true, id, timestamp: new Date(sentAt * 1000) }
    : { ok: false, reason: "bad_signature" };
}

/** Signs a delivery the way Svix does. For tests and for checking a set-up by hand. */
export function signSvixPayload(secret: Buffer, id: string, timestamp: number, body: string): string {
  const digest = createHmac("sha256", secret).update(`${id}.${timestamp}.${body}`, "utf8").digest("base64");
  return `v1,${digest}`;
}
