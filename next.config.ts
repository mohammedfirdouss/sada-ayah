import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Transcript JSON goes up through a server action (MAX_TRANSCRIPT_BYTES plus form overhead).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  allowedDevOrigins: [
    "127.0.0.1",
    "*.replit.dev",
    ...(process.env.REPLIT_DEV_DOMAIN ? [process.env.REPLIT_DEV_DOMAIN] : []),
  ],
};

export default nextConfig;
