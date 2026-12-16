import { NextResponse, type NextRequest } from "next/server";
import { clientSecretOk, connectApp, findClient, refreshApp, takeCode } from "@/modules/ai/connections.ts";
import { HEADERS, clientCredentials, oauthError, readBody } from "../shared";

export const dynamic = "force-dynamic";
export { OPTIONS } from "../shared";

/**
 * An AI app swaps its one-time code for a connection, or its refresh token for a fresh token (owner, 16 Dec 2026). The app proves
 * it started the sign-in (PKCE); an app with a secret also sends it.
 */
export async function POST(req: NextRequest) {
  const body = await readBody(req);
  const cred = clientCredentials(req, body);
  if (!cred.id) return oauthError("invalid_client", "Say which app is asking (client_id).", 401);
  const client = await findClient(cred.id).catch(() => null);
  if (!client || !clientSecretOk(client, cred.secret)) return oauthError("invalid_client", "Rezekii doesn't know this app, or its secret is wrong.", 401);
  const grant = body.get("grant_type");
  if (grant === "authorization_code") {
    const code = body.get("code");
    const got = code ? await takeCode(code, client.id, body.get("redirect_uri"), body.get("code_verifier")) : null;
    if (!got) return oauthError("invalid_grant", "The code is wrong, used or older than 10 minutes. Connect again.");
    return NextResponse.json(await connectApp(got.userId, client), { headers: HEADERS });
  }
  if (grant === "refresh_token") {
    const refresh = body.get("refresh_token");
    const tokens = refresh ? await refreshApp(refresh, client.id) : null;
    if (!tokens) return oauthError("invalid_grant", "This connection was removed or has expired. Connect again.");
    return NextResponse.json(tokens, { headers: HEADERS });
  }
  return oauthError("unsupported_grant_type", "Rezekii takes authorization_code and refresh_token.");
}
