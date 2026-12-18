/**
 * Post settings per app (docs/flows/social-posting.md S1–S5), kept free of I/O so New post and the server check them the
 * same way. Only what each app's API offers: Meta has no private ("Only me") posts for Facebook, Instagram or Threads.
 */
import { makeT, tx, type T } from "../../lib/i18n/lang.ts";
import { REEL_SECONDS, facebookAsReel, hashtags, type Platform } from "./rules.ts";

/** English, as written (the server's checks); New post passes its own translator. */
const EN: T = makeT(null);

export type ReplyControl = "everyone" | "accounts_you_follow" | "followers_only" | "mentioned_only";
export const REPLY_CONTROLS: [ReplyControl, string][] = [["everyone", tx("Everyone")], ["accounts_you_follow", tx("Accounts you follow")], ["followers_only", tx("Your followers")], ["mentioned_only", tx("Only accounts you mention")]];
export type TrialMode = "off" | "manual" | "auto";

/** `aigc`: the post was made or heavily edited with AI, so Meta gets its AI label (`is_ai_generated`). */
export type FacebookSettings = { draft: boolean; aigc: boolean };
/**
 * A licensed song on a Reel (owner, 23 Nov 2026; Meta's Instagram Audio API, through Facebook only). `volume` is the song's
 * loudness (Instagram's 1–100); the video's own sound stays at full volume.
 */
export type InstagramSong = { id: string; title: string; artist: string; volume: number };
export type SongVolume = "low" | "medium" | "full";
export const SONG_VOLUMES: Record<SongVolume, number> = { low: 25, medium: 50, full: 100 };
export type InstagramSettings = { feed: boolean; collaborators: string[]; tags: string[]; trial: TrialMode; audio: InstagramSong | null; aigc: boolean };
export type ThreadsSettings = { replies: ReplyControl; topic: string };
export type Settings = { facebook: FacebookSettings; instagram: InstagramSettings; threads: ThreadsSettings };
export const DEFAULT_SETTINGS: Settings = { facebook: { draft: false, aigc: false }, instagram: { feed: true, collaborators: [], tags: [], trial: "off", audio: null, aigc: false }, threads: { replies: "everyone", topic: "" } };

export const COLLABORATORS_MAX = 3;
/** People tagged in a Reel (Instagram's own limit in the app). */
export const TAGS_MAX = 20;
export const TOPIC_MAX = 50;
const USERNAME = /^[a-z0-9._]{1,30}$/;

/** Instagram usernames from what was typed ("@a, b c"): the valid ones, lower case, up to 3; `bad` lists the rest. */
export function parseCollaborators(input: string | string[]): { list: string[]; bad: string[] } {
  const parts = (Array.isArray(input) ? input : input.split(/[\s,]+/)).map((s) => String(s).trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
  const list: string[] = [], bad: string[] = [];
  for (const p of parts) {
    if (!USERNAME.test(p)) bad.push(p);
    else if (!list.includes(p)) list.push(p);
  }
  return { list, bad };
}

/** A Threads topic as Threads takes it: no #, no periods or ampersands, 1–50 characters (empty = no topic). */
export const cleanTopic = (s: string) => s.trim().replace(/^#+/, "").replace(/[.&]/g, "").replace(/\s+/g, " ").trim().slice(0, TOPIC_MAX);

/** The topic Rezekii suggests for Threads: the main caption's first hashtag. */
export const threadsTopic = (main: string) => cleanTopic(hashtags(main)[0] ?? "");

/** What the server keeps for one channel post, from what the browser sent (anything unknown falls back to the default). */
export function cleanSettings(platform: Platform, raw: unknown): FacebookSettings | InstagramSettings | ThreadsSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (platform === "facebook") return { draft: r.draft === true, aigc: r.aigc === true };
  if (platform === "instagram") {
    const trial = r.trial === "manual" || r.trial === "auto" ? r.trial : "off";
    const names = (k: string) => parseCollaborators(Array.isArray(r[k]) ? (r[k] as string[]) : []).list;
    return { feed: r.feed !== false, collaborators: names("collaborators").slice(0, COLLABORATORS_MAX), tags: names("tags").slice(0, TAGS_MAX), trial, audio: cleanSong(r.audio), aigc: r.aigc === true };
  }
  const replies = REPLY_CONTROLS.some(([v]) => v === r.replies) ? (r.replies as ReplyControl) : "everyone";
  return { replies, topic: cleanTopic(typeof r.topic === "string" ? r.topic : "") };
}

/** A song as the browser sent it, or null (unknown volumes fall back to medium). */
function cleanSong(raw: unknown): InstagramSong | null {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof a.id !== "string" || !/^[\w-]{1,64}$/.test(a.id)) return null;
  const volume = Object.values(SONG_VOLUMES).includes(Number(a.volume)) ? Number(a.volume) : SONG_VOLUMES.medium;
  return { id: a.id, title: String(a.title ?? "").slice(0, 200), artist: String(a.artist ?? "").slice(0, 200), volume };
}

/** Instagram turned the song down (Meta's words name the audio, song, music or its licence): the Reel goes without it. */
export const songRefused = (message: string) => /audio[_ ]?(id|configuration)|\bsong\b|\bmusic\b|licen[cs]/i.test(message);

/**
 * Facebook takes the AI label on Reels only: its photo posts and longer videos have no such setting, so an AI post of those is
 * refused rather than sent without the label. The same words in the server's check, New post and the sender.
 */
export const AI_LABEL_REELS_ONLY = tx("Rezekii can only add the AI label on Facebook to Reels (videos of 3–90 seconds). Untick Facebook and post this one there yourself with the AI label on.");
export const aiLabelRefused = (platform: Platform, aigc: boolean, durationSec: number | null | undefined, isPhotos: boolean) => platform === "facebook" && aigc && (isPhotos || !facebookAsReel(durationSec));

/** Plain-language problems with a channel's settings that block scheduling (empty = OK). */
export function settingsProblems(platform: Platform, s: Partial<Settings[Platform]>, durationSec?: number | null, collaboratorsTyped?: string, tagsTyped?: string, t: T = EN): string[] {
  const out: string[] = [];
  if (platform === "facebook" && (s as FacebookSettings).draft && durationSec != null && (durationSec < REEL_SECONDS.min || durationSec > REEL_SECONDS.max))
    out.push(t("Facebook drafts work for Reels only (videos of 3–90 seconds). Choose Publish, or use a shorter video."));
  if (platform === "instagram" && collaboratorsTyped !== undefined) {
    const { list, bad } = parseCollaborators(collaboratorsTyped);
    if (bad.length) out.push(t("Instagram collaborators: \"{name}\" isn't an Instagram username.", { name: bad[0] }));
    if (list.length > COLLABORATORS_MAX) out.push(t("Instagram allows up to {max} collaborators.", { max: COLLABORATORS_MAX }));
  }
  if (platform === "instagram" && tagsTyped !== undefined) {
    const { list, bad } = parseCollaborators(tagsTyped);
    if (bad.length) out.push(t("Instagram tagged people: \"{name}\" isn't an Instagram username.", { name: bad[0] }));
    if (list.length > TAGS_MAX) out.push(t("Instagram allows up to {max} tagged people.", { max: TAGS_MAX }));
  }
  return out;
}

/** The usernames in Instagram's "The following user(s) cannot be accessed: a, b" (a tag or collaborator it can't reach). */
export function unreachableUsers(message: string): string[] {
  const m = message.match(/cannot be accessed:\s*(.+)$/i);
  return m ? m[1].split(/[\s,]+/).map((u) => u.replace(/^@/, "").replace(/[.]$/, "").toLowerCase()).filter(Boolean) : [];
}
