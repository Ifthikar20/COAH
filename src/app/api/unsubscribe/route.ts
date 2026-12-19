import { connection } from "next/server";
import { guarded, readFields, redirectTo, reusableToken, text } from "@/lib/http";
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
 * Two callers post here:
 *
 * - Mail providers, for the one-click unsubscribe advertised in the
 *   List-Unsubscribe headers (RFC 8058). The token is in the URL, the body is
 *   `List-Unsubscribe=One-Click`, and the answer is a plain status with no
 *   redirect and no cookies, because nobody is looking at it.
 * - Our own unsubscribe page, with the token as a form field. It is answered
 *   with a redirect back to that page.
 */
export async function POST(request: Request): Promise<Response> {
  let oneClick = false;

  return guarded(
    "api/unsubscribe",
    async () => {
      const fields = await readFields(request);
      oneClick = fields["List-Unsubscribe"] === "One-Click";

      const service = await getWaitlistService();
      if (oneClick) {
        const token = new URL(request.url).searchParams.get("token");
        const { state } = await service.unsubscribeAll(token, "one_click");
        return state === "unsubscribed"
          ? text("You have been unsubscribed.\n")
          : text("This unsubscribe link is not valid.\n", 400);
      }

      const { state } = await service.unsubscribeAll(fields.token, "link");
      return redirectTo(ROUTES.unsubscribe, { state });
    },
    (failure) =>
      oneClick
        ? text("Unsubscribing failed. Please try again.\n", failure === "unavailable" ? 503 : 500)
        : redirectTo(ROUTES.unsubscribe, { state: failure }),
  );
}
