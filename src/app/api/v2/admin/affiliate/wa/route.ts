import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { actorName } from "@/modules/admin/admins.ts";
import { clearChat, deleteChat, markRead, queueMessage, saveProxy, waState, wantLink, wantLogout } from "@/modules/affiliate/wa.ts";
import { readProxy, waPhone } from "@/modules/affiliate/wa-rules.ts";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
/** A creator's id, or "k:" and the key of any other chat. */
const chat = (v: unknown) => (typeof v === "string" && (UUID.test(v) || /^k:[0-9A-Za-z@._:-]{1,120}$/.test(v)) ? v : null);
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const failed = (err: unknown) => {
  console.error("[affiliate-wa]", err instanceof Error ? err.message : err);
  return no("Something went wrong. Please try again.", 500);
};

async function admin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return null;
  const user = await currentUser();
  return user?.role === "admin" ? user : null;
}

/** ?bd=<id> and, for one chat, &creator=<id> (admins only). */
export async function GET(req: NextRequest) {
  if (!(await admin(req))) return no("Admins only.", 403);
  const q = req.nextUrl.searchParams;
  const bd = id(q.get("bd"));
  if (!bd) return no("Which BD?");
  try {
    return NextResponse.json(await waState(bd, chat(q.get("creator"))));
  } catch (err) {
    return failed(err);
  }
}

export async function POST(req: NextRequest) {
  const user = await admin(req);
  if (!user) return no("Admins only.", 403);
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const bd = id(b.bdId);
  try {
    if (!bd) return no("Which BD?");
    if (b.action === "link") {
      const phone = waPhone(b.phone);
      if (!phone) return no("Enter the phone number, for example 012-345 6789.");
      const refused = await wantLink(bd, phone);
      if (refused) return no(refused);
    } else if (b.action === "proxy") {
      const proxy = readProxy(b);
      if (typeof proxy === "string") return no(proxy);
      const refused = await saveProxy(bd, proxy);
      if (refused) return no(refused);
    } else if (b.action === "logout") await wantLogout(bd);
    else if (b.action === "read" || b.action === "clear-chat" || b.action === "delete-chat") {
      const creator = chat(b.creatorId);
      if (!creator) return no("Which chat?");
      await (b.action === "read" ? markRead : b.action === "clear-chat" ? clearChat : deleteChat)(bd, creator);
    } else if (b.action === "send") {
      const creator = id(b.creatorId), body = String(b.body ?? "").trim().slice(0, 4000);
      if (!creator || !body) return no("Write a message first.");
      if (!(await queueMessage(bd, creator, body, actorName(user.email)))) return no("This number is not connected, or the creator has not written to it yet.");
    } else return no("Unknown action.");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failed(err);
  }
}
