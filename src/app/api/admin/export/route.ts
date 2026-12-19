import { connection } from "next/server";
import { ADMIN_AUTH_CHALLENGE, basicAuthPassword, passwordMatches } from "@/lib/admin-auth";
import { getConfig } from "@/lib/config";
import { clientIp, guarded, text } from "@/lib/http";
import { getWaitlistService, toCsv } from "@/lib/waitlist/service";

const unauthorized = (): Response =>
  text("Authentication required.\n", 401, { "WWW-Authenticate": ADMIN_AUTH_CHALLENGE });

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
      const { adminPassword } = getConfig();
      // With no password set the export does not exist, rather than being open.
      if (!adminPassword) return text("Not found.\n", 404);

      const presented = basicAuthPassword(request.headers.get("authorization"));
      if (presented === null) return unauthorized();

      // Count the attempt before looking at the password, and forgive it when
      // the password is right: guesses arriving together all get counted, and
      // once the allowance is used up even the right password is refused.
      const service = await getWaitlistService();
      const ip = clientIp(request);
      const attempt = await service.countAdminLoginAttempt(ip);
      if (!attempt.allowed) {
        return text("Too many attempts. Try again later.\n", 429, {
          "Retry-After": String(attempt.retryAfterSeconds),
        });
      }
      if (!passwordMatches(presented, adminPassword)) return unauthorized();
      await service.forgiveAdminLoginAttempt(ip);

      const include = new URL(request.url).searchParams.get("include") === "all" ? "all" : "active";
      const csv = toCsv(await service.listSubscribers({ include }));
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
