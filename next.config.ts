import type { NextConfig } from "next";

// Crease runs on the Next.js server: pages read PostgreSQL via Drizzle and
// changes go through Server Actions. Deploys to Vercel as serverless functions.
const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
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
