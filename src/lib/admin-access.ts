import "server-only";
import { ADMIN_AUTH_CHALLENGE, basicAuthPassword, passwordMatches } from "@/lib/admin-auth";
import { getConfig } from "@/lib/config";
import { clientIp, text } from "@/lib/http";
import { getWaitlistService, type WaitlistService } from "@/lib/waitlist/service";

export type AdminAccess =
  | { granted: true; service: WaitlistService }
  /** `response` is the complete answer to send: not found, a password prompt, or "slow down". */
  | { granted: false; response: Response };

const unauthorized = (): Response =>
  text("Authentication required.\n", 401, { "WWW-Authenticate": ADMIN_AUTH_CHALLENGE });

/**
 * The one door to everything the owner can see (the overview and the CSV
 * export): HTTP Basic auth with the ADMIN_PASSWORD, with wrong passwords
 * counted per client address.
 */
export async function checkAdminAccess(request: Request): Promise<AdminAccess> {
  const { adminPassword } = getConfig();
  // With no password set the admin pages do not exist, rather than being open.
  if (!adminPassword) return { granted: false, response: text("Not found.\n", 404) };

  const presented = basicAuthPassword(request.headers.get("authorization"));
  if (presented === null) return { granted: false, response: unauthorized() };

  // Count the attempt before looking at the password, and forgive it when
  // the password is right: guesses arriving together all get counted, and
  // once the allowance is used up even the right password is refused.
  const service = await getWaitlistService();
  const ip = clientIp(request);
  const attempt = await service.countAdminLoginAttempt(ip);
  if (!attempt.allowed) {
    return {
      granted: false,
      response: text("Too many attempts. Try again later.\n", 429, {
        "Retry-After": String(attempt.retryAfterSeconds),
      }),
    };
  }
  if (!passwordMatches(presented, adminPassword)) return { granted: false, response: unauthorized() };
  await service.forgiveAdminLoginAttempt(ip);

  return { granted: true, service };
}
