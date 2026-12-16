import { NextResponse, type NextRequest } from "next/server";
import { actAs } from "@/app/current-user";
import { logAction, whoseToken } from "@/modules/ai/connections.ts";
import { answer, rpcError, type Reply } from "@/modules/ai/mcp.ts";
import { OPEN_CORS, bearer } from "@/modules/ai/oauth.ts";
import { mcpTools } from "./tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Rezekii's connector for AI apps (owner, 16 Dec 2026): Claude, Codex, Grok and any app that speaks MCP connect here with
 * Rezekii's sign-in or an Access Key, admins only for now. Stateless: each POST is answered on its own, as JSON.
 */
const NO_STORE = { ...OPEN_CORS, "cache-control": "no-store" };

function needsSignIn(req: NextRequest, error?: "invalid_token") {
  const meta = `${req.nextUrl.origin}/.well-known/oauth-protected-resource/api/mcp`;
  const challenge = `Bearer resource_metadata="${meta}", scope="posts"${error ? `, error="${error}", error_description="The sign-in or Access Key isn't valid any more. Connect again."` : ""}`;
  return NextResponse.json({ error: error ?? "unauthorized", error_description: "Connect Rezekii in the AI app (or use an Access Key) first." }, { status: 401, headers: { ...NO_STORE, "www-authenticate": challenge } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: OPEN_CORS });
}

/** No stream of messages from Rezekii (the connector only answers), so GET and DELETE aren't offered. */
export function GET() {
  return new Response("Rezekii's connector answers POST requests only.", { status: 405, headers: { ...OPEN_CORS, allow: "POST, OPTIONS" } });
}
export const DELETE = GET;

export async function POST(req: NextRequest) {
  const token = bearer(req.headers.get("authorization"));
  if (!token) return needsSignIn(req);
  const who = await whoseToken(token).catch((err: unknown) => {
    console.error("[mcp] token", err instanceof Error ? err.message : err);
    return null;
  });
  if (!who) return needsSignIn(req, "invalid_token");
  if (who.user.role !== "admin")
    return NextResponse.json({ error: "insufficient_scope", error_description: "Only Rezekii admins can use the connector for now." }, { status: 403, headers: { ...NO_STORE, "www-authenticate": 'Bearer error="insufficient_scope", scope="posts"' } });

  let body: unknown;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return NextResponse.json(rpcError(null, -32700, "Parse error"), { status: 400, headers: NO_STORE });
  }
  const tools = mcpTools(req.nextUrl.origin, who.user.id);
  const log = (tool: string, ok: boolean, note: string) => logAction(who.user.id, who.grantId, tool, ok, note);
  const replies = await actAs(who.user, async () => {
    if (!Array.isArray(body)) return answer(body, tools, log);
    if (!body.length) return rpcError(null, -32600, "Invalid request");
    const all: (Reply | null)[] = [];
    for (const m of body) all.push(await answer(m, tools, log));
    return all.filter((r): r is Reply => r !== null);
  });
  // Only notifications: accepted, nothing to say.
  if (replies === null || (Array.isArray(replies) && !replies.length)) return new Response(null, { status: 202, headers: OPEN_CORS });
  // An app that takes only a stream gets the answer as one event.
  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/event-stream") && !accept.includes("application/json") && !accept.includes("*/*"))
    return new Response(`event: message\ndata: ${JSON.stringify(replies)}\n\n`, { headers: { ...NO_STORE, "content-type": "text/event-stream" } });
  return NextResponse.json(replies, { headers: NO_STORE });
}
