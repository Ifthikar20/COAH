import {
  guarded,
  readFields,
  redirectAfterUnsubscribe,
  redirectTo,
  requestContext,
  reusableToken,
} from "@/lib/http";
import { FIELD, ROUTES } from "@/lib/waitlist/contract";
import { isChecked } from "@/lib/waitlist/request";
import { getWaitlistService } from "@/lib/waitlist/service";

/** The form on the preferences page: two checkboxes, saved for the person the emailed link belongs to. */
export async function POST(request: Request): Promise<Response> {
  return guarded(
    "api/preferences",
    async () => {
      const fields = await readFields(request);
      const preferences = {
        waitlist: isChecked(fields.waitlist),
        newsletter: isChecked(fields.newsletter),
      };
      const version = fields[FIELD.consentVersion];

      const service = await getWaitlistService();
      // A box switched on is a consent to the wording next to it, so the
      // service also checks that the page showed the wording it records.
      const result = await service.updatePreferences(fields.token, preferences, {
        ...requestContext(request),
        termsAccepted: isChecked(fields[FIELD.terms]),
        consentVersion: typeof version === "string" ? version : null,
      });

      // Back to the preferences page with the link still in the URL, so the
      // person can keep editing (or, for "stale", read the new wording first).
      // Unticking everything is an unsubscribe.
      const token = reusableToken(fields.token);
      if (
        (result.state === "saved" || result.state === "terms_required" || result.state === "stale") &&
        token
      ) {
        return redirectTo(ROUTES.preferences, { token, state: result.state });
      }
      if (result.state === "unsubscribed") {
        return redirectAfterUnsubscribe(fields.token, result.recordKept);
      }
      return redirectTo(ROUTES.preferences, { state: "invalid" });
    },
    (state) => redirectTo(ROUTES.preferences, { state }),
  );
}
