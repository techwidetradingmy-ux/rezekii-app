/** The WhatsApp numbers' settings and what the office computer's program may report. Pure, so it can be tested. */
export type WarmSettings = { daily_limit: number; from_hour: number; to_hour: number; gap_min: number; gap_max: number };
export const WARM_DAYS = 14;

/** A program that hasn't called for two minutes is offline. */
export const online = (seenAt: string | null, now = Date.now()) => !!seenAt && now - Date.parse(seenAt) < 120_000;

/** Log out stays wanted for three minutes, so a program that was offline doesn't unlink a phone much later. */
export const logoutWanted = (at: string | null | undefined, now = Date.now()) => !!at && now - Date.parse(at) < 180_000;

export function readWarm(v: Record<string, unknown>): WarmSettings | null {
  const n = (k: string, lo: number, hi: number) => {
    const x = Number(v[k]);
    return Number.isInteger(x) && x >= lo && x <= hi ? x : null;
  };
  const daily_limit = n("daily_limit", 1, 50), from_hour = n("from_hour", 0, 23), to_hour = n("to_hour", 1, 24), gap_min = n("gap_min", 1, 240), gap_max = n("gap_max", 1, 240);
  if (daily_limit === null || from_hour === null || to_hour === null || gap_min === null || gap_max === null) return null;
  return from_hour < to_hour && gap_min <= gap_max ? { daily_limit, from_hour, to_hour, gap_min, gap_max } : null;
}

/** "AI 1" is the Evolution instance "AI-1". */
export const instanceOf = (bdName: string) => bdName.trim().replace(/\s+/g, "-");

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type SyncNumber = { instance: string; state: "off" | "qr" | "connected"; phone: string | null; qr: string | null };
export type SyncMessage = { instance: string; contact: string; direction: "in" | "out"; kind: "received" | "draft" | "sent"; body: string; externalId: string | null; at: string };
export type SyncResult = { id: number; ok: boolean; externalId: string | null };

/** One report from the program. Anything unreadable is dropped, not guessed. */
export function readSync(v: Record<string, unknown>, now = new Date()): { numbers: SyncNumber[]; messages: SyncMessage[]; results: SyncResult[] } {
  const list = (k: string) => (Array.isArray(v[k]) ? (v[k] as unknown[]).slice(0, 500) : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const numbers = list("numbers").flatMap((r): SyncNumber[] => {
    const state = r.state === "connected" || r.state === "qr" || r.state === "off" ? r.state : null;
    const instance = text(r.instance, 40);
    if (!state || !instance) return [];
    const qr = typeof r.qr === "string" && r.qr.startsWith("data:image/png;base64,") && r.qr.length < 100_000 ? r.qr : null;
    return [{ instance, state, phone: digits(r.phone) || null, qr: state === "qr" ? qr : null }];
  });
  const messages = list("messages").flatMap((r): SyncMessage[] => {
    const instance = text(r.instance, 40), contact = digits(r.contact), body = text(r.body, 4000);
    const kind = r.kind === "received" || r.kind === "draft" || r.kind === "sent" ? r.kind : null;
    if (!instance || !contact || !body || !kind) return [];
    const t = Date.parse(String(r.at ?? ""));
    return [{ instance, contact, body, kind, direction: kind === "received" ? "in" : "out", externalId: text(r.externalId, 200) || null, at: (Number.isNaN(t) ? now : new Date(t)).toISOString() }];
  });
  const results = list("results").flatMap((r): SyncResult[] => (Number.isInteger(r.id) ? [{ id: r.id as number, ok: r.ok === true, externalId: text(r.externalId, 200) || null }] : []));
  return { numbers, messages, results };
}
