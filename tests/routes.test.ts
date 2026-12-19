import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

// `connection()` waits for a real request and only works inside Next.js. The
// GET handlers call it first; here the handlers are called directly.
vi.mock("next/server", () => ({ connection: async () => {} }));

import { GET as adminGet } from "@/app/admin/route";
import { GET as exportGet } from "@/app/api/admin/export/route";
import { POST as confirmPost } from "@/app/api/confirm/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/purge/route";
import { POST as erasePost } from "@/app/api/erase/route";
import { POST as manageLinkPost } from "@/app/api/preferences/link/route";
import { POST as preferencesPost } from "@/app/api/preferences/route";
import { GET as unsubscribeGet, POST as unsubscribePost } from "@/app/api/unsubscribe/route";
import { POST as waitlistPost } from "@/app/api/waitlist/route";
import { CONSENT_VERSION, retention } from "@/content/legal";
import type { Db } from "@/lib/db";
import { FIELD, WAITLIST_ENDPOINT } from "@/lib/waitlist/contract";
import { setWaitlistServiceForTests, type WaitlistService } from "@/lib/waitlist/service";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";
import {
  DAY,
  HOUR,
  countRows,
  createTestService,
  eventsFor,
  findByEmail,
  getByEmail,
  tokenFrom,
  tokens,
  type TestService,
} from "./helpers/service";

const ORIGIN = "https://coah.test";
const EMAIL = "ada@example.com";
const CLIENT = { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": "vitest-browser" };

let testDb: TestDb;
let db: Db;
let fixture: TestService;
let consoleError: MockInstance<typeof console.error>;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());

beforeEach(async () => {
  await resetDb(db);
  fixture = createTestService(db);
  setWaitlistServiceForTests(fixture.service);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  setWaitlistServiceForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ----------------------------------------------------------------- helpers

const jsonRequest = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...CLIENT, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const formRequest = (
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...CLIENT, ...headers },
    body: new URLSearchParams(fields).toString(),
  });

const multipartRequest = (path: string, fields: Record<string, string>): Request => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: CLIENT, body: form });
};

const getRequest = (path: string, headers: Record<string, string> = {}): Request =>
  new Request(`${ORIGIN}${path}`, { headers: { ...CLIENT, ...headers } });

const signupJson = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  [FIELD.email]: EMAIL,
  [FIELD.newsletter]: false,
  [FIELD.terms]: true,
  [FIELD.consentVersion]: CONSENT_VERSION,
  [FIELD.source]: "home",
  [FIELD.honeypot]: "",
  ...overrides,
});

const signupForm = (overrides: Record<string, string> = {}): Record<string, string> => ({
  [FIELD.email]: EMAIL,
  [FIELD.terms]: "on",
  [FIELD.consentVersion]: CONSENT_VERSION,
  [FIELD.source]: "home",
  [FIELD.honeypot]: "",
  ...overrides,
});

/** Every redirect must be a 303 to a relative path: never another origin, never a scheme. */
function locationOf(response: Response): string {
  expect(response.status).toBe(303);
  const location = response.headers.get("location") ?? "";
  expect(location).toMatch(/^\/(?!\/)/);
  expect(new URL(location, ORIGIN).origin).toBe(ORIGIN);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return location;
}

/** Everything observable about a response, for comparing two of them. */
async function snapshot(response: Response): Promise<unknown> {
  return {
    status: response.status,
    headers: [...response.headers.entries()].sort(),
    body: await response.text(),
  };
}

/** Signs up and confirms through the service: a verified subscriber and their manage token. */
async function subscriber(email = EMAIL, newsletter = false): Promise<string> {
  const { service, sender, clock } = fixture;
  const sentBefore = sender.sent.length;
  await service.signup({
    email,
    newsletter,
    consentVersion: CONSENT_VERSION,
    source: "home",
    ip: null,
    userAgent: null,
  });
  await service.confirm(tokenFrom(sender.sent[sentBefore], "confirm"));
  const token = tokenFrom(sender.sent[sentBefore + 1], "preferences");
  sender.sent.length = 0;
  clock.advance(HOUR);
  return token;
}

/** Makes getWaitlistService() fall through to the real wiring on a deployment with nothing configured. */
function unconfigured(): void {
  setWaitlistServiceForTests(null);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("POSTGRES_URL", "");
  vi.stubEnv("APP_SECRET", "");
}

/** A service where everything throws, to see what handlers do with a surprise. */
function broken(): void {
  const explode = (): never => {
    throw new Error(`database exploded while handling ${EMAIL}`);
  };
  setWaitlistServiceForTests(
    new Proxy({} as WaitlistService, {
      get: (_target, property) =>
        property === "mode" ? "double_opt_in" : property === "signupBlocker" ? null : explode,
    }),
  );
}

// -------------------------------------------------------- POST /api/waitlist

describe("POST /api/waitlist with JSON", () => {
  it("is served at the endpoint the form posts to", () => {
    expect(WAITLIST_ENDPOINT).toBe("/api/waitlist");
  });

  it("accepts a sign-up and says a confirmation email was sent", async () => {
    const response = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: "  Ada@Example.COM ", [FIELD.newsletter]: true })),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true, status: "confirmation_sent" });

    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending", pending_newsletter: true });
    expect(fixture.sender.sent.map((message) => [message.to, message.category])).toEqual([
      [EMAIL, "confirm"],
    ]);
    const [event] = await eventsFor(db, EMAIL);
    expect(event.detail).toMatchObject({
      source: "home",
      userAgent: "vitest-browser",
      ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
    });
  });

  it("says 'joined' when no confirmation email can be sent", async () => {
    setWaitlistServiceForTests(createTestService(db, { emails: false }).service);

    const response = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "joined" });
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", verified: false });
  });

  it("treats the newsletter as off unless it is explicitly on", async () => {
    await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.newsletter]: "yes please" })));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ pending_newsletter: false });
  });

  it("reports which fields are wrong, and stores nothing", async () => {
    const cases: Array<[Record<string, unknown>, Record<string, string>]> = [
      [{ [FIELD.email]: "not-an-address" }, { email: "invalid" }],
      [{ [FIELD.email]: "" }, { email: "required" }],
      [{ [FIELD.email]: `${"a".repeat(300)}@example.com` }, { email: "too_long" }],
      [{ [FIELD.terms]: false }, { terms: "required" }],
      [{ [FIELD.consentVersion]: "1999-01-01" }, { consentVersion: "invalid" }],
      [
        { [FIELD.email]: "x", [FIELD.terms]: "no", [FIELD.consentVersion]: undefined },
        { email: "invalid", terms: "required", consentVersion: "invalid" },
      ],
    ];

    for (const [overrides, fields] of cases) {
      const response = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson(overrides)));
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, error: "invalid", fields });
    }
    expect(await countRows(db, "coah_subscribers")).toBe(0);
    expect(await countRows(db, "coah_rate_limits")).toBe(0);
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("answers a filled honeypot like a success, storing and sending nothing", async () => {
    const response = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.honeypot]: "Acme Ltd" })),
    );
    const genuine = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: "real@example.com" })));

    // Indistinguishable from a real sign-up...
    expect(await snapshot(response)).toEqual(await snapshot(genuine));
    // ...but only the real one left a trace.
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    expect(await countRows(db, "coah_subscribers")).toBe(1);
    // One IP bucket and the two site-wide counters, each counting one sign-up.
    expect(await db.query(`select key, count from coah_rate_limits order by key`)).toEqual([
      { key: expect.stringMatching(/^signup:[0-9a-f]{32}$/), count: 1 },
      { key: "signup:site:day", count: 1 },
      { key: "signup:site:hour", count: 1 },
    ]);
    expect(fixture.sender.sent.map((message) => message.to)).toEqual(["real@example.com"]);
  });

  it("answers a honeypot with 'joined' in single opt-in mode", async () => {
    setWaitlistServiceForTests(createTestService(db, { emails: false }).service);

    const response = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.honeypot]: "bot" })),
    );

    expect(await response.json()).toEqual({ ok: true, status: "joined" });
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("answers identically for a new address and one already on the list", async () => {
    await subscriber("member@example.com");

    const existing = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: "member@example.com" })),
    );
    const fresh = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: "stranger@example.com" })),
    );

    expect(await snapshot(existing)).toEqual(await snapshot(fresh));
    expect(fixture.sender.sent.map((message) => [message.to, message.category])).toEqual([
      ["member@example.com", "already_subscribed"],
      ["stranger@example.com", "confirm"],
    ]);
  });

  it("answers identically when a member's address is entered again the same day, and sends nothing more", async () => {
    await subscriber("member@example.com");
    const request = (): Request =>
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: "member@example.com" }));

    const first = await waitlistPost(request());
    fixture.clock.advance(HOUR);
    const second = await waitlistPost(request());

    expect(await snapshot(second)).toEqual(await snapshot(first));
    expect(fixture.sender.sent.map((message) => message.category)).toEqual(["already_subscribed"]);
  });

  it("stores where the form was submitted from, and shows it in the export", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "export-password");
    const signUpFrom = async (email: string, source: Record<string, unknown>): Promise<void> => {
      const response = await waitlistPost(
        jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: email, ...source })),
      );
      expect(response.status).toBe(200);
      await fixture.service.confirm(tokenFrom(fixture.sender.sent.at(-1)!, "confirm"));
      fixture.clock.advance(HOUR);
    };
    await signUpFrom("home@example.com", { [FIELD.source]: "home" });
    await signUpFrom("newsletter@example.com", { [FIELD.source]: "newsletter" });
    // Over-long and missing values are cut or left empty, never rejected.
    await signUpFrom("long@example.com", { [FIELD.source]: `page-${"x".repeat(200)}` });
    await signUpFrom("none@example.com", { [FIELD.source]: undefined });
    // A plain HTML form post carries the field the same way.
    const form = await waitlistPost(
      formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.email]: "form@example.com", [FIELD.source]: "about" })),
    );
    expect(locationOf(form)).toBe("/thanks?status=confirmation_sent");
    await fixture.service.confirm(tokenFrom(fixture.sender.sent.at(-1)!, "confirm"));

    expect(await getByEmail(db, "newsletter@example.com")).toMatchObject({ source: "newsletter" });
    const events = await eventsFor(db, "newsletter@example.com");
    expect(events.find((event) => event.type === "signup_requested")).toMatchObject({
      detail: { source: "newsletter" },
    });

    const authorization = `Basic ${Buffer.from("owner:export-password", "utf8").toString("base64")}`;
    const csv = await (await exportGet(getRequest("/api/admin/export", { authorization }))).text();
    const [header, ...lines] = csv.split("\r\n").slice(0, -1);
    const sourceColumn = header.split(",").indexOf("source");
    expect(sourceColumn).toBeGreaterThan(0);
    expect(lines.map((line) => [line.split(",")[0], line.split(",")[sourceColumn]])).toEqual([
      ["home@example.com", "home"],
      ["newsletter@example.com", "newsletter"],
      ["long@example.com", `page-${"x".repeat(59)}`],
      ["none@example.com", ""],
      ["form@example.com", "about"],
    ]);
  });

  it("answers identically when the address was emailed too recently to email again", async () => {
    const first = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));
    const second = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));

    expect(await snapshot(second)).toEqual(await snapshot(first));
    expect(fixture.sender.sent).toHaveLength(1);
  });

  it("rejects a body over 10 KB", async () => {
    const huge = signupJson({ [FIELD.source]: "x".repeat(11 * 1024) });

    const response = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, huge));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, error: "invalid", fields: {} });
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("rejects bodies it cannot parse", async () => {
    const malformed = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, "{not json"));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ ok: false, error: "invalid", fields: {} });

    const array = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, [signupJson()]));
    expect(array.status).toBe(400);

    const plainText = await waitlistPost(
      new Request(`${ORIGIN}${WAITLIST_ENDPOINT}`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify(signupJson()),
      }),
    );
    expect(plainText.status).toBe(415);
    expect(await plainText.json()).toEqual({ ok: false, error: "invalid", fields: {} });
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("limits sign-ups per client address and says when to try again", async () => {
    const from = (n: number, ip: string): Request =>
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.email]: `p${n}@example.com` }), {
        "x-forwarded-for": ip,
      });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await waitlistPost(from(attempt, "198.51.100.20, 10.0.0.1"))).status).toBe(200);
    }
    const limited = await waitlistPost(from(10, "198.51.100.20, 10.9.9.9"));

    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("3600");
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect(await limited.json()).toEqual({ ok: false, error: "rate_limited", retryAfterSeconds: 3600 });
    expect(await findByEmail(db, "p10@example.com")).toBeUndefined();

    // The first hop is what counts: a different client behind the same proxy is fine.
    expect((await waitlistPost(from(11, "198.51.100.21, 10.0.0.1"))).status).toBe(200);
  });

  it("uses X-Real-IP when there is no X-Forwarded-For", async () => {
    const request = new Request(`${ORIGIN}${WAITLIST_ENDPOINT}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "198.51.100.30" },
      body: JSON.stringify(signupJson()),
    });

    await waitlistPost(request);

    const keys = await db.query<{ key: string }>(
      `select key from coah_rate_limits where key not like 'signup:site:%'`,
    );
    expect(keys).toHaveLength(1);
    expect(keys[0].key).toMatch(/^signup:[0-9a-f]{32}$/);
    const [event] = await eventsFor(db, EMAIL);
    expect(event.detail.userAgent).toBeNull();
  });

  it("reports a failed confirmation email as 502, and a retry then works", async () => {
    fixture.sender.failing = true;
    const failed = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));

    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ ok: false, error: "email_failed" });
    // The failure is logged for the operator, without the address.
    const logged = consoleError.mock.calls.flat().join(" ");
    expect(logged).toContain("[waitlist] the confirm email was not sent: EmailSendError");
    expect(logged).not.toContain(EMAIL);

    fixture.sender.failing = false;
    const retried = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));
    expect(await retried.json()).toEqual({ ok: true, status: "confirmation_sent" });
    expect(fixture.sender.sent).toHaveLength(1);
  });

  it("answers 503 when the deployment is not configured", async () => {
    unconfigured();

    const response = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "unavailable" });
    expect(consoleError.mock.calls.flat().join(" ")).toContain("[api/waitlist] not configured");
  });

  it("answers 500 for an unexpected error, logging it without personal data", async () => {
    broken();

    const response = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, error: "server_error" });
    const logged = consoleError.mock.calls.flat().join(" ");
    expect(logged).toContain("[api/waitlist] Error: database exploded");
    expect(logged).not.toContain(EMAIL);
  });
});

describe("POST /api/waitlist from a plain HTML form", () => {
  it("redirects to the thanks page", async () => {
    const response = await waitlistPost(
      formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.newsletter]: "on" })),
    );

    expect(locationOf(response)).toBe("/thanks?status=confirmation_sent");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending", pending_newsletter: true });
  });

  it("leaves the newsletter off when its box is absent, as an unticked box is", async () => {
    await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm()));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ pending_newsletter: false });
  });

  it("works for multipart forms too", async () => {
    const response = await waitlistPost(multipartRequest(WAITLIST_ENDPOINT, signupForm()));

    expect(locationOf(response)).toBe("/thanks?status=confirmation_sent");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
  });

  it("redirects with status=joined in single opt-in mode", async () => {
    setWaitlistServiceForTests(createTestService(db, { emails: false }).service);
    const response = await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm()));
    expect(locationOf(response)).toBe("/thanks?status=joined");
  });

  it("redirects with error=invalid for bad input", async () => {
    const withoutTerms = signupForm();
    delete withoutTerms[FIELD.terms];
    const responses = [
      await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.email]: "nope" }))),
      await waitlistPost(formRequest(WAITLIST_ENDPOINT, withoutTerms)),
      await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.consentVersion]: "old" }))),
      await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.source]: "x".repeat(11 * 1024) }))),
    ];

    for (const response of responses) expect(locationOf(response)).toBe("/thanks?error=invalid");
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("treats a filled honeypot as a success", async () => {
    const response = await waitlistPost(
      formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.honeypot]: "https://spam.test" })),
    );

    expect(locationOf(response)).toBe("/thanks?status=confirmation_sent");
    expect(await countRows(db, "coah_subscribers")).toBe(0);
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("redirects with the matching error for every kind of failure", async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.email]: `p${attempt}@example.com` })));
    }
    const limited = await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm()));
    expect(locationOf(limited)).toBe("/thanks?error=rate_limited");

    fixture.sender.failing = true;
    const failed = await waitlistPost(
      formRequest(WAITLIST_ENDPOINT, signupForm(), { "x-forwarded-for": "203.0.113.99" }),
    );
    expect(locationOf(failed)).toBe("/thanks?error=email_failed");

    broken();
    expect(locationOf(await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm())))).toBe(
      "/thanks?error=server_error",
    );

    unconfigured();
    expect(locationOf(await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm())))).toBe(
      "/thanks?error=unavailable",
    );
  });
});

// --------------------------------------------------------- POST /api/confirm

describe("POST /api/confirm", () => {
  const confirmLink = async (): Promise<string> => {
    await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.newsletter]: true })));
    return tokenFrom(fixture.sender.sent[0], "confirm");
  };

  it("confirms and redirects to the confirm page", async () => {
    const token = await confirmLink();

    const response = await confirmPost(formRequest("/api/confirm", { token }));

    expect(locationOf(response)).toBe("/confirm?state=confirmed");
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      verified: true,
      waitlist: true,
      newsletter: true,
    });
    expect(fixture.sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
    // The confirmation is the owner's own act and carries its own evidence.
    expect((await eventsFor(db, EMAIL)).find((event) => event.type === "confirmed")).toMatchObject({
      detail: {
        method: "confirm_page",
        newsletter: true,
        ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
        userAgent: "vitest-browser",
      },
    });
  });

  it("says already confirmed the second time", async () => {
    const token = await confirmLink();
    await confirmPost(formRequest("/api/confirm", { token }));

    const again = await confirmPost(formRequest("/api/confirm", { token }));

    expect(locationOf(again)).toBe("/confirm?state=already_confirmed");
    expect(fixture.sender.sent.map((message) => message.category)).toEqual(["confirm", "welcome"]);
  });

  it("says expired after the link's lifetime", async () => {
    const token = await confirmLink();
    fixture.clock.advance(retention.confirmationLinkDays * DAY);

    const response = await confirmPost(formRequest("/api/confirm", { token }));

    expect(locationOf(response)).toBe("/confirm?state=expired");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
  });

  it("says invalid for anything that is not a confirmation link", async () => {
    await confirmLink();
    const { id } = await getByEmail(db, EMAIL);

    const responses = [
      await confirmPost(formRequest("/api/confirm", { token: "garbage" })),
      await confirmPost(formRequest("/api/confirm", { token: tokens.signManage(id) })),
      await confirmPost(formRequest("/api/confirm", {})),
      await confirmPost(jsonRequest("/api/confirm", { token: ["a", "b"] })),
      await confirmPost(new Request(`${ORIGIN}/api/confirm`, { method: "POST" })),
    ];

    for (const response of responses) expect(locationOf(response)).toBe("/confirm?state=invalid");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
  });

  it("redirects with the failure when something breaks", async () => {
    broken();
    expect(locationOf(await confirmPost(formRequest("/api/confirm", { token: "x" })))).toBe(
      "/confirm?state=server_error",
    );
    unconfigured();
    expect(locationOf(await confirmPost(formRequest("/api/confirm", { token: "x" })))).toBe(
      "/confirm?state=unavailable",
    );
  });
});

// ------------------------------------------------------ /api/unsubscribe

describe("/api/unsubscribe", () => {
  const oneClickUrl = (token: string): string => `/api/unsubscribe?token=${encodeURIComponent(token)}`;

  it("handles the RFC 8058 one-click POST from a mail provider: 200, no redirect, no cookies", async () => {
    const token = await subscriber(EMAIL, true);

    const response = await unsubscribePost(
      formRequest(oneClickUrl(token), { "List-Unsubscribe": "One-Click" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("You have been unsubscribed.\n");

    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "unsubscribed",
      waitlist: false,
      newsletter: false,
    });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "unsubscribed",
      detail: { method: "one_click" },
    });
  });

  it("uses the address in the List-Unsubscribe header of the emails we send", async () => {
    const { service, sender } = fixture;
    await service.signup({
      email: EMAIL,
      newsletter: false,
      consentVersion: CONSENT_VERSION,
      source: null,
      ip: null,
      userAgent: null,
    });
    await service.confirm(tokenFrom(sender.sent[0], "confirm"));
    const header = sender.sent[1].headers?.["List-Unsubscribe"] ?? "";
    const target = header.slice(1, -1);
    expect(target.startsWith(`${ORIGIN}/api/unsubscribe?token=`)).toBe(true);

    // What a mail provider does with those two headers.
    const response = await unsubscribePost(
      new Request(target, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: sender.sent[1].headers?.["List-Unsubscribe-Post"],
      }),
    );

    expect(response.status).toBe(200);
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
  });

  it("accepts the one-click POST as multipart form data too", async () => {
    const token = await subscriber();

    const response = await unsubscribePost(
      multipartRequest(oneClickUrl(token), { "List-Unsubscribe": "One-Click" }),
    );

    expect(response.status).toBe(200);
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
  });

  it("is idempotent for mail providers that repeat the request", async () => {
    const token = await subscriber();
    const request = (): Request => formRequest(oneClickUrl(token), { "List-Unsubscribe": "One-Click" });

    expect((await unsubscribePost(request())).status).toBe(200);
    expect((await unsubscribePost(request())).status).toBe(200);
    expect((await eventsFor(db, EMAIL)).filter((event) => event.type === "unsubscribed")).toHaveLength(1);
  });

  it("honours a one-click POST whose body is missing or is not the expected pair", async () => {
    const url = (token: string): string => `${ORIGIN}${oneClickUrl(token)}`;
    const requests: Array<[string, (token: string) => Request]> = [
      ["no body at all", (token) => new Request(url(token), { method: "POST" })],
      [
        "an empty form",
        (token) =>
          new Request(url(token), {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "",
          }),
      ],
      ["another value", (token) => formRequest(oneClickUrl(token), { "List-Unsubscribe": "Yes" })],
      ["JSON", (token) => jsonRequest(oneClickUrl(token), { hello: "world" })],
      ["unparseable JSON", (token) => jsonRequest(oneClickUrl(token), "{not json")],
      [
        "text",
        (token) =>
          new Request(url(token), {
            method: "POST",
            headers: { "content-type": "text/plain" },
            body: "List-Unsubscribe=One-Click",
          }),
      ],
      ["a body over the size cap", (token) => formRequest(oneClickUrl(token), { junk: "x".repeat(20_000) })],
      // The token in the URL is the one that counts, whatever the body claims.
      ["a different token in the body", (token) => formRequest(oneClickUrl(token), { token: "garbage" })],
    ];

    for (const [name, build] of requests) {
      const email = `${name.toLowerCase().replaceAll(/[^a-z]+/g, "-")}@example.com`;
      const token = await subscriber(email);

      const response = await unsubscribePost(build(token));

      expect(response.status, name).toBe(200);
      expect(response.headers.get("content-type"), name).toBe("text/plain; charset=utf-8");
      expect(response.headers.get("location"), name).toBeNull();
      expect(response.headers.get("set-cookie"), name).toBeNull();
      expect(await getByEmail(db, email), name).toMatchObject({ status: "unsubscribed" });
      expect((await eventsFor(db, email)).at(-1), name).toMatchObject({
        detail: { method: "one_click" },
      });
    }
  });

  it("answers a one-click POST with 200 after the record has been deleted", async () => {
    const token = await subscriber();
    await fixture.service.erase(token);

    const response = await unsubscribePost(
      formRequest(oneClickUrl(token), { "List-Unsubscribe": "One-Click" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(await countRows(db, "coah_subscribers")).toBe(0);
  });

  it("removes a sign-up that was never confirmed, for a one-click POST and for our own page", async () => {
    const signUp = async (email: string): Promise<string> => {
      await fixture.service.signup({
        email,
        newsletter: true,
        consentVersion: CONSENT_VERSION,
        source: "home",
        ip: null,
        userAgent: null,
      });
      return tokenFrom(fixture.sender.sent.at(-1)!, "unsubscribe");
    };

    const oneClick = await unsubscribePost(
      formRequest(oneClickUrl(await signUp("typed-by-someone@example.com")), {}),
    );
    expect(oneClick.status).toBe(200);
    expect(await findByEmail(db, "typed-by-someone@example.com")).toBeUndefined();

    // From the page there is no record left, so no link to offer "Delete my data as well" with.
    const token = await signUp("not-me@example.com");
    for (let press = 0; press < 2; press += 1) {
      const fromPage = await unsubscribePost(formRequest("/api/unsubscribe", { token }));
      expect(locationOf(fromPage)).toBe("/unsubscribe?state=unsubscribed");
    }
    expect(await findByEmail(db, "not-me@example.com")).toBeUndefined();
    expect(await countRows(db, "coah_consent_events")).toBe(0);
  });

  it("answers a one-click POST with a bad or missing token with 400 text", async () => {
    const token = await subscriber();

    const bad = await unsubscribePost(
      formRequest("/api/unsubscribe?token=garbage", { "List-Unsubscribe": "One-Click" }),
    );
    // In one-click mode the token is the one in the URL; a form field is not used.
    const missing = await unsubscribePost(
      formRequest("/api/unsubscribe", { "List-Unsubscribe": "One-Click", token }),
    );
    const empty = await unsubscribePost(
      formRequest("/api/unsubscribe?token=", { "List-Unsubscribe": "One-Click" }),
    );
    // A token in the URL makes it a mail provider's request even with no body: never a redirect.
    const bare = await unsubscribePost(
      new Request(`${ORIGIN}/api/unsubscribe?token=garbage`, { method: "POST" }),
    );

    for (const response of [bad, missing, empty, bare]) {
      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toBe("This unsubscribe link is not valid.\n");
    }
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active" });
  });

  it("answers a failing one-click POST with a plain 500 or 503, never a redirect", async () => {
    broken();
    const failed = await unsubscribePost(
      formRequest("/api/unsubscribe?token=x", { "List-Unsubscribe": "One-Click" }),
    );
    expect(failed.status).toBe(500);
    expect(failed.headers.get("location")).toBeNull();

    unconfigured();
    const unavailable = await unsubscribePost(
      formRequest("/api/unsubscribe?token=x", { "List-Unsubscribe": "One-Click" }),
    );
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("content-type")).toBe("text/plain; charset=utf-8");

    // The same holds when the request has no body to recognise it by.
    broken();
    const bare = await unsubscribePost(
      new Request(`${ORIGIN}/api/unsubscribe?token=x`, { method: "POST" }),
    );
    expect(bare.status).toBe(500);
    expect(bare.headers.get("location")).toBeNull();
  });

  it("handles the button on our own unsubscribe page with a redirect that keeps the link", async () => {
    const token = await subscriber(EMAIL, true);

    const response = await unsubscribePost(formRequest("/api/unsubscribe", { token }));

    // The page uses the link to offer "Delete my data as well".
    expect(locationOf(response)).toBe(
      `/unsubscribe?state=unsubscribed&token=${encodeURIComponent(token)}`,
    );
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({ detail: { method: "link" } });

    // Pressing the button again changes nothing and lands on the same page.
    const again = await unsubscribePost(multipartRequest("/api/unsubscribe", { token }));
    expect(locationOf(again)).toBe(
      `/unsubscribe?state=unsubscribed&token=${encodeURIComponent(token)}`,
    );
    expect((await eventsFor(db, EMAIL)).filter((event) => event.type === "unsubscribed")).toHaveLength(1);
  });

  it("redirects our own page to state=invalid for a bad token, and to the failure when broken", async () => {
    expect(locationOf(await unsubscribePost(formRequest("/api/unsubscribe", { token: "garbage" })))).toBe(
      "/unsubscribe?state=invalid",
    );
    expect(locationOf(await unsubscribePost(formRequest("/api/unsubscribe", {})))).toBe(
      "/unsubscribe?state=invalid",
    );

    broken();
    expect(locationOf(await unsubscribePost(formRequest("/api/unsubscribe", { token: "x" })))).toBe(
      "/unsubscribe?state=server_error",
    );
  });

  it("never unsubscribes on GET: it only forwards to the page", async () => {
    const token = await subscriber(EMAIL, true);
    const eventsBefore = await eventsFor(db, EMAIL);

    const response = await unsubscribeGet(getRequest(oneClickUrl(token)));

    expect(locationOf(response)).toBe(`/unsubscribe?token=${encodeURIComponent(token)}`);
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      waitlist: true,
      newsletter: true,
    });
    expect(await eventsFor(db, EMAIL)).toEqual(eventsBefore);
  });

  it("encodes whatever arrives as the token on GET, and drops what cannot be a token", async () => {
    const hostile = "a&state=unsubscribed#x //evil.test";
    const response = await unsubscribeGet(getRequest(oneClickUrl(hostile)));

    const parsed = new URL(locationOf(response), ORIGIN);
    expect(parsed.pathname).toBe("/unsubscribe");
    expect([...parsed.searchParams.entries()]).toEqual([["token", hostile]]);

    expect(locationOf(await unsubscribeGet(getRequest("/api/unsubscribe")))).toBe(
      "/unsubscribe?state=invalid",
    );
    expect(
      locationOf(await unsubscribeGet(getRequest(`/api/unsubscribe?token=${"x".repeat(2000)}`))),
    ).toBe("/unsubscribe?state=invalid");
  });
});

// ----------------------------------------------------- POST /api/preferences

describe("POST /api/preferences", () => {
  it("saves the two checkboxes and returns to the page with the link intact", async () => {
    const token = await subscriber(EMAIL, false);

    const response = await preferencesPost(
      formRequest("/api/preferences", {
        token,
        newsletter: "on",
        [FIELD.consentVersion]: CONSENT_VERSION,
      }),
    );

    const parsed = new URL(locationOf(response), ORIGIN);
    expect(parsed.pathname).toBe("/preferences");
    expect([...parsed.searchParams.entries()]).toEqual([
      ["token", token],
      ["state", "saved"],
    ]);
    // The waitlist box was not ticked, so it is now off.
    expect(await getByEmail(db, EMAIL)).toMatchObject({
      status: "active",
      waitlist: false,
      newsletter: true,
    });
    // The new consent is recorded with where it came from.
    expect((await eventsFor(db, EMAIL)).at(-1)).toMatchObject({
      type: "preferences_updated",
      consent_version: CONSENT_VERSION,
      detail: {
        method: "preferences_page",
        ipHash: expect.stringMatching(/^[0-9a-f]{32}$/),
        userAgent: "vitest-browser",
      },
    });
  });

  it("sends a page with older wording back to be read again before switching anything on", async () => {
    const token = await subscriber(EMAIL, false);
    const before = await getByEmail(db, EMAIL);

    const staleVersions: Record<string, string>[] = [{}, { [FIELD.consentVersion]: "2020-01-01.1" }];
    for (const version of staleVersions) {
      const response = await preferencesPost(
        formRequest("/api/preferences", { token, waitlist: "on", newsletter: "on", ...version }),
      );
      expect(locationOf(response)).toBe(`/preferences?token=${encodeURIComponent(token)}&state=stale`);
    }
    expect(await getByEmail(db, EMAIL)).toEqual(before);

    // Saving what is already in force switches nothing on, so it needs no wording...
    const same = await preferencesPost(formRequest("/api/preferences", { token, waitlist: "on" }));
    expect(locationOf(same)).toBe(`/preferences?token=${encodeURIComponent(token)}&state=saved`);
    // ...and unticking everything always goes through.
    const off = await preferencesPost(formRequest("/api/preferences", { token }));
    expect(locationOf(off)).toBe(`/unsubscribe?state=unsubscribed&token=${encodeURIComponent(token)}`);
  });

  it("asks someone who is not on the list for the Terms statement before they join", async () => {
    const token = await subscriber(EMAIL, false);
    await preferencesPost(formRequest("/api/preferences", { token }));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });

    const fields = { token, waitlist: "on", [FIELD.consentVersion]: CONSENT_VERSION };
    const refused = await preferencesPost(formRequest("/api/preferences", fields));
    expect(locationOf(refused)).toBe(
      `/preferences?token=${encodeURIComponent(token)}&state=terms_required`,
    );
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });

    const joined = await preferencesPost(
      formRequest("/api/preferences", { ...fields, [FIELD.terms]: "on" }),
    );
    expect(locationOf(joined)).toBe(`/preferences?token=${encodeURIComponent(token)}&state=saved`);
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", waitlist: true });
  });

  it("treats unticking everything as unsubscribing", async () => {
    const token = await subscriber(EMAIL, true);

    const response = await preferencesPost(formRequest("/api/preferences", { token }));

    expect(locationOf(response)).toBe(
      `/unsubscribe?state=unsubscribed&token=${encodeURIComponent(token)}`,
    );
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "unsubscribed" });
  });

  it("removes a sign-up that was never confirmed when everything is unticked", async () => {
    await fixture.service.signup({
      email: EMAIL,
      newsletter: false,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: null,
      userAgent: null,
    });
    const token = tokenFrom(fixture.sender.sent[0], "unsubscribe");

    const response = await preferencesPost(formRequest("/api/preferences", { token }));

    expect(locationOf(response)).toBe("/unsubscribe?state=unsubscribed");
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
  });

  it("redirects to state=invalid without a valid link", async () => {
    await subscriber();

    const attempts: Array<Record<string, string>> = [
      { token: "garbage", waitlist: "on" },
      { waitlist: "on" },
      { token: "garbage" },
    ];
    for (const fields of attempts) {
      const response = await preferencesPost(formRequest("/api/preferences", fields));
      expect(locationOf(response)).toBe("/preferences?state=invalid");
    }
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active", waitlist: true });
  });

  it("redirects with the failure when something breaks", async () => {
    broken();
    expect(locationOf(await preferencesPost(formRequest("/api/preferences", { token: "x" })))).toBe(
      "/preferences?state=server_error",
    );
    unconfigured();
    expect(locationOf(await preferencesPost(formRequest("/api/preferences", { token: "x" })))).toBe(
      "/preferences?state=unavailable",
    );
  });
});

// ------------------------------------------------ POST /api/preferences/link

describe("POST /api/preferences/link", () => {
  it("emails the link and says so", async () => {
    const token = await subscriber();

    const response = await manageLinkPost(formRequest("/api/preferences/link", { email: ` ${EMAIL} ` }));

    expect(locationOf(response)).toBe("/preferences?state=link_sent");
    expect(fixture.sender.sent.map((message) => [message.to, message.category])).toEqual([
      [EMAIL, "manage_link"],
    ]);
    expect(tokenFrom(fixture.sender.sent[0], "preferences")).toBe(token);
  });

  it("answers exactly the same for unknown and malformed addresses", async () => {
    await subscriber();
    const from = (email: string | null, ip: string): Request =>
      formRequest("/api/preferences/link", email === null ? {} : { email }, { "x-forwarded-for": ip });

    const known = await snapshot(await manageLinkPost(from(EMAIL, "203.0.113.1")));
    const unknown = await snapshot(await manageLinkPost(from("nobody@example.com", "203.0.113.2")));
    const malformed = await snapshot(await manageLinkPost(from("not an address", "203.0.113.3")));
    const missing = await snapshot(await manageLinkPost(from(null, "203.0.113.4")));

    expect(unknown).toEqual(known);
    expect(malformed).toEqual(known);
    expect(missing).toEqual(known);
    expect(fixture.sender.sent.map((message) => message.to)).toEqual([EMAIL]);
  });

  it("limits requests per client address", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await manageLinkPost(formRequest("/api/preferences/link", { email: EMAIL }));
      expect(locationOf(response)).toBe("/preferences?state=link_sent");
    }
    const limited = await manageLinkPost(formRequest("/api/preferences/link", { email: EMAIL }));
    expect(locationOf(limited)).toBe("/preferences?state=rate_limited");
  });

  it("redirects with the failure when something breaks", async () => {
    broken();
    expect(
      locationOf(await manageLinkPost(formRequest("/api/preferences/link", { email: EMAIL }))),
    ).toBe("/preferences?state=server_error");
    expect(consoleError.mock.calls.flat().join(" ")).not.toContain(EMAIL);
  });
});

// ----------------------------------------------------------- POST /api/erase

describe("POST /api/erase", () => {
  it("does nothing without the confirmation box, and returns to the form", async () => {
    const token = await subscriber();

    const attempts: Array<Record<string, string>> = [
      { token },
      { token, confirm: "no" },
      { token, confirm: "on" },
    ];
    for (const fields of attempts) {
      const response = await erasePost(formRequest("/api/erase", fields));
      const parsed = new URL(locationOf(response), ORIGIN);
      expect(parsed.pathname).toBe("/preferences");
      expect([...parsed.searchParams.entries()]).toEqual([
        ["token", token],
        ["state", "erase_unconfirmed"],
      ]);
    }
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active" });
  });

  it("deletes the record and its history once confirmed", async () => {
    const token = await subscriber(EMAIL, true);
    expect(await countRows(db, "coah_consent_events")).toBe(2);

    const response = await erasePost(formRequest("/api/erase", { token, confirm: "yes" }));

    expect(locationOf(response)).toBe("/preferences?state=erased");
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
    expect(await countRows(db, "coah_consent_events")).toBe(0);

    // A second press, or the link in an old email, says the same: it is gone.
    const again = await erasePost(formRequest("/api/erase", { token, confirm: "yes" }));
    expect(locationOf(again)).toBe("/preferences?state=erased");
  });

  it("redirects to state=invalid without a valid link", async () => {
    await subscriber();

    const responses = [
      await erasePost(formRequest("/api/erase", { token: "garbage", confirm: "yes" })),
      await erasePost(formRequest("/api/erase", { confirm: "yes" })),
      await erasePost(formRequest("/api/erase", {})),
      await erasePost(formRequest("/api/erase", { token: "x".repeat(3000) })),
    ];

    for (const response of responses) expect(locationOf(response)).toBe("/preferences?state=invalid");
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "active" });
  });

  it("redirects with the failure when something breaks", async () => {
    broken();
    expect(locationOf(await erasePost(formRequest("/api/erase", { token: "x", confirm: "yes" })))).toBe(
      "/preferences?state=server_error",
    );
  });
});

// ------------------------------------------------- GET /api/admin/export

describe("GET /api/admin/export", () => {
  const PASSWORD = "correct horse: battery staple ü";
  const basic = (password: string, user = "owner"): Record<string, string> => ({
    authorization: `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`,
  });

  it("does not exist while no admin password is set", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "");

    const response = await exportGet(getRequest("/api/admin/export", basic("anything")));

    expect(response.status).toBe(404);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("asks for credentials", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    const response = await exportGet(getRequest("/api/admin/export"));

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      'Basic realm="Core of a Human admin", charset="UTF-8"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("email");
  });

  it("rejects a wrong password", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber();

    for (const wrong of ["", "nope", PASSWORD.slice(0, -1), `${PASSWORD} `]) {
      const response = await exportGet(getRequest("/api/admin/export", basic(wrong)));
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Basic");
      expect(await response.text()).not.toContain(EMAIL);
    }
  });

  it("returns the people on the list as CSV for the right password, whatever the user name", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    const token = await subscriber("member@example.com", true);
    await fixture.service.signup({
      email: "pending@example.com",
      newsletter: false,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: null,
      userAgent: null,
    });
    const leaver = await subscriber("leaver@example.com");
    await fixture.service.unsubscribeAll(leaver, "link");

    for (const user of ["owner", "", "anyone"]) {
      const response = await exportGet(getRequest("/api/admin/export", basic(PASSWORD, user)));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      expect(response.headers.get("content-disposition")).toMatch(
        /^attachment; filename="coah-waitlist-\d{4}-\d{2}-\d{2}\.csv"$/,
      );
      expect(response.headers.get("cache-control")).toBe("no-store");

      const lines = (await response.text()).split("\r\n");
      expect(lines[0]).toBe(
        "email,status,verified,waitlist,newsletter,consent_version,source,created_at,confirmed_at,unsubscribed_at,beehiiv_state,manage_url,unsubscribe_url",
      );
      expect(lines).toHaveLength(3);
      expect(lines[1].startsWith(`member@example.com,active,true,true,true,${CONSENT_VERSION},home,`)).toBe(true);
      expect(lines[1].endsWith(`,${ORIGIN}/unsubscribe?token=${encodeURIComponent(token)}`)).toBe(true);
      expect(lines[2]).toBe("");
    }
  });

  it("includes pending and unsubscribed records only with include=all", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber("member@example.com");
    await fixture.service.signup({
      email: "pending@example.com",
      newsletter: false,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: null,
      userAgent: null,
    });

    const all = await exportGet(getRequest("/api/admin/export?include=all", basic(PASSWORD)));
    const statuses = (await all.text())
      .split("\r\n")
      .slice(1, -1)
      .map((line) => line.split(",").slice(0, 2).join(":"));
    expect(statuses).toEqual(["member@example.com:active", "pending@example.com:pending"]);

    const other = await exportGet(getRequest("/api/admin/export?include=everything", basic(PASSWORD)));
    expect((await other.text()).split("\r\n")).toHaveLength(3);
  });

  it("locks out a client after ten wrong passwords, even for the right one", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await exportGet(getRequest("/api/admin/export", basic(`guess-${attempt}`)));
      expect(response.status).toBe(401);
    }
    const blockedGuess = await exportGet(getRequest("/api/admin/export", basic("guess-10")));
    const blockedOwner = await exportGet(getRequest("/api/admin/export", basic(PASSWORD)));

    for (const response of [blockedGuess, blockedOwner]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("900");
      expect(await response.text()).not.toContain("email,status");
    }

    // Another client is unaffected, and the lock ends with the window.
    const elsewhere = await exportGet(
      getRequest("/api/admin/export", { ...basic(PASSWORD), "x-forwarded-for": "198.51.100.77" }),
    );
    expect(elsewhere.status).toBe(200);
    fixture.clock.advance(15 * 60 * 1000);
    expect((await exportGet(getRequest("/api/admin/export", basic(PASSWORD)))).status).toBe(200);
  });

  it("does not count successful logins or requests without credentials", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    for (let attempt = 0; attempt < 15; attempt += 1) {
      expect((await exportGet(getRequest("/api/admin/export", basic(PASSWORD)))).status).toBe(200);
      expect((await exportGet(getRequest("/api/admin/export"))).status).toBe(401);
      expect(
        (await exportGet(getRequest("/api/admin/export", { authorization: "Bearer abc" }))).status,
      ).toBe(401);
    }
  });

  it("answers with plain errors when something breaks", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    broken();
    const failed = await exportGet(getRequest("/api/admin/export", basic(PASSWORD)));
    expect(failed.status).toBe(500);
    expect(failed.headers.get("content-type")).toBe("text/plain; charset=utf-8");

    unconfigured();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    const unavailable = await exportGet(getRequest("/api/admin/export", basic(PASSWORD)));
    expect(unavailable.status).toBe(503);
  });
});

// ------------------------------------------------------------- GET /admin

describe("GET /admin", () => {
  const PASSWORD = "correct horse: battery staple ü";
  const basic = (password: string, user = "owner"): Record<string, string> => ({
    authorization: `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`,
  });
  const overview = (headers: Record<string, string> = basic(PASSWORD)): Promise<Response> =>
    adminGet(getRequest("/admin", headers));

  /** Every answer from this address, whatever it is, stays out of caches and search engines. */
  function expectPrivate(response: Response): void {
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  }

  /** The number shown next to a label in one of the page's tables. */
  function shown(html: string, label: string): string | undefined {
    const row = new RegExp(`<th scope="row">${label}<small[^>]*>[^<]*</small></th><td class="[a-z]+">([^<]*)</td>`);
    return row.exec(html)?.[1];
  }

  it("does not exist while no admin password is set", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "");

    const response = await overview(basic("anything"));

    expect(response.status).toBe(404);
    expect(response.headers.get("www-authenticate")).toBeNull();
    expectPrivate(response);
  });

  it("asks for credentials, with the same realm as the export", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    const response = await overview({});
    const exportResponse = await exportGet(getRequest("/api/admin/export"));

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      'Basic realm="Core of a Human admin", charset="UTF-8"',
    );
    // One realm, so a browser that knows the password for one uses it for the other.
    expect(exportResponse.headers.get("www-authenticate")).toBe(
      response.headers.get("www-authenticate"),
    );
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expectPrivate(response);
  });

  it("rejects a wrong password without showing anything", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber();

    for (const wrong of ["", "nope", PASSWORD.slice(0, -1), `${PASSWORD} `]) {
      const response = await overview(basic(wrong));
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Basic");
      expect(await response.text()).toBe("Authentication required.\n");
      expectPrivate(response);
    }
  });

  it("shows the counts for the right password, and never an email address", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber("member@example.com", true);
    await subscriber("quiet@example.com");
    const leaver = await subscriber("leaver@example.com", true);
    await fixture.service.unsubscribeAll(leaver, "link");
    await fixture.service.signup({
      email: "pending@example.com",
      newsletter: true,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: null,
      userAgent: null,
    });

    const response = await overview(basic(PASSWORD, "anyone"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expectPrivate(response);

    const html = await response.text();
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(shown(html, "On the list")).toBe("2");
    expect(shown(html, "Newsletter")).toBe("1");
    expect(shown(html, "Waiting to confirm")).toBe("1");
    expect(shown(html, "Unsubscribed")).toBe("1");
    expect(shown(html, "Last 7 days")).toBe("3");
    expect(shown(html, "Last 30 days")).toBe("3");

    // Numbers only: no address, in full or in part.
    expect(html).not.toMatch(/\S@\S/);
    for (const name of ["member", "quiet", "leaver", "pending@"]) expect(html).not.toContain(name);
  });

  it("is one self-contained document: no scripts, nothing loaded from anywhere", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    const html = await (await overview()).text();

    expect(html).not.toMatch(/<(script|img|link|iframe|object|embed|form|input|button|base)\b/i);
    expect(html).not.toMatch(/\b(src|srcset|action)\s*=/i);
    expect(html).not.toMatch(/https?:|url\(|@import|\bon[a-z]+\s*=/i);
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    // Its own policy allows the inline stylesheet and nothing else.
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;">`,
    );
    // The only links are the two downloads, on this site.
    expect([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])).toEqual([
      "/api/admin/export",
      "/api/admin/export?include=all",
    ]);
  });

  it("links to downloads that work with the same password", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber("member@example.com");
    const html = await (await overview()).text();

    for (const [, href] of html.matchAll(/href="([^"]*)"/g)) {
      const download = await exportGet(getRequest(href, basic(PASSWORD)));
      expect(download.status).toBe(200);
      expect(download.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      expect(await download.text()).toContain("member@example.com");
    }
  });

  it("says whether confirmation emails and the database are set up", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");

    const development = await (await overview()).text();
    expect(shown(development, "Confirmation emails")).toBe("Test mode");
    expect(shown(development, "Database")).toBe("Test mode");
    expect(development).toContain("Set RESEND_API_KEY and EMAIL_FROM to send them.");
    expect(development).toContain("Set DATABASE_URL before launch.");

    // No sender at all: addresses are added as typed.
    setWaitlistServiceForTests(createTestService(db, { emails: false }).service);
    expect(shown(await (await overview()).text(), "Confirmation emails")).toBe("Off");

    setWaitlistServiceForTests(fixture.service);
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Core of a Human <hello@coah.test>");
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@db.coah.test/coah");
    const production = await (await overview()).text();
    expect(shown(production, "Confirmation emails")).toBe("On");
    expect(shown(production, "Database")).toBe("Connected");
    // Settings are described, never printed.
    for (const secret of ["re_test_key", "hello@coah.test", "secret", "db.coah.test"]) {
      expect(production).not.toContain(secret);
    }
  });

  it("shares the lockout with the export: ten wrong passwords on either close both", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await overview(basic(`guess-${attempt}`))).status).toBe(401);
      expect(
        (await exportGet(getRequest("/api/admin/export", basic(`guess-${attempt}`)))).status,
      ).toBe(401);
    }

    const blockedOverview = await overview();
    const blockedExport = await exportGet(getRequest("/api/admin/export", basic(PASSWORD)));
    for (const response of [blockedOverview, blockedExport]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("900");
      expect(await response.text()).toBe("Too many attempts. Try again later.\n");
    }
    expectPrivate(blockedOverview);

    // Another client is unaffected, and the lock ends with the window.
    expect((await overview({ ...basic(PASSWORD), "x-forwarded-for": "198.51.100.77" })).status).toBe(200);
    fixture.clock.advance(15 * 60 * 1000);
    expect((await overview()).status).toBe(200);
  });

  it("does not count successful logins or requests without credentials", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    for (let attempt = 0; attempt < 15; attempt += 1) {
      expect((await overview()).status).toBe(200);
      expect((await overview({})).status).toBe(401);
      expect((await overview({ authorization: "Bearer abc" })).status).toBe(401);
    }
  });

  it("changes nothing: it is a read", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    await subscriber();
    const before = [await getByEmail(db, EMAIL), await eventsFor(db, EMAIL)];

    await overview();

    expect([await getByEmail(db, EMAIL), await eventsFor(db, EMAIL)]).toEqual(before);
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("answers with plain errors when something breaks", async () => {
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);

    broken();
    const failed = await overview();
    expect(failed.status).toBe(500);
    expect(failed.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await failed.text()).toBe("The overview failed.\n");
    expectPrivate(failed);

    unconfigured();
    vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
    const unavailable = await overview();
    expect(unavailable.status).toBe(503);
    expectPrivate(unavailable);
  });
});

// ------------------------------------------------- cross-site, closed, cron

describe("requests from other sites", () => {
  const evil = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };

  it("are refused by the sign-up form, storing and sending nothing", async () => {
    const asForm = await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm(), evil));
    expect(locationOf(asForm)).toBe("/thanks?error=invalid");

    const foreignOrigin = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson(), { origin: "https://evil.example" }),
    );
    expect(foreignOrigin.status).toBe(403);

    expect(await countRows(db, "coah_subscribers")).toBe(0);
    expect(fixture.sender.sent).toHaveLength(0);
  });

  it("do not stop our own pages, scripts or old browsers", async () => {
    const headerSets: Array<Record<string, string>> = [
      { origin: ORIGIN, "sec-fetch-site": "same-origin" },
      // Our token pages send no referrer, so the browser sends Origin: null.
      { origin: "null", "sec-fetch-site": "same-origin" },
      {},
    ];
    for (const [n, headers] of headerSets.entries()) {
      const response = await waitlistPost(
        formRequest(WAITLIST_ENDPOINT, signupForm({ [FIELD.email]: `own${n}@example.com` }), headers),
      );
      expect(locationOf(response)).toBe("/thanks?status=confirmation_sent");
    }
    expect(fixture.sender.sent).toHaveLength(3);
  });

  it("cannot make us email a preferences link", async () => {
    await subscriber();
    const response = await manageLinkPost(formRequest("/api/preferences/link", { email: EMAIL }, evil));
    expect(locationOf(response)).toBe("/preferences?state=invalid");
    expect(fixture.sender.sent).toHaveLength(0);
  });
});

describe("a deployment that must not take sign-ups", () => {
  it("answers every sign-up, a bot's included, with 'unavailable'", async () => {
    const closed = createTestService(db, { signupBlocker: "RESEND_API_KEY and EMAIL_FROM are not set." });
    setWaitlistServiceForTests(closed.service);

    const real = await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));
    const bot = await waitlistPost(
      jsonRequest(WAITLIST_ENDPOINT, signupJson({ [FIELD.honeypot]: "Acme Ltd" })),
    );
    for (const response of [real, bot]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ ok: false, error: "unavailable" });
    }
    expect(locationOf(await waitlistPost(formRequest(WAITLIST_ENDPOINT, signupForm())))).toBe(
      "/thanks?error=unavailable",
    );
    expect(await countRows(db, "coah_subscribers")).toBe(0);
    expect(closed.sender.sent).toHaveLength(0);
  });
});

describe("/api/cron/purge", () => {
  const SECRET_VALUE = "cron-secret-0123456789abcdef";
  const call = (method: "GET" | "POST", headers: Record<string, string> = {}): Promise<Response> =>
    (method === "GET" ? cronGet : cronPost)(
      new Request(`${ORIGIN}/api/cron/purge`, { method, headers }),
    );

  it("does not exist without CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await call("GET", { authorization: `Bearer ${SECRET_VALUE}` });
    expect(response.status).toBe(404);
  });

  it("refuses a missing or wrong secret", async () => {
    vi.stubEnv("CRON_SECRET", SECRET_VALUE);
    for (const authorization of [undefined, "Bearer wrong", SECRET_VALUE, `Basic ${SECRET_VALUE}`]) {
      const response = await call("GET", authorization ? { authorization } : {});
      expect(response.status).toBe(401);
    }
  });

  it("deletes unconfirmed sign-ups past their retention period, with no other traffic", async () => {
    vi.stubEnv("CRON_SECRET", SECRET_VALUE);
    await waitlistPost(jsonRequest(WAITLIST_ENDPOINT, signupJson()));
    expect(await getByEmail(db, EMAIL)).toMatchObject({ status: "pending" });
    fixture.clock.advance((retention.unconfirmedDays + 1) * DAY);

    for (const method of ["GET", "POST"] as const) {
      const response = await call(method, { authorization: `Bearer ${SECRET_VALUE}` });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = (await response.json()) as Record<string, unknown>;
      if (method === "GET") expect(body).toMatchObject({ ran: true, pendingRemoved: 1 });
      // Within six hours of the last run there is nothing to do.
      else expect(body).toMatchObject({ ran: false });
      expect(JSON.stringify(body)).not.toContain("@");
    }
    expect(await findByEmail(db, EMAIL)).toBeUndefined();
  });
});
