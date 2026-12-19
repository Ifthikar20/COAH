import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { getConfig } from "@/lib/config";
import { guarded, json, text } from "@/lib/http";
import { getWaitlistService } from "@/lib/waitlist/service";

/** The same digest length whatever was sent, so the comparison takes the same time. */
const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * The scheduled clean-up: deletes sign-ups that were never confirmed once
 * their retention period is over, and old request counts. The Privacy Policy
 * promises both, and a quiet site may see no other request that would run it.
 *
 * Called by a scheduler with `Authorization: Bearer <CRON_SECRET>`. On Vercel
 * the cron job in vercel.json does this daily and sends the header itself
 * once CRON_SECRET is set. Without CRON_SECRET the route does not exist.
 */
async function handle(request: Request): Promise<Response> {
  // Route handlers answering GET are prerendered at build time unless they wait for a real request.
  await connection();
  return guarded(
    "api/cron/purge",
    async () => {
      const { cronSecret } = getConfig();
      if (!cronSecret) return text("Not found.\n", 404);
      const presented = request.headers.get("authorization") ?? "";
      if (!timingSafeEqual(digest(presented), digest(`Bearer ${cronSecret}`))) {
        return text("Unauthorized.\n", 401);
      }

      const service = await getWaitlistService();
      return json(await service.purgeStale());
    },
    (failure) =>
      failure === "unavailable"
        ? text("The clean-up is unavailable: this deployment is not fully configured.\n", 503)
        : text("The clean-up failed.\n", 500),
  );
}

export const GET = handle;
export const POST = handle;
