/** The AI label on Facebook and Instagram (docs/flows/ai-label.md A1–A9). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { finishFacebookReel } from "../../integrations/meta/facebook.ts";
import { createInstagramPhotos, createInstagramReel } from "../../integrations/meta/instagram.ts";
import { encryptToken } from "../creator-accounts/token-crypto.ts";
import { publishSocialPost } from "./publisher.ts";
import { aiLabelRefused, cleanSettings } from "./settings.ts";
import type { SocialPostRow } from "./store.ts";

process.env.SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_SECRET_KEY ??= "test";
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

type Call = { url: URL; method: string; form: Record<string, string>; json: Record<string, unknown> | null };
async function withApi(reply: (url: URL) => unknown, run: () => Promise<unknown>): Promise<Call[]> {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const body = init.body ? String(init.body) : "";
    const isJson = body.startsWith("{") || body.startsWith("[");
    calls.push({ url, method: init.method ?? "GET", form: isJson ? {} : Object.fromEntries(new URLSearchParams(body)), json: isJson ? JSON.parse(body) : null });
    return new Response(JSON.stringify(reply(url) ?? {}));
  }) as typeof fetch;
  try {
    await run();
    return calls;
  } finally {
    globalThis.fetch = real;
  }
}
const ok = () => ({ id: "c1" });
const meta = (calls: Call[]) => calls.filter((c) => c.url.host.startsWith("graph.") && c.method === "POST");

test("A1: the AI label is off unless it was switched on, for Facebook and Instagram", () => {
  for (const p of ["facebook", "instagram"] as const) {
    assert.equal((cleanSettings(p, {}) as { aigc: boolean }).aigc, false);
    assert.equal((cleanSettings(p, { aigc: "true" }) as { aigc: boolean }).aigc, false);
    assert.equal((cleanSettings(p, { aigc: true }) as { aigc: boolean }).aigc, true);
  }
});

test("A2: a Facebook Reel, published or draft, carries is_ai_generated only when on", async () => {
  for (const draft of [false, true]) {
    const on = await withApi(ok, () => finishFacebookReel("pg", "tok", "v1", "Cap", draft, true));
    assert.equal(on[0].form.is_ai_generated, "true");
    assert.equal(on[0].form.video_state, draft ? "DRAFT" : "PUBLISHED");
  }
  const off = await withApi(ok, () => finishFacebookReel("pg", "tok", "v1", "Cap"));
  assert.equal(off[0].form.is_ai_generated, undefined);
});

test("A3: an Instagram Reel carries it through either sign-in", async () => {
  for (const auth of ["ig-tok", { token: "page-tok", viaFacebook: true as const }]) {
    const on = await withApi(ok, () => createInstagramReel("ig1", auth, "https://s/v.mp4", "Cap", { aigc: true }));
    assert.equal(on[0].form.is_ai_generated, "true");
    const off = await withApi(ok, () => createInstagramReel("ig1", auth, "https://s/v.mp4", "Cap", { aigc: false }));
    assert.equal(off[0].form.is_ai_generated, undefined);
  }
});

test("A4: an Instagram photo carries it; a carousel only on the post, never on its photos", async () => {
  const one = await withApi(ok, () => createInstagramPhotos("ig1", "tok", ["https://s/a.jpg"], "Cap", { aigc: true }));
  assert.equal(one[0].form.is_ai_generated, "true");
  const many = await withApi(ok, () => createInstagramPhotos("ig1", "tok", ["https://s/a.jpg", "https://s/b.jpg"], "Cap", { aigc: true }));
  assert.deepEqual(many.map((c) => c.form.is_ai_generated), [undefined, undefined, "true"]);
});

test("A5: only Facebook photo posts are refused with the label on", () => {
  assert.equal(aiLabelRefused("facebook", true, true), true);
  assert.equal(aiLabelRefused("facebook", true, false), false);
  assert.equal(aiLabelRefused("facebook", false, true), false);
  assert.equal(aiLabelRefused("instagram", true, true), false);
});

test("A9: a Facebook video that isn't a Reel carries is_ai_generated only when on", async () => {
  for (const d of [2, 150, null]) {
    for (const aigc of [true, false]) {
      const calls = await withApi(api("facebook"), () => publishSocialPost(row({ duration_sec: d, settings: { aigc } } as Partial<SocialPostRow>)));
      const sent = meta(calls).find((c) => c.url.pathname.endsWith("/videos"));
      assert.ok(sent);
      assert.equal(sent.form.is_ai_generated, aigc ? "true" : undefined);
    }
  }
});

const account = (platform: "facebook" | "instagram") => ({ id: "a1", platform, external_id: "ext", name: "Page", status: "active", connected_via: "instagram", token_enc: encryptToken("tok"), token_expires_at: null });
const row = (patch: Partial<SocialPostRow>): SocialPostRow => ({ id: "p1", group_id: "g1", account_id: "a1", platform: "facebook", source: "link", storage_path: null, photo_paths: null, link_url: "https://example.com/v.mp4", duration_sec: 30, caption: "Cap", first_comment: "", comment_image_path: null, container_id: null, attempts: 1, scheduled_at: new Date().toISOString(), created_at: new Date().toISOString(), settings: { aigc: true }, ...patch }) as SocialPostRow;
const api = (platform: "facebook" | "instagram") => (url: URL) => (url.pathname.endsWith("/social_accounts") ? [account(platform)] : url.host === "example.supabase.co" ? [] : { id: "c1", video_id: "v1", success: true });

test("A6: a scheduled or retried post keeps the label when the timer sends it", async () => {
  const fb = await withApi(api("facebook"), () => publishSocialPost(row({})));
  assert.equal(meta(fb).find((c) => c.form.upload_phase === "finish")?.form.is_ai_generated, "true");
  const ig = await withApi(api("instagram"), () => publishSocialPost(row({ platform: "instagram" })));
  assert.equal(meta(ig).find((c) => c.url.pathname.endsWith("/media"))?.form.is_ai_generated, "true");
});

test("A7: an AI post Facebook can't label is failed with the reason and never sent", async () => {
  for (const patch of [{ photo_paths: ["u/a.jpg"] }, { photo_paths: ["u/a.jpg", "u/b.jpg"] }]) {
    const calls = await withApi(api("facebook"), async () => assert.equal(await publishSocialPost(row(patch)), "failed"));
    assert.equal(meta(calls).filter((c) => c.url.host !== "example.supabase.co").length, 0);
    assert.ok(calls.some((c) => c.method === "PATCH" && c.json?.status === "failed" && /AI label/.test(String(c.json?.last_error))));
  }
});
