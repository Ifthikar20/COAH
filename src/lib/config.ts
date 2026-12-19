import "server-only";

/**
 * Runtime configuration, read from environment variables.
 * See .env.example for what each variable does.
 */

export type EmailConfig = {
  provider: "resend";
  apiKey: string;
  /** Sender, e.g. `Core of a Human <hello@your-domain.com>`. The domain must be verified with the provider. */
  from: string;
  replyTo: string | null;
};

/**
 * Who is copied to beehiiv. "newsletter": active subscribers who have the
 * newsletter switched on. "all": every active subscriber, waitlist-only people
 * included, who then receive every post the owner sends to the whole
 * publication: beehiiv has no way to keep an active subscriber off those.
 */
export type BeehiivAudience = "newsletter" | "all";

export type BeehiivConfig = {
  apiKey: string;
  /** `pub_` followed by a UUID, from Settings > Workspace Settings > API in beehiiv. */
  publicationId: string;
  audience: BeehiivAudience;
  /**
   * The webhook signing key: the bytes behind the `whsec_…` secret beehiiv
   * shows for the endpoint. `null` switches the webhook receiver off.
   */
  webhookSecret: Buffer | null;
};

export type AppConfig = {
  isProduction: boolean;
  /** Public origin without a trailing slash, e.g. https://coreofahuman.com. Used for links in emails. */
  siteUrl: string;
  /** Postgres connection string. `null` means: use the embedded database in development, refuse sign-ups in production. */
  databaseUrl: string | null;
  /** Secret used to sign links and to hash IP addresses. `null` means: use a generated secret in development, refuse sign-ups in production. */
  appSecret: string | null;
  /** `null` means confirmation emails are off: addresses are added directly (single opt-in). */
  email: EmailConfig | null;
  /** Password for the owner's overview at /admin and the CSV export at /api/admin/export. `null` disables both. */
  adminPassword: string | null;
  /** The optional copy of the newsletter list in beehiiv. `null` means the connection is off. */
  beehiiv: BeehiivConfig | null;
  /**
   * How many proxies in front of the app append the client address to
   * X-Forwarded-For (see clientIp in src/lib/http.ts). `null`: the proxy
   * overwrites the header (Vercel), so its first entry is the client.
   */
  trustedProxyHops: number | null;
  /** Authorises the scheduled clean-up at /api/cron/purge. `null` switches that route off. */
  cronSecret: string | null;
};

type Env = Record<string, string | undefined>;

const clean = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export const MIN_SECRET_LENGTH = 32;

function resolveSiteUrl(env: Env): string {
  const explicit = clean(env.NEXT_PUBLIC_SITE_URL);
  if (explicit) return explicit.replace(/\/+$/, "");
  // Vercel sets these automatically.
  const vercelHost =
    env.VERCEL_ENV === "production"
      ? clean(env.VERCEL_PROJECT_PRODUCTION_URL)
      : clean(env.VERCEL_URL);
  if (vercelHost) return `https://${vercelHost}`;
  return `http://localhost:${clean(env.PORT) ?? "3000"}`;
}

export const BEEHIIV_PUBLICATION_ID_PATTERN = /^pub_[0-9a-fA-F-]+$/;

/**
 * Configuration problems are reported once per process, not on every request
 * that reads the configuration. The messages name variables, never values.
 */
const reportedProblems = new Set<string>();
function reportOnce(message: string): void {
  if (reportedProblems.has(message)) return;
  reportedProblems.add(message);
  console.error(`[config] ${message}`);
}

/** For tests: report configuration problems again. */
export function resetConfigWarningsForTests(): void {
  reportedProblems.clear();
}

/**
 * Svix signing secrets are "whsec_" followed by the key in base64. Returns
 * the key, or null when the value cannot be one.
 */
function webhookKey(value: string): Buffer | null {
  const encoded = value.startsWith("whsec_") ? value.slice("whsec_".length) : value;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const key = Buffer.from(encoded, "base64");
  return key.length >= 16 ? key : null;
}

function resolveProxyHops(env: Env): number | null {
  const setting = clean(env.TRUSTED_PROXY_HOPS);
  if (!setting) return null;
  const hops = Number(setting);
  if (!Number.isInteger(hops) || hops < 1 || hops > 10) {
    reportOnce("TRUSTED_PROXY_HOPS must be a whole number from 1 to 10, so it is ignored.");
    return null;
  }
  return hops;
}

function resolveBeehiiv(env: Env): BeehiivConfig | null {
  const apiKey = clean(env.BEEHIIV_API_KEY);
  const publicationId = clean(env.BEEHIIV_PUBLICATION_ID);
  const audienceSetting = clean(env.BEEHIIV_AUDIENCE)?.toLowerCase() ?? "newsletter";
  const secretSetting = clean(env.BEEHIIV_WEBHOOK_SECRET);

  if (!apiKey && !publicationId) {
    if (secretSetting) {
      reportOnce("BEEHIIV_WEBHOOK_SECRET is set, but the beehiiv connection is off: set BEEHIIV_API_KEY and BEEHIIV_PUBLICATION_ID.");
    }
    return null;
  }
  if (!apiKey || !publicationId) {
    reportOnce(
      `${apiKey ? "BEEHIIV_PUBLICATION_ID" : "BEEHIIV_API_KEY"} is missing, so the beehiiv connection is off. Set both or neither.`,
    );
    return null;
  }
  if (!BEEHIIV_PUBLICATION_ID_PATTERN.test(publicationId)) {
    reportOnce(
      'BEEHIIV_PUBLICATION_ID does not look like a beehiiv publication id ("pub_" followed by letters, digits and dashes), so the beehiiv connection is off.',
    );
    return null;
  }
  if (audienceSetting !== "newsletter" && audienceSetting !== "all") {
    reportOnce('BEEHIIV_AUDIENCE must be "newsletter" or "all", so the beehiiv connection is off.');
    return null;
  }

  let webhookSecret: Buffer | null = null;
  if (secretSetting) {
    webhookSecret = webhookKey(secretSetting);
    if (!webhookSecret) {
      reportOnce(
        'BEEHIIV_WEBHOOK_SECRET is not a webhook signing secret (it starts with "whsec_"), so the beehiiv webhook is off.',
      );
    }
  }

  return { apiKey, publicationId, audience: audienceSetting, webhookSecret };
}

export function getConfig(env: Env = process.env): AppConfig {
  const apiKey = clean(env.RESEND_API_KEY);
  const from = clean(env.EMAIL_FROM);
  const secret = clean(env.APP_SECRET);

  return {
    isProduction: env.NODE_ENV === "production",
    siteUrl: resolveSiteUrl(env),
    databaseUrl: clean(env.DATABASE_URL) ?? clean(env.POSTGRES_URL),
    appSecret: secret && secret.length >= MIN_SECRET_LENGTH ? secret : null,
    email:
      apiKey && from
        ? { provider: "resend", apiKey, from, replyTo: clean(env.EMAIL_REPLY_TO) }
        : null,
    adminPassword: clean(env.ADMIN_PASSWORD),
    beehiiv: resolveBeehiiv(env),
    trustedProxyHops: resolveProxyHops(env),
    cronSecret: clean(env.CRON_SECRET),
  };
}
