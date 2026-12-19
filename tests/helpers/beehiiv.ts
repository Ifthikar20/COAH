import { randomUUID } from "node:crypto";
import { BEEHIIV_API_BASE } from "@/lib/newsletter/beehiiv";

export const PUBLICATION_ID = "pub_00000000-0000-4000-8000-000000000001";
export const API_KEY = "bh_test_key_0123456789abcdef";
/** A Svix-style signing secret: "whsec_" + base64 of 24 bytes. */
export const WEBHOOK_KEY = Buffer.from("0123456789abcdef01234567", "utf8");
export const WEBHOOK_SECRET = `whsec_${WEBHOOK_KEY.toString("base64")}`;

export type FakeSubscription = { id: string; email: string; status: string };

export type RecordedRequest = {
  method: string;
  url: string;
  /** The part after /publications/<id>, decoded, e.g. "/subscriptions/by_email/ada@example.com". */
  path: string;
  body: Record<string, unknown> | null;
  headers: Headers;
};

type Canned = { status: number; headers?: Record<string, string>; body?: string } | "network_error";

export type FakeBeehiiv = {
  fetch: typeof fetch;
  /** By email address. */
  subscriptions: Map<string, FakeSubscription>;
  requests: RecordedRequest[];
  /** Answers for the next requests, used before the fake's own behaviour. */
  queue: Canned[];
  /** While true, every request fails as if beehiiv could not be reached. */
  down: boolean;
  /** Runs while a request is in flight, before it is answered. */
  onRequest: ((request: RecordedRequest) => Promise<void>) | null;
  /** The bodies of every create request so far. */
  creates(): Record<string, unknown>[];
  /** Method and path of every request so far, e.g. "POST /subscriptions". */
  calls(): string[];
};

/**
 * A stand-in for the beehiiv API behind a fetch function, with the behaviour
 * the research describes: "off" makes a new subscriber active, "on" leaves
 * them pending, an unsubscribed address stays inactive unless
 * reactivate_existing is true, and unknown ids and addresses answer 404.
 */
export function createFakeBeehiiv(): FakeBeehiiv {
  const prefix = `${BEEHIIV_API_BASE}/publications/${PUBLICATION_ID}`;
  const byId = (fake: FakeBeehiiv, id: string): FakeSubscription | undefined =>
    [...fake.subscriptions.values()].find((subscription) => subscription.id === id);
  const reply = (status: number, body?: unknown): Response =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  const fake: FakeBeehiiv = {
    subscriptions: new Map(),
    requests: [],
    queue: [],
    down: false,
    onRequest: null,
    creates: () =>
      fake.requests.filter((r) => r.method === "POST" && r.path === "/subscriptions").map((r) => r.body ?? {}),
    calls: () => fake.requests.map((r) => `${r.method} ${r.path}`),

    async fetch(input, init) {
      const url = String(input);
      const method = init?.method ?? "GET";
      const rawBody = typeof init?.body === "string" ? init.body : null;
      const recorded: RecordedRequest = {
        method,
        url,
        path: decodeURIComponent(url.startsWith(prefix) ? url.slice(prefix.length) : url),
        body: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : null,
        headers: new Headers(init?.headers),
      };
      fake.requests.push(recorded);
      if (fake.onRequest) await fake.onRequest(recorded);

      if (fake.down) throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
      const canned = fake.queue.shift();
      if (canned === "network_error") throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      if (canned) return new Response(canned.body ?? "", { status: canned.status, headers: canned.headers });

      if (!url.startsWith(prefix)) return reply(404, { error: "unknown publication" });
      const path = recorded.path;
      const body = recorded.body ?? {};

      if (method === "POST" && path === "/subscriptions") {
        const email = String(body.email);
        const existing = fake.subscriptions.get(email);
        if (existing) {
          if (existing.status === "inactive" && body.reactivate_existing === true) existing.status = "active";
          return reply(201, { data: { ...existing } });
        }
        const created = {
          id: `sub_${randomUUID()}`,
          email,
          status: body.double_opt_override === "on" ? "pending" : "active",
        };
        fake.subscriptions.set(email, created);
        return reply(201, { data: { ...created } });
      }

      const byEmail = /^\/subscriptions\/by_email\/(.+)$/.exec(path);
      if (method === "GET" && byEmail) {
        const found = fake.subscriptions.get(byEmail[1]);
        return found ? reply(200, { data: { ...found } }) : reply(404, { errors: [{ message: "Not found" }] });
      }

      const byIdPath = /^\/subscriptions\/(sub_[^/]+)$/.exec(path);
      if (byIdPath) {
        const found = byId(fake, byIdPath[1]);
        if (!found) return reply(404, { errors: [{ message: "Not found" }] });
        if (method === "PUT" && body.unsubscribe === true) {
          found.status = "inactive";
          return reply(200, { data: { ...found } });
        }
        if (method === "DELETE") {
          fake.subscriptions.delete(found.email);
          return reply(204);
        }
      }
      return reply(400, { errors: [{ message: "unexpected request" }] });
    },
  };
  return fake;
}
