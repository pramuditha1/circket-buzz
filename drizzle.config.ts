import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't read Next's env files, so load .env.local ourselves.
// Point DATABASE_URL at a cloud Postgres to run the same migrations there.
try {
  process.loadEnvFile(".env.local");
} catch {
  /* no .env.local: rely on the real environment */
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});
