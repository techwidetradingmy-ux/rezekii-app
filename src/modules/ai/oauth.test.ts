import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { backTo, bearer, newSecret, pkceOk, readAuthorize, readClientDocument, redirectMatches, redirectOk, scramble, serverMetadata, resourceMetadata } from "./oauth.ts";

const verifier = "a".repeat(20) + "B".repeat(20) + "-._~123";
const challenge = createHash("sha256").update(verifier).digest("base64url");

test("an app proves it started the sign-in (PKCE S256)", () => {
  assert.equal(pkceOk(verifier, challenge), true);
  assert.equal(pkceOk(verifier + "x", challenge), false);
  assert.equal(pkceOk("short", challenge), false);
  assert.equal(pkceOk(undefined, challenge), false);
});

test("apps may return to https, their own computer, or their own app link, never a script", () => {
  for (const ok of ["https://claude.ai/api/mcp/auth_callback", "http://localhost:6274/callback", "http://127.0.0.1:1455/auth/callback", "cursor://anysphere.cursor-mcp/oauth/callback"]) assert.equal(redirectOk(ok), true, ok);
  for (const no of ["http://evil.com/cb", "javascript:alert(1)", "data:text/html,x", "https://a.com/cb#frag", "https://u:p@a.com/cb", "not a url", 42]) assert.equal(redirectOk(no), false, String(no));
});

test("the return address must be one the app registered; only its own computer's port may change", () => {
  const reg = ["https://claude.ai/api/mcp/auth_callback", "http://localhost:3118/callback"];
  assert.equal(redirectMatches(reg, "https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(redirectMatches(reg, "http://localhost:52011/callback"), true);
  assert.equal(redirectMatches(reg, "http://localhost:52011/other"), false);
  assert.equal(redirectMatches(reg, "https://claude.ai/other"), false);
  assert.equal(redirectMatches(reg, "http://127.0.0.1:3118/callback"), false);
});

test("an Allow request needs a code request with PKCE and a valid return address", () => {
  const q = new URLSearchParams({ response_type: "code", client_id: "rzc_abc", redirect_uri: "https://claude.ai/cb", code_challenge: challenge, code_challenge_method: "S256", state: "xyz" });
  const r = readAuthorize(q);
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.ask, { clientId: "rzc_abc", redirectUri: "https://claude.ai/cb", challenge, state: "xyz", scope: "posts" });
  const no = (k: string, v: string | null) => {
    const x = new URLSearchParams(q);
    if (v === null) x.delete(k); else x.set(k, v);
    return readAuthorize(x).ok;
  };
  assert.equal(no("code_challenge_method", "plain"), false);
  assert.equal(no("code_challenge", null), false);
  assert.equal(no("response_type", "token"), false);
  assert.equal(no("redirect_uri", "http://evil.com/cb"), false);
  assert.equal(no("client_id", null), false);
});

test("an app's own published details are taken only when they name the same address", () => {
  const url = "https://app.example.com/oauth/client.json";
  assert.deepEqual(readClientDocument(url, { client_id: url, client_name: "Example AI", redirect_uris: ["https://app.example.com/cb"] }), { name: "Example AI", redirectUris: ["https://app.example.com/cb"] });
  assert.equal(readClientDocument(url, { client_id: "https://other.com/x", redirect_uris: ["https://app.example.com/cb"] }), null);
  assert.equal(readClientDocument(url, { client_id: url, redirect_uris: ["javascript:x"] }), null);
});

test("keys and tokens look right and are kept only scrambled", () => {
  assert.match(newSecret("rzk"), /^rzk_[\w-]{43}$/);
  assert.match(newSecret("rzc"), /^rzc_[\w-]{22}$/);
  assert.equal(scramble("x"), createHash("sha256").update("x").digest("hex"));
  assert.equal(bearer("Bearer rza_abc"), "rza_abc");
  assert.equal(bearer("bearer   rza_abc "), "rza_abc");
  assert.equal(bearer("Basic abc"), null);
  assert.equal(bearer(null), null);
});

test("the app is sent back with the answer added to its own address", () => {
  assert.equal(backTo("https://claude.ai/cb?x=1", { code: "rzo_1", state: "s", iss: "https://rezekii.com" }), "https://claude.ai/cb?x=1&code=rzo_1&state=s&iss=https%3A%2F%2Frezekii.com");
  assert.equal(backTo("http://localhost:3000/cb", { error: "access_denied", state: null }), "http://localhost:3000/cb?error=access_denied");
});

test("the sign-in details point at the connector and Rezekii's own pages", () => {
  assert.deepEqual(resourceMetadata("https://rezekii.com").authorization_servers, ["https://rezekii.com"]);
  assert.equal(resourceMetadata("https://rezekii.com").resource, "https://rezekii.com/api/mcp");
  const s = serverMetadata("https://rezekii.com");
  assert.equal(s.issuer, "https://rezekii.com");
  assert.equal(s.token_endpoint, "https://rezekii.com/api/oauth/token");
  assert.deepEqual(s.code_challenge_methods_supported, ["S256"]);
});
