import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { signedMediaUrl, updateSocialPost, cleanUpGroup } from "../social/store.ts";
import { updatePost } from "../posting/store.ts";
import { channelProblems, shopeeProblems, type Platform } from "../social/rules.ts";
import { CAPTION_MAX } from "../posting/rules.ts";
import { aiLabelRefused, AI_LABEL_NO_PHOTOS } from "../social/settings.ts";
import { settlePostRefunds } from "../rewards/post-credits.ts";

/**
 * What the connector's list_posts, update_post and delete_post do with posts (owner, 22 Dec 2026: "ok"). They read and change
 * the posts and social_posts tables directly, for the connection's own user only.
 */
export class PostToolError extends Error {}

type Row = Record<string, unknown> & { id: string; status: string; caption: string; scheduled_at: string | null; created_at: string };
const UUID = /^[0-9a-f-]{36}$/;
const rows = async (path: string) => {
  const res = await supabaseRest(path);
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data)) throw new PostToolError("Rezekii couldn't read the posts just now. Please try again.");
  return data as Row[];
};

export type ListArgs = { post_id?: string; app?: string; status?: string; since?: string; until?: string; offset?: number; limit?: number; caption_contains?: string };

const STATUS_NAME: Record<string, string> = { sent_to_inbox: "posted" };
const when = (v: unknown, name: string) => {
  if (v === undefined || v === "") return null;
  // A date alone (2026-11-05) means that day from 00:00 Malaysia time.
  const s = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00+08:00` : String(v);
  const d = new Date(s);
  if (isNaN(d.getTime())) throw new PostToolError(`${name} must be a date like 2026-11-05 or a time like 2026-11-05T08:00:00+08:00.`);
  return d.toISOString();
};

/** The video's link: the pasted link, or a link to the stored upload that works for 6 hours. */
async function videoLink(r: Row): Promise<string | null> {
  if (typeof r.link_url === "string" && r.link_url) return r.link_url;
  if (typeof r.storage_path === "string" && r.storage_path && !(Array.isArray(r.photo_paths) && r.photo_paths.length)) return signedMediaUrl(r.storage_path).catch(() => null);
  return null;
}

/** Every post, old ones too: filters by id, app, state, dates and words, newest first, paged with offset. Captions are whole. */
export async function listPostsFull(userId: string, a: ListArgs) {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(a.limit ?? 20)) || 20));
  const offset = Math.max(0, Math.floor(Number(a.offset ?? 0)) || 0);
  if (a.post_id !== undefined && !UUID.test(a.post_id)) throw new PostToolError("post_id must be a post id from list_posts.");
  const since = when(a.since, "since");
  const until = when(a.until, "until");
  const app = a.app?.toLowerCase();
  if (app && !["tiktok", "facebook", "instagram", "threads", "shopee"].includes(app)) throw new PostToolError("app must be one of tiktok, facebook, instagram, threads, shopee.");
  const status = a.status === "posted" ? "in.(posted,sent_to_inbox)" : a.status ? `eq.${a.status.replace(/[^a-z_]/g, "")}` : null;
  // The time a post counts at: when it went out, else when it is due, else when it was made.
  const filters = [
    `user_id=eq.${userId}`,
    ...(a.post_id ? [`id=eq.${a.post_id}`] : []),
    ...(status ? [`status=${status}`] : []),
    ...(a.caption_contains ? [`caption=ilike.*${encodeURIComponent(a.caption_contains.replace(/[*,()]/g, " ").slice(0, 100))}*`] : []),
    ...(since ? [`created_at=gte.${encodeURIComponent(since)}`] : []),
    ...(until ? [`created_at=lt.${encodeURIComponent(until)}`] : []),
  ].join("&");
  // Both tables are read up to offset+limit rows each, merged newest first, then cut: paging stays exact across them.
  const need = offset + limit;
  const order = "order=created_at.desc,id.desc";
  const [tt, social] = await Promise.all([
    !app || app === "tiktok" ? rows(`posts?${filters}&${order}&limit=${need}`) : Promise.resolve([] as Row[]),
    app === "tiktok" ? Promise.resolve([] as Row[]) : rows(`social_posts?${filters}${app ? `&platform=eq.${app}` : ""}&${order}&limit=${need}`),
  ]);
  const all = [...tt.map((r) => ({ app: "tiktok", r })), ...social.map((r) => ({ app: String(r.platform), r }))].sort((x, y) => (x.r.created_at < y.r.created_at ? 1 : x.r.created_at > y.r.created_at ? -1 : 0));
  const page = all.slice(offset, offset + limit);
  const posts = await Promise.all(
    page.map(async ({ app, r }) => {
      const settings = (r.settings ?? {}) as Record<string, unknown>;
      const editable = ["draft", "scheduled", "failed"].includes(r.status);
      return {
        post_id: r.id,
        app,
        channel: app === "tiktok" ? undefined : r.account_name ?? undefined,
        group_id: r.group_id ?? undefined,
        tiktok_post_id: r.tiktok_post_id && app !== "tiktok" ? r.tiktok_post_id : undefined,
        state: STATUS_NAME[r.status] ?? r.status,
        created_at: r.created_at,
        scheduled_at: r.scheduled_at,
        posted_at: r.posted_at ?? null,
        caption: r.caption,
        first_comment: r.first_comment || undefined,
        ai_label: app === "tiktok" ? r.is_aigc === true : settings.aigc === true,
        video_url: r.photo_paths ? undefined : await videoLink(r),
        photo_post: r.photo_paths ? true : undefined,
        duration_seconds: r.duration_sec ?? undefined,
        link: r.permalink ?? undefined,
        error: r.last_error || undefined,
        can_edit: editable,
      };
    }),
  );
  return { posts, count: posts.length, offset, limit, has_more: all.length > offset + limit, newest_first_by: "created_at" };
}

const EDITABLE = ["draft", "scheduled", "failed"];
const APP_LIST = ["tiktok", "facebook", "instagram", "threads", "shopee"];

/** The user's own post, from the right table, only while it hasn't gone out. Anything publishing or published is refused. */
async function ownPost(userId: string, app: unknown, id: unknown, doing: string) {
  if (typeof app !== "string" || !APP_LIST.includes(app)) throw new PostToolError(`app must be one of ${APP_LIST.join(", ")}.`);
  if (typeof id !== "string" || !UUID.test(id)) throw new PostToolError("post_id must be a post id from list_posts.");
  const r = (await rows(`${app === "tiktok" ? "posts" : "social_posts"}?id=eq.${id}&user_id=eq.${userId}&limit=1`))[0];
  if (!r) throw new PostToolError("That post isn't in this account.");
  if (!EDITABLE.includes(r.status)) {
    const why = r.status === "cancelled" ? "it is already cancelled" : r.status === "removed" ? "it was removed" : ["posted", "sent_to_inbox"].includes(r.status) ? "it is already published" : `it is ${r.status} right now`;
    throw new PostToolError(`Can't ${doing} this post: ${why}. Only drafts, scheduled and failed posts can be changed.`);
  }
  return r;
}

export type UpdateArgs = { app?: string; post_id?: string; caption?: string; scheduled_at?: string; ai_label?: boolean; first_comment?: string };

/** Changes a draft, scheduled or failed post: its caption (hashtags included), time, AI label or first comment. Status stays as it was. */
export async function updatePostFull(userId: string, a: UpdateArgs) {
  const r = await ownPost(userId, a.app, a.post_id, "change");
  const app = a.app as string;
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  const photo = Array.isArray(r.photo_paths) && r.photo_paths.length > 0;
  const duration = (r.duration_sec as number | null | undefined) ?? null;
  if (a.caption !== undefined) {
    const caption = String(a.caption);
    const problems =
      app === "tiktok"
        ? [...(caption.length > CAPTION_MAX ? [`The TikTok caption is over ${CAPTION_MAX} characters.`] : []), ...(/shopee/i.test(caption) ? ["A TikTok caption can't contain a Shopee link or hashtag."] : [])]
        : app === "shopee"
          ? shopeeProblems(caption, duration)
          : channelProblems(app as Platform, caption, String(a.first_comment ?? r.first_comment ?? ""), duration);
    if (problems.length) throw new PostToolError(problems.join(" "));
    patch.caption = caption;
    changed.push("caption");
  }
  if (a.first_comment !== undefined) {
    if (app === "tiktok") throw new PostToolError("TikTok posts have no first comment.");
    patch.first_comment = String(a.first_comment);
    changed.push("first_comment");
  }
  let at: string | null = null;
  if (a.scheduled_at !== undefined) {
    at = when(a.scheduled_at, "scheduled_at");
    const ms = at ? new Date(at).getTime() : 0;
    if (!at || ms < Date.now() + 60_000) throw new PostToolError("scheduled_at must be at least a minute from now.");
    if (ms > Date.now() + 60 * 86_400_000) throw new PostToolError("scheduled_at can be at most 60 days ahead.");
    if (app !== "tiktok" && r.tiktok_post_id) throw new PostToolError("This channel post follows its TikTok post's time. Change the time on the TikTok post instead.");
    patch.scheduled_at = at;
    if (r.status === "scheduled" || r.status === "failed") patch.next_attempt_at = at;
    changed.push("scheduled_at");
  }
  if (a.ai_label !== undefined) {
    if (typeof a.ai_label !== "boolean") throw new PostToolError("ai_label must be true or false.");
    if (app === "tiktok") patch.is_aigc = a.ai_label;
    else {
      if (app === "facebook" && aiLabelRefused("facebook", a.ai_label, photo)) throw new PostToolError(AI_LABEL_NO_PHOTOS);
      patch.settings = { ...((r.settings as Record<string, unknown>) ?? {}), aigc: a.ai_label };
    }
    changed.push("ai_label");
  }
  if (!changed.length) throw new PostToolError("Nothing to change: give caption, scheduled_at, ai_label or first_comment.");
  if (app === "tiktok") {
    await updatePost(r.id, patch);
    // Its unpublished channel posts follow a new time.
    if (at) {
      const kids = await rows(`social_posts?tiktok_post_id=eq.${r.id}&status=in.(scheduled,failed,draft)&select=id,status,caption,created_at,scheduled_at`);
      for (const k of kids) await updateSocialPost(k.id, { scheduled_at: at, ...(k.status !== "draft" ? { next_attempt_at: at } : {}) } as never);
    }
  } else await updateSocialPost(r.id, patch as never);
  return { post_id: r.id, app, state: r.status, changed, scheduled_at: at ?? r.scheduled_at };
}

/** "Delete" = cancel: the post leaves the lists' to-do side and its credits come back, but the row stays so it can be recovered. */
export async function deletePostFull(userId: string, a: { app?: string; post_id?: string }) {
  const r = await ownPost(userId, a.app, a.post_id, "delete");
  if (a.app === "tiktok") await updatePost(r.id, { status: "cancelled" } as never);
  else {
    await updateSocialPost(r.id, { status: "cancelled" } as never);
    if (r.group_id) await cleanUpGroup(String(r.group_id)).catch(() => {});
  }
  await settlePostRefunds(userId).catch(() => {});
  return { post_id: r.id, app: a.app, cancelled: true, recoverable: true, note: "Cancelled, not erased: the post stays in list_posts as cancelled." };
}
