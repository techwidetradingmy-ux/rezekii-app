import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { checkAuthorize, newCode } from "@/modules/ai/connections.ts";
import { backTo } from "@/modules/ai/oauth.ts";

export const dynamic = "force-dynamic";

/**
 * Allow or Cancel on the "Allow … to use Rezekii?" page (owner, 16 Dec 2026). Allow gives the AI app a one-time code; Cancel tells
 * it no. Admins only, and only from Rezekii's own page.
 */
export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return new NextResponse("Please connect from Rezekii's own page.", { status: 403 });
  const form = await req.formData().catch(() => null);
  const q = new URLSearchParams();
  for (const [k, v] of form?.entries() ?? []) if (typeof v === "string" && k !== "decision") q.set(k, v);
  const go = (to: string) => NextResponse.redirect(new URL(to, req.url), 303);
  const check = await checkAuthorize(q);
  if (!check.ok) return go(`/oauth/authorize?${q}`);
  const user = await currentUser();
  if (!user) return go(`/api/oauth/signin?${q}`);
  const iss = req.nextUrl.origin;
  if (user.role !== "admin" || form?.get("decision") !== "allow") return go(backTo(check.ask.redirectUri, { error: "access_denied", state: check.ask.state, iss }));
  const code = await newCode(user.id, check.ask);
  return go(backTo(check.ask.redirectUri, { code, state: check.ask.state, iss }));
}
