import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { sampleGroup, topCategory, ttProducts, ttStats, type NewContact, type NewCreator, type Stage, type Figures, type Target, myDay, type SampleGroup, type TemplateKey, type Templates, type TtProduct, type TtRow, type TtStats } from "./rules.ts";

export type Bd = { id: string; name: string; email: string | null; active: boolean; user_id?: string | null };
export type Creator = NewCreator & { id: string; bd_id: string | null; bd_since: string | null; created_at: string; stage: Stage; last_contact_at: string | null; next_follow_on: string | null; tt?: TtStats | null; month?: Month | null; sent?: number };
/** From the daily records: this month so far, and the last whole month (null until the records cover one). */
export type Month = { since: string; latest: string; paid: number; videos: number; lives: number; last: number | null };
/** What Rezekii already knows about one creator from TikTok's Creator Marketplace. */
export type Market = { nickname: string | null; range: string | null; level: number | null; followers: number | null };
export type Contact = NewContact & { at: string; bd_id: string | null; logged_by: string | null };
export type Settings = { commission_pct: number; protection_days: number; churn_penalty: number | null; templates: Partial<Templates> };
export type Handover = { at: string; from_bd: string | null; to_bd: string | null; changed_by: string | null };
export type AffiliateData = { creators: Creator[]; bds: Bd[]; settings: Settings; targets: Target[]; self?: string };

const COLS = "id,handle,name,category,followers,level,month_gmv,region,whatsapp,joined_on,note,bd_id,bd_since,created_at,stage,last_contact_at,next_follow_on";
const send = (method: "POST" | "PATCH", body: unknown, prefer = "return=representation"): RequestInit => ({ method, headers: { prefer }, body: JSON.stringify(body) });

/** The database hands out at most 1,000 rows at a time, so the list is read in pages. */
async function allCreators(): Promise<Creator[]> {
  const out: Creator[] = [];
  for (let from = 0; ; from += 1000) {
    const page = (await (await supabaseRest(`aos_creators?select=${COLS}&order=created_at.desc,id&limit=1000&offset=${from}`)).json()) as Creator[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

const TT_COLS = "username,campaign_id,product_id,product_name,shop,paid,videos,lives,sample_status,as_of";

/** TikTok's rows for these usernames (stored by the daily refresh), read in pages. */
async function ttRows(handles: string[]): Promise<TtRow[]> {
  const out: TtRow[] = [];
  for (let i = 0; i < handles.length; i += 100) {
    const names = handles.slice(i, i + 100).map((h) => `"${h}"`).join(",");
    for (let from = 0; ; from += 1000) {
      const page = (await (await supabaseRest(`tap_creator_products?username=in.(${names})&select=${TT_COLS}&order=campaign_id,product_id,username&limit=1000&offset=${from}`)).json()) as TtRow[];
      out.push(...page);
      if (page.length < 1000) break;
    }
  }
  return out;
}

/** Each creator with their TikTok totals; null for one who isn't in any of our campaigns. */
async function withTikTok(creators: Creator[]): Promise<Creator[]> {
  const by = new Map<string, TtRow[]>();
  for (const r of await ttRows(creators.map((c) => c.handle))) by.set(r.username, [...(by.get(r.username) ?? []), r]);
  return creators.map((c) => { const rows = by.get(c.handle); return { ...c, tt: rows ? ttStats(rows) : null }; });
}

type RawProfile = { username: string; tt_level: number | null; ids: unknown; shares: unknown };

/**
 * Level and category come from TikTok's profile wherever we have none of our own, so the list and its filters
 * show what the creator page shows. A profile that fails to load leaves the rest of the page usable.
 */
async function withProfiles(creators: Creator[]): Promise<Creator[]> {
  const by = new Map<string, { level: number | null; category: string | null }>();
  try {
    for (let i = 0; i < creators.length; i += 100) {
      const names = creators.slice(i, i + 100).map((c) => `"${c.handle}"`).join(",");
      const rows = (await (await supabaseRest(`market_creators?username=in.(${encodeURIComponent(names)})&select=username,tt_level,ids:detail->category_ids,shares:detail->category_gmv_distribution&limit=1000`)).json()) as RawProfile[];
      for (const r of rows) {
        const had = by.get(r.username);
        by.set(r.username, { level: had?.level ?? r.tt_level, category: had?.category ?? topCategory(r.ids, r.shares) });
      }
    }
  } catch (err) { console.error("[affiliate] profiles", err instanceof Error ? err.message : err); }
  return creators.map((c) => ({ ...c, level: c.level ?? by.get(c.handle)?.level ?? null, category: c.category ?? by.get(c.handle)?.category ?? null }));
}

type Profile = { nickname?: string; follower_count?: number; gmv_range?: { formatted_range?: string } } | null;
type RawMarket = { tt_level: number | null; detail: Profile; market: Profile };

/** One creator's products in our campaigns, and their TikTok profile when Rezekii has read it. */
export async function tiktokDetail(creatorId: string): Promise<{ products: (TtProduct & { track: Track | null })[]; market: Market | null }> {
  const [c] = (await (await supabaseRest(`aos_creators?id=eq.${creatorId}&select=handle`)).json()) as { handle: string }[];
  if (!c) return { products: [], market: null };
  const [rows, found, seen] = await Promise.all([
    ttRows([c.handle]),
    supabaseRest(`market_creators?username=eq.${encodeURIComponent(c.handle)}&select=tt_level,detail,market&limit=5`).then((r) => r.json() as Promise<RawMarket[]>),
    tracks(`&username=eq.${encodeURIComponent(c.handle)}`),
  ]);
  const m = found.find((x) => x.detail?.nickname) ?? found[0];
  return {
    products: ttProducts(rows).map((p) => ({ ...p, track: seen.get(`${c.handle}|${p.id}`) ?? null })),
    market: m ? {
      nickname: m.detail?.nickname ?? m.market?.nickname ?? null,
      range: m.detail?.gmv_range?.formatted_range ?? m.market?.gmv_range?.formatted_range ?? null,
      level: m.tt_level ?? null,
      followers: m.detail?.follower_count ?? m.market?.follower_count ?? null,
    } : null,
  };
}

type RawMonth = { username: string; since: string; latest: string; this_paid: number | string; this_videos: number; this_lives: number; last_paid: number | string | null };

async function months(handles: string[]): Promise<Map<string, Month>> {
  const out = new Map<string, Month>();
  for (let i = 0; i < handles.length; i += 500) {
    const rows = (await (await supabaseRest("rpc/aos_months", send("POST", { p_names: handles.slice(i, i + 500) }))).json()) as RawMonth[];
    for (const r of rows) out.set(r.username, { since: r.since, latest: r.latest, paid: Number(r.this_paid), videos: r.this_videos, lives: r.this_lives, last: r.last_paid === null ? null : Number(r.last_paid) });
  }
  return out;
}

/** Records that fail to load leave the rest of the page usable. */
async function withMonths(creators: Creator[]): Promise<Creator[]> {
  const by = await months(creators.map((c) => c.handle)).catch((err) => { console.error("[affiliate] months", err instanceof Error ? err.message : err); return new Map<string, Month>(); });
  return creators.map((c) => ({ ...c, month: by.get(c.handle) ?? null }));
}

/** One creator's daily records, oldest first: the last 31 days. */
export async function dailyRecords(creatorId: string): Promise<{ day: string; paid: number }[]> {
  const [c] = (await (await supabaseRest(`aos_creators?id=eq.${creatorId}&select=handle`)).json()) as { handle: string }[];
  if (!c) return [];
  const rows = (await (await supabaseRest(`aos_daily?username=eq.${encodeURIComponent(c.handle)}&select=day,paid&order=day.desc&limit=31`)).json()) as { day: string; paid: number | string }[];
  return rows.reverse().map((r) => ({ day: r.day, paid: Number(r.paid) }));
}

/** The manager accepts the suggested tier: last month's recorded sales become the creator's monthly sales. */
export async function useLastMonth(creatorId: string): Promise<boolean> {
  const [c] = (await (await supabaseRest(`aos_creators?id=eq.${creatorId}&select=handle`)).json()) as { handle: string }[];
  const last = c ? (await months([c.handle])).get(c.handle)?.last : null;
  if (last === null || last === undefined) return false;
  await supabaseRest(`aos_creators?id=eq.${creatorId}`, send("PATCH", { month_gmv: last }, "return=minimal"));
  return true;
}

/** Samples first seen shipped this month. Ones already on the way when records began (19 Dec 2026) have no real day, so they don't count. */
async function withSent(creators: Creator[]): Promise<Creator[]> {
  const start = `${myDay().slice(0, 7)}-01`;
  const by = new Map<string, number>();
  for (const key of (await tracks(`&seeded=is.false&or=(shipped_on.gte.${start},and(shipped_on.is.null,delivered_on.gte.${start}))`)).keys()) {
    const name = key.split("|")[0];
    by.set(name, (by.get(name) ?? 0) + 1);
  }
  return creators.map((c) => ({ ...c, sent: by.get(c.handle) ?? 0 }));
}

export async function saveTargets(month: string, rows: (Figures & { bd_id: string })[], by: string): Promise<void> {
  const now = new Date().toISOString();
  await supabaseRest("aos_targets?on_conflict=bd_id,month", send("POST", rows.map((r) => ({ ...r, month, updated_by: by, updated_at: now })), "resolution=merge-duplicates,return=minimal"));
}

export async function setWhatsapp(creatorId: string, phone: string | null): Promise<void> {
  await supabaseRest(`aos_creators?id=eq.${creatorId}`, send("PATCH", { whatsapp: phone }, "return=minimal"));
}

export async function affiliateData(): Promise<AffiliateData> {
  const [creators, bds, settings, targets] = await Promise.all([
    allCreators().then(withProfiles).then(withTikTok).then(withMonths).then(withSent),
    supabaseRest("aos_bds?select=id,name,email,active,user_id&order=name").then((r) => r.json() as Promise<Bd[]>),
    supabaseRest("aos_settings?select=commission_pct,protection_days,churn_penalty,templates&limit=1").then((r) => r.json() as Promise<Settings[]>),
    supabaseRest("aos_targets?select=bd_id,month,sales,creators,samples,posted&order=month.desc&limit=1000").then((r) => r.json() as Promise<Target[]>),
  ]);
  return { creators, bds, targets, settings: settings[0] ?? { commission_pct: 10, protection_days: 30, churn_penalty: null, templates: {} } };
}

/** Adds creators, skipping any handle already in the database (their details and BD stay as they are). Returns how many were new. */
export async function addCreators(list: NewCreator[], bdId: string | null, by: string): Promise<number> {
  let added = 0;
  const since = bdId ? new Date().toISOString() : null;
  for (let i = 0; i < list.length; i += 500) {
    const rows = list.slice(i, i + 500).map((c) => ({ ...c, bd_id: bdId, bd_since: since, bd_changed_by: by, added_by: by }));
    const res = await supabaseRest("aos_creators?on_conflict=handle&select=id", send("POST", rows, "resolution=ignore-duplicates,return=representation"));
    added += ((await res.json()) as unknown[]).length;
  }
  return added;
}

/** New sales figures for creators already in the database, from a fresh Kalodata export. Their BD, stage and contact details stay. */
export async function updateFigures(list: NewCreator[]): Promise<void> {
  for (let i = 0; i < list.length; i += 500) {
    const rows = list.slice(i, i + 500).map((c) => ({ handle: c.handle, name: c.name, followers: c.followers, month_gmv: c.month_gmv }));
    await supabaseRest("aos_creators?on_conflict=handle", send("POST", rows, "resolution=merge-duplicates,return=minimal"));
  }
}

export type Candidate = { handle: string; name: string | null; shop: string | null; paid: number };
export type Allocation = { total: number; pool: number; notStarted: number; withLevel: number; top: Candidate[] };

export async function allocation(): Promise<Allocation> {
  return (await supabaseRest("rpc/aos_allocation", send("POST", {}))).json();
}

/** Saves a split: campaign creators not yet in the database are added, and only ones nobody has are given to the BD. */
export async function saveSplit(owners: { handle: string; bdId: string }[], by: string): Promise<number> {
  const top = new Map((await allocation()).top.map((c) => [c.handle, c]));
  let moved = 0;
  for (const bdId of new Set(owners.map((o) => o.bdId))) {
    const mine = owners.filter((o) => o.bdId === bdId).flatMap((o) => top.get(o.handle) ?? []);
    if (!mine.length) continue;
    moved += await addCreators(mine.map((c) => ({ handle: c.handle, name: c.name, category: null, followers: null, level: null, month_gmv: null, region: null, whatsapp: null, joined_on: null, note: null })), bdId, by);
    for (let i = 0; i < mine.length; i += 100) {
      const names = mine.slice(i, i + 100).map((c) => `"${c.handle}"`).join(",");
      const res = await supabaseRest(`aos_creators?handle=in.(${encodeURIComponent(names)})&bd_id=is.null&select=id`, send("PATCH", { bd_id: bdId, bd_since: new Date().toISOString(), bd_changed_by: by }));
      moved += ((await res.json()) as unknown[]).length;
    }
  }
  return moved;
}

/** A paused or unknown BD can't be given creators. */
export async function isActiveBd(id: string): Promise<boolean> {
  return ((await (await supabaseRest(`aos_bds?id=eq.${id}&active=is.true&select=id`)).json()) as unknown[]).length > 0;
}

/** Gives creators to a BD (or to nobody). Ones already with that BD are left alone, so their start date stays. */
export async function assignCreators(ids: string[], bdId: string | null, by: string): Promise<number> {
  const other = bdId ? `or=(bd_id.is.null,bd_id.neq.${bdId})` : "bd_id=not.is.null";
  let moved = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const res = await supabaseRest(
      `aos_creators?id=in.(${ids.slice(i, i + 100).join(",")})&${other}&select=id`,
      send("PATCH", { bd_id: bdId, bd_since: bdId ? new Date().toISOString() : null, bd_changed_by: by }),
    );
    moved += ((await res.json()) as unknown[]).length;
  }
  return moved;
}

export async function history(creatorId: string): Promise<Handover[]> {
  return (await supabaseRest(`aos_assignments?creator_id=eq.${creatorId}&select=at,from_bd,to_bd,changed_by&order=at.desc,id.desc&limit=50`)).json();
}

/** False when a BD with that name is already there. */
export async function addBd(name: string, email: string | null): Promise<boolean> {
  try {
    await supabaseRest("aos_bds", send("POST", { name, email }, "return=minimal"));
    return true;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Supabase 409")) return false;
    throw err;
  }
}

/** The account a BD signs in with (null takes it away). False when that account is another BD's, or an admin's, or gone. */
export async function setBdLogin(bdId: string, userId: string | null): Promise<boolean> {
  let email: string | null = null;
  if (userId) {
    const [u] = (await (await supabaseRest(`app_users?id=eq.${userId}&role=eq.creator&select=email,login_email`)).json()) as { email: string | null; login_email: string | null }[];
    if (!u) return false;
    email = u.email ?? u.login_email;
  }
  try {
    await supabaseRest(`aos_bds?id=eq.${bdId}`, send("PATCH", { user_id: userId, email }, "return=minimal"));
    return true;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Supabase 409")) return false;
    throw err;
  }
}

/** Whether this creator (by id or TikTok username) is that BD's. */
export async function isMine(bdId: string, by: { id: string } | { handle: string }): Promise<boolean> {
  const match = "id" in by ? `id=eq.${by.id}` : `handle=eq.${encodeURIComponent(by.handle)}`;
  return ((await (await supabaseRest(`aos_creators?${match}&bd_id=eq.${bdId}&select=id`)).json()) as unknown[]).length > 0;
}

export async function setBdActive(id: string, active: boolean): Promise<void> {
  await supabaseRest(`aos_bds?id=eq.${id}`, send("PATCH", { active }, "return=minimal"));
}

export async function saveSettings(s: Omit<Settings, "templates">, by: string): Promise<void> {
  await supabaseRest("aos_settings?id=is.true", send("PATCH", { ...s, updated_by: by, updated_at: new Date().toISOString() }, "return=minimal"));
}

export async function contacts(creatorId: string): Promise<Contact[]> {
  return (await supabaseRest(`aos_contacts?creator_id=eq.${creatorId}&select=at,bd_id,channel,stage,note,next_follow_on,logged_by&order=at.desc,id.desc&limit=50`)).json();
}

export async function stageOf(creatorId: string): Promise<Stage | null> {
  return ((await (await supabaseRest(`aos_creators?id=eq.${creatorId}&select=stage`)).json()) as { stage: Stage }[])[0]?.stage ?? null;
}

/** The database updates the creator's stage, last contact and follow-up date in the same step. */
export async function logContact(creatorId: string, c: NewContact, by: string): Promise<void> {
  await supabaseRest("aos_contacts", send("POST", { creator_id: creatorId, ...c, logged_by: by }, "return=minimal"));
}

/** Gives a creator to a BD only if nobody has them, then says who has them now, so two BDs can't both take one. */
export async function claimCreator(id: string, bdId: string, by: string): Promise<string | null> {
  await supabaseRest(`aos_creators?id=eq.${id}&bd_id=is.null`, send("PATCH", { bd_id: bdId, bd_since: new Date().toISOString(), bd_changed_by: by }, "return=minimal"));
  return ((await (await supabaseRest(`aos_creators?id=eq.${id}&select=bd_id`)).json()) as { bd_id: string | null }[])[0]?.bd_id ?? null;
}

/** An empty text goes back to the built-in wording. */
export async function saveTemplate(key: TemplateKey, text: string, by: string): Promise<void> {
  const [row] = (await (await supabaseRest("aos_settings?select=templates&limit=1")).json()) as { templates: Partial<Templates> | null }[];
  const templates = { ...row?.templates };
  if (text) templates[key] = text;
  else delete templates[key];
  await supabaseRest("aos_settings?id=is.true", send("PATCH", { templates, updated_by: by, updated_at: new Date().toISOString() }, "return=minimal"));
}

/** One sample: a creator and a product in our campaigns, with TikTok's status and what that product has done. */
export type Track = { requested_on: string | null; approved_on: string | null; shipped_on: string | null; delivered_on: string | null; posted_on: string | null; seeded: boolean; courier: string | null; tracking: string | null };
type TrackRow = Track & { username: string; product_id: string };
const TRACK_COLS = "username,product_id,requested_on,approved_on,shipped_on,delivered_on,posted_on,seeded,courier,tracking";

/** The recorded steps, keyed "username|product". Today's steps are recorded first. A failure leaves the samples usable. */
async function tracks(filter = ""): Promise<Map<string, Track>> {
  const out = new Map<string, Track>();
  try {
    await supabaseRest("rpc/aos_record_samples", send("POST", {}));
    for (let from = 0; ; from += 1000) {
      const page = (await (await supabaseRest(`aos_sample_track?select=${TRACK_COLS}${filter}&order=username,product_id&limit=1000&offset=${from}`)).json()) as TrackRow[];
      for (const { username, product_id, ...t } of page) out.set(`${username}|${product_id}`, t);
      if (page.length < 1000) break;
    }
  } catch (err) { console.error("[affiliate] sample track", err instanceof Error ? err.message : err); }
  return out;
}

export async function saveTracking(username: string, productId: string, courier: string | null, tracking: string | null, by: string): Promise<void> {
  await supabaseRest("aos_sample_track?on_conflict=username,product_id", send("POST", { username, product_id: productId, courier, tracking, updated_by: by, updated_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal"));
}

export type Sample = { productId: string; track: Track | null; username: string; nick: string | null; product: string; shop: string | null; image: string | null; status: string; group: SampleGroup; paid: number; videos: number; lives: number; asOf: string | null };
type RawSample = { username: string; nick_name: string | null; product_id: string; product_name: string | null; shop: string | null; image: string | null; sample_status: string; paid: number | string | null; videos: number | null; lives: number | null; as_of: string | null };

/** Every sample TikTok shows in our campaigns, newest reading first. One line per creator and product. */
export async function samples(): Promise<Sample[]> {
  const out = new Map<string, Sample>();
  for (let from = 0; ; from += 1000) {
    const page = (await (await supabaseRest(`tap_creator_products?sample_status=not.in.(NotRequested,"")&select=username,nick_name,product_id,product_name,shop,image,sample_status,paid,videos,lives,as_of&order=as_of.desc,campaign_id,product_id,username&limit=1000&offset=${from}`)).json()) as RawSample[];
    for (const r of page) {
      const group = sampleGroup(r.sample_status), key = `${r.username}|${r.product_id}`, had = out.get(key);
      if (had) { had.paid += Number(r.paid) || 0; had.videos += r.videos ?? 0; had.lives += r.lives ?? 0; }
      else if (group) out.set(key, { productId: r.product_id, track: null, username: r.username, nick: r.nick_name, product: r.product_name?.trim() || r.product_id, shop: r.shop, image: r.image, status: r.sample_status, group, paid: Number(r.paid) || 0, videos: r.videos ?? 0, lives: r.lives ?? 0, asOf: r.as_of });
    }
    if (page.length < 1000) break;
  }
  const seen = await tracks();
  return [...out].map(([key, s]) => ({ ...s, track: seen.get(key) ?? null }));
}
