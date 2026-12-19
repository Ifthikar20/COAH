import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// `connection()` only works inside Next.js; the GET handlers call it first.
vi.mock("next/server", () => ({ connection: async () => {} }));

import { GET as adminGet } from "@/app/admin/route";
import { GET as exportGet } from "@/app/api/admin/export/route";
import { POST as syncPost } from "@/app/api/admin/sync/route";
import { POST as webhookPost } from "@/app/api/webhooks/beehiiv/route";
import { resetConfigWarningsForTests, type BeehiivAudience } from "@/lib/config";
import type { Db } from "@/lib/db";
import { signSvixPayload, verifySvixSignature } from "@/lib/newsletter/svix";
import { setWaitlistServiceForTests } from "@/lib/waitlist/service";
import {
  API_KEY,
  PUBLICATION_ID,
  WEBHOOK_KEY,
  WEBHOOK_SECRET,
  createFakeBeehiiv,
  type FakeBeehiiv,
} from "./helpers/beehiiv";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  MINUTE,
  countRows,
  createTestService,
  eventsFor,
  getByEmail,
  signupInput,
  tokenFrom,
  type TestService,
} from "./helpers/service";

const ORIGIN = "https://coah.test";
const EMAIL = "ada@example.com";
const PASSWORD = "a long admin password";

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
  resetConfigWarningsForTests();
  fake = createFakeBeehiiv();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  setWaitlistServiceForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A connected service, injected for the route handlers, and the matching settings. */
function connect(options: { audience?: BeehiivAudience; webhook?: boolean } = {}): TestService {
  vi.stubEnv("BEEHIIV_API_KEY", API_KEY);
  vi.stubEnv("BEEHIIV_PUBLICATION_ID", PUBLICATION_ID);
  vi.stubEnv("BEEHIIV_AUDIENCE", options.audience ?? "newsletter");
  vi.stubEnv("BEEHIIV_WEBHOOK_SECRET", options.webhook === false ? "" : WEBHOOK_SECRET);
  const fixture = createTestService(db, {
    beehiiv: { fake, audience: options.audience ?? "newsletter", webhookEnabled: options.webhook !== false },
  });
  setWaitlistServiceForTests(fixture.service);
  return fixture;
}

async function newsletterSubscriber(fixture: TestService, email = EMAIL): Promise<void> {
  const before = fixture.sender.sent.length;
  await fixture.service.signup(signupInput({ email, newsletter: true, ip: null }));
  await fixture.service.confirm(tokenFrom(fixture.sender.sent[before], "confirm"));
  fixture.clock.advance(2 * MINUTE);
}

// ---------------------------------------------------------------- webhook

const unix = (date: Date): number => Math.floor(date.getTime() / 1000);

function deliveryBody(overrides: Record<string, unknown> = {}, data: Record<string, unknown> = {}): string {
  return JSON.stringify({
    event_type: "subscription.deleted",
    uid: "evt_1",
    event_timestamp: unix(new Date()),
    data: { id: "sub_unknown", email: EMAIL, status: "inactive", ...data },
    ...overrides,
  });
}

function delivery(
  body: string,
  options: { id?: string; timestamp?: number; signature?: string; key?: Buffer; headers?: Record<string, string> } = {},
): Request {
  const id = options.id ?? "msg_1";
  const timestamp = options.timestamp ?? unix(new Date());
  const signature = options.signature ?? signSvixPayload(options.key ?? WEBHOOK_KEY, id, timestamp, body);
  return new Request(`${ORIGIN}/api/webhooks/beehiiv`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": id,
      "svix-timestamp": String(timestamp),
      "svix-signature": signature,
      ...options.headers,
    },
    body,
  });
}

describe("POST /api/webhooks/beehiiv", () => {
  it("does not exist without a webhook secret", async () => {
    connect({ webhook: false });
    const response = await webhookPost(delivery(deliveryBody()));
    expect(response.status).toBe(404);

    vi.unstubAllEnvs();
    vi.stubEnv("BEEHIIV_WEBHOOK_SECRET", WEBHOOK_SECRET);
    expect((await webhookPost(delivery(deliveryBody()))).status).toBe(404);
  });

  it("switches the newsletter off for somebody who unsubscribed in beehiiv, without echoing", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const before = fake.requests.length;

    const response = await webhookPost(delivery(deliveryBody()));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, outcome: "opted_out" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      waitlist: true,
      newsletter: false,
      beehiiv_state: "unsubscribed",
    });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "preferences_updated",
      detail: { method: "beehiiv", newsletter: false, waitlist: true },
    });
    expect(await countRows(db, "coah_beehiiv_jobs")).toBe(0);
    expect(fake.requests).toHaveLength(before);
  });

  it("unsubscribes from everything under audience all", async () => {
    const fixture = connect({ audience: "all" });
    await newsletterSubscriber(fixture);

    await webhookPost(delivery(deliveryBody()));

    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed", waitlist: false, newsletter: false });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({ type: "unsubscribed", detail: { method: "beehiiv" } });
  });

  it("finds the subscriber by the stored beehiiv id first", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const id = (await getByEmail(db, EMAIL)).beehiiv_subscription_id;

    const response = await webhookPost(delivery(deliveryBody({}, { id, email: "changed@example.com" })));

    expect(await response.json()).toEqual({ ok: true, outcome: "opted_out" });
    expect((await getByEmail(db, EMAIL)).newsletter).toBe(false);
  });

  it("applies a delivery once, however often it is sent", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const body = deliveryBody();

    expect(await (await webhookPost(delivery(body, { id: "msg_same" }))).json()).toMatchObject({ outcome: "opted_out" });
    const events = (await eventsFor(db, EMAIL)).length;
    const replay = await webhookPost(delivery(body, { id: "msg_same" }));

    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ok: true, outcome: "duplicate" });
    expect(await eventsFor(db, EMAIL)).toHaveLength(events);
  });

  it("forgets delivery ids after a week", async () => {
    const fixture = connect();
    await webhookPost(delivery(deliveryBody({ event_type: "post.sent" }), { id: "msg_old" }));
    expect(await countRows(db, "coah_webhook_deliveries")).toBe(1);

    fixture.clock.advance(8 * DAY);
    await webhookPost(delivery(deliveryBody({ event_type: "post.sent" }), { id: "msg_new" }));

    const ids = await db.query<{ id: string }>(`select id from coah_webhook_deliveries`);
    expect(ids.map((row) => row.id)).toEqual(["msg_new"]);
  });

  it("answers 200 and does nothing for other events and unknown addresses", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);

    const other = await webhookPost(delivery(deliveryBody({ event_type: "subscription.created" }), { id: "m1" }));
    expect(await other.json()).toEqual({ ok: true, outcome: "ignored_event" });

    const stranger = await webhookPost(
      delivery(deliveryBody({}, { email: "stranger@example.com" }), { id: "m2" }),
    );
    expect(await stranger.json()).toEqual({ ok: true, outcome: "unknown_subscriber" });

    const noData = await webhookPost(delivery(JSON.stringify({ event_type: "subscription.deleted" }), { id: "m3" }));
    expect(await noData.json()).toEqual({ ok: true, outcome: "unknown_subscriber" });

    const notJson = await webhookPost(delivery("not json", { id: "m4" }));
    expect(notJson.status).toBe(200);

    expect((await getByEmail(db, EMAIL)).newsletter).toBe(true);
  });

  it("ignores a late echo from before beehiiv last confirmed the subscription", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const syncedAt = (await getByEmail(db, EMAIL)).beehiiv_synced_at as Date;

    const response = await webhookPost(
      delivery(deliveryBody({ event_timestamp: unix(syncedAt) - 60 })),
    );

    expect(await response.json()).toEqual({ ok: true, outcome: "stale" });
    expect((await getByEmail(db, EMAIL)).newsletter).toBe(true);
  });

  it("refuses a wrong secret, a changed body, and a stale or future timestamp", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const body = deliveryBody();
    const now = unix(new Date());

    const wrongKey = await webhookPost(delivery(body, { key: Buffer.from("another-secret-of-24-byte") }));
    expect(wrongKey.status).toBe(401);

    const signature = signSvixPayload(WEBHOOK_KEY, "msg_1", now, body);
    const tampered = await webhookPost(delivery(body.replace("inactive", "active"), { signature, timestamp: now }));
    expect(tampered.status).toBe(401);

    const stale = await webhookPost(delivery(body, { timestamp: now - 6 * 60 }));
    expect(stale.status).toBe(400);
    const future = await webhookPost(delivery(body, { timestamp: now + 6 * 60 }));
    expect(future.status).toBe(400);

    // Nothing was applied, and no delivery id was used up.
    expect((await getByEmail(db, EMAIL)).newsletter).toBe(true);
    expect(await countRows(db, "coah_webhook_deliveries")).toBe(0);
  });

  it("accepts any one of several signatures", async () => {
    const fixture = connect();
    await newsletterSubscriber(fixture);
    const body = deliveryBody();
    const now = unix(new Date());
    const good = signSvixPayload(WEBHOOK_KEY, "msg_1", now, body);
    const bad = signSvixPayload(Buffer.from("rotated-out-old-secret!!"), "msg_1", now, body);

    const response = await webhookPost(delivery(body, { timestamp: now, signature: `${bad} v2,abc ${good}` }));

    expect(response.status).toBe(200);
    expect((await getByEmail(db, EMAIL)).newsletter).toBe(false);
  });

  it("refuses malformed or missing headers", async () => {
    connect();
    const body = deliveryBody();
    const now = unix(new Date());
    const good = signSvixPayload(WEBHOOK_KEY, "msg_1", now, body);

    const cases: Array<Record<string, string>> = [
      { "svix-id": "" },
      { "svix-timestamp": "" },
      { "svix-signature": "" },
      { "svix-timestamp": "12.5" },
      { "svix-timestamp": "soon" },
      { "svix-id": "has space" },
      { "svix-signature": good.replace("v1,", "v2,") },
      { "svix-signature": good.replace("v1,", "") },
      { "svix-signature": "v1,not*base64" },
    ];
    for (const headers of cases) {
      const response = await webhookPost(delivery(body, { timestamp: now, headers }));
      expect([400, 401]).toContain(response.status);
    }
  });

  it("refuses a body that is too large before reading it", async () => {
    connect();
    const body = deliveryBody({ padding: "x".repeat(70 * 1024) });
    expect((await webhookPost(delivery(body))).status).toBe(413);
  });

  it("verifies exactly the Svix scheme", () => {
    // Svix's published example (secret whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw), whose
    // signature was also recomputed outside Node: HMAC-SHA256 over "id.timestamp.body", base64.
    const secret = Buffer.from("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "base64");
    const body = '{"test": 2432232314}';
    const signature = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
    expect(signSvixPayload(secret, "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, body)).toBe(signature);
    expect(
      verifySvixSignature({
        secret,
        headers: { id: "msg_p5jXN8AQM9LWM0D4loKWxJek", timestamp: "1614265330", signature },
        body: Buffer.from(body),
        now: new Date(1614265330 * 1000 + 60_000),
      }),
    ).toEqual({ ok: true, id: "msg_p5jXN8AQM9LWM0D4loKWxJek", timestamp: new Date(1614265330 * 1000) });
  });
});

// ----------------------------------------------------------- admin sync

const basic = (password: string): Record<string, string> => ({
  authorization: `Basic ${Buffer.from(`owner:${password}`, "utf8").toString("base64")}`,
});

const syncRequest = (headers: Record<string, string> = {}, form = false): Request =>
  new Request(`${ORIGIN}/api/admin/sync`, {
    method: "POST",
    headers: {
      "x-forwarded-for": "203.0.113.9",
      ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      ...headers,
    },
    body: form ? "" : undefined,
  });

describe("POST /api/admin/sync", () => {
  it("does not exist without an admin password", async () => {
    connect();
    vi.stubEnv("ADMIN_PASSWORD", "");
    expect((await syncPost(syncRequest(basic(PASSWORD)))).status).toBe(404);
  });

  it("asks for the password, and refuses a wrong one", async () => {
    connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    const none = await syncPost(syncRequest());
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("Basic");
    expect((await syncPost(syncRequest(basic("wrong")))).status).toBe(401);
    expect(fake.requests).toHaveLength(0);
  });

  it("shares the lockout with the other admin routes", async () => {
    connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await exportGet(new Request(`${ORIGIN}/api/admin/export`, { headers: { ...basic(`g${attempt}`), "x-forwarded-for": "203.0.113.9" } }));
    }
    const blocked = await syncPost(syncRequest(basic(PASSWORD)));
    expect(blocked.status).toBe(429);
  });

  it("runs a sync and answers with a summary that has no addresses", async () => {
    const fixture = connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    fake.down = true;
    await newsletterSubscriber(fixture);
    fake.down = false;
    fixture.clock.advance(MINUTE);

    const response = await syncPost(syncRequest(basic(PASSWORD)));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const summary = await response.json();
    expect(summary).toMatchObject({ ok: true, audience: "newsletter", jobs: { succeeded: 1 }, queued: 0 });
    expect(JSON.stringify(summary)).not.toContain("@");
    expect((await getByEmail(db, EMAIL)).beehiiv_state).toBe("subscribed");
  });

  it("answers the overview's form with a small page", async () => {
    connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    const response = await syncPost(syncRequest(basic(PASSWORD), true));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await response.text();
    expect(html).toContain("<h1>beehiiv sync</h1>");
    expect(html).toContain('href="/admin"');
    expect(html).not.toMatch(/<script/i);
  });

  it("says so when the connection is off", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    setWaitlistServiceForTests(createTestService(db).service);

    const response = await syncPost(syncRequest(basic(PASSWORD)));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, error: "not_connected" });
  });

  it("refuses a form posted from another site", async () => {
    connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    const response = await syncPost(syncRequest({ ...basic(PASSWORD), "sec-fetch-site": "cross-site" }, true));
    expect(response.status).toBe(403);
  });
});

// ---------------------------------------------------- overview and export

describe("GET /admin with beehiiv", () => {
  const overview = (): Promise<Response> =>
    adminGet(new Request(`${ORIGIN}/admin`, { headers: { ...basic(PASSWORD), "x-forwarded-for": "203.0.113.9" } }));

  it("shows the connection, the counts, failing jobs and the Sync now button, never an address", async () => {
    const fixture = connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await newsletterSubscriber(fixture);
    fake.queue.push({ status: 401, body: `{"message":"invalid key for ${EMAIL}"}` });
    await newsletterSubscriber(fixture, "second@example.com");

    const html = await (await overview()).text();

    expect(html).toContain("<h2>beehiiv</h2>");
    expect(html).toMatch(/In beehiiv<small[^>]*>[^<]*<\/small><\/th><td class="status">1 of 2<\/td>/);
    expect(html).toMatch(/Failing<small[^>]*>[^<]*<\/small><\/th><td class="count">1<\/td>/);
    expect(html).toContain("HTTP 401");
    expect(html).toContain('<form method="post" action="/api/admin/sync">');
    expect(html).toContain("form-action &#39;self&#39;");
    expect(html).not.toMatch(/\S@\S/);
    expect(html).not.toContain("second");
  });

  it("warns when deletions of erased people keep failing", async () => {
    const fixture = connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await newsletterSubscriber(fixture);
    fake.down = true;
    const id = (await getByEmail(db, EMAIL)).id;
    const { tokens } = await import("./helpers/service");
    await fixture.service.erase(tokens.signManage(id));

    const html = await (await overview()).text();
    expect(html).toContain("1 deletion has failed so far");
    expect(html).toContain("Delete from beehiiv (erased person)");
  });

  it("says the connection is off when it is", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    setWaitlistServiceForTests(createTestService(db).service);

    const html = await (await overview()).text();
    expect(html).toMatch(/beehiiv<small[^>]*>[^<]*<\/small><\/th><td class="status">Off<\/td>/);
    expect(html).not.toContain("<form");
    expect(html).toContain("form-action &#39;none&#39;");
  });
});

describe("GET /api/admin/export with beehiiv", () => {
  it("has a beehiiv_state column", async () => {
    const fixture = connect();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await newsletterSubscriber(fixture);

    const csv = await (
      await exportGet(new Request(`${ORIGIN}/api/admin/export`, { headers: { ...basic(PASSWORD), "x-forwarded-for": "203.0.113.9" } }))
    ).text();
    const [header, line] = csv.split("\r\n");
    const column = header.split(",").indexOf("beehiiv_state");
    expect(column).toBeGreaterThan(0);
    expect(line.split(",")[column]).toBe("subscribed");
  });
});
