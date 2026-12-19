import type { Metadata } from "next";
import {
  ACTIONS,
  firstValue,
  FlowCard,
  FlowFailure,
  HomeAction,
  tokenFrom,
  type FlowQuery,
  type FlowSearchParams,
} from "@/components/flows/flow";
import { readFromService } from "@/components/flows/service";
import { Button, PageShell } from "@/components/primitives";
import { operator, retention } from "@/content/legal";

export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false },
};

// Rendered whole for each request, so it works without JavaScript: see src/components/flows/flow.tsx.
export const instant = false;

type ConfirmView =
  /** The link is good: ask for the button press that does the confirming. */
  | { state: "ask"; token: string; emailMasked: string; newsletter: boolean }
  | { state: "confirmed" | "already_confirmed" | "expired" | "invalid" | "failed" };

/**
 * Opening this page changes nothing, whoever or whatever opens it. A `token`
 * (the link in the confirmation email) is only looked at; `state` is the
 * API's answer after the button on this page was pressed.
 */
async function resolveView(query: FlowQuery): Promise<ConfirmView> {
  const state = firstValue(query.state);
  switch (state) {
    case "confirmed":
    case "already_confirmed":
    case "expired":
    case "invalid":
      return { state };
    case "unavailable":
    case "server_error":
      return { state: "failed" };
  }

  const token = tokenFrom(query);
  if (!token) return { state: "invalid" };

  const inspection = await readFromService("confirm", (service) =>
    service.inspectConfirmToken(token),
  );
  if (!inspection) return { state: "failed" };
  if (inspection.state !== "valid") return { state: inspection.state };
  return {
    state: "ask",
    token,
    emailMasked: inspection.emailMasked,
    newsletter: inspection.newsletter,
  };
}

export default async function ConfirmPage({ searchParams }: { searchParams: FlowSearchParams }) {
  const view = await resolveView(await searchParams);
  return (
    <PageShell>
      <ConfirmCard view={view} />
    </PageShell>
  );
}

function ConfirmCard({ view }: { view: ConfirmView }) {
  switch (view.state) {
    case "ask":
      return (
        <FlowCard title="Confirm your email">
          <p>
            Please confirm that <strong>{view.emailMasked}</strong> should be on the{" "}
            {operator.brandName} casting list
            {view.newsletter ? " and receive the newsletter when it starts" : ""}.
          </p>
          <form method="post" action={ACTIONS.confirm}>
            <input type="hidden" name="token" value={view.token} />
            <Button type="submit">Confirm my email</Button>
          </form>
          <p className="hint">
            If you didn&apos;t ask for this, just close this page. Nothing will be sent to you.
          </p>
        </FlowCard>
      );
    case "confirmed":
      return (
        <FlowCard title="You're on the casting list.">
          <p>We&apos;ll email you when we&apos;re looking for people to be in a video.</p>
          {/* Worded to be true for everyone who lands here: the receipt goes to people who
              just joined, not to someone who only confirmed a change to what they receive. */}
          <p>
            If you&apos;ve just signed up, a receipt is on its way. It has links to change your
            choices or delete your data at any time, and so does every email we send.
          </p>
          <HomeAction />
        </FlowCard>
      );
    case "already_confirmed":
      return (
        <FlowCard title="You're already confirmed.">
          <p>This link has done its job. There is nothing more to do.</p>
          <HomeAction />
        </FlowCard>
      );
    case "expired":
      return (
        <FlowCard title="This link has expired.">
          <p>
            Confirmation links work for {retention.confirmationLinkDays} days. Sign up again on the
            home page and we&apos;ll send you a new one.
          </p>
          <HomeAction label="Sign up again" variant="primary" />
        </FlowCard>
      );
    case "invalid":
      return (
        <FlowCard title="This link isn't valid.">
          <p>
            It may be incomplete or no longer in use. You can sign up for casting on the home page.
          </p>
          <HomeAction label="Go to the home page" variant="primary" />
        </FlowCard>
      );
    case "failed":
      return <FlowFailure />;
  }
}
