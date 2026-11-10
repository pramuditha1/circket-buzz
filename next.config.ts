import type { NextConfig } from "next";

// Crease is a fully client-side app: data lives in IndexedDB, so we ship a
// static export (no server, free hosting on Vercel or any static host).
const nextConfig: NextConfig = {
  output: "export",
  // `/teams/` → `teams/index.html`: works on any static host, not just Vercel.
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
