import { connection } from "next/server";
import { checkAdminAccess } from "@/lib/admin-access";
import { renderOverviewPage } from "@/lib/admin-overview";
import { getConfig } from "@/lib/config";
import { guarded, text } from "@/lib/http";

/** On every answer, including the password prompt: this address is nobody's business but the owner's. */
function privately(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * The owner's overview: how many people are on the list and whether the
 * deployment is set up, behind the same password as the CSV export. A route
 * handler rather than a page, so it shares nothing with the public site: no
 * layout, no scripts, no caching.
 */
export async function GET(request: Request): Promise<Response> {
  // GET handlers are prerendered at build time unless they wait for a real request.
  await connection();

  const response = await guarded(
    "admin",
    async () => {
      const access = await checkAdminAccess(request);
      if (!access.granted) return access.response;

      const config = getConfig();
      const html = renderOverviewPage({
        counts: await access.service.getOverview(),
        asOf: new Date(),
        mode: access.service.mode,
        signupBlocker: access.service.signupBlocker,
        emailProviderConfigured: config.email !== null,
        databaseConfigured: config.databaseUrl !== null,
        beehiiv: access.service.newsletter ? await access.service.newsletter.overview() : null,
      });
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    },
    (failure) =>
      failure === "unavailable"
        ? text("The overview is unavailable: this deployment is not fully configured.\n", 503)
        : text("The overview failed.\n", 500),
  );
  return privately(response);
}
