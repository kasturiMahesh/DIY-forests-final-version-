import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Docker: `next build` writes a self-contained server (.next/standalone/server.js + the traced node_modules).
  output: "standalone",
  // Trace from this folder only (a lockfile in a parent folder must not change what goes into the image).
  outputFileTracingRoot: path.resolve(__dirname),
  images: { formats: ["image/avif", "image/webp"] },
  // Lets server code call forbidden() to answer a real HTTP 403 (used by the admin area for non-admins).
  experimental: { authInterrupts: true },
  async headers() {
    return [
      {
        // The reset link carries a secret token in its query string: never cache the page, and never send the
        // URL to anyone else as a Referer (fonts, images or links opened from the page).
        source: "/account/reset-password",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store, max-age=0" },
        ],
      },
    ];
  },
};

export default nextConfig;
