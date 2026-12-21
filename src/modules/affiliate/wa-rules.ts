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

/** A job for the program stays wanted for three minutes. */
export const stillWanted = logoutWanted;

/** "AI 1" is the Evolution instance "AI-1". */
export const instanceOf = (bdName: string) => bdName.trim().replace(/\s+/g, "-");

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type SyncNumber = { instance: string; state: "off" | "connected"; phone: string | null; code: string | null };
export type SyncMessage = { instance: string; contact: string; direction: "in" | "out"; kind: "received" | "draft" | "sent"; body: string; externalId: string | null; at: string };
export type SyncResult = { id: number; ok: boolean; externalId: string | null };
export const LINK_FAILED = "WhatsApp did not give a code. Try again.";

/** One report from the program. Anything unreadable is dropped, not guessed. */
export function readSync(v: Record<string, unknown>, now = new Date()): { numbers: SyncNumber[]; messages: SyncMessage[]; results: SyncResult[]; linkFailed: string[] } {
  const list = (k: string) => (Array.isArray(v[k]) ? (v[k] as unknown[]).slice(0, 500) : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const numbers = list("numbers").flatMap((r): SyncNumber[] => {
    const state = r.state === "connected" || r.state === "off" ? r.state : null;
    const instance = text(r.instance, 40);
    if (!state || !instance) return [];
    const code = text(r.code, 9).toUpperCase().replace("-", "");
    return [{ instance, state, phone: digits(r.phone) || null, code: state === "off" && /^[A-Z0-9]{8}$/.test(code) ? code : null }];
  });
  const messages = list("messages").flatMap((r): SyncMessage[] => {
    const instance = text(r.instance, 40), contact = digits(r.contact), body = text(r.body, 4000);
    const kind = r.kind === "received" || r.kind === "draft" || r.kind === "sent" ? r.kind : null;
    if (!instance || !contact || !body || !kind) return [];
    const t = Date.parse(String(r.at ?? ""));
    return [{ instance, contact, body, kind, direction: kind === "received" ? "in" : "out", externalId: text(r.externalId, 200) || null, at: (Number.isNaN(t) ? now : new Date(t)).toISOString() }];
  });
  const results = list("results").flatMap((r): SyncResult[] => (Number.isInteger(r.id) ? [{ id: r.id as number, ok: r.ok === true, externalId: text(r.externalId, 200) || null }] : []));
  const linkFailed = list("proxies").flatMap((r) => (r.error === "link_failed" && text(r.instance, 40) ? [text(r.instance, 40)] : []));
  return { numbers, messages, results, linkFailed };
}

export type LogRow = { id: number; creator_id: string; direction: "in" | "out"; body: string; status: string; at: string };
export type Chat = { creator_id: string; body: string; direction: "in" | "out"; at: string; unread: number };
/** One line for each chat, newest first. Takes the log newest first, and the last message opened in each chat. */
export function chatsOf(rows: LogRow[], read: Map<string, number>): Chat[] {
  const chats = new Map<string, Chat>();
  for (const r of rows) {
    // Words taken out of the queue were never sent. A cleared chat keeps its line, with no words.
    if (r.status === "draft" || (r.status === "discarded" && r.body)) continue;
    let chat = chats.get(r.creator_id);
    if (!chat) chats.set(r.creator_id, (chat = { creator_id: r.creator_id, body: r.body, direction: r.direction, at: r.at, unread: 0 }));
    if (r.direction === "in" && r.body && r.id > (read.get(r.creator_id) ?? 0)) chat.unread++;
  }
  return [...chats.values()];
}
