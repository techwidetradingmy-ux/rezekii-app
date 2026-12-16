import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/** Connecting an AI app while signed out: the request is kept while she signs in, then /oauth/continue brings her back to Allow. */
export const OAUTH_COOKIE = "rz_oauth";

export function GET(req: NextRequest) {
  const q = req.nextUrl.search.slice(1);
  const res = NextResponse.redirect(new URL("/signin?next=/oauth/continue", req.url), 303);
  if (q && q.length < 3500) res.cookies.set(OAUTH_COOKIE, q, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 15 * 60 });
  return res;
}
