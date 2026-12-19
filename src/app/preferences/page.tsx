import type { Metadata } from "next";
import {
  ContactLine,
  firstValue,
  FlowCard,
  FlowFailure,
  HomeAction,
  tokenFrom,
  type FlowQuery,
  type FlowSearchParams,
} from "@/components/flows/flow";
import { readFromService } from "@/components/flows/service";
import { ButtonLink, PageShell } from "@/components/primitives";
import { ROUTES } from "@/lib/waitlist/contract";
import { ManageForms, RequestLinkForm, type ManageNotice, type Subscription } from "./forms";

export const metadata: Metadata = {
  title: "Email preferences",
  robots: { index: false, follow: false },
};

// Rendered whole for each request, so it works without JavaScript: see src/components/flows/flow.tsx.
export const instant = false;

type PreferencesView =
  /** The link is good: show the choices of the person it belongs to. */
  | { state: "manage"; token: string; subscription: Subscription; notice: ManageNotice | null }
  /** No usable link: offer to email one. `invalidLink` says the visitor came with a link that did not work. */
  | { state: "request"; invalidLink: boolean }
  /** No usable link, and this deployment cannot send email. */
  | { state: "cannot_email" }
  | { state: "link_sent" | "erased" | "rate_limited" | "failed" };

/**
 * Opening this page changes nothing. A `token` (the link in an email) is only
 * looked at; `state` is the API's answer after one of the forms was posted.
 */
async function resolveView(query: FlowQuery): Promise<PreferencesView> {
  const state = firstValue(query.state);
  switch (state) {
    case "erased":
    case "rate_limited":
      return { state };
    case "unavailable":
    case "server_error":
      return { state: "failed" };
  }

  const token = tokenFrom(query);
  if (token) {
    const inspection = await readFromService("preferences", (service) =>
      service.inspectManageToken(token),
    );
    if (!inspection) return { state: "failed" };
    if (inspection.state === "valid") {
      return {
        state: "manage",
        token,
        subscription: inspection,
        notice:
          state === "saved" ||
          state === "erase_unconfirmed" ||
          state === "terms_required" ||
          state === "stale"
            ? state
            : null,
      };
    }
  }

  // From here on the visitor has no usable link, and email is the only way to
  // get one. Where no email can be sent, promising one would be untrue.
  const delivery = await readFromService("preferences", (service) => ({
    canEmail: service.mode === "double_opt_in",
  }));
  if (!delivery) return { state: "failed" };
  if (!delivery.canEmail) return { state: "cannot_email" };

  if (state === "link_sent") return { state };
  return { state: "request", invalidLink: token !== null || state === "invalid" };
}

export default async function PreferencesPage({
  searchParams,
}: {
  searchParams: FlowSearchParams;
}) {
  const view = await resolveView(await searchParams);
  return (
    <PageShell>
      <PreferencesContent view={view} />
    </PageShell>
  );
}

function PreferencesContent({ view }: { view: PreferencesView }) {
  switch (view.state) {
    case "manage":
      return (
        <ManageForms token={view.token} subscription={view.subscription} notice={view.notice} />
      );
    case "request":
      return view.invalidLink ? (
        <FlowCard title="This link isn't valid.">
          <p>
            It may be incomplete, or we may no longer hold the address it was made for. Enter your
            email address: if it is on our list, we&apos;ll email you a new link to manage or
            delete your data.
          </p>
          <RequestLinkForm />
        </FlowCard>
      ) : (
        <FlowCard title="Email preferences">
          <p>
            Enter the email address you signed up with. We&apos;ll email you a link to change what
            you receive, unsubscribe or delete your data.
          </p>
          <RequestLinkForm />
        </FlowCard>
      );
    case "cannot_email":
      return (
        <FlowCard title="Email preferences">
          <p>This site can&apos;t email you a link to your preferences at the moment.</p>
          <ContactLine lead="To change what you receive, unsubscribe or delete your data, write to" />
          <HomeAction />
        </FlowCard>
      );
    case "link_sent":
      // The same words whether or not the address is known: the page must not
      // tell a stranger who is on the list.
      return (
        <FlowCard title="Check your inbox.">
          <p>If that address is on our list, we&apos;ve emailed a link to manage it.</p>
          <p className="hint">
            If nothing arrives, check your spam folder. The links in earlier emails from us keep
            working too.
          </p>
          <HomeAction />
        </FlowCard>
      );
    case "erased":
      return (
        <FlowCard title="Your data has been deleted.">
          <p>We&apos;ve removed your email address and its history from our records.</p>
          <p className="hint">
            Emails we already sent you may remain in our email provider&apos;s delivery logs for a
            limited time. See our <a href={ROUTES.privacy}>Privacy Policy</a>.
          </p>
          <HomeAction />
        </FlowCard>
      );
    case "rate_limited":
      return (
        <FlowCard title="Too many requests.">
          <p>Please try again in an hour.</p>
          <div className="actions">
            <ButtonLink href={ROUTES.preferences} variant="secondary">
              Back to Email preferences
            </ButtonLink>
          </div>
        </FlowCard>
      );
    case "failed":
      return <FlowFailure />;
  }
}
