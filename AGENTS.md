# Core of a Human — project notes for coding agents

A small Next.js (App Router, TypeScript) site: one page with a centered sign-up card
(waitlist + optional newsletter), the consent flows behind it, and the legal pages.

- **No images, no third parties.** The page is typography only. Nothing is loaded from other
  origins (no analytics, embeds or remote fonts), which is why there is no cookie banner. Keep it that way.
- **Consent is the product.** Never pre-tick the newsletter box, never bundle it with the waitlist,
  never reveal whether an address is already on the list, and keep unsubscribing one click away.
  If you change any wording in `src/content/legal.ts`, bump `CONSENT_VERSION`.
- **Where things live**
  - `src/content/` — brand facts, consent wording, operator details (the `[[TODO: …]]` values).
  - `src/lib/waitlist/` — sign-up, confirmation, preferences, unsubscribe, erasure. `contract.ts` is shared with the browser.
  - `src/lib/db/` — Postgres access. `DATABASE_URL` in production, an embedded Postgres (PGlite, in `.data/`) in development and tests.
  - `src/lib/email/` — templates and senders.
  - `src/app/api/` — thin route handlers over the library code.
  - `tests/` — Vitest. Run `npm test`.
- **Checks before you finish:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- This project runs with Cache Components enabled (`next.config.ts`): anything that reads the request
  (`searchParams`, `headers()`, `cookies()`), the database, the clock or randomness inside a page must sit
  inside `<Suspense>`; `export const dynamic` / `runtime` are not supported.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
