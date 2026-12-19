import "server-only";
import path from "node:path";
import { getConfig } from "@/lib/config";
import { devDataDir } from "@/lib/data-dir";
import { NotConfiguredError } from "@/lib/errors";
import { createPgDb } from "./pg";
import { createPgliteDb } from "./pglite";
import type { Db } from "./types";

export type { Db } from "./types";
export { createPgDb } from "./pg";
export { createPgliteDb } from "./pglite";
export { ensureSchema } from "./schema";
export { NotConfiguredError } from "@/lib/errors";

/**
 * The connection lives on `globalThis`, not in a module variable: in
 * development every hot reload re-evaluates this module, and a module variable
 * would open another pool (or a second embedded database on the same files)
 * each time.
 */
const globalForDb = globalThis as typeof globalThis & { __coahDb?: Promise<Db> };

/** The application's database, opened on first use. */
export function getDb(): Promise<Db> {
  const existing = globalForDb.__coahDb;
  if (existing) return existing;

  const opening = openDb();
  globalForDb.__coahDb = opening;
  // A failed attempt must not be remembered, or every later request would get
  // the same old error instead of trying again.
  opening.catch(() => {
    if (globalForDb.__coahDb === opening) globalForDb.__coahDb = undefined;
  });
  return opening;
}

async function openDb(): Promise<Db> {
  const config = getConfig();
  if (config.databaseUrl) return createPgDb(config.databaseUrl);
  if (!config.isProduction) return createPgliteDb(path.join(devDataDir(), "pglite"));
  throw new NotConfiguredError("No database is configured: set DATABASE_URL.");
}
