import "server-only";
import { isIP } from "node:net";
import { getConfig } from "@/lib/config";
import { isNotConfiguredError } from "@/lib/errors";
import { logUnexpected } from "@/lib/log";
import { MAX_TOKEN_LENGTH } from "@/lib/tokens";
import { ROUTES } from "@/lib/waitlist/contract";

/**
 * Shared plumbing for the route handlers in src/app/api: reading request
 * bodies safely, building responses, and making sure nothing escapes as an
 * unhandled exception.
 */

/** Far more than any of our forms sends, and small enough that nobody can make us buffer megabytes. */
const MAX_BODY_BYTES = 10 * 1024;

const JSON_TYPE = "application/json";
const FORM_TYPE = "application/x-www-form-urlencoded";
const MULTIPART_TYPE = "multipart/form-data";

/**
 * The client's address as reported by the proxy in front of the app.
 *
 * By default: the first entry of X-Forwarded-For, then X-Real-IP. That is
 * right behind a proxy that overwrites the header with the address it saw, as
 * Vercel does. Behind proxies that append to whatever the client sent (nginx
 * with $proxy_add_x_forwarded_for, most load balancers), the first entry is
 * the client's own claim, so set TRUSTED_PROXY_HOPS to the number of those
 * proxies: the address is then the entry that many places from the right,
 * the one the outermost of them saw, and X-Real-IP is ignored.
 *
 * A server that clients reach directly, with no proxy, cannot tell a real
 * address from a claimed one; see the README ("Abuse limits").
 */
export function clientIp(
  request: Request,
  trustedProxyHops: number | null = getConfig().trustedProxyHops,
): string | null {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",") ?? [];
  const candidates = trustedProxyHops
    ? [forwarded[Math.max(0, forwarded.length - trustedProxyHops)]]
    : [forwarded[0], request.headers.get("x-real-ip")];
  for (const candidate of candidates) {
    const ip = candidate?.trim();
    if (ip && isIP(ip) !== 0) return ip;
  }
  return null;
}

/** What the consent record keeps about where a request came from (the service hashes the address). */
export function requestContext(request: Request): { ip: string | null; userAgent: string | null } {
  return { ip: clientIp(request), userAgent: request.headers.get("user-agent") };
}

/**
 * True for a request a browser sent from a page on another site, such as a
 * form elsewhere that posts to ours. Only an explicit sign counts: the
 * browser's Sec-Fetch-Site "cross-site", or an Origin whose host is neither
 * this request's host nor the site's public address. A missing header or
 * Origin "null" (sent by our own pages that use Referrer-Policy: no-referrer)
 * is not one, so scripts and old browsers are not turned away here; the rate
 * limits deal with those.
 */
export function isCrossSite(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null" || !URL.canParse(origin)) return false;
  const host = new URL(origin).host;
  const ours = [new URL(request.url).host, request.headers.get("host")];
  const siteUrl = getConfig().siteUrl;
  if (URL.canParse(siteUrl)) ours.push(new URL(siteUrl).host);
  return !ours.includes(host);
}

function mediaType(request: Request): string {
  return (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
}

/**
 * How the client expects to be answered. An HTML form post (the path that
 * works without JavaScript) gets a redirect to a page; everything else is
 * treated as an API client and gets JSON.
 */
export function requestFormat(request: Request): "json" | "form" {
  const type = mediaType(request);
  return type === FORM_TYPE || type === MULTIPART_TYPE ? "form" : "json";
}

export type RequestBody =
  | { ok: true; fields: Record<string, unknown> }
  /** 413: larger than the cap. 415: a content type we do not read. 400: could not be parsed. */
  | { ok: false; status: 400 | 413 | 415 };

/** Reads the body, stopping as soon as it grows past the cap. Returns null when it does. */
async function readCapped(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  // An honest client says how much it is sending; refuse before reading any of it.
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  if (!request.body) return new Uint8Array();

  // The declared length can be missing or wrong, so the real size is counted too.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * The body exactly as sent, for callers that must check a signature over the
 * raw bytes (webhooks). Null when it is larger than `maxBytes`.
 */
export async function readRawBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  const bytes = await readCapped(request, maxBytes);
  return bytes ? Buffer.from(bytes) : null;
}

/** Text fields only (uploads are ignored). When a name is repeated, the first value counts. */
function textFields(entries: Iterable<[string, FormDataEntryValue]>): Record<string, unknown> {
  const fields = new Map<string, string>();
  for (const [name, value] of entries) {
    if (typeof value === "string" && !fields.has(name)) fields.set(name, value);
  }
  return Object.fromEntries(fields);
}

/**
 * Parses a JSON object, a URL-encoded form or a multipart form into the same
 * shape, so handlers do not care which one the client sent.
 */
export async function readBody(request: Request): Promise<RequestBody> {
  const type = mediaType(request);
  if (type !== JSON_TYPE && type !== FORM_TYPE && type !== MULTIPART_TYPE) {
    return { ok: false, status: 415 };
  }

  const bytes = await readCapped(request, MAX_BODY_BYTES);
  if (!bytes) return { ok: false, status: 413 };

  try {
    if (type === JSON_TYPE) {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { ok: false, status: 400 };
      }
      return { ok: true, fields: parsed as Record<string, unknown> };
    }
    if (type === MULTIPART_TYPE) {
      // The platform's own multipart parser, fed the bytes we already capped.
      const form = await new Response(bytes, {
        headers: { "Content-Type": request.headers.get("content-type") ?? "" },
      }).formData();
      return { ok: true, fields: textFields(form.entries()) };
    }
    return { ok: true, fields: textFields(new URLSearchParams(new TextDecoder().decode(bytes))) };
  } catch {
    return { ok: false, status: 400 };
  }
}

/** For handlers where an unreadable body simply means "no fields": the missing token then makes the request invalid. */
export async function readFields(request: Request): Promise<Record<string, unknown>> {
  const body = await readBody(request);
  return body.ok ? body.fields : {};
}

/** A token that may be put back into a redirect: a string no longer than a real token can be. */
export function reusableToken(value: unknown): string | null {
  return typeof value === "string" && value !== "" && value.length <= MAX_TOKEN_LENGTH ? value : null;
}

/** Nothing the API returns may be stored by a browser or a proxy: responses are personal or change state. */
const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export function text(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE, ...headers },
  });
}

type Page = (typeof ROUTES)[keyof typeof ROUTES];

/**
 * Sends the browser to one of our own pages after a form post. 303 makes it
 * fetch the page with GET, so reloading the result never re-submits the form.
 *
 * The target is always a ROUTES constant plus a query string encoded here, and
 * it is relative, so it stays on whatever origin the visitor is using. No part
 * of a request can choose where a redirect goes.
 */
export function redirectTo(page: Page, query: Record<string, string> = {}): Response {
  const search = new URLSearchParams(query).toString();
  return new Response(null, {
    status: 303,
    headers: { Location: search ? `${page}?${search}` : page, ...NO_STORE },
  });
}

/**
 * Where our own forms send the browser after an opt-out. The link goes along
 * while we still hold a record, so the page can offer "Delete my data as
 * well"; once nothing is held there is nothing left to offer.
 */
export function redirectAfterUnsubscribe(token: unknown, recordKept: boolean): Response {
  const reusable = recordKept ? reusableToken(token) : null;
  return redirectTo(
    ROUTES.unsubscribe,
    reusable ? { state: "unsubscribed", token: reusable } : { state: "unsubscribed" },
  );
}

export type HandlerFailure = "unavailable" | "server_error";

/**
 * Runs a handler so that nothing it throws reaches the framework. A deployment
 * that is not set up yet becomes "unavailable"; anything else is logged
 * (without personal data) and becomes "server_error". The caller decides what
 * those look like for its kind of client.
 */
export async function guarded(
  scope: string,
  handle: () => Promise<Response>,
  onFailure: (failure: HandlerFailure) => Response,
): Promise<Response> {
  try {
    return await handle();
  } catch (error) {
    if (isNotConfiguredError(error)) {
      console.error(`[${scope}] not configured: ${error.message}`);
      return onFailure("unavailable");
    }
    logUnexpected(scope, error);
    return onFailure("server_error");
  }
}
