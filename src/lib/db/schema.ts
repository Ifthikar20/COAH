import "server-only";
import type { Db } from "./types";

/**
 * The whole schema. There is no migration tool: every statement is idempotent
 * and runs once per process. To change the schema later, append a statement
 * such as `alter table … add column if not exists …`; never edit one that has
 * already shipped.
 *
 * Ids are generated in Node (no extensions needed) and every timestamp is
 * passed in by the application rather than taken from the database clock, so
 * tests control time.
 */
const STATEMENTS: readonly string[] = [
  // status:
  //   pending       asked to join; only ever emailed a confirmation; never exported.
  //   active        on the list. `verified` says whether the address was confirmed by email.
  //   unsubscribed  opted out. The row stays as a suppression record until the person asks for erasure.
  //
  // pending_consent_version is the wording version of the request that is waiting
  // for confirmation. It is copied to consent_version when that request is
  // confirmed, so an unconfirmed request (which anyone can submit for any
  // address) never changes what an active subscriber is recorded as having agreed to.
  `create table if not exists coah_subscribers (
    id uuid primary key,
    email text not null,
    status text not null check (status in ('pending', 'active', 'unsubscribed')),
    verified boolean not null default false,
    waitlist boolean not null default false,
    newsletter boolean not null default false,
    consent_version text not null,
    source text,
    pending_newsletter boolean,
    pending_consent_version text,
    confirm_nonce text,
    confirm_requested_at timestamptz,
    email_sends_window_start timestamptz,
    email_sends_in_window integer not null default 0,
    last_email_sent_at timestamptz,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    confirmed_at timestamptz,
    unsubscribed_at timestamptz,
    constraint coah_subscribers_email_key unique (email)
  )`,

  // Append-only proof of consent: who agreed to which wording, when and how.
  // Erasing a subscriber removes their events with them.
  `create table if not exists coah_consent_events (
    id uuid primary key,
    subscriber_id uuid not null references coah_subscribers (id) on delete cascade,
    type text not null,
    occurred_at timestamptz not null,
    consent_version text,
    detail jsonb not null default '{}'::jsonb
  )`,
  `create index if not exists coah_consent_events_subscriber_idx
    on coah_consent_events (subscriber_id, occurred_at)`,

  `create table if not exists coah_rate_limits (
    key text primary key,
    window_start timestamptz not null,
    count integer not null
  )`,

  `create table if not exists coah_meta (
    key text primary key,
    value text not null
  )`,

  // ---- beehiiv newsletter sync (src/lib/newsletter) ----------------------
  //
  // What we believe beehiiv holds for this subscriber, as last confirmed:
  //   none          nothing was ever sent (or it was removed again)
  //   subscribed    beehiiv accepted the subscription (it may still be confirming there)
  //   unsubscribed  unsubscribed in beehiiv, by us or by the person
  `alter table coah_subscribers add column if not exists beehiiv_state text not null default 'none'
    check (beehiiv_state in ('none', 'subscribed', 'unsubscribed'))`,
  `alter table coah_subscribers add column if not exists beehiiv_subscription_id text`,
  `alter table coah_subscribers add column if not exists beehiiv_synced_at timestamptz`,

  // The sync queue: at most one job per address and kind (a delete, or the
  // latest subscribe/unsubscribe intent). A job is written in the same
  // transaction as the change that causes it and deleted once beehiiv has
  // done it. A delete job keeps the address of an erased person until then.
  //
  // fresh_opt_in_at: when the person gave the fresh, recorded opt-in that may
  // bring back an address that unsubscribed in beehiiv. Null for every other job.
  // revision changes whenever the job is replaced, so a worker that finishes
  // an older version does not delete the newer intent.
  `create table if not exists coah_beehiiv_jobs (
    id uuid primary key,
    email text not null,
    action text not null check (action in ('subscribe', 'unsubscribe', 'delete')),
    fresh_opt_in_at timestamptz,
    subscription_id text,
    revision uuid not null,
    attempts integer not null default 0,
    next_attempt_at timestamptz not null,
    locked_until timestamptz,
    last_error text,
    created_at timestamptz not null,
    updated_at timestamptz not null
  )`,
  `create unique index if not exists coah_beehiiv_jobs_delete_key
    on coah_beehiiv_jobs (email) where action = 'delete'`,
  `create unique index if not exists coah_beehiiv_jobs_intent_key
    on coah_beehiiv_jobs (email) where action <> 'delete'`,
  `create index if not exists coah_beehiiv_jobs_due_idx on coah_beehiiv_jobs (next_attempt_at)`,

  // Webhook deliveries already handled, by svix-id, so a redelivery is not
  // applied twice. Kept for a week.
  `create table if not exists coah_webhook_deliveries (
    id text primary key,
    received_at timestamptz not null
  )`,
];

/** Any fixed number works; it only has to be the same in every instance of the app. */
const SCHEMA_LOCK_ID = 4210719001;

const ready = new WeakMap<Db, Promise<void>>();

/**
 * Creates the tables if they are missing. Safe to call before every operation:
 * the work happens once per `Db`, and a failed attempt is forgotten so the next
 * call tries again.
 */
export function ensureSchema(db: Db): Promise<void> {
  const existing = ready.get(db);
  if (existing) return existing;

  const attempt = createSchema(db);
  ready.set(db, attempt);
  attempt.catch(() => {
    if (ready.get(db) === attempt) ready.delete(db);
  });
  return attempt;
}

async function createSchema(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    // "create table if not exists" can still fail when two cold starts run it at
    // the same moment. The lock makes them take turns; it is released on commit.
    await tx.query(`select pg_advisory_xact_lock(${SCHEMA_LOCK_ID})`);
    for (const statement of STATEMENTS) {
      await tx.query(statement);
    }
  });
}
