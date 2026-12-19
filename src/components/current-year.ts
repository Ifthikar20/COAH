"use cache";

import { cacheLife } from "next/cache";

/**
 * Pages are prerendered, and the clock is not available during a prerender. Caching
 * the year keeps the footer in the static shell; a daily refresh is enough to roll
 * the copyright line over within a day of the new year.
 *
 * This lives in its own "use cache" file, not inline in the footer: the footer is
 * reachable from primitives.tsx, and an inline cached function would stop any
 * Client Component that imports primitives.tsx from compiling.
 */
export async function getCurrentYear(): Promise<number> {
  cacheLife("days");
  return new Date().getFullYear();
}
