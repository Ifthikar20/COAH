import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPgDb, createPgliteDb, ensureSchema, getDb, NotConfiguredError, type Db } from "@/lib/db";
import { isNotConfiguredError } from "@/lib/errors";
import { getAppSecret } from "@/lib/secret";
import { openTestDb, resetDb, type TestDb } from "./helpers/db";

let testDb: TestDb;
let db: Db;

beforeAll(async () => {
  testDb = await openTestDb();
  db = testDb.db;
});
afterAll(() => testDb.close());
beforeEach(() => resetDb(db));

describe("Db", () => {
  it("returns the same JavaScript types on every driver", async () => {
    const moment = new Date("2026-12-19T12:34:56.789Z");
    const [row] = await db.query<Record<string, unknown>>(
      `select $1::timestamptz as moment,
              $2::jsonb as document,
              $3::boolean as flag,
              $4::int as small,
              $5::text as nothing,
              (select count(*)::int from coah_subscribers) as counted`,
      [moment, JSON.stringify({ a: [1, "two"], nested: { ok: true } }), true, 7, null],
    );

    expect(row).toEqual({
      moment,
      document: { a: [1, "two"], nested: { ok: true } },
      flag: true,
      small: 7,
      nothing: null,
      counted: 0,
    });
  });

  it("commits a transaction that resolves", async () => {
    const result = await db.transaction(async (tx) => {
      await tx.query(`insert into coah_meta (key, value) values ('a', '1')`);
      return "done";
    });

    expect(result).toBe("done");
    expect(await db.query(`select key, value from coah_meta`)).toEqual([{ key: "a", value: "1" }]);
  });

  it("rolls back a transaction that throws, and passes the error on", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`insert into coah_meta (key, value) values ('a', '1')`);
        throw new Error("changed my mind");
      }),
    ).rejects.toThrow("changed my mind");

    expect(await db.query(`select key from coah_meta`)).toEqual([]);
    // The connection is usable afterwards.
    expect(await db.query(`select 1 as one`)).toEqual([{ one: 1 }]);
  });

  it("rolls back when a statement fails", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`insert into coah_meta (key, value) values ('a', '1')`);
        await tx.query(`insert into coah_meta (key, value) values ('a', 'duplicate key')`);
      }),
    ).rejects.toThrow();

    expect(await db.query(`select key from coah_meta`)).toEqual([]);
  });

  it("never reports success for a transaction that could not commit", async () => {
    // A statement fails, and the callback carries on as if nothing happened.
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`insert into coah_meta (key, value) values ('a', '1')`);
        await tx.query(`select * from table_that_does_not_exist`).catch(() => {});
        return "looked fine";
      }),
    ).rejects.toThrow();

    expect(await db.query(`select key from coah_meta`)).toEqual([]);
    expect(await db.query(`select 1 as one`)).toEqual([{ one: 1 }]);
  });

  it("joins the surrounding transaction when nested", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(async (inner) => {
          await inner.query(`insert into coah_meta (key, value) values ('inner', '1')`);
        });
        throw new Error("outer fails");
      }),
    ).rejects.toThrow("outer fails");

    expect(await db.query(`select key from coah_meta`)).toEqual([]);
  });
});

describe("schema", () => {
  it("adds the beehiiv columns to a database created before them, keeping its rows", async () => {
    const old = await createPgliteDb();
    try {
      await old.query(`create table coah_subscribers (
        id uuid primary key, email text not null, status text not null, verified boolean not null default false,
        waitlist boolean not null default false, newsletter boolean not null default false,
        consent_version text not null, source text, pending_newsletter boolean, pending_consent_version text,
        confirm_nonce text, confirm_requested_at timestamptz, email_sends_window_start timestamptz,
        email_sends_in_window integer not null default 0, last_email_sent_at timestamptz,
        created_at timestamptz not null, updated_at timestamptz not null, confirmed_at timestamptz,
        unsubscribed_at timestamptz, constraint coah_subscribers_email_key unique (email))`);
      await old.query(
        `insert into coah_subscribers (id, email, status, consent_version, created_at, updated_at)
         values ('00000000-0000-4000-8000-000000000001', 'old@example.com', 'active', 'v1', now(), now())`,
      );

      await ensureSchema(old);

      expect(
        await old.query(`select email, beehiiv_state, beehiiv_subscription_id, beehiiv_synced_at from coah_subscribers`),
      ).toEqual([
        { email: "old@example.com", beehiiv_state: "none", beehiiv_subscription_id: null, beehiiv_synced_at: null },
      ]);
      await expect(
        old.query(`update coah_subscribers set beehiiv_state = 'maybe'`),
      ).rejects.toThrow();
    } finally {
      await old.close();
    }
  });

  it("creates every table", async () => {
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = current_schema() and table_name like 'coah_%'
       order by table_name`,
    );
    expect(tables.map((table) => table.table_name)).toEqual([
      "coah_beehiiv_jobs",
      "coah_consent_events",
      "coah_meta",
      "coah_rate_limits",
      "coah_subscribers",
      "coah_webhook_deliveries",
    ]);
  });

  it("enforces one row per email address and the known statuses", async () => {
    const insert = (id: string, email: string, status: string) =>
      db.query(
        `insert into coah_subscribers (id, email, status, consent_version, created_at, updated_at)
         values ($1, $2, $3, 'v', $4, $4)`,
        [id, email, status, new Date()],
      );

    await insert("00000000-0000-4000-8000-000000000001", "a@example.com", "pending");
    await expect(
      insert("00000000-0000-4000-8000-000000000002", "a@example.com", "pending"),
    ).rejects.toThrow(/coah_subscribers_email_key/);
    await expect(
      insert("00000000-0000-4000-8000-000000000003", "b@example.com", "banned"),
    ).rejects.toThrow();
  });

  it("is safe to ask for again, and remembers that it is done", async () => {
    const queries = vi.spyOn(db, "transaction");

    await ensureSchema(db);
    await Promise.all([ensureSchema(db), ensureSchema(db)]);

    // Already created for this Db when the test file opened it: no further work.
    expect(queries).not.toHaveBeenCalled();
    queries.mockRestore();
  });

  it("forgets a failed attempt, so the next call tries again", async () => {
    let attempts = 0;
    const flaky: Db = {
      query: async () => [],
      async transaction(fn) {
        attempts += 1;
        if (attempts === 1) throw new Error("database is waking up");
        return fn(flaky);
      },
      close: async () => {},
    };

    await expect(ensureSchema(flaky)).rejects.toThrow("database is waking up");
    await expect(ensureSchema(flaky)).resolves.toBeUndefined();
    await ensureSchema(flaky);
    expect(attempts).toBe(2);
  });

  // Needs several real connections; PGlite has exactly one.
  it.skipIf(!process.env.TEST_DATABASE_URL)(
    "survives several instances creating it at the same moment",
    async () => {
      const url = new URL(process.env.TEST_DATABASE_URL ?? "");
      const schema = `coah_race_${Date.now()}`;
      const admin = createPgDb(url.toString());
      await admin.query(`create schema ${schema}`);
      url.searchParams.set("options", `-c search_path=${schema}`);
      const instances = Array.from({ length: 5 }, () => createPgDb(url.toString()));

      try {
        await Promise.all(instances.map((instance) => ensureSchema(instance)));
        const [{ n }] = await instances[0].query<{ n: number }>(
          `select count(*)::int as n from information_schema.tables
           where table_schema = $1 and table_name like 'coah_%'`,
          [schema],
        );
        expect(n).toBe(4);
      } finally {
        await Promise.all(instances.map((instance) => instance.close()));
        await admin.query(`drop schema ${schema} cascade`);
        await admin.close();
      }
    },
  );
});

describe("getDb", () => {
  const globalForDb = globalThis as typeof globalThis & { __coahDb?: Promise<Db> };
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "coah-db-"));
    vi.spyOn(process, "cwd").mockReturnValue(workDir);
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
  });
  afterEach(async () => {
    const open = globalForDb.__coahDb;
    globalForDb.__coahDb = undefined;
    if (open) await open.then((opened) => opened.close()).catch(() => {});
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it("refuses to run in production without a database, and does not remember the failure", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const error = await getDb().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NotConfiguredError);
    expect(isNotConfiguredError(error)).toBe(true);
    // Nothing was created on disk either.
    expect(fs.readdirSync(workDir)).toEqual([]);

    // Once the configuration is fixed, the next call succeeds.
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@db.invalid:5432/app");
    const fixed = await getDb();
    expect(fixed).toBeDefined();
    expect(await getDb()).toBe(fixed);
  });

  it("uses the configured server when there is one, and is a singleton", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://user:secret@db.invalid:5432/app");

    const first = getDb();
    expect(getDb()).toBe(first);
    await expect(first).resolves.toBeDefined();
    expect(fs.readdirSync(workDir)).toEqual([]);
  });

  it("uses an embedded database under .data in development", async () => {
    vi.stubEnv("NODE_ENV", "development");

    const embedded = await getDb();
    await ensureSchema(embedded);
    await embedded.query(`insert into coah_meta (key, value) values ('kept', 'yes')`);

    expect(fs.existsSync(path.join(workDir, ".data", "pglite"))).toBe(true);
    expect(await embedded.query(`select value from coah_meta where key = 'kept'`)).toEqual([
      { value: "yes" },
    ]);
  });
});

describe("getAppSecret", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "coah-secret-")), ".data");
  });
  afterEach(() => {
    fs.rmSync(path.dirname(dataDir), { recursive: true, force: true });
  });

  it("uses the configured secret", () => {
    const configured = "c".repeat(40);
    expect(getAppSecret({ appSecret: configured, isProduction: true }, dataDir)).toBe(configured);
    expect(getAppSecret({ appSecret: configured, isProduction: false }, dataDir)).toBe(configured);
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  it("refuses to invent one in production", () => {
    expect(() => getAppSecret({ appSecret: null, isProduction: true }, dataDir)).toThrow(
      NotConfiguredError,
    );
    expect(fs.existsSync(dataDir)).toBe(false);
  });

  it("generates one for development and keeps using it", () => {
    const first = getAppSecret({ appSecret: null, isProduction: false }, dataDir);

    // 48 random bytes, as hex.
    expect(first).toMatch(/^[0-9a-f]{96}$/);
    const file = path.join(dataDir, "dev-secret");
    expect(fs.readFileSync(file, "utf8")).toBe(first);
    // Readable by the owner only.
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    expect(getAppSecret({ appSecret: null, isProduction: false }, dataDir)).toBe(first);
  });

  it("generates a different secret for a different project directory", () => {
    const other = path.join(path.dirname(dataDir), "other", ".data");
    expect(getAppSecret({ appSecret: null, isProduction: false }, other)).not.toBe(
      getAppSecret({ appSecret: null, isProduction: false }, dataDir),
    );
  });

  it("explains what to do when the stored secret is unusable", () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "dev-secret"), "short");

    expect(() => getAppSecret({ appSecret: null, isProduction: false }, dataDir)).toThrow(
      /empty or too short/,
    );
  });
});
