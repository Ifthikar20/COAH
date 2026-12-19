import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONSENT_VERSION, retention } from "@/content/legal";
import type { Db } from "@/lib/db";
import { hitRateLimit, refundRateLimit } from "@/lib/ratelimit";
import { toCsv, type SubscriberExportRow } from "@/lib/waitlist/service";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  MINUTE,
  SECOND,
  SITE_URL,
  countRows,
  createClock,
  createTestService,
  findByEmail,
  getByEmail,
  signupInput,
  tokenFrom,
  tokens,
} from "./helpers/service";

let testDb: TestDb;
let db: Db;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());
beforeEach(() => resetDb(db));

describe("rate limiter", () => {
  const rule = { key: "test:abc", limit: 3, windowSeconds: 60 };

  it("allows up to the limit inside one window, then says how long to wait", async () => {
    const clock = createClock();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await hitRateLimit(db, rule, clock.now())).toMatchObject({ allowed: true });
      clock.advance(10 * SECOND);
    }
    // 30 seconds into the 60 second window.
    expect(await hitRateLimit(db, rule, clock.now())).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    clock.advance(29 * SECOND);
    expect(await hitRateLimit(db, rule, clock.now())).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("starts a new window once the old one has run out", async () => {
    const clock = createClock();
    for (let attempt = 0; attempt < 4; attempt += 1) await hitRateLimit(db, rule, clock.now());

    clock.advance(60 * SECOND);
    expect(await hitRateLimit(db, rule, clock.now())).toEqual({
      allowed: true,
      retryAfterSeconds: 60,
    });
    const [bucket] = await db.query<{ window_start: Date; count: number }>(
      `select window_start, count from coah_rate_limits where key = $1`,
      [rule.key],
    );
    expect(bucket.count).toBe(1);
    expect(bucket.window_start).toEqual(clock.now());
  });

  it("counts each key separately", async () => {
    const now = createClock().now();
    for (let attempt = 0; attempt < 4; attempt += 1) await hitRateLimit(db, rule, now);

    expect(await hitRateLimit(db, { ...rule, key: "test:other" }, now)).toMatchObject({
      allowed: true,
    });
  });

  it("never lets simultaneous attempts through beyond the limit", async () => {
    const now = createClock().now();

    const results = await Promise.all(
      Array.from({ length: 12 }, () => hitRateLimit(db, rule, now)),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(3);
    const [bucket] = await db.query<{ count: number }>(
      `select count from coah_rate_limits where key = $1`,
      [rule.key],
    );
    expect(bucket.count).toBe(12);
  });

  it("can give an attempt back", async () => {
    const now = createClock().now();
    for (let attempt = 0; attempt < 3; attempt += 1) await hitRateLimit(db, rule, now);

    await refundRateLimit(db, rule.key);
    expect(await hitRateLimit(db, rule, now)).toMatchObject({ allowed: true });
    expect(await hitRateLimit(db, rule, now)).toMatchObject({ allowed: false });

    // Refunding a key that was never counted is harmless.
    await refundRateLimit(db, "test:never-seen");
    expect(await countRows(db, "coah_rate_limits")).toBe(1);
  });
});

describe("export password guard", () => {
  it("allows ten wrong passwords per 15 minutes per IP address", async () => {
    const { service, clock } = createTestService(db);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(await service.countAdminLoginAttempt("198.51.100.7")).toMatchObject({ allowed: true });
    }
    clock.advance(5 * MINUTE);
    expect(await service.countAdminLoginAttempt("198.51.100.7")).toEqual({
      allowed: false,
      retryAfterSeconds: 10 * 60,
    });
    expect(await service.countAdminLoginAttempt("198.51.100.8")).toMatchObject({ allowed: true });

    clock.advance(10 * MINUTE);
    expect(await service.countAdminLoginAttempt("198.51.100.7")).toMatchObject({ allowed: true });
  });

  it("does not count attempts that are forgiven", async () => {
    const { service } = createTestService(db);
    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect(await service.countAdminLoginAttempt(null)).toMatchObject({ allowed: true });
      await service.forgiveAdminLoginAttempt(null);
    }
  });
});

describe("retention purge", () => {
  it("deletes only pending sign-ups that were never confirmed in time", async () => {
    const { service, sender, clock } = createTestService(db);
    // Never confirms.
    await service.signup(signupInput({ email: "stale@example.com", ip: "203.0.113.1" }));
    // Confirms.
    await service.signup(signupInput({ email: "active@example.com", ip: "203.0.113.2" }));
    await service.confirm(tokenFrom(sender.sent[1], "confirm"));
    // Confirms, then unsubscribes: must stay as a suppression record.
    await service.signup(signupInput({ email: "gone@example.com", ip: "203.0.113.3" }));
    await service.confirm(tokenFrom(sender.sent[3], "confirm"));
    const gone = await getByEmail(db, "gone@example.com");
    await service.unsubscribeAll(tokens.signManage(gone.id), "link");

    // Signs up later and is still within the retention period at purge time.
    clock.advance(10 * DAY);
    await service.signup(signupInput({ email: "recent@example.com", ip: "203.0.113.4" }));

    clock.advance((retention.unconfirmedDays - 10) * DAY + SECOND);
    const result = await service.purgeStale();

    expect(result).toMatchObject({ ran: true, pendingRemoved: 1 });
    expect(await findByEmail(db, "stale@example.com")).toBeUndefined();
    expect(await findByEmail(db, "recent@example.com")).toMatchObject({ status: "pending" });
    expect(await findByEmail(db, "active@example.com")).toMatchObject({ status: "active" });
    expect(await findByEmail(db, "gone@example.com")).toMatchObject({ status: "unsubscribed" });

    // The stale person's consent events went with their row.
    const [orphans] = await db.query<{ n: number }>(
      `select count(*)::int as n from coah_consent_events e
       where not exists (select 1 from coah_subscribers s where s.id = e.subscriber_id)`,
    );
    expect(orphans.n).toBe(0);
  });

  it("restarts the clock when a pending address asks again", async () => {
    const { service, clock } = createTestService(db);
    await service.signup(signupInput({ email: "again@example.com" }));

    // Two days before the first request would be purged, the address asks again.
    clock.advance((retention.unconfirmedDays - 2) * DAY);
    await service.signup(signupInput({ email: "again@example.com" }));

    // Well past the first request's deadline, but not the second's.
    clock.advance((retention.unconfirmedDays - 2) * DAY);
    expect(await service.purgeStale()).toMatchObject({ ran: true, pendingRemoved: 0 });
    expect(await findByEmail(db, "again@example.com")).toMatchObject({ status: "pending" });

    clock.advance(2 * DAY + SECOND);
    expect(await service.purgeStale()).toMatchObject({ ran: true, pendingRemoved: 1 });
  });

  it("removes rate-limit rows older than two days", async () => {
    const { service, clock } = createTestService(db);
    await hitRateLimit(db, { key: "test:old", limit: 5, windowSeconds: 60 }, clock.now());
    clock.advance(2 * DAY - HOUR);
    await hitRateLimit(db, { key: "test:fresh", limit: 5, windowSeconds: 60 }, clock.now());
    clock.advance(HOUR + SECOND);

    expect(await service.purgeStale()).toEqual({ ran: true, pendingRemoved: 0, rateLimitsRemoved: 1 });

    const keys = await db.query<{ key: string }>(`select key from coah_rate_limits order by key`);
    expect(keys).toEqual([{ key: "test:fresh" }]);
  });

  it("does the work at most once every six hours", async () => {
    const { service, clock } = createTestService(db);

    expect(await service.purgeStale()).toMatchObject({ ran: true });
    expect(await service.purgeStale()).toEqual({ ran: false, pendingRemoved: 0, rateLimitsRemoved: 0 });

    clock.advance(6 * HOUR - SECOND);
    expect(await service.purgeStale()).toMatchObject({ ran: false });

    clock.advance(SECOND);
    expect(await service.purgeStale()).toMatchObject({ ran: true });
    expect(await service.purgeStale()).toMatchObject({ ran: false });
  });

  it("lets only one of several simultaneous callers do the work", async () => {
    const clock = createClock();
    // Separate service instances over one database, like separate server processes.
    const services = Array.from({ length: 6 }, () => createTestService(db, { clock }).service);

    const first = await Promise.all(services.map((service) => service.purgeStale()));
    expect(first.filter((result) => result.ran)).toHaveLength(1);

    clock.advance(6 * HOUR);
    const second = await Promise.all(services.map((service) => service.purgeStale()));
    expect(second.filter((result) => result.ran)).toHaveLength(1);
  });

  it("runs after a successful sign-up without getting in its way", async () => {
    const { service, clock } = createTestService(db);
    await service.signup(signupInput({ email: "stale@example.com", ip: "203.0.113.1" }));

    clock.advance((retention.unconfirmedDays + 1) * DAY);
    expect(await service.signup(signupInput({ email: "new@example.com", ip: "203.0.113.2" }))).toEqual({
      kind: "confirmation_sent",
    });

    expect(await findByEmail(db, "stale@example.com")).toBeUndefined();
    expect(await findByEmail(db, "new@example.com")).toMatchObject({ status: "pending" });
  });
});

describe("overview", () => {
  it("is all zeroes for an empty list", async () => {
    const { service } = createTestService(db);

    expect(await service.getOverview()).toEqual({
      pending: 0,
      active: 0,
      unsubscribed: 0,
      newsletter: 0,
      confirmedLast7Days: 0,
      confirmedLast30Days: 0,
    });
  });

  it("counts people by status, newsletter opt-ins and recent confirmations", async () => {
    const { service, sender, clock } = createTestService(db);
    let client = 0;
    /** Signs up; confirms too unless told not to. Returns the manage token. */
    const signUp = async (
      email: string,
      options: { newsletter?: boolean; confirm?: boolean } = {},
    ): Promise<string> => {
      client += 1;
      await service.signup(
        signupInput({ email, newsletter: options.newsletter ?? false, ip: `203.0.113.${client}` }),
      );
      const message = sender.sent[sender.sent.length - 1];
      if (options.confirm !== false) await service.confirm(tokenFrom(message, "confirm"));
      return tokenFrom(message, "unsubscribe");
    };

    // 40 days ago: outside both windows.
    await signUp("old@example.com", { newsletter: true });
    clock.advance(10 * DAY);
    // 30 days ago to the second: still inside the 30-day window.
    await signUp("edge@example.com");
    clock.advance(20 * DAY);
    // 10 days ago: within 30 days only. Unsubscribed since, which does not undo the confirmation.
    const leaver = await signUp("leaver@example.com", { newsletter: true });
    await service.unsubscribeAll(leaver, "link");
    clock.advance(3 * DAY + SECOND);
    // Will be one second inside the 7-day window when the counts are read.
    await signUp("recent@example.com", { newsletter: true });
    clock.advance(7 * DAY - SECOND);
    await signUp("today@example.com");
    // Asked for the newsletter but never confirmed: not counted as an opt-in.
    await signUp("pending@example.com", { newsletter: true, confirm: false });
    await signUp("pending-too@example.com", { confirm: false });

    expect(await service.getOverview()).toEqual({
      pending: 2,
      active: 4,
      unsubscribed: 1,
      newsletter: 2,
      confirmedLast7Days: 2,
      confirmedLast30Days: 4,
    });

    // Two seconds later both edge cases have moved out of their windows.
    clock.advance(2 * SECOND);
    expect(await service.getOverview()).toMatchObject({
      confirmedLast7Days: 1,
      confirmedLast30Days: 3,
    });
  });

  it("counts people who joined without confirming as on the list, with no confirmation", async () => {
    const { service } = createTestService(db, { emails: false });
    await service.signup(signupInput({ newsletter: true }));

    expect(await service.getOverview()).toEqual({
      pending: 0,
      active: 1,
      unsubscribed: 0,
      newsletter: 1,
      confirmedLast7Days: 0,
      confirmedLast30Days: 0,
    });
  });

  it("reads the counts with a single statement and changes nothing when no purge is due", async () => {
    const statements: string[] = [];
    const recording: Db = {
      query: (sql, params) => {
        statements.push(sql);
        return db.query(sql, params);
      },
      transaction: (fn) => db.transaction(fn),
      close: () => db.close(),
    };
    const { service } = createTestService(recording);
    await service.signup(signupInput());
    const before = await db.query(`select * from coah_subscribers`);
    statements.length = 0;

    await service.getOverview();

    // The sign-up has just run the purge, so all the overview adds is the
    // check that none is due, and the counts.
    expect(statements).toHaveLength(2);
    for (const statement of statements) expect(statement.trimStart().startsWith("select")).toBe(true);
    expect(await db.query(`select * from coah_subscribers`)).toEqual(before);
  });
});

describe("export", () => {
  it("lists only people who are on the list unless everything is asked for", async () => {
    const { service, sender, clock } = createTestService(db);
    await service.signup(signupInput({ email: "pending@example.com", ip: "203.0.113.1" }));
    clock.advance(MINUTE);
    await service.signup(
      signupInput({ email: "active@example.com", ip: "203.0.113.2", newsletter: true, source: "footer" }),
    );
    const joinedAt = clock.now();
    clock.advance(MINUTE);
    await service.confirm(tokenFrom(sender.sent[1], "confirm"));
    const confirmedAt = clock.now();
    clock.advance(MINUTE);
    await service.signup(signupInput({ email: "gone@example.com", ip: "203.0.113.3" }));
    await service.confirm(tokenFrom(sender.sent[3], "confirm"));
    const gone = await getByEmail(db, "gone@example.com");
    await service.unsubscribeAll(tokens.signManage(gone.id), "link");

    const active = await service.listSubscribers({ include: "active" });
    const { id } = await getByEmail(db, "active@example.com");
    const token = tokens.signManage(id);
    expect(active).toEqual([
      {
        email: "active@example.com",
        status: "active",
        verified: true,
        waitlist: true,
        newsletter: true,
        consent_version: expect.any(String),
        source: "footer",
        created_at: joinedAt.toISOString(),
        confirmed_at: confirmedAt.toISOString(),
        unsubscribed_at: null,
        beehiiv_state: "none",
        manage_url: `${SITE_URL}/preferences?token=${encodeURIComponent(token)}`,
        unsubscribe_url: `${SITE_URL}/unsubscribe?token=${encodeURIComponent(token)}`,
      },
    ]);

    const all = await service.listSubscribers({ include: "all" });
    expect(all.map((row) => [row.email, row.status])).toEqual([
      ["pending@example.com", "pending"],
      ["active@example.com", "active"],
      ["gone@example.com", "unsubscribed"],
    ]);

    // The exported links really are that person's working links.
    const exportedToken = new URL(active[0].unsubscribe_url).searchParams.get("token");
    expect(await service.inspectManageToken(exportedToken)).toMatchObject({
      state: "valid",
      emailMasked: "a•••@example.com",
    });
  });
});

describe("CSV", () => {
  const row: SubscriberExportRow = {
    email: "ada@example.com",
    status: "active",
    verified: true,
    waitlist: true,
    newsletter: false,
    consent_version: CONSENT_VERSION,
    source: "home",
    created_at: "2026-12-19T12:00:00.000Z",
    confirmed_at: "2026-12-19T12:05:00.000Z",
    unsubscribed_at: null,
    beehiiv_state: "none",
    manage_url: "https://coah.test/preferences?token=abc.def",
    unsubscribe_url: "https://coah.test/unsubscribe?token=abc.def",
  };

  it("writes a header and one CRLF-terminated line per row", () => {
    expect(toCsv([row])).toBe(
      "email,status,verified,waitlist,newsletter,consent_version,source,created_at,confirmed_at,unsubscribed_at,beehiiv_state,manage_url,unsubscribe_url\r\n" +
        `ada@example.com,active,true,true,false,${CONSENT_VERSION},home,2026-12-19T12:00:00.000Z,2026-12-19T12:05:00.000Z,,none,https://coah.test/preferences?token=abc.def,https://coah.test/unsubscribe?token=abc.def\r\n`,
    );
  });

  it("is just the header when there is nobody to export", () => {
    expect(toCsv([]).split("\r\n")).toEqual([
      "email,status,verified,waitlist,newsletter,consent_version,source,created_at,confirmed_at,unsubscribed_at,beehiiv_state,manage_url,unsubscribe_url",
      "",
    ]);
  });

  it("quotes cells that contain commas, quotes or line breaks", () => {
    const csv = toCsv([{ ...row, source: 'say "hi", twice\nplease' }]);
    expect(csv).toContain(',"say ""hi"", twice\nplease",');
  });

  it("defuses cells a spreadsheet would run as a formula", () => {
    const cases: Array<[string, string]> = [
      ["=1+1@example.com", "'=1+1@example.com"],
      ["+tag@example.com", "'+tag@example.com"],
      ["-dash@example.com", "'-dash@example.com"],
      ["@handle", "'@handle"],
      ["\tcmd", "'\tcmd"],
      ["\rcmd", "\"'\rcmd\""],
      ['=HYPERLINK("http://evil.test","x")', "\"'=HYPERLINK(\"\"http://evil.test\"\",\"\"x\"\")\""],
    ];
    for (const [value, expected] of cases) {
      const line = toCsv([{ ...row, email: value }]).split("\r\n")[1];
      expect(line.startsWith(`${expected},active,`)).toBe(true);
    }
    // Ordinary values are left exactly as they are.
    expect(toCsv([row]).split("\r\n")[1].startsWith("ada@example.com,")).toBe(true);
  });
});
