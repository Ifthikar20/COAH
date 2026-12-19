import { randomUUID } from "node:crypto";
import { createPgDb, createPgliteDb, ensureSchema, type Db } from "@/lib/db";

export type TestDb = { db: Db; close(): Promise<void> };

/**
 * One database per test file.
 *
 * By default that is an in-memory PGlite. With TEST_DATABASE_URL set, the same
 * tests run against a real Postgres server through createPgDb. Vitest runs
 * test files in parallel, so each file gets its own schema on that server;
 * sharing one would let files truncate each other's tables.
 */
export async function openTestDb(): Promise<TestDb> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const db = await createPgliteDb();
    await ensureSchema(db);
    return { db, close: () => db.close() };
  }

  const schema = `coah_test_${randomUUID().replaceAll("-", "")}`;
  const admin = createPgDb(url);
  await admin.query(`create schema ${schema}`);

  // Every connection the pool opens starts with this schema as its search
  // path, so the application's unqualified table names land inside it.
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${schema}`);
  const db = createPgDb(scoped.toString());
  await ensureSchema(db);

  return {
    db,
    async close() {
      await db.close();
      await admin.query(`drop schema ${schema} cascade`);
      await admin.close();
    },
  };
}

/** Empties every table. Run between tests. */
export async function resetDb(db: Db): Promise<void> {
  await db.query(
    `truncate coah_consent_events, coah_subscribers, coah_rate_limits, coah_meta,
      coah_beehiiv_jobs, coah_webhook_deliveries`,
  );
}
