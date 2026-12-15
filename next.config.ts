import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: { formats: ["image/avif", "image/webp"] },
  // Lets server code call forbidden() to answer a real HTTP 403 (used by the admin area for non-admins).
  experimental: { authInterrupts: true },
};

export default nextConfig;
