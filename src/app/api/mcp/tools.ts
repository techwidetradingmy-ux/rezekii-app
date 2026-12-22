import { NextRequest } from "next/server";
import { listPostsFull, updatePostFull, deletePostFull, type UpdateArgs, PostToolError, type ListArgs } from "@/modules/ai/post-tools.ts";
import { ToolError, type Tool } from "@/modules/ai/mcp.ts";
import { postsLastHour } from "@/modules/ai/connections.ts";
import { isTikTokKey, openIdOf } from "@/modules/social/picker.ts";
import { GET as publishSetup } from "@/app/api/v2/publish/route";
import { GET as creatorInfo } from "@/app/api/posts/creator-info/route";
import { POST as uploadLink } from "@/app/api/posts/upload/route";
import { POST as tiktokPost } from "@/app/api/posts/route";
import { POST as socialPost } from "@/app/api/social/posts/route";
import { POST as tiktokCancel } from "@/app/api/posts/[id]/cancel/route";
import { POST as tiktokRetry } from "@/app/api/posts/[id]/retry/route";
import { POST as socialAction } from "@/app/api/social/posts/[id]/route";

/**
 * What an AI app can do through Rezekii's connector (owner, 16 Dec 2026). Each tool calls the website's own routes, so a post
 * from an AI app gets the same checks, limits and credits as one made on rezekii.com.
 */
export const POSTS_PER_HOUR = 30;

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
type Data = Record<string, unknown>;

/** Calls one of the website's routes as the connection's admin (actAs is set by /api/mcp). Its error words go back to the AI app. */
async function call(origin: string, handler: Handler | ((req: NextRequest) => Promise<Response>), path: string, body?: unknown, id?: string): Promise<Data> {
  const req = new NextRequest(new URL(path, origin), body === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const res = await (handler as Handler)(req, { params: Promise.resolve({ id: id ?? "" }) });
  const data = (await res.json().catch(() => ({}))) as Data;
  if (!res.ok) {
    const e = data.error;
    throw new ToolError(Array.isArray(e) ? e.join(" ") : typeof e === "string" ? e : `Rezekii said no (${res.status}).`);
  }
  return data;
}

const str = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");
const APPS = ["tiktok", "facebook", "instagram", "threads", "shopee"];
const appOf = (v: unknown) => {
  if (typeof v !== "string" || !APPS.includes(v)) throw new ToolError(`app must be one of ${APPS.join(", ")} (from list_posts).`);
  return v;
};
const postId = (v: unknown) => {
  if (typeof v !== "string" || !/^[0-9a-f-]{36}$/.test(v)) throw new ToolError("post_id must be a channel post id from list_posts.");
  return v;
};
const wallet = (v: unknown) => (v === "seller" ? "seller" : "creator");

export function mcpTools(origin: string, userId: string): Tool[] {
  return [
    {
      name: "list_channels",
      title: "List Channels",
      description: "The user's connected channels (TikTok, Facebook Pages, Instagram, Threads, Shopee) with their channel_id and whether they need reconnecting, plus the credits in the wallet. Call this first.",
      inputSchema: { type: "object", properties: { wallet: { type: "string", enum: ["creator", "seller"], description: "Which wallet's credits to show (default creator)." } }, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a) => {
        const d = await call(origin, publishSetup, `/api/v2/publish?part=setup&side=${wallet(a.wallet)}`);
        const channels = (d.channels as Data[]).map((c) => ({ channel_id: c.key, app: c.app, name: c.name, account: c.sub, status: c.status === "reconnect" ? "needs reconnecting at rezekii.com (Posts → Channels)" : "ready", ...(c.role ? { shopee_role: c.role } : {}) }));
        return { channels, credits: d.credits, posting_is_free: !!d.free, count: channels.length };
      },
    },
    {
      name: "get_tiktok_settings",
      title: "Get TikTok Settings",
      description: "TikTok's current rules for one TikTok channel: the privacy levels it allows, whether comments, duets and stitches can be on, the longest video it takes and the next recommended posting time. TikTok asks for this before each post.",
      inputSchema: { type: "object", properties: { channel_id: { type: "string", description: "A TikTok channel_id from list_channels." } }, required: ["channel_id"], additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: true },
      run: async (a) => {
        const key = str(a.channel_id, 200);
        if (!isTikTokKey(key)) throw new ToolError("channel_id must be a TikTok channel_id from list_channels.");
        return call(origin, creatorInfo, `/api/posts/creator-info?account=${encodeURIComponent(openIdOf(key))}`);
      },
    },
    {
      name: "get_upload_link",
      title: "Get Upload Link",
      description: "A one-time link to upload a video (MP4, MOV or WebM up to 50 MB), a photo (JPG up to 8 MB) or a first-comment image (JPG or PNG up to 8 MB) for create_post. Upload the file with an HTTP PUT to upload_url, then pass upload_path to create_post. For bigger videos, give create_post a public video_url instead.",
      inputSchema: {
        type: "object",
        properties: {
          file_type: { type: "string", enum: ["video/mp4", "video/quicktime", "video/webm", "image/jpeg", "image/png"] },
          size_bytes: { type: "integer", minimum: 1, description: "The file's exact size." },
          purpose: { type: "string", enum: ["video", "photo", "comment-image"], description: "video (default), photo (one photo of a photo post) or comment-image (Facebook and Threads first comment)." },
        },
        required: ["file_type", "size_bytes"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: async (a) => {
        const kind = a.purpose === "photo" || a.purpose === "comment-image" ? a.purpose : undefined;
        const d = await call(origin, uploadLink, "/api/posts/upload", { type: a.file_type, size: a.size_bytes, kind });
        return { upload_path: d.path, upload_url: d.uploadUrl, how_to_upload: `curl -X PUT -H "Content-Type: ${String(a.file_type)}" --data-binary @yourfile "${String(d.uploadUrl)}"` };
      },
    },
    {
      name: "create_post",
      title: "Create Post",
      description:
        "Posts one video (or photo post) to one or more of the user's channels, now, at a time, at the recommended time, or as a free draft. Only call this after the user has seen and approved the exact video, channels, captions and time. Each scheduled channel uses credits. With TikTok in the post, the other channels go out at TikTok's time.",
      inputSchema: {
        type: "object",
        properties: {
          video_url: { type: "string", description: "A public https link to the video file (Google Drive and Dropbox share links work)." },
          upload_path: { type: "string", description: "The upload_path of a video uploaded with get_upload_link." },
          photo_paths: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 35, description: "A photo post: upload_paths of JPG photos (purpose photo), in order." },
          duration_seconds: { type: "number", minimum: 1, description: "The video's length in seconds. Needed for videos." },
          when: { type: "string", description: "now, recommended, draft (saved in Rezekii only, free), or a time like 2026-12-20T20:00:00+08:00 (at least a minute ahead, within 60 days)." },
          wallet: { type: "string", enum: ["creator", "seller"], description: "Which wallet pays the credits (default creator)." },
          tiktok: {
            type: "object",
            description: "Post to a TikTok channel. Read get_tiktok_settings first.",
            properties: {
              channel_id: { type: "string" },
              caption: { type: "string", maxLength: 2200 },
              privacy_level: { type: "string", description: "One of the privacy_level_options from get_tiktok_settings, chosen by the user." },
              allow_comments: { type: "boolean" },
              allow_duet: { type: "boolean" },
              allow_stitch: { type: "boolean" },
              ai_generated: { type: "boolean", description: "Label the video as AI-generated content. The other channels in the same post are labelled too." },
              promotes: { type: "string", enum: ["nothing", "own_brand", "third_party", "both"], description: "Whether it promotes the user's own brand, a third party's (branded content) or both." },
              send_to_inbox: { type: "boolean", description: "Send to the user's TikTok inbox to finish in the app, instead of posting directly." },
              music_usage_agreed: { type: "boolean", description: "The user agreed to TikTok's Music Usage Confirmation. Needed to post directly." },
            },
            required: ["channel_id", "caption", "privacy_level"],
            additionalProperties: false,
          },
          channels: {
            type: "array",
            description: "Facebook Page, Instagram, Threads and Shopee channels, each with its own caption.",
            items: {
              type: "object",
              properties: {
                channel_id: { type: "string" },
                caption: { type: "string" },
                first_comment: { type: "string", description: "Facebook, Instagram and Threads: a comment Rezekii adds right after posting." },
                settings: { type: "object", description: "Optional, as on rezekii.com's New Post. Facebook and Instagram {aigc: true} adds the AI label (required for AI-made content; Facebook takes it on videos of any length, not on photo posts); Facebook {draft: true} saves a Reel as a Page draft; Instagram {feed, collaborators: [usernames], tags: [usernames], trial: off|manual|auto}; Threads {replies: everyone|accounts_you_follow|followers_only|mentioned_only, topic}; Shopee {items: [product ids], duet, stitch, aigc}." },
                ai_generated: { type: "boolean", description: "Label the post as AI-generated content on this channel, like tiktok.ai_generated (same as settings {aigc: true}). Not for Facebook photo posts or Threads." },
              },
              required: ["channel_id", "caption"],
              additionalProperties: false,
            },
          },
          comment_image_path: { type: "string", description: "An upload_path from get_upload_link (purpose comment-image) for the first comment on Facebook and Threads." },
        },
        required: ["when"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      run: async (a) => {
        const sources = [a.video_url, a.upload_path, a.photo_paths].filter((v) => v !== undefined && v !== null && v !== "");
        if (sources.length !== 1) throw new ToolError("Give exactly one of video_url, upload_path or photo_paths.");
        const video = a.photo_paths !== undefined ? { photoPaths: a.photo_paths } : a.upload_path ? { source: "upload", storagePath: str(a.upload_path, 300) } : { source: "link", linkUrl: str(a.video_url, 2000) };
        const durationSec = typeof a.duration_seconds === "number" ? a.duration_seconds : null;
        if (!("photoPaths" in video) && !durationSec) throw new ToolError("Give duration_seconds, the video's length.");
        const when = str(a.when, 40);
        const tk = a.tiktok && typeof a.tiktok === "object" ? (a.tiktok as Data) : null;
        const others = Array.isArray(a.channels) ? (a.channels as Data[]) : [];
        if (!tk && !others.length) throw new ToolError("Pick at least one channel: tiktok and/or channels.");
        if (when !== "draft" && (await postsLastHour(userId)) >= POSTS_PER_HOUR) throw new ToolError(`AI apps can make up to ${POSTS_PER_HOUR} posts an hour. Try again later.`);
        const side = wallet(a.wallet);

        let tiktok: Data | null = null;
        if (tk) {
          const key = str(tk.channel_id, 200);
          if (!isTikTokKey(key)) throw new ToolError("tiktok.channel_id must be a TikTok channel_id from list_channels.");
          const promotes = String(tk.promotes ?? "nothing");
          const d = await call(origin, tiktokPost, "/api/posts", {
            ...video,
            mode: tk.send_to_inbox === true ? "inbox" : "direct",
            caption: str(tk.caption, 2200),
            privacyLevel: str(tk.privacy_level, 60) || null,
            allowComments: tk.allow_comments === true,
            allowDuet: tk.allow_duet === true,
            allowStitch: tk.allow_stitch === true,
            promo: promotes !== "nothing",
            brandOrganic: promotes === "own_brand" || promotes === "both",
            brandedContent: promotes === "third_party" || promotes === "both",
            isAigc: tk.ai_generated === true,
            durationSec,
            consent: tk.music_usage_agreed === true,
            account: openIdOf(key),
            when,
            side,
          });
          tiktok = (d.post as Data) ?? null;
        }
        let social: Data[] = [];
        if (others.length) {
          try {
            const d = await call(origin, socialPost, "/api/social/posts", {
              ...video,
              durationSec,
              when,
              tiktokPostId: tiktok?.id,
              side,
              commentImagePath: a.comment_image_path ? str(a.comment_image_path, 300) : undefined,
              channels: others.map((c) => ({ accountId: str(c.channel_id, 200), caption: str(c.caption), firstComment: str(c.first_comment), settings: c.ai_generated === true ? { ...((c.settings ?? {}) as Data), aigc: true } : c.settings ?? {} })),
            });
            social = (d.posts as Data[]) ?? [];
          } catch (err) {
            if (!tiktok) throw err;
            throw new ToolError(`The TikTok post was saved (post_id ${String(tiktok.id)}, ${String(tiktok.status)}), but the other channels weren't: ${err instanceof Error ? err.message : ""}`);
          }
        }
        const posts = [
          ...(tiktok ? [{ app: "tiktok", post_id: tiktok.id, status: tiktok.status, goes_out_at: tiktok.scheduled_at }] : []),
          ...social.map((p) => ({ app: p.platform, post_id: p.id, channel: p.account_name, status: p.status, goes_out_at: p.scheduled_at })),
        ];
        return { post_key: tiktok?.id ?? social[0]?.group_id ?? null, goes_out_at: posts[0]?.goes_out_at ?? null, posts };
      },
    },
    {
      name: "list_posts",
      title: "List Posts",
      description: "Every post of the user, old ones too (no day or count limit), newest first by created_at. Each has post_id, app, state (draft, scheduled, publishing, processing, posted, failed, cancelled, removed), the FULL caption, first_comment, ai_label, video_url (the original link, or a 6-hour link to the stored upload), scheduled_at, posted_at, link once posted, error, and can_edit (true for draft/scheduled/failed). Filter by post_id, app, status, since/until (dates like 2026-11-05, Malaysia time, on created_at) or caption_contains; page with offset and limit (max 200); has_more says whether more follow.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: { type: "string", description: "Only this post." },
          app: { type: "string", enum: APPS },
          status: { type: "string", description: "draft, scheduled, publishing, processing, posted, failed, cancelled or removed." },
          since: { type: "string", description: "Created on or after this date or time (2026-11-05 means 00:00 Malaysia time)." },
          until: { type: "string", description: "Created before this date or time." },
          caption_contains: { type: "string", description: "Words the caption contains." },
          offset: { type: "integer", minimum: 0, description: "Skip this many posts (default 0)." },
          limit: { type: "integer", minimum: 1, maximum: 200, description: "How many posts (default 20)." },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a) => {
        try {
          return await listPostsFull(userId, a as ListArgs);
        } catch (e) {
          throw e instanceof PostToolError ? new ToolError(e.message) : e;
        }
      },
    },
    {
      name: "update_post",
      title: "Update Post",
      description: "Changes one draft, scheduled or failed post: caption (with hashtags), scheduled_at, ai_label or first_comment. Posts that are publishing or already published are refused. Give only the fields to change. Times without an offset are Malaysia time.",
      inputSchema: {
        type: "object",
        properties: {
          app: { type: "string", enum: APPS },
          post_id: { type: "string", description: "The post_id from list_posts." },
          caption: { type: "string", description: "The whole new caption." },
          scheduled_at: { type: "string", description: "New time, e.g. 2026-12-25T20:00:00+08:00 (at least a minute ahead, at most 60 days)." },
          ai_label: { type: "boolean", description: "Turn the AI-generated label on or off." },
          first_comment: { type: "string", description: "The new first comment (not for TikTok)." },
        },
        required: ["app", "post_id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      run: async (a) => {
        try {
          return await updatePostFull(userId, a as UpdateArgs);
        } catch (e) {
          throw e instanceof PostToolError ? new ToolError(e.message) : e;
        }
      },
    },
    {
      name: "delete_post",
      title: "Delete Post",
      description: "Deletes a draft, scheduled or failed post by cancelling it (credits come back). It is not erased: it stays in list_posts as cancelled. Posts that are publishing or already published are refused.",
      inputSchema: { type: "object", properties: { app: { type: "string", enum: APPS }, post_id: { type: "string", description: "The post_id from list_posts." } }, required: ["app", "post_id"], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      run: async (a) => {
        try {
          return await deletePostFull(userId, a as { app?: string; post_id?: string });
        } catch (e) {
          throw e instanceof PostToolError ? new ToolError(e.message) : e;
        }
      },
    },
    {
      name: "cancel_post",
      title: "Cancel Post",
      description: "Cancels one channel's post before it goes out (its credits come back). A cancelled TikTok post goes back to drafts.",
      inputSchema: { type: "object", properties: { app: { type: "string", enum: APPS }, post_id: { type: "string", description: "The channel's post_id from list_posts or create_post." } }, required: ["app", "post_id"], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      run: async (a) => {
        const app = appOf(a.app);
        const id = postId(a.post_id);
        if (app === "tiktok") await call(origin, tiktokCancel, `/api/posts/${id}/cancel`, {}, id);
        else await call(origin, socialAction, `/api/social/posts/${id}`, { action: "cancel" }, id);
        return { post_id: id, cancelled: true };
      },
    },
    {
      name: "retry_post",
      title: "Retry Post",
      description: "Tries a failed channel post again now (it uses its credits again), or with comment_only sends a posted channel's failed first comment again (free).",
      inputSchema: {
        type: "object",
        properties: { app: { type: "string", enum: APPS }, post_id: { type: "string" }, comment_only: { type: "boolean", description: "Only send the failed first comment again." } },
        required: ["app", "post_id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      run: async (a) => {
        const app = appOf(a.app);
        const id = postId(a.post_id);
        if (app === "tiktok") {
          if (a.comment_only) throw new ToolError("TikTok posts have no first comment.");
          await call(origin, tiktokRetry, `/api/posts/${id}/retry`, {}, id);
        } else await call(origin, socialAction, `/api/social/posts/${id}`, { action: a.comment_only ? "retry-comment" : "retry" }, id);
        return { post_id: id, retrying: true };
      },
    },
  ];
}
