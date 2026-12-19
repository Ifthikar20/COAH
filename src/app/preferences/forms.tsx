import { ACTIONS, FlowCard } from "@/components/flows/flow";
import { Button, Card, Notice } from "@/components/primitives";
import { operator } from "@/content/legal";
import { LIMITS } from "@/lib/waitlist/contract";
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
export type ManageNotice = "saved" | "erase_unconfirmed";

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
          what you want and save.
        </p>
      );
    case "pending":
      return (
        <p>
          {address} hasn&apos;t been confirmed yet, so it isn&apos;t on the list. To join, tick
          what you want and save.
        </p>
      );
  }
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
        {notice === "erase_unconfirmed" ? (
          <Notice tone="error">
            Nothing was deleted. To delete your data, tick “Yes, delete my data” under{" "}
            <a href={`#${DELETE_SECTION_ID}`}>Delete my data</a> first.
          </Notice>
        ) : null}
        <StatusLine subscription={subscription} />

        <form method="post" action={ACTIONS.preferences}>
          <input type="hidden" name="token" value={token} />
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
                <strong>Waitlist:</strong> my place and my invitation when {operator.brandName}{" "}
                opens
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
                <strong>Newsletter:</strong> stories, community news and updates, once it starts
              </label>
            </div>
          </fieldset>
          <Button type="submit">Save preferences</Button>
          <p className="hint">Saving with both boxes empty unsubscribes you from all emails.</p>
        </form>

        <form method="post" action={ACTIONS.unsubscribe}>
          <input type="hidden" name="token" value={token} />
          <Button type="submit" variant="secondary">
            Unsubscribe from all emails
          </Button>
        </form>
      </FlowCard>

      <Card id={DELETE_SECTION_ID} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete my data</h2>
        <p>
          This removes your email address and its consent history from our records. It cannot be
          undone.
        </p>
        <form method="post" action={ACTIONS.erase}>
          <input type="hidden" name="token" value={token} />
          <div className="check">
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
    <form method="post" action={ACTIONS.preferencesLink}>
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
