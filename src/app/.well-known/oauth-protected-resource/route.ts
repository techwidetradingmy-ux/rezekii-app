import { NextResponse, type NextRequest } from "next/server";
import { OPEN_CORS, resourceMetadata } from "@/modules/ai/oauth.ts";

export const dynamic = "force-dynamic";

/** Where AI apps learn how to sign in to Rezekii's connector (RFC 9728; owner, 16 Dec 2026). */
export function GET(req: NextRequest) {
  return NextResponse.json(resourceMetadata(req.nextUrl.origin), { headers: { ...OPEN_CORS, "cache-control": "public, max-age=3600" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: OPEN_CORS });
}
