import type { MetadataRoute } from "next";
import { getConfig } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  return {
    // Pages that carry a personal token stay crawlable on purpose: they answer with a
    // "noindex" header (next.config.ts), which a crawler can only obey if it may fetch them.
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${getConfig().siteUrl}/sitemap.xml`,
  };
}
