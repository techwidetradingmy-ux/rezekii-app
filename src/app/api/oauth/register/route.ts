import { NextResponse, type NextRequest } from "next/server";
import { registerClient } from "@/modules/ai/connections.ts";
import { redirectOk } from "@/modules/ai/oauth.ts";
import { HEADERS, oauthError } from "../shared";

export const dynamic = "force-dynamic";
export { OPTIONS } from "../shared";

const METHODS = ["none", "client_secret_post", "client_secret_basic"];

/** An AI app registers itself before its user connects (RFC 7591; owner, 16 Dec 2026). Connecting still needs an admin's Allow. */
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return oauthError("invalid_client_metadata", "Send the app's details as JSON.");
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(redirectOk))
    return oauthError("invalid_redirect_uri", "Give 1 to 10 return addresses: https, http on this computer, or the app's own link.");
  const method = typeof b.token_endpoint_auth_method === "string" ? b.token_endpoint_auth_method : "none";
  if (!METHODS.includes(method)) return oauthError("invalid_client_metadata", `token_endpoint_auth_method must be one of ${METHODS.join(", ")}.`);
  const { client, secret } = await registerClient(String(b.client_name ?? ""), uris as string[], method !== "none");
  return NextResponse.json(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirect_uris,
      token_endpoint_auth_method: method,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    },
    { status: 201, headers: HEADERS },
  );
}
