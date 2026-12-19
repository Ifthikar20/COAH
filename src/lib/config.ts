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
  };
}
