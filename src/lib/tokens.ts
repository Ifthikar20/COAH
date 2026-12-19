import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless signed tokens for emailed links:
 *
 *   base64url(JSON payload) + "." + base64url(HMAC-SHA256(key, first part))
 *
 * The payload is readable by anyone who has the link; the signature is what
 * makes it trustworthy. Nothing secret goes into a payload.
 */

/** Longer than any token we issue. Anything bigger is rejected before doing any work on it. */
export const MAX_TOKEN_LENGTH = 1024;

type ConfirmPayload = {
  p: "confirm";
  sid: string;
  /** Must match the nonce stored with the subscriber, which is how a link is revoked. */
  n: string;
  /**
   * The newsletter choice this link's email described. Confirming applies
   * exactly this, so a later sign-up for the same address (which anyone can
   * submit) cannot change what an earlier email confirms.
   */
  nl: boolean;
  /** Expiry, in seconds since the epoch. */
  exp: number;
};

/** No expiry: unsubscribe links in old emails have to keep working for years. */
type ManagePayload = { p: "manage"; sid: string };

export type ConfirmTokenResult =
  | { ok: true; subscriberId: string; nonce: string; newsletter: boolean }
  | { ok: false; reason: "invalid" | "expired" };

export type ManageTokenResult = { ok: true; subscriberId: string } | { ok: false };

export type Tokens = {
  signConfirm(input: { subscriberId: string; nonce: string; newsletter: boolean; expiresAt: Date }): string;
  /** Never throws: anything that is not a token we issued is "invalid". */
  verifyConfirm(token: unknown, now: Date): ConfirmTokenResult;
  signManage(subscriberId: string): string;
  /** Never throws: anything that is not a token we issued is not ok. */
  verifyManage(token: unknown): ManageTokenResult;
};

/**
 * Each job gets its own key, derived from the app secret with a fixed label,
 * so a value made for one purpose can never pass as another (an IP hash is
 * never a valid token signature).
 */
function deriveKey(secret: string, label: string): Buffer {
  return createHmac("sha256", secret).update(label).digest();
}

export function createTokens(secret: string): Tokens {
  const key = deriveKey(secret, "coah/token-signing/v1");

  const signatureOf = (body: string): string =>
    createHmac("sha256", key).update(body).digest("base64url");

  const seal = (payload: ConfirmPayload | ManagePayload): string => {
    const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    return `${body}.${signatureOf(body)}`;
  };

  /** Returns the payload when the signature is ours, otherwise null. */
  const open = (token: unknown): Record<string, unknown> | null => {
    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, presented] = parts;

    // The signatures are compared in their text form, so exactly one spelling
    // of a signature is accepted. timingSafeEqual needs equal lengths.
    const expectedBytes = Buffer.from(signatureOf(body), "utf8");
    const presentedBytes = Buffer.from(presented, "utf8");
    if (presentedBytes.length !== expectedBytes.length) return null;
    if (!timingSafeEqual(presentedBytes, expectedBytes)) return null;

    try {
      const payload: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
      return payload as Record<string, unknown>;
    } catch {
      return null;
    }
  };

  return {
    signConfirm({ subscriberId, nonce, newsletter, expiresAt }) {
      return seal({
        p: "confirm",
        sid: subscriberId,
        n: nonce,
        nl: newsletter,
        exp: Math.floor(expiresAt.getTime() / 1000),
      });
    },

    verifyConfirm(token, now) {
      const payload = open(token);
      if (
        !payload ||
        payload.p !== "confirm" ||
        typeof payload.sid !== "string" ||
        typeof payload.n !== "string" ||
        typeof payload.nl !== "boolean" ||
        typeof payload.exp !== "number"
      ) {
        return { ok: false, reason: "invalid" };
      }
      if (now.getTime() >= payload.exp * 1000) return { ok: false, reason: "expired" };
      return { ok: true, subscriberId: payload.sid, nonce: payload.n, newsletter: payload.nl };
    },

    signManage(subscriberId) {
      return seal({ p: "manage", sid: subscriberId });
    },

    verifyManage(token) {
      const payload = open(token);
      if (!payload || payload.p !== "manage" || typeof payload.sid !== "string") {
        return { ok: false };
      }
      return { ok: true, subscriberId: payload.sid };
    },
  };
}

/**
 * Turns an IP address into a short keyed hash for rate limiting and the
 * consent log. Raw addresses are never stored; without the secret the hash
 * cannot be reversed by trying every possible address.
 */
export function createIpHasher(secret: string): (ip: string) => string {
  const key = deriveKey(secret, "coah/ip-hash/v1");
  return (ip) => createHmac("sha256", key).update(ip).digest("hex").slice(0, 32);
}
