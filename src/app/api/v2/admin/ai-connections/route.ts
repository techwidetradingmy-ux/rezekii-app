import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { createKey, listGrants, recentActions, revokeGrant } from "@/modules/ai/connections.ts";
import { MCP_PATH } from "@/modules/ai/oauth.ts";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };

/**
 * AI Connections in Admin › System › Settings (owner, 16 Dec 2026): the connector's address, her connected AI apps and Access
 * Keys, and what they did lately. POST { name } makes an Access Key (shown once); { revoke: id } stops a connection or key.
 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (user?.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const [grants, actions] = await Promise.all([listGrants(user.id), recentActions(user.id)]);
  return NextResponse.json({ address: `${req.nextUrl.origin}${MCP_PATH}`, grants, actions }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Please do this from Rezekii." }, { status: 403 });
  const user = await currentUser();
  if (user?.role !== "admin") return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { name?: unknown; revoke?: unknown };
  if (typeof b.revoke === "string") {
    return (await revokeGrant(user.id, b.revoke)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That connection wasn't found." }, { status: 404 });
  }
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Name the key first, e.g. the AI app it's for." }, { status: 400 });
  const made = await createKey(user.id, name);
  return NextResponse.json(made, { headers: NO_STORE });
}
