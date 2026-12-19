import Link from "next/link";
import { ChannelList } from "@/components/ChannelList";
import { Logo } from "@/components/Logo";
import { site } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";

/** The slim text-only header: the wordmark on the left, the channels on the right. */
export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Link href={ROUTES.home} className="site-logo-link" aria-label={`${site.name}, home`}>
          <Logo className="site-logo" />
        </Link>
        <nav aria-label="Channels">
          <ChannelList />
        </nav>
      </div>
    </header>
  );
}
