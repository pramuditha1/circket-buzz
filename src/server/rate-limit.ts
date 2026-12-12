/**
 * Login rate limit, stored in Mongo (`loginAttempts`, TTL index on expiresAt):
 * 10 failures per 10 min per username+IP, and 30 per 10 min per IP.
 */
import { cols } from "@/db/collections";

const WINDOW_MS = 10 * 60 * 1000;
export const MAX_PER_USER_IP = 10;
export const MAX_PER_IP = 30;

const userKey = (usernameLower: string, ip: string) => `u:${usernameLower}|${ip}`;
const ipKey = (ip: string) => `ip:${ip}`;

export async function checkLoginAllowed(usernameLower: string, ip: string, now = new Date()): Promise<boolean> {
  const { loginAttempts } = await cols();
  const docs = await loginAttempts.find({ _id: { $in: [userKey(usernameLower, ip), ipKey(ip)] } }).toArray();
  for (const d of docs) {
    if (d.expiresAt <= now) continue; // TTL monitor runs only every ~60 s
    const max = d._id.startsWith("u:") ? MAX_PER_USER_IP : MAX_PER_IP;
    if (d.count >= max) return false;
  }
  return true;
}

export async function recordLoginFailure(usernameLower: string, ip: string, now = new Date()): Promise<void> {
  const { loginAttempts } = await cols();
  for (const _id of [userKey(usernameLower, ip), ipKey(ip)]) {
    // An expired window starts again from 1.
    const reset = await loginAttempts.updateOne(
      { _id, expiresAt: { $lte: now } },
      { $set: { count: 1, firstAt: now, expiresAt: new Date(now.getTime() + WINDOW_MS) } },
    );
    if (reset.matchedCount) continue;
    await loginAttempts.updateOne(
      { _id },
      { $inc: { count: 1 }, $setOnInsert: { firstAt: now, expiresAt: new Date(now.getTime() + WINDOW_MS) } },
      { upsert: true },
    );
  }
}

export async function clearLoginFailures(usernameLower: string, ip: string): Promise<void> {
  const { loginAttempts } = await cols();
  await loginAttempts.deleteOne({ _id: userKey(usernameLower, ip) });
}
