import "server-only";
import { io } from "next/cache";
import { isNotConfiguredError } from "@/lib/errors";
import { logUnexpected } from "@/lib/log";
import { getWaitlistService, type WaitlistService } from "@/lib/waitlist/service";

/**
 * Reads from the waitlist service for a page. A page must stay calm when the
 * deployment is not set up yet or the database is down, so a failure is logged
 * (without personal data) and comes back as `null`; the page then shows its
 * error card instead of crashing.
 *
 * Only for reads. Everything that changes a subscriber goes through the API.
 */
export async function readFromService<T extends object>(
  scope: string,
  read: (service: WaitlistService) => T | Promise<T>,
): Promise<T | null> {
  // The service reads the clock (a link can expire) and the database. Next.js
  // may render a page ahead of the visit, and nothing from here on may be part
  // of such a prerender. Outside the try block, so that the way a prerender
  // stops here is never mistaken for a failure of the service.
  await io();

  try {
    return await read(await getWaitlistService());
  } catch (error) {
    if (isNotConfiguredError(error)) {
      console.error(`[${scope}] not configured: ${error.message}`);
    } else {
      logUnexpected(scope, error);
    }
    return null;
  }
}
