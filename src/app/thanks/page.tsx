import type { Metadata } from "next";
import {
  firstValue,
  FlowCard,
  FlowFailure,
  HomeAction,
  type FlowQuery,
  type FlowSearchParams,
} from "@/components/flows/flow";
import { PageShell } from "@/components/primitives";
import { operator, retention } from "@/content/legal";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: "Thanks",
  robots: { index: false, follow: false },
};

// Rendered whole for each request, so it works without JavaScript: see src/components/flows/flow.tsx.
export const instant = false;

/**
 * Where the sign-up form lands when it was posted without JavaScript: the API
 * redirects here with `status` (it worked) or `error` (it did not). With
 * JavaScript the card on the home page shows the same outcomes in place.
 */
export default async function ThanksPage({ searchParams }: { searchParams: FlowSearchParams }) {
  const query = await searchParams;
  return (
    <PageShell>
      <ThanksCard query={query} />
    </PageShell>
  );
}

function ThanksCard({ query }: { query: FlowQuery }) {
  const status = firstValue(query.status);
  const error = firstValue(query.error);

  switch (status) {
    case "confirmation_sent":
      // The same words for every address, so the page never says whether an
      // address was already known, and true for all of them: someone already
      // on the list gets a reminder instead of a link, and stays on the list.
      return (
        <FlowCard title="Check your inbox.">
          <p>
            If that address can receive mail, isn&apos;t on the list yet and hasn&apos;t
            unsubscribed, a link to confirm it is on its way. The link works for{" "}
            {retention.confirmationLinkDays} days.
          </p>
          <p>Nothing changes until you confirm.</p>
          <p className="hint">
            If you unsubscribed before, the form doesn&apos;t email you: to come back, ask for a
            link on the <a href={ROUTES.preferences}>Email preferences</a> page.
          </p>
          <p className="hint">If the email doesn&apos;t arrive, check your spam folder.</p>
          <HomeAction />
        </FlowCard>
      );
    case "joined":
      return (
        <FlowCard title="You're on the casting list.">
          <p>
            Your address is on the {operator.brandName} casting list. We&apos;ll email you when
            we&apos;re looking for people to be in a video.
          </p>
          <HomeAction />
        </FlowCard>
      );
  }

  switch (error) {
    case "invalid":
      return (
        <FlowCard title="That didn't go through.">
          <p>
            Please check your email address, tick the box to confirm that you&apos;re{" "}
            {operator.minimumAge} or older and agree to the Terms, and try again.
          </p>
          <HomeAction label="Try again" variant="primary" />
        </FlowCard>
      );
    case "rate_limited":
      return (
        <FlowCard title="Too many attempts.">
          <p>Please try again in an hour.</p>
          <HomeAction />
        </FlowCard>
      );
    case "email_failed":
      return (
        <FlowCard title="We couldn't send the confirmation email.">
          <p>Your request is saved, but the email didn&apos;t go out. Please try again in a minute.</p>
          <HomeAction label="Try again" variant="primary" />
        </FlowCard>
      );
    case "unavailable":
      return (
        <FlowCard title="Sign-ups are paused.">
          <p>The casting list isn&apos;t taking sign-ups on this site right now. Please come back later.</p>
          <HomeAction />
        </FlowCard>
      );
    case "server_error":
      return <FlowFailure />;
  }

  // Opened directly, or with a value this page does not know.
  return (
    <FlowCard title="Sign up for casting">
      <p>The sign-up form is on the home page.</p>
      <HomeAction label="Go to the home page" variant="primary" />
    </FlowCard>
  );
}
