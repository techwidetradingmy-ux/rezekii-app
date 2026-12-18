import { MetaError } from "../../integrations/meta/graph.ts";
import { commentOnFacebook, facebookPermalink, facebookPostExists, facebookPostLink, facebookVideo, finishFacebookReel, postFacebookPhotos, postFacebookVideo, startFacebookReel, uploadFacebookReel } from "../../integrations/meta/facebook.ts";
import { commentOnInstagram, createInstagramPhotos, createInstagramReel, instagramContainer, instagramPermalink, instagramPostExists, publishInstagram, type IgAuth } from "../../integrations/meta/instagram.ts";
import { createThreadsPhotos, createThreadsReply, createThreadsVideo, publishThreads, threadsContainer, threadsPermalink, threadsPostExists } from "../../integrations/meta/threads.ts";
import { directLink } from "../posting/media.ts";
import { nextRetry } from "../posting/rules.ts";
import { checkShopee, publishShopee, shopeeStillLive, type ShopeeOutcome } from "../shopee/posting.ts";
import { freshToken, getAccount, igAuth, markReconnect, type SocialAccount } from "./accounts.ts";
import { NAMES, facebookAsReel } from "./rules.ts";
import { AI_LABEL_REELS_ONLY, aiLabelRefused, cleanSettings, songRefused, unreachableUsers, type FacebookSettings, type InstagramSettings, type ThreadsSettings } from "./settings.ts";
import { cleanUpGroup, signedMediaUrl, updateSocialPost, type SocialPostRow } from "./store.ts";
// Reasons are saved in English and shown in her language when read (modules/posting/errors.ts).
import { tx } from "../../lib/i18n/lang.ts";

const STUCK_MS = 30 * 60e3;
/** A Facebook Reel saved as a draft on the Page (S1): nothing is public, so there's no link or first comment. */
const draftOf = (p: SocialPostRow) => p.platform === "facebook" && p.settings?.draft === true;
const msg = (err: unknown) => (err instanceof Error ? (err.name === "TimeoutError" ? `A call took too long and was stopped (${err.message}).` : err.message) : String(err));

/** A try failed: schedule the next try (5 and 25 minutes later), or mark it Failed after the 3rd. Keeps the channel's reason. */
async function recordFailure(p: SocialPostRow, reason: string, opts: { final?: boolean; clearContainer?: boolean } = {}): Promise<string> {
  const next = opts.final ? null : nextRetry(p.attempts, new Date());
  await updateSocialPost(p.id, {
    status: next ? "scheduled" : "failed",
    next_attempt_at: next?.toISOString() ?? null,
    last_error: reason,
    ...(opts.clearContainer ? { container_id: null } : {}),
  });
  if (!next) await cleanUpGroup(p.group_id);
  return next ? "retry" : "failed";
}

/** Meta says the sign-in is no longer valid: the channel shows "Reconnect" and this post fails with that reason. */
async function handleError(p: SocialPostRow, acc: SocialAccount | null, err: unknown, clearContainer = false): Promise<string> {
  if (err instanceof MetaError && err.needsReconnect && acc) {
    await markReconnect(acc.id);
    return recordFailure(p, `${acc.name ?? "This channel"} needs reconnecting in Rezekii (Posts → Channels).`, { final: true });
  }
  return recordFailure(p, msg(err), { clearContainer });
}

async function accountFor(p: SocialPostRow): Promise<SocialAccount | null> {
  return p.account_id ? getAccount(p.account_id) : null;
}

/** What the post carries, for messages: "the photos" or "the video". */
const what = (p: SocialPostRow) => (p.photo_paths?.length ? "the photos" : "the video");

/**
 * One try at a claimed channel post: hands the video or photos to the channel (which fetches them from signed links) and
 * leaves the post "processing" until the channel has it ready; a Facebook photo post is published at once. A post that
 * already has a container resumes instead of posting again.
 */
export async function publishSocialPost(p: SocialPostRow): Promise<string> {
  // Shopee Video (owner, 21 Nov 2026: from rezekii.com's Shopee build): upload, then post once Shopee has the covers.
  if (p.platform === "shopee") {
    if (p.container_id) {
      await updateSocialPost(p.id, { status: "processing" });
      return "resumed";
    }
    return applyShopee(p, await publishShopee(p));
  }
  const acc = await accountFor(p);
  if (!acc) return recordFailure(p, tx("Channel disconnected"), { final: true });
  if (acc.status === "reconnect") return recordFailure(p, `${acc.name ?? "This channel"} needs reconnecting in Rezekii (Posts → Channels).`, { final: true });
  if (p.container_id) {
    await updateSocialPost(p.id, { status: "processing" });
    return "resumed";
  }
  const aigc = p.platform === "facebook" && (cleanSettings("facebook", p.settings) as FacebookSettings).aigc;
  // Never posts AI content to Facebook without its label.
  if (aiLabelRefused(p.platform, aigc, p.duration_sec, !!p.photo_paths?.length)) return recordFailure(p, AI_LABEL_REELS_ONLY, { final: true });
  try {
    const token = await freshToken(acc);
    const photos = p.photo_paths?.length ? await Promise.all(p.photo_paths.map((path) => signedMediaUrl(path))) : null;
    if (photos) return await publishPhotos(p, acc, token, photos);
    const video = p.storage_path ? await signedMediaUrl(p.storage_path) : directLink(p.link_url ?? "");
    let container: string;
    if (p.platform === "facebook") {
      const caption = p.caption;
      if (facebookAsReel(p.duration_sec)) {
        container = await startFacebookReel(acc.external_id, token);
        await updateSocialPost(p.id, { container_id: container });
        await uploadFacebookReel(container, token, video);
        await finishFacebookReel(acc.external_id, token, container, caption, draftOf(p), aigc);
      } else container = await postFacebookVideo(acc.external_id, token, video, caption);
    } else if (p.platform === "instagram") {
      container = await instagramReel(p, acc, igAuth(acc, token), video);
    } else {
      const s = cleanSettings("threads", p.settings) as ThreadsSettings;
      container = await createThreadsVideo(acc.external_id, token, video, p.caption, s);
    }
    await updateSocialPost(p.id, { status: "processing", container_id: container, last_error: null });
    return "sent";
  } catch (err) {
    return handleError(p, acc, err, true);
  }
}

/**
 * An Instagram Reel container. What Instagram can't take is left out and said on the post (S6), rather than failing it: a tagged
 * or collaborator account it can't reach (private, renamed), or the song. Songs go only through Facebook (Meta's Audio API).
 */
async function instagramReel(p: SocialPostRow, acc: SocialAccount, ig: IgAuth, video: string): Promise<string> {
  let s = cleanSettings("instagram", p.settings) as InstagramSettings;
  if (acc.connected_via !== "facebook") s = { ...s, audio: null };
  let saved = p.settings;
  for (let tries = 0; ; tries++) {
    try {
      return await createInstagramReel(acc.external_id, ig, video, p.caption, s);
    } catch (err) {
      if (!(err instanceof MetaError) || err.needsReconnect || tries >= 2) throw err;
      const gone = unreachableUsers(err.message);
      if (gone.length) {
        s = { ...s, tags: s.tags.filter((u) => !gone.includes(u)), collaborators: s.collaborators.filter((u) => !gone.includes(u)) };
        saved = { ...saved, tags: s.tags, collaborators: s.collaborators, dropped: gone };
      } else if (s.audio && songRefused(err.message)) {
        saved = { ...saved, audio: null, songDropped: s.audio.title };
        s = { ...s, audio: null };
      } else throw err;
      await updateSocialPost(p.id, { settings: saved });
    }
  }
}

/** A photo post: Facebook publishes it at once; Instagram and Threads get a container that is published once ready. */
async function publishPhotos(p: SocialPostRow, acc: SocialAccount, token: string, photos: string[]): Promise<string> {
  let container: string;
  if (p.platform === "facebook") {
    const postId = await postFacebookPhotos(acc.external_id, token, photos, p.caption);
    return markPosted(p, postId, await facebookPostLink(postId, token).catch(() => null));
  }
  if (p.platform === "instagram") {
    let s = cleanSettings("instagram", p.settings) as InstagramSettings;
    try {
      container = await createInstagramPhotos(acc.external_id, igAuth(acc, token), photos, p.caption, s);
    } catch (err) {
      // A tagged or collaborator account Instagram can't reach: post without it, and say so (S6), as for Reels.
      const gone = err instanceof MetaError ? unreachableUsers(err.message) : [];
      if (!gone.length) throw err;
      s = { ...s, tags: s.tags.filter((u) => !gone.includes(u)), collaborators: s.collaborators.filter((u) => !gone.includes(u)) };
      await updateSocialPost(p.id, { settings: { ...p.settings, tags: s.tags, collaborators: s.collaborators, dropped: gone } });
      container = await createInstagramPhotos(acc.external_id, igAuth(acc, token), photos, p.caption, s);
    }
  } else container = await createThreadsPhotos(acc.external_id, token, photos, p.caption, cleanSettings("threads", p.settings) as ThreadsSettings);
  await updateSocialPost(p.id, { status: "processing", container_id: container, last_error: null });
  return "sent";
}

/** Still processing: fine for 30 minutes after the post was due, then it counts as failed. */
async function stillProcessing(p: SocialPostRow): Promise<string> {
  if (Date.now() - new Date(p.scheduled_at ?? p.created_at).getTime() > STUCK_MS) return recordFailure(p, p.photo_paths?.length ? tx("The channel didn't finish processing the photos within 30 minutes.") : tx("The channel didn't finish processing the video within 30 minutes."), { final: true });
  return "processing";
}

/** Saves what a Shopee try came to, the same way as the other channels' tries. */
async function applyShopee(p: SocialPostRow, o: ShopeeOutcome): Promise<string> {
  if (o.kind === "sent") {
    // When it was sent: Shopee's covers are only asked for a minute later (posting.ts, COVER_WAIT_MS).
    await updateSocialPost(p.id, { status: "processing", container_id: o.containerId, last_error: null, settings: { ...p.settings, sentAt: new Date().toISOString() } });
    return "sent";
  }
  if (o.kind === "waiting") return stillProcessing(p);
  if (o.kind === "posted") return markPosted(p, o.postId, null);
  return recordFailure(p, o.reason, { final: o.final, clearContainer: o.clearContainer });
}

async function markPosted(p: SocialPostRow, externalId: string, permalink: string | null): Promise<string> {
  await updateSocialPost(p.id, { status: "posted", external_post_id: externalId, permalink, posted_at: new Date().toISOString(), next_attempt_at: null, last_error: null, comment_status: hasComment(p) ? "pending" : "none" });
  if (!hasComment(p)) await cleanUpGroup(p.group_id);
  return "posted";
}

/** Asks the channel how a processing post is doing; publishes it once ready (Instagram and Threads need a publish call). */
export async function checkSocialProcessing(p: SocialPostRow): Promise<string> {
  if (p.platform === "shopee") return applyShopee(p, await checkShopee(p));
  const acc = await accountFor(p);
  if (!acc || !p.container_id) return recordFailure(p, acc ? tx("Nothing to check.") : tx("Channel disconnected"), { final: !acc });
  try {
    const token = await freshToken(acc);
    if (p.platform === "facebook") {
      const v = await facebookVideo(p.container_id, token);
      const st = v.status;
      if (st?.video_status === "error") return recordFailure(p, st.publishing_phase?.errors?.[0]?.message ?? tx("Facebook couldn't process the video."), { clearContainer: true });
      if (st?.publishing_phase?.status === "complete" || st?.video_status === "ready") return markPosted(p, v.post_id ?? p.container_id, draftOf(p) ? null : facebookPermalink(v.permalink_url));
    } else if (p.platform === "instagram") {
      const ig = igAuth(acc, token);
      const c = await instagramContainer(p.container_id, ig);
      if (c.status_code === "FINISHED") {
        const id = await publishInstagram(acc.external_id, ig, p.container_id);
        return markPosted(p, id, await instagramPermalink(id, ig).catch(() => null));
      }
      if (c.status_code === "PUBLISHED") return markPosted(p, p.external_post_id ?? p.container_id, p.permalink);
      if (c.status_code === "ERROR" || c.status_code === "EXPIRED") return recordFailure(p, c.status ? `Instagram couldn't process ${what(p)} (${c.status}).` : p.photo_paths?.length ? tx("Instagram couldn't process the photos.") : tx("Instagram couldn't process the video."), { clearContainer: true });
    } else {
      const c = await threadsContainer(p.container_id, token);
      if (c.status === "FINISHED") {
        const id = await publishThreads(acc.external_id, token, p.container_id);
        return markPosted(p, id, await threadsPermalink(id, token).catch(() => null));
      }
      if (c.status === "PUBLISHED") return markPosted(p, p.external_post_id ?? p.container_id, p.permalink);
      if (c.status === "ERROR" || c.status === "EXPIRED") return recordFailure(p, c.error_message ? `Threads: ${c.error_message}` : p.photo_paths?.length ? tx("Threads couldn't process the photos.") : tx("Threads couldn't process the video."), { clearContainer: true });
    }
    return stillProcessing(p);
  } catch (err) {
    return handleError(p, acc, err);
  }
}

/** A first comment goes out when there's text, or an image (Facebook and Threads take one; Instagram comments are text only). */
const hasComment = (p: SocialPostRow) => !!p.first_comment.trim() || (!!p.comment_image_path && p.platform !== "instagram");

/** The first comment, once the post is live: by the Page, by the Instagram account, or as the account's own Threads reply. */
export async function postFirstComment(p: SocialPostRow): Promise<string> {
  const acc = await accountFor(p);
  const fail = async (reason: string) => {
    await updateSocialPost(p.id, { comment_status: "failed", comment_error: reason });
    await cleanUpGroup(p.group_id);
    return "comment failed";
  };
  if (!acc || !p.external_post_id) return fail(acc ? tx("The post has no id to comment on.") : tx("Channel disconnected"));
  try {
    const token = await freshToken(acc);
    const text = p.first_comment.trim();
    const image = p.comment_image_path && p.platform !== "instagram" ? await signedMediaUrl(p.comment_image_path) : null;
    let id: string;
    if (p.platform === "facebook") id = await commentOnFacebook(p.container_id ?? p.external_post_id, token, text, image);
    else if (p.platform === "instagram") id = await commentOnInstagram(p.external_post_id, igAuth(acc, token), text);
    else {
      const reply = await createThreadsReply(acc.external_id, token, text, p.external_post_id, image);
      for (let i = 0; i < 5; i++) {
        const c = await threadsContainer(reply, token);
        if (c.status === "FINISHED") break;
        if (c.status === "ERROR") throw new Error(c.error_message ?? tx("Threads couldn't create the reply."));
        await new Promise((r) => setTimeout(r, 2000));
      }
      id = await publishThreads(acc.external_id, token, reply);
    }
    await updateSocialPost(p.id, { comment_status: "posted", comment_id: id, comment_error: null });
    await cleanUpGroup(p.group_id);
    return "comment posted";
  } catch (err) {
    if (err instanceof MetaError && err.needsReconnect) await markReconnect(acc.id);
    return fail(msg(err));
  }
}

/**
 * Asks the app whether a posted channel post still exists (P11). Deleted in the app → "removed", so All channels never shows
 * Posted for something that's gone. Any other answer (e.g. Meta busy) just waits for the next check.
 */
export async function checkStillLive(p: SocialPostRow): Promise<string> {
  if (p.platform === "shopee") {
    const now = new Date().toISOString();
    try {
      if (await shopeeStillLive(p)) {
        await updateSocialPost(p.id, { live_checked_at: now });
        return "live";
      }
      await updateSocialPost(p.id, { status: "removed", live_checked_at: now, last_error: "Deleted in Shopee after it was posted." });
      return "removed";
    } catch (err) {
      await updateSocialPost(p.id, { live_checked_at: now });
      return `not checked: ${msg(err)}`;
    }
  }
  const acc = await accountFor(p);
  const id = p.platform === "facebook" ? (p.container_id ?? p.external_post_id) : p.external_post_id;
  const now = new Date().toISOString();
  if (!acc || acc.status !== "active" || !id) {
    await updateSocialPost(p.id, { live_checked_at: now });
    return "skipped";
  }
  try {
    const token = await freshToken(acc);
    const live = p.platform === "facebook" ? await facebookPostExists(id, token) : p.platform === "instagram" ? await instagramPostExists(id, igAuth(acc, token)) : await threadsPostExists(id, token);
    if (live) {
      await updateSocialPost(p.id, { live_checked_at: now });
      return "live";
    }
    await updateSocialPost(p.id, { status: "removed", live_checked_at: now, last_error: `Deleted in ${NAMES[p.platform]} after it was posted.` });
    return "removed";
  } catch (err) {
    await updateSocialPost(p.id, { live_checked_at: now });
    return `not checked: ${msg(err)}`;
  }
}
