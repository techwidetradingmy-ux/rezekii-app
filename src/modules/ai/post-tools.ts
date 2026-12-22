import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { signedMediaUrl } from "../social/store.ts";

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
