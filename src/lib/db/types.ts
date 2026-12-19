/**
 * The only database surface the application uses. Every query is written once,
 * in the Postgres dialect, and runs unchanged on node-postgres (production)
 * and on PGlite (development and tests).
 *
 * To stay driver-independent, queries cast counts to `::int` (the drivers
 * disagree on how to return bigint) and pass JSON as text cast to `::jsonb`.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  /**
   * Runs `fn` in one transaction: committed when it resolves, rolled back when
   * it throws. Inside `fn`, use the `tx` handle for every query. Calling
   * `tx.transaction` joins the surrounding transaction.
   */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
