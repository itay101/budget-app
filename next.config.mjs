import createNextIntlPlugin from "next-intl/plugin";

// Points next-intl at the per-request locale config (#199, ADR 0016).
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The REST API's paths below a budget under YNAB's older names (#278,
  // ADR 0022). /budgets and /budgets/{id} are route files of their own,
  // since their keys name budgets; everything deeper is the same as /plans.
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
