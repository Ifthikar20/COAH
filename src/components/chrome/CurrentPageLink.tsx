"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** "/about/" and "/about" are the same page; "/" stays "/". */
function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/** Use it through PageLink, which adds the Suspense boundary this hook can need. */
export function CurrentPageLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // An exact match only: a "not found" page under /about must not claim to be the About page.
  const current = withoutTrailingSlash(pathname) === withoutTrailingSlash(href);

  return (
    <Link href={href} className={className} aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}
