import { NotConfiguredError } from "@/lib/errors";
import { guarded, isCrossSite, json, readBody, redirectTo, requestContext, requestFormat } from "@/lib/http";
import { ROUTES, type WaitlistFailure, type WaitlistSuccess } from "@/lib/waitlist/contract";
import { parseSignup } from "@/lib/waitlist/request";
import { getWaitlistService } from "@/lib/waitlist/service";

const FAILURE_STATUS: Record<WaitlistFailure["error"], number> = {
  invalid: 400,
  rate_limited: 429,
  email_failed: 502,
  unavailable: 503,
  server_error: 500,
};

/**
 * The sign-up form. The script-driven form sends JSON and gets JSON back; a
 * plain HTML form post (no JavaScript) gets a redirect to the result page.
 * Request and response shapes are fixed by src/lib/waitlist/contract.ts.
 */
export async function POST(request: Request): Promise<Response> {
  const format = requestFormat(request);

  const succeed = (status: WaitlistSuccess["status"]): Response => {
    if (format === "form") return redirectTo(ROUTES.thanks, { status });
    return json({ ok: true, status } satisfies WaitlistSuccess);
  };

  const fail = (failure: WaitlistFailure, status = FAILURE_STATUS[failure.error]): Response => {
    if (format === "form") return redirectTo(ROUTES.thanks, { error: failure.error });
    const headers: Record<string, string> =
      failure.error === "rate_limited" ? { "Retry-After": String(failure.retryAfterSeconds) } : {};
    return json(failure, status, headers);
  };

  return guarded(
    "api/waitlist",
    async () => {
      // Another site's page must not be able to sign addresses up through
      // its visitors' browsers.
      if (isCrossSite(request)) return fail({ ok: false, error: "invalid", fields: {} }, 403);

      const body = await readBody(request);
      if (!body.ok) return fail({ ok: false, error: "invalid", fields: {} }, body.status);

      const signup = parseSignup(body.fields);
      if (signup.kind === "invalid") return fail({ ok: false, error: "invalid", fields: signup.fields });

      const service = await getWaitlistService();
      // Closed for everyone alike, bots included, so the answer gives nothing away.
      if (service.signupBlocker) throw new NotConfiguredError(service.signupBlocker);
      if (signup.kind === "bot") {
        // Nothing is stored or sent. The answer is the one a real sign-up gets.
        return succeed(service.mode === "double_opt_in" ? "confirmation_sent" : "joined");
      }

      const result = await service.signup({ ...signup.request, ...requestContext(request) });
      switch (result.kind) {
        case "confirmation_sent":
        case "joined":
          return succeed(result.kind);
        case "rate_limited":
          return fail({
            ok: false,
            error: "rate_limited",
            retryAfterSeconds: result.retryAfterSeconds,
          });
        case "email_failed":
          return fail({ ok: false, error: "email_failed" });
      }
    },
    (error) => fail({ ok: false, error }),
  );
}
