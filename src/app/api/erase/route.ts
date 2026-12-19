import { guarded, readFields, redirectTo, reusableToken } from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";
import { getWaitlistService } from "@/lib/waitlist/service";

/** "Delete my data" on the preferences page. */
export async function POST(request: Request): Promise<Response> {
  return guarded(
    "api/erase",
    async () => {
      const fields = await readFields(request);

      // Erasure cannot be undone, so it needs the extra tick box. Without it,
      // go back to the form (with the link intact) instead of deleting.
      if (fields.confirm !== "yes") {
        const token = reusableToken(fields.token);
        return token
          ? redirectTo(ROUTES.preferences, { token, state: "erase_unconfirmed" })
          : redirectTo(ROUTES.preferences, { state: "invalid" });
      }

      const service = await getWaitlistService();
      const { state } = await service.erase(fields.token);
      return redirectTo(ROUTES.preferences, { state });
    },
    (state) => redirectTo(ROUTES.preferences, { state }),
  );
}
