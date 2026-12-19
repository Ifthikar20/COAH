import {
  guarded,
  readFields,
  redirectAfterUnsubscribe,
  redirectTo,
  reusableToken,
} from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";
import { isChecked } from "@/lib/waitlist/request";
import { getWaitlistService } from "@/lib/waitlist/service";

/** The form on the preferences page: two checkboxes, saved for the person the emailed link belongs to. */
export async function POST(request: Request): Promise<Response> {
  return guarded(
    "api/preferences",
    async () => {
      const fields = await readFields(request);
      const service = await getWaitlistService();
      const result = await service.updatePreferences(fields.token, {
        waitlist: isChecked(fields.waitlist),
        newsletter: isChecked(fields.newsletter),
      });

      // Back to the preferences page with the link still in the URL, so the
      // person can keep editing. Unticking everything is an unsubscribe.
      const token = reusableToken(fields.token);
      if (result.state === "saved" && token) {
        return redirectTo(ROUTES.preferences, { token, state: "saved" });
      }
      if (result.state === "unsubscribed") {
        return redirectAfterUnsubscribe(fields.token, result.recordKept);
      }
      return redirectTo(ROUTES.preferences, { state: "invalid" });
    },
    (state) => redirectTo(ROUTES.preferences, { state }),
  );
}
