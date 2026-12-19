import "server-only";
import { randomUUID } from "node:crypto";
import type { Db } from "@/lib/db/types";

/**
 * Rows and the handful of SQL statements the waitlist service is built from.
 * No decisions are made here; see service.ts for the rules.
 */

export type SubscriberStatus = "pending" | "active" | "unsubscribed";

export type SubscriberRow = {
  id: string;
  email: string;
  status: SubscriberStatus;
  verified: boolean;
  waitlist: boolean;
  newsletter: boolean;
  consent_version: string;
  source: string | null;
  pending_newsletter: boolean | null;
  pending_consent_version: string | null;
  confirm_nonce: string | null;
  confirm_requested_at: Date | null;
  email_sends_window_start: Date | null;
  email_sends_in_window: number;
  last_email_sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
  confirmed_at: Date | null;
  unsubscribed_at: Date | null;
  /** What we believe beehiiv holds for this address. Maintained by src/lib/newsletter/sync.ts. */
  beehiiv_state: BeehiivState;
  beehiiv_subscription_id: string | null;
  /** When beehiiv last confirmed `beehiiv_state`. */
  beehiiv_synced_at: Date | null;
};

export type BeehiivState = "none" | "subscribed" | "unsubscribed";

/** The columns the service may change. The email throttle columns have their own statements below. */
const CHANGEABLE_COLUMNS = [
  "status",
  "verified",
  "waitlist",
  "newsletter",
  "consent_version",
  "source",
  "pending_newsletter",
  "pending_consent_version",
  "confirm_nonce",
  "confirm_requested_at",
  "confirmed_at",
  "unsubscribed_at",
] as const;

export type SubscriberChanges = Partial<Pick<SubscriberRow, (typeof CHANGEABLE_COLUMNS)[number]>>;

export type ConsentEventType =
  | "signup_requested"
  | "resubscribe_requested"
  | "verification_requested"
  | "newsletter_requested"
  | "waitlist_requested"
  | "confirmed"
  | "joined"
  | "rejoined"
  | "preferences_updated"
  | "unsubscribed";

export async function findSubscriber(db: Db, id: string): Promise<SubscriberRow | null> {
  const rows = await db.query<SubscriberRow>(`select * from coah_subscribers where id = $1`, [id]);
  return rows[0] ?? null;
}

/** Reads the row and holds it until the transaction ends, so concurrent requests for one person take turns. */
export async function lockSubscriber(tx: Db, id: string): Promise<SubscriberRow | null> {
  const rows = await tx.query<SubscriberRow>(
    `select * from coah_subscribers where id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

export async function lockSubscriberByEmail(
  tx: Db,
  email: string,
): Promise<SubscriberRow | null> {
  const rows = await tx.query<SubscriberRow>(
    `select * from coah_subscribers where email = $1 for update`,
    [email],
  );
  return rows[0] ?? null;
}

/**
 * Locks the row for this address, first creating it (as a blank pending
 * record) when the address is new.
 */
export async function lockOrCreateSubscriber(
  tx: Db,
  fresh: { email: string; consentVersion: string; source: string | null },
  now: Date,
): Promise<SubscriberRow> {
  const existing = await lockSubscriberByEmail(tx, fresh.email);
  if (existing) return existing;

  const created = await tx.query<SubscriberRow>(
    `insert into coah_subscribers (id, email, status, consent_version, source, created_at, updated_at)
     values ($1, $2, 'pending', $3, $4, $5, $5)
     on conflict on constraint coah_subscribers_email_key do nothing
     returning *`,
    [randomUUID(), fresh.email, fresh.consentVersion, fresh.source, now],
  );
  if (created[0]) return created[0];

  // Another request inserted the same address between our two statements. The
  // insert above waited for that request to commit, so its row is visible now.
  const raced = await lockSubscriberByEmail(tx, fresh.email);
  if (!raced) throw new Error("A subscriber row disappeared while it was being created.");
  return raced;
}

export async function updateSubscriber(
  tx: Db,
  id: string,
  changes: SubscriberChanges,
  now: Date,
): Promise<void> {
  // Only names from the fixed list above ever become part of the statement.
  const columns = CHANGEABLE_COLUMNS.filter((column) => changes[column] !== undefined);
  const assignments = columns.map((column, index) => `${column} = $${index + 3}`);
  await tx.query(
    `update coah_subscribers set ${[...assignments, "updated_at = $2"].join(", ")} where id = $1`,
    [id, now, ...columns.map((column) => changes[column])],
  );
}

export async function recordConsentEvent(
  tx: Db,
  event: {
    subscriberId: string;
    type: ConsentEventType;
    /** The wording version the person saw, when the event came from a form that shows it. */
    consentVersion: string | null;
    detail: Record<string, unknown>;
  },
  now: Date,
): Promise<void> {
  await tx.query(
    `insert into coah_consent_events (id, subscriber_id, type, occurred_at, consent_version, detail)
     values ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      randomUUID(),
      event.subscriberId,
      event.type,
      now,
      event.consentVersion,
      JSON.stringify(event.detail),
    ],
  );
}

/**
 * Anti email-bombing: anyone can type any address into a public form, so each
 * address receives at most one email a minute and five per 24-hour window,
 * whatever kind of email it is. A window opens with the first email sent
 * after the previous window has ended.
 */
const MIN_GAP_MS = 60 * 1000;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;

/** Proof that an email slot was taken, with what is needed to give it back. */
export type EmailSlot = {
  subscriberId: string;
  claimedAt: Date;
  previous: Pick<
    SubscriberRow,
    "email_sends_window_start" | "email_sends_in_window" | "last_email_sent_at"
  >;
};

/**
 * Takes one email slot for this address, or returns null when the address has
 * had enough email for now. `row` must be locked by `tx`.
 */
export async function claimEmailSlot(tx: Db, row: SubscriberRow, now: Date): Promise<EmailSlot | null> {
  if (row.last_email_sent_at && now.getTime() - row.last_email_sent_at.getTime() < MIN_GAP_MS) {
    return null;
  }
  const windowStart = row.email_sends_window_start;
  const windowIsOpen = windowStart !== null && now.getTime() - windowStart.getTime() < WINDOW_MS;
  const sentInWindow = windowIsOpen ? row.email_sends_in_window : 0;
  if (sentInWindow >= MAX_PER_WINDOW) return null;

  await tx.query(
    `update coah_subscribers
     set email_sends_window_start = $2, email_sends_in_window = $3, last_email_sent_at = $4
     where id = $1`,
    [row.id, windowIsOpen ? windowStart : now, sentInWindow + 1, now],
  );
  return {
    subscriberId: row.id,
    claimedAt: now,
    previous: {
      email_sends_window_start: row.email_sends_window_start,
      email_sends_in_window: row.email_sends_in_window,
      last_email_sent_at: row.last_email_sent_at,
    },
  };
}

/**
 * Gives a slot back after the email could not be sent, so trying again is not
 * blocked by an email that never left.
 */
export async function releaseEmailSlot(db: Db, slot: EmailSlot): Promise<void> {
  await db.query(
    `update coah_subscribers
     set email_sends_window_start = $2, email_sends_in_window = $3, last_email_sent_at = $4
     where id = $1 and last_email_sent_at = $5`,
    [
      slot.subscriberId,
      slot.previous.email_sends_window_start,
      slot.previous.email_sends_in_window,
      slot.previous.last_email_sent_at,
      // Only undo our own claim: if a later one exists, the row no longer matches.
      slot.claimedAt,
    ],
  );
}
