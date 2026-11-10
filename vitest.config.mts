import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Tests run against a separate database (TEST_DATABASE_URL), wiped between tests.
try {
  process.loadEnvFile(".env.local");
} catch {
  /* CI provides env vars directly */
}
const testDb = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/crease_test";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    env: { DATABASE_URL: testDb },
    globalSetup: ["src/test/global-setup.ts"],
    fileParallelism: false,
    hookTimeout: 30000,
  },
});
