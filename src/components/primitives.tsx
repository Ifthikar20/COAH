import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isTodo } from "@/content/legal";

/**
 * Small shared building blocks. Every page other than the home page is built
 * from these, so their exported names and props are a stable contract.
 * Styling lives in src/app/globals.css under the matching class names.
 */

// Defined in elements.tsx so that Client Components can use them without
// importing the page frame below.
export { Button, ButtonLink, Card, Notice } from "@/components/elements";

/**
 * Page frame for secondary pages: header, a centered main column, footer.
 * It renders the page's only <main> (the target of the skip link), so pass
 * the content itself as children, not another <main>.
 */
export function PageShell({
  children,
  width = "narrow",
}: {
  children: ReactNode;
  width?: "narrow" | "wide";
}) {
  return (
    <div className="page-shell" data-width={width}>
      <SiteHeader />
      {/* tabIndex lets the skip link move keyboard focus here, not just the scroll position. */}
      <main id="main" className="page-main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * Renders an operator detail from src/content/legal.ts. Values the owner has
 * not filled in yet are highlighted so they cannot be missed.
 */
export function Fill({ value }: { value: string }) {
  if (!isTodo(value)) return <>{value}</>;
  const label = value.replace(/^\[\[TODO:\s*/, "").replace(/\]\]$/, "");
  return (
    <mark className="todo" title="To be completed before launch">
      [{label}]
    </mark>
  );
}

/** Long-form legal text: title, last-updated date, then plain semantic HTML as children. */
export function LegalDocument({
  title,
  lastUpdated,
  children,
}: {
  title: string;
  /** ISO date, e.g. "2026-12-19". */
  lastUpdated: string;
  children: ReactNode;
}) {
  const formatted = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${lastUpdated}T00:00:00Z`),
  );
  return (
    <article className="legal">
      <header className="legal-header">
        <h1>{title}</h1>
        <p className="legal-updated">
          Last updated <time dateTime={lastUpdated}>{formatted}</time>
        </p>
      </header>
      <div className="prose">{children}</div>
    </article>
  );
}
