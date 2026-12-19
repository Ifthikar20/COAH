import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_VERSION } from "@/content/legal";
import type { Db } from "@/lib/db";
import { isNotConfiguredError } from "@/lib/errors";
import type { OutgoingEmail } from "@/lib/email/types";
import { getWaitlistService, setWaitlistServiceForTests } from "@/lib/waitlist/service";
import { createTestService } from "./helpers/service";

/**
 * getWaitlistService() with nothing injected: the wiring a real deployment
 * uses. Run from a temporary project directory so the development data
 * (.data/) lands there and not in the repository.
 */

const globalForDb = globalThis as typeof globalThis & { __coahDb?: Promise<Db> };
let projectDir: string;

beforeEach(() => {
  projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "coah-wiring-"));
  vi.spyOn(process, "cwd").mockReturnValue(projectDir);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const name of [
    "DATABASE_URL",
    "POSTGRES_URL",
    "APP_SECRET",
    "RESEND_API_KEY",
    "EMAIL_FROM",
    "NEXT_PUBLIC_SITE_URL",
    "VERCEL_URL",
    "PORT",
    "BEEHIIV_API_KEY",
    "BEEHIIV_PUBLICATION_ID",
    "BEEHIIV_AUDIENCE",
    "BEEHIIV_WEBHOOK_SECRET",
  ]) {
    vi.stubEnv(name, "");
  }
});

afterEach(async () => {
  setWaitlistServiceForTests(null);
  const open = globalForDb.__coahDb;
  globalForDb.__coahDb = undefined;
  if (open) await open.then((db) => db.close()).catch(() => {});
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(projectDir, { recursive: true, force: true });
});

function outbox(): OutgoingEmail[] {
  const dir = path.join(projectDir, ".data", "outbox");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .sort()
    .map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as OutgoingEmail);
}

describe("getWaitlistService in development", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it("works with no configuration at all: embedded database, generated secret, emails in the outbox", async () => {
    const service = await getWaitlistService();
    expect(service.mode).toBe("double_opt_in");

    const result = await service.signup({
      email: "dev@example.com",
      newsletter: true,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: "127.0.0.1",
      userAgent: "wiring-test",
    });
    expect(result).toEqual({ kind: "confirmation_sent" });

    expect(fs.existsSync(path.join(projectDir, ".data", "pglite"))).toBe(true);
    expect(fs.readFileSync(path.join(projectDir, ".data", "dev-secret"), "utf8")).toMatch(/^[0-9a-f]{96}$/);

    // The confirmation link from the outbox works, on the default local origin.
    const [confirmation] = outbox();
    expect(confirmation).toMatchObject({ to: "dev@example.com", category: "confirm" });
    const link = /http:\/\/localhost:3000\/confirm\?token=([A-Za-z0-9._%-]+)/.exec(confirmation.text);
    expect(link).not.toBeNull();
    const token = decodeURIComponent(link?.[1] ?? "");
    expect(await service.inspectConfirmToken(token)).toEqual({
      state: "valid",
      emailMasked: "d•••@example.com",
      newsletter: true,
    });

    // Outside a Next.js request there is no "after the response", so the
    // deferred welcome email is sent on the spot instead of being dropped.
    expect(await service.confirm(token)).toEqual({ state: "confirmed" });
    expect(outbox().map((message) => message.category).sort()).toEqual(["confirm", "welcome"]);
  });

  it("leaves the beehiiv connection off unless both of its settings are present", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const service = await getWaitlistService();
    expect(service.newsletter).toBeNull();

    await service.signup({
      email: "dev@example.com",
      newsletter: true,
      consentVersion: CONSENT_VERSION,
      source: "home",
      ip: "127.0.0.1",
      userAgent: "wiring-test",
    });
    const link = /http:\/\/localhost:3000\/confirm\?token=([A-Za-z0-9._%-]+)/.exec(outbox()[0].text);
    expect(await service.confirm(decodeURIComponent(link?.[1] ?? ""))).toEqual({ state: "confirmed" });

    const db = await globalForDb.__coahDb;
    const [jobs] = (await db?.query<{ n: number }>(`select count(*)::int as n from coah_beehiiv_jobs`)) ?? [];
    expect(jobs?.n).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("connects to beehiiv when the API key and the publication id are set", async () => {
    vi.stubEnv("BEEHIIV_API_KEY", "bh_key");
    vi.stubEnv("BEEHIIV_PUBLICATION_ID", "pub_00000000-0000-4000-8000-000000000001");
    vi.stubEnv("BEEHIIV_AUDIENCE", "all");

    const service = await getWaitlistService();

    expect(service.newsletter?.audience).toBe("all");
    expect(service.newsletter?.webhookEnabled).toBe(false);
  });

  it("builds the service once", async () => {
    const first = getWaitlistService();
    expect(getWaitlistService()).toBe(first);
    expect(await getWaitlistService()).toBe(await first);
  });

  it("uses the configured site URL for links", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://coreofahuman.example/");

    const service = await getWaitlistService();
    await service.signup({
      email: "dev@example.com",
      newsletter: false,
      consentVersion: CONSENT_VERSION,
      source: null,
      ip: null,
      userAgent: null,
    });

    expect(outbox()[0].text).toContain("https://coreofahuman.example/confirm?token=");
  });
});

describe("getWaitlistService in production", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
  });

  it("refuses to start without a secret or a database, and tries again next time", async () => {
    const noSecret = await getWaitlistService().catch((error: unknown) => error);
    expect(isNotConfiguredError(noSecret)).toBe(true);
    expect((noSecret as Error).message).toContain("APP_SECRET");

    // A secret that is too short does not count.
    vi.stubEnv("APP_SECRET", "too-short");
    expect(isNotConfiguredError(await getWaitlistService().catch((error: unknown) => error))).toBe(true);

    vi.stubEnv("APP_SECRET", "s".repeat(40));
    const noDatabase = await getWaitlistService().catch((error: unknown) => error);
    expect(isNotConfiguredError(noDatabase)).toBe(true);
    expect((noDatabase as Error).message).toContain("DATABASE_URL");

    // Nothing was written to disk on the way.
    expect(fs.readdirSync(projectDir)).toEqual([]);

    // Once it is configured, the same process recovers without a restart.
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@db.invalid:5432/app");
    const service = await getWaitlistService();
    // No email provider is configured, so production runs in single opt-in mode.
    expect(service.mode).toBe("single_opt_in");
  });

  it("uses double opt-in when the email provider is configured", async () => {
    vi.stubEnv("APP_SECRET", "s".repeat(40));
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@db.invalid:5432/app");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "Core of a Human <hello@coah.test>");

    expect((await getWaitlistService()).mode).toBe("double_opt_in");
  });
});

describe("setWaitlistServiceForTests", () => {
  it("replaces the service until it is reset", async () => {
    const injected = createTestService({} as Db).service;

    setWaitlistServiceForTests(injected);
    expect(await getWaitlistService()).toBe(injected);

    vi.stubEnv("NODE_ENV", "production");
    setWaitlistServiceForTests(null);
    await expect(getWaitlistService()).rejects.toSatisfy(isNotConfiguredError);
  });
});
