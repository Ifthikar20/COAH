import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * The site loads nothing from third parties (no analytics, no embeds, fonts are
 * self-hosted), so the policy only has to allow our own origin.
 *
 * Inline scripts are allowed because Next.js streams its page data through
 * inline <script> tags and the pages are prerendered (a per-request nonce would
 * force every page to render dynamically). Nothing user-supplied is ever
 * rendered into a page, which is what keeps this safe.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

/** Pages that carry a personal token in the URL: never index, never leak the URL. */
const privatePageHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Cache-Control", value: "private, no-store" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Database drivers run as plain Node modules; they must not be bundled.
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  // The embedded database is only ever loaded outside production; keep its
  // 27 MB out of the production server bundle.
  outputFileTracingExcludes: {
    "*": ["node_modules/@electric-sql/pglite/**"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/confirm", headers: privatePageHeaders },
      { source: "/unsubscribe", headers: privatePageHeaders },
      { source: "/preferences", headers: privatePageHeaders },
      { source: "/api/:path*", headers: privatePageHeaders },
    ];
  },
};

export default nextConfig;
