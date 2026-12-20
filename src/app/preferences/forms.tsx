import { ACTIONS, FlowCard } from "@/components/flows/flow";
import { Button, Card, Notice } from "@/components/primitives";
import { CONSENT_VERSION, consent, operator } from "@/content/legal";
import { FIELD, LIMITS, ROUTES } from "@/lib/waitlist/contract";
import type { SubscriberStatus } from "@/lib/waitlist/service";

/**
 * The forms of the preferences page. All of them are plain HTML forms that
 * post to the API; the field names are the ones the route handlers read.
 */

/** What the waitlist service says about the person a link belongs to. */
export type Subscription = {
  emailMasked: string;
  status: SubscriberStatus;
  waitlist: boolean;
  newsletter: boolean;
};

/** The API's answer to the form that was just posted, shown above the forms. */
export type ManageNotice = "saved" | "erase_unconfirmed" | "terms_required" | "stale";

const DELETE_SECTION_ID = "delete";

function StatusLine({ subscription }: { subscription: Subscription }) {
  const address = <strong>{subscription.emailMasked}</strong>;
  switch (subscription.status) {
    case "active":
      return <p>These are the choices for {address}.</p>;
    case "unsubscribed":
      return (
        <p>
          {address} is unsubscribed, so we aren&apos;t sending it anything. To start again, tick
          what you want, tick the statement under the choices, and save.
        </p>
      );
    case "pending":
      return (
        <p>
          {address} hasn&apos;t been confirmed yet, so it isn&apos;t on the list. To sign up, tick
          what you want, tick the statement under the choices, and save.
        </p>
      );
  }
}

/** "Label: text", with the label in bold. The wording comes from src/content/legal.ts, under CONSENT_VERSION. */
function Choice({ choice }: { choice: { label: string; text: string } }) {
  return (
    <>
      <strong>{choice.label}:</strong> {choice.text}
    </>
  );
}

/** consent.terms with "Terms" as a link, the way the sign-up card shows it. */
function TermsSentence() {
  const [before, ...rest] = consent.terms.split("Terms");
  return (
    <>
      {before}
      <a href={ROUTES.terms}>Terms</a>
      {rest.join("Terms")}
    </>
  );
}

/** Everything the holder of a valid link can do: change the choices, stop all emails, delete the record. */
export function ManageForms({
  token,
  subscription,
  notice,
}: {
  token: string;
  subscription: Subscription;
  notice: ManageNotice | null;
}) {
  // Only someone on the list has choices in force. Anyone else starts from
  // empty boxes: nothing is ever ticked on a person's behalf.
  const onList = subscription.status === "active";

  return (
    <>
      <FlowCard title="Email preferences">
        {notice === "saved" ? <Notice tone="success">Preferences saved.</Notice> : null}
        {notice === "terms_required" ? (
          <Notice tone="error">
            Nothing was saved. To sign up, tick the box that says you are {operator.minimumAge} or
            older and agree to the Terms, then save again.
          </Notice>
        ) : null}
        {notice === "stale" ? (
          <Notice tone="error">
            Nothing was saved: the wording on this page has changed since you opened it. Please
            check your choices and save again.
          </Notice>
        ) : null}
        {notice === "erase_unconfirmed" ? (
          <Notice tone="error">
            Nothing was deleted. To delete your data, tick “Yes, delete my data” under{" "}
            <a href={`#${DELETE_SECTION_ID}`}>Delete my data</a> first.
          </Notice>
        ) : null}
        <StatusLine subscription={subscription} />

        <form className="flow-choices" method="post" action={ACTIONS.preferences}>
          <input type="hidden" name="token" value={token} />
          {/* The wording version this page shows, so the server records the one that was read. */}
          <input type="hidden" name={FIELD.consentVersion} value={CONSENT_VERSION} />
          <fieldset>
            <legend>What we may email you</legend>
            <div className="check">
              <input
                type="checkbox"
                id="preferences-waitlist"
                name="waitlist"
                defaultChecked={onList && subscription.waitlist}
              />
              <label htmlFor="preferences-waitlist">
                <Choice choice={consent.preferences.waitlist} />
              </label>
            </div>
            <div className="check">
              <input
                type="checkbox"
                id="preferences-newsletter"
                name="newsletter"
                defaultChecked={onList && subscription.newsletter}
              />
              <label htmlFor="preferences-newsletter">
                <Choice choice={consent.preferences.newsletter} />
              </label>
            </div>
          </fieldset>
          {onList ? null : (
            // Joining from here is a sign-up, with the same statement as the form.
            <div className="check">
              <input type="checkbox" id="preferences-terms" name={FIELD.terms} />
              <label htmlFor="preferences-terms">
                <TermsSentence />
              </label>
            </div>
          )}
          <Button type="submit">Save preferences</Button>
          <p className="hint">Saving with both boxes empty unsubscribes you from all emails.</p>
        </form>

        <form className="flow-unsubscribe" method="post" action={ACTIONS.unsubscribe}>
          <input type="hidden" name="token" value={token} />
          <Button type="submit" variant="secondary">
            Unsubscribe from all emails
          </Button>
        </form>
      </FlowCard>

      <Card className="flow-card flow-delete" id={DELETE_SECTION_ID} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete my data</h2>
        <p>
          This removes your email address and its consent history from our records. It cannot be
          undone.
        </p>
        <form method="post" action={ACTIONS.erase}>
          <input type="hidden" name="token" value={token} />
          <div className="check flow-delete-confirm">
            {/* The API refuses to delete without this field, so the browser asks for it first. */}
            <input type="checkbox" id="delete-confirm" name="confirm" value="yes" required />
            <label htmlFor="delete-confirm">Yes, delete my data</label>
          </div>
          <Button type="submit" variant="danger">
            Delete my data
          </Button>
        </form>
      </Card>
    </>
  );
}

/** For people without a link: the address goes to the API, which emails a link if it knows the address. */
export function RequestLinkForm() {
  return (
    <form className="flow-link-form" method="post" action={ACTIONS.preferencesLink}>
      <label htmlFor="link-email">Email address</label>
      <input
        id="link-email"
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="you@example.com"
        required
        maxLength={LIMITS.emailMaxLength}
      />
      <Button type="submit">Email me a link</Button>
    </form>
  );
}
