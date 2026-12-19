# Core of a Human — project notes for coding agents

A small Next.js (App Router, TypeScript) site for a pre-launch community: Home, About, Channels,
Newsletter and Contact pages, a sign-up card (waitlist + optional newsletter) with the consent flows
behind it, and the legal pages.

- **Look and motion follow one reference** (studiomodulo.framer.website, a Framer template): giant titles,
  label-left / content-right sections, flat grey panels, a black footer with a giant `[COAH]` wordmark,
  Framer-style springs. Copy none of its text, images or code. Where the summary of it lives in the code:
  - design tokens (type, spacing, colours, radii) at the top of `src/app/globals.css`;
  - layout blocks (sections, panels, details rows, questions, closing panel) in `src/components/blocks.tsx`;
  - motion primitives in `src/components/motion` (read the notes at the top of `index.tsx`), their CSS in
    `src/app/styles/motion.css`. The runtime (`engine.ts`) only uses the Web Animations API: it never
    writes attributes or styles on React's elements, so hydration stays clean. Every effect is off under
    "reduce motion", and with JavaScript off everything is simply shown.
  - smooth wheel scrolling is lenis, on mouse/trackpad only; switch: `motion.smoothScroll` in `src/content/site.ts`.
- **Exactly one photograph:** the sky behind the sign-up card (`src/components/SignupPanel.tsx`, files in
  `public/images/signup-panel/`). The panel hugs the card and is never full-screen; the form is never
  hidden, scaled or moved by scrolling. No other images.
- **No third parties.** Nothing is loaded from other origins (no analytics, embeds or remote fonts; Inter
  and IBM Plex Mono are self-hosted in `src/app/fonts/`), which is why there is no cookie banner. Keep it that way.
- **Consent is the product.** Never pre-tick the newsletter box, never bundle it with the waitlist,
  never reveal whether an address is already on the list, and keep unsubscribing one click away.
  If you change any wording in `src/content/legal.ts`, bump `CONSENT_VERSION`.
- **Accessibility:** WCAG 2.2 AA. One h1 per page; split text is read once, as whole words; focus is always visible.
- **Where things live**
  - `src/content/` — brand facts and channels (`site.ts`), page copy (`home.ts`, `pages.ts`), consent wording, operator details (the `[[TODO: …]]` values, shown only on the legal pages).
  - `src/components/` — header, footer, blocks, motion, sign-up card; `src/app/styles/` — chrome, home, pages, flows, motion CSS.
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
