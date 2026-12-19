import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { actorName } from "@/modules/admin/admins.ts";
import { clearChat, deleteChat, discardDraft, queueMessage, saveWarm, setDrafts, setWarm, stopAll, waState, wantLogout, wantQr } from "@/modules/affiliate/wa.ts";
import { readWarm } from "@/modules/affiliate/wa-rules.ts";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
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

/** ?bd=<id> and, for one chat, &creator=<id> or &peer=<bd id> (admins only). */
export async function GET(req: NextRequest) {
  if (!(await admin(req))) return no("Admins only.", 403);
  const q = req.nextUrl.searchParams;
  const bd = id(q.get("bd"));
  if (!bd) return no("Which BD?");
  try {
    return NextResponse.json(await waState(bd, id(q.get("creator")), id(q.get("peer"))));
  } catch (err) {
    return failed(err);
  }
}

export async function POST(req: NextRequest) {
  const user = await admin(req);
  if (!user) return no("Admins only.", 403);
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const bd = id(b.bdId);
  const draft = Number.isInteger(b.draftId) ? (b.draftId as number) : null;
  try {
    if (b.action === "stop") await stopAll();
    else if (b.action === "warm") await setWarm(b.on === true);
    else if (b.action === "warm-settings") {
      const s = readWarm(b);
      if (!s) return no("Check the warm-up settings.");
      await saveWarm(s);
    } else if (b.action === "discard") {
      if (draft === null) return no("Which draft?");
      await discardDraft(draft);
    } else if (!bd) return no("Which BD?");
    else if (b.action === "qr") await wantQr(bd);
    else if (b.action === "logout") await wantLogout(bd);
    else if (b.action === "drafts") await setDrafts(bd, b.on === true);
    else if (b.action === "clear-chat" || b.action === "delete-chat") {
      const creator = id(b.creatorId);
      if (!creator) return no("Which chat?");
      await (b.action === "clear-chat" ? clearChat : deleteChat)(bd, creator);
    } else if (b.action === "send") {
      const creator = id(b.creatorId), body = String(b.body ?? "").trim().slice(0, 4000);
      if (!creator || !body) return no("Write a message first.");
      if (!(await queueMessage(bd, creator, body, actorName(user.email), draft))) return no("This number is not connected, or the message was already sent.");
    } else return no("Unknown action.");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failed(err);
  }
}
