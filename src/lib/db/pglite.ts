import "server-only";
import fs from "node:fs";
import type { Transaction } from "@electric-sql/pglite";
import type { Db } from "./types";

/**
 * Postgres compiled to WebAssembly, running inside this process. Used for
 * local development (persisted in `dataDir`) and for tests (in memory when no
 * `dataDir` is given).
 */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  // PGlite does not create missing parent directories; it fails with ENOENT.
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });

  // Loaded on demand: the package is a devDependency, and production (which
  // always uses a real Postgres server) must be able to run without it.
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = new PGlite(dataDir);
  await pglite.waitReady;

  return {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      const result = await pglite.query<T>(sql, params ? [...params] : undefined);
      return result.rows;
    },
    // PGlite has a single connection, so its own transaction API is what keeps
    // other queries out until this one commits or rolls back.
    transaction: (fn) => pglite.transaction((tx) => fn(transactionHandle(tx))),
    close: () => pglite.close(),
  };
}

function transactionHandle(transaction: Transaction): Db {
  const tx: Db = {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      const result = await transaction.query<T>(sql, params ? [...params] : undefined);
      return result.rows;
    },
    transaction: (fn) => fn(tx),
    // Closing is the owner's job; a transaction handle has nothing to close.
    close: async () => {},
  };
  return tx;
}
