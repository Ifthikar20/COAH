import { guarded, readFields, redirectTo } from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";
import { getWaitlistService } from "@/lib/waitlist/service";

/**
 * The button on the confirmation page. Confirming is a POST on purpose: mail
 * scanners and link previews open the links in an email, and merely opening a
 * link must never put someone on the list.
 */
export async function POST(request: Request): Promise<Response> {
  return guarded(
    "api/confirm",
    async () => {
      const fields = await readFields(request);
      const service = await getWaitlistService();
      const { state } = await service.confirm(fields.token);
      return redirectTo(ROUTES.confirm, { state });
    },
    (state) => redirectTo(ROUTES.confirm, { state }),
  );
}
