import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { USER_COLUMNS, type AppUser } from "../accounts/users.ts";
import {
  ACCESS_SECONDS, CODE_MINUTES, REFRESH_DAYS, SCOPE, appName, newSecret, pkceOk, readAuthorize, readClientDocument, redirectMatches, sameHash, scramble,
  type AuthorizeAsk,
} from "./oauth.ts";

/**
 * AI Connections (owner, 16 Dec 2026): the AI apps an admin connected to Rezekii's connector, and the Access Keys they made.
 * Tables ai_clients, ai_codes, ai_grants and ai_actions; only scrambled copies of keys, codes and tokens are kept.
 */
export type Client = { id: string; name: string; redirect_uris: string[]; secret_hash: string | null };
export type Grant = { id: string; kind: "app" | "key"; name: string; hint: string | null; created_at: string; last_used_at: string | null };
export type Tokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

const json = <T>(r: Response) => r.json() as Promise<T>;
const post = (body: unknown, prefer = "return=representation"): RequestInit => ({ method: "POST", headers: { prefer }, body: JSON.stringify(body) });
const patch = (body: unknown, prefer = "return=minimal"): RequestInit => ({ method: "PATCH", headers: { prefer }, body: JSON.stringify(body) });
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const CLIENT_COLUMNS = "id,name,redirect_uris,secret_hash";

/** A new app registering itself (dynamic client registration, RFC 7591). An app that asks for a secret gets one, shown once. */
export async function registerClient(name: string, redirectUris: string[], withSecret: boolean): Promise<{ client: Client; secret: string | null }> {
  const secret = withSecret ? newSecret("rzs") : null;
  const [client] = await json<Client[]>(await supabaseRest(`ai_clients?select=${CLIENT_COLUMNS}`, post({ id: newSecret("rzc"), name: appName(name), redirect_uris: redirectUris, secret_hash: secret ? scramble(secret) : null })));
  return { client, secret };
}

/** An app by its id. An id that is a web address is read from there each time (client ID metadata document) and kept. */
export async function findClient(id: string): Promise<Client | null> {
  if (/^https:\/\//.test(id)) return clientFromDocument(id);
  if (!/^rzc_[\w-]{10,40}$/.test(id)) return null;
  return (await json<Client[]>(await supabaseRest(`ai_clients?id=eq.${encodeURIComponent(id)}&select=${CLIENT_COLUMNS}`)))[0] ?? null;
}

async function clientFromDocument(url: string): Promise<Client | null> {
  let doc: unknown;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000) });
    const text = res.ok ? await res.text() : "";
    if (!text || text.length > 20_000) return null;
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  const read = readClientDocument(url, doc);
  if (!read) return null;
  const row = { id: url, name: read.name, redirect_uris: read.redirectUris, secret_hash: null };
  await supabaseRest("ai_clients?on_conflict=id", post(row, "resolution=merge-duplicates,return=minimal"));
  return row;
}

export const clientSecretOk = (client: Client, secret: string | null | undefined) => !client.secret_hash || (!!secret && sameHash(scramble(secret), client.secret_hash));

/** An Allow request checked in full: the app exists and asked to be sent back to an address it registered. */
export async function checkAuthorize(q: URLSearchParams): Promise<{ ok: true; ask: AuthorizeAsk; client: Client } | { ok: false; error: string }> {
  const read = readAuthorize(q);
  if (!read.ok) return read;
  const client = await findClient(read.ask.clientId).catch(() => null);
  if (!client) return { ok: false, error: "Rezekii doesn't know this AI app. Remove the Rezekii connector in the app, add it again and connect." };
  if (!redirectMatches(client.redirect_uris, read.ask.redirectUri)) return { ok: false, error: "This AI app asked to return to an address it didn't register, so Rezekii stopped here to keep your account safe." };
  return { ok: true, ask: read.ask, client };
}

/** After Allow: a one-time code for the app, good for 10 minutes. */
export async function newCode(userId: string, ask: AuthorizeAsk): Promise<string> {
  const code = newSecret("rzo");
  await supabaseRest("ai_codes", post({ code_hash: scramble(code), client_id: ask.clientId, user_id: userId, redirect_uri: ask.redirectUri, challenge: ask.challenge, expires_at: later(CODE_MINUTES * 60_000) }, "return=minimal"));
  return code;
}

/** The app swaps its code for a connection: once only, by the same app, for the same address, with its PKCE proof. */
export async function takeCode(code: string, clientId: string, redirectUri: string | null, verifier: unknown): Promise<{ userId: string } | null> {
  const hash = scramble(code);
  const [row] = await json<{ client_id: string; user_id: string; redirect_uri: string; challenge: string; expires_at: string; used_at: string | null }[]>(
    await supabaseRest(`ai_codes?code_hash=eq.${hash}&select=client_id,user_id,redirect_uri,challenge,expires_at,used_at`),
  );
  if (!row || row.used_at || row.client_id !== clientId || Date.parse(row.expires_at) < Date.now()) return null;
  if (redirectUri !== null && redirectUri !== row.redirect_uri) return null;
  if (!pkceOk(verifier, row.challenge)) return null;
  // Marked used only if nobody used it a moment earlier.
  const used = await json<unknown[]>(await supabaseRest(`ai_codes?code_hash=eq.${hash}&used_at=is.null`, patch({ used_at: new Date().toISOString() }, "return=representation")));
  return used.length ? { userId: row.user_id } : null;
}

const appTokens = () => {
  const access = newSecret("rza");
  const refresh = newSecret("rzr");
  const tokens: Tokens = { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE };
  const row = { token_hash: scramble(access), token_expires_at: later(ACCESS_SECONDS * 1000), refresh_hash: scramble(refresh), refresh_expires_at: later(REFRESH_DAYS * 86400_000) };
  return { tokens, row };
};

/** A connected app: a token for an hour and a refresh token for 60 days, renewed each time it's used. */
export async function connectApp(userId: string, client: Client): Promise<Tokens> {
  const { tokens, row } = appTokens();
  await supabaseRest("ai_grants", post({ user_id: userId, kind: "app", name: client.name, client_id: client.id, ...row }, "return=minimal"));
  return tokens;
}

/** A fresh token for a connected app; its old refresh token stops working. */
export async function refreshApp(refresh: string, clientId: string): Promise<Tokens | null> {
  const old = scramble(refresh);
  const [grant] = await json<{ id: string; client_id: string | null; refresh_expires_at: string | null; revoked_at: string | null }[]>(
    await supabaseRest(`ai_grants?refresh_hash=eq.${old}&kind=eq.app&select=id,client_id,refresh_expires_at,revoked_at`),
  );
  if (!grant || grant.revoked_at || grant.client_id !== clientId || !grant.refresh_expires_at || Date.parse(grant.refresh_expires_at) < Date.now()) return null;
  const { tokens, row } = appTokens();
  const done = await json<unknown[]>(await supabaseRest(`ai_grants?id=eq.${grant.id}&refresh_hash=eq.${old}`, patch(row, "return=representation")));
  return done.length ? tokens : null;
}

/** An Access Key, for AI apps that take a key instead of signing in. Shown once; only its last 4 characters are kept to recognise it. */
export async function createKey(userId: string, name: string): Promise<{ key: string; grant: Grant }> {
  const key = newSecret("rzk");
  const [grant] = await json<Grant[]>(
    await supabaseRest("ai_grants?select=id,kind,name,hint,created_at,last_used_at", post({ user_id: userId, kind: "key", name: appName(name || "Access Key"), token_hash: scramble(key), hint: key.slice(-4) })),
  );
  return { key, grant };
}

/** Her connections and keys that still work, newest first. */
export async function listGrants(userId: string): Promise<Grant[]> {
  return json<Grant[]>(await supabaseRest(`ai_grants?user_id=eq.${userId}&revoked_at=is.null&select=id,kind,name,hint,created_at,last_used_at&order=created_at.desc&limit=100`));
}

/** Stops a connection or key at once. */
export async function revokeGrant(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const done = await json<unknown[]>(await supabaseRest(`ai_grants?id=eq.${id}&user_id=eq.${userId}&revoked_at=is.null`, patch({ revoked_at: new Date().toISOString() }, "return=representation")));
  return done.length > 0;
}

/** An app signing out (RFC 7009): its token or refresh token stops working. Unknown tokens are ignored. */
export async function revokeToken(token: string): Promise<void> {
  const hash = scramble(token);
  await supabaseRest(`ai_grants?or=(token_hash.eq.${hash},refresh_hash.eq.${hash})&revoked_at=is.null`, patch({ revoked_at: new Date().toISOString() }));
}

/** Who a token or Access Key belongs to, if it still works. */
export async function whoseToken(token: string): Promise<{ user: AppUser; grantId: string; name: string } | null> {
  if (!/^rz[ak]_[\w-]{40,50}$/.test(token)) return null;
  const [grant] = await json<{ id: string; user_id: string; name: string; token_expires_at: string | null; last_used_at: string | null; revoked_at: string | null }[]>(
    await supabaseRest(`ai_grants?token_hash=eq.${scramble(token)}&select=id,user_id,name,token_expires_at,last_used_at,revoked_at`),
  );
  if (!grant || grant.revoked_at || (grant.token_expires_at && Date.parse(grant.token_expires_at) < Date.now())) return null;
  const [user] = await json<AppUser[]>(await supabaseRest(`app_users?id=eq.${grant.user_id}&select=${USER_COLUMNS}`));
  if (!user) return null;
  // Last used, to the minute.
  if (!grant.last_used_at || Date.parse(grant.last_used_at) < Date.now() - 60_000)
    await supabaseRest(`ai_grants?id=eq.${grant.id}`, patch({ last_used_at: new Date().toISOString() })).catch(() => {});
  return { user, grantId: grant.id, name: grant.name };
}

/** Every action an AI app takes is written down. */
export async function logAction(userId: string, grantId: string, tool: string, ok: boolean, note: string): Promise<void> {
  await supabaseRest("ai_actions", post({ user_id: userId, grant_id: grantId, tool, ok, note: note.slice(0, 300) }, "return=minimal"));
}

export type Action = { tool: string; ok: boolean; note: string | null; at: string; grant: { name: string } | null };
export async function recentActions(userId: string, limit = 15): Promise<Action[]> {
  return json<Action[]>(await supabaseRest(`ai_actions?user_id=eq.${userId}&select=tool,ok,note,at,grant:ai_grants(name)&order=at.desc&limit=${limit}`));
}

/** Posts an AI app made in the last hour, for the hourly limit. */
export async function postsLastHour(userId: string): Promise<number> {
  const res = await supabaseRest(`ai_actions?user_id=eq.${userId}&tool=eq.create_post&ok=is.true&at=gte.${encodeURIComponent(later(-3600_000))}&select=id`, { headers: { prefer: "count=exact", range: "0-0" } });
  return Number(res.headers.get("content-range")?.split("/")[1] ?? 0) || 0;
}
