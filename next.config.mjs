import createNextIntlPlugin from "next-intl/plugin";

// Points next-intl at the per-request locale config (#199, ADR 0016).
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Security headers on every response (#309). The app is never meant to be
// shown inside another site, so framing is refused outright: that keeps
// the OAuth consent page (/oauth/consent) from being overlaid by a page
// that tricks a click on Allow. No full Content-Security-Policy yet: Next's
// inline scripts and Vercel's preview toolbar would need nonces first.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The REST API's paths below a budget under YNAB's older names (#278,
  // ADR 0022). /budgets and /budgets/{id} are route files of their own,
  // since their keys name budgets; everything deeper is the same as /plans.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/budgets/:planId/:path+",
        destination: "/api/v1/plans/:planId/:path+",
      },
    ];
  },
  experimental: {
    serverActions: {
      // File Import failure reports (#194) send the unreadable bank export
      // itself to a server action; the 1 MB default rejects many of them.
      // MAX_IMPORT_FAILURE_BYTES (src/lib/importFailureLimits.ts) stays under it.
      bodySizeLimit: "10mb",
    },
  },
};

export default withNextIntl(nextConfig);
