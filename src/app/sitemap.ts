import type { MetadataRoute } from "next";
import { legalDocuments } from "@/content/legal";
import { getConfig } from "@/lib/config";
import { ROUTES } from "@/lib/waitlist/contract";

/** Only the public pages. Pages that need a personal token are never listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const { siteUrl } = getConfig();
  return [
    { url: `${siteUrl}${ROUTES.home}` },
    { url: `${siteUrl}${ROUTES.privacy}`, lastModified: legalDocuments.privacyLastUpdated },
    { url: `${siteUrl}${ROUTES.terms}`, lastModified: legalDocuments.termsLastUpdated },
  ];
}
