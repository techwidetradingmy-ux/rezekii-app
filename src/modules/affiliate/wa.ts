import { createHash, timingSafeEqual } from "node:crypto";
import { decryptToken, encryptToken } from "../creator-accounts/token-crypto.ts";
import { supabaseRest } from "../../integrations/supabase/rest.ts";
import { chatId, chatsOf, instanceOf, logoutWanted, online, stillWanted, type Chat, type LogRow, type ProxyInput, type SyncMessage, type readSync } from "./wa-rules.ts";

export type WaNumber = {
  bd_id: string; state: "off" | "qr" | "connected"; phone: string | null; logout_wanted_at: string | null;
  link_phone: string | null; link_wanted_at: string | null; pair_code: string | null; link_error: string | null;
  proxy_type: "socks5" | "http" | null; proxy_host: string | null; proxy_port: number | null; proxy_user: string | null;
  proxy_wanted_at: string | null; proxy_ip: string | null; proxy_country: string | null; proxy_error: string | null;
};
export type WaMessage = { id: number; bd_id: string; creator_id: string | null; chat_key: string | null; sender: string | null; direction: "in" | "out"; body: string; status: string; at: string };
export type WaState = {
  online: boolean;
  numbers: WaNumber[];
  /** This BD's chats, newest first. */
  chats: Chat[];
  /** The open chat, oldest first. */
  messages: WaMessage[];
  /** Profile photo links by contact number or chat id; "me" is this BD's own. */
  photos: Record<string, string>;
};

type Setup = { key_hash: string | null; seen_at: string | null };

const json = async <T>(path: string, init?: RequestInit) => (await (await supabaseRest(path, init)).json()) as T;
const write = (path: string, method: "POST" | "PATCH", body: unknown, prefer = "return=minimal") => supabaseRest(path, { method, headers: { prefer }, body: JSON.stringify(body) });
const LOG = "id,bd_id,creator_id,chat_key,sender,direction,body,status,at";
/** "k:" and the key is a chat that is not a creator. */
const keyOf = (id: string) => (id.startsWith("k:") ? id.slice(2) : null);
const enc = encodeURIComponent;
const setup = async () => (await json<Setup[]>("aos_wa_setup?select=key_hash,seen_at&limit=1"))[0];
const numbers = () => json<WaNumber[]>("aos_wa_numbers?select=bd_id,state,phone,logout_wanted_at,link_phone,link_wanted_at,pair_code,link_error,proxy_type,proxy_host,proxy_port,proxy_user,proxy_wanted_at,proxy_ip,proxy_country,proxy_error");

export async function waState(bdId: string, chatRef: string | null): Promise<WaState> {
  const key = chatRef ? keyOf(chatRef) : null;
  const [s, nums, rows, messages, creators, others, photos] = await Promise.all([
    setup(),
    numbers(),
    json<LogRow[]>(`aos_wa_log?bd_id=eq.${bdId}&or=(creator_id.not.is.null,chat_key.not.is.null)&select=id,creator_id,chat_key,chat_kind,chat_name,sender,direction,body,status,at&order=at.desc,id.desc&limit=2000`),
    chatRef ? json<WaMessage[]>(`aos_wa_log?bd_id=eq.${bdId}&${key ? `creator_id=is.null&chat_key=eq.${enc(key)}` : `creator_id=eq.${chatRef}`}&status=not.in.(discarded,draft)&select=${LOG}&order=at.desc,id.desc&limit=1000`) : Promise.resolve([] as WaMessage[]),
    json<{ id: string; wa_read_id: number | null; wa_hidden_at: string | null }[]>(`aos_creators?bd_id=eq.${bdId}&or=(wa_read_id.not.is.null,wa_hidden_at.not.is.null)&select=id,wa_read_id,wa_hidden_at&limit=1000`),
    json<{ chat_key: string; read_id: number | null; hidden_at: string | null }[]>(`aos_wa_chats?bd_id=eq.${bdId}&select=chat_key,read_id,hidden_at&limit=2000`),
    json<{ contact: string; url: string }[]>(`aos_wa_photos?bd_id=eq.${bdId}&select=contact,url&limit=3000`).catch(() => []),
  ]);
  const hidden = new Set([...creators.filter((c) => c.wa_hidden_at).map((c) => c.id), ...others.filter((c) => c.hidden_at).map((c) => `k:${c.chat_key}`)]);
  const read = new Map<string, number>([...creators.map((c) => [c.id, c.wa_read_id ?? 0] as const), ...others.map((c) => [`k:${c.chat_key}`, c.read_id ?? 0] as const)]);
  return { online: online(s.seen_at), numbers: nums, chats: chatsOf(rows, read).filter((c) => !hidden.has(c.creator_id)), messages: messages.reverse(), photos: Object.fromEntries(photos.map((p) => [p.contact, p.url])) };
}

/** Marks a chat as opened, up to its newest message. */
export async function markRead(bdId: string, ref: string): Promise<void> {
  const key = keyOf(ref);
  const [last] = await json<{ id: number }[]>(`aos_wa_log?bd_id=eq.${bdId}&${key ? `creator_id=is.null&chat_key=eq.${enc(key)}` : `creator_id=eq.${ref}`}&direction=eq.in&select=id&order=id.desc&limit=1`);
  if (!last) return;
  if (key) await write("aos_wa_chats?on_conflict=bd_id,chat_key", "POST", { bd_id: bdId, chat_key: key, read_id: last.id }, "resolution=merge-duplicates,return=minimal");
  else await write(`aos_creators?id=eq.${ref}&bd_id=eq.${bdId}`, "PATCH", { wa_read_id: last.id });
}

const number = (bdId: string, patch: Partial<WaNumber> & { proxy_pass?: string | null }) => write("aos_wa_numbers?on_conflict=bd_id", "POST", { bd_id: bdId, ...patch }, "resolution=merge-duplicates,return=minimal");

/** Asks for a code to link this phone number. */
export async function wantLink(bdId: string, phone: string): Promise<string | null> {
  const nums = await numbers();
  if (nums.find((n) => n.bd_id === bdId)?.state === "connected") return "This number is already connected.";
  if (nums.some((n) => n.bd_id !== bdId && (n.phone === phone || n.link_phone === phone))) return "Another BD already uses this phone number.";
  const mine = nums.find((n) => n.bd_id === bdId);
  if (mine?.proxy_host && !mine.proxy_ip) return "Save and test this BD's IP address first.";
  await number(bdId, { link_phone: phone, link_wanted_at: new Date().toISOString(), pair_code: null, link_error: null });
  return null;
}

const storedPassword = async (bdId: string) => (await json<{ proxy_pass: string | null }[]>(`aos_wa_numbers?bd_id=eq.${bdId}&select=proxy_pass`))[0]?.proxy_pass ?? null;

/** Saves a number's IP settings and asks the program to test them. null goes back to the office network. */
export async function saveProxy(bdId: string, p: ProxyInput | null): Promise<string | null> {
  const mine = (await numbers()).find((n) => n.bd_id === bdId);
  if (mine?.state === "connected") return "Log out this number before changing its IP address.";
  // An empty password box keeps the saved one, only for the same username.
  const password = !p ? null : p.password ? encryptToken(p.password) : p.user && p.user === mine?.proxy_user ? await storedPassword(bdId) : null;
  await number(bdId, {
    proxy_type: p?.type ?? null, proxy_host: p?.host ?? null, proxy_port: p?.port ?? null, proxy_user: p?.user || null, proxy_pass: password,
    proxy_wanted_at: p ? new Date().toISOString() : null, proxy_ip: null, proxy_country: null, proxy_error: null,
    link_wanted_at: null, pair_code: null, link_error: null,
  });
  return null;
}

/** What the program needs to use a number's IP, or null for the office network. */
async function proxyFor(bdId: string, n: WaNumber) {
  if (!n.proxy_host) return null;
  const stored = await storedPassword(bdId);
  return { type: n.proxy_type, host: n.proxy_host, port: n.proxy_port, user: n.proxy_user ?? "", password: stored ? decryptToken(stored) : "" };
}

/** Asks the program to unlink this BD's phone. Nothing still waiting for that number is sent. */
export async function wantLogout(bdId: string): Promise<void> {
  await write(`aos_wa_log?bd_id=eq.${bdId}&status=eq.queued`, "PATCH", { status: "discarded" });
  await number(bdId, { logout_wanted_at: new Date().toISOString() });
}

/** Puts a chat back in the list, after a deleted one gets a new message. */
const showChat = (bdId: string, ref: string) => {
  const key = keyOf(ref);
  return key ? write(`aos_wa_chats?bd_id=eq.${bdId}&chat_key=eq.${enc(key)}&hidden_at=not.is.null`, "PATCH", { hidden_at: null }) : write(`aos_creators?id=eq.${ref}&wa_hidden_at=not.is.null`, "PATCH", { wa_hidden_at: null });
};

/**
 * Empties one chat in Rezekii (owner, 19 Dec 2026). The text is wiped; the empty rows stay so the same message is not
 * taken in again. Anything still waiting is not sent. The phone's own WhatsApp is not touched.
 */
export async function clearChat(bdId: string, ref: string): Promise<void> {
  const key = keyOf(ref);
  await write(`aos_wa_log?bd_id=eq.${bdId}&${key ? `creator_id=is.null&chat_key=eq.${enc(key)}` : `creator_id=eq.${ref}`}`, "PATCH", { status: "discarded", body: "" });
}

/** Empties the chat and takes it off the list. A creator stays. */
export async function deleteChat(bdId: string, ref: string): Promise<void> {
  await clearChat(bdId, ref);
  const key = keyOf(ref);
  if (key) await write("aos_wa_chats?on_conflict=bd_id,chat_key", "POST", { bd_id: bdId, chat_key: key, hidden_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal");
  else await write(`aos_creators?id=eq.${ref}&bd_id=eq.${bdId}`, "PATCH", { wa_hidden_at: new Date().toISOString() });
}

/** Puts a message in the queue (a first message or a reply). `ref` is a creator id, or "k:<key>" for another contact or a group. False when the number isn't connected or the chat cannot be written to. */
export async function queueMessage(bdId: string, ref: string, body: string, by: string): Promise<boolean> {
  const [n] = await json<{ state: string }[]>(`aos_wa_numbers?bd_id=eq.${bdId}&select=state`);
  if (n?.state !== "connected") return false;
  if (ref.startsWith("k:")) {
    const key = ref.slice(2);
    // Only a private chat or a group can be written to; broadcasts and status are read only, as in WhatsApp Desktop.
    const [last] = await json<{ chat_kind: string | null }[]>(`aos_wa_log?bd_id=eq.${bdId}&chat_key=eq.${enc(key)}&select=chat_kind&order=at.desc,id.desc&limit=1`);
    if (!last || (last.chat_kind !== "person" && last.chat_kind !== "group")) return false;
    await write("aos_wa_log", "POST", { bd_id: bdId, chat_key: key, chat_kind: last.chat_kind, direction: "out", body, status: "queued", by_name: by });
    await showChat(bdId, ref);
    return true;
  }
  const [c] = await json<{ whatsapp: string | null }[]>(`aos_creators?id=eq.${ref}&bd_id=eq.${bdId}&select=whatsapp`);
  if (!c?.whatsapp) return false;
  await write("aos_wa_log", "POST", { bd_id: bdId, creator_id: ref, direction: "out", body, status: "queued", by_name: by });
  await showChat(bdId, ref);
  return true;
}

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
    if (!id) continue;
    const on = n.state === "connected";
    await number(id, { state: n.state, phone: n.phone, ...(on ? { pair_code: null, link_wanted_at: null, link_error: null } : { logout_wanted_at: null, pair_code: n.code }) });
  }
  for (const instance of report.linkFailed) {
    const id = byInstance.get(instance);
    if (id) await number(id, { link_error: "link_failed", link_wanted_at: null, pair_code: null });
  }
  for (const t of report.proxyTests) {
    const id = byInstance.get(t.instance);
    if (!id) continue;
    const all = await numbers();
    // An answer to older settings is ignored.
    const mine = all.find((n) => n.bd_id === id);
    if (!mine?.proxy_wanted_at || Date.parse(mine.proxy_wanted_at) !== Date.parse(t.id)) continue;
    const taken = !!t.ip && all.some((n) => n.bd_id !== id && n.proxy_ip === t.ip);
    await number(id, { proxy_ip: taken ? null : t.ip, proxy_country: taken ? null : t.country, proxy_error: taken ? "same_ip" : t.ip ? null : "no_connect" });
  }
  for (const r of report.results) {
    const at = `aos_wa_log?id=eq.${r.id}&status=eq.sending`, status = r.ok ? "sent" : "failed";
    // The program may already have reported this message as seen, which holds its id: the outcome is still recorded.
    await write(at, "PATCH", { status, external_id: r.externalId }).catch(() => write(at, "PATCH", { status }));
  }
  const photoRows = report.photos.flatMap((p) => (byInstance.has(p.instance) ? [{ bd_id: byInstance.get(p.instance)!, contact: p.contact, url: p.url, updated_at: new Date().toISOString() }] : []));
  if (photoRows.length) await write("aos_wa_photos?on_conflict=bd_id,contact", "POST", photoRows, "resolution=merge-duplicates,return=minimal");
  for (const m of report.messages) await keep(m, byInstance);
  // A rename may arrive after message deduplication, or without a new message.
  // Only touch the matching account's group title, never its read state or message text.
  for (const { instance, contact, name } of report.groupNames) {
    const id = byInstance.get(instance);
    if (!id) continue;
    const path = "aos_wa_log?bd_id=eq." + enc(id) + "&chat_kind=eq.group&chat_key=eq." + enc(contact);
    await write(path, "PATCH", { chat_name: name });
  }
  const nums = await numbers();

  // Claimed in one step, so a message is handed out once.
  const queued = await json<{ id: number; bd_id: string; creator_id: string | null; chat_key: string | null; body: string }[]>("aos_wa_log?status=eq.queued&select=id,bd_id,creator_id,chat_key,body", { method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ status: "sending" }) });
  const phones = queued.some((q) => q.creator_id) ? await json<{ id: string; whatsapp: string | null }[]>(`aos_creators?id=in.(${queued.flatMap((q) => (q.creator_id ? [q.creator_id] : [])).join(",")})&select=id,whatsapp`) : [];
  const nameOf = new Map(bds.map((b) => [b.id, instanceOf(b.name)]));
  // The only numbers whose messages the program may pass on: that BD's creators, and our other numbers.
  const contacts = Object.fromEntries(await Promise.all(nums.filter((n) => n.state === "connected" && nameOf.has(n.bd_id)).map(async (n) => {
    const creators = await json<{ whatsapp: string }[]>(`aos_creators?bd_id=eq.${n.bd_id}&whatsapp=not.is.null&select=whatsapp&limit=1000`);
    const ours = nums.flatMap((o) => (o.bd_id !== n.bd_id && o.phone ? [o.phone] : []));
    return [nameOf.get(n.bd_id)!, [...creators.map((c) => c.whatsapp), ...ours]] as const;
  })));
  // Every private chat, group, broadcast and status of a connected number goes to Rezekii (owner, 22 Dec 2026).
  const all = nums.flatMap((n) => (n.state === "connected" ? nameOf.get(n.bd_id) ?? [] : []));
  const testing = nums.filter((n) => n.proxy_host && !n.proxy_ip && !n.proxy_error && stillWanted(n.proxy_wanted_at) && nameOf.has(n.bd_id));
  const proxyTests = await Promise.all(testing.map(async (n) => ({ instance: nameOf.get(n.bd_id)!, id: n.proxy_wanted_at, proxy: await proxyFor(n.bd_id, n) })));
  const linking = nums.filter((n) => n.state !== "connected" && n.link_phone && stillWanted(n.link_wanted_at) && nameOf.has(n.bd_id));
  const link = await Promise.all(linking.map(async (n) => ({ instance: nameOf.get(n.bd_id)!, id: n.link_wanted_at, phone: n.link_phone!, proxy: await proxyFor(n.bd_id, n) })));
  return {
    groupNamesSupported: true,
    contacts,
    all,
    proxyTests,
    logout: nums.flatMap((n) => (n.state === "connected" && logoutWanted(n.logout_wanted_at) ? nameOf.get(n.bd_id) ?? [] : [])),
    link,
    send: queued.flatMap((q) => {
      const instance = nameOf.get(q.bd_id), to = q.creator_id ? phones.find((p) => p.id === q.creator_id)?.whatsapp : q.chat_key;
      return instance && to ? [{ id: q.id, instance, to, text: q.body }] : [];
    }),
    // Rezekii no longer warms numbers up or drafts replies; the program is told so every time.
    test: [],
    drafts: [],
    warm: { on: false, until: {} },
  };
}

/** Keeps a message: in the creator's chat when it is one of this BD's creators, otherwise as a chat of its own. */
async function keep(m: SyncMessage, byInstance: Map<string, string>): Promise<void> {
  const bdId = byInstance.get(m.instance);
  if (!bdId || m.kind === "draft") return;
  const [c] = m.chatKind === "person" ? await json<{ id: string }[]>(`aos_creators?whatsapp=eq.${m.contact}&bd_id=eq.${bdId}&select=id&limit=1`) : [];
  const row = c
    ? { creator_id: c.id }
    : { chat_key: m.contact, chat_kind: m.chatKind, chat_name: m.chatName, sender: m.direction === "in" && m.chatKind !== "person" ? m.sender : null };
  await write("aos_wa_log?on_conflict=external_id", "POST", { bd_id: bdId, ...row, direction: m.direction, body: m.body, status: m.kind, external_id: m.externalId, at: m.at }, "resolution=ignore-duplicates,return=minimal");
  if (m.direction === "in") await showChat(bdId, c ? c.id : `k:${m.contact}`);
}
