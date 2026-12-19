/** Affiliate OS rules with no database in them, shared by the server, the screen and the tests. */
import { CAT } from "../rankings/build.ts";

export type Tier = "S" | "A" | "B" | "C" | "N";
export const NEW_DAYS = 45;

/**
 * The creator's tier from this month's sales (owner, 17 Dec 2026). N: the first 45 days with us, when the join date is known.
 * No sales figure yet means no tier, never a guess.
 */
export function tierOf(monthGmv: number | null, joinedOn: string | null, now = new Date()): Tier | null {
  if (joinedOn) {
    const days = Math.floor((now.getTime() - Date.parse(`${joinedOn}T00:00:00+08:00`)) / 86_400_000);
    if (days >= 0 && days < NEW_DAYS) return "N";
  }
  if (monthGmv === null) return null;
  return monthGmv >= 100_000 ? "S" : monthGmv >= 10_000 ? "A" : monthGmv >= 1_000 ? "B" : "C";
}

/** "@Name", a profile link or "name " all become "name"; null when it isn't a TikTok username. */
export function cleanHandle(value: unknown): string | null {
  const h = String(value ?? "").trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{2,30}$/.test(h) ? h : null;
}

/** A Malaysian or international number as digits with the country code; null when it can't be one. */
export function cleanPhone(value: unknown): string | null {
  let d = String(value ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = `6${d}`;
  else if (/^1\d{8,9}$/.test(d)) d = `60${d}`; // Kalodata drops the leading 0 of Malaysian mobiles
  d = d.replace(/^600(?=1)/, "60"); // "+60 012..." typed with both
  return d.length >= 9 && d.length <= 15 ? d : null;
}

/** 12,500 / RM12.5k / 1.2M as a number; null when empty or unreadable. */
export function amount(value: unknown): number | null {
  const m = String(value ?? "").trim().replace(/,/g, "").match(/^(?:rm\s*)?(\d+(?:\.\d+)?)\s*([km])?$/i);
  if (!m) return null;
  return Number(m[1]) * (m[2]?.toLowerCase() === "m" ? 1_000_000 : m[2] ? 1_000 : 1);
}

export type NewCreator = {
  handle: string; name: string | null; category: string | null; followers: number | null; level: number | null;
  month_gmv: number | null; region: string | null; whatsapp: string | null; joined_on: string | null; note: string | null;
};

const text = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max) || null;

/** One creator from a form or a file row. A filled value that can't be read is an error, not silently dropped. */
export function readCreator(row: Record<string, unknown>): NewCreator | { error: string } {
  const handle = cleanHandle(row.handle);
  if (!handle) return { error: "TikTok username is missing or not valid" };
  const filled = (k: string) => String(row[k] ?? "").trim() !== "";
  const followers = amount(row.followers), gmv = amount(row.month_gmv), phone = cleanPhone(row.whatsapp);
  const level = filled("level") ? Number(String(row.level).trim().replace(/^lv\.?\s*/i, "")) : null;
  const joined = String(row.joined_on ?? "").trim() || null;
  if (filled("followers") && followers === null) return { error: "followers is not a number" };
  if (filled("month_gmv") && gmv === null) return { error: "monthly sales is not a number" };
  if (level !== null && !(Number.isInteger(level) && level >= 1 && level <= 8)) return { error: "level must be 1 to 8" };
  if (filled("whatsapp") && !phone) return { error: "WhatsApp number is not valid" };
  if (joined && !realDate(joined)) return { error: "joined date must be YYYY-MM-DD" };
  return {
    handle, name: text(row.name), category: text(row.category, 60), followers: followers === null ? null : Math.round(followers), level,
    month_gmv: gmv, region: text(row.region, 60), whatsapp: phone, joined_on: joined, note: text(row.note, 500),
  };
}

function realDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
}

export const IMPORT_COLUMNS = ["handle", "name", "category", "followers", "level", "month_gmv", "region", "whatsapp", "joined_on", "note"] as const;

/** Splits CSV or a paste from a spreadsheet (tabs), with quoted cells. */
export function splitRows(input: string): string[][] {
  const src = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sep = src.split("\n")[0].includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim()));
}

/** A pasted list: the first line names the columns. Repeats inside the paste are reported, the first one is kept. */
export function readImport(input: string): { creators: NewCreator[]; problems: string[] } {
  const [head, ...body] = splitRows(input);
  const cols = (head ?? []).map((h) => h.trim().toLowerCase());
  if (!cols.includes("handle")) return { creators: [], problems: ['The first line must name the columns, including "handle".'] };
  const creators: NewCreator[] = [], problems: string[] = [], seen = new Set<string>();
  body.forEach((cells, i) => {
    const got = readCreator(Object.fromEntries(cols.map((c, j) => [c, cells[j] ?? ""])));
    if ("error" in got) problems.push(`Row ${i + 2}: ${got.error}`);
    else if (seen.has(got.handle)) problems.push(`Row ${i + 2}: @${got.handle} is in the list twice`);
    else { seen.add(got.handle); creators.push(got); }
  });
  return { creators, problems };
}

/** Tier by all-time sales through our campaigns, for the allocation screen. */
export const salesTier = (paid: number): Tier => (paid >= 100_000 ? "S" : paid >= 10_000 ? "A" : paid >= 1_000 ? "B" : "C");

/** Biggest sellers first, handed out 1,2,3 then 3,2,1, so every BD gets a fair share of the top names. */
export function splitEvenly<T>(sorted: T[], bds: string[]): Map<T, string> {
  const n = bds.length;
  return new Map(n ? sorted.map((c, i) => [c, bds[Math.floor(i / n) % 2 ? n - 1 - (i % n) : i % n]] as const) : []);
}

export const STAGES = ["new", "contacted", "replied", "sample", "showcase", "video", "sale"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_NAME: Record<Stage, string> = {
  new: "To contact", contacted: "Contacted", replied: "Replied", sample: "Sample requested", showcase: "In showcase", video: "Video / LIVE", sale: "First sale",
};
export const CHANNELS = ["whatsapp", "tiktok", "other"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Today's date in Malaysia as YYYY-MM-DD, `add` days from now. */
export const myDay = (now = new Date(), add = 0) => new Date(now.getTime() + (8 * 3_600_000) + add * 86_400_000).toISOString().slice(0, 10);

/** Days between check-ins by tier (owner, 18 Dec 2026): S weekly, A every 2 weeks, B monthly. C is followed when they reply, N until the first post. */
const CHECK_IN: Partial<Record<Tier, number>> = { S: 7, A: 14, B: 30 };
/** The follow-up date offered when a message is logged. A monthly check-in doesn't stretch the wait for a reply. */
export const followDays = (tier: Tier | null) => (tier === "S" ? 7 : tier === "A" ? 14 : 3);

/** How each tier is handled (owner, 18 Dec 2026). No tier belongs to one role: every BD and the manager can work and assign any of them. */
export const TIER_PLAY: Record<Tier, { sample: string; follow: string; watch: string }> = {
  S: { sample: "After they reply", follow: "Weekly check-in", watch: "How many we work with, and their sales" },
  A: { sample: "After they reply", follow: "Every 2 weeks", watch: "Reply rate and video rate" },
  B: { sample: "Check recent videos first", follow: "Monthly", watch: "How many move up to A" },
  C: { sample: "Only when they ask", follow: "Only when they reply", watch: "How many make a sale" },
  N: { sample: "Send 1 first", follow: "Help them post first", watch: "Days to the first video" },
};

export type Todo = "contact" | "follow" | "checkin" | "risk";
type Tracked = { stage: Stage; last_contact_at: string | null; next_follow_on: string | null; bd_since: string | null; month_gmv: number | null; joined_on: string | null };
const daysSince = (iso: string, now: Date) => Math.round((Date.parse(myDay(now)) - Date.parse(myDay(new Date(iso)))) / 86_400_000);

/**
 * What a creator's BD has to do today, or null. "risk": no video or LIVE within the protection days, so another BD may take over
 * (shown as a warning; nothing moves by itself).
 */
export function todoFor(c: Tracked, protectionDays: number, now = new Date()): Todo | null {
  if (c.bd_since && c.stage !== "video" && c.stage !== "sale" && daysSince(c.bd_since, now) >= protectionDays) return "risk";
  if (c.next_follow_on && c.next_follow_on <= myDay(now)) return "follow";
  if (c.stage === "new") return "contact";
  const every = CHECK_IN[tierOf(c.month_gmv, c.joined_on, now) ?? "N"];
  // A date the BD chose wins over the tier's rhythm.
  if (every && !c.next_follow_on && (!c.last_contact_at || daysSince(c.last_contact_at, now) >= every)) return "checkin";
  return null;
}

export type NewContact = { channel: Channel | null; stage: Stage | null; note: string | null; next_follow_on: string | null };

/** One entry for the contact log, from the form. A message that moves a creator off "To contact" marks them Contacted. */
export function readContact(row: Record<string, unknown>, current: Stage, now = new Date()): NewContact | { error: string } {
  const value = (k: string) => String(row[k] ?? "").trim();
  const channel = value("channel") as Channel, next = value("next_follow_on") || null;
  let stage = value("stage") as Stage | "";
  if (channel && !CHANNELS.includes(channel)) return { error: "Unknown channel" };
  if (stage && !STAGES.includes(stage)) return { error: "Unknown stage" };
  if (next && !realDate(next)) return { error: "Follow-up date must be YYYY-MM-DD" };
  if (next && next < myDay(now)) return { error: "Follow-up date is in the past" };
  if (channel && current === "new" && (!stage || stage === "new")) stage = "contacted";
  return { channel: channel || null, stage: stage && stage !== current ? stage : null, note: text(value("note"), 500), next_follow_on: next };
}

export const TIERS: Tier[] = ["S", "A", "B", "C", "N"];
type Counted = { stage: Stage; bd_id: string | null; last_contact_at: string | null; month_gmv: number | null; joined_on: string | null };

/** How many creators got at least as far as each step. A later stage counts for the steps before it. */
export function funnelOf(list: Counted[]) {
  const from = (s: Stage) => list.filter((c) => STAGES.indexOf(c.stage) >= STAGES.indexOf(s)).length;
  return {
    outreached: list.filter((c) => c.stage !== "new" || c.last_contact_at).length,
    replied: from("replied"), requested: from("sample"), posted: from("video"), sold: from("sale"),
  };
}

/** The manager's Overview, from what is recorded in Rezekii. */
export function overviewOf(creators: Counted[], bdIds: string[], now = new Date()) {
  const tiers: Record<Tier, number> = { S: 0, A: 0, B: 0, C: 0, N: 0 };
  for (const c of creators) {
    const t = tierOf(c.month_gmv, c.joined_on, now);
    if (t) tiers[t]++;
  }
  const month = myDay(now).slice(0, 7);
  const bds = bdIds.map((id) => {
    const mine = creators.filter((c) => c.bd_id === id);
    return {
      id, affiliates: mine.length, posted: funnelOf(mine).posted,
      outreachThisMonth: mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)).startsWith(month)).length,
    };
  });
  return { affiliates: creators.length, funnel: funnelOf(creators), tiers, ranked: TIERS.reduce((n, t) => n + tiers[t], 0), bds };
}

export const TEMPLATE_KEYS = ["T1", "T2", "T3", "T4", "T5"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export type Templates = Record<TemplateKey, string>;

/** The messages BDs send, as in the approved design. Words in {braces} are filled in before copying. */
export const TEMPLATE_INFO: Record<TemplateKey, { name: string; when: string; text: string }> = {
  T1: { name: "First Message", when: "Step 2, reaching out", text: "Hai {Nama}! Saya {BD} dari Techwide. Saya suka video awak. Produk ni sesuai untuk awak: {Produk}, komisen {Komisen} untuk awak. Tekan link ni untuk tambah ke showcase: {Link}" },
  T2: { name: "How To Get A Free Sample", when: "Step 3, after they reply", text: "Terima kasih balas! Cara dapat sampel percuma:\n1. Tekan link tadi, pilih Add to showcase.\n2. Buka produk dalam showcase, tekan Request free sample.\n3. Isi alamat dan hantar.\nSaya akan pantau sampai sampel sampai." },
  T3: { name: "Sample On The Way", when: "Step 5, when it ships", text: "Sampel {Produk} dah dihantar! {Kurier}, nombor {Tracking}. Bila sampai, boleh terus buat video ya." },
  T4: { name: "Delivered, No Video", when: "Step 5, a few days after delivery", text: "Hai {Nama}, sampel dah sampai kan? Bila agak-agak boleh post video? Kalau nak idea, saya boleh kongsi video yang laku untuk produk ni." },
  T5: { name: "Check-In, Next Product", when: "Step 6, by tier", text: "Hai {Nama}! Video awak bagus. Ada produk baru yang sesuai untuk awak: {Produk}, komisen {Komisen}. Nak saya hantar link?" },
};

export const templatesOf = (saved: Partial<Templates> | null | undefined): Templates =>
  Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, saved?.[k] || TEMPLATE_INFO[k].text])) as Templates;

/** Puts the values into the {braces}. One with no value stays as it is, so it is seen and not sent blank by surprise. */
export const fillTemplate = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, key: string) => values[key]?.trim() || all);

/** The words still in {braces}. */
export const unfilled = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])];

/** One row of TikTok's figures for a creator in one of Techwide's campaigns (tap_creator_products). */
export type TtRow = {
  username: string; campaign_id: string; product_id: string; product_name: string | null; shop: string | null;
  paid: number | string | null; videos: number | null; lives: number | null; sample_status: string | null; as_of: string | null;
};
export type TtProduct = { id: string; name: string; shop: string; paid: number; videos: number; lives: number; sample: string | null };
export type TtStats = {
  paid: number; videos: number; lives: number; products: number; selling: number; shops: number; campaigns: number;
  samplesDone: number; samplesWaiting: number; topShop: string | null; asOf: string | null;
};

/** A creator's rows as one line per product, biggest seller first. A product in two campaigns is added up. */
export function ttProducts(rows: TtRow[]): TtProduct[] {
  const out = new Map<string, TtProduct>();
  for (const r of rows) {
    const p = out.get(r.product_id) ?? { id: r.product_id, name: "", shop: "", paid: 0, videos: 0, lives: 0, sample: null };
    p.name ||= (r.product_name ?? "").trim();
    p.shop ||= (r.shop ?? "").trim();
    p.paid += Number(r.paid) || 0;
    p.videos += r.videos ?? 0;
    p.lives += r.lives ?? 0;
    const s = r.sample_status && r.sample_status !== "NotRequested" ? r.sample_status : null;
    // A finished or waiting sample says more than a cancelled one.
    if (s && (!p.sample || p.sample.endsWith("Cancelled"))) p.sample = s;
    out.set(r.product_id, p);
  }
  return [...out.values()].sort((a, b) => b.paid - a.paid || b.videos + b.lives - (a.videos + a.lives));
}

/** The totals for one creator. All-time figures for our campaigns only; TikTok gives no monthly split, so no tier comes from them. */
export function ttStats(rows: TtRow[]): TtStats {
  const products = ttProducts(rows);
  const shops = new Map<string, number>();
  for (const p of products) if (p.shop) shops.set(p.shop, (shops.get(p.shop) ?? 0) + p.paid);
  const sum = (k: "paid" | "videos" | "lives") => products.reduce((n, p) => n + p[k], 0);
  return {
    paid: Math.round(sum("paid") * 100) / 100, videos: sum("videos"), lives: sum("lives"),
    products: products.length, selling: products.filter((p) => p.paid > 0).length, shops: shops.size,
    campaigns: new Set(rows.map((r) => r.campaign_id)).size,
    samplesDone: products.filter((p) => p.sample === "Completed").length,
    samplesWaiting: products.filter((p) => p.sample === "ContentPending").length,
    topShop: [...shops].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    asOf: rows.reduce<string | null>((m, r) => (r.as_of && (!m || r.as_of > m) ? r.as_of : m), null),
  };
}

/** The groups on the Samples page, in the order a sample goes through them. */
export const SAMPLE_GROUPS = ["pending", "shipping", "waiting", "completed", "overdue"] as const;
export type SampleGroup = (typeof SAMPLE_GROUPS)[number];

/** Where one of TikTok's sample statuses belongs on the Samples page; null for no sample, or one rejected or withdrawn. */
export function sampleGroup(status: string | null | undefined): SampleGroup | null {
  const s = String(status ?? "").replace(/[^a-z]/gi, "").toLowerCase();
  if (s === "pending" || s === "requested") return "pending";
  if (s === "awaitingshipment" || s === "awaitingcollection" || s === "shipped") return "shipping";
  if (s === "contentpending") return "waiting";
  if (s === "completed") return "completed";
  return s === "overduecancelled" ? "overdue" : null;
}

/** A delivered sample should have a video within 14 days; from day 10 it is due soon (owner, 19 Dec 2026). */
export const CONTENT_DAYS = 14, SOON_DAYS = 10;
export type FollowUp = { days: number; level: "ok" | "soon" | "late" };

/** Days since a delivered sample that still has no video or LIVE; null when there is nothing to chase. */
export function followUp(s: { group: SampleGroup; videos: number; lives: number; track: { delivered_on: string | null } | null }, today = myDay()): FollowUp | null {
  const from = s.track?.delivered_on;
  if (s.group !== "waiting" || s.videos + s.lives > 0 || !from) return null;
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000));
  return { days, level: days > CONTENT_DAYS ? "late" : days >= SOON_DAYS ? "soon" : "ok" };
}

/** Couriers and their own tracking pages. */
export const COURIERS: Record<string, string> = {
  "J&T Express": "https://www.jtexpress.my/tracking",
  "Ninja Van": "https://www.ninjavan.co/en-my/tracking",
  "Pos Laju": "https://tracking.pos.com.my/",
  "SPX Express": "https://spx.com.my/",
  "Flash Express": "https://www.flashexpress.my/tracking/",
  Other: "",
};
/** A tracking number: letters, digits and dashes; "" clears it; null when it can't be one. */
export const cleanTracking = (v: unknown): string | null => {
  const t = String(v ?? "").replace(/\s/g, "").toUpperCase();
  return /^[A-Z0-9-]{0,40}$/.test(t) ? t : null;
};

/** What TikTok's profile says a creator sells most: the level-1 category with the biggest share of their sales, else the first one listed. */
export function topCategory(ids: unknown, shares: unknown): string | null {
  const ranked = (Array.isArray(shares) ? (shares as { category_id: string; value: string }[]) : [])
    .slice().sort((a, b) => Number(b.value) - Number(a.value)).map((s) => s.category_id);
  const id = [...ranked, ...(Array.isArray(ids) ? (ids as string[]) : [])].find((c) => CAT[c]);
  return id ? CAT[id] : null;
}

/** Monthly targets per BD (owner, 19 Dec 2026). null: no target for that figure. */
export const TARGET_KEYS = ["sales", "creators", "samples", "posted"] as const;
export type TargetKey = (typeof TARGET_KEYS)[number];
export const TARGET_NAME: Record<TargetKey, string> = { sales: "Sales (RM)", creators: "New creators", samples: "Samples sent", posted: "Creators posted" };
export type Figures = Record<TargetKey, number | null>;
export type Target = Figures & { bd_id: string; month: string };
export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const addMonths = (month: string, n: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);

/** What was typed: empty is no target; commas are allowed. null when something isn't a number above zero. */
export function readTarget(raw: Record<string, unknown>): Figures | null {
  const out: Figures = { sales: null, creators: null, samples: null, posted: null };
  for (const k of TARGET_KEYS) {
    const typed = String(raw[k] ?? "").replace(/,/g, "").trim();
    if (!typed) continue;
    const v = Number(typed);
    if (!(v > 0 && v < 100_000_000) || (k !== "sales" && !Number.isInteger(v))) return null;
    out[k] = v;
  }
  return out;
}

/** What one BD's creators have reached in a month (Malaysia time). `sent` is the samples first seen shipped that month. */
export function reached(mine: { bd_since: string | null; sent?: number; month?: { paid: number; videos: number; lives: number } | null }[], month: string): Record<TargetKey, number> {
  return {
    sales: Math.round(mine.reduce((n, c) => n + (c.month?.paid ?? 0), 0)),
    creators: mine.filter((c) => c.bd_since && myDay(new Date(c.bd_since)).startsWith(month)).length,
    samples: mine.reduce((n, c) => n + (c.sent ?? 0), 0),
    posted: mine.filter((c) => c.month && c.month.videos + c.month.lives > 0).length,
  };
}

/** What a BD may change. Everything else is the manager's. */
export const BD_ACTIONS = ["contact", "whatsapp", "track", "send", "add"];

/**
 * What one BD gets to see: their own creators, the pool (without phone numbers or notes), and only their own BD line and targets.
 */
export function bdView<C extends { bd_id: string | null; whatsapp: string | null; note: string | null }, B extends { id: string }, T extends { bd_id: string }, D extends { creators: C[]; bds: B[]; targets: T[]; settings: { churn_penalty: number | null } }>(data: D, bdId: string) {
  return {
    ...data,
    self: bdId,
    creators: data.creators.filter((c) => !c.bd_id || c.bd_id === bdId).map((c) => (c.bd_id ? c : { ...c, whatsapp: null, note: null })),
    bds: data.bds.filter((b) => b.id === bdId),
    targets: data.targets.filter((t) => t.bd_id === bdId),
    settings: { ...data.settings, churn_penalty: null },
  };
}
