import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSION, consent, legalDocuments } from "@/content/legal";
import type { Db } from "@/lib/db";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  MINUTE,
  countRows,
  createTestService,
  eventsFor,
  getByEmail,
  signupInput,
  tokenFrom,
  tokens,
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

describe("sign-up with single opt-in (no email can be sent)", () => {
  it("adds a new address to the list right away, unverified", async () => {
    const { service, sender, clock } = createTestService(db, { emails: false });

    const result = await service.signup(signupInput({ newsletter: true }));

    expect(result).toEqual({ kind: "joined" });
    expect(service.mode).toBe("single_opt_in");
    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({
      status: "active",
      verified: false,
      waitlist: true,
      newsletter: true,
      consent_version: CONSENT_VERSION,
      source: "home",
      pending_newsletter: null,
      confirm_nonce: null,
      confirmed_at: null,
      unsubscribed_at: null,
    });
    expect(row.created_at).toEqual(clock.now());

    const events = await eventsFor(db, EMAIL);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "joined", consent_version: CONSENT_VERSION });
    expect(events[0].detail).toEqual({
      mode: "single_opt_in",
      waitlist: true,
      newsletter: true,
      termsAccepted: true,
      termsVersion: legalDocuments.termsLastUpdated,
      privacyVersion: legalDocuments.privacyLastUpdated,
      wording: {
        waitlist: consent.waitlist,
        newsletter: consent.newsletter,
        terms: consent.terms,
        footnote: consent.footnote,
      },
      source: "home",
      ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
      userAgent: "vitest",
    });
    expect(sender.sent).toHaveLength(0);
  });

  it("joins without the newsletter unless it was asked for", async () => {
    const { service } = createTestService(db, { emails: false });
    await service.signup(signupInput({ newsletter: false }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ waitlist: true, newsletter: false });
  });

  it("activates a request that was still waiting for a confirmation", async () => {
    const withEmail = createTestService(db);
    await withEmail.service.signup(signupInput({ newsletter: true }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
    const confirmLink = tokenFrom(withEmail.sender.sent[0], "confirm");

    // Email has since been switched off on this deployment.
    const { service, clock } = createTestService(db, { emails: false });
    clock.advance(HOUR);
    const result = await service.signup(signupInput({ newsletter: false }));

    expect(result).toEqual({ kind: "joined" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: false,
      waitlist: true,
      newsletter: false,
      pending_newsletter: null,
      pending_consent_version: null,
    });
    expect((await eventsFor(db, EMAIL)).map((event) => event.type)).toEqual([
      "signup_requested",
      "joined",
    ]);
    expect(await countRows(db, "coah_subscribers")).toBe(1);

    // The old emailed link still works, and confirms what that email described.
    clock.advance(MINUTE);
    expect(await service.confirm(confirmLink)).toEqual({ state: "confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
    });
  });

  it("never brings back an address that unsubscribed", async () => {
    const withEmail = createTestService(db);
    await withEmail.service.signup(signupInput({ newsletter: true }));
    await withEmail.service.confirm(tokenFrom(withEmail.sender.sent[0], "confirm"));
    const { id } = await getByEmail(db, EMAIL);
    await withEmail.service.unsubscribeAll(tokens.signManage(id), "link");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed", verified: true });

    const before = await getByEmail(db, EMAIL);
    const eventsBefore = await eventsFor(db, EMAIL);

    const { service, clock } = createTestService(db, { emails: false });
    clock.advance(DAY);
    // Anyone can type the address in; an opt-out is not undone by that.
    const result = await service.signup(signupInput({ newsletter: true, ip: "198.51.100.77" }));

    expect(result).toEqual({ kind: "joined" });
    expect(await getByEmail(db, EMAIL)).toEqual(before);
    expect(await eventsFor(db, EMAIL)).toEqual(eventsBefore);
    expect(await service.listSubscribers({ include: "active" })).toHaveLength(0);
  });

  it("is refused when the deployment says sign-ups must stay closed", async () => {
    const { service } = createTestService(db, { emails: false, signupBlocker: "no email provider" });
    expect(service.signupBlocker).toBe("no email provider");
    await expect(service.signup(signupInput())).rejects.toMatchObject({
      name: "NotConfiguredError",
      message: "no email provider",
    });
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("can add the newsletter for someone already on the list, but never removes it", async () => {
    const { service, clock } = createTestService(db, { emails: false });
    await service.signup(signupInput({ newsletter: false, source: "home" }));

    clock.advance(HOUR);
    expect(await service.signup(signupInput({ newsletter: true, source: "footer" }))).toEqual({
      kind: "joined",
    });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      waitlist: true,
      newsletter: true,
      // Where they first signed up is kept.
      source: "home",
    });

    clock.advance(HOUR);
    await service.signup(signupInput({ newsletter: false }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", newsletter: true });

    const events = await eventsFor(db, EMAIL);
    expect(events.map((event) => event.type)).toEqual(["joined", "joined", "joined"]);
    expect(events.map((event) => event.detail.newsletter)).toEqual([false, true, false]);
    expect(await countRows(db, "coah_subscribers")).toBe(1);
  });

  it("keeps a verified subscriber verified", async () => {
    const withEmail = createTestService(db);
    await withEmail.service.signup(signupInput());
    await withEmail.service.confirm(tokenFrom(withEmail.sender.sent[0], "confirm"));

    const { service, clock } = createTestService(db, { emails: false });
    clock.advance(HOUR);
    await service.signup(signupInput({ newsletter: true }));

    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      newsletter: true,
    });
  });

  it("still applies the rate limit per IP address", async () => {
    const { service } = createTestService(db, { emails: false });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await service.signup(signupInput({ email: `p${attempt}@example.com`, ip: "198.51.100.9" }));
    }
    expect(
      await service.signup(signupInput({ email: "p10@example.com", ip: "198.51.100.9" })),
    ).toMatchObject({ kind: "rate_limited" });
    expect(await countRows(db, "coah_subscribers")).toBe(10);
  });

  it("never sends the manage-link email either", async () => {
    const { service, sender } = createTestService(db, { emails: false });
    await service.signup(signupInput());

    expect(await service.requestManageLink({ email: EMAIL, ip: "203.0.113.7" })).toEqual({
      kind: "ok",
    });
    expect(sender.sent).toHaveLength(0);
  });
});
