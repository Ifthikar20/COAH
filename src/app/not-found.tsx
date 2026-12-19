import type { Metadata } from "next";
import { PillLink } from "@/components/blocks";
import { PageShell } from "@/components/primitives";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: "Page not found",
  // Replaces the site-wide "index, follow", which would contradict the "noindex" Next.js adds to a 404.
  robots: { index: false, follow: false },
};

/**
 * The reference's 404 block: the numerals in the largest type, one sentence, a
 * pill back home. Nothing on it animates, as on the reference.
 */
export default function NotFound() {
  return (
    <PageShell width="full">
      <section className="not-found">
        {/* The numerals are the picture; the words are the heading. */}
        <h1 className="not-found-code">
          <span aria-hidden="true">404</span>
          <span className="visually-hidden">Page not found</span>
        </h1>
        <p className="not-found-text">
          This page doesn&apos;t exist. The link may be old or mistyped. The waitlist is on the
          home page, and that is where everything starts.
        </p>
        <PillLink href={ROUTES.home}>Go back home</PillLink>
      </section>
    </PageShell>
  );
}
