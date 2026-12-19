import { ChannelList } from "@/components/ChannelList";
import { PageLink } from "@/components/chrome/PageLink";
import { getCurrentYear } from "@/components/current-year";
import { Logo } from "@/components/Logo";
import { motionClass, RollText } from "@/components/motion";
import { isTodo, operator } from "@/content/legal";
import { footer, site, type NavItem } from "@/content/site";

/**
 * Who runs the site, from the operator details. Only what the owner has filled
 * in is used, and nothing at all is shown until the legal name is known.
 */
function operatorLine(): string | null {
  if (isTodo(operator.legalName)) return null;
  const parts = [operator.legalName, operator.location].filter((part) => !isTodo(part));
  return `${site.name} is run by ${parts.join(", ")}.`;
}

function LinkList({ title, links }: { title: string; links: readonly NavItem[] }) {
  return (
    <nav className="footer-list" aria-label={title}>
      <h3 className="footer-list-title">{title}</h3>
      <ul>
        {links.map((link) => (
          <li key={link.href}>
            <PageLink href={link.href} className={motionClass.fadeLink}>
              <RollText>{link.label}</RollText>
            </PageLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The footer: the closing line, three link lists, the operator and copyright
 * row, and the wordmark fitted to the full width.
 */
export async function SiteFooter() {
  const year = await getCurrentYear();
  const runBy = operatorLine();

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-top">
          <h2 className="site-footer-headline">{footer.headline}</h2>
          <div className="site-footer-lists">
            <LinkList title={footer.pages.title} links={footer.pages.links} />
            <nav className="footer-list" aria-label={footer.channels.title}>
              <h3 className="footer-list-title">{footer.channels.title}</h3>
              <ChannelList linkClassName={motionClass.fadeLink} />
            </nav>
            <LinkList title={footer.legal.title} links={footer.legal.links} />
          </div>
        </div>

        <div className="site-footer-meta">
          {runBy ? <p>{runBy}</p> : null}
          <p className="site-footer-copyright">
            © {year} {site.name}
          </p>
        </div>

        {/* Decoration only: the brand is already named in the header and the copyright line. */}
        <div className="site-footer-wordmark" aria-hidden="true">
          <Logo className="site-footer-wordmark-logo" />
        </div>
      </div>
    </footer>
  );
}
