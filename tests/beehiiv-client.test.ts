import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { getConfig, resetConfigWarningsForTests } from "@/lib/config";
import { describeError } from "@/lib/log";
import {
  BEEHIIV_API_BASE,
  createBeehiivClient,
  isBeehiivError,
  retryAfterSeconds,
  type BeehiivError,
} from "@/lib/newsletter/beehiiv";
import { API_KEY, PUBLICATION_ID, WEBHOOK_KEY, WEBHOOK_SECRET } from "./helpers/beehiiv";

const EMAIL = "ada+news@example.com";
const BASE = `${BEEHIIV_API_BASE}/publications/${PUBLICATION_ID}`;

type Call = { url: string; init: RequestInit };

/** A fetch that records each call and answers with the next response in line. */
function scriptedFetch(...responses: Array<Response | Error | (() => Promise<Response>)>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error("no response scripted");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next();
    return next;
  });
  return { fetch: fetchMock as unknown as typeof fetch, calls };
}

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const client = (fetchFn: typeof fetch, options: { timeoutMs?: number; now?: () => Date } = {}) =>
  createBeehiivClient({ apiKey: API_KEY, publicationId: PUBLICATION_ID, fetch: fetchFn, ...options });

async function failure(promise: Promise<unknown>): Promise<BeehiivError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!isBeehiivError(error)) throw new Error(`expected a BeehiivError, got ${String(error)}`);
  return error;
}

/** Nothing a failed call produces may carry the key or the address. */
function expectNoSecrets(error: BeehiivError): void {
  const everything = [error.message, describeError(error), JSON.stringify(error.details), String(error.stack)];
  for (const text of everything) {
    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain("ada");
  }
}

describe("beehiiv client", () => {
  it("creates a subscription with the documented fields and reads the id and status", async () => {
    const { fetch, calls } = scriptedFetch(
      jsonResponse(201, { data: { id: "sub_123", email: EMAIL, status: "validating" } }),
    );

    const created = await client(fetch).create({
      email: EMAIL,
      reactivateExisting: false,
      doubleOptOverride: "off",
      utmSource: "coreofahuman-site",
      utmMedium: "signup_form",
      referringSite: "https://coah.test",
    });

    expect(created).toEqual({ id: "sub_123", status: "validating" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/subscriptions`);
    expect(calls[0].init.method).toBe("POST");
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      email: EMAIL,
      reactivate_existing: false,
      send_welcome_email: false,
      double_opt_override: "off",
      utm_source: "coreofahuman-site",
      utm_medium: "signup_form",
      referring_site: "https://coah.test",
    });
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it("treats any 2xx as success and never assumes a field is there", async () => {
    const { fetch } = scriptedFetch(
      jsonResponse(200, {}),
      new Response("ok", { status: 202 }),
      jsonResponse(200, { data: { id: 42, status: null } }),
    );
    const api = client(fetch);
    const input = {
      email: EMAIL,
      reactivateExisting: true,
      doubleOptOverride: "on" as const,
      utmSource: "s",
      utmMedium: "m",
      referringSite: "r",
    };

    expect(await api.create(input)).toEqual({ id: null, status: null });
    expect(await api.create(input)).toEqual({ id: null, status: null });
    expect(await api.create(input)).toEqual({ id: null, status: null });
  });

  it("looks a subscription up by its URL-encoded address, and reads 404 as none", async () => {
    const { fetch, calls } = scriptedFetch(
      jsonResponse(200, { data: { id: "sub_9", status: "active" } }),
      jsonResponse(404, { errors: [{ message: "Not Found" }] }),
    );
    const api = client(fetch);

    expect(await api.getByEmail(EMAIL)).toEqual({ id: "sub_9", status: "active" });
    expect(await api.getByEmail("nobody@example.com")).toBeNull();
    expect(calls[0].url).toBe(`${BASE}/subscriptions/by_email/ada%2Bnews%40example.com`);
    expect(calls[0].init.method).toBe("GET");
    expect(calls[0].init.body).toBeUndefined();
  });

  it("encodes ids and the publication in the path", async () => {
    const { fetch, calls } = scriptedFetch(jsonResponse(200, {}));
    await createBeehiivClient({ apiKey: API_KEY, publicationId: "pub_a-b", fetch }).unsubscribe("sub_1/../x?y");
    expect(calls[0].url).toBe(`${BEEHIIV_API_BASE}/publications/pub_a-b/subscriptions/sub_1%2F..%2Fx%3Fy`);
  });

  it("unsubscribes with PUT and deletes with DELETE; 404 means already gone", async () => {
    const { fetch, calls } = scriptedFetch(
      jsonResponse(200, { data: { id: "sub_1", status: "inactive" } }),
      jsonResponse(404, {}),
      new Response(null, { status: 204 }),
      jsonResponse(404, {}),
    );
    const api = client(fetch);

    expect(await api.unsubscribe("sub_1")).toBe("done");
    expect(await api.unsubscribe("sub_gone")).toBe("not_found");
    expect(await api.remove("sub_1")).toBe("done");
    expect(await api.remove("sub_gone")).toBe("not_found");

    expect(calls.map((call) => [call.init.method, call.url.slice(BASE.length)])).toEqual([
      ["PUT", "/subscriptions/sub_1"],
      ["PUT", "/subscriptions/sub_gone"],
      ["DELETE", "/subscriptions/sub_1"],
      ["DELETE", "/subscriptions/sub_gone"],
    ]);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ unsubscribe: true });
  });

  it("reports a 429 with its Retry-After, as worth retrying", async () => {
    const { fetch } = scriptedFetch(
      jsonResponse(429, { message: "slow down" }, { "retry-after": "30" }),
      jsonResponse(429, {}, { "retry-after": "Sat, 19 Dec 2026 12:02:00 GMT" }),
      jsonResponse(429, {}, { "ratelimit-reset": String(Date.parse("2026-12-19T12:00:45Z") / 1000) }),
      jsonResponse(429, {}),
    );
    const api = client(fetch, { now: () => new Date("2026-12-19T12:00:00Z") });

    const seconds = await failure(api.getByEmail(EMAIL));
    expect(seconds.status).toBe(429);
    expect(seconds.retryAfterSeconds).toBe(30);
    expect(seconds.retryable).toBe(true);

    expect((await failure(api.getByEmail(EMAIL))).retryAfterSeconds).toBe(120);
    expect((await failure(api.getByEmail(EMAIL))).retryAfterSeconds).toBe(45);
    expect((await failure(api.getByEmail(EMAIL))).retryAfterSeconds).toBeNull();
  });

  it("reads Retry-After and RateLimit-Reset headers defensively", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(retryAfterSeconds(new Headers({ "retry-after": "7" }), now)).toBe(7);
    expect(retryAfterSeconds(new Headers({ "retry-after": "soon" }), now)).toBeNull();
    expect(retryAfterSeconds(new Headers({ "retry-after": "Sat, 19 Dec 2026 11:00:00 GMT" }), now)).toBe(0);
    expect(retryAfterSeconds(new Headers({ "ratelimit-reset": "12" }), now)).toBe(12);
    expect(retryAfterSeconds(new Headers(), now)).toBeNull();
  });

  it("carries the status and the start of the body, without the key or any address", async () => {
    const body = `Bad request for ${EMAIL} with key ${API_KEY}. ${"x".repeat(1000)}`;
    const { fetch } = scriptedFetch(new Response(body, { status: 400 }), new Response("boom", { status: 503 }));
    const api = client(fetch);

    const badRequest = await failure(api.getByEmail(EMAIL));
    expect(badRequest.status).toBe(400);
    expect(badRequest.retryable).toBe(false);
    expect(badRequest.message).toBe("beehiiv answered HTTP 400 to look up a subscription.");
    expect(badRequest.details.body?.length).toBeLessThanOrEqual(300);
    expect(badRequest.details.body).toContain("[address]");
    expect(badRequest.details.body).toContain("[key]");
    expectNoSecrets(badRequest);
    expect(describeError(badRequest)).toContain("status 400");

    const unavailable = await failure(api.getByEmail(EMAIL));
    expect(unavailable.status).toBe(503);
    expect(unavailable.retryable).toBe(true);
  });

  it("reports a network failure by its kind only", async () => {
    const networkError = new TypeError(`fetch failed for ${BASE}/subscriptions/by_email/${EMAIL}`, {
      cause: { code: "ENOTFOUND", message: `Bearer ${API_KEY}` },
    });
    const { fetch } = scriptedFetch(networkError);

    const error = await failure(client(fetch).getByEmail(EMAIL));

    expect(error.status).toBeNull();
    expect(error.retryable).toBe(true);
    expect(error.message).toBe("Could not reach beehiiv to look up a subscription (TypeError, ENOTFOUND).");
    expectNoSecrets(error);
  });

  it("gives up after the timeout", async () => {
    const hanging = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );

    const started = Date.now();
    const error = await failure(client(hanging as unknown as typeof fetch, { timeoutMs: 50 }).remove("sub_1"));

    expect(Date.now() - started).toBeLessThan(5000);
    expect(error.status).toBeNull();
    expect(error.message).toMatch(/^Could not reach beehiiv to delete a subscription \((TimeoutError|AbortError)/);
  });

  it("uses a 10 second timeout by default", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const { fetch } = scriptedFetch(jsonResponse(200, {}));
    await client(fetch).remove("sub_1");
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
});

describe("beehiiv configuration", () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    resetConfigWarningsForTests();
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const env = (values: Record<string, string>) => ({
    NODE_ENV: "production",
    ...values,
  });
  const logged = (): string => consoleError.mock.calls.flat().join("\n");

  it("is off, quietly, when nothing is set", () => {
    expect(getConfig(env({})).beehiiv).toBeNull();
    expect(getConfig(env({ BEEHIIV_API_KEY: " ", BEEHIIV_PUBLICATION_ID: "" })).beehiiv).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("is on with a key and a publication id, for the newsletter audience by default", () => {
    const config = getConfig(env({ BEEHIIV_API_KEY: API_KEY, BEEHIIV_PUBLICATION_ID: PUBLICATION_ID }));
    expect(config.beehiiv).toEqual({
      apiKey: API_KEY,
      publicationId: PUBLICATION_ID,
      audience: "newsletter",
      webhookSecret: null,
    });
    expect(
      getConfig(env({ BEEHIIV_API_KEY: API_KEY, BEEHIIV_PUBLICATION_ID: PUBLICATION_ID, BEEHIIV_AUDIENCE: " ALL " }))
        .beehiiv?.audience,
    ).toBe("all");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("decodes the webhook signing secret, with or without the whsec_ prefix", () => {
    const base = { BEEHIIV_API_KEY: API_KEY, BEEHIIV_PUBLICATION_ID: PUBLICATION_ID };
    expect(getConfig(env({ ...base, BEEHIIV_WEBHOOK_SECRET: WEBHOOK_SECRET })).beehiiv?.webhookSecret).toEqual(
      WEBHOOK_KEY,
    );
    expect(
      getConfig(env({ ...base, BEEHIIV_WEBHOOK_SECRET: WEBHOOK_KEY.toString("base64") })).beehiiv?.webhookSecret,
    ).toEqual(WEBHOOK_KEY);
  });

  it("turns only the webhook off when its secret is unusable", () => {
    const config = getConfig(
      env({ BEEHIIV_API_KEY: API_KEY, BEEHIIV_PUBLICATION_ID: PUBLICATION_ID, BEEHIIV_WEBHOOK_SECRET: "whsec_!!" }),
    );
    expect(config.beehiiv).not.toBeNull();
    expect(config.beehiiv?.webhookSecret).toBeNull();
    expect(logged()).toContain("BEEHIIV_WEBHOOK_SECRET");
    expect(logged()).not.toContain("whsec_!!");
  });

  it("treats an invalid publication id or audience as not configured, and says so once", () => {
    const badId = env({ BEEHIIV_API_KEY: API_KEY, BEEHIIV_PUBLICATION_ID: "12345" });
    expect(getConfig(badId).beehiiv).toBeNull();
    expect(getConfig(badId).beehiiv).toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(logged()).toContain("BEEHIIV_PUBLICATION_ID");

    const badAudience = env({
      BEEHIIV_API_KEY: API_KEY,
      BEEHIIV_PUBLICATION_ID: PUBLICATION_ID,
      BEEHIIV_AUDIENCE: "everyone",
    });
    expect(getConfig(badAudience).beehiiv).toBeNull();
    expect(getConfig(badAudience).beehiiv).toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(logged()).toContain("BEEHIIV_AUDIENCE");

    // Values are never printed.
    expect(logged()).not.toContain(API_KEY);
    expect(logged()).not.toContain("everyone");
  });

  it("is off when only one of the two values is set", () => {
    expect(getConfig(env({ BEEHIIV_API_KEY: API_KEY })).beehiiv).toBeNull();
    expect(getConfig(env({ BEEHIIV_PUBLICATION_ID: PUBLICATION_ID })).beehiiv).toBeNull();
    expect(logged()).toContain("BEEHIIV_PUBLICATION_ID is missing");
    expect(logged()).toContain("BEEHIIV_API_KEY is missing");
  });
});
