/** What the office computer's WhatsApp program may report, and how chats are listed. Pure, so it can be tested. */

/** A program that hasn't called for two minutes is offline. */
export const online = (seenAt: string | null, now = Date.now()) => !!seenAt && now - Date.parse(seenAt) < 120_000;

/** Log out stays wanted for three minutes, so a program that was offline doesn't unlink a phone much later. */
export const logoutWanted = (at: string | null | undefined, now = Date.now()) => !!at && now - Date.parse(at) < 180_000;

/** A phone number as WhatsApp wants it, digits with the country code. "012-345 6789" is Malaysian. */
export function waPhone(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0/, "60");
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export type ProxyInput = { type: "socks5" | "http"; host: string; port: number; user: string; password: string };

/** The IP settings typed for one number. null: all empty, so the office network. A string says what is wrong. */
export function readProxy(v: Record<string, unknown>): ProxyInput | null | string {
  const s = (x: unknown) => String(x ?? "").trim();
  const host = s(v.host), port = s(v.port), user = s(v.user), password = String(v.password ?? "");
  if (!host && !port && !user && !password) return null;
  if (!/^[a-z0-9.-]{3,253}$/i.test(host)) return "Enter the IP address, for example 203.0.113.25.";
  const n = Number(port);
  if (!/^\d{1,5}$/.test(port) || n < 1 || n > 65535) return "Enter the port, for example 1080.";
  if (user.length > 200 || password.length > 200) return "The username or password is too long.";
  return { type: v.type === "http" ? "http" : "socks5", host, port: n, user, password };
}

/** A job for the program stays wanted for three minutes. */
export const stillWanted = logoutWanted;

/** "AI 1" is the Evolution instance "AI-1". */
export const instanceOf = (bdName: string) => bdName.trim().replace(/\s+/g, "-");

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type SyncNumber = { instance: string; state: "off" | "connected"; phone: string | null; code: string | null };
export type ChatKind = "person" | "group" | "broadcast" | "status";
export type SyncMessage = { instance: string; contact: string; chatKind: ChatKind; chatName: string | null; sender: string | null; direction: "in" | "out"; kind: "received" | "draft" | "sent"; body: string; externalId: string | null; at: string };
export type SyncResult = { id: number; ok: boolean; externalId: string | null };
/** What an IP test found. ip is null when the settings did not connect. */
export type SyncProxyTest = { instance: string; id: string; ip: string | null; country: string | null };
export const LINK_FAILED = "WhatsApp did not give a code. Try again.";

/** One report from the program. Anything unreadable is dropped, not guessed. */
export type GroupName = { instance: string; contact: string; name: string };
export type SyncPhoto = { instance: string; contact: string; url: string };
export function readSync(v: Record<string, unknown>, now = new Date()): { numbers: SyncNumber[]; messages: SyncMessage[]; results: SyncResult[]; linkFailed: string[]; proxyTests: SyncProxyTest[]; photos: SyncPhoto[]; groupNames: GroupName[] } {
  const list = (k: string) => (Array.isArray(v[k]) ? (v[k] as unknown[]).slice(0, 500) : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const numbers = list("numbers").flatMap((r): SyncNumber[] => {
    const state = r.state === "connected" || r.state === "off" ? r.state : null;
    const instance = text(r.instance, 40);
    if (!state || !instance) return [];
    const code = text(r.code, 9).toUpperCase().replace("-", "");
    return [{ instance, state, phone: digits(r.phone) || null, code: state === "off" && /^[A-Z0-9]{8}$/.test(code) ? code : null }];
  });
  const messages = list("messages").flatMap((r): SyncMessage[] => {
    const instance = text(r.instance, 40), body = text(r.body, 4000);
    const chatKind: ChatKind = r.chatKind === "group" || r.chatKind === "broadcast" || r.chatKind === "status" ? r.chatKind : "person";
    // A person is a phone number. A group, broadcast or status is its WhatsApp id, kept as the program gave it.
    const contact = chatKind === "person" ? digits(r.contact) : text(r.contact, 120).replace(/[^0-9A-Za-z@._:-]/g, "");
    const kind = r.kind === "received" || r.kind === "draft" || r.kind === "sent" ? r.kind : null;
    if (!instance || !contact || !body || !kind) return [];
    const t = Date.parse(String(r.at ?? ""));
    return [{ instance, contact, chatKind, chatName: text(r.chatName, 120) || null, sender: text(r.sender, 120) || null, body, kind, direction: kind === "received" ? "in" : "out", externalId: text(r.externalId, 200) || null, at: (Number.isNaN(t) ? now : new Date(t)).toISOString() }];
  });
  const results = list("results").flatMap((r): SyncResult[] => (Number.isInteger(r.id) ? [{ id: r.id as number, ok: r.ok === true, externalId: text(r.externalId, 200) || null }] : []));
  const linkFailed = list("proxies").flatMap((r) => (r.error === "link_failed" && text(r.instance, 40) ? [text(r.instance, 40)] : []));
  const proxyTests = list("proxyTests").flatMap((r): SyncProxyTest[] => {
    const instance = text(r.instance, 40), id = text(r.id, 40), ip = text(r.ip, 45), country = text(r.country, 2).toUpperCase();
    if (!instance || !id) return [];
    return [{ instance, id, ip: /^[0-9a-f.:]{7,45}$/i.test(ip) ? ip : null, country: /^[A-Z]{2}$/.test(country) ? country : null }];
  });
  // A profile photo: a contact's number or chat id, or "me" for the number's own. Only https links are kept.
  const photos = list("photos").flatMap((r): SyncPhoto[] => {
    const instance = text(r.instance, 40), url = text(r.url, 1000);
    const contact = r.contact === "me" ? "me" : /[@:]/.test(String(r.contact ?? "")) ? text(r.contact, 120).replace(/[^0-9A-Za-z@._:-]/g, "") : digits(r.contact);
    return instance && contact && /^https:\/\/[^\s"'<>]+$/.test(url) ? [{ instance, contact, url }] : [];
  });
  const groups = new Map<string, GroupName>();
  for (const r of list("groupNames")) {
    const instance = text(r.instance, 40), contact = text(r.contact, 120), name = text(r.name, 240);
    if (!instance || !/^\d+(?:-\d+)?@g\.us$/.test(contact) || !name || name === contact || name === contact.split("@")[0]) continue;
    groups.set(instance + ":" + contact, { instance, contact, name });
  }
  return { numbers, messages, results, linkFailed, proxyTests, photos, groupNames: [...groups.values()] };
}

export type LogRow = { id: number; creator_id: string | null; chat_key: string | null; chat_kind: ChatKind | null; chat_name: string | null; sender: string | null; direction: "in" | "out"; body: string; status: string; at: string };
/** creator_id is a creator's id, or "k:" and the chat key for any other chat. */
export type Chat = { creator_id: string; kind: "creator" | ChatKind; name: string | null; body: string; direction: "in" | "out"; at: string; unread: number };
/** The id a chat has in the list: the creator's id, or "k:" and the chat key. */
export const chatId = (r: { creator_id: string | null; chat_key: string | null }) => r.creator_id ?? (r.chat_key ? `k:${r.chat_key}` : null);
/** One line for each chat, newest first. Takes the log newest first, and the last message opened in each chat. */
export function chatsOf(rows: LogRow[], read: Map<string, number>): Chat[] {
  const chats = new Map<string, Chat>();
  for (const r of rows) {
    // Words taken out of the queue were never sent. A cleared chat keeps its line, with no words.
    if (r.status === "draft" || (r.status === "discarded" && r.body)) continue;
    const id = chatId(r);
    if (!id) continue;
    let chat = chats.get(id);
    if (!chat) chats.set(id, (chat = { creator_id: id, kind: r.creator_id ? "creator" : r.chat_kind ?? "person", name: r.chat_name, body: r.body, direction: r.direction, at: r.at, unread: 0 }));
    if (!chat.name && r.chat_name) chat.name = r.chat_name;
    if (r.direction === "in" && r.body && r.id > (read.get(id) ?? 0)) chat.unread++;
  }
  return [...chats.values()];
}
