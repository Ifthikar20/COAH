import { connection } from "next/server";
import { checkAdminAccess } from "@/lib/admin-access";
import { guarded, text } from "@/lib/http";
import { toCsv } from "@/lib/waitlist/service";

/**
 * The owner's CSV export, behind HTTP Basic auth with the ADMIN_PASSWORD.
 * `?include=all` adds pending and unsubscribed records; by default only people
 * who are actually on the list are exported.
 */
export async function GET(request: Request): Promise<Response> {
  // GET handlers are prerendered at build time unless they wait for a real request.
  await connection();

  return guarded(
    "api/admin/export",
    async () => {
      const access = await checkAdminAccess(request);
      if (!access.granted) return access.response;

      const include = new URL(request.url).searchParams.get("include") === "all" ? "all" : "active";
      const csv = toCsv(await access.service.listSubscribers({ include }));
      const date = new Date().toISOString().slice(0, 10);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="coah-waitlist-${date}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    },
    (failure) =>
      failure === "unavailable"
        ? text("The export is unavailable: this deployment is not fully configured.\n", 503)
        : text("The export failed.\n", 500),
  );
}
