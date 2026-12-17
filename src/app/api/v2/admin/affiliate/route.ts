import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { actorName, logActivity } from "@/modules/admin/admins.ts";
import { readContact, readCreator, readImport } from "@/modules/affiliate/rules.ts";
import { addBd, addCreators, affiliateData, assignCreators, contacts, history, isActiveBd, logContact, stageOf, saveSettings, setBdActive } from "@/modules/affiliate/store.ts";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const failed = (err: unknown) => {
  console.error("[affiliate]", err instanceof Error ? err.message : err);
  return no("Something went wrong. Please try again.", 500);
};

async function admin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return null;
  const user = await currentUser();
  return user?.role === "admin" ? user : null;
}

/** Everything on the Affiliate page, or ?creator=<id> for one creator's hand-over and contact history (admins only). */
export async function GET(req: NextRequest) {
  if (!(await admin(req))) return no("Admins only.", 403);
  const id = req.nextUrl.searchParams.get("creator");
  try {
    if (id) return UUID.test(id) ? NextResponse.json({ history: await history(id), contacts: await contacts(id) }) : no("Which creator?");
    return NextResponse.json(await affiliateData());
  } catch (err) {
    return failed(err);
  }
}

/** One change: { action: "add" | "import" | "assign" | "bd" | "bd-active" | "settings" | "contact", ... } (admins only). */
export async function POST(req: NextRequest) {
  const user = await admin(req);
  if (!user) return no("Admins only.", 403);
  const by = actorName(user.email);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const bdId = typeof b.bdId === "string" && b.bdId ? b.bdId : null;
  if (bdId && !UUID.test(bdId)) return no("Which BD?");
  try {
    if (bdId && ["add", "import", "assign"].includes(String(b.action)) && !(await isActiveBd(bdId))) return no("That BD is paused or no longer there.", 409);
    if (b.action === "add") {
      const got = readCreator((b.creator ?? {}) as Record<string, unknown>);
      if ("error" in got) return no(got.error);
      if (!(await addCreators([got], bdId, by))) return no(`@${got.handle} is already in the database.`, 409);
      await logActivity(by, "Creators", `Affiliate OS: added @${got.handle}`);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "import") {
      const csv = String(b.csv ?? "");
      if (csv.length > 1_000_000) return no("That list is too long. Import it in smaller parts.");
      const { creators, problems } = readImport(csv);
      const added = creators.length ? await addCreators(creators, bdId, by) : 0;
      if (added) await logActivity(by, "Creators", `Affiliate OS: imported ${added} creators`);
      return NextResponse.json({ ok: true, added, skipped: creators.length - added, problems: problems.slice(0, 50) });
    }
    if (b.action === "assign") {
      const ids = Array.isArray(b.ids) ? b.ids.filter((i): i is string => typeof i === "string" && UUID.test(i)).slice(0, 2000) : [];
      if (!ids.length) return no("Pick at least one creator.");
      const moved = await assignCreators(ids, bdId, by);
      if (moved) await logActivity(by, "Creators", `Affiliate OS: ${bdId ? "assigned" : "unassigned"} ${moved} creators`);
      return NextResponse.json({ ok: true, moved });
    }
    if (b.action === "contact") {
      const id = String(b.id ?? "");
      const stage = UUID.test(id) ? await stageOf(id) : null;
      if (!stage) return no("Which creator?");
      const got = readContact((b.contact ?? {}) as Record<string, unknown>, stage);
      if ("error" in got) return no(got.error);
      await logContact(id, got, by);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "bd") {
      const name = String(b.name ?? "").trim().slice(0, 60);
      if (!name) return no("Enter the BD's name.");
      if (!(await addBd(name, String(b.email ?? "").trim().slice(0, 120) || null))) return no("A BD with that name is already there.", 409);
      await logActivity(by, "Creators", `Affiliate OS: added BD ${name}`);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "bd-active") {
      if (!bdId) return no("Which BD?");
      await setBdActive(bdId, !!b.active);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "settings") {
      const commission = Number(b.commission_pct), days = Number(b.protection_days);
      const penalty = String(b.churn_penalty ?? "").trim() === "" ? null : Number(b.churn_penalty);
      if (String(b.commission_pct ?? "").trim() === "" || !(commission >= 0 && commission <= 100)) return no("Commission must be 0 to 100%.");
      if (!(Number.isInteger(days) && days >= 1 && days <= 365)) return no("Protection days must be 1 to 365.");
      if (penalty !== null && !(penalty >= 0 && penalty < 100_000_000)) return no("Churn penalty must be a number, or empty.");
      await saveSettings({ commission_pct: commission, protection_days: days, churn_penalty: penalty }, by);
      await logActivity(by, "Creators", `Affiliate OS rules: commission ${commission}%, ${days} days, penalty ${penalty ?? "not set"}`);
      return NextResponse.json({ ok: true });
    }
    return no("Unknown action.");
  } catch (err) {
    return failed(err);
  }
}
