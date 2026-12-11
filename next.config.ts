import type { NextConfig } from "next";

// Only the directives YouTube embedding needs: the nocookie player frame and its i.ytimg.com
// thumbnails. Scripts are left alone, because Next's inline bootstrap needs nonces to restrict them.
const contentSecurityPolicy = [
  "frame-src https://www.youtube-nocookie.com",
  "img-src 'self' data: blob: https://i.ytimg.com",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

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
  // The page was "For mosques" until it opened to anyone with a recording; old links still point there.
  async redirects() {
    return [{ source: "/mosques", destination: "/contribute", permanent: true }];
  },
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] }];
  },
};

export default nextConfig;
