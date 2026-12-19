import { getConfig } from "@/lib/config";
import { guarded, json, readRawBody, text } from "@/lib/http";
import { verifySvixSignature } from "@/lib/newsletter/svix";
import { getWaitlistService } from "@/lib/waitlist/service";

/**
 * beehiiv's subscription webhooks, delivered through Svix (paid beehiiv plans).
 * Subscribe the endpoint to "subscription.deleted", which beehiiv sends when
 * somebody unsubscribes through beehiiv's own links; we then switch their
 * newsletter off here too (see src/lib/newsletter/sync.ts).
 *
 * Does not exist unless the beehiiv connection and BEEHIIV_WEBHOOK_SECRET are
 * set. Nothing in the body is read before its signature has been checked
 * over the raw bytes, and a delivery is applied once, however often it comes.
 */

/** beehiiv's subscription events are a few kilobytes; this leaves room for custom fields. */
const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  const secret = getConfig().beehiiv?.webhookSecret ?? null;
  if (!secret) return text("Not found.\n", 404);

  return guarded(
    "api/webhooks/beehiiv",
    async () => {
      const body = await readRawBody(request, MAX_BODY_BYTES);
      if (!body) return text("Payload too large.\n", 413);

      const verified = verifySvixSignature({
        secret,
        headers: {
          id: request.headers.get("svix-id"),
          timestamp: request.headers.get("svix-timestamp"),
          signature: request.headers.get("svix-signature"),
        },
        body,
        now: new Date(),
      });
      if (!verified.ok) {
        console.error(`[api/webhooks/beehiiv] refused a delivery: ${verified.reason}`);
        return text("Invalid signature.\n", verified.reason === "bad_signature" ? 401 : 400);
      }

      let payload: unknown;
      try {
        payload = JSON.parse(body.toString("utf8"));
      } catch {
        // Signed by beehiiv but unreadable: retrying will not help, so it is acknowledged.
        console.error("[api/webhooks/beehiiv] a signed delivery was not JSON.");
        return json({ ok: true, outcome: "unreadable" });
      }

      const service = await getWaitlistService();
      if (!service.newsletter) return text("Not found.\n", 404);
      const outcome = await service.newsletter.handleWebhook(verified.id, payload);
      return json({ ok: true, outcome });
    },
    // A failure is answered with an error so Svix delivers the event again later.
    (failure) => text("The webhook could not be processed.\n", failure === "unavailable" ? 503 : 500),
  );
}
