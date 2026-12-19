import { CONSENT_VERSION } from "@/content/legal";
import type { BeehiivAudience } from "@/lib/config";
import type { Db } from "@/lib/db";
import { createMemorySender, type MemorySender } from "@/lib/email/sender";
import type { OutgoingEmail } from "@/lib/email/types";
import { createBeehiivClient } from "@/lib/newsletter/beehiiv";
import { createNewsletterSync, type NewsletterSync } from "@/lib/newsletter/sync";
import { createTokens } from "@/lib/tokens";
import {
  createWaitlistService,
  type SignupInput,
  type WaitlistService,
  type WaitlistServiceDeps,
} from "@/lib/waitlist/service";
import type { SubscriberRow } from "@/lib/waitlist/store";
import { API_KEY, PUBLICATION_ID, type FakeBeehiiv } from "./beehiiv";

export const SITE_URL = "https://coah.test";
/** What the service derives from SITE_URL for the emails. */
export const SITE_HOST = "coah.test";
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const SECRET = "test-secret-0123456789abcdef0123456789abcdef";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type TestClock = {
  now(): Date;
  advance(ms: number): void;
};

/** A clock that only moves when a test moves it. */
export function createClock(start = "2026-12-19T12:00:00.000Z"): TestClock {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    advance(ms) {
      current += ms;
    },
  };
}

export type TestService = {
  service: WaitlistService;
  sender: MemorySender;
  clock: TestClock;
  /** Present when the service was built with a beehiiv connection. */
  sync: NewsletterSync | null;
};

export type TestBeehiivOptions = {
  fake: FakeBeehiiv;
  audience?: BeehiivAudience;
  webhookEnabled?: boolean;
};

/** A newsletter sync over `db`, talking to the fake beehiiv. */
export function createTestSync(db: Db, clock: TestClock, options: TestBeehiivOptions): NewsletterSync {
  return createNewsletterSync({
    db,
    client: createBeehiivClient({
      apiKey: API_KEY,
      publicationId: PUBLICATION_ID,
      fetch: options.fake.fetch,
      now: clock.now,
    }),
    audience: options.audience ?? "newsletter",
    siteUrl: SITE_URL,
    webhookEnabled: options.webhookEnabled ?? false,
    now: clock.now,
  });
}

/**
 * A service over `db` with a memory mailbox and a controllable clock.
 * `emails: false` builds it without a sender, which is single opt-in mode.
 */
export function createTestService(
  db: Db,
  options: {
    emails?: boolean;
    clock?: TestClock;
    defer?: WaitlistServiceDeps["defer"];
    /** Connects the service to the fake beehiiv. Without it the connection is off. */
    beehiiv?: TestBeehiivOptions;
    signupBlocker?: string | null;
    minSignupResponseMs?: number;
  } = {},
): TestService {
  const clock = options.clock ?? createClock();
  const sender = createMemorySender();
  const sync = options.beehiiv ? createTestSync(db, clock, options.beehiiv) : null;
  const service = createWaitlistService({
    db,
    emailSender: options.emails === false ? null : sender,
    secret: SECRET,
    siteUrl: SITE_URL,
    now: clock.now,
    defer: options.defer,
    newsletter: sync,
    signupBlocker: options.signupBlocker,
    minSignupResponseMs: options.minSignupResponseMs,
  });
  return { service, sender, clock, sync };
}

/** A valid sign-up; override what the test is about. */
export function signupInput(overrides: Partial<SignupInput> = {}): SignupInput {
  return {
    email: "ada@example.com",
    newsletter: false,
    consentVersion: CONSENT_VERSION,
    source: "home",
    ip: "203.0.113.7",
    userAgent: "vitest",
    ...overrides,
  };
}

/** Pulls the token out of a link in an email's plain text, the way a recipient would click it. */
export function tokenFrom(
  message: OutgoingEmail,
  page: "confirm" | "preferences" | "unsubscribe",
): string {
  const match = new RegExp(`${SITE_URL}/${page}\\?token=([A-Za-z0-9._%-]+)`).exec(message.text);
  if (!match) throw new Error(`The ${message.category} email has no ${page} link.`);
  return decodeURIComponent(match[1]);
}

/** Tokens signed with the test secret, for tests that do not go through an email. */
export const tokens = createTokens(SECRET);

export async function findByEmail(db: Db, email: string): Promise<SubscriberRow | undefined> {
  const rows = await db.query<SubscriberRow>(`select * from coah_subscribers where email = $1`, [
    email,
  ]);
  return rows[0];
}

export async function getByEmail(db: Db, email: string): Promise<SubscriberRow> {
  const row = await findByEmail(db, email);
  if (!row) throw new Error(`No subscriber row for ${email}.`);
  return row;
}

export type EventRow = {
  type: string;
  occurred_at: Date;
  consent_version: string | null;
  detail: Record<string, unknown>;
};

/** A subscriber's consent events, oldest first. */
export async function eventsFor(db: Db, email: string): Promise<EventRow[]> {
  return db.query<EventRow>(
    `select e.type, e.occurred_at, e.consent_version, e.detail
     from coah_consent_events e
     join coah_subscribers s on s.id = e.subscriber_id
     where s.email = $1
     order by e.occurred_at, e.type`,
    [email],
  );
}

export async function countRows(db: Db, table: string): Promise<number> {
  const [row] = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
  return row.n;
}
