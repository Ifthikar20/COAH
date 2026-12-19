import "server-only";
import { randomBytes } from "node:crypto";
import {
  CONSENT_VERSION,
  consent,
  isTodo,
  legalDocuments,
  operator,
  preferenceWording,
  retention,
} from "@/content/legal";
import { getConfig, type AppConfig } from "@/lib/config";
import { ensureSchema, getDb, type Db } from "@/lib/db";
import { getEmailSender } from "@/lib/email/sender";
import {
  alreadySubscribedEmail,
  confirmationEmail,
  manageLinkEmail,
  welcomeEmail,
} from "@/lib/email/templates";
import type {
  EmailCategory,
  EmailContent,
  EmailSender,
  ManageLinkEmailInput,
  OutgoingEmail,
} from "@/lib/email/types";
import { NotConfiguredError } from "@/lib/errors";
import { describeError } from "@/lib/log";
import { createBeehiivClient } from "@/lib/newsletter/beehiiv";
import {
  createNewsletterSync,
  OPPORTUNISTIC_JOB_LIMIT,
  type NewsletterSync,
} from "@/lib/newsletter/sync";
import {
  hitRateLimit,
  rateLimitSubject,
  refundRateLimit,
  type RateLimitResult,
  type RateLimitRule,
} from "@/lib/ratelimit";
import { getAppSecret } from "@/lib/secret";
import { createIpHasher, createTokens } from "@/lib/tokens";
import { cleanText, maskEmail, normalizeEmail } from "@/lib/validation";
import { ROUTES } from "./contract";
import type { SubscriberExportRow } from "./csv";
import {
  claimEmailSlot,
  findSubscriber,
  lockOrCreateSubscriber,
  lockSubscriber,
  lockSubscriberByEmail,
  recordConsentEvent,
  releaseEmailSlot,
  updateSubscriber,
  type ConsentEventType,
  type EmailSlot,
  type SubscriberRow,
  type SubscriberStatus,
} from "./store";

export type { SubscriberStatus } from "./store";
export type { SubscriberExportRow } from "./csv";
export { toCsv } from "./csv";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Sign-up attempts per hour, per IP address (an IPv6 client by its /64).
 * Requests without a known IP address share one, larger, bucket.
 */
const SIGNUP_LIMIT = { perIp: 10, withoutIp: 60, windowSeconds: 3600 };
/**
 * Sign-ups for the whole site, whoever sends them. Each one sends at most one
 * email, so this caps what a flood of sign-ups from many addresses can make us
 * send (bounces and complaints from mail to strangers would cost the sending
 * domain its reputation). Past it, everyone is asked to try again later.
 */
const SITE_SIGNUP_LIMITS: readonly RateLimitRule[] = [
  { key: "signup:site:hour", limit: 200, windowSeconds: 3600 },
  { key: "signup:site:day", limit: 1000, windowSeconds: 24 * 3600 },
];
/**
 * The shortest time a sign-up takes to answer, when it is set (the real wiring
 * sets SIGNUP_RESPONSE_MS). Whether an email goes out depends on the address,
 * so without it a fast answer would tell a stranger that nothing was sent,
 * which happens for an address that is already on the list.
 */
export const SIGNUP_RESPONSE_MS = 2000;
/** "Email me my link" requests per hour. */
const MANAGE_LINK_LIMIT = { perIp: 5, withoutIp: 30, windowSeconds: 3600 };
/**
 * The "you're already on the list" email, per address. The sign-up form can be
 * submitted for any address by anyone, so this caps how often a stranger can
 * make us write to a subscriber, on top of the general email throttle.
 */
const ALREADY_ON_LIST_EMAIL_LIMIT = { limit: 1, windowSeconds: 24 * 3600 };
/** Wrong passwords for the export and the overview, per IP address. */
const ADMIN_LOGIN_LIMIT = { limit: 10, windowSeconds: 15 * 60 };

const PURGE_INTERVAL_MS = 6 * HOUR_MS;
const RATE_LIMIT_RETENTION_MS = 2 * DAY_MS;
const LAST_PURGE_KEY = "last_purge_at";

const USER_AGENT_MAX_LENGTH = 256;

/** Where mail providers send the RFC 8058 one-click unsubscribe. Must match src/app/api/unsubscribe/route.ts. */
const ONE_CLICK_UNSUBSCRIBE_PATH = "/api/unsubscribe";

/**
 * "double_opt_in": an address joins only after its owner confirms through an emailed link.
 * "single_opt_in": no email can be sent on this deployment, so addresses are added as typed.
 */
export type SignupMode = "double_opt_in" | "single_opt_in";

export type WaitlistServiceDeps = {
  db: Db;
  /** `null` means no email can be sent, which selects single opt-in. */
  emailSender: EmailSender | null;
  /** Signs the emailed links and keys the IP hashes. */
  secret: string;
  /** Public origin, e.g. https://coreofahuman.com. Every emailed link starts with it. */
  siteUrl: string;
  now?: () => Date;
  /**
   * Runs work that must not hold up the response. The default runs it on the
   * spot, which is what tests want; the real wiring hands it to Next.js to run
   * after the response has been sent.
   */
  defer?: (task: () => Promise<void>) => void | Promise<void>;
  /** The copy of the newsletter list in beehiiv. Absent or null: the connection is off and nothing is queued. */
  newsletter?: NewsletterSync | null;
  /**
   * Set when this deployment must not take sign-ups (see productionSignupBlocker).
   * Sign-ups then fail with NotConfiguredError, which the API answers as
   * "unavailable"; links in emails already sent keep working.
   */
  signupBlocker?: string | null;
  /**
   * Every sign-up answer waits until this many milliseconds have passed since
   * the request started, whether or not an email was sent. An email still on
   * its way by then finishes after the answer. Absent or 0: no waiting (tests).
   */
  minSignupResponseMs?: number;
};

/** Where a request came from, for the consent record. */
export type RequestContext = {
  ip: string | null;
  userAgent: string | null;
};

export type SignupInput = {
  /** Already checked and normalised (see parseSignup in request.ts). */
  email: string;
  newsletter: boolean;
  consentVersion: string;
  source: string | null;
  ip: string | null;
  userAgent: string | null;
};

export type SignupResult =
  | { kind: "confirmation_sent" }
  | { kind: "joined" }
  | { kind: "rate_limited"; retryAfterSeconds: number }
  /** The request is saved but the email did not go out. Trying again is safe. */
  | { kind: "email_failed" };

export type ConfirmInspection =
  /** `newsletter` is the choice this link's email described, which is what confirming applies. */
  | { state: "valid"; emailMasked: string; newsletter: boolean }
  | { state: "already_confirmed" }
  | { state: "expired" }
  | { state: "invalid" };

export type ConfirmResult = { state: "confirmed" | "already_confirmed" | "expired" | "invalid" };

export type ManageInspection =
  | {
      state: "valid";
      emailMasked: string;
      status: SubscriberStatus;
      waitlist: boolean;
      newsletter: boolean;
    }
  | { state: "invalid" };

/**
 * `recordKept` says whether a suppression record remains after the opt-out.
 * It is false when nothing is held any more (a sign-up that was never
 * confirmed is removed outright), so there is no data left to offer to delete.
 */
export type UnsubscribeResult = { state: "unsubscribed"; recordKept: boolean } | { state: "invalid" };
/**
 * "terms_required": someone who is not on the list (never confirmed, or
 * unsubscribed) tried to join from the preferences page without the age and
 * Terms statement the sign-up form asks for. "stale": a choice was switched on
 * from a page that showed older wording than CONSENT_VERSION. Either way,
 * nothing was changed.
 */
export type PreferencesResult = { state: "saved" | "terms_required" | "stale" } | UnsubscribeResult;
export type PreferencesRequest = RequestContext & {
  /** The age and Terms box on the preferences page, shown to people who are not on the list. */
  termsAccepted: boolean;
  /**
   * The wording version the page showed (null when the form sent none).
   * Leave it out only where the caller itself shows the current wording.
   */
  consentVersion: string | null;
};
export type EraseResult = { state: "erased" | "invalid" };
export type ManageLinkResult = { kind: "ok" } | { kind: "rate_limited"; retryAfterSeconds: number };
export type PurgeResult = { ran: boolean; pendingRemoved: number; rateLimitsRemoved: number };

/** Counts for the owner's overview page. Never any addresses. */
export type WaitlistOverview = {
  /** Asked to join, not confirmed yet. */
  pending: number;
  /** On the list. */
  active: number;
  /** Opted out; kept only so they are not emailed again. */
  unsubscribed: number;
  /** People on the list who opted in to the newsletter. */
  newsletter: number;
  /** People whose first confirmation fell in the last 7 or 30 days, whatever their status is now. */
  confirmedLast7Days: number;
  confirmedLast30Days: number;
};

export type WaitlistService = {
  readonly mode: SignupMode;
  /** Why this deployment refuses sign-ups, or null when it takes them. */
  readonly signupBlocker: string | null;
  /** The beehiiv connection, or null when it is off. */
  readonly newsletter: NewsletterSync | null;

  /** Handles one accepted sign-up form. The answer is the same whether or not the address was already known. */
  signup(input: SignupInput): Promise<SignupResult>;

  /** Read-only: what the confirmation page should show for this link. */
  inspectConfirmToken(token: unknown): Promise<ConfirmInspection>;
  /** Puts the person on the list. Only ever called from a POST: opening a link must not confirm anything. */
  confirm(token: unknown, context?: RequestContext): Promise<ConfirmResult>;

  /** Read-only: what the preferences and unsubscribe pages should show for this link. */
  inspectManageToken(token: unknown): Promise<ManageInspection>;
  updatePreferences(
    token: unknown,
    preferences: { waitlist: boolean; newsletter: boolean },
    request?: Partial<PreferencesRequest>,
  ): Promise<PreferencesResult>;
  /**
   * Opts the person out of everything. Safe to repeat, and still a success
   * when the record behind a genuine link has already been deleted.
   */
  unsubscribeAll(
    token: unknown,
    method: "link" | "one_click",
    context?: RequestContext,
  ): Promise<UnsubscribeResult>;
  /**
   * Deletes the person's record and their consent history. Safe to repeat: a
   * genuine link whose record is already gone is still "erased".
   */
  erase(token: unknown): Promise<EraseResult>;
  /**
   * Emails a fresh preferences link if the address is on the list or
   * unsubscribed (never to an address that was not confirmed). The answer
   * never says whether it was.
   */
  requestManageLink(input: { email: string; ip: string | null }): Promise<ManageLinkResult>;

  listSubscribers(options: { include: "active" | "all" }): Promise<SubscriberExportRow[]>;
  getOverview(): Promise<WaitlistOverview>;
  /**
   * Enforces the retention periods. Does the work at most once every six
   * hours, however often it is called. Runs from the scheduled job
   * (/api/cron/purge), after sign-ups, and before the overview and the export.
   */
  purgeStale(): Promise<PurgeResult>;

  /**
   * Password guard for the export and the overview. Count every attempt before checking the
   * password, and forgive the ones that turn out to be correct: only wrong
   * passwords use up the allowance, and attempts arriving together cannot slip past it.
   */
  countAdminLoginAttempt(ip: string | null): Promise<RateLimitResult>;
  forgiveAdminLoginAttempt(ip: string | null): Promise<void>;
};

/**
 * Why a production deployment must not take sign-ups yet, or null when it may.
 * Without an email provider nobody could confirm an address, so anyone's
 * address would go on the list as typed; and every email must name the
 * operator and give a postal address and a contact.
 */
export function productionSignupBlocker(
  config: Pick<AppConfig, "isProduction" | "email">,
  details: Pick<typeof operator, "legalName" | "postalAddress" | "contactEmail"> = operator,
): string | null {
  if (!config.isProduction) return null;
  if (!config.email) {
    return "RESEND_API_KEY and EMAIL_FROM are not set, so no confirmation email can be sent.";
  }
  const unfilled = (["legalName", "postalAddress", "contactEmail"] as const).filter((field) =>
    isTodo(details[field]),
  );
  if (unfilled.length > 0) {
    return `operator.${unfilled.join(", operator.")} in src/content/legal.ts must be filled in: every email has to carry them.`;
  }
  return null;
}

/** What an email used up, so that it can be given back if the email cannot be sent. */
type EmailAllowance = {
  slot: EmailSlot;
  /** Set when the email also counted against a rate limit of its own. */
  rateLimitKey?: string;
};

/** What a sign-up asks the address owner to confirm. */
type ConfirmationRequest = {
  event: Extract<
    ConsentEventType,
    | "signup_requested"
    | "resubscribe_requested"
    | "verification_requested"
    | "newsletter_requested"
    | "waitlist_requested"
  >;
  /** The newsletter setting that confirming will apply. */
  newsletter: boolean;
  reason: "signup" | "update";
};

/**
 * What a sign-up for this row asks its owner to confirm. "nothing_new": already
 * on the list with these choices. "opted_out": unsubscribed, and the public
 * form never writes to them again (see requestConfirmation).
 */
function confirmationNeeded(
  row: SubscriberRow,
  wantsNewsletter: boolean,
): ConfirmationRequest | "nothing_new" | "opted_out" {
  switch (row.status) {
    case "pending":
      // Each email confirms the choice it describes; see outstandingNonce.
      return { event: "signup_requested", newsletter: wantsNewsletter, reason: "signup" };
    case "unsubscribed":
      return "opted_out";
    case "active":
      if (!row.verified) {
        return {
          event: "verification_requested",
          newsletter: row.newsletter || wantsNewsletter,
          reason: "signup",
        };
      }
      if (wantsNewsletter && !row.newsletter) {
        return { event: "newsletter_requested", newsletter: true, reason: "update" };
      }
      if (!row.waitlist) {
        // They left the waitlist in their preferences and kept the newsletter.
        // The form is a request to join again; the newsletter stays as it is.
        return { event: "waitlist_requested", newsletter: row.newsletter, reason: "update" };
      }
      return "nothing_new";
  }
}

/**
 * While a confirmation is still waiting, later requests reuse its nonce, so
 * every confirmation email already in the inbox keeps working. (A fresh nonce
 * per request would let anyone break a stranger's link by signing up again.)
 * Each link carries the newsletter choice its own email described, so a later
 * request cannot change what an earlier email confirms.
 */
function outstandingNonce(row: SubscriberRow, now: Date): string | null {
  if (!row.confirm_nonce || !row.confirm_requested_at) return null;
  const age = now.getTime() - row.confirm_requested_at.getTime();
  return age < retention.confirmationLinkDays * DAY_MS ? row.confirm_nonce : null;
}

export function createWaitlistService(deps: WaitlistServiceDeps): WaitlistService {
  const { db, emailSender } = deps;
  const siteUrl = deps.siteUrl.replace(/\/+$/, "");
  /** The site as people know it, for "entered at …" in emails: the origin without its scheme. */
  const siteHost = siteUrl.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/.*$/, "");
  const privacyUrl = `${siteUrl}${ROUTES.privacy}`;
  const clock = deps.now ?? (() => new Date());
  const defer = deps.defer ?? ((task: () => Promise<void>) => task());
  const tokens = createTokens(deps.secret);
  const hashIp = createIpHasher(deps.secret);
  const mode: SignupMode = emailSender ? "double_opt_in" : "single_opt_in";
  const signupBlocker = deps.signupBlocker ?? null;
  const beehiivSync = deps.newsletter ?? null;

  /**
   * After the commit, off the critical path: one attempt at the beehiiv jobs
   * the request just queued, and on sign-ups a few older ones that are due.
   * A failure is recorded on the job and never reaches the visitor.
   */
  const syncAfterCommit = async (emails: readonly string[], retryDue = 0): Promise<void> => {
    if (!beehiivSync || (emails.length === 0 && retryDue === 0)) return;
    await defer(async () => {
      try {
        if (emails.length > 0) await beehiivSync.processFor(emails);
        if (retryDue > 0) await beehiivSync.processDue(retryDue);
      } catch (error) {
        console.error(`[waitlist] the beehiiv sync failed: ${describeError(error)}`);
      }
    });
  };

  const link = (path: string, token: string): string =>
    `${siteUrl}${path}?token=${encodeURIComponent(token)}`;

  const ipRule = (
    bucket: string,
    ip: string | null,
    limits: { perIp: number; withoutIp: number; windowSeconds: number },
  ): RateLimitRule =>
    ip
      ? {
          key: `${bucket}:${hashIp(rateLimitSubject(ip))}`,
          limit: limits.perIp,
          windowSeconds: limits.windowSeconds,
        }
      : { key: `${bucket}:unknown`, limit: limits.withoutIp, windowSeconds: limits.windowSeconds };

  const adminLoginKey = (ip: string | null): string =>
    `admin:${ip ? hashIp(rateLimitSubject(ip)) : "unknown"}`;
  const alreadyOnListKey = (subscriberId: string): string => `already:${subscriberId}`;

  // ---------------------------------------------------------------- emails

  const confirmationMessage = (
    row: SubscriberRow,
    nonce: string,
    request: ConfirmationRequest,
    now: Date,
  ): OutgoingEmail => {
    const token = tokens.signConfirm({
      subscriberId: row.id,
      nonce,
      newsletter: request.newsletter,
      expiresAt: new Date(now.getTime() + retention.confirmationLinkDays * DAY_MS),
    });
    // The manage link is safe to send before the address is confirmed: it
    // only ever goes to the mailbox it is about, so whoever uses it owns it.
    const manageToken = tokens.signManage(row.id);
    const common = {
      confirmUrl: link(ROUTES.confirm, token),
      removeUrl: link(ROUTES.unsubscribe, manageToken),
      requestedAt: now,
      siteHost,
      privacyUrl,
      newsletter: request.newsletter,
      expiresInDays: retention.confirmationLinkDays,
    };
    const content =
      request.reason === "update"
        ? confirmationEmail({
            ...common,
            reason: "update",
            manageUrl: link(ROUTES.preferences, manageToken),
          })
        : confirmationEmail({
            ...common,
            reason: "signup",
            // Only a sign-up that was never confirmed is purged. An earlier
            // opt-out or an unverified membership stays on record.
            deletedAfterDays: row.status === "pending" ? retention.unconfirmedDays : null,
          });
    // No List-Unsubscribe header here: the address is not subscribed to
    // anything yet, and ignoring this email is all it takes to stay that way.
    return {
      ...content,
      to: row.email,
      category: "confirm",
      idempotencyKey: `confirm/${row.id}/${now.getTime()}`,
    };
  };

  /** An email to someone we hold a record for: always carries the one-click unsubscribe headers (RFC 8058). */
  const subscriberMessage = (
    subscriber: Pick<SubscriberRow, "id" | "email">,
    category: Exclude<EmailCategory, "confirm">,
    write: (links: ManageLinkEmailInput) => EmailContent,
    now: Date,
  ): OutgoingEmail => {
    const token = tokens.signManage(subscriber.id);
    return {
      ...write({
        manageUrl: link(ROUTES.preferences, token),
        unsubscribeUrl: link(ROUTES.unsubscribe, token),
        privacyUrl,
      }),
      to: subscriber.email,
      category,
      headers: {
        "List-Unsubscribe": `<${link(ONE_CLICK_UNSUBSCRIBE_PATH, token)}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      idempotencyKey: `${category}/${subscriber.id}/${now.getTime()}`,
    };
  };

  /**
   * Sends, and reports failure instead of throwing. A failed send gives back
   * what it used up, so an email that never left does not block the next try.
   */
  const send = async (
    sender: EmailSender,
    message: OutgoingEmail,
    allowance: EmailAllowance | null,
  ): Promise<boolean> => {
    try {
      await sender.send(message);
      return true;
    } catch (error) {
      console.error(`[waitlist] the ${message.category} email was not sent: ${describeError(error)}`);
      if (allowance) {
        const { slot, rateLimitKey } = allowance;
        await Promise.all([
          releaseEmailSlot(db, slot),
          ...(rateLimitKey ? [refundRateLimit(db, rateLimitKey)] : []),
        ]).catch((releaseError: unknown) => {
          console.error(`[waitlist] could not release an email slot: ${describeError(releaseError)}`);
        });
      }
      return false;
    }
  };

  // --------------------------------------------------------------- sign-up

  /** Where a request came from, as the consent record keeps it: never the IP address itself. */
  const origin = (context: Partial<RequestContext> | undefined): Record<string, unknown> => ({
    ipHash: context?.ip ? hashIp(context.ip) : null,
    userAgent: cleanText(context?.userAgent ?? null, USER_AGENT_MAX_LENGTH),
  });

  const consentDetail = (input: SignupInput): Record<string, unknown> => ({
    mode,
    waitlist: true,
    newsletter: input.newsletter,
    termsAccepted: true,
    // Which Terms and Privacy Policy were in force when the box was ticked.
    termsVersion: legalDocuments.termsLastUpdated,
    privacyVersion: legalDocuments.privacyLastUpdated,
    // The exact sentences shown next to the form, so the record stays
    // meaningful after the wording changes.
    wording: {
      waitlist: consent.waitlist,
      newsletter: consent.newsletter,
      terms: consent.terms,
      footnote: consent.footnote,
    },
    source: input.source,
    ...origin(input),
  });

  /** Double opt-in: records the request and decides which email, if any, goes out after the commit. */
  const requestConfirmation = async (
    tx: Db,
    input: SignupInput,
    now: Date,
  ): Promise<{ message: OutgoingEmail; allowance: EmailAllowance } | null> => {
    const row = await lockOrCreateSubscriber(tx, input, now);
    const request = confirmationNeeded(row, input.newsletter);

    if (request === "opted_out") {
      // They said stop. Anyone can type anyone's address into the form, so it
      // neither emails them nor changes their record: the person can come
      // back through their email preferences (the link in any email from us,
      // or one they ask for on that page). The answer on screen is the usual one.
      return null;
    }

    if (request === "nothing_new") {
      // Already on the list with nothing new to confirm. They still get an
      // email, so the screen can say the same thing for every address, but
      // only once a day: the note tells them nothing new the second time.
      const rateLimitKey = alreadyOnListKey(row.id);
      const daily = await hitRateLimit(tx, { key: rateLimitKey, ...ALREADY_ON_LIST_EMAIL_LIMIT }, now);
      if (!daily.allowed) return null;
      const slot = await claimEmailSlot(tx, row, now);
      if (!slot) {
        // Nothing will be sent after all, so today's note is still available.
        await refundRateLimit(tx, rateLimitKey);
        return null;
      }
      const message = subscriberMessage(
        row,
        "already_subscribed",
        (links) => alreadySubscribedEmail({ ...links, newsletter: row.newsletter }),
        now,
      );
      return { message, allowance: { slot, rateLimitKey } };
    }

    // Claimed first: an address that has had enough email for now gets no
    // email, and then nothing is written either, so repeating the form cannot
    // grow the consent log or keep an unconfirmed sign-up alive.
    const slot = await claimEmailSlot(tx, row, now);
    if (!slot) return null;

    const nonce = outstandingNonce(row, now) ?? randomBytes(16).toString("base64url");
    await updateSubscriber(
      tx,
      row.id,
      {
        pending_newsletter: request.newsletter,
        pending_consent_version: input.consentVersion,
        confirm_nonce: nonce,
        confirm_requested_at: now,
        // Someone who is not on the list has nothing recorded yet, so the row
        // describes this request. For an active subscriber the recorded
        // consent only changes when they confirm.
        ...(row.status === "active"
          ? {}
          : { consent_version: input.consentVersion, source: input.source }),
      },
      now,
    );
    await recordConsentEvent(
      tx,
      {
        subscriberId: row.id,
        type: request.event,
        consentVersion: input.consentVersion,
        detail: consentDetail(input),
      },
      now,
    );

    return { message: confirmationMessage(row, nonce, request, now), allowance: { slot } };
  };

  /** Single opt-in: there is no way to ask the owner, so the address goes on the list as typed. */
  const joinDirectly = async (tx: Db, input: SignupInput, now: Date): Promise<boolean> => {
    const row = await lockOrCreateSubscriber(tx, input, now);
    // An opt-out is never undone by somebody typing the address in.
    if (row.status === "unsubscribed") return false;
    const onList = row.status === "active";
    // The sign-up form can add the newsletter but never removes it.
    const newsletterChoice = onList ? row.newsletter || input.newsletter : input.newsletter;
    await updateSubscriber(
      tx,
      row.id,
      {
        status: "active",
        waitlist: true,
        newsletter: newsletterChoice,
        // Joining afresh without a confirmation is, by definition, unverified.
        verified: onList ? row.verified : false,
        consent_version: input.consentVersion,
        source: onList ? row.source : input.source,
        unsubscribed_at: null,
        // The request is applied right away, so nothing is left waiting.
        pending_newsletter: null,
        pending_consent_version: null,
      },
      now,
    );
    await recordConsentEvent(
      tx,
      {
        subscriberId: row.id,
        type: "joined",
        consentVersion: input.consentVersion,
        detail: consentDetail(input),
      },
      now,
    );
    // Anyone can type any address into the form, so a single opt-in join is
    // not an opt-in proven by the owner of the address: it never brings back
    // an address that unsubscribed in beehiiv, and beehiiv asks for
    // confirmation (the address is unverified).
    return beehiivSync
      ? beehiivSync.afterChange(tx, row, { status: "active", newsletter: newsletterChoice }, { optIn: false }, now)
      : false;
  };

  /**
   * Sends a sign-up's email within the time the answer is allowed to take.
   * Returns false only for an email that failed within that time; one still
   * on its way when the time is up finishes after the answer (a failure then
   * is logged and gives its slot back, like any other).
   */
  const sendWithin = async (
    sender: EmailSender,
    outgoing: { message: OutgoingEmail; allowance: EmailAllowance },
    deadline: number,
  ): Promise<boolean> => {
    const sending = send(sender, outgoing.message, outgoing.allowance);
    if (!deps.minSignupResponseMs) return sending;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeUp = new Promise<"time_up">((resolve) => {
      timer = setTimeout(() => resolve("time_up"), Math.max(0, deadline - Date.now()));
    });
    const first = await Promise.race([sending, timeUp]);
    clearTimeout(timer);
    if (first !== "time_up") return first;
    await defer(async () => {
      await sending;
    });
    return true;
  };

  const signup = async (input: SignupInput): Promise<SignupResult> => {
    if (signupBlocker) throw new NotConfiguredError(signupBlocker);
    // Real time, not the injectable clock: this is about how long the answer takes.
    const deadline = Date.now() + (deps.minSignupResponseMs ?? 0);
    const answer = async (result: SignupResult): Promise<SignupResult> => {
      const wait = deadline - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      return result;
    };

    await ensureSchema(db);
    const now = clock();

    const limit = await hitRateLimit(db, ipRule("signup", input.ip, SIGNUP_LIMIT), now);
    if (!limit.allowed) return { kind: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };
    for (const rule of SITE_SIGNUP_LIMITS) {
      const siteLimit = await hitRateLimit(db, rule, now);
      if (!siteLimit.allowed) {
        console.error(`[waitlist] the site-wide sign-up limit (${rule.key}) is reached; sign-ups are paused`);
        return { kind: "rate_limited", retryAfterSeconds: siteLimit.retryAfterSeconds };
      }
    }

    let queued = false;
    if (!emailSender) {
      queued = await db.transaction((tx) => joinDirectly(tx, input, now));
    } else {
      // The email goes out only after the commit: a confirmation link must
      // never point at a request that was rolled back.
      const outgoing = await db.transaction((tx) => requestConfirmation(tx, input, now));
      // `outgoing` is null when nothing is sent to this address (emailed too
      // much lately, already told today, or unsubscribed). The visitor gets
      // the usual answer, after the usual time, either way.
      if (outgoing && !(await sendWithin(emailSender, outgoing, deadline))) {
        return answer({ kind: "email_failed" });
      }
    }

    await defer(purgeQuietly);
    await syncAfterCommit(queued ? [input.email] : [], OPPORTUNISTIC_JOB_LIMIT);
    return answer({ kind: emailSender ? "confirmation_sent" : "joined" });
  };

  // ---------------------------------------------------------- confirmation

  /** A link whose nonce no longer matches was either used already or replaced. */
  const staleLinkState = (row: SubscriberRow): "already_confirmed" | "invalid" =>
    row.status === "active" && row.verified ? "already_confirmed" : "invalid";

  const inspectConfirmToken = async (token: unknown): Promise<ConfirmInspection> => {
    const verified = tokens.verifyConfirm(token, clock());
    if (!verified.ok) return { state: verified.reason };

    await ensureSchema(db);
    const row = await findSubscriber(db, verified.subscriberId);
    if (!row) return { state: "invalid" };
    // Comparing with === is fine: the nonce arrived inside a token we signed,
    // so the caller cannot vary it to learn the stored value.
    if (row.confirm_nonce !== verified.nonce) return { state: staleLinkState(row) };
    return { state: "valid", emailMasked: maskEmail(row.email), newsletter: verified.newsletter };
  };

  const confirm = async (token: unknown, context?: RequestContext): Promise<ConfirmResult> => {
    const now = clock();
    const verified = tokens.verifyConfirm(token, now);
    if (!verified.ok) return { state: verified.reason };

    await ensureSchema(db);
    const outcome = await db.transaction(async (tx) => {
      const row = await lockSubscriber(tx, verified.subscriberId);
      if (!row) return { state: "invalid" as const };
      if (row.confirm_nonce !== verified.nonce) return { state: staleLinkState(row) };

      // Exactly what this link's email described, whatever was asked for since.
      const newsletter = verified.newsletter;
      const consentVersion = row.pending_consent_version ?? row.consent_version;
      await updateSubscriber(
        tx,
        row.id,
        {
          status: "active",
          verified: true,
          waitlist: true,
          newsletter,
          consent_version: consentVersion,
          // The first confirmation is the one that proved the address.
          confirmed_at: row.confirmed_at ?? now,
          unsubscribed_at: null,
          // Clearing the nonce is what makes every emailed link single-use.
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
          type: "confirmed",
          consentVersion,
          // The confirmation is the owner's own act, so it carries its own
          // evidence: how it was done and from where.
          detail: {
            mode: "double_opt_in",
            method: "confirm_page",
            waitlist: true,
            newsletter,
            previousStatus: row.status,
            ...origin(context),
          },
        },
        now,
      );

      // A confirmation click is an opt-in by the owner of the address, and it
      // is in the consent log.
      const queued = beehiivSync
        ? await beehiivSync.afterChange(tx, row, { status: "active", newsletter }, { optIn: true }, now)
        : false;

      // Welcome people who just joined. Someone who only confirmed a change
      // to what they already receive does not need welcoming again.
      const justJoined = row.status !== "active" || !row.verified;
      return {
        state: "confirmed" as const,
        welcome: justJoined ? { id: row.id, email: row.email, newsletter } : null,
        queued: queued ? row.email : null,
      };
    });

    if (outcome.state === "confirmed" && outcome.welcome && emailSender) {
      const subscriber = outcome.welcome;
      // Best effort and off the critical path: the confirmation has already
      // succeeded, and a slow email provider must not hold up the page.
      await defer(async () => {
        const message = subscriberMessage(
          subscriber,
          "welcome",
          (links) => welcomeEmail({ ...links, newsletter: subscriber.newsletter }),
          now,
        );
        await send(emailSender, message, null);
      });
    }
    if (outcome.state === "confirmed" && outcome.queued) await syncAfterCommit([outcome.queued]);
    return { state: outcome.state };
  };

  // ------------------------------------- preferences, unsubscribe, erasure

  const inspectManageToken = async (token: unknown): Promise<ManageInspection> => {
    const verified = tokens.verifyManage(token);
    if (!verified.ok) return { state: "invalid" };

    await ensureSchema(db);
    const row = await findSubscriber(db, verified.subscriberId);
    if (!row) return { state: "invalid" };
    return {
      state: "valid",
      emailMasked: maskEmail(row.email),
      status: row.status,
      waitlist: row.waitlist,
      newsletter: row.newsletter,
    };
  };

  const unsubscribe = async (
    token: unknown,
    method: "link" | "one_click" | "preferences",
    context?: Partial<RequestContext>,
  ): Promise<UnsubscribeResult> => {
    const verified = tokens.verifyManage(token);
    if (!verified.ok) return { state: "invalid" };

    await ensureSchema(db);
    const now = clock();
    let queued: string | null = null;
    const result = await db.transaction(async (tx): Promise<UnsubscribeResult> => {
      const row = await lockSubscriber(tx, verified.subscriberId);
      // The link is genuine (we signed it), so a missing record means it has
      // already been deleted. There is nobody left to email: the opt-out
      // holds, and saying so keeps links in old emails working.
      if (!row) return { state: "unsubscribed", recordKept: false };

      if (row.status === "pending") {
        // Never confirmed, so the address may well have been typed by somebody
        // else. Its owner asked for it to go: keep nothing, not even a
        // suppression record. The consent events go with the row.
        await tx.query(`delete from coah_subscribers where id = $1`, [row.id]);
        return { state: "unsubscribed", recordKept: false };
      }

      // Mail providers and impatient people repeat this request; a repeat
      // must succeed without rewriting history.
      const nothingLeftToDo =
        row.status === "unsubscribed" && row.confirm_nonce === null && row.pending_newsletter === null;
      if (!nothingLeftToDo) {
        await updateSubscriber(
          tx,
          row.id,
          {
            status: "unsubscribed",
            waitlist: false,
            newsletter: false,
            unsubscribed_at: row.unsubscribed_at ?? now,
            // An unanswered confirmation email must not be able to undo this.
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
            detail: { method, previousStatus: row.status, ...origin(context) },
          },
          now,
        );
        if (
          beehiivSync &&
          (await beehiivSync.afterChange(tx, row, { status: "unsubscribed", newsletter: false }, { optIn: false }, now))
        ) {
          queued = row.email;
        }
      }
      return { state: "unsubscribed", recordKept: true };
    });
    if (queued) await syncAfterCommit([queued]);
    return result;
  };

  const updatePreferences = async (
    token: unknown,
    preferences: { waitlist: boolean; newsletter: boolean },
    request: Partial<PreferencesRequest> = {},
  ): Promise<PreferencesResult> => {
    const { waitlist, newsletter } = preferences;
    if (!waitlist && !newsletter) return unsubscribe(token, "preferences", request);

    const verified = tokens.verifyManage(token);
    if (!verified.ok) return { state: "invalid" };

    await ensureSchema(db);
    const now = clock();
    let queued: string | null = null;
    const result = await db.transaction(async (tx): Promise<PreferencesResult> => {
      const row = await lockSubscriber(tx, verified.subscriberId);
      if (!row) return { state: "invalid" };

      // Joining from here is a sign-up like the form's, and needs the same
      // statement: old enough, and agreeing to the Terms.
      const joining = row.status !== "active";
      if (joining && request.termsAccepted !== true) return { state: "terms_required" };

      // A choice switched on here is a fresh consent, given to the wording on
      // the preferences page, which CONSENT_VERSION covers.
      const added = {
        waitlist: waitlist && (joining || !row.waitlist),
        newsletter: newsletter && (joining || !row.newsletter),
      };
      const optedIn = added.waitlist || added.newsletter;
      const shownVersion = request.consentVersion === undefined ? CONSENT_VERSION : request.consentVersion;
      if (optedIn && shownVersion !== CONSENT_VERSION) return { state: "stale" };

      const unchanged =
        row.status === "active" &&
        row.verified &&
        row.waitlist === waitlist &&
        row.newsletter === newsletter &&
        row.confirm_nonce === null;
      if (!unchanged) {
        await updateSubscriber(
          tx,
          row.id,
          {
            status: "active",
            // Only the mailbox owner has this link, so using it proves the address.
            verified: true,
            waitlist,
            newsletter,
            confirmed_at: row.confirmed_at ?? now,
            unsubscribed_at: null,
            // A choice made here replaces any sign-up still waiting for confirmation.
            confirm_nonce: null,
            pending_newsletter: null,
            pending_consent_version: null,
            ...(optedIn ? { consent_version: CONSENT_VERSION } : {}),
          },
          now,
        );
        await recordConsentEvent(
          tx,
          {
            subscriberId: row.id,
            type: "preferences_updated",
            consentVersion: optedIn ? CONSENT_VERSION : null,
            detail: {
              method: "preferences_page",
              waitlist,
              newsletter,
              previous: { status: row.status, waitlist: row.waitlist, newsletter: row.newsletter },
              ...(optedIn
                ? {
                    added,
                    // The sentences next to the boxes that were ticked.
                    wording: {
                      ...(added.waitlist
                        ? { waitlist: preferenceWording(consent.preferences.waitlist) }
                        : {}),
                      ...(added.newsletter
                        ? { newsletter: preferenceWording(consent.preferences.newsletter) }
                        : {}),
                      ...(joining ? { terms: consent.terms } : {}),
                    },
                    ...(joining
                      ? {
                          termsAccepted: true,
                          termsVersion: legalDocuments.termsLastUpdated,
                          privacyVersion: legalDocuments.privacyLastUpdated,
                        }
                      : {}),
                  }
                : {}),
              ...origin(request),
            },
          },
          now,
        );
        // Only the owner of the mailbox has this link, and the choice is in
        // the consent log: switching the newsletter on, or coming back to the
        // list, is a fresh opt-in.
        const optIn = (newsletter && !row.newsletter) || row.status !== "active";
        if (
          beehiivSync &&
          (await beehiivSync.afterChange(tx, row, { status: "active", newsletter }, { optIn }, now))
        ) {
          queued = row.email;
        }
      }
      return { state: "saved" };
    });
    if (queued) await syncAfterCommit([queued]);
    return result;
  };

  const erase = async (token: unknown): Promise<EraseResult> => {
    const verified = tokens.verifyManage(token);
    if (!verified.ok) return { state: "invalid" };

    await ensureSchema(db);
    // The consent events go with the row (on delete cascade). Nothing is kept,
    // not even a suppression record: that is what the person asked for. That
    // includes the one rate-limit entry that is named after the subscriber.
    let queued: string | null = null;
    await db.transaction(async (tx) => {
      // beehiiv's copy goes too. Until beehiiv confirms, the address stays in
      // the sync queue, and nowhere else.
      if (beehiivSync) {
        const row = await lockSubscriber(tx, verified.subscriberId);
        if (row && (await beehiivSync.beforeErase(tx, row, clock()))) queued = row.email;
      }
      await tx.query(`delete from coah_rate_limits where key = $1`, [
        alreadyOnListKey(verified.subscriberId),
      ]);
      await tx.query(`delete from coah_subscribers where id = $1`, [verified.subscriberId]);
    });
    if (queued) await syncAfterCommit([queued]);
    // The link is genuine (we signed it), so nothing left to delete means it
    // is already deleted: a second press or an old email's link says so too.
    return { state: "erased" };
  };

  const sendManageLink = async (sender: EmailSender, rawEmail: string, now: Date): Promise<void> => {
    try {
      const address = normalizeEmail(rawEmail);
      if (!address.ok) return;

      const outgoing = await db.transaction(async (tx) => {
        const row = await lockSubscriberByEmail(tx, address.email);
        // An address that was never confirmed gets nothing but confirmation
        // emails: anyone may have typed it in.
        if (!row || row.status === "pending") return null;
        const slot = await claimEmailSlot(tx, row, now);
        if (!slot) return null;
        return {
          message: subscriberMessage(row, "manage_link", manageLinkEmail, now),
          allowance: { slot },
        };
      });
      if (outgoing) await send(sender, outgoing.message, outgoing.allowance);
    } catch (error) {
      console.error(`[waitlist] the manage-link request failed: ${describeError(error)}`);
    }
  };

  const requestManageLink = async (input: {
    email: string;
    ip: string | null;
  }): Promise<ManageLinkResult> => {
    await ensureSchema(db);
    const now = clock();

    const limit = await hitRateLimit(db, ipRule("manage", input.ip, MANAGE_LINK_LIMIT), now);
    if (!limit.allowed) return { kind: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

    if (emailSender) {
      // Everything that depends on whether the address is known happens after
      // the response, so neither its content nor its timing gives that away.
      await defer(() => sendManageLink(emailSender, input.email, now));
    }
    return { kind: "ok" };
  };

  // ------------------------------------------------- export and retention

  /** Unconfirmed sign-ups older than this are past their retention period, purged or not. */
  const unconfirmedCutoff = (now: Date): Date =>
    new Date(now.getTime() - retention.unconfirmedDays * DAY_MS);

  const listSubscribers = async (options: {
    include: "active" | "all";
  }): Promise<SubscriberExportRow[]> => {
    await ensureSchema(db);
    await purgeQuietly();
    // An unconfirmed sign-up past its retention period never appears, even
    // before the purge has removed it.
    const rows = await db.query<SubscriberRow>(
      `select * from coah_subscribers
       where ($1::boolean or status = 'active')
         and not (status = 'pending' and coalesce(confirm_requested_at, created_at) < $2)
       order by created_at, email`,
      [options.include === "all", unconfirmedCutoff(clock())],
    );
    return rows.map((row) => {
      const token = tokens.signManage(row.id);
      return {
        email: row.email,
        status: row.status,
        verified: row.verified,
        waitlist: row.waitlist,
        newsletter: row.newsletter,
        consent_version: row.consent_version,
        source: row.source,
        created_at: row.created_at.toISOString(),
        confirmed_at: row.confirmed_at?.toISOString() ?? null,
        unsubscribed_at: row.unsubscribed_at?.toISOString() ?? null,
        beehiiv_state: row.beehiiv_state,
        manage_url: link(ROUTES.preferences, token),
        unsubscribe_url: link(ROUTES.unsubscribe, token),
      };
    });
  };

  const getOverview = async (): Promise<WaitlistOverview> => {
    await ensureSchema(db);
    await purgeQuietly();
    const now = clock();
    const [counts] = await db.query<WaitlistOverview>(
      `select
         count(*) filter (where status = 'pending' and coalesce(confirm_requested_at, created_at) >= $3)::int as "pending",
         count(*) filter (where status = 'active')::int as "active",
         count(*) filter (where status = 'unsubscribed')::int as "unsubscribed",
         count(*) filter (where status = 'active' and newsletter)::int as "newsletter",
         count(*) filter (where confirmed_at >= $1)::int as "confirmedLast7Days",
         count(*) filter (where confirmed_at >= $2)::int as "confirmedLast30Days"
       from coah_subscribers`,
      [new Date(now.getTime() - 7 * DAY_MS), new Date(now.getTime() - 30 * DAY_MS), unconfirmedCutoff(now)],
    );
    return counts;
  };

  const purgeStale = async (): Promise<PurgeResult> => {
    await ensureSchema(db);
    const now = clock();
    const notDue: PurgeResult = { ran: false, pendingRemoved: 0, rateLimitsRemoved: 0 };

    // The usual case, one small read: somebody purged recently.
    const [last] = await db.query<{ value: string }>(`select value from coah_meta where key = $1`, [
      LAST_PURGE_KEY,
    ]);
    if (last && now.getTime() - Date.parse(last.value) < PURGE_INTERVAL_MS) return notDue;

    // Compare-and-set: of all the requests that read the same old value, the
    // database lets exactly one replace it, and only that one does the work.
    const claimed = await db.query(
      `insert into coah_meta as meta (key, value)
       values ($1, $2)
       on conflict (key) do update set value = excluded.value
         where meta.value is not distinct from $3::text
       returning key`,
      [LAST_PURGE_KEY, now.toISOString(), last?.value ?? null],
    );
    if (claimed.length === 0) return notDue;

    const [pending] = await db.query<{ removed: number }>(
      `with gone as (
         delete from coah_subscribers
         where status = 'pending' and coalesce(confirm_requested_at, created_at) < $1
         returning 1
       )
       select count(*)::int as removed from gone`,
      [unconfirmedCutoff(now)],
    );
    const [rateLimits] = await db.query<{ removed: number }>(
      `with gone as (
         delete from coah_rate_limits where window_start < $1 returning 1
       )
       select count(*)::int as removed from gone`,
      [new Date(now.getTime() - RATE_LIMIT_RETENTION_MS)],
    );
    return { ran: true, pendingRemoved: pending.removed, rateLimitsRemoved: rateLimits.removed };
  };

  /** Housekeeping must never turn a successful sign-up into an error. */
  const purgeQuietly = async (): Promise<void> => {
    try {
      await purgeStale();
    } catch (error) {
      console.error(`[waitlist] the retention purge failed: ${describeError(error)}`);
    }
  };

  // -------------------------------------------------------- export access

  const countAdminLoginAttempt = async (ip: string | null): Promise<RateLimitResult> => {
    await ensureSchema(db);
    return hitRateLimit(db, { key: adminLoginKey(ip), ...ADMIN_LOGIN_LIMIT }, clock());
  };

  const forgiveAdminLoginAttempt = async (ip: string | null): Promise<void> => {
    await ensureSchema(db);
    await refundRateLimit(db, adminLoginKey(ip));
  };

  return {
    mode,
    signupBlocker,
    newsletter: beehiivSync,
    signup,
    inspectConfirmToken,
    confirm,
    inspectManageToken,
    updatePreferences,
    unsubscribeAll: (token, method, context) => unsubscribe(token, method, context),
    erase,
    requestManageLink,
    listSubscribers,
    getOverview,
    purgeStale,
    countAdminLoginAttempt,
    forgiveAdminLoginAttempt,
  };
}

// ------------------------------------------------------------------ wiring

/**
 * Hands work to Next.js to run once the response has been sent. `after` only
 * works inside a request, and only where the platform can keep working after
 * responding; where it cannot be used the work is done straight away instead
 * of being dropped.
 */
async function afterResponse(task: () => Promise<void>): Promise<void> {
  const { after } = await import("next/server");
  try {
    after(task);
  } catch {
    await task();
  }
}

async function buildService(): Promise<WaitlistService> {
  const config = getConfig();
  // Before the database, so a deployment without a secret fails without opening connections.
  const secret = getAppSecret(config);
  const db = await getDb();
  const newsletter = config.beehiiv
    ? createNewsletterSync({
        db,
        client: createBeehiivClient({
          apiKey: config.beehiiv.apiKey,
          publicationId: config.beehiiv.publicationId,
        }),
        audience: config.beehiiv.audience,
        siteUrl: config.siteUrl,
        webhookEnabled: config.beehiiv.webhookSecret !== null,
      })
    : null;
  return createWaitlistService({
    db,
    emailSender: getEmailSender(config),
    secret,
    siteUrl: config.siteUrl,
    defer: afterResponse,
    newsletter,
    signupBlocker: productionSignupBlocker(config),
    minSignupResponseMs: SIGNUP_RESPONSE_MS,
  });
}

/**
 * Kept in a module variable on purpose. The expensive, must-be-unique part
 * (the database connection) lives on `globalThis` in src/lib/db; the service
 * around it is cheap, and rebuilding it after a hot reload is what makes edits
 * to this code and to the email templates take effect without a restart.
 */
let current: Promise<WaitlistService> | null = null;

/** The waitlist service for this deployment, built on first use. */
export function getWaitlistService(): Promise<WaitlistService> {
  if (current) return current;

  const building = buildService();
  current = building;
  // A failure (for example a missing secret) is not remembered: the next request tries again.
  building.catch(() => {
    if (current === building) current = null;
  });
  return building;
}

/** For tests: makes the route handlers use `service` (or, with null, the real wiring again). */
export function setWaitlistServiceForTests(service: WaitlistService | null): void {
  current = service ? Promise.resolve(service) : null;
}
