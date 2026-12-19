import { connection } from "next/server";
import {
  guarded,
  readFields,
  redirectAfterUnsubscribe,
  redirectTo,
  requestContext,
  reusableToken,
  text,
} from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";
import { getWaitlistService } from "@/lib/waitlist/service";

/**
 * A GET only ever leads to the unsubscribe page, where the person presses a
 * button. Mail scanners and link previews follow links, and following one must
 * not unsubscribe anybody.
 */
export async function GET(request: Request): Promise<Response> {
  // GET handlers are prerendered at build time unless they wait for a real request.
  await connection();
  const token = reusableToken(new URL(request.url).searchParams.get("token"));
  return redirectTo(ROUTES.unsubscribe, token ? { token } : { state: "invalid" });
}

/**
 * Two callers post here, told apart by where the token is:
 *
 * - In the URL: a mail provider acting on the List-Unsubscribe headers of one
 *   of our emails (one-click unsubscribe, RFC 8058). The body should be
 *   `List-Unsubscribe=One-Click`, but the opt-out is honoured whatever the body
 *   says, or if it is missing: when in doubt, stop emailing. The answer is a
 *   plain status and never a redirect, because providers do not follow
 *   redirects and nobody is looking at the page.
 * - In the body: the form on our own unsubscribe page. It is answered with a
 *   redirect back to that page.
 */
export async function POST(request: Request): Promise<Response> {
  const urlToken = new URL(request.url).searchParams.get("token");
  // Known before the body is read, so a failure while reading it is still
  // answered the way a mail provider needs.
  let oneClick = urlToken !== null;

  return guarded(
    "api/unsubscribe",
    async () => {
      const fields = await readFields(request);
      // A provider's request that somehow lost its token is still a provider's
      // request: it gets a plain error, not a redirect to a page.
      oneClick ||= fields["List-Unsubscribe"] === "One-Click";

      const service = await getWaitlistService();
      if (oneClick) {
        const { state } = await service.unsubscribeAll(urlToken, "one_click", requestContext(request));
        return state === "unsubscribed"
          ? text("You have been unsubscribed.\n")
          : text("This unsubscribe link is not valid.\n", 400);
      }

      const result = await service.unsubscribeAll(fields.token, "link", requestContext(request));
      return result.state === "unsubscribed"
        ? redirectAfterUnsubscribe(fields.token, result.recordKept)
        : redirectTo(ROUTES.unsubscribe, { state: "invalid" });
    },
    (failure) =>
      oneClick
        ? text("Unsubscribing failed. Please try again.\n", failure === "unavailable" ? 503 : 500)
        : redirectTo(ROUTES.unsubscribe, { state: failure }),
  );
}
