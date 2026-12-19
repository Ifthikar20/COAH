import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { CurrentPageLink } from "@/components/chrome/CurrentPageLink";

/**
 * A link to one of the site's own pages that marks itself with
 * aria-current="page" on the page it points to.
 *
 * Only the browser knows the address, so that part is a tiny Client Component.
 * The Suspense boundary keeps a page whose address is not known while it is
 * prerendered (a route with a dynamic segment) from failing the build: such a
 * page gets the plain link first.
 */
export function PageLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <Link href={href} className={className}>
          {children}
        </Link>
      }
    >
      <CurrentPageLink href={href} className={className}>
        {children}
      </CurrentPageLink>
    </Suspense>
  );
}
