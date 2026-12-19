import "server-only";
import { redactEmails } from "@/lib/log";

/**
 * A small client for the four beehiiv API calls the newsletter sync needs.
 *
 * Written defensively, because beehiiv documents little beyond the request
 * shapes: any 2xx is a success, a field in a response may be missing, a 404
 * on unsubscribe or delete means the subscription is already gone, and the
 * error body has no documented shape. Errors carry the HTTP status and the
 * start of the body, never the API key and never an email address.
 */

export const BEEHIIV_API_BASE = "https://api.beehiiv.com/v2";

const DEFAULT_TIMEOUT_MS = 10_000;
const ERROR_BODY_MAX_LENGTH = 300;
const USER_AGENT = "coah-site/1.0";

/** What we read back from beehiiv about one subscription. Either field may be unknown. */
export type BeehiivSubscription = {
  /** The `sub_…` id, used for later updates and deletion. */
  id: string | null;
  /** beehiiv's status string as sent: "active", "validating", "pending", "inactive", … */
  status: string | null;
};

export type BeehiivCreateInput = {
  email: string;
  /**
   * Brings back an address that unsubscribed in beehiiv. Only for a fresh,
   * recorded opt-in on our site: beehiiv's rules forbid re-adding people who
   * withdrew their consent.
   */
  reactivateExisting: boolean;
  /** "off": active straight away, no beehiiv confirmation email. "on": beehiiv asks the owner of the address to confirm. */
  doubleOptOverride: "on" | "off";
  utmSource: string;
  utmMedium: string;
  referringSite: string;
};

export type BeehiivClient = {
  create(input: BeehiivCreateInput): Promise<BeehiivSubscription>;
  /** `null` when beehiiv has no subscription for the address. */
  getByEmail(email: string): Promise<BeehiivSubscription | null>;
  /** "not_found" when the subscription no longer exists, which for an unsubscribe is as good as done. */
  unsubscribe(subscriptionId: string): Promise<"done" | "not_found">;
  /** Permanent removal. "not_found" means there was nothing left to remove. */
  remove(subscriptionId: string): Promise<"done" | "not_found">;
};

export type BeehiivClientOptions = {
  apiKey: string;
  publicationId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** For Retry-After given as a date. */
  now?: () => Date;
};

/** A failed call. `status` is null when beehiiv could not be reached at all. */
export class BeehiivError extends Error {
  readonly status: number | null;
  /** From Retry-After (or RateLimit-Reset) on a 429, when beehiiv sent one. */
  readonly retryAfterSeconds: number | null;
  /** Read by describeError in src/lib/log.ts. The body is already cut short and stripped of addresses. */
  readonly details: { status?: number; body?: string };

  constructor(
    message: string,
    options: { status?: number | null; body?: string; retryAfterSeconds?: number | null } = {},
  ) {
    super(message);
    this.name = "BeehiivError";
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.details = {
      ...(options.status != null ? { status: options.status } : {}),
      ...(options.body ? { body: options.body } : {}),
    };
  }

  /** Worth trying again later: beehiiv was unreachable, busy, or failed on its side. */
  get retryable(): boolean {
    return this.status === null || this.status === 429 || this.status === 408 || this.status >= 500;
  }
}

export function isBeehiivError(error: unknown): error is BeehiivError {
  return error instanceof Error && error.name === "BeehiivError";
}

/** Seconds to wait, from a Retry-After header (seconds or an HTTP date) or a RateLimit-Reset header (Unix seconds). */
export function retryAfterSeconds(headers: Headers, now: Date): number | null {
  const retryAfter = headers.get("retry-after")?.trim();
  if (retryAfter) {
    if (/^\d+$/.test(retryAfter)) return Number(retryAfter);
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - now.getTime()) / 1000));
  }
  const reset = headers.get("ratelimit-reset")?.trim();
  if (reset && /^\d+$/.test(reset)) {
    const value = Number(reset);
    // beehiiv documents Unix seconds; a small number is read as "seconds from now".
    const seconds = value > 1_000_000_000 ? Math.ceil(value - now.getTime() / 1000) : value;
    return Math.max(0, seconds);
  }
  return null;
}

/** A subscription object from `{ data: { id, status, … } }`, without trusting any field to be there. */
function readSubscription(body: unknown): BeehiivSubscription {
  const data =
    typeof body === "object" && body !== null && "data" in body
      ? (body as { data: unknown }).data
      : null;
  const record = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const id = typeof record.id === "string" && record.id !== "" ? record.id : null;
  const status = typeof record.status === "string" && record.status !== "" ? record.status : null;
  return { id, status };
}

function failureKind(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? `${error.name}, ${cause.code}` : error.name;
}

export function createBeehiivClient(options: BeehiivClientOptions): BeehiivClient {
  const { apiKey } = options;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const clock = options.now ?? (() => new Date());
  const publicationPath = `${BEEHIIV_API_BASE}/publications/${encodeURIComponent(options.publicationId)}`;

  /** Text from beehiiv made safe to keep: no addresses, never the key, and short. */
  const scrub = (text: string): string =>
    redactEmails(apiKey ? text.split(apiKey).join("[key]") : text).slice(0, ERROR_BODY_MAX_LENGTH);

  /**
   * One request. Resolves with the status and parsed body for any 2xx and for
   * the statuses listed in `accept`; everything else becomes a BeehiivError.
   * `what` names the call in error messages and never contains personal data.
   */
  const call = async (
    what: string,
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    body: unknown,
    accept: readonly number[] = [],
  ): Promise<{ status: number; json: unknown }> => {
    let response: Response;
    try {
      response = await doFetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
          "User-Agent": USER_AGENT,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      // The error object belongs to a request that carries the key and maybe
      // an address in its URL, so only the kind of failure is passed on.
      throw new BeehiivError(`Could not reach beehiiv to ${what} (${failureKind(error)}).`);
    }

    const text = await response.text().catch(() => "");
    if (!response.ok && !accept.includes(response.status)) {
      throw new BeehiivError(`beehiiv answered HTTP ${response.status} to ${what}.`, {
        status: response.status,
        body: scrub(text),
        retryAfterSeconds: response.status === 429 ? retryAfterSeconds(response.headers, clock()) : null,
      });
    }
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // A success with a body that is not JSON still counts as a success.
    }
    return { status: response.status, json };
  };

  const subscriptionUrl = (subscriptionId: string): string =>
    `${publicationPath}/subscriptions/${encodeURIComponent(subscriptionId)}`;

  return {
    async create(input) {
      const { json } = await call("create a subscription", "POST", `${publicationPath}/subscriptions`, {
        email: input.email,
        reactivate_existing: input.reactivateExisting,
        send_welcome_email: false,
        double_opt_override: input.doubleOptOverride,
        utm_source: input.utmSource,
        utm_medium: input.utmMedium,
        referring_site: input.referringSite,
      });
      return readSubscription(json);
    },

    async getByEmail(email) {
      const { status, json } = await call(
        "look up a subscription",
        "GET",
        // encodeURIComponent also encodes "@" and "+", which the path needs.
        `${publicationPath}/subscriptions/by_email/${encodeURIComponent(email)}`,
        undefined,
        [404],
      );
      return status === 404 ? null : readSubscription(json);
    },

    async unsubscribe(subscriptionId) {
      const { status } = await call(
        "unsubscribe a subscription",
        "PUT",
        subscriptionUrl(subscriptionId),
        { unsubscribe: true },
        [404],
      );
      return status === 404 ? "not_found" : "done";
    },

    async remove(subscriptionId) {
      const { status } = await call(
        "delete a subscription",
        "DELETE",
        subscriptionUrl(subscriptionId),
        undefined,
        [404],
      );
      return status === 404 ? "not_found" : "done";
    },
  };
}
