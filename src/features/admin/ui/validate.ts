/** Client-side checks that mirror the server's rules, so mistakes show before a round trip. */
export function checkUsername(u: string): string | null {
  const v = u.trim();
  if (v.length < 3) return "The username needs at least 3 characters.";
  if (v.length > 30) return "The username can be at most 30 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(v)) return "Use only letters, numbers, dot, dash or underscore in the username (no spaces).";
  return null;
}

export function checkNewPassword(p: string): string | null {
  if (p.length < 8) return "The password needs at least 8 characters.";
  if (p.length > 72) return "The password can be at most 72 characters.";
  return null;
}

/** An easy-to-read temporary password like "Bat-4821-Six". */
export function makeTempPassword(): string {
  const words = ["Bat", "Ball", "Six", "Four", "Wicket", "Stump", "Pitch", "Catch", "Runs", "Over"];
  const pick = () => words[Math.floor(Math.random() * words.length)];
  const n = String(Math.floor(1000 + Math.random() * 9000));
  return `${pick()}-${n}-${pick()}`;
}
