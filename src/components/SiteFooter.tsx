import Link from "next/link";
import { ChannelList } from "@/components/ChannelList";
import { getCurrentYear } from "@/components/current-year";
import { Logo } from "@/components/Logo";
import { site } from "@/content/site";
import { ROUTES } from "@/lib/waitlist/contract";

/** Legal links, the channels, the copyright line and the large closing wordmark. */
export async function SiteFooter() {
  const year = await getCurrentYear();

  return (
    <footer className="site-footer">
      <div className="container">
        <nav className="site-footer-nav" aria-label="Footer">
          <ul className="footer-links">
            <li>
              <Link href={ROUTES.privacy}>Privacy Policy</Link>
            </li>
            <li>
              <Link href={ROUTES.terms}>Terms</Link>
            </li>
            <li>
              <Link href={ROUTES.preferences}>Email preferences</Link>
            </li>
          </ul>
          <ChannelList showHandles />
        </nav>
        <p className="site-footer-note">
          © {year} {site.name}
        </p>
        {/* Decoration only: the brand is already named in the header and the copyright line. */}
        <div className="wordmark" aria-hidden="true">
          <Logo className="wordmark-logo" />
        </div>
      </div>
    </footer>
  );
}
