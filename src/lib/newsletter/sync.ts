import "server-only";
import { randomUUID } from "node:crypto";
import type { BeehiivAudience } from "@/lib/config";
import { ensureSchema } from "@/lib/db/schema";
import type { Db } from "@/lib/db/types";
import { describeError } from "@/lib/log";
import { hitRateLimit } from "@/lib/ratelimit";
import { normalizeEmail } from "@/lib/validation";
import {
  recordConsentEvent,
  updateSubscriber,
  type BeehiivState,
  type SubscriberRow,
} from "@/lib/waitlist/store";
import { isBeehiivError, type BeehiivClient, type BeehiivSubscription } from "./beehiiv";

/**
 * Keeps beehiiv's copy of the newsletter list in step with ours.
 *
 * Our database stays the record of who agreed to what. beehiiv holds a copy
 * of the people who should receive the newsletter (see BeehiivAudience), so
 * the owner can write and send it there.
 *
 * - Every change that should reach beehiiv writes a job in the same
 *   transaction as the change itself, so nothing is lost if the process dies
 *   or beehiiv is down. One job per address and kind: a newer intent replaces
 *   an older unfinished one, and a deletion is never replaced.
 * - A job is tried once right after the request that caused it (after the
 *   response), then again with growing pauses, on later sign-ups and when the
 *   owner presses "Sync now". Nothing here ever throws into a request.
 * - Opt-outs made in beehiiv (its own unsubscribe link) come back through the
 *   webhook or through reconciliation, and are applied here without sending
 *   anything back to beehiiv.
 */

/** Calls to beehiiv per minute across every instance. beehiiv's free plan allows 30. */
export const BEEHIIV_CALLS_PER_MINUTE = 20;
/** Jobs one sign-up request may retry on its way out. */
export const OPPORTUNISTIC_JOB_LIMIT = 2;
/** Jobs and reconciliation checks per "Sync now". */
export const SYNC_JOB_LIMIT = 10;
export const RECONCILE_BATCH = 10;
/** How many mismatches one "Sync now" queues at most (database work only). */
export const BACKFILL_LIMIT = 500;
/** Somebody beehiiv confirmed less than this long ago is not checked again yet. */
export const RECHECK_AFTER_MS = 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
/** Pause before attempt n+1 after n failures; then every 6 hours. */
const BACKOFF_MS = [MINUTE_MS, 5 * MINUTE_MS, 30 * MINUTE_MS, 2 * HOUR_MS, 6 * HOUR_MS];
/** How long a worker holds a job it is trying: two calls of 10 seconds each, with room to spare. */
const LEASE_MS = 2 * MINUTE_MS;
/**
 * How long after the opt-in a retry may still ask beehiiv to bring back an
 * address that unsubscribed there. After that the job is tried without it,
 * so an old job can never re-add somebody who has left in the meantime.
 */
export const FRESH_OPT_IN_WINDOW_MS = 24 * HOUR_MS;
const WEBHOOK_MEMORY_MS = 7 * 24 * HOUR_MS;
const LAST_ERROR_MAX_LENGTH = 500;

const RATE_KEY = "beehiiv:api";
const PAUSED_UNTIL_KEY = "beehiiv_paused_until";
const LAST_RECONCILE_KEY = "beehiiv_last_reconcile_at";
const LAST_SYNC_KEY = "beehiiv_last_sync_at";

/** beehiiv statuses under which it is mailing the person, or about to. */
const MAILING_STATUSES = new Set(["active", "validating", "pending"]);
/** Statuses that are not final yet: the subscription is still being checked or confirmed. */
const SETTLING_STATUSES = new Set(["validating", "pending"]);

export type JobAction = "subscribe" | "unsubscribe" | "delete";

export type JobRow = {
  id: string;
  email: string;
  action: JobAction;
  fresh_opt_in_at: Date | null;
  subscription_id: string | null;
  revision: string;
  attempts: number;
  next_attempt_at: Date;
  locked_until: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
};

export type ProcessSummary = {
  attempted: number;
  succeeded: number;
  failed: number;
  /** Left for later because the shared allowance of calls was used up. */
  postponed: number;
};

export type ReconcileSummary = {
  checked: number;
  inStep: number;
  /** Not mailed by beehiiv any more, so switched off here too. */
  optedOut: number;
  errors: number;
};

export type SyncSummary = {
  ok: true;
  audience: BeehiivAudience;
  queuedByBackfill: { subscribe: number; unsubscribe: number };
  jobs: ProcessSummary;
  reconciliation: ReconcileSummary;
  queued: number;
  failing: number;
};

export type FailingJob = {
  action: JobAction;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: Date;
};

/** For the owner's overview. Counts and error texts only, never an address. */
export type SyncOverview = {
  audience: BeehiivAudience;
  webhookEnabled: boolean;
  /** People who should be in beehiiv under the audience rule. */
  shouldBeThere: number;
  /** Of those, how many beehiiv has accepted. */
  inStep: number;
  /** People who should be there but unsubscribed through beehiiv. Never re-added without a fresh opt-in here. */
  leftThroughBeehiiv: number;
  queued: number;
  failingCount: number;
  failing: FailingJob[];
  /** Deletions of erased people still waiting: their address stays in our database until beehiiv confirms. */
  pendingDeletes: number;
  failingDeletes: number;
  lastReconcileAt: Date | null;
  lastSyncAt: Date | null;
  pausedUntil: Date | null;
};

export type WebhookOutcome =
  | "duplicate"
  | "ignored_event"
  | "unknown_subscriber"
  | "stale"
  | "opted_out"
  | "unchanged";

/** The subscriber fields a change is judged on. */
type Snapshot = Pick<SubscriberRow, "status" | "newsletter">;

type OptOutResult = "opted_out" | "unchanged" | "unknown" | "stale";

/** Thrown when the shared allowance of calls is used up, or beehiiv asked us to wait. */
class Postponed extends Error {
  constructor() {
    super("beehiiv calls are paused for now.");
    this.name = "Postponed";
  }
}

export type NewsletterSyncDeps = {
  db: Db;
  client: BeehiivClient;
  audience: BeehiivAudience;
  /** Sent to beehiiv as the referring site. */
  siteUrl: string;
  webhookEnabled: boolean;
  now?: () => Date;
};

export type NewsletterSync = {
  readonly audience: BeehiivAudience;
  readonly webhookEnabled: boolean;
  /** Whether a subscriber in this state belongs in beehiiv. */
  isEligible(row: Snapshot): boolean;
  /**
   * Call inside the transaction that changes a subscriber, with the row as it
   * was and the state it now has. `optIn` says the change is an opt-in made
   * by the owner of the address and recorded in the consent log (a
   * confirmation click, or switching the newsletter on with their own link).
   * Returns true when a job was written.
   */
  afterChange(tx: Db, before: SubscriberRow, after: Snapshot, options: { optIn: boolean }, now: Date): Promise<boolean>;
  /** Call inside the erasure transaction, before the row is deleted. Returns true when a job was written. */
  beforeErase(tx: Db, row: SubscriberRow, now: Date): Promise<boolean>;
  /** One attempt at the jobs for these addresses, right after the request that queued them. Never throws. */
  processFor(emails: readonly string[]): Promise<ProcessSummary>;
  /** Retries due jobs, at most `limit`. Never throws. */
  processDue(limit: number): Promise<ProcessSummary>;
  /** The owner's "Sync now" and the scheduled sync: queue mismatches, process due jobs, reconcile a batch. */
  runSync(): Promise<SyncSummary>;
  /**
   * Applies a verified webhook delivery. `deliveryId` is the svix-id; a
   * delivery is applied once, however often it is sent.
   */
  handleWebhook(deliveryId: string, payload: unknown): Promise<WebhookOutcome>;
  overview(): Promise<SyncOverview>;
};

export function createNewsletterSync(deps: NewsletterSyncDeps): NewsletterSync {
  const { db, client, audience } = deps;
  const clock = deps.now ?? (() => new Date());
  const referringSite = deps.siteUrl.replace(/\/+$/, "");

  const isEligible = (row: Snapshot): boolean =>
    row.status === "active" && (audience === "all" || row.newsletter);

  // ------------------------------------------------------------- the queue

  const hasIntentJob = async (tx: Db, email: string): Promise<boolean> => {
    const rows = await tx.query(`select 1 from coah_beehiiv_jobs where email = $1 limit 1`, [email]);
    return rows.length > 0;
  };

  /** Writes a job. A newer subscribe/unsubscribe replaces the older one; a delete replaces everything but is never replaced. */
  const enqueue = async (
    tx: Db,
    job: { email: string; action: JobAction; freshOptInAt: Date | null; subscriptionId: string | null },
    now: Date,
  ): Promise<void> => {
    const values = [
      randomUUID(),
      job.email,
      job.action,
      job.freshOptInAt,
      job.subscriptionId,
      randomUUID(),
      now,
    ];
    if (job.action === "delete") {
      // If the job being replaced is running right now (its create may still
      // land in beehiiv), the delete waits until that attempt is over.
      const [running] = await tx.query<{ until: Date | null }>(
        `select max(locked_until) as until from coah_beehiiv_jobs
         where email = $1 and action <> 'delete' and locked_until > $2`,
        [job.email, now],
      );
      if (running?.until) values[6] = running.until;
      await tx.query(`delete from coah_beehiiv_jobs where email = $1 and action <> 'delete'`, [job.email]);
      await tx.query(
        `insert into coah_beehiiv_jobs as job
           (id, email, action, fresh_opt_in_at, subscription_id, revision, attempts, next_attempt_at, created_at, updated_at)
         values ($1, $2, $3, $4::timestamptz, $5, $6, 0, $7, $8, $8)
         on conflict (email) where action = 'delete' do update set
           subscription_id = coalesce(excluded.subscription_id, job.subscription_id),
           revision = excluded.revision,
           attempts = 0,
           next_attempt_at = excluded.next_attempt_at,
           last_error = null,
           updated_at = excluded.updated_at`,
        [...values, now],
      );
      return;
    }
    // A pending delete for the same address is left alone: it runs first, and
    // this job (a new opt-in after an erasure, say) waits until it is done.
    await tx.query(
      `insert into coah_beehiiv_jobs as job
         (id, email, action, fresh_opt_in_at, subscription_id, revision, attempts, next_attempt_at, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, 0, $7, $7, $7)
       on conflict (email) where action <> 'delete' do update set
         action = excluded.action,
         fresh_opt_in_at = case
           when excluded.action = 'subscribe' and job.action = 'subscribe'
             then coalesce(excluded.fresh_opt_in_at, job.fresh_opt_in_at)
           else excluded.fresh_opt_in_at
         end,
         subscription_id = coalesce(excluded.subscription_id, job.subscription_id),
         revision = excluded.revision,
         attempts = 0,
         next_attempt_at = excluded.next_attempt_at,
         last_error = null,
         updated_at = excluded.updated_at`,
      values,
    );
  };

  const afterChange: NewsletterSync["afterChange"] = async (tx, before, after, { optIn }, now) => {
    const was = isEligible(before);
    const is = isEligible(after);

    if (is) {
      // Newly eligible, or a fresh opt-in from somebody beehiiv is not mailing.
      if (!was || (optIn && before.beehiiv_state !== "subscribed")) {
        await enqueue(
          tx,
          {
            email: before.email,
            action: "subscribe",
            freshOptInAt: optIn ? now : null,
            subscriptionId: before.beehiiv_subscription_id,
          },
          now,
        );
        return true;
      }
      return false;
    }

    // Not eligible (any more). Only worth a call when beehiiv may hold them.
    if (before.beehiiv_state === "subscribed" || (await hasIntentJob(tx, before.email))) {
      await enqueue(
        tx,
        {
          email: before.email,
          action: "unsubscribe",
          freshOptInAt: null,
          subscriptionId: before.beehiiv_subscription_id,
        },
        now,
      );
      return true;
    }
    return false;
  };

  const beforeErase: NewsletterSync["beforeErase"] = async (tx, row, now) => {
    if (row.beehiiv_state === "none" && !(await hasIntentJob(tx, row.email))) return false;
    await enqueue(
      tx,
      { email: row.email, action: "delete", freshOptInAt: null, subscriptionId: row.beehiiv_subscription_id },
      now,
    );
    return true;
  };

  // ------------------------------------------------------ calling beehiiv

  const readMeta = async (key: string): Promise<string | null> => {
    const [row] = await db.query<{ value: string }>(`select value from coah_meta where key = $1`, [key]);
    return row?.value ?? null;
  };

  const writeMeta = async (key: string, value: string): Promise<void> => {
    await db.query(
      `insert into coah_meta (key, value) values ($1, $2)
       on conflict (key) do update set value = excluded.value`,
      [key, value],
    );
  };

  /** Takes one call from the shared allowance, or throws Postponed. */
  const takeCall = async (): Promise<void> => {
    const now = clock();
    const pausedUntil = await readMeta(PAUSED_UNTIL_KEY);
    if (pausedUntil && Date.parse(pausedUntil) > now.getTime()) throw new Postponed();
    const allowance = await hitRateLimit(
      db,
      { key: RATE_KEY, limit: BEEHIIV_CALLS_PER_MINUTE, windowSeconds: 60 },
      now,
    );
    if (!allowance.allowed) throw new Postponed();
  };

  /** Runs one call to beehiiv within the allowance, and remembers a 429's Retry-After for every instance. */
  const api = async <T>(call: () => Promise<T>): Promise<T> => {
    await takeCall();
    try {
      return await call();
    } catch (error) {
      if (isBeehiivError(error) && error.status === 429) {
        const waitMs = Math.max(error.retryAfterSeconds ?? 60, 1) * 1000;
        await writeMeta(PAUSED_UNTIL_KEY, new Date(clock().getTime() + waitMs).toISOString()).catch(() => {});
      }
      throw error;
    }
  };

  const findByEmail = async (tx: Db, email: string, lock = false): Promise<SubscriberRow | null> => {
    const rows = await tx.query<SubscriberRow>(
      `select * from coah_subscribers where email = $1${lock ? " for update" : ""}`,
      [email],
    );
    return rows[0] ?? null;
  };

  const setState = async (
    tx: Db,
    email: string,
    state: BeehiivState,
    subscriptionId: string | null | undefined,
    now: Date,
  ): Promise<void> => {
    // `undefined` keeps the stored id; `null` clears it.
    await tx.query(
      `update coah_subscribers
       set beehiiv_state = $2,
           beehiiv_subscription_id = case when $3::boolean then $4 else beehiiv_subscription_id end,
           beehiiv_synced_at = $5
       where email = $1`,
      [email, state, subscriptionId !== undefined, subscriptionId ?? null, now],
    );
  };

  // -------------------------------------------- opt-outs made in beehiiv

  /**
   * beehiiv is no longer mailing this person (they used beehiiv's unsubscribe
   * link, or beehiiv reports them inactive or gone). Our records follow:
   * under audience "newsletter" the newsletter is switched off (and the
   * person unsubscribed from everything if it was all they had); under
   * "all", they are unsubscribed from everything. Nothing is sent back to
   * beehiiv, and any queued subscribe for them is dropped.
   */
  const applyRemoteOptOut = async (
    base: Db,
    target: { email?: string | null; subscriptionId?: string | null },
    info: { reason: string; occurredAt: Date | null; gone: boolean },
  ): Promise<OptOutResult> =>
    // On a transaction handle this joins the surrounding transaction.
    base.transaction(async (tx) => {
      const now = clock();
      let row: SubscriberRow | null = null;
      if (target.subscriptionId) {
        const rows = await tx.query<SubscriberRow>(
          `select * from coah_subscribers where beehiiv_subscription_id = $1 for update`,
          [target.subscriptionId],
        );
        row = rows[0] ?? null;
      }
      if (!row && target.email) row = await findByEmail(tx, target.email, true);
      if (!row) return "unknown";

      // An event from before beehiiv last confirmed them as subscribed (an
      // echo of an earlier unsubscribe, delivered late) changes nothing.
      if (info.occurredAt && row.beehiiv_synced_at && info.occurredAt < row.beehiiv_synced_at) {
        return "stale";
      }

      await tx.query(`delete from coah_beehiiv_jobs where email = $1 and action <> 'delete'`, [row.email]);
      await setState(tx, row.email, info.gone ? "none" : "unsubscribed", info.gone ? null : undefined, now);

      if (row.status !== "active") return "unchanged";
      if (audience === "newsletter" && !row.newsletter) return "unchanged";

      if (audience === "newsletter" && row.waitlist) {
        await updateSubscriber(tx, row.id, { newsletter: false }, now);
        await recordConsentEvent(
          tx,
          {
            subscriberId: row.id,
            type: "preferences_updated",
            consentVersion: null,
            detail: {
              method: "beehiiv",
              reason: info.reason,
              waitlist: true,
              newsletter: false,
              previous: { status: row.status, waitlist: row.waitlist, newsletter: row.newsletter },
            },
          },
          now,
        );
        return "opted_out";
      }

      await updateSubscriber(
        tx,
        row.id,
        {
          status: "unsubscribed",
          waitlist: false,
          newsletter: false,
          unsubscribed_at: row.unsubscribed_at ?? now,
          confirm_nonce: null,
          pending_newsletter: null,
          pending_consent_version: null,
        },
        now,
      );
      await recordConsentEvent(
        tx,
        {
          subscriberId: row.id,
          type: "unsubscribed",
          consentVersion: null,
          detail: { method: "beehiiv", reason: info.reason, previousStatus: row.status },
        },
        now,
      );
      return "opted_out";
    });

  // ------------------------------------------------------- running jobs

  /** Does what the job asks. Throws on failure; the caller records it. */
  const runJob = async (job: JobRow): Promise<void> => {
    const now = clock();
    switch (job.action) {
      case "subscribe": {
        const row = await findByEmail(db, job.email);
        // The intent is checked again against the record as it is now.
        if (!row || !isEligible(row)) return;
        const reactivate =
          job.fresh_opt_in_at !== null && now.getTime() - job.fresh_opt_in_at.getTime() < FRESH_OPT_IN_WINDOW_MS;
        const created = await api(() =>
          client.create({
            email: row.email,
            reactivateExisting: reactivate,
            // Confirmed through our own double opt-in: beehiiv must not ask
            // again. Not confirmed (single opt-in): beehiiv asks, so somebody
            // always confirms the address.
            doubleOptOverride: row.verified ? "off" : "on",
            utmSource: "coreofahuman-site",
            utmMedium: "signup_form",
            referringSite,
          }),
        );
        if (created.status === null || MAILING_STATUSES.has(created.status)) {
          await setState(db, row.email, "subscribed", created.id ?? undefined, clock());
          return;
        }
        if (reactivate) {
          // Even a reactivation left them inactive. Nothing more to try; the
          // overview shows them as not in step.
          await setState(db, row.email, "unsubscribed", created.id ?? undefined, clock());
          console.error(`[beehiiv] a reactivated subscription came back as "${created.status}".`);
          return;
        }
        // Already unsubscribed in beehiiv, and this is no fresh opt-in: they
        // left through beehiiv, so they leave here too.
        await applyRemoteOptOut(
          db,
          { email: row.email },
          { reason: `status ${created.status}`, occurredAt: null, gone: false },
        );
        return;
      }

      case "unsubscribe": {
        const row = await findByEmail(db, job.email);
        if (row && isEligible(row)) return; // They opted back in; a subscribe job replaces this one.
        let id = row?.beehiiv_subscription_id ?? job.subscription_id;
        if (!id) {
          const found = await api(() => client.getByEmail(job.email));
          if (!found) {
            await setState(db, job.email, "none", null, clock());
            return;
          }
          if (found.status !== null && !MAILING_STATUSES.has(found.status)) {
            await setState(db, job.email, "unsubscribed", found.id ?? undefined, clock());
            return;
          }
          if (!found.id) throw new Error("beehiiv returned the subscription without an id.");
          id = found.id;
        }
        const subscriptionId = id;
        const result = await api(() => client.unsubscribe(subscriptionId));
        await setState(
          db,
          job.email,
          result === "not_found" ? "none" : "unsubscribed",
          result === "not_found" ? null : subscriptionId,
          clock(),
        );
        return;
      }

      case "delete": {
        let id = job.subscription_id;
        if (!id) {
          const found = await api(() => client.getByEmail(job.email));
          if (found && !found.id) throw new Error("beehiiv returned the subscription without an id.");
          id = found?.id ?? null;
        }
        if (id) {
          const subscriptionId = id;
          const result = await api(() => client.remove(subscriptionId));
          if (result === "not_found" && job.subscription_id) {
            // The stored id was out of date: make sure no other subscription
            // for the address is left behind.
            const found = await api(() => client.getByEmail(job.email));
            if (found?.id) {
              const currentId = found.id;
              await api(() => client.remove(currentId));
            }
          }
        }
        // Somebody who signed up again after the erasure starts from nothing in beehiiv.
        await setState(db, job.email, "none", null, clock());
        return;
      }
    }
  };

  /** Claims up to `limit` due jobs, optionally only for some addresses. Deletes go first; other jobs for that address wait. */
  const claim = async (limit: number, emails: readonly string[] | null): Promise<JobRow[]> => {
    const now = clock();
    return db.query<JobRow>(
      `with due as (
         select id from coah_beehiiv_jobs j
         where next_attempt_at <= $1
           and (locked_until is null or locked_until <= $1)
           and ($3::text[] is null or email = any($3::text[]))
           and (action = 'delete' or not exists (
             select 1 from coah_beehiiv_jobs d where d.email = j.email and d.action = 'delete'
           ))
         order by (action = 'delete') desc, next_attempt_at, created_at
         limit $2
         for update skip locked
       )
       update coah_beehiiv_jobs job set locked_until = $4
       from due where job.id = due.id
       returning job.*`,
      [now, limit, emails ? [...emails] : null, new Date(now.getTime() + LEASE_MS)],
    );
  };

  const unlock = async (job: JobRow): Promise<void> => {
    await db.query(`update coah_beehiiv_jobs set locked_until = null where id = $1`, [job.id]);
  };

  const finish = async (job: JobRow): Promise<void> => {
    const deleted = await db.query(
      `delete from coah_beehiiv_jobs where id = $1 and revision = $2 returning id`,
      [job.id, job.revision],
    );
    // Replaced while it ran: the newer intent stays and runs next.
    if (deleted.length === 0) await unlock(job);
  };

  const recordFailure = async (job: JobRow, error: unknown): Promise<void> => {
    const now = clock();
    const attempts = job.attempts + 1;
    let delay = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length) - 1];
    if (isBeehiivError(error) && error.retryAfterSeconds !== null) {
      delay = Math.max(delay, error.retryAfterSeconds * 1000);
    }
    // describeError strips anything shaped like an address; the messages we
    // write ourselves never contain one.
    const lastError = describeError(error).slice(0, LAST_ERROR_MAX_LENGTH);
    const updated = await db.query(
      `update coah_beehiiv_jobs
       set attempts = $3, next_attempt_at = $4, last_error = $5, locked_until = null, updated_at = $6
       where id = $1 and revision = $2
       returning id`,
      [job.id, job.revision, attempts, new Date(now.getTime() + delay), lastError, now],
    );
    if (updated.length === 0) await unlock(job);
    console.error(`[beehiiv] a ${job.action} job failed (attempt ${attempts}): ${lastError}`);
  };

  const runJobs = async (limit: number, emails: readonly string[] | null): Promise<ProcessSummary> => {
    const summary: ProcessSummary = { attempted: 0, succeeded: 0, failed: 0, postponed: 0 };
    if (limit <= 0) return summary;
    let jobs: JobRow[];
    try {
      jobs = await claim(limit, emails);
    } catch (error) {
      console.error(`[beehiiv] could not read the sync queue: ${describeError(error)}`);
      return summary;
    }

    let paused = false;
    for (const job of jobs) {
      if (paused) {
        summary.postponed += 1;
        await unlock(job).catch(() => {});
        continue;
      }
      try {
        summary.attempted += 1;
        await runJob(job);
        await finish(job);
        summary.succeeded += 1;
      } catch (error) {
        if (error instanceof Postponed) {
          // Not the job's fault: it keeps its place and its attempt count.
          summary.attempted -= 1;
          summary.postponed += 1;
          paused = true;
          await unlock(job).catch(() => {});
          continue;
        }
        summary.failed += 1;
        await recordFailure(job, error).catch((recordError: unknown) => {
          console.error(`[beehiiv] could not record a failed job: ${describeError(recordError)}`);
        });
        if (isBeehiivError(error) && error.status === 429) paused = true;
      }
    }
    return summary;
  };

  // ------------------------------------------------ backfill and checks

  /** Queues the people whose beehiiv state does not match the audience rule (for example after connecting beehiiv later). */
  const backfill = async (): Promise<{ subscribe: number; unsubscribe: number }> => {
    const now = clock();
    const queued = { subscribe: 0, unsubscribe: 0 };
    const rows = await db.query<SubscriberRow & { should_be_there: boolean }>(
      `select s.*, (s.status = 'active' and ($1::boolean or s.newsletter)) as should_be_there
       from coah_subscribers s
       where not exists (select 1 from coah_beehiiv_jobs j where j.email = s.email)
         and (
           (s.status = 'active' and ($1::boolean or s.newsletter) and s.beehiiv_state = 'none')
           or (not (s.status = 'active' and ($1::boolean or s.newsletter)) and s.beehiiv_state = 'subscribed')
         )
       order by s.created_at
       limit $2`,
      [audience === "all", BACKFILL_LIMIT],
    );
    for (const row of rows) {
      // Never a fresh opt-in: somebody who left through beehiiv (state
      // "unsubscribed") is not picked up here at all, and a plain create
      // cannot bring back an address that unsubscribed there.
      const action: JobAction = row.should_be_there ? "subscribe" : "unsubscribe";
      await db.transaction((tx) =>
        enqueue(
          tx,
          { email: row.email, action, freshOptInAt: null, subscriptionId: row.beehiiv_subscription_id },
          now,
        ),
      );
      queued[action] += 1;
    }
    return queued;
  };

  /** For beehiiv plans without webhooks: asks beehiiv about the people it should be mailing, least recently checked first. */
  const reconcile = async (): Promise<ReconcileSummary> => {
    const summary: ReconcileSummary = { checked: 0, inStep: 0, optedOut: 0, errors: 0 };
    const rows = await db.query<SubscriberRow>(
      `select * from coah_subscribers s
       where s.beehiiv_state = 'subscribed'
         and (s.beehiiv_synced_at is null or s.beehiiv_synced_at < $2)
         and not exists (select 1 from coah_beehiiv_jobs j where j.email = s.email)
       order by s.beehiiv_synced_at asc nulls first, s.created_at
       limit $1`,
      [RECONCILE_BATCH, new Date(clock().getTime() - RECHECK_AFTER_MS)],
    );
    for (const row of rows) {
      let found: BeehiivSubscription | null;
      try {
        found = await api(() => client.getByEmail(row.email));
      } catch (error) {
        if (error instanceof Postponed) break;
        summary.errors += 1;
        console.error(`[beehiiv] reconciliation could not check a subscriber: ${describeError(error)}`);
        if (isBeehiivError(error) && error.status === 429) break;
        continue;
      }
      summary.checked += 1;
      const checkedAt = clock();
      if (found && (found.status === null || found.status === "active" || SETTLING_STATUSES.has(found.status))) {
        await setState(db, row.email, "subscribed", found.id ?? undefined, checkedAt);
        if (found.status !== null && !SETTLING_STATUSES.has(found.status)) summary.inStep += 1;
        continue;
      }
      const result = await applyRemoteOptOut(
        db,
        { email: row.email },
        { reason: found ? `status ${found.status}` : "not found", occurredAt: null, gone: !found },
      );
      if (result === "opted_out") summary.optedOut += 1;
    }
    await writeMeta(LAST_RECONCILE_KEY, clock().toISOString());
    return summary;
  };

  const counts = async (): Promise<{ queued: number; failing: number }> => {
    const [row] = await db.query<{ queued: number; failing: number }>(
      `select count(*)::int as queued, count(*) filter (where attempts > 0)::int as failing
       from coah_beehiiv_jobs`,
    );
    return row;
  };

  // ------------------------------------------------------------ webhook

  const handleWebhook: NewsletterSync["handleWebhook"] = async (deliveryId, payload) => {
    // A webhook can be the first request a fresh instance serves.
    await ensureSchema(db);
    const now = clock();
    return db.transaction(async (tx): Promise<WebhookOutcome> => {
      await tx.query(`delete from coah_webhook_deliveries where received_at < $1`, [
        new Date(now.getTime() - WEBHOOK_MEMORY_MS),
      ]);
      const fresh = await tx.query(
        `insert into coah_webhook_deliveries (id, received_at) values ($1, $2)
         on conflict (id) do nothing returning id`,
        [deliveryId, now],
      );
      if (fresh.length === 0) return "duplicate";

      const event = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
      if (event.event_type !== "subscription.deleted") return "ignored_event";

      const data =
        typeof event.data === "object" && event.data !== null ? (event.data as Record<string, unknown>) : {};
      const address = normalizeEmail(data.email);
      const subscriptionId = typeof data.id === "string" && data.id.length <= 200 ? data.id : null;
      if (!address.ok && !subscriptionId) return "unknown_subscriber";
      const timestamp = event.event_timestamp;
      const occurredAt =
        typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0
          ? new Date(timestamp * 1000)
          : null;

      // The opt-out joins this transaction, so the delivery is only marked
      // as handled together with its effect.
      const result = await applyRemoteOptOut(
        tx,
        { email: address.ok ? address.email : null, subscriptionId },
        { reason: "unsubscribed in beehiiv", occurredAt, gone: false },
      );
      return result === "unknown" ? "unknown_subscriber" : result;
    });
  };

  const sync: NewsletterSync = {
    audience,
    webhookEnabled: deps.webhookEnabled,
    isEligible,
    afterChange,
    beforeErase,

    async processFor(emails: readonly string[]) {
      if (emails.length === 0) return { attempted: 0, succeeded: 0, failed: 0, postponed: 0 };
      return runJobs(emails.length * 2, emails);
    },

    async processDue(limit: number) {
      return runJobs(limit, null);
    },

    async runSync(): Promise<SyncSummary> {
      await ensureSchema(db);
      const queuedByBackfill = await backfill();
      const jobs = await runJobs(SYNC_JOB_LIMIT, null);
      const reconciliation = await reconcile();
      await writeMeta(LAST_SYNC_KEY, clock().toISOString());
      const { queued, failing } = await counts();
      return { ok: true, audience, queuedByBackfill, jobs, reconciliation, queued, failing };
    },

    handleWebhook,

    async overview(): Promise<SyncOverview> {
      await ensureSchema(db);
      const [people] = await db.query<{ should_be_there: number; in_step: number; left: number }>(
        `select
           count(*) filter (where status = 'active' and ($1::boolean or newsletter))::int as should_be_there,
           count(*) filter (where status = 'active' and ($1::boolean or newsletter)
                              and beehiiv_state = 'subscribed')::int as in_step,
           count(*) filter (where status = 'active' and ($1::boolean or newsletter)
                              and beehiiv_state = 'unsubscribed')::int as left
         from coah_subscribers`,
        [audience === "all"],
      );
      const [jobs] = await db.query<{
        queued: number;
        failing: number;
        pending_deletes: number;
        failing_deletes: number;
      }>(
        `select
           count(*)::int as queued,
           count(*) filter (where attempts > 0)::int as failing,
           count(*) filter (where action = 'delete')::int as pending_deletes,
           count(*) filter (where action = 'delete' and attempts > 0)::int as failing_deletes
         from coah_beehiiv_jobs`,
      );
      const failing = await db.query<{
        action: JobAction;
        attempts: number;
        last_error: string | null;
        next_attempt_at: Date;
      }>(
        `select action, attempts, last_error, next_attempt_at from coah_beehiiv_jobs
         where attempts > 0
         order by (action = 'delete') desc, attempts desc, next_attempt_at
         limit 20`,
      );
      const date = (value: string | null): Date | null => {
        if (!value) return null;
        const parsed = Date.parse(value);
        return Number.isNaN(parsed) ? null : new Date(parsed);
      };
      const pausedUntil = date(await readMeta(PAUSED_UNTIL_KEY));
      return {
        audience,
        webhookEnabled: deps.webhookEnabled,
        shouldBeThere: people.should_be_there,
        inStep: people.in_step,
        leftThroughBeehiiv: people.left,
        queued: jobs.queued,
        failingCount: jobs.failing,
        failing: failing.map((job) => ({
          action: job.action,
          attempts: job.attempts,
          lastError: job.last_error,
          nextAttemptAt: job.next_attempt_at,
        })),
        pendingDeletes: jobs.pending_deletes,
        failingDeletes: jobs.failing_deletes,
        lastReconcileAt: date(await readMeta(LAST_RECONCILE_KEY)),
        lastSyncAt: date(await readMeta(LAST_SYNC_KEY)),
        pausedUntil: pausedUntil && pausedUntil.getTime() > clock().getTime() ? pausedUntil : null,
      };
    },
  };
  return sync;
}
