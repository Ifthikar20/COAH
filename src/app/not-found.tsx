import type { Metadata } from "next";
import { ButtonLink, Card, PageShell } from "@/components/primitives";
import { ROUTES } from "@/lib/waitlist/contract";

export const metadata: Metadata = {
  title: "Page not found",
  // Replaces the site-wide "index, follow", which would contradict the "noindex" Next.js adds to a 404.
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <PageShell>
      <Card>
        <p className="label">404</p>
        <h1>This page doesn&apos;t exist.</h1>
        <p>
          The link may be old or mistyped. The waitlist is on the home page, and that is where
          everything starts.
        </p>
        <div className="actions">
          <ButtonLink href={ROUTES.home}>Go to the home page</ButtonLink>
        </div>
      </Card>
    </PageShell>
  );
}
