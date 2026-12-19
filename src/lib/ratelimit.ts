import "server-only";
import type { Db } from "@/lib/db/types";

export type RateLimitRule = {
  /** What is being counted, e.g. `signup:<ip hash>`. Never put a raw IP address or email in a key. */
  key: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  /** How long until the current window ends. Meaningful when `allowed` is false. */
  retryAfterSeconds: number;
};

/**
 * Counts one attempt against a fixed window and says whether it is within the limit.
 *
 * The check and the count are a single statement: with a separate read and
 * write, requests arriving together would all see the old count and all pass.
 */
export async function hitRateLimit(db: Db, rule: RateLimitRule, now: Date): Promise<RateLimitResult> {
  const windowMs = rule.windowSeconds * 1000;
  const expiredIfStartedBy = new Date(now.getTime() - windowMs);

  const [bucket] = await db.query<{ window_start: Date; count: number }>(
    `insert into coah_rate_limits as bucket (key, window_start, count)
     values ($1, $2, 1)
     on conflict (key) do update set
       window_start = case when bucket.window_start <= $3 then excluded.window_start else bucket.window_start end,
       count = case when bucket.window_start <= $3 then 1 else bucket.count + 1 end
     returning window_start, count`,
    [rule.key, now, expiredIfStartedBy],
  );

  const msLeft = bucket.window_start.getTime() + windowMs - now.getTime();
  return {
    allowed: bucket.count <= rule.limit,
    retryAfterSeconds: Math.min(rule.windowSeconds, Math.max(1, Math.ceil(msLeft / 1000))),
  };
}

/** Gives back one attempt counted by `hitRateLimit`, for attempts that should not count after all. */
export async function refundRateLimit(db: Db, key: string): Promise<void> {
  await db.query(`update coah_rate_limits set count = count - 1 where key = $1 and count > 0`, [key]);
}
