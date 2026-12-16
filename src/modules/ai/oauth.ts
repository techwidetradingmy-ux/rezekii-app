import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Rezekii's sign-in for AI apps (owner, 16 Dec 2026): Claude, Codex, Grok and others connect to the connector at /api/mcp with
 * the standard sign-in MCP uses (OAuth 2.1 with PKCE), or with an Access Key. The rules below need no database.
 */
export const MCP_PATH = "/api/mcp";
export const SCOPE = "posts";
export const ACCESS_SECONDS = 3600;
export const REFRESH_DAYS = 60;
export const CODE_MINUTES = 10;

/** Only a scrambled copy of each key, code and token is kept. */
export const scramble = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** rzk_ Access Key, rza_ app token, rzr_ refresh token, rzo_ one-time code, rzs_ app secret; rzc_ is an app's id. */
export const newSecret = (prefix: "rzk" | "rza" | "rzr" | "rzo" | "rzs" | "rzc") => `${prefix}_${randomBytes(prefix === "rzc" ? 16 : 32).toString("base64url")}`;

/** The token in an "Authorization: Bearer …" header. */
export const bearer = (header: string | null | undefined) => header?.match(/^Bearer\s+(\S+)\s*$/i)?.[1] ?? null;

/** An app's name as shown on the Allow page and in AI Connections. */
export const appName = (name: unknown) => (typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60) : "") || "AI App";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NEVER = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"]);

/** Where an app may ask to be sent back: an https address, http on the app's own computer only, or the app's own link (cursor://…). */
export function redirectOk(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return LOOPBACK.has(u.hostname);
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !NEVER.has(u.protocol);
}

/** The address must be one the app registered; an app on its own computer may use another port each time (RFC 8252 §7.3). */
export function redirectMatches(registered: string[], given: string): boolean {
  if (registered.includes(given)) return true;
  let g: URL;
  try {
    g = new URL(given);
  } catch {
    return false;
  }
  if (g.protocol !== "http:" || !LOOPBACK.has(g.hostname)) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return u.protocol === "http:" && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search;
    } catch {
      return false;
    }
  });
}

/** PKCE (S256): the app proves it is the one that started the sign-in. */
export function pkceOk(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Two scrambled values compared in constant time. */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type AuthorizeAsk = { clientId: string; redirectUri: string; challenge: string; state: string | null; scope: string };

/** The parts of an Allow request that need no database (the app and its address are checked against it next). */
export function readAuthorize(q: URLSearchParams): { ok: true; ask: AuthorizeAsk } | { ok: false; error: string } {
  const clientId = q.get("client_id") ?? "";
  const redirectUri = q.get("redirect_uri") ?? "";
  if (!clientId || clientId.length > 500) return { ok: false, error: "The AI app didn't say which app it is. Start connecting again from the app." };
  if (!redirectOk(redirectUri)) return { ok: false, error: "The AI app didn't give a valid address to return to. Start connecting again from the app." };
  if (q.get("response_type") !== "code") return { ok: false, error: "This AI app asked for a kind of sign-in Rezekii doesn't offer." };
  const challenge = q.get("code_challenge") ?? "";
  if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return { ok: false, error: "This AI app didn't use a secure sign-in (PKCE S256), so it can't connect." };
  return { ok: true, ask: { clientId, redirectUri, challenge, state: q.get("state"), scope: SCOPE } };
}

/** An app's details published at its own web address (its id is that address): name and return addresses. */
export function readClientDocument(url: string, doc: unknown): { name: string; redirectUris: string[] } | null {
  if (!doc || typeof doc !== "object") return null;
  const d = doc as Record<string, unknown>;
  if (d.client_id !== url || !Array.isArray(d.redirect_uris) || !d.redirect_uris.length || d.redirect_uris.length > 10 || !d.redirect_uris.every(redirectOk)) return null;
  return { name: appName(d.client_name ?? new URL(url).hostname), redirectUris: d.redirect_uris as string[] };
}

/** Where the app is sent back to, with the answer added to its address. */
export function backTo(redirectUri: string, answer: Record<string, string | null>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(answer)) if (v !== null) u.searchParams.set(k, v);
  return u.toString();
}

/** The connector's address and its sign-in details (RFC 9728 and RFC 8414), from the site's own address. */
export const resourceMetadata = (origin: string) => ({
  resource: `${origin}${MCP_PATH}`,
  authorization_servers: [origin],
  bearer_methods_supported: ["header"],
  scopes_supported: [SCOPE],
  resource_name: "Rezekii",
  resource_documentation: `${origin}/admin/system`,
});

export const serverMetadata = (origin: string) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/api/oauth/token`,
  registration_endpoint: `${origin}/api/oauth/register`,
  revocation_endpoint: `${origin}/api/oauth/revoke`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  scopes_supported: [SCOPE],
  client_id_metadata_document_supported: true,
});

/** Any AI app, in a browser or not, may read the sign-in details and use the connector: it signs in with a token, never a cookie. */
export const OPEN_CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "www-authenticate, mcp-session-id",
  "access-control-max-age": "86400",
};
