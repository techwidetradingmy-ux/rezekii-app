import { type NextRequest } from "next/server";
import { clientSecretOk, findClient, revokeToken } from "@/modules/ai/connections.ts";
import { HEADERS, clientCredentials, oauthError, readBody } from "../shared";

export const dynamic = "force-dynamic";
export { OPTIONS } from "../shared";

/** An AI app disconnecting itself (RFC 7009). Unknown tokens are fine: the answer is the same. */
export async function POST(req: NextRequest) {
  const body = await readBody(req);
  const cred = clientCredentials(req, body);
  if (cred.id) {
    const client = await findClient(cred.id).catch(() => null);
    if (!client || !clientSecretOk(client, cred.secret)) return oauthError("invalid_client", "Rezekii doesn't know this app, or its secret is wrong.", 401);
  }
  const token = body.get("token");
  if (token) await revokeToken(token);
  return new Response(null, { status: 200, headers: HEADERS });
}
