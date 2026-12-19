import { checkAdminAccess } from "@/lib/admin-access";
import { renderSyncResultPage } from "@/lib/admin-overview";
import { guarded, json, requestFormat, text } from "@/lib/http";

/** On every answer, including the password prompt. */
function privately(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * "Sync now" for the beehiiv connection, behind the same password as the
 * overview and the export: sends queued changes, queues people whose beehiiv
 * state does not match the audience rule, and checks a small batch of
 * subscribers for unsubscribes made in beehiiv (for plans without webhooks).
 *
 * The button on /admin posts a form and gets a small page back. Anything else
 * (a scheduled job running curl, say) gets the same summary as JSON. Neither
 * ever contains an email address.
 */
export async function POST(request: Request): Promise<Response> {
  const response = await guarded(
    "api/admin/sync",
    async () => {
      const access = await checkAdminAccess(request);
      if (!access.granted) return access.response;

      // A browser that has the password cached would also send it with a form
      // posted from another site. Syncing changes nothing a visitor chose, but
      // there is no reason to let another site trigger it.
      if (request.headers.get("sec-fetch-site") === "cross-site") return text("Forbidden.\n", 403);

      const fromBrowserForm = requestFormat(request) === "form";
      const sync = access.service.newsletter;
      const result = sync ? await sync.runSync() : null;

      if (fromBrowserForm) {
        return new Response(renderSyncResultPage(result, new Date()), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }
      return result ? json(result) : json({ ok: false, error: "not_connected" }, 409);
    },
    (failure) =>
      failure === "unavailable"
        ? text("The sync is unavailable: this deployment is not fully configured.\n", 503)
        : text("The sync failed.\n", 500),
  );
  return privately(response);
}
