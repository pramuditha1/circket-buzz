import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Tests NEVER load .env.local (it holds the shared Atlas URI). Database tests start their own
// in-memory MongoDB (src/test/db.ts); anything that connects before that fails on purpose.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/empty.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    env: {
      MONGODB_URI: "mongodb://invalid.invalid",
      MONGODB_DB: "sr_cricket_test",
      AUTH_SECRET: "test-secret-test-secret-test-secret-123",
      SUPER_ADMIN_USERNAME: "",
      SUPER_ADMIN_PASSWORD: "",
    },
    fileParallelism: false,
    hookTimeout: 60000,
    testTimeout: 30000,
  },
});
