import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createIpHasher, createTokens, MAX_TOKEN_LENGTH } from "@/lib/tokens";

const SECRET = "a-test-secret-that-is-long-enough-000000";
const NOW = new Date("2026-12-19T12:00:00.000Z");
const SUBSCRIBER = "0b0e7f3e-5a0a-4d59-9d0f-3d6f5f0f6a11";

const tokens = createTokens(SECRET);

const inAnHour = new Date(NOW.getTime() + 60 * 60 * 1000);
const confirmToken = tokens.signConfirm({
  subscriberId: SUBSCRIBER,
  nonce: "nonce-1",
  newsletter: true,
  expiresAt: inAnHour,
});
const manageToken = tokens.signManage(SUBSCRIBER);

const decode = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("confirmation tokens", () => {
  it("round-trip", () => {
    expect(tokens.verifyConfirm(confirmToken, NOW)).toEqual({
      ok: true,
      subscriberId: SUBSCRIBER,
      nonce: "nonce-1",
      newsletter: true,
    });
  });

  it("carry the documented payload, a signature and nothing else", () => {
    const parts = confirmToken.split(".");
    expect(parts).toHaveLength(2);
    expect(decode(parts[0])).toEqual({
      p: "confirm",
      sid: SUBSCRIBER,
      n: "nonce-1",
      nl: true,
      exp: Math.floor(inAnHour.getTime() / 1000),
    });
    expect(parts[1]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Safe to put in a URL as is.
    expect(encodeURIComponent(confirmToken)).toBe(confirmToken);
  });

  it("expire at the stated time", () => {
    const justBefore = new Date(inAnHour.getTime() - 1);
    expect(tokens.verifyConfirm(confirmToken, justBefore)).toMatchObject({ ok: true });
    expect(tokens.verifyConfirm(confirmToken, inAnHour)).toEqual({ ok: false, reason: "expired" });
    expect(tokens.verifyConfirm(confirmToken, new Date(inAnHour.getTime() + 86_400_000))).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("are rejected when the payload was changed", () => {
    const [body, signature] = confirmToken.split(".");
    const payload = decode(body) as Record<string, unknown>;

    const laterExpiry = `${encode({ ...payload, exp: (payload.exp as number) + 3600 })}.${signature}`;
    const otherPerson = `${encode({ ...payload, sid: "11111111-1111-4111-8111-111111111111" })}.${signature}`;
    // What the email described is part of the signed payload, so it cannot be switched.
    const otherChoice = `${encode({ ...payload, nl: false })}.${signature}`;

    expect(tokens.verifyConfirm(laterExpiry, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(tokens.verifyConfirm(otherPerson, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(tokens.verifyConfirm(otherChoice, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("are rejected when the signature was changed, even by one character", () => {
    const [body, signature] = confirmToken.split(".");
    const flipped = signature.endsWith("A") ? `${signature.slice(0, -1)}B` : `${signature.slice(0, -1)}A`;

    expect(tokens.verifyConfirm(`${body}.${flipped}`, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(tokens.verifyConfirm(`${body}.${signature}=`, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(tokens.verifyConfirm(`${body}.${signature.slice(0, -1)}`, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(tokens.verifyConfirm(`${body}.`, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("are rejected when signed with another secret", () => {
    const foreign = createTokens("a-different-secret-that-is-long-enough-1").signConfirm({
      subscriberId: SUBSCRIBER,
      nonce: "nonce-1",
      newsletter: true,
      expiresAt: inAnHour,
    });
    expect(tokens.verifyConfirm(foreign, NOW)).toEqual({ ok: false, reason: "invalid" });
  });

  it("are rejected when signed with the app secret itself instead of the derived key", () => {
    // Guards the key separation: the raw secret must not be usable as the signing key.
    const body = confirmToken.split(".")[0];
    const signature = createHmac("sha256", SECRET).update(body).digest("base64url");
    expect(tokens.verifyConfirm(`${body}.${signature}`, NOW)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("manage tokens", () => {
  it("round-trip and never expire", () => {
    expect(tokens.verifyManage(manageToken)).toEqual({ ok: true, subscriberId: SUBSCRIBER });
    expect(decode(manageToken.split(".")[0])).toEqual({ p: "manage", sid: SUBSCRIBER });
  });

  it("are the same every time for one subscriber", () => {
    expect(tokens.signManage(SUBSCRIBER)).toBe(manageToken);
  });
});

describe("token purposes", () => {
  it("cannot be swapped", () => {
    expect(tokens.verifyConfirm(manageToken, NOW)).toEqual({ ok: false, reason: "invalid" });
    expect(tokens.verifyManage(confirmToken)).toEqual({ ok: false });
  });

  it("reject a correctly signed payload of the wrong shape", () => {
    // Only possible with the key, but a payload must still be checked before it is trusted.
    const key = createHmac("sha256", SECRET).update("coah/token-signing/v1").digest();
    const sign = (payload: unknown): string => {
      const body = encode(payload);
      return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
    };

    // The helper really does produce valid tokens...
    expect(tokens.verifyManage(sign({ p: "manage", sid: SUBSCRIBER }))).toMatchObject({ ok: true });
    // ...so these fail because of their shape, not their signature.
    expect(tokens.verifyManage(sign({ p: "manage" }))).toEqual({ ok: false });
    expect(tokens.verifyManage(sign({ p: "manage", sid: 42 }))).toEqual({ ok: false });
    expect(tokens.verifyManage(sign(["manage"]))).toEqual({ ok: false });
    expect(tokens.verifyManage(sign("manage"))).toEqual({ ok: false });
    expect(tokens.verifyConfirm(sign({ p: "confirm", sid: SUBSCRIBER, n: "x" }), NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(tokens.verifyConfirm(sign({ p: "confirm", sid: SUBSCRIBER, n: "x", exp: "soon" }), NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    // A confirm token must say which newsletter choice it confirms.
    const exp = Math.floor(inAnHour.getTime() / 1000);
    expect(tokens.verifyConfirm(sign({ p: "confirm", sid: SUBSCRIBER, n: "x", exp }), NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(tokens.verifyConfirm(sign({ p: "confirm", sid: SUBSCRIBER, n: "x", nl: "yes", exp }), NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(tokens.verifyConfirm(sign({ p: "confirm", sid: SUBSCRIBER, n: "x", nl: false, exp }), NOW)).toEqual({
      ok: true,
      subscriberId: SUBSCRIBER,
      nonce: "x",
      newsletter: false,
    });
  });
});

describe("malformed input", () => {
  const malformed: unknown[] = [
    "",
    ".",
    "..",
    "abc",
    "abc.def",
    "abc.def.ghi",
    `${confirmToken}.extra`,
    "💥.💥",
    "not base64!.not base64!",
    "x".repeat(MAX_TOKEN_LENGTH + 1),
    null,
    undefined,
    0,
    123,
    true,
    {},
    [confirmToken],
  ];

  it("is rejected without throwing", () => {
    for (const input of malformed) {
      expect(tokens.verifyConfirm(input, NOW)).toEqual({ ok: false, reason: "invalid" });
      expect(tokens.verifyManage(input)).toEqual({ ok: false });
    }
  });

  it("includes tokens padded past the length limit, even with a valid signature", () => {
    const oversized = tokens.signConfirm({
      subscriberId: SUBSCRIBER,
      nonce: "n".repeat(MAX_TOKEN_LENGTH),
      newsletter: false,
      expiresAt: inAnHour,
    });
    expect(oversized.length).toBeGreaterThan(MAX_TOKEN_LENGTH);
    expect(tokens.verifyConfirm(oversized, NOW)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("IP hashing", () => {
  const hashIp = createIpHasher(SECRET);

  it("gives 32 hex characters, the same every time for one address", () => {
    expect(hashIp("203.0.113.7")).toMatch(/^[0-9a-f]{32}$/);
    expect(hashIp("203.0.113.7")).toBe(hashIp("203.0.113.7"));
    expect(hashIp("203.0.113.7")).not.toBe(hashIp("203.0.113.8"));
    expect(hashIp("2001:db8::1")).toMatch(/^[0-9a-f]{32}$/);
  });

  it("depends on the secret, so hashes cannot be recomputed without it", () => {
    const other = createIpHasher("a-different-secret-that-is-long-enough-1");
    expect(other("203.0.113.7")).not.toBe(hashIp("203.0.113.7"));
  });

  it("is the first 32 hex characters of an HMAC under a key of its own", () => {
    const ipKey = createHmac("sha256", SECRET).update("coah/ip-hash/v1").digest();
    const expected = createHmac("sha256", ipKey).update("203.0.113.7").digest("hex").slice(0, 32);
    expect(hashIp("203.0.113.7")).toBe(expected);

    // A different key from the one that signs tokens.
    const tokenKey = createHmac("sha256", SECRET).update("coah/token-signing/v1").digest();
    expect(ipKey.equals(tokenKey)).toBe(false);
  });
});
