import "server-only";
import { Pool, type PoolClient } from "pg";
import type { Db } from "./types";

/** A real Postgres server, reached through a small node-postgres pool. */
export function createPgDb(connectionString: string): Db {
  const pool = new Pool({
    connectionString,
    // Sized for serverless: many short-lived instances share the server's
    // connection limit, so each one stays small and gives connections back quickly.
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });

  // An idle connection can die at any time (server restart, network drop). The
  // pool reports that as an "error" event, and an unhandled one stops the process.
  pool.on("error", (error) => {
    console.error("[db] idle connection failed:", error.message);
  });

  return {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      const result = await pool.query(sql, params ? [...params] : undefined);
      return result.rows as T[];
    },

    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let rollbackFailure: Error | undefined;
      try {
        await client.query("begin");
        const result = await fn(transactionHandle(client));
        const { command } = await client.query("commit");
        // If a statement failed and `fn` carried on regardless, Postgres answers
        // COMMIT by rolling back, without raising an error. Reporting success
        // then would be a lie.
        if (command !== "COMMIT") {
          throw new Error("The transaction was rolled back because one of its statements failed.");
        }
        return result;
      } catch (error) {
        try {
          await client.query("rollback");
        } catch (rollbackError) {
          rollbackFailure = rollbackError instanceof Error ? rollbackError : new Error("rollback failed");
        }
        throw error;
      } finally {
        // A connection that could not roll back is in an unknown state: passing
        // the error makes the pool discard it instead of reusing it.
        client.release(rollbackFailure);
      }
    },

    close: () => pool.end(),
  };
}

function transactionHandle(client: PoolClient): Db {
  const tx: Db = {
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      const result = await client.query(sql, params ? [...params] : undefined);
      return result.rows as T[];
    },
    transaction: (fn) => fn(tx),
    // The connection belongs to the surrounding transaction, which releases it.
    close: async () => {},
  };
  return tx;
}
