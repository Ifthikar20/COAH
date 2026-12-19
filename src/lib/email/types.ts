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

/** Inputs for the templates in ./templates.ts. All URLs are absolute. */
export type ConfirmationEmailInput = {
  /** Opens the confirmation page (the visitor confirms there with a button). */
  confirmUrl: string;
  /** True when the visitor ticked the newsletter box. */
  newsletter: boolean;
  /** Days until the link stops working. */
  expiresInDays: number;
  /** "signup": first confirmation. "update": an existing subscriber asked to change what they receive. */
  reason: "signup" | "update";
};

export type SubscriberEmailInput = {
  /** Opens the preferences page for this subscriber. */
  manageUrl: string;
  /** Opens the unsubscribe page for this subscriber. */
  unsubscribeUrl: string;
  /** Whether the newsletter is switched on for this subscriber. */
  newsletter: boolean;
};

export type ManageLinkEmailInput = {
  manageUrl: string;
  unsubscribeUrl: string;
};
