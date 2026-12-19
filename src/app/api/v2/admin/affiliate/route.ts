import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/app/current-user";
import { actorName, logActivity } from "@/modules/admin/admins.ts";
import { cleanHandle, cleanPhone, cleanTracking, COURIERS, followDays, myDay, readContact, readCreator, readImport, isMonth, readTarget, TEMPLATE_KEYS, tierOf, type TemplateKey } from "@/modules/affiliate/rules.ts";
import { addBd, addCreators, allocation, clearHistory, saveSplit, affiliateData, assignCreators, contacts, claimCreator, dailyRecords, useLastMonth, history, isActiveBd, logContact, samples, saveTemplate, stageOf, saveSettings, saveTargets, saveTracking, setBdActive, setWhatsapp, tiktokDetail, updateFigures } from "@/modules/affiliate/store.ts";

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

/** Everything on the Affiliate page, or ?creator=<id> for one creator's history, contact log and TikTok figures (admins only). */
export async function GET(req: NextRequest) {
  if (!(await admin(req))) return no("Admins only.", 403);
  const id = req.nextUrl.searchParams.get("creator");
  try {
    if (req.nextUrl.searchParams.has("allocation")) return NextResponse.json(await allocation());
    if (req.nextUrl.searchParams.has("samples")) return NextResponse.json({ samples: await samples() });
    if (id) {
      if (!UUID.test(id)) return no("Which creator?");
      // TikTok figures that fail to load leave the log and history usable.
      const [log, talk, tiktok, daily] = await Promise.all([history(id), contacts(id), tiktokDetail(id).catch(() => null), dailyRecords(id).catch(() => null)]);
      return NextResponse.json({ history: log, contacts: talk, tiktok, daily });
    }
    return NextResponse.json(await affiliateData());
  } catch (err) {
    return failed(err);
  }
}

/** One change: { action: "add" | "import" | "assign" | "bd" | "bd-active" | "settings" | "contact" | "send" | "template" | "whatsapp", ... } (admins only). */
export async function POST(req: NextRequest) {
  const user = await admin(req);
  if (!user) return no("Admins only.", 403);
  const by = actorName(user.email);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const bdId = typeof b.bdId === "string" && b.bdId ? b.bdId : null;
  if (bdId && !UUID.test(bdId)) return no("Which BD?");
  try {
    if (bdId && ["add", "import", "assign", "send"].includes(String(b.action)) && !(await isActiveBd(bdId))) return no("That BD is paused or no longer there.", 409);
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
      // A Kalodata export also refreshes the figures of the ones already here.
      const update = b.update === true && creators.length > 0;
      const numbers = update ? await updateFigures(creators) : 0;
      const updated = update ? creators.length - added : 0;
      if (added || updated) await logActivity(by, "Creators", `Affiliate OS: imported ${added} creators${updated ? `, updated ${updated}` : ""}`);
      return NextResponse.json({ ok: true, added, updated, numbers, skipped: creators.length - added - updated, problems: problems.slice(0, 50) });
    }
    if (b.action === "assign") {
      const ids = Array.isArray(b.ids) ? b.ids.filter((i): i is string => typeof i === "string" && UUID.test(i)).slice(0, 2000) : [];
      if (!ids.length) return no("Pick at least one creator.");
      const moved = await assignCreators(ids, bdId, by);
      if (moved) await logActivity(by, "Creators", `Affiliate OS: ${bdId ? "assigned" : "unassigned"} ${moved} creators`);
      return NextResponse.json({ ok: true, moved });
    }
    if (b.action === "split") {
      const owners = (Array.isArray(b.owners) ? b.owners.slice(0, 2000) : []) as { handle?: unknown; bdId?: unknown }[];
      const list = owners.flatMap((o) => (typeof o.handle === "string" && typeof o.bdId === "string" && UUID.test(o.bdId) ? [{ handle: o.handle, bdId: o.bdId }] : []));
      if (!list.length) return no("Nothing to save.");
      for (const id of new Set(list.map((o) => o.bdId))) if (!(await isActiveBd(id))) return no("That BD is paused or no longer there.", 409);
      const moved = await saveSplit(list, by);
      if (moved) await logActivity(by, "Creators", `Affiliate OS: assigned ${moved} campaign creators to BDs`);
      return NextResponse.json({ ok: true, moved });
    }
    if (b.action === "send") {
      // A BD copied the first message for a creator: they become that BD's, and the outreach is recorded. Nothing is sent from here.
      const id = String(b.id ?? "");
      const creator = UUID.test(id) ? (await affiliateData()).creators.find((c) => c.id === id) : null;
      if (!creator || !bdId) return no("Pick a creator and a BD.");
      if ((await claimCreator(id, bdId, by)) !== bdId) return no("Another BD already has this creator.", 409);
      const note = `Copied T1${String(b.product ?? "").trim() ? ` for ${String(b.product).trim().slice(0, 150)}` : ""}`;
      const next = myDay(new Date(), followDays(tierOf(creator.month_gmv, creator.joined_on)));
      const got = readContact({ channel: "whatsapp", note, next_follow_on: next }, creator.stage);
      if ("error" in got) return no(got.error);
      await logContact(id, got, by);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "template") {
      const key = String(b.key) as TemplateKey;
      if (!TEMPLATE_KEYS.includes(key)) return no("Which template?");
      const text = String(b.text ?? "").trim();
      if (text.length > 1500) return no("Keep the message under 1,500 characters.");
      await saveTemplate(key, text, by);
      await logActivity(by, "Creators", `Affiliate OS: changed message ${key}`);
      return NextResponse.json({ ok: true });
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
    if (b.action === "clear-history") {
      const id = String(b.id ?? "");
      if (!UUID.test(id)) return no("Which creator?");
      await clearHistory(id);
      await logActivity(by, "Creators", "Affiliate OS: cleared a creator's BD history");
      return NextResponse.json({ ok: true });
    }
    if (b.action === "use-month") {
      const id = String(b.id ?? "");
      if (!UUID.test(id) || !(await useLastMonth(id))) return no("There is no whole month recorded for this creator yet.", 409);
      await logActivity(by, "Creators", "Affiliate OS: updated a creator's monthly sales from the daily records");
      return NextResponse.json({ ok: true });
    }
    if (b.action === "whatsapp") {
      const id = String(b.id ?? "");
      const typed = String(b.whatsapp ?? "").trim();
      const phone = typed ? cleanPhone(typed) : null;
      if (!UUID.test(id)) return no("Which creator?");
      if (typed && !phone) return no("That doesn't look like a WhatsApp number.");
      await setWhatsapp(id, phone);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "track") {
      const username = cleanHandle(b.username), productId = String(b.productId ?? ""), courier = String(b.courier ?? "");
      const tracking = cleanTracking(b.tracking);
      if (!username || !/^\d{1,30}$/.test(productId)) return no("Which sample?");
      if (courier && !Object.hasOwn(COURIERS, courier)) return no("Which courier?");
      if (tracking === null) return no("A tracking number has only letters, numbers and dashes.");
      await saveTracking(username, productId, courier || null, tracking || null, by);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "targets") {
      const month = String(b.month ?? "");
      const list = (Array.isArray(b.rows) ? b.rows.slice(0, 100) : []) as Record<string, unknown>[];
      if (!isMonth(month) || !list.length) return no("Nothing to save.");
      const rows = [];
      for (const r of list) {
        const id = String(r.bdId ?? ""), figures = readTarget(r);
        if (!UUID.test(id)) return no("Which BD?");
        if (!figures) return no("A target is a number above zero, or empty. Only sales may have decimals.");
        rows.push({ bd_id: id, ...figures });
      }
      await saveTargets(month, rows, by);
      await logActivity(by, "Creators", `Affiliate OS: saved BD targets for ${month}`);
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
