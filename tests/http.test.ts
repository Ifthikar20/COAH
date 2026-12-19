import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_AUTH_CHALLENGE, basicAuthPassword, passwordMatches } from "@/lib/admin-auth";
import { NotConfiguredError } from "@/lib/errors";
import {
  clientIp,
  guarded,
  isCrossSite,
  json,
  readBody,
  readFields,
  redirectTo,
  requestFormat,
  reusableToken,
  text,
} from "@/lib/http";
import { describeError, redactEmails } from "@/lib/log";
import { ROUTES } from "@/lib/waitlist/contract";

const URL_BASE = "https://coah.test/api/anything";

const withHeaders = (headers: Record<string, string>): Request => new Request(URL_BASE, { headers });

const post = (body: BodyInit, contentType?: string, extra: Record<string, string> = {}): Request =>
  new Request(URL_BASE, {
    method: "POST",
    body,
    headers: { ...(contentType ? { "content-type": contentType } : {}), ...extra },
  });

describe("clientIp", () => {
  it("takes the first hop of X-Forwarded-For", () => {
    expect(clientIp(withHeaders({ "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(withHeaders({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1, 10.0.0.2" }))).toBe(
      "203.0.113.7",
    );
    expect(clientIp(withHeaders({ "x-forwarded-for": "2001:db8::1, 10.0.0.1" }))).toBe("2001:db8::1");
  });

  it("falls back to X-Real-IP", () => {
    expect(clientIp(withHeaders({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(
      clientIp(withHeaders({ "x-forwarded-for": "not-an-address", "x-real-ip": "198.51.100.2" })),
    ).toBe("198.51.100.2");
  });

  it("is unknown when no header holds an IP address", () => {
    expect(clientIp(withHeaders({}))).toBeNull();
    expect(clientIp(withHeaders({ "x-forwarded-for": "unknown" }))).toBeNull();
    expect(clientIp(withHeaders({ "x-forwarded-for": "203.0.113.7:4711" }))).toBeNull();
    expect(clientIp(withHeaders({ "x-forwarded-for": "<script>, 203.0.113.7" }))).toBeNull();
  });
});

describe("clientIp behind proxies that append (TRUSTED_PROXY_HOPS)", () => {
  it("takes the address the outermost trusted proxy saw, whatever the client claims", () => {
    // The client claimed 192.0.2.1; one proxy appended the address it saw.
    const oneHop = withHeaders({ "x-forwarded-for": "192.0.2.1, 203.0.113.7" });
    expect(clientIp(oneHop, 1)).toBe("203.0.113.7");
    // Two proxies: the second one saw the first, the first saw the client.
    const twoHops = withHeaders({ "x-forwarded-for": "192.0.2.1, 203.0.113.7, 10.0.0.1" });
    expect(clientIp(twoHops, 2)).toBe("203.0.113.7");
  });

  it("ignores X-Real-IP, which the client could have sent itself", () => {
    expect(clientIp(withHeaders({ "x-real-ip": "192.0.2.1" }), 1)).toBeNull();
  });

  it("takes the first entry when there are fewer entries than proxies", () => {
    expect(clientIp(withHeaders({ "x-forwarded-for": "203.0.113.7" }), 2)).toBe("203.0.113.7");
  });

  it("is read from TRUSTED_PROXY_HOPS", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(clientIp(withHeaders({ "x-forwarded-for": "192.0.2.1, 203.0.113.7" }))).toBe("203.0.113.7");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
    expect(clientIp(withHeaders({ "x-forwarded-for": "192.0.2.1, 203.0.113.7" }))).toBe("192.0.2.1");
  });
});

describe("isCrossSite", () => {
  const post = (headers: Record<string, string>): Request =>
    new Request(URL_BASE, { method: "POST", headers });

  it("spots a browser's post from another site", () => {
    expect(isCrossSite(post({ "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(isCrossSite(post({ origin: "https://evil.example" }))).toBe(true);
    expect(isCrossSite(post({ origin: "https://coah.test.evil.example" }))).toBe(true);
  });

  it("lets our own pages, scripts without the headers, and Origin null through", () => {
    expect(isCrossSite(post({}))).toBe(false);
    expect(isCrossSite(post({ origin: "https://coah.test", "sec-fetch-site": "same-origin" }))).toBe(false);
    expect(isCrossSite(post({ origin: "null" }))).toBe(false);
    expect(isCrossSite(post({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(isCrossSite(post({ "sec-fetch-site": "none" }))).toBe(false);
  });

  it("accepts the site's public address when the request arrived under another host name", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://coreofahuman.example");
    expect(isCrossSite(post({ origin: "https://coreofahuman.example" }))).toBe(false);
  });
});

describe("requestFormat", () => {
  it("answers forms with redirects and everything else with JSON", () => {
    expect(requestFormat(post("{}", "application/json"))).toBe("json");
    expect(requestFormat(post("{}", "Application/JSON; charset=utf-8"))).toBe("json");
    expect(requestFormat(post("a=1", "application/x-www-form-urlencoded"))).toBe("form");
    expect(requestFormat(post("a=1", "application/x-www-form-urlencoded; charset=UTF-8"))).toBe("form");
    expect(requestFormat(post(new FormData()))).toBe("form");
    expect(requestFormat(post("hello", "text/plain"))).toBe("json");
    expect(requestFormat(new Request(URL_BASE, { method: "POST" }))).toBe("json");
  });
});

describe("readBody", () => {
  it("reads a JSON object", async () => {
    const body = await readBody(post(JSON.stringify({ email: "a@b.co", terms: true }), "application/json"));
    expect(body).toEqual({ ok: true, fields: { email: "a@b.co", terms: true } });
  });

  it("reads a URL-encoded form into the same shape", async () => {
    const body = await readBody(
      post("email=a%2Btag%40b.co&terms=on&note=two+words", "application/x-www-form-urlencoded"),
    );
    expect(body).toEqual({ ok: true, fields: { email: "a+tag@b.co", terms: "on", note: "two words" } });
  });

  it("reads a multipart form into the same shape, ignoring uploads", async () => {
    const form = new FormData();
    form.set("email", "a@b.co");
    form.set("terms", "on");
    form.set("upload", new File(["binary"], "x.bin"));

    const body = await readBody(post(form));

    expect(body).toEqual({ ok: true, fields: { email: "a@b.co", terms: "on" } });
  });

  it("uses the first value when a field is repeated", async () => {
    const body = await readBody(post("token=first&token=second", "application/x-www-form-urlencoded"));
    expect(body).toEqual({ ok: true, fields: { token: "first" } });
  });

  it("treats an empty form as no fields", async () => {
    expect(await readBody(post("", "application/x-www-form-urlencoded"))).toEqual({ ok: true, fields: {} });
  });

  it("does not let a field name reach the object prototype", async () => {
    const body = await readBody(post("__proto__=polluted&constructor=x", "application/x-www-form-urlencoded"));
    expect(body.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("rejects JSON that is not an object", async () => {
    for (const payload of ["[1,2]", '"text"', "42", "null", "{not json", ""]) {
      expect(await readBody(post(payload, "application/json"))).toEqual({ ok: false, status: 400 });
    }
  });

  it("rejects a malformed multipart body", async () => {
    const body = await readBody(post("this is not multipart", "multipart/form-data; boundary=xyz"));
    expect(body).toEqual({ ok: false, status: 400 });
  });

  it("rejects content types it does not read", async () => {
    expect(await readBody(post("hello", "text/plain"))).toEqual({ ok: false, status: 415 });
    expect(await readBody(post("<a/>", "application/xml"))).toEqual({ ok: false, status: 415 });
    expect(await readBody(new Request(URL_BASE, { method: "POST" }))).toEqual({ ok: false, status: 415 });
  });

  it("refuses a body that declares more than 10 KB without reading it", async () => {
    const request = post("{}", "application/json", { "content-length": String(10 * 1024 + 1) });
    const read = vi.spyOn(request.body as ReadableStream<Uint8Array>, "getReader");

    expect(await readBody(request)).toEqual({ ok: false, status: 413 });
    expect(read).not.toHaveBeenCalled();
  });

  it("stops reading a body that turns out to be larger than 10 KB", async () => {
    // A stream has no declared length, so only counting the bytes can catch it.
    let chunksServed = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksServed += 1;
        controller.enqueue(new Uint8Array(4096).fill(97));
      },
    });
    const request = new Request(URL_BASE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: endless,
      duplex: "half",
    } as RequestInit);

    expect(await readBody(request)).toEqual({ ok: false, status: 413 });
    expect(chunksServed).toBeLessThan(10);
  });

  it("accepts a body right at the limit", async () => {
    const padding = "x".repeat(10 * 1024 - '{"a":""}'.length);
    const body = await readBody(post(`{"a":"${padding}"}`, "application/json"));
    expect(body).toMatchObject({ ok: true });
  });
});

describe("readFields", () => {
  it("gives no fields for a body it cannot read", async () => {
    expect(await readFields(post("a=1", "application/x-www-form-urlencoded"))).toEqual({ a: "1" });
    expect(await readFields(post("hello", "text/plain"))).toEqual({});
    expect(await readFields(post("{oops", "application/json"))).toEqual({});
  });
});

describe("reusableToken", () => {
  it("only passes strings a real token could be", () => {
    expect(reusableToken("abc.def")).toBe("abc.def");
    expect(reusableToken("x".repeat(1024))).toHaveLength(1024);
    for (const value of ["", "x".repeat(1025), null, undefined, 5, ["abc.def"]]) {
      expect(reusableToken(value)).toBeNull();
    }
  });
});

describe("responses", () => {
  it("never allow caching", async () => {
    const jsonResponse = json({ ok: true }, 201, { "Retry-After": "5" });
    expect(jsonResponse.status).toBe(201);
    expect(jsonResponse.headers.get("cache-control")).toBe("no-store");
    expect(jsonResponse.headers.get("retry-after")).toBe("5");
    expect(jsonResponse.headers.get("content-type")).toContain("application/json");
    expect(await jsonResponse.json()).toEqual({ ok: true });

    const textResponse = text("hello\n", 400);
    expect(textResponse.status).toBe(400);
    expect(textResponse.headers.get("cache-control")).toBe("no-store");
    expect(textResponse.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await textResponse.text()).toBe("hello\n");
  });

  it("redirect with 303 to a relative path on our own site", () => {
    const plain = redirectTo(ROUTES.thanks);
    expect(plain.status).toBe(303);
    expect(plain.headers.get("location")).toBe("/thanks");
    expect(plain.headers.get("cache-control")).toBe("no-store");
    expect(plain.body).toBeNull();

    expect(redirectTo(ROUTES.confirm, { state: "confirmed" }).headers.get("location")).toBe(
      "/confirm?state=confirmed",
    );
  });

  it("encode query values, so user input cannot add parameters or change the target", () => {
    const hostile = "x&state=saved#frag //evil.test/?a=b\r\nSet-Cookie: x=1";
    const location = redirectTo(ROUTES.preferences, { token: hostile, state: "invalid" }).headers.get(
      "location",
    );

    expect(location?.startsWith("/preferences?token=")).toBe(true);
    const parsed = new URL(location ?? "", "https://coah.test");
    expect(parsed.origin).toBe("https://coah.test");
    expect(parsed.pathname).toBe("/preferences");
    expect(parsed.hash).toBe("");
    expect([...parsed.searchParams.keys()]).toEqual(["token", "state"]);
    expect(parsed.searchParams.get("token")).toBe(hostile);
    expect(parsed.searchParams.get("state")).toBe("invalid");
  });
});

describe("guarded", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const onFailure = (failure: string): Response => text(failure, 500);

  it("returns the handler's response when all is well", async () => {
    const response = await guarded("test", async () => text("fine"), onFailure);
    expect(await response.text()).toBe("fine");
  });

  it("turns a missing configuration into 'unavailable'", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await guarded(
      "test",
      async () => {
        throw new NotConfiguredError("No database is configured: set DATABASE_URL.");
      },
      onFailure,
    );

    expect(await response.text()).toBe("unavailable");
    expect(error).toHaveBeenCalledWith("[test] not configured: No database is configured: set DATABASE_URL.");
  });

  it("turns anything else into 'server_error' and logs it without personal data", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const databaseError = Object.assign(
      new Error('duplicate key value violates unique constraint "coah_subscribers_email_key"'),
      { name: "DatabaseError", code: "23505", detail: "Key (email)=(ada@example.com) already exists." },
    );

    const response = await guarded(
      "api/waitlist",
      async () => {
        throw databaseError;
      },
      onFailure,
    );

    expect(await response.text()).toBe("server_error");
    expect(error).toHaveBeenCalledTimes(1);
    const logged = error.mock.calls[0].join(" ");
    expect(logged).toContain("[api/waitlist] DatabaseError: duplicate key value");
    expect(logged).toContain("code 23505");
    expect(logged).not.toContain("ada@example.com");
  });

  it("copes with things that are not errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await guarded(
      "test",
      async () => {
        throw "a string";
      },
      onFailure,
    );
    expect(await response.text()).toBe("server_error");
  });
});

describe("log helpers", () => {
  it("blank out email addresses in text from elsewhere", () => {
    expect(redactEmails('Invalid `to` field: "ada@example.com" (and <bob+x@sub.example.org>)')).toBe(
      'Invalid `to` field: "[address]" (and <[address]>)',
    );
    expect(redactEmails("nothing to hide")).toBe("nothing to hide");
  });

  it("cut over-long text instead of working through all of it", () => {
    const redacted = redactEmails(`${"a".repeat(500_000)} ada@example.com`);
    expect(redacted).toBe(`${"a".repeat(2000)}…`);
  });

  it("describe an error without its private details", () => {
    const error = Object.assign(new Error("could not deliver to ada@example.com"), {
      name: "EmailSendError",
      details: { status: 422, body: '{"message":"bad address ada@example.com"}' },
    });
    expect(describeError(error)).toBe(
      'EmailSendError: could not deliver to [address] | status 422 | response {"message":"bad address [address]"}',
    );
    expect(describeError(null)).toBe("a non-Error value was thrown");
  });
});

describe("admin password check", () => {
  const basic = (credentials: string): string =>
    `Basic ${Buffer.from(credentials, "utf8").toString("base64")}`;

  it("reads the password from a Basic header, whatever the user name", () => {
    expect(basicAuthPassword(basic("admin:hunter2"))).toBe("hunter2");
    expect(basicAuthPassword(basic(":hunter2"))).toBe("hunter2");
    expect(basicAuthPassword(basic("anyone at all:hunter2"))).toBe("hunter2");
    expect(basicAuthPassword(`basic   ${Buffer.from("a:b").toString("base64")}`)).toBe("b");
  });

  it("keeps colons and non-ASCII characters in the password", () => {
    expect(basicAuthPassword(basic("admin:pa:ss:word"))).toBe("pa:ss:word");
    expect(basicAuthPassword(basic("admin:pässwörd-密码"))).toBe("pässwörd-密码");
  });

  it("finds no password in anything else", () => {
    for (const header of [null, "", "Basic", "Basic !!!", "Bearer abc", basic("no-colon"), "Basic  "]) {
      expect(basicAuthPassword(header)).toBeNull();
    }
  });

  it("matches only the exact password", () => {
    expect(passwordMatches("correct horse", "correct horse")).toBe(true);
    for (const wrong of ["", "correct horse ", "Correct horse", "correct hors", "x".repeat(10_000)]) {
      expect(passwordMatches(wrong, "correct horse")).toBe(false);
    }
  });

  it("announces the realm in UTF-8", () => {
    expect(ADMIN_AUTH_CHALLENGE).toBe('Basic realm="Core of a Human admin", charset="UTF-8"');
  });
});
