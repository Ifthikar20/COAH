import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { BeehiivAudience } from "@/lib/config";
import type { Db } from "@/lib/db";
import { FRESH_OPT_IN_WINDOW_MS, type JobRow } from "@/lib/newsletter/sync";
import { createFakeBeehiiv, type FakeBeehiiv } from "./helpers/beehiiv";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  MINUTE,
  SITE_URL,
  countRows,
  createClock,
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
let fake: FakeBeehiiv;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());

beforeEach(async () => {
  await resetDb(db);
  fake = createFakeBeehiiv();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function connected(
  options: { audience?: BeehiivAudience; emails?: boolean; clock?: TestService["clock"] } = {},
): TestService {
  return createTestService(db, {
    emails: options.emails,
    clock: options.clock,
    beehiiv: { fake, audience: options.audience ?? "newsletter" },
  });
}

async function jobs(): Promise<JobRow[]> {
  return db.query<JobRow>(`select * from coah_beehiiv_jobs order by created_at, action`);
}

/** Signs up and confirms through the emailed link (double opt-in). Returns the manage token. */
async function confirmedSubscriber(fixture: TestService, email = EMAIL, newsletter = false): Promise<string> {
  const before = fixture.sender.sent.length;
  await fixture.service.signup(signupInput({ email, newsletter, ip: null }));
  const confirmation = fixture.sender.sent[before];
  await fixture.service.confirm(tokenFrom(confirmation, "confirm"));
  fixture.clock.advance(2 * MINUTE);
  return tokens.signManage((await getByEmail(db, email)).id);
}

// ------------------------------------------------------------ connection off

describe("with the connection off", () => {
  it("never writes a job, whatever happens", async () => {
    const fixture = createTestService(db);
    expect(fixture.service.newsletter).toBeNull();

    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: false });
    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: true });
    await fixture.service.unsubscribeAll(manage, "link");
    await fixture.service.erase(manage);

    const single = createTestService(db, { emails: false });
    await single.service.signup(signupInput({ email: "solo@example.com", newsletter: true }));

    expect(await countRows(db, "coah_beehiiv_jobs")).toBe(0);
    expect((await getByEmail(db, "solo@example.com")).beehiiv_state).toBe("none");
  });
});

// --------------------------------------------------------- double opt-in

describe("double opt-in, audience newsletter", () => {
  it("sends nothing for a pending sign-up", async () => {
    const fixture = connected();
    await fixture.service.signup(signupInput({ newsletter: true }));

    expect(fake.requests).toHaveLength(0);
    expect(await countRows(db, "coah_beehiiv_jobs")).toBe(0);
  });

  it("adds a confirmed newsletter subscriber with no beehiiv confirmation or welcome email", async () => {
    const fixture = connected();
    await confirmedSubscriber(fixture, EMAIL, true);

    expect(fake.creates()).toEqual([
      {
        email: EMAIL,
        reactivate_existing: true,
        send_welcome_email: false,
        double_opt_override: "off",
        utm_source: "coreofahuman-site",
        utm_medium: "signup_form",
        referring_site: SITE_URL,
      },
    ]);
    const row = await getByEmail(db, EMAIL);
    expect(row.beehiiv_state).toBe("subscribed");
    expect(row.beehiiv_subscription_id).toBe(fake.subscriptions.get(EMAIL)?.id);
    expect(row.beehiiv_synced_at).not.toBeNull();
    // A finished job is deleted.
    expect(await jobs()).toEqual([]);
  });

  it("leaves waitlist-only people out of beehiiv", async () => {
    const fixture = connected();
    await confirmedSubscriber(fixture, EMAIL, false);

    expect(fake.requests).toHaveLength(0);
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("none");
  });

  it("adds people who switch the newsletter on, and unsubscribes them when they switch it off", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, false);

    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: true });
    expect(fake.creates()).toHaveLength(1);
    expect(fake.creates()[0]).toMatchObject({ reactivate_existing: true, double_opt_override: "off" });

    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: false });
    const id = fake.subscriptions.get(EMAIL)?.id;
    expect(fake.calls().at(-1)).toBe(`PUT /subscriptions/${id}`);
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("unsubscribed");

    // Switching it on again is a fresh opt-in: the address is brought back.
    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: true });
    expect(fake.creates().at(-1)).toMatchObject({ reactivate_existing: true });
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("active");
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("subscribed");
  });

  it("sends nothing when preferences are saved unchanged", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    const before = fake.requests.length;

    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: true });

    expect(fake.requests).toHaveLength(before);
    expect(await jobs()).toEqual([]);
  });

  it("unsubscribes in beehiiv when someone unsubscribes from everything", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, true);

    await fixture.service.unsubscribeAll(manage, "one_click");

    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("unsubscribed");

    // Repeating the opt-out sends nothing more.
    const before = fake.requests.length;
    await fixture.service.unsubscribeAll(manage, "one_click");
    expect(fake.requests).toHaveLength(before);
  });

  it("does not call beehiiv when a waitlist-only person unsubscribes", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, false);
    await fixture.service.unsubscribeAll(manage, "link");
    expect(fake.requests).toHaveLength(0);
    expect(await jobs()).toEqual([]);
  });

  it("deletes the subscription when the person erases their data, by the stored id", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    const id = fake.subscriptions.get(EMAIL)?.id;

    expect(await fixture.service.erase(manage)).toEqual({ state: "erased" });

    expect(fake.calls().at(-1)).toBe(`DELETE /subscriptions/${id}`);
    expect(fake.subscriptions.has(EMAIL)).toBe(false);
    // Nothing of the address is left anywhere.
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    expect(await jobs()).toEqual([]);
  });

  it("still finds the subscription when the stored id is out of date", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    // The owner removed and re-added the address in beehiiv by hand: a new id.
    fake.subscriptions.set(EMAIL, { id: "sub_new", email: EMAIL, status: "active" });

    await fixture.service.erase(manage);

    expect(fake.calls().slice(-3)).toEqual([
      expect.stringMatching(/^DELETE \/subscriptions\/sub_(?!new)/),
      `GET /subscriptions/by_email/${EMAIL}`,
      "DELETE /subscriptions/sub_new",
    ]);
    expect(fake.subscriptions.has(EMAIL)).toBe(false);
  });

  it("erases the local record at once and keeps only a delete job while beehiiv is down", async () => {
    const fixture = connected();
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    fake.down = true;

    expect(await fixture.service.erase(manage)).toEqual({ state: "erased" });

    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    const [job] = await jobs();
    expect(job).toMatchObject({ email: EMAIL, action: "delete", attempts: 1 });
    expect(job.last_error).toContain("Could not reach beehiiv");
    expect(job.last_error).not.toContain(EMAIL);

    fake.down = false;
    fixture.clock.advance(MINUTE);
    await fixture.sync?.processDue(5);
    expect(fake.subscriptions.has(EMAIL)).toBe(false);
    expect(await jobs()).toEqual([]);
  });

  it("looks the subscription up by email when no id is known, and treats 404 as done", async () => {
    const fixture = connected();
    fake.down = true;
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    // The create never got through, so there is no id, only a queued subscribe.
    expect((await getByEmail(db, EMAIL)).beehiiv_subscription_id).toBeNull();

    fake.down = false;
    await fixture.service.erase(manage);

    expect(fake.calls().slice(-1)).toEqual([`GET /subscriptions/by_email/${EMAIL}`]);
    expect(await jobs()).toEqual([]);
  });

  it("never fails or delays what the visitor does when beehiiv is failing", async () => {
    const fixture = connected();
    fake.queue.push({ status: 500, body: "internal error" });

    await fixture.service.signup(signupInput({ newsletter: true }));
    const result = await fixture.service.confirm(tokenFrom(fixture.sender.sent[0], "confirm"));

    expect(result).toEqual({ state: "confirmed" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", newsletter: true, beehiiv_state: "none" });
    const [job] = await jobs();
    expect(job).toMatchObject({ action: "subscribe", attempts: 1 });
    expect(job.last_error).toContain("HTTP 500");
  });
});

describe("double opt-in, audience all", () => {
  it("adds every confirmed subscriber, newsletter or not", async () => {
    const fixture = connected({ audience: "all" });
    await confirmedSubscriber(fixture, EMAIL, false);

    expect(fake.creates()).toHaveLength(1);
    expect(fake.creates()[0]).toMatchObject({ email: EMAIL, double_opt_override: "off", reactivate_existing: true });
  });

  it("keeps people who switch the newsletter off, and unsubscribes people who leave the list", async () => {
    const fixture = connected({ audience: "all" });
    const manage = await confirmedSubscriber(fixture, EMAIL, true);

    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: false });
    expect(fake.calls()).toEqual(["POST /subscriptions"]);

    await fixture.service.unsubscribeAll(manage, "link");
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
  });

  it("brings back somebody who returns to the list with their own link", async () => {
    const fixture = connected({ audience: "all" });
    const manage = await confirmedSubscriber(fixture, EMAIL, false);
    await fixture.service.unsubscribeAll(manage, "link");

    await fixture.service.updatePreferences(
      manage,
      { waitlist: true, newsletter: false },
      { termsAccepted: true },
    );

    expect(fake.creates().at(-1)).toMatchObject({ reactivate_existing: true });
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("active");
  });
});

// --------------------------------------------------------- single opt-in

describe("single opt-in", () => {
  it("adds a newsletter sign-up with beehiiv's own confirmation, never reactivating (audience newsletter)", async () => {
    const fixture = connected({ emails: false });

    await fixture.service.signup(signupInput({ newsletter: true }));

    expect(fake.creates()).toEqual([
      expect.objectContaining({ email: EMAIL, double_opt_override: "on", reactivate_existing: false }),
    ]);
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("pending");
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("subscribed");
  });

  it("leaves a waitlist-only join out under audience newsletter, and adds it under all", async () => {
    await connected({ emails: false }).service.signup(signupInput({ newsletter: false }));
    expect(fake.requests).toHaveLength(0);

    await connected({ emails: false, audience: "all" }).service.signup(
      signupInput({ email: "all@example.com", newsletter: false }),
    );
    expect(fake.creates()).toEqual([
      expect.objectContaining({ email: "all@example.com", double_opt_override: "on", reactivate_existing: false }),
    ]);
  });

  it("does not bring back an address that unsubscribed, when it is typed in again", async () => {
    const fixture = connected({ emails: false });
    await fixture.service.signup(signupInput({ newsletter: true }));
    const manage = tokens.signManage((await getByEmail(db, EMAIL)).id);
    await fixture.service.unsubscribeAll(manage, "link");
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");

    fixture.clock.advance(HOUR);
    await fixture.service.signup(signupInput({ newsletter: true }));

    expect(fake.creates().at(-1)).toMatchObject({ reactivate_existing: false });
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
  });
});

// ------------------------------------------------------- reactivation

describe("reactivate_existing", () => {
  it("is sent on retries only within a day of the opt-in", async () => {
    const fixture = connected();
    fake.down = true;
    await confirmedSubscriber(fixture, EMAIL, true);
    fake.down = false;

    // A retry soon after the confirmation still carries the opt-in.
    fake.queue.push({ status: 503 });
    fixture.clock.advance(MINUTE);
    await fixture.sync?.processDue(5);
    expect(fake.creates().at(-1)).toMatchObject({ reactivate_existing: true });

    // One much later does not.
    fixture.clock.advance(FRESH_OPT_IN_WINDOW_MS);
    await fixture.sync?.processDue(5);
    expect(fake.creates().at(-1)).toMatchObject({ reactivate_existing: false });
    expect(await jobs()).toEqual([]);
  });

  it("is never sent by the backfill", async () => {
    // People who joined before the connection was switched on.
    const before = createTestService(db, { clock: createClock() });
    await confirmedSubscriber(before, EMAIL, true);
    expect(fake.requests).toHaveLength(0);

    const fixture = connected();
    const summary = await fixture.sync?.runSync();

    expect(summary?.queuedByBackfill).toEqual({ subscribe: 1, unsubscribe: 0 });
    expect(fake.creates()).toEqual([expect.objectContaining({ email: EMAIL, reactivate_existing: false })]);
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("subscribed");
  });

  it("an old create that finds the address unsubscribed in beehiiv switches the newsletter off here", async () => {
    const before = createTestService(db);
    await confirmedSubscriber(before, EMAIL, true);
    fake.subscriptions.set(EMAIL, { id: "sub_old", email: EMAIL, status: "inactive" });

    const fixture = connected({ clock: before.clock });
    await fixture.sync?.runSync();

    const row = await getByEmail(db, EMAIL);
    expect(row).toMatchObject({ status: "active", waitlist: true, newsletter: false, beehiiv_state: "unsubscribed" });
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
    const last = (await eventsFor(db, EMAIL)).at(-1);
    expect(last).toMatchObject({ type: "preferences_updated", detail: { method: "beehiiv", newsletter: false } });
    // Nothing is echoed back.
    expect(await jobs()).toEqual([]);
    expect(fake.calls().filter((call) => call.startsWith("PUT"))).toEqual([]);
  });
});

// -------------------------------------------------------------- the queue

describe("the sync queue", () => {
  it("writes the job in the same transaction as the change", async () => {
    const fixture = connected();
    await fixture.service.signup(signupInput({ newsletter: true }));
    const row = await getByEmail(db, EMAIL);
    const active = { ...row, status: "active" as const, newsletter: true };

    await expect(
      db.transaction(async (tx) => {
        await fixture.sync?.afterChange(tx, row, active, { optIn: true }, fixture.clock.now());
        throw new Error("the change failed");
      }),
    ).rejects.toThrow("the change failed");
    expect(await jobs()).toEqual([]);

    await db.transaction(async (tx) => {
      await fixture.sync?.afterChange(tx, row, active, { optIn: true }, fixture.clock.now());
    });
    expect(await jobs()).toHaveLength(1);
  });

  it("keeps only the latest intent for an address", async () => {
    const fixture = connected();
    fake.down = true;
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    // The subscribe that failed has been tried once.
    expect((await jobs()).map((job) => [job.action, job.attempts])).toEqual([["subscribe", 1]]);

    fake.subscriptions.set(EMAIL, { id: "sub_x", email: EMAIL, status: "active" });
    await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: false });

    const queued = await jobs();
    expect(queued.map((job) => [job.action, job.attempts, job.fresh_opt_in_at])).toEqual([
      ["unsubscribe", 1, null],
    ]);
    // Replaced, so the backoff started over; the one attempt is the new job's own.
    expect(queued[0].last_error).toContain("Could not reach beehiiv");
  });

  it("lets a delete replace everything and never be replaced", async () => {
    const fixture = connected();
    fake.down = true;
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    await fixture.service.erase(manage);
    expect((await jobs()).map((job) => job.action)).toEqual(["delete"]);

    // The same person signs up again and confirms: the new opt-in waits behind the delete.
    fixture.clock.advance(HOUR);
    await confirmedSubscriber(fixture, EMAIL, true);
    expect((await jobs()).map((job) => job.action).sort()).toEqual(["delete", "subscribe"]);

    const manageAgain = tokens.signManage((await getByEmail(db, EMAIL)).id);
    await fixture.service.updatePreferences(manageAgain, { waitlist: true, newsletter: false });
    expect((await jobs()).map((job) => job.action).sort()).toEqual(["delete", "unsubscribe"]);

    // When beehiiv is back the delete runs first, then the latest intent.
    fake.down = false;
    fake.subscriptions.set(EMAIL, { id: "sub_old", email: EMAIL, status: "active" });
    fixture.clock.advance(DAY);
    await fixture.sync?.processDue(1);
    expect(fake.calls().slice(-2)).toEqual([`GET /subscriptions/by_email/${EMAIL}`, "DELETE /subscriptions/sub_old"]);
    expect((await jobs()).map((job) => job.action)).toEqual(["unsubscribe"]);
  });

  it("backs off 1 minute, 5 minutes, 30 minutes, 2 hours, then every 6 hours", async () => {
    const fixture = connected();
    fake.down = true;
    await confirmedSubscriber(fixture, EMAIL, true);
    const start = (await jobs())[0];
    const gaps: number[] = [];
    let previous = start;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      fixture.clock.advance(previous.next_attempt_at.getTime() - fixture.clock.now().getTime());
      await fixture.sync?.processDue(5);
      const [next] = await jobs();
      gaps.push(previous.next_attempt_at.getTime() - previous.updated_at.getTime());
      previous = next;
    }
    gaps.push(previous.next_attempt_at.getTime() - previous.updated_at.getTime());
    expect(gaps).toEqual([MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 6 * HOUR, 6 * HOUR]);
    expect(previous.attempts).toBe(6);
  });

  it("does not retry a job before it is due", async () => {
    const fixture = connected();
    fake.down = true;
    await fixture.service.signup(signupInput({ newsletter: true }));
    await fixture.service.confirm(tokenFrom(fixture.sender.sent[0], "confirm"));
    fake.down = false;
    const calls = fake.requests.length;

    fixture.clock.advance(30 * 1000);
    expect(await fixture.sync?.processDue(5)).toEqual({ attempted: 0, succeeded: 0, failed: 0, postponed: 0 });
    expect(fake.requests).toHaveLength(calls);
  });

  it("honours Retry-After on a 429 for every job, and waits at least that long", async () => {
    const fixture = connected();
    fake.queue.push({ status: 429, headers: { "retry-after": "600" } });
    await confirmedSubscriber(fixture, EMAIL, true);
    const [job] = await jobs();
    expect(job.next_attempt_at.getTime() - job.updated_at.getTime()).toBe(600 * 1000);

    // Other work waits as well while beehiiv asked us to.
    const manageOther = await confirmedSubscriber(fixture, "other@example.com", true);
    expect(manageOther).toBeTruthy();
    expect(fake.creates().map((body) => body.email)).toEqual([EMAIL]);
    expect((await fixture.sync?.overview())?.pausedUntil).not.toBeNull();

    fixture.clock.advance(10 * MINUTE);
    await fixture.sync?.processDue(5);
    expect(fake.creates().map((body) => body.email).sort()).toEqual([EMAIL, EMAIL, "other@example.com"].sort());
    expect(await jobs()).toEqual([]);
  });

  it("caps the work one request does and the calls per minute", async () => {
    // 30 people join before the connection exists.
    const before = createTestService(db, { emails: false });
    for (let index = 0; index < 30; index += 1) {
      await before.service.signup(signupInput({ email: `p${index}@example.com`, newsletter: true, ip: null }));
    }

    const fixture = connected({ emails: false });
    // A sign-up retries at most two older jobs on its way out.
    const summary = await fixture.sync?.runSync();
    expect(summary?.queuedByBackfill.subscribe).toBe(30);
    expect(summary?.jobs.attempted).toBe(10);

    await fixture.service.signup(signupInput({ email: "new@example.com", newsletter: false, ip: null }));
    expect(fake.creates()).toHaveLength(12);

    // Never more than 20 calls a minute, across all of it.
    await fixture.sync?.runSync();
    await fixture.sync?.runSync();
    expect(fake.requests.length).toBeLessThanOrEqual(20);
    const postponed = await fixture.sync?.processDue(5);
    expect(postponed?.attempted).toBe(0);
    expect(postponed?.postponed).toBeGreaterThan(0);

    fixture.clock.advance(MINUTE);
    await fixture.sync?.processDue(5);
    expect(fake.requests.length).toBe(25);
  });

  it("does not delete a newer intent that arrived while a job was running", async () => {
    const fixture = connected();
    await fixture.service.signup(signupInput({ newsletter: true }));
    const manage = tokens.signManage((await getByEmail(db, EMAIL)).id);
    fake.onRequest = async (request) => {
      if (request.method !== "POST") return;
      fake.onRequest = null;
      // While the create is in flight, the person switches the newsletter off.
      await fixture.service.updatePreferences(manage, { waitlist: true, newsletter: false });
    };

    await fixture.service.confirm(tokenFrom(fixture.sender.sent[0], "confirm"));

    const queued = await jobs();
    expect(queued.map((job) => job.action)).toEqual(["unsubscribe"]);
    expect(queued[0].locked_until).toBeNull();

    await fixture.sync?.processDue(5);
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("inactive");
    expect(await jobs()).toEqual([]);
  });

  it("holds back a delete until a create that is still running is over", async () => {
    const fixture = connected();
    await fixture.service.signup(signupInput({ newsletter: true }));
    const manage = tokens.signManage((await getByEmail(db, EMAIL)).id);
    fake.onRequest = async (request) => {
      if (request.method !== "POST") return;
      fake.onRequest = null;
      // The person erases their data while the create is on its way to beehiiv.
      expect(await fixture.service.erase(manage)).toEqual({ state: "erased" });
    };

    await fixture.service.confirm(tokenFrom(fixture.sender.sent[0], "confirm"));

    // The create landed after all, and the delete did not run before it.
    expect(fake.subscriptions.has(EMAIL)).toBe(true);
    const [job] = await jobs();
    expect(job).toMatchObject({ action: "delete", attempts: 0 });
    expect(job.next_attempt_at.getTime()).toBeGreaterThan(fixture.clock.now().getTime());

    fixture.clock.advance(3 * MINUTE);
    await fixture.sync?.processDue(5);
    expect(fake.subscriptions.has(EMAIL)).toBe(false);
    expect(await jobs()).toEqual([]);
  });

  it("drops a subscribe whose person is no longer eligible when it runs", async () => {
    const fixture = connected();
    fake.down = true;
    const manage = await confirmedSubscriber(fixture, EMAIL, true);
    // Opted out in a way that queues nothing (as a webhook would).
    await db.query(`update coah_subscribers set newsletter = false where email = $1`, [EMAIL]);
    expect(manage).toBeTruthy();

    fake.down = false;
    fixture.clock.advance(MINUTE);
    await fixture.sync?.processDue(5);

    expect(fake.creates()).toHaveLength(1); // only the failed first attempt
    expect(await jobs()).toEqual([]);
  });
});

// ------------------------------------------------------- reconciliation

describe("reconciliation (Sync now)", () => {
  it("switches the newsletter off for people beehiiv no longer mails, without echoing", async () => {
    const fixture = connected();
    await confirmedSubscriber(fixture, EMAIL, true);
    await confirmedSubscriber(fixture, "stays@example.com", true);
    fake.subscriptions.get(EMAIL)!.status = "inactive";
    fixture.clock.advance(HOUR);
    const before = fake.requests.length;

    const summary = await fixture.sync?.runSync();

    expect(summary?.reconciliation).toEqual({ checked: 2, inStep: 1, optedOut: 1, errors: 0 });
    expect(JSON.stringify(summary)).not.toContain("@");
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      newsletter: false,
      beehiiv_state: "unsubscribed",
    });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "preferences_updated",
      detail: { method: "beehiiv", reason: "status inactive" },
    });
    expect(fake.calls().slice(before).every((call) => call.startsWith("GET "))).toBe(true);
    expect(await jobs()).toEqual([]);
  });

  it("unsubscribes from everything under audience all, and when beehiiv no longer has them", async () => {
    const fixture = connected({ audience: "all" });
    await confirmedSubscriber(fixture, EMAIL, false);
    fake.subscriptions.delete(EMAIL);
    fixture.clock.advance(HOUR);

    await fixture.sync?.runSync();

    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "unsubscribed",
      waitlist: false,
      newsletter: false,
      beehiiv_state: "none",
      beehiiv_subscription_id: null,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "unsubscribed",
      detail: { method: "beehiiv", reason: "not found" },
    });
  });

  it("leaves people who are still confirming in beehiiv alone", async () => {
    const fixture = connected({ emails: false });
    await fixture.service.signup(signupInput({ newsletter: true }));
    expect(fake.subscriptions.get(EMAIL)?.status).toBe("pending");
    fixture.clock.advance(2 * HOUR);

    const summary = await fixture.sync?.runSync();

    expect(summary?.reconciliation).toMatchObject({ checked: 1, inStep: 0, optedOut: 0 });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ newsletter: true, beehiiv_state: "subscribed" });
  });

  it("checks the least recently checked first, a small batch at a time, and records when it ran", async () => {
    const fixture = connected();
    for (let index = 0; index < 12; index += 1) {
      await confirmedSubscriber(fixture, `p${index}@example.com`, true);
    }
    fixture.clock.advance(HOUR);
    const before = fake.requests.length;

    await fixture.sync?.runSync();
    const firstBatch = fake.calls().slice(before);
    expect(firstBatch).toHaveLength(10);
    expect(firstBatch[0]).toBe("GET /subscriptions/by_email/p0@example.com");

    fixture.clock.advance(MINUTE);
    const middle = fake.requests.length;
    await fixture.sync?.runSync();
    // The two left over; the ten just checked are not due again yet.
    expect(fake.calls().slice(middle)).toEqual([
      "GET /subscriptions/by_email/p10@example.com",
      "GET /subscriptions/by_email/p11@example.com",
    ]);

    const overview = await fixture.sync?.overview();
    expect(overview?.lastReconcileAt?.getTime()).toBe(fixture.clock.now().getTime());
  });
});

// --------------------------------------------------------------- overview

describe("overview", () => {
  it("counts who is in step and lists failing jobs without any address", async () => {
    const fixture = connected();
    await confirmedSubscriber(fixture, EMAIL, true);
    fake.down = true;
    const manage = await confirmedSubscriber(fixture, "late@example.com", true);
    await confirmedSubscriber(fixture, "waitlist@example.com", false);
    await fixture.service.erase(manage);

    const overview = await fixture.sync?.overview();

    expect(overview).toMatchObject({
      audience: "newsletter",
      webhookEnabled: false,
      shouldBeThere: 1,
      inStep: 1,
      leftThroughBeehiiv: 0,
      queued: 1,
      failingCount: 1,
      pendingDeletes: 1,
      failingDeletes: 1,
    });
    expect(overview?.failing).toEqual([
      {
        action: "delete",
        attempts: 1,
        lastError: expect.stringContaining("Could not reach beehiiv"),
        nextAttemptAt: expect.any(Date),
      },
    ]);
    expect(JSON.stringify(overview)).not.toContain("@");
  });
});
