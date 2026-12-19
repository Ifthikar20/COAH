import type { ComponentPropsWithoutRef, ReactNode } from "react";

/**
 * The building blocks that depend on nothing else. Pages import them through
 * primitives.tsx; a Client Component imports them from here, so the page frame
 * (header, footer and the cached copyright year) stays out of the browser bundle.
 * Styling lives in src/app/globals.css under the matching class names.
 */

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
