import "server-only";
import { isIP } from "node:net";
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

/**
 * What a per-address limit counts against. An IPv4 address is one subscriber
 * line, but a single IPv6 customer usually holds a whole /64 (2^64 addresses),
 * so IPv6 clients are counted by their /64 network: otherwise anyone with one
 * home connection could take a fresh allowance for every request. IPv4 written
 * in IPv6 form (::ffff:192.0.2.1) counts as the IPv4 address.
 */
export function rateLimitSubject(ip: string): string {
  const address = ip.split("%")[0];
  if (isIP(address) !== 6) return address;
  const groups = ipv6Groups(address);
  if (!groups) return address;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(":")}::/64`;
}

/** The eight 16-bit groups of an IPv6 address that `isIP` has already accepted. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase();
  // A trailing dotted IPv4 part stands for the last two groups.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  if (missing < 0 || (tail === null && missing !== 0)) return null;
  const groups = [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups].map((group) =>
    Number.parseInt(group, 16),
  );
  return groups.length === 8 && groups.every((group) => Number.isInteger(group)) ? groups : null;
}
