import Link from "next/link";
import { HeaderFrame, MenuButton, MenuRegion } from "@/components/chrome/HeaderFrame";
import { PageLink } from "@/components/chrome/PageLink";
import { Logo } from "@/components/Logo";
import { motionClass, RollText } from "@/components/motion";
import { joinLink, navigation, site } from "@/content/site";

/**
 * Without JavaScript the menu button cannot open anything, so on a phone the
 * bar is shown at its full height with the page links in view, and the button
 * is left out. The class names are the ones in src/app/styles/chrome.css.
 */
const WITHOUT_SCRIPT = `@media (max-width: 809.98px) {
  .site-header { height: auto !important; }
  .site-nav { visibility: visible !important; }
  .menu-button { display: none !important; }
}`;

/**
 * The header: the logo on the left, the page links in the middle and the
 * waitlist link on the right. It sits over the top of the page and scrolls
 * away with it. On a phone the links move into a menu that the bar grows to show.
 */
export function SiteHeader() {
  const lastIndex = navigation.length - 1;

  return (
    <HeaderFrame className={`site-header ${motionClass.headerDrop}`}>
      <div className="site-header-bar">
        <Link href="/" className="site-header-logo" aria-label={`${site.name}, home`}>
          <Logo className="site-header-logo-mark" />
        </Link>

        {/* Phone only. It comes before the links so that Tab moves from the menu button into the menu. */}
        <div className="site-header-phone">
          <Link href={joinLink.href} className="site-header-join" aria-label={joinLink.label}>
            {joinLink.shortLabel}
          </Link>
          <MenuButton label="Menu" />
        </div>

        <MenuRegion className="site-nav" label="Main">
          <ul className="site-nav-list">
            {navigation.map((item, index) => (
              <li key={item.href}>
                <PageLink href={item.href} className="site-nav-link">
                  {/* Wide screens: a row of links that reads as a sentence, each one rolling on hover. */}
                  <span className="site-nav-wide">
                    <RollText variant="nav">
                      {index < lastIndex ? `${item.label},` : item.label}
                    </RollText>
                  </span>
                  {/* Phone menu: the bare page name in large type. */}
                  <span className="site-nav-phone">{item.label}</span>
                </PageLink>
              </li>
            ))}
          </ul>
        </MenuRegion>

        <Link href={joinLink.href} className="site-header-cta">
          {joinLink.label}
        </Link>
      </div>
      <noscript>
        <style>{WITHOUT_SCRIPT}</style>
      </noscript>
    </HeaderFrame>
  );
}
