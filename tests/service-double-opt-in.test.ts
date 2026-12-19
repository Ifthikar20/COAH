import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSION, consent, retention } from "@/content/legal";
import type { Db } from "@/lib/db";
import { confirmationEmail, welcomeEmail } from "@/lib/email/templates";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  MINUTE,
  SECOND,
  SITE_URL,
  countRows,
  createTestService,
  eventsFor,
  findByEmail,
  getByEmail,
  signupInput,
  tokenFrom,
  tokens,
} from "./helpers/service";

const EMAIL = "ada@example.com";
const ONE_CLICK_HEADERS = ["List-Unsubscribe", "List-Unsubscribe-Post"];

let testDb: TestDb;
let db: Db;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());
beforeEach(() => resetDb(db));

/** The part of a confirmation token that is not the signature. */
function confirmPayload(token: string): { p: string; sid: string; n: string; exp: number } {
  return JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
}

/** Signs up and confirms through the emailed link: a verified subscriber. */
async function confirmedSubscriber(
  fixture: ReturnType<typeof createTestService>,
  options: { newsletter?: boolean } = {},
): Promise<void> {
  const { service, sender } = fixture;
  await service.signup(signupInput({ newsletter: options.newsletter ?? false }));
  const result = await service.confirm(tokenFrom(sender.sent[sender.sent.length - 1], "confirm"));
  expect(result).toEqual({ state: "confirmed" });
}

describe("sign-up with double opt-in", () => {
  it("records a new address as a pending request and emails a confirmation link", async () => {
    const { service, sender, clock } = createTestService(db);

    const result = await service.signup(signupInput({ newsletter: true }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    expect(service.mode).toBe("double_opt_in");

    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({
      status: "pending",
      verified: false,
      // Nothing is switched on until the address owner confirms.
      waitlist: false,
      newsletter: false,
      pending_newsletter: true,
      pending_consent_version: CONSENT_VERSION,
      consent_version: CONSENT_VERSION,
      source: "home",
      confirmed_at: null,
      unsubscribed_at: null,
    });
    expect(row.confirm_nonce).toEqual(expect.any(String));
    expect(row.confirm_requested_at).toEqual(clock.now());
    expect(row.created_at).toEqual(clock.now());

    expect(sender.sent).toHaveLength(1);
    const [message] = sender.sent;
    expect(message).toMatchObject({ to: EMAIL, category: "confirm" });
    // Not subscribed to anything yet, so there is nothing to unsubscribe from.
    expect(message.headers).toBeUndefined();

    const token = tokenFrom(message, "confirm");
    const expected = confirmationEmail({
      confirmUrl: `${SITE_URL}/confirm?token=${encodeURIComponent(token)}`,
      newsletter: true,
      expiresInDays: retention.confirmationLinkDays,
      reason: "signup",
    });
    expect(message.subject).toBe(expected.subject);
    expect(message.text).toBe(expected.text);
    expect(message.html).toBe(expected.html);
  });

  it("writes a consent event with the wording, and never the raw IP address", async () => {
    const { service, clock } = createTestService(db);

    await service.signup(signupInput({ newsletter: true, ip: "203.0.113.7" }));

    const events = await eventsFor(db, EMAIL);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("signup_requested");
    expect(events[0].occurred_at).toEqual(clock.now());
    expect(events[0].consent_version).toBe(CONSENT_VERSION);
    expect(events[0].detail).toEqual({
      mode: "double_opt_in",
      waitlist: true,
      newsletter: true,
      termsAccepted: true,
      wording: {
        waitlist: consent.waitlist,
        newsletter: consent.newsletter,
        terms: consent.terms,
      },
      source: "home",
      ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
      userAgent: "vitest",
    });

    const everything = JSON.stringify([
      await db.query(`select * from coah_subscribers`),
      await db.query(`select * from coah_consent_events`),
      await db.query(`select * from coah_rate_limits`),
    ]);
    expect(everything).not.toContain("203.0.113.7");
  });

  it("cuts an over-long user agent and survives characters Postgres cannot store", async () => {
    const { service } = createTestService(db);

    const result = await service.signup(
      signupInput({ userAgent: `bad\u0000agent\ud83d ${"x".repeat(400)}` }),
    );

    expect(result).toEqual({ kind: "confirmation_sent" });
    const [event] = await eventsFor(db, EMAIL);
    const userAgent = event.detail.userAgent as string;
    expect(userAgent).toHaveLength(256);
    expect(userAgent.startsWith("badagent x")).toBe(true);
  });

  it("lets the latest request win while an address is still pending", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput({ newsletter: true, source: "home" }));
    const first = await getByEmail(db, EMAIL);

    clock.advance(2 * MINUTE);
    const result = await service.signup(signupInput({ newsletter: false, source: "footer" }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ status: "pending", pending_newsletter: false, source: "footer" });
    expect(row.confirm_requested_at).toEqual(clock.now());
    expect(row.id).toBe(first.id);
    expect(await countRows(db, "coah_subscribers")).toBe(1);

    expect((await eventsFor(db, EMAIL)).map((event) => event.type)).toEqual([
      "signup_requested",
      "signup_requested",
    ]);
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm", "confirm"]);

    // Confirming through either email applies the latest choice.
    await service.confirm(tokenFrom(sender.sent[0], "confirm"));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", newsletter: false });
  });

  it("keeps an unsubscribed address unsubscribed until it confirms again", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture, { newsletter: true });
    const { id } = await getByEmail(db, EMAIL);
    await service.unsubscribeAll(tokens.signManage(id), "link");
    const unsubscribedAt = clock.now();
    sender.sent.length = 0;

    clock.advance(DAY);
    const result = await service.signup(signupInput({ newsletter: true }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "unsubscribed",
      waitlist: false,
      newsletter: false,
      pending_newsletter: true,
      unsubscribed_at: unsubscribedAt,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)?.type).toBe("resubscribe_requested");
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);

    clock.advance(MINUTE);
    expect(await service.confirm(tokenFrom(sender.sent[0], "confirm"))).toEqual({
      state: "confirmed",
    });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
      unsubscribed_at: null,
    });
    // Coming back is joining again, so they are welcomed again.
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
  });

  it("asks an unverified subscriber to verify, keeping the newsletter they already have", async () => {
    // Added while no email could be sent (single opt-in), with the newsletter.
    const direct = createTestService(db, { emails: false });
    await direct.service.signup(signupInput({ newsletter: true }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", verified: false });

    const { service, sender } = createTestService(db);
    const result = await service.signup(signupInput({ newsletter: false }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: false,
      newsletter: true,
      pending_newsletter: true,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)?.type).toBe("verification_requested");
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);

    await service.confirm(tokenFrom(sender.sent[0], "confirm"));
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
    });
    // Verifying is what puts an unverified address properly on the list.
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
  });

  it("requires confirmation before adding the newsletter for a verified subscriber", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture, { newsletter: false });
    sender.sent.length = 0;

    clock.advance(HOUR);
    const result = await service.signup(signupInput({ newsletter: true }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      newsletter: false,
      pending_newsletter: true,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)?.type).toBe("newsletter_requested");

    expect(sender.sent).toHaveLength(1);
    const token = tokenFrom(sender.sent[0], "confirm");
    const expected = confirmationEmail({
      confirmUrl: `${SITE_URL}/confirm?token=${encodeURIComponent(token)}`,
      newsletter: true,
      expiresInDays: retention.confirmationLinkDays,
      reason: "update",
    });
    expect(sender.sent[0].subject).toBe(expected.subject);
    expect(sender.sent[0].text).toBe(expected.text);

    expect(await service.inspectConfirmToken(token)).toEqual({
      state: "valid",
      emailMasked: "a•••@example.com",
      newsletter: true,
    });
    expect(await service.confirm(token)).toEqual({ state: "confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ newsletter: true, pending_newsletter: null });
    // A change to what they already receive is not a new arrival: no second welcome.
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);
  });

  it("lets a newsletter-only subscriber rejoin the waitlist, after confirming, without losing the newsletter", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture, { newsletter: true });
    const { id } = await getByEmail(db, EMAIL);
    // In their preferences they leave the waitlist but keep the newsletter.
    await service.updatePreferences(tokens.signManage(id), { waitlist: false, newsletter: true });
    sender.sent.length = 0;

    clock.advance(HOUR);
    const result = await service.signup(signupInput({ newsletter: false }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      waitlist: false,
      newsletter: true,
      pending_newsletter: true,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)?.type).toBe("waitlist_requested");
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);
    const token = tokenFrom(sender.sent[0], "confirm");
    const expected = confirmationEmail({
      confirmUrl: `${SITE_URL}/confirm?token=${encodeURIComponent(token)}`,
      newsletter: true,
      expiresInDays: retention.confirmationLinkDays,
      reason: "update",
    });
    expect(sender.sent[0].text).toBe(expected.text);

    clock.advance(MINUTE);
    expect(await service.confirm(token)).toEqual({ state: "confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
    });
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);
  });

  it("only records an active subscriber's new consent version once they confirm", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture);
    sender.sent.length = 0;

    clock.advance(HOUR);
    await service.signup(signupInput({ newsletter: true, consentVersion: "2099-01-01" }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      consent_version: CONSENT_VERSION,
      pending_consent_version: "2099-01-01",
    });

    clock.advance(MINUTE);
    await service.confirm(tokenFrom(sender.sent[0], "confirm"));
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      consent_version: "2099-01-01",
      pending_consent_version: null,
    });
    const confirmed = (await eventsFor(db, EMAIL)).at(-1);
    expect(confirmed).toMatchObject({ type: "confirmed", consent_version: "2099-01-01" });
  });

  it("changes nothing for a verified subscriber with nothing new, and tells them by email", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture, { newsletter: true });
    sender.sent.length = 0;
    clock.advance(HOUR);
    const before = await getByEmail(db, EMAIL);
    const eventsBefore = await eventsFor(db, EMAIL);

    // Not ticking the newsletter on the sign-up form never switches it off.
    const result = await service.signup(signupInput({ newsletter: false }));

    expect(result).toEqual({ kind: "confirmation_sent" });
    const after = await getByEmail(db, EMAIL);
    expect(after).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
      pending_newsletter: null,
      confirm_nonce: null,
    });
    expect(after.updated_at).toEqual(before.updated_at);
    expect(await eventsFor(db, EMAIL)).toEqual(eventsBefore);

    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]).toMatchObject({ to: EMAIL, category: "already_subscribed" });
    expect(Object.keys(sender.sent[0].headers ?? {})).toEqual(ONE_CLICK_HEADERS);
  });

  it("answers the same for a new address and for one that is already on the list", async () => {
    const fixture = createTestService(db);
    await confirmedSubscriber(fixture);
    fixture.clock.advance(HOUR);

    const existing = await fixture.service.signup(signupInput());
    const fresh = await fixture.service.signup(signupInput({ email: "new@example.com" }));

    expect(existing).toEqual(fresh);
    expect(existing).toEqual({ kind: "confirmation_sent" });
  });

  it("creates one row when the same new address signs up twice at the same moment", async () => {
    const { service, sender } = createTestService(db);

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, n) => service.signup(signupInput({ ip: `203.0.113.${n}` }))),
    );

    expect(results).toEqual(Array.from({ length: 8 }, () => ({ kind: "confirmation_sent" })));
    expect(await countRows(db, "coah_subscribers")).toBe(1);
    expect(await eventsFor(db, EMAIL)).toHaveLength(8);
    // All but the first are inside the one-minute gap, so only one email goes out,
    // and its link works.
    expect(sender.sent).toHaveLength(1);
    expect(await service.confirm(tokenFrom(sender.sent[0], "confirm"))).toEqual({
      state: "confirmed",
    });
  });

  it("confirms once when the same link is submitted several times at the same moment", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");

    const results = await Promise.all(Array.from({ length: 6 }, () => service.confirm(token)));

    expect(results.filter((result) => result.state === "confirmed")).toHaveLength(1);
    expect(results.filter((result) => result.state === "already_confirmed")).toHaveLength(5);
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
    expect((await eventsFor(db, EMAIL)).map((event) => event.type).sort()).toEqual([
      "confirmed",
      "signup_requested",
    ]);
  });
});

describe("confirmation links", () => {
  it("reuses the nonce while a confirmation is outstanding, so earlier emails keep working", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput());
    clock.advance(3 * DAY);
    await service.signup(signupInput());

    const [first, second] = sender.sent.map((message) => tokenFrom(message, "confirm"));
    expect(first).not.toBe(second);
    expect(confirmPayload(first).n).toBe(confirmPayload(second).n);
    // Each link still expires on its own schedule.
    expect(confirmPayload(second).exp - confirmPayload(first).exp).toBe((3 * DAY) / SECOND);

    expect(await service.confirm(first)).toEqual({ state: "confirmed" });
    expect(await service.confirm(second)).toEqual({ state: "already_confirmed" });
  });

  it("issues a new nonce once the outstanding confirmation has expired", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput());
    clock.advance(retention.confirmationLinkDays * DAY);
    await service.signup(signupInput());

    const [first, second] = sender.sent.map((message) => tokenFrom(message, "confirm"));
    expect(confirmPayload(first).n).not.toBe(confirmPayload(second).n);
    expect(await service.confirm(first)).toEqual({ state: "expired" });
    expect(await service.confirm(second)).toEqual({ state: "confirmed" });
  });

  it("puts the person on the list and welcomes them", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput({ newsletter: true }));
    clock.advance(10 * MINUTE);

    const result = await service.confirm(tokenFrom(sender.sent[0], "confirm"));

    expect(result).toEqual({ state: "confirmed" });
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
      pending_newsletter: null,
      pending_consent_version: null,
      confirm_nonce: null,
      unsubscribed_at: null,
    });
    expect(row.confirmed_at).toEqual(clock.now());

    const event = (await eventsFor(db, EMAIL)).at(-1);
    expect(event).toMatchObject({
      type: "confirmed",
      consent_version: CONSENT_VERSION,
      detail: { mode: "double_opt_in", waitlist: true, newsletter: true, previousStatus: "pending" },
    });

    expect(sender.sent).toHaveLength(2);
    const welcome = sender.sent[1];
    expect(welcome).toMatchObject({ to: EMAIL, category: "welcome" });
    const manageToken = tokenFrom(welcome, "preferences");
    expect(welcome.headers).toEqual({
      "List-Unsubscribe": `<${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(manageToken)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    const expected = welcomeEmail({
      manageUrl: `${SITE_URL}/preferences?token=${encodeURIComponent(manageToken)}`,
      unsubscribeUrl: `${SITE_URL}/unsubscribe?token=${encodeURIComponent(manageToken)}`,
      newsletter: true,
    });
    expect(welcome.text).toBe(expected.text);
    expect(tokenFrom(welcome, "unsubscribe")).toBe(manageToken);
  });

  it("says already confirmed for a used link, without a second welcome", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");
    clock.advance(MINUTE);
    await service.confirm(token);
    const firstConfirmedAt = (await getByEmail(db, EMAIL)).confirmed_at;

    clock.advance(HOUR);
    expect(await service.confirm(token)).toEqual({ state: "already_confirmed" });
    expect(await service.inspectConfirmToken(token)).toEqual({ state: "already_confirmed" });

    expect((await getByEmail(db, EMAIL)).confirmed_at).toEqual(firstConfirmedAt);
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
    expect((await eventsFor(db, EMAIL)).map((event) => event.type)).toEqual([
      "signup_requested",
      "confirmed",
    ]);
  });

  it("keeps the first confirmation time when a later change is confirmed", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture);
    const firstConfirmedAt = (await getByEmail(db, EMAIL)).confirmed_at;

    clock.advance(DAY);
    await service.signup(signupInput({ newsletter: true }));
    await service.confirm(tokenFrom(sender.sent.at(-1)!, "confirm"));

    expect((await getByEmail(db, EMAIL)).confirmed_at).toEqual(firstConfirmedAt);
  });

  it("rejects a link after it expires", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");

    clock.advance(retention.confirmationLinkDays * DAY - SECOND);
    expect(await service.inspectConfirmToken(token)).toMatchObject({ state: "valid" });

    clock.advance(SECOND);
    expect(await service.inspectConfirmToken(token)).toEqual({ state: "expired" });
    expect(await service.confirm(token)).toEqual({ state: "expired" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending", waitlist: false });
  });

  it("rejects anything that is not a confirmation link we issued", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");
    const { id } = await getByEmail(db, EMAIL);

    const [body, signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...confirmPayload(token), exp: confirmPayload(token).exp + 1000 }),
    ).toString("base64url");

    const notOurs: unknown[] = [
      "",
      "garbage",
      `${forged}.${signature}`,
      `${body}.${signature.slice(0, -1)}A`,
      tokens.signManage(id),
      "x".repeat(5000),
      null,
      undefined,
      42,
      ["a", "b"],
    ];
    for (const candidate of notOurs) {
      expect(await service.confirm(candidate)).toEqual({ state: "invalid" });
      expect(await service.inspectConfirmToken(candidate)).toEqual({ state: "invalid" });
    }
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
  });

  it("rejects a link whose subscriber no longer exists", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");
    const { id } = await getByEmail(db, EMAIL);
    await service.erase(tokens.signManage(id));

    expect(await service.inspectConfirmToken(token)).toEqual({ state: "invalid" });
    expect(await service.confirm(token)).toEqual({ state: "invalid" });
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
  });

  it("rejects a link that an unsubscribe has cancelled", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");
    const { id } = await getByEmail(db, EMAIL);
    await service.unsubscribeAll(tokens.signManage(id), "link");

    expect(await service.inspectConfirmToken(token)).toEqual({ state: "invalid" });
    expect(await service.confirm(token)).toEqual({ state: "invalid" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed", waitlist: false });
  });

  it("shows what the link will confirm without changing anything", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput({ email: "zoë.q@example.com", newsletter: true }));
    const token = tokenFrom(sender.sent[0], "confirm");
    const before = await getByEmail(db, "zoë.q@example.com");

    expect(await service.inspectConfirmToken(token)).toEqual({
      state: "valid",
      emailMasked: "z•••@example.com",
      newsletter: true,
    });

    expect(await getByEmail(db, "zoë.q@example.com")).toEqual(before);
    expect(sender.sent).toHaveLength(1);
  });
});

describe("email throttle per address", () => {
  it("sends at most one email a minute, and still answers normally", async () => {
    const { service, sender, clock } = createTestService(db);
    expect(await service.signup(signupInput({ ip: "203.0.113.1" }))).toEqual({
      kind: "confirmation_sent",
    });

    clock.advance(59 * SECOND);
    expect(await service.signup(signupInput({ ip: "203.0.113.2", newsletter: true }))).toEqual({
      kind: "confirmation_sent",
    });
    expect(sender.sent).toHaveLength(1);
    // The request itself is still recorded.
    expect(await getByEmail(db, EMAIL)).toMatchObject({ pending_newsletter: true });

    clock.advance(SECOND);
    await service.signup(signupInput({ ip: "203.0.113.3" }));
    expect(sender.sent).toHaveLength(2);
  });

  it("sends at most five emails in 24 hours", async () => {
    const { service, sender, clock } = createTestService(db);

    for (let attempt = 0; attempt < 7; attempt += 1) {
      const result = await service.signup(signupInput({ ip: `203.0.113.${attempt}` }));
      expect(result).toEqual({ kind: "confirmation_sent" });
      clock.advance(HOUR);
    }
    expect(sender.sent).toHaveLength(5);

    // 24 hours after the first email the window starts again.
    clock.advance(17 * HOUR);
    await service.signup(signupInput({ ip: "203.0.113.50" }));
    expect(sender.sent).toHaveLength(6);
  });

  it("counts every kind of email against the same allowance", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    await confirmedSubscriber(fixture);
    sender.sent.length = 0;

    clock.advance(30 * SECOND);
    await service.requestManageLink({ email: EMAIL, ip: "203.0.113.9" });
    await service.signup(signupInput());
    expect(sender.sent).toHaveLength(0);

    clock.advance(30 * SECOND);
    await service.requestManageLink({ email: EMAIL, ip: "203.0.113.9" });
    await service.signup(signupInput());
    expect(sender.sent.map((message) => message.category)).toEqual(["manage_link"]);
  });

  it("gives the slot back when sending fails, so a retry goes through", async () => {
    const { service, sender } = createTestService(db);
    sender.failing = true;

    expect(await service.signup(signupInput())).toEqual({ kind: "email_failed" });
    expect(sender.sent).toHaveLength(0);
    // The request is saved even though the email did not go out.
    const afterFailure = await getByEmail(db, EMAIL);
    expect(afterFailure).toMatchObject({
      status: "pending",
      last_email_sent_at: null,
      email_sends_window_start: null,
      email_sends_in_window: 0,
    });

    sender.failing = false;
    // Straight away: the failed attempt must not count as "an email in the last minute".
    expect(await service.signup(signupInput())).toEqual({ kind: "confirmation_sent" });
    expect(sender.sent).toHaveLength(1);
    expect(await getByEmail(db, EMAIL)).toMatchObject({ email_sends_in_window: 1 });
    expect(await service.confirm(tokenFrom(sender.sent[0], "confirm"))).toEqual({
      state: "confirmed",
    });
  });

  it("does not fail the confirmation when the welcome email cannot be sent", async () => {
    const { service, sender } = createTestService(db);
    await service.signup(signupInput());
    const token = tokenFrom(sender.sent[0], "confirm");
    sender.failing = true;

    expect(await service.confirm(token)).toEqual({ state: "confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", verified: true });
  });
});

describe("sign-up rate limit per IP address", () => {
  it("allows ten attempts an hour from one address", async () => {
    const { service, clock } = createTestService(db);
    const from = (n: number) => signupInput({ email: `person${n}@example.com`, ip: "198.51.100.4" });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(await service.signup(from(attempt))).toEqual({ kind: "confirmation_sent" });
    }
    clock.advance(20 * MINUTE);
    expect(await service.signup(from(10))).toEqual({
      kind: "rate_limited",
      retryAfterSeconds: 40 * 60,
    });
    expect(await findByEmail(db, "person10@example.com")).toBeUndefined();

    // Someone else is unaffected.
    expect(
      await service.signup(signupInput({ email: "other@example.com", ip: "198.51.100.5" })),
    ).toEqual({ kind: "confirmation_sent" });

    clock.advance(40 * MINUTE);
    expect(await service.signup(from(11))).toEqual({ kind: "confirmation_sent" });
  });

  it("puts requests without a known address in one shared bucket of sixty", async () => {
    const { service } = createTestService(db);
    const anonymous = (n: number) => signupInput({ email: `anon${n}@example.com`, ip: null });

    for (let attempt = 0; attempt < 60; attempt += 1) {
      expect(await service.signup(anonymous(attempt))).toEqual({ kind: "confirmation_sent" });
    }
    expect(await service.signup(anonymous(60))).toMatchObject({ kind: "rate_limited" });

    const [event] = await eventsFor(db, "anon0@example.com");
    expect(event.detail.ipHash).toBeNull();
  });
});
