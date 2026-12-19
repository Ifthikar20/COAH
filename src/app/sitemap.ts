import type { MetadataRoute } from "next";
import { legalDocuments } from "@/content/legal";
import { PAGE_ROUTES } from "@/content/pages";
import { getConfig } from "@/lib/config";
import { ROUTES } from "@/lib/waitlist/contract";

/** Only the public pages. Pages that need a personal token are never listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const { siteUrl } = getConfig();
  return [
    { url: `${siteUrl}${ROUTES.home}` },
    { url: `${siteUrl}${PAGE_ROUTES.about}` },
    { url: `${siteUrl}${PAGE_ROUTES.channels}` },
    { url: `${siteUrl}${PAGE_ROUTES.newsletter}` },
    { url: `${siteUrl}${PAGE_ROUTES.contact}` },
    { url: `${siteUrl}${ROUTES.privacy}`, lastModified: legalDocuments.privacyLastUpdated },
    { url: `${siteUrl}${ROUTES.terms}`, lastModified: legalDocuments.termsLastUpdated },
  ];
}
