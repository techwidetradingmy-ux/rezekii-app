import { NextResponse, type NextRequest } from "next/server";
import { OPEN_CORS } from "@/modules/ai/oauth.ts";

/** Answers for AI apps signing in (OAuth): never cached, readable from any app. */
export const HEADERS = { ...OPEN_CORS, "cache-control": "no-store", pragma: "no-cache" };

export const oauthError = (error: string, description: string, status = 400) => NextResponse.json({ error, error_description: description }, { status, headers: HEADERS });

/** What the app sent: a form (the standard) or JSON. */
export async function readBody(req: NextRequest): Promise<URLSearchParams> {
  const type = req.headers.get("content-type") ?? "";
  const text = await req.text().catch(() => "");
  if (type.includes("application/json")) {
    try {
      const o = JSON.parse(text) as Record<string, unknown>;
      return new URLSearchParams(Object.entries(o).filter(([, v]) => typeof v === "string") as [string, string][]);
    } catch {
      return new URLSearchParams();
    }
  }
  return new URLSearchParams(text);
}

/** The app's id and secret: in the Authorization header (client_secret_basic) or in the body (client_secret_post, or none). */
export function clientCredentials(req: NextRequest, body: URLSearchParams): { id: string | null; secret: string | null } {
  const basic = req.headers.get("authorization")?.match(/^Basic\s+(\S+)$/i)?.[1];
  if (basic) {
    const [id, ...rest] = Buffer.from(basic, "base64").toString("utf8").split(":");
    try {
      return { id: decodeURIComponent(id), secret: decodeURIComponent(rest.join(":")) };
    } catch {
      return { id: null, secret: null };
    }
  }
  return { id: body.get("client_id"), secret: body.get("client_secret") };
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: OPEN_CORS });
}
