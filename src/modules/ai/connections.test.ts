import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkAuthorize, connectApp, createKey, refreshApp, takeCode, whoseToken } from "./connections.ts";
import { scramble } from "./oauth.ts";

type Call = { url: string; method: string; body: unknown };
async function withDb(answers: (url: string, method: string) => unknown, run: () => Promise<unknown>): Promise<{ calls: Call[]; result: unknown }> {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  const env = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
  process.env.SUPABASE_URL = "https://db.test";
  process.env.SUPABASE_SECRET_KEY = "k";
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(answers(url, method) ?? []), { status: 200 });
  }) as typeof fetch;
  try {
    return { calls, result: await run() };
  } finally {
    globalThis.fetch = real;
    process.env.SUPABASE_URL = env.url;
    process.env.SUPABASE_SECRET_KEY = env.key;
  }
}

const verifier = "v".repeat(50);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const soon = new Date(Date.now() + 5 * 60_000).toISOString();
const gone = new Date(Date.now() - 60_000).toISOString();
const code = { client_id: "rzc_app", user_id: "u1", redirect_uri: "http://localhost:3000/cb", challenge, expires_at: soon, used_at: null };

test("a code works once, for the same app and address, with its PKCE proof", async () => {
  const take = (row: unknown, ...args: Parameters<typeof takeCode>) => withDb((url, m) => (m === "GET" ? [row] : [{}]), () => takeCode(...args)).then((x) => x.result);
  assert.deepEqual(await take(code, "rzo_c", "rzc_app", "http://localhost:3000/cb", verifier), { userId: "u1" });
  assert.equal(await take(code, "rzo_c", "rzc_other", "http://localhost:3000/cb", verifier), null);
  assert.equal(await take(code, "rzo_c", "rzc_app", "http://localhost:4000/cb", verifier), null);
  assert.equal(await take(code, "rzo_c", "rzc_app", "http://localhost:3000/cb", "w".repeat(50)), null);
  assert.equal(await take({ ...code, used_at: soon }, "rzo_c", "rzc_app", null, verifier), null);
  assert.equal(await take({ ...code, expires_at: gone }, "rzo_c", "rzc_app", null, verifier), null);
  // Used a moment earlier by someone else: nothing was marked, so no connection.
  const raced = await withDb((url, m) => (m === "GET" ? [code] : []), () => takeCode("rzo_c", "rzc_app", null, verifier));
  assert.equal(raced.result, null);
  assert.match(raced.calls[1].url, /used_at=is\.null$/);
});

test("connecting an app keeps only scrambled tokens; a refresh replaces both", async () => {
  const { calls, result } = await withDb(() => [], () => connectApp("u1", { id: "rzc_app", name: "Claude", redirect_uris: [], secret_hash: null }));
  const t = result as { access_token: string; refresh_token: string; expires_in: number };
  assert.equal(t.expires_in, 3600);
  const row = calls[0].body as Record<string, string>;
  assert.equal(row.token_hash, scramble(t.access_token));
  assert.equal(row.refresh_hash, scramble(t.refresh_token));
  assert.ok(!JSON.stringify(row).includes(t.access_token));

  const grant = { id: "11111111-1111-1111-1111-111111111111", client_id: "rzc_app", refresh_expires_at: soon, revoked_at: null };
  const ok = await withDb((url, m) => (m === "GET" ? [grant] : [{}]), () => refreshApp("rzr_old", "rzc_app"));
  assert.ok((ok.result as { access_token: string }).access_token.startsWith("rza_"));
  assert.match(ok.calls[1].url, new RegExp(`refresh_hash=eq\\.${scramble("rzr_old")}$`));
  assert.equal((await withDb(() => [grant], () => refreshApp("rzr_old", "rzc_other"))).result, null);
  assert.equal((await withDb(() => [{ ...grant, revoked_at: gone }], () => refreshApp("rzr_old", "rzc_app"))).result, null);
});

test("an Access Key is shown once and only its last 4 characters are kept", async () => {
  const { calls, result } = await withDb(() => [{ id: "g1", kind: "key", name: "Grok API" }], () => createKey("u1", "Grok API"));
  const { key } = result as { key: string };
  const row = calls[0].body as Record<string, string>;
  assert.match(key, /^rzk_/);
  assert.equal(row.token_hash, scramble(key));
  assert.equal(row.hint, key.slice(-4));
  assert.equal(row.kind, "key");
});

test("a token works only while it is live and not removed", async () => {
  const token = `rza_${"x".repeat(43)}`;
  const user = { id: "u1", role: "admin" };
  const live = { id: "g1", user_id: "u1", name: "Claude", token_expires_at: soon, last_used_at: soon, revoked_at: null };
  const who = (grant: unknown) => withDb((url) => (url.includes("app_users") ? [user] : [grant]), () => whoseToken(token)).then((x) => x.result);
  assert.deepEqual(await who(live), { user, grantId: "g1", name: "Claude" });
  assert.equal(await who({ ...live, token_expires_at: gone }), null);
  assert.equal(await who({ ...live, revoked_at: gone }), null);
  assert.equal(await who(undefined), null);
  // Not a Rezekii token at all: the database isn't asked.
  const { calls } = await withDb(() => [], () => whoseToken("hello"));
  assert.equal(calls.length, 0);
});

test("Allow only goes ahead for a registered app returning to an address it registered", async () => {
  const q = (redirect: string) => new URLSearchParams({ response_type: "code", client_id: "rzc_abcdefghijklmnopqrstuv", redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256" });
  const client = { id: "rzc_abcdefghijklmnopqrstuv", name: "Claude", redirect_uris: ["https://claude.ai/cb"], secret_hash: null };
  assert.equal(((await withDb(() => [client], () => checkAuthorize(q("https://claude.ai/cb")))).result as { ok: boolean }).ok, true);
  assert.equal(((await withDb(() => [client], () => checkAuthorize(q("https://claude.ai/elsewhere")))).result as { ok: boolean }).ok, false);
  assert.equal(((await withDb(() => [], () => checkAuthorize(q("https://claude.ai/cb")))).result as { ok: boolean }).ok, false);
});
