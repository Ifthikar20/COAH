/**
 * Email contracts shared by the templates, the senders and the waitlist service.
 */

/** What a template produces. Always both HTML and plain text. */
export type EmailContent = {
  subject: string;
  html: string;
  text: string;
};

export type EmailCategory = "confirm" | "welcome" | "already_subscribed" | "manage_link";

export type OutgoingEmail = EmailContent & {
  to: string;
  category: EmailCategory;
  /** Extra headers, e.g. List-Unsubscribe and List-Unsubscribe-Post. */
  headers?: Record<string, string>;
  /** Lets the provider drop an accidental duplicate send. */
  idempotencyKey?: string;
};

export interface EmailSender {
  readonly kind: "resend" | "console" | "memory";
  /** Resolves when the provider accepted the message. Throws `EmailSendError` otherwise. */
  send(message: OutgoingEmail): Promise<void>;
}

export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly details?: { status?: number; body?: string },
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}

/**
 * Inputs for the templates in ./templates.ts. All URLs are absolute.
 * Every email links to the Privacy Policy, so every input carries its URL.
 */
type ConfirmationEmailCommon = {
  /** Opens the confirmation page (the visitor confirms there with a button). */
  confirmUrl: string;
  /**
   * Opens the unsubscribe page for this address. For a sign-up that was never
   * confirmed that page removes the address; for a subscriber it opts them out.
   */
  removeUrl: string;
  /** When the address was entered in the form. Printed in UTC. */
  requestedAt: Date;
  /** Host name of the site where the address was entered, e.g. coreofahuman.com. */
  siteHost: string;
  privacyUrl: string;
  /** True when confirming switches the newsletter on. */
  newsletter: boolean;
  /** Days until the link stops working. */
  expiresInDays: number;
};

export type ConfirmationEmailInput = ConfirmationEmailCommon &
  (
    | {
        /** A request to join. */
        reason: "signup";
        /**
         * Days after which a sign-up that is never confirmed is deleted. `null`
         * when we already hold a record for the address (someone who
         * unsubscribed, or who joined before addresses were confirmed):
         * ignoring the email then leaves that record as it is.
         */
        deletedAfterDays: number | null;
      }
    | {
        /** A confirmed subscriber asked to change what they receive. */
        reason: "update";
        /** Opens the preferences page for this subscriber. */
        manageUrl: string;
      }
  );

export type ManageLinkEmailInput = {
  /** Opens the preferences page for this subscriber. */
  manageUrl: string;
  /** Opens the unsubscribe page for this subscriber. */
  unsubscribeUrl: string;
  privacyUrl: string;
};

export type SubscriberEmailInput = ManageLinkEmailInput & {
  /** Whether the newsletter is switched on for this subscriber. */
  newsletter: boolean;
};
