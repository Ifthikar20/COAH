import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSION, consent, legalDocuments, preferenceWording } from "@/content/legal";
import type { Db } from "@/lib/db";
import { manageLinkEmail } from "@/lib/email/templates";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  MINUTE,
  PRIVACY_URL,
  SITE_URL,
  countRows,
  createTestService,
  eventsFor,
  findByEmail,
  getByEmail,
  signupInput,
  tokenFrom,
  tokens,
  type TestService,
} from "./helpers/service";

const EMAIL = "ada@example.com";

let testDb: TestDb;
let db: Db;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());
beforeEach(() => resetDb(db));

/** A verified subscriber, and the manage token from their welcome email. */
async function subscribe(fixture: TestService, newsletter = false): Promise<string> {
  const { service, sender, clock } = fixture;
  await service.signup(signupInput({ newsletter }));
  await service.confirm(tokenFrom(sender.sent[0], "confirm"));
  const token = tokenFrom(sender.sent[1], "preferences");
  sender.sent.length = 0;
  clock.advance(HOUR);
  return token;
}

const NOT_MANAGE_TOKENS: unknown[] = ["", "garbage", "a.b", "x".repeat(5000), null, undefined, 7];

describe("manage links", () => {
  it("show the subscriber's current settings", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);

    expect(await fixture.service.inspectManageToken(token)).toEqual({
      state: "valid",
      emailMasked: "a•••@example.com",
      status: "active",
      waitlist: true,
      newsletter: true,
    });
  });

  it("never expire", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);

    fixture.clock.advance(5 * 365 * DAY);

    expect(await fixture.service.inspectManageToken(token)).toMatchObject({ state: "valid" });
    expect(await fixture.service.unsubscribeAll(token, "link")).toEqual({
      state: "unsubscribed",
      recordKept: true,
    });
  });

  it("are rejected when they are not ours, or are a different kind of link", async () => {
    const fixture = createTestService(db);
    const { service, sender } = fixture;
    await service.signup(signupInput());
    const confirmToken = tokenFrom(sender.sent[0], "confirm");

    for (const candidate of [...NOT_MANAGE_TOKENS, confirmToken]) {
      expect(await service.inspectManageToken(candidate)).toEqual({ state: "invalid" });
      expect(await service.updatePreferences(candidate, { waitlist: true, newsletter: true })).toEqual(
        { state: "invalid" },
      );
      expect(await service.updatePreferences(candidate, { waitlist: false, newsletter: false })).toEqual(
        { state: "invalid" },
      );
      expect(await service.unsubscribeAll(candidate, "link")).toEqual({ state: "invalid" });
      expect(await service.erase(candidate)).toEqual({ state: "invalid" });
    }
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
  });

  it("show and change nothing once the subscriber is erased", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.erase(token);

    expect(await fixture.service.inspectManageToken(token)).toEqual({ state: "invalid" });
    expect(await fixture.service.updatePreferences(token, { waitlist: true, newsletter: true })).toEqual(
      { state: "invalid" },
    );
    // Deleting again (a second press, or the link in an old email) says it is
    // done, because it is: the data is already gone.
    expect(await fixture.service.erase(token)).toEqual({ state: "erased" });
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("still answer an unsubscribe with success after the record is gone", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.erase(token);

    // The unsubscribe link in an old email must keep working: the person is
    // not emailed any more, which is all the link ever promised.
    for (const method of ["one_click", "link"] as const) {
      expect(await fixture.service.unsubscribeAll(token, method)).toEqual({
        state: "unsubscribed",
        recordKept: false,
      });
    }
    expect(await fixture.service.updatePreferences(token, { waitlist: false, newsletter: false })).toEqual(
      { state: "unsubscribed", recordKept: false },
    );
    // Nothing was created by answering.
    expect(await countRows(db, "coah_subscribers")).toBe(0);
    expect(await countRows(db, "coah_consent_events")).toBe(0);
  });
});

describe("preferences", () => {
  it("saves both settings and records the change", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, false);

    const result = await fixture.service.updatePreferences(token, {
      waitlist: false,
      newsletter: true,
    });

    expect(result).toEqual({ state: "saved" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: false,
      newsletter: true,
    });
    const event = (await eventsFor(db, EMAIL)).at(-1);
    expect(event).toMatchObject({
      type: "preferences_updated",
      // Switching the newsletter on is a fresh consent, to the wording on that page.
      consent_version: CONSENT_VERSION,
      detail: {
        method: "preferences_page",
        waitlist: false,
        newsletter: true,
        previous: { status: "active", waitlist: true, newsletter: false },
        added: { waitlist: false, newsletter: true },
        wording: { newsletter: preferenceWording(consent.preferences.newsletter) },
        ipHash: null,
        userAgent: null,
      },
    });
    expect(event?.detail.wording).not.toHaveProperty("waitlist");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ consent_version: CONSENT_VERSION });
    // No email is needed to change your own settings.
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("does not record anything when nothing changed", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);
    const before = await getByEmail(db, EMAIL);
    const eventsBefore = await eventsFor(db, EMAIL);

    expect(await fixture.service.updatePreferences(token, { waitlist: true, newsletter: true })).toEqual(
      { state: "saved" },
    );

    expect(await getByEmail(db, EMAIL)).toEqual(before);
    expect(await eventsFor(db, EMAIL)).toEqual(eventsBefore);
  });

  it("treats switching everything off as unsubscribing", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);

    const result = await fixture.service.updatePreferences(token, {
      waitlist: false,
      newsletter: false,
    });

    expect(result).toEqual({ state: "unsubscribed", recordKept: true });
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ status: "unsubscribed", waitlist: false, newsletter: false });
    expect(row.unsubscribed_at).toEqual(fixture.clock.now());
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "unsubscribed",
      detail: { method: "preferences", previousStatus: "active" },
    });
  });

  it("records where a change came from, as a hash, never the address itself", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);

    await fixture.service.updatePreferences(
      token,
      { waitlist: true, newsletter: false },
      { ip: "198.51.100.23", userAgent: "pref-browser" },
    );

    const event = (await eventsFor(db, EMAIL)).at(-1);
    expect(event).toMatchObject({
      type: "preferences_updated",
      // Only switching something off: no new consent, so no wording version.
      consent_version: null,
      detail: { ipHash: expect.stringMatching(/^[0-9a-f]{32}$/), userAgent: "pref-browser" },
    });
    expect(JSON.stringify(event)).not.toContain("198.51.100.23");
  });

  it("asks someone who is not on the list for the age and Terms statement before they join", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.unsubscribeAll(token, "link");
    const before = await getByEmail(db, EMAIL);

    expect(await fixture.service.updatePreferences(token, { waitlist: true, newsletter: true })).toEqual({
      state: "terms_required",
    });
    expect(
      await fixture.service.updatePreferences(
        token,
        { waitlist: true, newsletter: true },
        { termsAccepted: false },
      ),
    ).toEqual({ state: "terms_required" });
    expect(await getByEmail(db, EMAIL)).toEqual(before);
  });

  it("lets an unsubscribed person come back through their own link", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.unsubscribeAll(token, "link");
    fixture.clock.advance(DAY);

    expect(
      await fixture.service.updatePreferences(
        token,
        { waitlist: true, newsletter: false },
        { termsAccepted: true, ip: "203.0.113.7", userAgent: "vitest" },
      ),
    ).toEqual({ state: "saved" });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "preferences_updated",
      consent_version: CONSENT_VERSION,
      detail: {
        method: "preferences_page",
        added: { waitlist: true, newsletter: false },
        wording: {
          waitlist: preferenceWording(consent.preferences.waitlist),
          terms: consent.terms,
        },
        termsAccepted: true,
        termsVersion: legalDocuments.termsLastUpdated,
        privacyVersion: legalDocuments.privacyLastUpdated,
        ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
        userAgent: "vitest",
      },
    });

    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: false,
      unsubscribed_at: null,
    });
  });

  it("verifies an unverified address, because only its owner has the link", async () => {
    const direct = createTestService(db, { emails: false });
    await direct.service.signup(signupInput());
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ verified: false, confirmed_at: null });

    const { service, clock } = createTestService(db);
    clock.advance(HOUR);
    await service.updatePreferences(tokens.signManage(row.id), { waitlist: true, newsletter: true });

    const after = await getByEmail(db, EMAIL);
    // Already on the list (if unverified), so no Terms statement is needed.
    expect(after).toMatchObject({ status: "active", verified: true, newsletter: true });
    expect(after.confirmed_at).toEqual(clock.now());
  });

  it("replaces a sign-up request that was still waiting for confirmation", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    const token = await subscribe(fixture, false);
    // They ask for the newsletter on the sign-up form but do not confirm...
    await service.signup(signupInput({ newsletter: true }));
    const confirmLink = tokenFrom(sender.sent[0], "confirm");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ pending_newsletter: true });

    // ...and then decide in their preferences that they do not want it.
    clock.advance(MINUTE);
    await service.updatePreferences(token, { waitlist: true, newsletter: false });
    await service.updatePreferences(token, { waitlist: true, newsletter: false });

    expect(await getByEmail(db, EMAIL)).toMatchObject({
      newsletter: false,
      pending_newsletter: null,
      confirm_nonce: null,
    });
    // The older email can no longer switch the newsletter on behind their back.
    expect(await service.confirm(confirmLink)).toEqual({ state: "already_confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ newsletter: false });
  });
});

describe("unsubscribe", () => {
  it("opts the person out of everything and keeps the row as a suppression record", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);

    const result = await fixture.service.unsubscribeAll(token, "one_click");

    expect(result).toEqual({ state: "unsubscribed", recordKept: true });
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({
      status: "unsubscribed",
      waitlist: false,
      newsletter: false,
      pending_newsletter: null,
      confirm_nonce: null,
    });
    expect(row.unsubscribed_at).toEqual(fixture.clock.now());
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "unsubscribed",
      consent_version: null,
      detail: { method: "one_click", previousStatus: "active" },
    });
    expect(await fixture.service.inspectManageToken(token)).toMatchObject({
      state: "valid",
      status: "unsubscribed",
      waitlist: false,
      newsletter: false,
    });
    // Nothing is sent to someone who just asked not to be emailed.
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("is idempotent: repeating it succeeds and rewrites nothing", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.unsubscribeAll(token, "link");
    const first = await getByEmail(db, EMAIL);
    const eventsAfterFirst = await eventsFor(db, EMAIL);

    fixture.clock.advance(DAY);
    expect(await fixture.service.unsubscribeAll(token, "link")).toEqual({
      state: "unsubscribed",
      recordKept: true,
    });
    expect(await fixture.service.unsubscribeAll(token, "one_click")).toEqual({
      state: "unsubscribed",
      recordKept: true,
    });

    const row = await getByEmail(db, EMAIL);
    expect(row.unsubscribed_at).toEqual(first.unsubscribed_at);
    expect(row.updated_at).toEqual(first.updated_at);
    expect(await eventsFor(db, EMAIL)).toEqual(eventsAfterFirst);
  });

  it("cancels a confirmation that had not been used, so it cannot undo the opt-out", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    const token = await subscribe(fixture, false);
    // A request to add the newsletter, waiting for confirmation...
    await service.signup(signupInput({ newsletter: true }));
    const confirmLink = tokenFrom(sender.sent[0], "confirm");

    clock.advance(HOUR);
    expect(await service.unsubscribeAll(token, "link", { ip: "203.0.113.7", userAgent: "mail" })).toEqual({
      state: "unsubscribed",
      recordKept: true,
    });

    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ status: "unsubscribed", pending_newsletter: null, confirm_nonce: null });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "unsubscribed",
      detail: { method: "link", ipHash: expect.stringMatching(/^[0-9a-f]{32}$/), userAgent: "mail" },
    });
    expect(await service.confirm(confirmLink)).toEqual({ state: "invalid" });
  });

  it("deletes a sign-up that was never confirmed instead of keeping a suppression record", async () => {
    const fixture = createTestService(db);
    const { service, sender } = fixture;
    // Somebody typed this address; its owner uses "remove this address" in the confirmation email.
    await service.signup(signupInput({ newsletter: true }));
    await service.signup(signupInput({ email: "other@example.com", ip: "203.0.113.8" }));
    const removeToken = tokenFrom(sender.sent[0], "unsubscribe");
    expect(await service.inspectManageToken(removeToken)).toMatchObject({
      state: "valid",
      status: "pending",
    });

    for (const method of ["link", "one_click"] as const) {
      expect(await service.unsubscribeAll(removeToken, method)).toEqual({
        state: "unsubscribed",
        recordKept: false,
      });
    }

    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    // Their consent events went with the row; the other person's sign-up is untouched.
    expect(await countRows(db, "coah_subscribers")).toBe(1);
    expect(await countRows(db, "coah_consent_events")).toBe(1);
    expect(await findByEmail(db, "other@example.com")).toMatchObject({ status: "pending" });
    // The confirmation link from the same email no longer does anything.
    expect(await service.confirm(tokenFrom(sender.sent[0], "confirm"))).toEqual({ state: "invalid" });
    expect(await service.listSubscribers({ include: "all" })).toHaveLength(1);
  });

  it("deletes an unconfirmed sign-up when everything is switched off in the preferences", async () => {
    const fixture = createTestService(db);
    await fixture.service.signup(signupInput());
    const token = tokenFrom(fixture.sender.sent[0], "unsubscribe");

    expect(
      await fixture.service.updatePreferences(token, { waitlist: false, newsletter: false }),
    ).toEqual({ state: "unsubscribed", recordKept: false });
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
  });

  it("keeps the suppression record of someone who was on the list without confirming (single opt-in)", async () => {
    const fixture = createTestService(db, { emails: false });
    await fixture.service.signup(signupInput());
    const { id } = await getByEmail(db, EMAIL);

    expect(await fixture.service.unsubscribeAll(tokens.signManage(id), "link")).toEqual({
      state: "unsubscribed",
      recordKept: true,
    });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
  });

  it("excludes the person from the default export", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture);
    await fixture.service.unsubscribeAll(token, "link");

    expect(await fixture.service.listSubscribers({ include: "active" })).toEqual([]);
    const all = await fixture.service.listSubscribers({ include: "all" });
    expect(all.map((row) => [row.email, row.status])).toEqual([[EMAIL, "unsubscribed"]]);
  });
});

describe("erasure", () => {
  it("deletes the subscriber and their whole consent history", async () => {
    const fixture = createTestService(db);
    const token = await subscribe(fixture, true);
    const other = createTestService(db);
    await other.service.signup(signupInput({ email: "keep@example.com", ip: "203.0.113.8" }));
    expect(await countRows(db, "coah_consent_events")).toBe(3);

    expect(await fixture.service.erase(token)).toEqual({ state: "erased" });

    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    // Only the other person's single event is left.
    expect(await countRows(db, "coah_consent_events")).toBe(1);
    expect(await countRows(db, "coah_subscribers")).toBe(1);
    expect(await findByEmail(db, "keep@example.com")).toBeDefined();
  });

  it("leaves nothing behind that names the subscriber, in any table", async () => {
    const fixture = createTestService(db);
    const { service, clock } = fixture;
    const token = await subscribe(fixture);
    const { id } = await getByEmail(db, EMAIL);
    // Entering the address again counts an "already on the list" email against the subscriber.
    await service.signup(signupInput());
    clock.advance(HOUR);
    const allRows = async (): Promise<string> =>
      JSON.stringify(
        await Promise.all(
          ["coah_subscribers", "coah_consent_events", "coah_rate_limits", "coah_meta"].map((table) =>
            db.query(`select * from ${table}`),
          ),
        ),
      );
    expect(await allRows()).toContain(id);

    expect(await service.erase(token)).toEqual({ state: "erased" });

    const left = await allRows();
    expect(left).not.toContain(id);
    expect(left).not.toContain(EMAIL);
  });

  it("removes the suppression record too, so the address can start afresh", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    const token = await subscribe(fixture);
    await service.unsubscribeAll(token, "link");
    await service.erase(token);

    clock.advance(DAY);
    expect(await service.signup(signupInput())).toEqual({ kind: "confirmation_sent" });

    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ status: "pending" });
    expect(row.created_at).toEqual(clock.now());
    expect(sender.sent.map((message) => message.category)).toEqual(["confirm"]);
    // The link from before the erasure belongs to a record that no longer exists.
    expect(await service.inspectManageToken(token)).toEqual({ state: "invalid" });
  });
});

describe("requesting a manage link", () => {
  it("emails the link to a known address, with the unsubscribe headers", async () => {
    const fixture = createTestService(db);
    const { service, sender } = fixture;
    const token = await subscribe(fixture);

    const result = await service.requestManageLink({ email: `  ${EMAIL.toUpperCase()} `, ip: "203.0.113.7" });

    expect(result).toEqual({ kind: "ok" });
    expect(sender.sent).toHaveLength(1);
    const [message] = sender.sent;
    expect(message).toMatchObject({ to: EMAIL, category: "manage_link" });
    expect(tokenFrom(message, "preferences")).toBe(token);
    expect(message.headers).toEqual({
      "List-Unsubscribe": `<${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(token)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    const expected = manageLinkEmail({
      manageUrl: `${SITE_URL}/preferences?token=${encodeURIComponent(token)}`,
      unsubscribeUrl: `${SITE_URL}/unsubscribe?token=${encodeURIComponent(token)}`,
      privacyUrl: PRIVACY_URL,
    });
    expect(message.text).toBe(expected.text);
  });

  it("gives the same answer for unknown and malformed addresses, and sends nothing", async () => {
    const fixture = createTestService(db);
    const { service, sender } = fixture;
    await subscribe(fixture);

    const known = await service.requestManageLink({ email: EMAIL, ip: "203.0.113.1" });
    const unknown = await service.requestManageLink({ email: "nobody@example.com", ip: "203.0.113.2" });
    const malformed = await service.requestManageLink({ email: "not an address", ip: "203.0.113.3" });
    const empty = await service.requestManageLink({ email: "", ip: "203.0.113.4" });

    expect(unknown).toEqual(known);
    expect(malformed).toEqual(known);
    expect(empty).toEqual(known);
    expect(sender.sent.map((message) => message.to)).toEqual([EMAIL]);
    expect(await countRows(db, "coah_subscribers")).toBe(1);
  });

  it("works for an unsubscribed address, so they can still reach their data", async () => {
    const fixture = createTestService(db);
    const { service, sender, clock } = fixture;
    const token = await subscribe(fixture);
    await service.unsubscribeAll(token, "link");
    clock.advance(HOUR);

    await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" });

    expect(sender.sent.map((message) => message.category)).toEqual(["manage_link"]);
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
  });

  it("allows five requests an hour from one IP address", async () => {
    const { service, clock } = createTestService(db);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await service.requestManageLink({ email: EMAIL, ip: "198.51.100.1" })).toEqual({
        kind: "ok",
      });
    }
    clock.advance(15 * MINUTE);
    expect(await service.requestManageLink({ email: EMAIL, ip: "198.51.100.1" })).toEqual({
      kind: "rate_limited",
      retryAfterSeconds: 45 * 60,
    });
    expect(await service.requestManageLink({ email: EMAIL, ip: "198.51.100.2" })).toEqual({
      kind: "ok",
    });
  });

  it("answers before looking the address up, so timing gives nothing away", async () => {
    const tasks: Array<() => Promise<void>> = [];
    const fixture = createTestService(db, {
      // Collects the deferred work instead of running it, like a response that has not been sent yet.
      defer: (task) => {
        tasks.push(task);
      },
    });
    const { service, sender } = fixture;
    await service.signup(signupInput());
    await service.confirm(tokenFrom(sender.sent[0], "confirm"));
    for (const task of tasks.splice(0)) await task();
    sender.sent.length = 0;
    fixture.clock.advance(HOUR);
    const before = await getByEmail(db, EMAIL);

    const result = await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" });

    expect(result).toEqual({ kind: "ok" });
    expect(sender.sent).toHaveLength(0);
    expect(await getByEmail(db, EMAIL)).toEqual(before);
    expect(tasks).toHaveLength(1);

    await tasks[0]();
    expect(sender.sent.map((message) => message.category)).toEqual(["manage_link"]);
  });

  it("sends nothing to an address that was never confirmed, with the same answer", async () => {
    const { service, sender, clock } = createTestService(db);
    // Somebody typed the address into the sign-up form; it was never confirmed.
    await service.signup(signupInput());
    sender.sent.length = 0;
    clock.advance(HOUR);
    const before = await getByEmail(db, EMAIL);

    expect(await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" })).toEqual({
      kind: "ok",
    });
    expect(await service.requestManageLink({ email: "nobody@example.com", ip: "203.0.113.7" })).toEqual({
      kind: "ok",
    });
    // Until it is confirmed, the address receives confirmation emails and nothing else.
    expect(sender.sent).toHaveLength(0);
    expect(await getByEmail(db, EMAIL)).toEqual(before);
  });

  it("releases the slot and stays quiet when the email cannot be sent", async () => {
    const fixture = createTestService(db);
    const { service, sender } = fixture;
    await subscribe(fixture);
    sender.failing = true;

    expect(await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" })).toEqual({
      kind: "ok",
    });
    sender.failing = false;
    await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" });

    expect(sender.sent.map((message) => message.category)).toEqual(["manage_link"]);
  });
});
