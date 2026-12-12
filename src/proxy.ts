import { NextResponse, type NextRequest } from "next/server";

/**
 * Convenience only: sends visitors without a session cookie from /admin pages to /login.
 * It does NOT verify the cookie and is not a security boundary: every admin page, Server Action
 * and route handler checks the session itself.
 */
export function proxy(req: NextRequest) {
  if (req.method !== "GET") return NextResponse.next(); // never interfere with Server Action POSTs
  if (!req.cookies.has("sr_session")) {
    const next = req.nextUrl.pathname;
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/admin/:path*"] };
