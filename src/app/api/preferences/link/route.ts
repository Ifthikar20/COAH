import { clientIp, guarded, readFields, redirectTo } from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";
import { getWaitlistService } from "@/lib/waitlist/service";

/**
 * "Email me my link": for people who want to change their preferences or
 * delete their data but no longer have an email from us. The answer is the
 * same for every address, valid or not, known or not.
 */
export async function POST(request: Request): Promise<Response> {
  return guarded(
    "api/preferences/link",
    async () => {
      const fields = await readFields(request);
      const service = await getWaitlistService();
      const result = await service.requestManageLink({
        email: typeof fields.email === "string" ? fields.email : "",
        ip: clientIp(request),
      });
      return redirectTo(ROUTES.preferences, {
        state: result.kind === "rate_limited" ? "rate_limited" : "link_sent",
      });
    },
    (state) => redirectTo(ROUTES.preferences, { state }),
  );
}
