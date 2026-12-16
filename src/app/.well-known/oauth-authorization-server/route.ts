import { NextResponse, type NextRequest } from "next/server";
import { OPEN_CORS, serverMetadata } from "@/modules/ai/oauth.ts";

export const dynamic = "force-dynamic";

/** Rezekii's sign-in for AI apps: its pages and what it supports (RFC 8414; owner, 16 Dec 2026). */
export function GET(req: NextRequest) {
  return NextResponse.json(serverMetadata(req.nextUrl.origin), { headers: { ...OPEN_CORS, "cache-control": "public, max-age=3600" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: OPEN_CORS });
}
