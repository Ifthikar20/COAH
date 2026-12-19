import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { isTodo } from "@/content/legal";

/**
 * Small shared building blocks. Every page other than the home page is built
 * from these, so their exported names and props are a stable contract.
 * Styling lives in src/app/globals.css under the matching class names.
 */

/** Page frame for secondary pages: header, a centered main column, footer. */
export function PageShell({
  children,
  width = "narrow",
}: {
  children: ReactNode;
  width?: "narrow" | "wide";
}) {
  return (
    <div className="page-shell" data-width={width}>
      {children}
    </div>
  );
}

/** A surface that groups related content, e.g. the sign-up form or a confirmation prompt. */
export function Card({ children, className, ...rest }: ComponentPropsWithoutRef<"section">) {
  return (
    <section className={["card", className].filter(Boolean).join(" ")} {...rest}>
      {children}
    </section>
  );
}

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

export function Button({
  variant = "primary",
  className,
  ...rest
}: ComponentPropsWithoutRef<"button"> & { variant?: ButtonVariant }) {
  return (
    <button
      className={["button", className].filter(Boolean).join(" ")}
      data-variant={variant}
      {...rest}
    />
  );
}

/** A link that looks like a button. Use a plain <a>: it also works for links to API routes. */
export function ButtonLink({
  variant = "primary",
  className,
  ...rest
}: ComponentPropsWithoutRef<"a"> & { variant?: ButtonVariant }) {
  return (
    <a
      className={["button", className].filter(Boolean).join(" ")}
      data-variant={variant}
      {...rest}
    />
  );
}

/** An inline status message. `role` is set so screen readers announce it. */
export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "success" | "error";
  children: ReactNode;
}) {
  return (
    <p className="notice" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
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
