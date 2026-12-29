import path from "node:path";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Content-Security-Policy. Allows only this site plus:
 *  - Razorpay Checkout: its script (checkout.razorpay.com), its payment iframe (api.razorpay.com), the API and
 *    telemetry calls it makes, and its images (cdn.razorpay.com).
 *  - YouTube embeds through www.youtube-nocookie.com (hero background and the video player).
 * 'unsafe-inline' is needed for Next.js's own inline bootstrap scripts and React style attributes (a nonce-based
 * policy would force every page to render dynamically). Development also needs 'unsafe-eval' and the HMR socket.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://cdn.razorpay.com",
  "font-src 'self' data:",
  `connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com${isDev ? " ws: wss:" : ""}`,
  "frame-src https://api.razorpay.com https://checkout.razorpay.com https://www.youtube-nocookie.com",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // Browsers ignore HSTS on plain http (e.g. localhost), so this only takes effect on the real https site.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Docker: `next build` writes a self-contained server (.next/standalone/server.js + the traced node_modules).
  output: "standalone",
  // Trace from this folder only (a lockfile in a parent folder must not change what goes into the image).
  outputFileTracingRoot: path.resolve(__dirname),
  images: { formats: ["image/avif", "image/webp"] },
  // Lets server code call forbidden() to answer a real HTTP 403 (used by the admin area for non-admins).
  experimental: { authInterrupts: true },
  poweredByHeader: false,
  // Development only (`next dev` compiles each route on first use). By default it throws a compiled route away
  // after 60 s unused, or once 5 other routes were used since, so a Razorpay webhook (minutes apart) or the
  // header's /api/auth/session nearly always waited 3-19 s for a fresh compile first. Keep them for 8 hours.
  onDemandEntries: { maxInactiveAge: 8 * 60 * 60 * 1000, pagesBufferLength: 100 },
  async headers() {
    return [
      // Every response. (The reset-password rule below comes later, so its Referrer-Policy wins there.)
      { source: "/:path*", headers: securityHeaders },
      {
        // The reset link carries a secret token in its query string: never cache the page, and never send the
        // URL to anyone else as a Referer (fonts, images or links opened from the page).
        source: "/account/reset-password",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store, max-age=0" },
        ],
      },
      {
        // Admin two-step setup shows the authenticator secret: same rules.
        source: "/account/two-factor",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store, max-age=0" },
        ],
      },
    ];
  },
};

export default nextConfig;
