import { createHash, timingSafeEqual } from "node:crypto";
import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { instanceOf, logoutWanted, online, type SyncMessage, type WarmSettings, type readSync } from "./wa-rules.ts";

export type WaNumber = { bd_id: string; state: "off" | "qr" | "connected"; phone: string | null; qr: string | null; drafts: boolean; logout_wanted_at: string | null };
export type WaMessage = { id: number; bd_id: string; creator_id: string | null; peer_bd_id: string | null; direction: "in" | "out"; body: string; status: string; at: string };
export type WaState = {
  online: boolean;
  warm: WarmSettings & { warm_on: boolean; warm_since: string | null };
  numbers: WaNumber[];
  messages: WaMessage[];
  /** This BD's creators whose chat was deleted from the list. */
  hidden: string[];
  /** Warm-up messages this BD's number has sent today (Malaysia time). */
  today: number;
};

type Setup = WarmSettings & { warm_on: boolean; warm_since: string | null; key_hash: string | null; seen_at: string | null };

const json = async <T>(path: string, init?: RequestInit) => (await (await supabaseRest(path, init)).json()) as T;
const write = (path: string, method: "POST" | "PATCH", body: unknown, prefer = "return=minimal") => supabaseRest(path, { method, headers: { prefer }, body: JSON.stringify(body) });
const LOG = "id,bd_id,creator_id,peer_bd_id,direction,body,status,at";
const setup = async () => (await json<Setup[]>("aos_wa_setup?select=warm_on,daily_limit,from_hour,to_hour,gap_min,gap_max,warm_since,key_hash,seen_at&limit=1"))[0];
const numbers = () => json<WaNumber[]>("aos_wa_numbers?select=bd_id,state,phone,qr,drafts,logout_wanted_at");
const midnight = () => new Date(`${new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)}T00:00:00+08:00`).toISOString();

export async function waState(bdId: string, creatorId: string | null, peerId: string | null): Promise<WaState> {
  const chat = creatorId ? `bd_id=eq.${bdId}&creator_id=eq.${creatorId}` : peerId ? `or=(and(bd_id.eq.${bdId},peer_bd_id.eq.${peerId}),and(bd_id.eq.${peerId},peer_bd_id.eq.${bdId}))` : null;
  const [s, nums, messages, today, hidden] = await Promise.all([
    setup(),
    numbers(),
    chat ? json<WaMessage[]>(`aos_wa_log?${chat}&status=neq.discarded&select=${LOG}&order=at.desc,id.desc&limit=1000`) : Promise.resolve([] as WaMessage[]),
    json<{ id: number }[]>(`aos_wa_log?bd_id=eq.${bdId}&peer_bd_id=not.is.null&direction=eq.out&status=eq.sent&at=gte.${encodeURIComponent(midnight())}&select=id&limit=100`),
    json<{ id: string }[]>(`aos_creators?bd_id=eq.${bdId}&wa_hidden_at=not.is.null&select=id&limit=1000`),
  ]);
  return {
    online: online(s.seen_at),
    warm: { warm_on: s.warm_on, warm_since: s.warm_since, daily_limit: s.daily_limit, from_hour: s.from_hour, to_hour: s.to_hour, gap_min: s.gap_min, gap_max: s.gap_max },
    numbers: nums,
    messages: messages.reverse(),
    today: today.length,
    hidden: hidden.map((c) => c.id),
  };
}

const number = (bdId: string, patch: Partial<WaNumber> & { qr_wanted_at?: string }) => write("aos_wa_numbers?on_conflict=bd_id", "POST", { bd_id: bdId, ...patch }, "resolution=merge-duplicates,return=minimal");

export const wantQr = (bdId: string) => number(bdId, { qr_wanted_at: new Date().toISOString() });
export const setDrafts = (bdId: string, drafts: boolean) => number(bdId, { drafts });
export const saveWarm = (s: WarmSettings) => write("aos_wa_setup?id=is.true", "PATCH", s);

export async function setWarm(on: boolean): Promise<void> {
  const s = await setup();
  await write("aos_wa_setup?id=is.true", "PATCH", { warm_on: on, ...(on && !s.warm_since ? { warm_since: midnight() } : {}) });
}

/** Asks the program to unlink this BD's phone. Nothing still waiting for that number is sent. */
export async function wantLogout(bdId: string): Promise<void> {
  await write(`aos_wa_log?bd_id=eq.${bdId}&status=eq.queued`, "PATCH", { status: "discarded" });
  await number(bdId, { logout_wanted_at: new Date().toISOString() });
}

/** Warm-up and every BD's reply drafts off, and nothing left waiting to be sent. */
export async function stopAll(): Promise<void> {
  await write("aos_wa_setup?id=is.true", "PATCH", { warm_on: false });
  await write("aos_wa_numbers?drafts=is.true", "PATCH", { drafts: false });
  await write("aos_wa_log?status=eq.queued", "PATCH", { status: "discarded" });
}

/** Puts a chat back in the list, after a deleted one gets a new message. */
const showChat = (creatorId: string) => write(`aos_creators?id=eq.${creatorId}&wa_hidden_at=not.is.null`, "PATCH", { wa_hidden_at: null });

/**
 * Empties one chat in Rezekii (owner, 19 Dec 2026). The text is wiped; the empty rows stay so the same message is not
 * taken in again. Anything still waiting is not sent. The phone's own WhatsApp is not touched.
 */
export async function clearChat(bdId: string, creatorId: string): Promise<void> {
  await write(`aos_wa_log?bd_id=eq.${bdId}&creator_id=eq.${creatorId}`, "PATCH", { status: "discarded", body: "" });
}

/** Empties the chat and takes it off the list. The creator stays. */
export async function deleteChat(bdId: string, creatorId: string): Promise<void> {
  await clearChat(bdId, creatorId);
  await write(`aos_creators?id=eq.${creatorId}&bd_id=eq.${bdId}`, "PATCH", { wa_hidden_at: new Date().toISOString() });
}

/** Puts a message in the queue after someone pressed Send. False when the BD's number isn't connected. */
export async function queueMessage(bdId: string, creatorId: string, body: string, by: string, draftId: number | null): Promise<boolean> {
  const [n] = await json<{ state: string }[]>(`aos_wa_numbers?bd_id=eq.${bdId}&select=state`);
  const [c] = await json<{ whatsapp: string | null }[]>(`aos_creators?id=eq.${creatorId}&bd_id=eq.${bdId}&select=whatsapp`);
  if (n?.state !== "connected" || !c?.whatsapp) return false;
  if (draftId === null) await write("aos_wa_log", "POST", { bd_id: bdId, creator_id: creatorId, direction: "out", body, status: "queued", by_name: by });
  else {
    // Only a draft that is still a draft: pressing Send twice sends once.
    const sent = await json<unknown[]>(`aos_wa_log?id=eq.${draftId}&bd_id=eq.${bdId}&creator_id=eq.${creatorId}&status=eq.draft&select=id`, { method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ body, status: "queued", by_name: by, at: new Date().toISOString() }) });
    if (!sent.length) return false;
  }
  await showChat(creatorId);
  return true;
}

export const discardDraft = (id: number) => write(`aos_wa_log?id=eq.${id}&status=eq.draft`, "PATCH", { status: "discarded" });

export async function programKeyOk(key: string): Promise<boolean> {
  const s = await setup();
  if (!s.key_hash || key.length < 32) return false;
  const got = Buffer.from(createHash("sha256").update(key).digest("hex"));
  const want = Buffer.from(s.key_hash);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Takes in what the program saw, and answers with what it should do now. */
export async function sync(report: ReturnType<typeof readSync>) {
  const bds = await json<{ id: string; name: string }[]>("aos_bds?active=is.true&select=id,name&order=name");
  const byInstance = new Map(bds.map((b) => [instanceOf(b.name), b.id]));
  await write("aos_wa_setup?id=is.true", "PATCH", { seen_at: new Date().toISOString() });
  for (const n of report.numbers) {
    const id = byInstance.get(n.instance);
    if (id) await number(id, { state: n.state, phone: n.phone, qr: n.qr, ...(n.state === "connected" ? {} : { logout_wanted_at: null }) });
  }
  for (const r of report.results) {
    const at = `aos_wa_log?id=eq.${r.id}&status=eq.sending`, status = r.ok ? "sent" : "failed";
    // The program may already have reported this message as seen, which holds its id: the outcome is still recorded.
    await write(at, "PATCH", { status, external_id: r.externalId }).catch(() => write(at, "PATCH", { status }));
  }
  const nums = await numbers();
  for (const m of report.messages) await keep(m, byInstance, nums);

  const s = await setup();
  // Claimed in one step, so a message is handed out once.
  const queued = await json<{ id: number; bd_id: string; creator_id: string; body: string }[]>("aos_wa_log?status=eq.queued&select=id,bd_id,creator_id,body", { method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ status: "sending" }) });
  const phones = queued.length ? await json<{ id: string; whatsapp: string | null }[]>(`aos_creators?id=in.(${queued.map((q) => q.creator_id).join(",")})&select=id,whatsapp`) : [];
  const nameOf = new Map(bds.map((b) => [b.id, instanceOf(b.name)]));
  const wanted = await json<{ bd_id: string }[]>(`aos_wa_numbers?state=neq.connected&qr_wanted_at=gte.${encodeURIComponent(new Date(Date.now() - 3 * 60_000).toISOString())}&select=bd_id`);
  // The only numbers whose messages the program may pass on: that BD's creators, and our other numbers.
  const contacts = Object.fromEntries(await Promise.all(nums.filter((n) => n.state === "connected" && nameOf.has(n.bd_id)).map(async (n) => {
    const creators = await json<{ whatsapp: string }[]>(`aos_creators?bd_id=eq.${n.bd_id}&whatsapp=not.is.null&select=whatsapp&limit=1000`);
    const ours = nums.flatMap((o) => (o.bd_id !== n.bd_id && o.phone ? [o.phone] : []));
    return [nameOf.get(n.bd_id)!, [...creators.map((c) => c.whatsapp), ...ours]] as const;
  })));
  return {
    contacts,
    logout: nums.flatMap((n) => (n.state === "connected" && logoutWanted(n.logout_wanted_at) ? nameOf.get(n.bd_id) ?? [] : [])),
    wantQr: wanted.flatMap((w) => nameOf.get(w.bd_id) ?? []),
    send: queued.flatMap((q) => {
      const instance = nameOf.get(q.bd_id), to = phones.find((p) => p.id === q.creator_id)?.whatsapp;
      return instance && to ? [{ id: q.id, instance, to, text: q.body }] : [];
    }),
    drafts: nums.filter((n) => n.drafts).flatMap((n) => nameOf.get(n.bd_id) ?? []),
    warm: { on: s.warm_on, dailyLimit: s.daily_limit, fromHour: s.from_hour, toHour: s.to_hour, gapMin: s.gap_min, gapMax: s.gap_max, since: s.warm_since },
  };
}

/** Keeps a message only when it is with one of this BD's creators, or with another of our own numbers. */
async function keep(m: SyncMessage, byInstance: Map<string, string>, nums: WaNumber[]): Promise<void> {
  const bdId = byInstance.get(m.instance);
  if (!bdId) return;
  const peer = nums.find((n) => n.phone === m.contact && n.bd_id !== bdId);
  let creatorId: string | null = null;
  if (!peer) {
    const [c] = await json<{ id: string }[]>(`aos_creators?whatsapp=eq.${m.contact}&bd_id=eq.${bdId}&select=id&limit=1`);
    if (!c) return;
    creatorId = c.id;
    if (m.kind === "draft" && !nums.find((n) => n.bd_id === bdId)?.drafts) return;
  } else if (m.kind === "draft") return;
  await write("aos_wa_log?on_conflict=external_id", "POST", { bd_id: bdId, creator_id: creatorId, peer_bd_id: peer?.bd_id ?? null, direction: m.direction, body: m.body, status: m.kind, external_id: m.externalId, at: m.at }, "resolution=ignore-duplicates,return=minimal");
  if (creatorId && m.direction === "in") await showChat(creatorId);
}
