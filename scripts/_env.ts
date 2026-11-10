// Load .env.local for CLI scripts (Next only does this for the app itself).
try {
  process.loadEnvFile(".env.local");
} catch {
  /* rely on the real environment */
}
