import type { Metadata } from "next";
import {
  ACTIONS,
  firstValue,
  FlowCard,
  FlowFailure,
  SecondaryAction,
  tokenFrom,
  tokenHref,
  type FlowQuery,
  type FlowSearchParams,
} from "@/components/flows/flow";
import { readFromService } from "@/components/flows/service";
import { Button, ButtonLink, PageShell } from "@/components/primitives";
import { operator } from "@/content/legal";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

// Rendered whole for each request, so it works without JavaScript: see src/components/flows/flow.tsx.
export const instant = false;

type UnsubscribeView =
  /** The link is good: ask for the button press that does the unsubscribing. */
  | { state: "ask"; token: string; emailMasked: string; confirmed: boolean }
  /** `token` is set when the page can also offer the way to delete the record. */
  | { state: "unsubscribed"; token: string | null }
  | { state: "invalid" | "failed" };

/**
 * Opening this page changes nothing, whoever or whatever opens it. A `token`
 * (the unsubscribe link in an email) is only looked at; `state` is the API's
 * answer after the button on this page or on the preferences page was pressed.
 */
async function resolveView(query: FlowQuery): Promise<UnsubscribeView> {
  const state = firstValue(query.state);
  if (state === "unavailable" || state === "server_error") return { state: "failed" };

  const token = tokenFrom(query);
  const inspection = token
    ? await readFromService("unsubscribe", (service) => service.inspectManageToken(token))
    : null;

  // A link we can check decides what is shown: the page then describes the
  // record as it is now. Opening the link again after unsubscribing shows that
  // it worked, instead of a question that would suggest it had not.
  if (token && inspection?.state === "valid") {
    return inspection.status === "unsubscribed"
      ? { state: "unsubscribed", token }
      : {
          state: "ask",
          token,
          emailMasked: inspection.emailMasked,
          // "pending" is a sign-up nobody confirmed: the person may never have asked for it.
          confirmed: inspection.status === "active",
        };
  }

  // The API's word that the unsubscribe happened stands without a link.
  if (state === "unsubscribed") return { state: "unsubscribed", token: null };
  // A link was given, and it could not be checked because of a fault on our side.
  if (token && !inspection && state !== "invalid") return { state: "failed" };
  return { state: "invalid" };
}

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: FlowSearchParams;
}) {
  const view = await resolveView(await searchParams);
  return (
    <PageShell>
      <UnsubscribeCard view={view} />
    </PageShell>
  );
}

function UnsubscribeCard({ view }: { view: UnsubscribeView }) {
  switch (view.state) {
    case "ask":
      return (
        <FlowCard title="Unsubscribe?">
          {view.confirmed ? (
            <p>
              This stops all {operator.brandName} emails to <strong>{view.emailMasked}</strong>.
            </p>
          ) : (
            <p>
              <strong>{view.emailMasked}</strong> hasn&apos;t been confirmed, so it isn&apos;t on
              our list. Unsubscribing cancels the sign-up and stops all {operator.brandName} emails
              to it.
            </p>
          )}
          <div className="actions">
            <form method="post" action={ACTIONS.unsubscribe}>
              <input type="hidden" name="token" value={view.token} />
              <Button type="submit">Unsubscribe from all emails</Button>
            </form>
            <ButtonLink href={tokenHref(ROUTES.preferences, view.token)} variant="secondary">
              Change what you receive instead
            </ButtonLink>
          </div>
        </FlowCard>
      );
    case "unsubscribed":
      return (
        <FlowCard title="You're unsubscribed.">
          {view.token ? (
            <p>
              We won&apos;t email you again, unless you ask for a link to your email preferences.
              The sign-up form won&apos;t email you either: to come back, use the Email preferences
              page.
            </p>
          ) : (
            // Nothing is held any more, not even a do-not-email entry (see the Privacy Policy).
            <p>
              We hold nothing about this address any more, and we won&apos;t email it. Because we
              keep no record of it at all, it would get a confirmation email only if someone
              entered it in the sign-up form again.
            </p>
          )}
          {view.token ? (
            <SecondaryAction href={tokenHref(ROUTES.preferences, view.token, "delete")}>
              Delete my data as well
            </SecondaryAction>
          ) : null}
        </FlowCard>
      );
    case "invalid":
      return (
        <FlowCard title="This link isn't valid.">
          <p>
            It may be incomplete, or we may no longer hold the address it was made for. To check,
            ask for a new link on the Email preferences page: if nothing arrives, you aren&apos;t
            on our list.
          </p>
          <div className="actions">
            <ButtonLink href={ROUTES.preferences}>Go to Email preferences</ButtonLink>
          </div>
        </FlowCard>
      );
    case "failed":
      return <FlowFailure />;
  }
}
