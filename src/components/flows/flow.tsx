import type { ReactNode } from "react";
import { TitleReveal } from "@/components/motion";
import { ButtonLink, Card } from "@/components/primitives";
import { isTodo, operator } from "@/content/legal";
import { reusableToken } from "@/lib/http";
import { ROUTES } from "@/lib/waitlist/contract";

/**
 * Shared pieces of the pages behind the emailed links and the form results:
 * /confirm, /unsubscribe, /preferences and /thanks.
 *
 * These pages only ever show a state and offer a button. Mail scanners open
 * every link in an email, so nothing may change because a page was opened: the
 * buttons are plain HTML forms that post to the API, which answers with a
 * redirect back to one of these pages. No script of ours runs on them.
 *
 * They also have to work with JavaScript switched off (/thanks exists for
 * exactly that case). That is why each page exports `instant = false` and reads
 * its query string at the top instead of inside <Suspense>: content that
 * streams into a Suspense boundary arrives hidden and is put in place by an
 * inline script, so without JavaScript the visitor would be left looking at the
 * loading state. The price is that no prerendered frame is sent ahead of the
 * content, which is no loss here: these pages are small, and people mostly
 * arrive on them from an email or a form post, not by browsing.
 */

/**
 * The API routes the forms post to. They must match the folders in src/app/api;
 * the pages the API redirects back to are in ROUTES (src/lib/waitlist/contract.ts).
 */
export const ACTIONS = {
  confirm: "/api/confirm",
  unsubscribe: "/api/unsubscribe",
  preferences: "/api/preferences",
  preferencesLink: "/api/preferences/link",
  erase: "/api/erase",
} as const;

/** The query string of a request, as Next.js hands it to a page. */
export type FlowQuery = Record<string, string | string[] | undefined>;

/** The `searchParams` prop of a page. */
export type FlowSearchParams = Promise<FlowQuery>;

/** A query parameter can be repeated. The first value counts, as it does for form fields in the API. */
export function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The token in the page's URL, when it could be one of ours. Whether it really
 * is one, only the waitlist service can say.
 */
export function tokenFrom(query: FlowQuery): string | null {
  return reusableToken(firstValue(query.token));
}

/** A link to one of our own pages that carries the visitor's token. */
export function tokenHref(route: string, token: string, fragment?: string): string {
  return `${route}?token=${encodeURIComponent(token)}${fragment ? `#${fragment}` : ""}`;
}

/**
 * The one card of a flow page. Its title is the page's only <h1>: the frame
 * (PageShell's utility layout) shows it as the page title above the flat
 * panel the card sits in, and it rises into place once on load (the
 * reference's single title-block rise). The card itself never animates: these
 * pages are reached from an email and must answer at once.
 *
 * Styles: src/app/styles/flows.css (the frame's own rules are in globals.css).
 */
export function FlowCard({
  title,
  children,
  className,
}: {
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={["flow-card", className].filter(Boolean).join(" ")}>
      <TitleReveal as="h1" mode="block" text={title} />
      {children}
    </Card>
  );
}

/** The way back to the sign-up form, as the card's button. */
export function HomeAction({
  label = "Back to the home page",
  variant = "secondary",
}: {
  label?: string;
  variant?: "primary" | "secondary";
}) {
  return (
    <div className="actions">
      <ButtonLink href={ROUTES.home} variant={variant}>
        {label}
      </ButtonLink>
    </div>
  );
}

/**
 * A sentence offering the operator's inbox as the way around something this
 * site cannot do right now. Renders nothing until the owner has filled the
 * address in: a placeholder is no help to a visitor.
 */
export function ContactLine({ lead }: { lead: string }) {
  const address = operator.contactEmail;
  if (isTodo(address)) return null;
  return (
    <p>
      {lead} <a href={`mailto:${address}`}>{address}</a>.
    </p>
  );
}

/**
 * A link to the next step that is not the main one, drawn as the secondary
 * pill (for example "Change what you receive instead").
 */
export function SecondaryAction({ href, children }: { href: string; children: string }) {
  return (
    <div className="actions">
      <ButtonLink href={href} variant="secondary">
        {children}
      </ButtonLink>
    </div>
  );
}

/** For anything that failed on our side, whether the site is not set up yet or something broke. */
export function FlowFailure() {
  return (
    <FlowCard title="Something went wrong on our side.">
      <p>Please try again later.</p>
      <ContactLine lead="If it keeps happening, write to" />
      <HomeAction />
    </FlowCard>
  );
}
