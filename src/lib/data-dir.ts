import "server-only";
import path from "node:path";

/**
 * Where local development keeps its data: the embedded database, the generated
 * secret and the email outbox. Git-ignored, never used in production.
 */
export function devDataDir(): string {
  return path.join(process.cwd(), ".data");
}
