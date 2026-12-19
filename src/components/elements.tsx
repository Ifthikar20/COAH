import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { RollText } from "@/components/motion";

/**
 * The building blocks that depend on nothing but the motion primitives. Pages
 * import them through primitives.tsx; a Client Component imports them from here,
 * so the page frame (header, footer and the cached copyright year) stays out of
 * the browser bundle. Styling lives in src/app/globals.css under the matching
 * class names.
 */

/**
 * A white card that groups related content, e.g. the sign-up form or a
 * confirmation prompt. On a utility page (PageShell, default width) an <h1> that
 * opens the card is shown as the page's title, above the panel the card sits in.
 */
export function Card({ children, className, ...rest }: ComponentPropsWithoutRef<"section">) {
  return (
    <section className={["card", className].filter(Boolean).join(" ")} {...rest}>
      {children}
    </section>
  );
}

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

/**
 * The label of a pill rolls when the pill is hovered or focused, which is the
 * reference's whole hover state. Only plain text can roll; anything else is
 * shown as it is.
 */
function label(children: ReactNode): ReactNode {
  return typeof children === "string" ? <RollText>{children}</RollText> : children;
}

/** The pill button. Mark it `aria-busy` while its action is running. */
export function Button({
  variant = "primary",
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"button"> & { variant?: ButtonVariant }) {
  return (
    <button
      className={["button", className].filter(Boolean).join(" ")}
      data-variant={variant}
      {...rest}
    >
      {label(children)}
    </button>
  );
}

/** A link that looks like a button. Use a plain <a>: it also works for links to API routes. */
export function ButtonLink({
  variant = "primary",
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"a"> & { variant?: ButtonVariant }) {
  return (
    <a className={["button", className].filter(Boolean).join(" ")} data-variant={variant} {...rest}>
      {label(children)}
    </a>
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
