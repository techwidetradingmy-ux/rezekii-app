"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { useDemo } from "@/components/demo";
import { Sheet } from "@/components/ui";
import { CreatorDetail, MyCreators, TODO } from "@/components/admin/affiliate-creator";
import { AffiliateOverview, Ring, Tone as ToneCard } from "@/components/admin/affiliate-overview";
import { BdRanking } from "@/components/admin/affiliate-ranking";
import { DataAndApi } from "@/components/admin/affiliate-data";
import { Samples, SamplesToChase } from "@/components/admin/affiliate-samples";
import { TierBoard } from "@/components/admin/affiliate-tiers";
import { WhatsApp } from "@/components/admin/affiliate-whatsapp";
import "@/components/admin/affiliate.css";
import { Guide, Pool, TemplatesPage } from "@/components/admin/affiliate-bd";
import { MyMonth } from "@/components/admin/affiliate-targets";
import { Pill, Search, type Tone } from "@/components/admin/bits";
import { day, when } from "@/components/admin/live-lists";
import { IMPORT_COLUMNS, myDay, readImport, STAGE_NAME, TIERS, tierOf, todoFor, type Tier, type Todo } from "@/modules/affiliate/rules.ts";
import { kalodataCsv, readSheet } from "@/modules/affiliate/xlsx.ts";
import type { AffiliateData, Creator } from "@/modules/affiliate/store.ts";

const API = "/api/v2/admin/affiliate";
const TONE: Record<Tier, Tone> = { S: "warn", A: "ok", B: "info", C: "mute", N: "bad" };
const PAGE = 100;
const MOST = 2000;
const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);
const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-MY"));

type Reply = { error?: string; added?: number; updated?: number; skipped?: number; moved?: number; problems?: string[] };
async function post(body: Record<string, unknown>): Promise<Reply> {
  const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { error: "No connection. Please try again." };
  const data = (await res.json().catch(() => ({}))) as Reply;
  return res.ok ? data : { error: data.error ?? "Didn't save. Please try again." };
}
type Done = (r: Reply, message: string) => Promise<boolean>;

const SLUG = { "": "Overview", ranking: "BD Ranking", list: "Affiliates", team: "BD Ranking", settings: "Settings", today: "Today", mine: "My Creators", whatsapp: "WhatsApp", samples: "Samples", pool: "Pool & Links", templates: "Templates", guide: "How It Works" } as const;
type Page = (typeof SLUG)[keyof typeof SLUG];
const BD_PAGES: Page[] = ["Today", "My Creators", "WhatsApp", "Samples", "Pool & Links", "Templates", "How It Works"];
/** Heading in two halves (the second is green), then one plain line. */
const HEAD: Record<Page, [string, string, string]> = {
  Overview: ["How The Whole Team", "Is Doing", "See every BD, every creator and where they get stuck."],
  "BD Ranking": ["Who Is", "Ahead", "Ranked by sales and by videos. Add or pause a BD here."],
  Affiliates: ["Every Creator,", "One List", "Filter, check and assign."],
  "My Creators": ["My", "Creators", "Everyone this BD looks after. Open one to see everything about them."],
  "Pool & Links": ["Pick A Creator,", "Send A Link.", "Creators with no BD yet. Send one a product link."],
  Templates: ["Ready Messages.", "One Tap To Copy.", "T1 to T5 for every step."],
  Samples: ["Sample", "Tracking", "Who asked for a sample, and who still has to post."],
  WhatsApp: ["One WhatsApp", "Per BD", "Pick a BD to see its chats."],
  Settings: ["The Rules Of", "Affiliate OS", "Commission, protection days and penalty."],
  Today: ["What To Do", "Today.", "What one BD has to do today."],
  "How It Works": ["From Stranger To", "Selling Creator.", "6 steps from first message to first sale."],
};

export function LiveAffiliate() {
  const { toast } = useDemo();
  const [data, setData] = useState<AffiliateData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const path = usePathname();
  // A BD signs in at /bd and gets the BD pages only; the manager is inside the admin menu.
  const forBd = path === "/bd" || path.startsWith("/bd/");
  const slug = path.split("/")[forBd ? 2 : 3] ?? "";
  const named: Page = SLUG[slug as keyof typeof SLUG] ?? "Overview";
  const page: Page = forBd && !BD_PAGES.includes(named) ? "Today" : named;
  const view = BD_PAGES.includes(page) ? "BD" : "Manager";
  const load = () =>
    fetch(API, { cache: "no-store" })
      .then(async (r) => (r.ok ? setData((await r.json()) as AffiliateData) : setErr(r.status === 403 ? "This account can't open Affiliate OS. Ask your manager." : "Couldn't load. Please try again.")))
      .catch(() => setErr("Couldn't load. Please try again."));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const done: Done = async (r, message) => {
    if (r.error) { toast(r.error); return false; }
    toast(message);
    await load();
    return true;
  };
  // A creator opened from a list shows in place of it; the list stays as it was underneath.
  // It is kept in the address, so the menu tab and the browser's back button both return to the list.
  const openId = useSearchParams().get("creator");
  const go = (name: string, value: string | null) => {
    const q = new URLSearchParams(window.location.search);
    if (value === null) q.delete(name); else q.set(name, value);
    window.history.pushState(null, "", q.size ? `${path}?${q}` : path);
  };
  const show = (id: string) => { go("creator", id); window.scrollTo({ top: 0 }); };
  const close = () => go("creator", null);
  const open = data?.creators.find((c) => c.id === openId);
  // Clicking the Affiliates tab while on the list starts it again with no filters. From a creator it only goes back.
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    const again = (e: MouseEvent) => {
      const link = (e.target as Element).closest("a");
      if (e.ctrlKey || e.metaKey || e.shiftKey || link?.getAttribute("href") !== "/admin/affiliate/list") return;
      if (location.pathname === "/admin/affiliate/list" && !location.search) setFresh((n) => n + 1);
    };
    document.addEventListener("click", again, true);
    return () => document.removeEventListener("click", again, true);
  }, []);
  const [first, second, lead] = HEAD[page];
  return (
    <div className="aos">
      <div className="aos-in v2-in">
        {open && data && <CreatorDetail key={open.id} creator={open} data={data} done={done} post={post} onBack={close} />}
        <header hidden={!!open || page === "WhatsApp"}>
          <div className="aos-eye">{view} view</div>
          <h1>{first} <span>{second}</span></h1>
          <p className="aos-sub">{lead}</p>
        </header>
        {!data ? <p className="v2-muted">{err ?? "Loading…"}</p> : (
          <div className="aos-in" hidden={!!open}>
            {page === "Overview" && <AffiliateOverview data={data} />}
            {page === "BD Ranking" && <BdRanking data={data} done={done} post={post} onOpen={show} />}
            {page === "Affiliates" && <Creators key={fresh} data={data} done={done} onOpen={show} />}
            {page === "Today" && <Today data={data} onOpen={show} />}
            {page === "My Creators" && <MyCreators data={data} onOpen={show} />}
            {page === "WhatsApp" && <WhatsApp data={data} onOpen={show} />}
            {page === "Samples" && <Samples data={data} done={done} post={post} onOpen={show} />}
            {page === "Pool & Links" && <Pool data={data} done={done} post={post} />}
            {page === "Templates" && <TemplatesPage data={data} done={done} post={post} />}
            {page === "How It Works" && <><Guide data={data} /><DataAndApi /></>}
            {page === "Settings" && <Rules data={data} done={done} />}
          </div>
        )}
      </div>
    </div>
  );
}

const RANGES: [string, string, number, number][] = [["100k", "RM 100K and up", 100_000, Infinity], ["10k", "RM 10K to 100K", 10_000, 100_000], ["1k", "RM 1K to 10K", 1_000, 10_000], ["0", "Under RM 1K", 0, 1_000]];
const inRange = (n: number | null, key: string) => RANGES.some(([k, , from, to]) => k === key && n !== null && n >= from && n < to);

/** The rows on screen as a spreadsheet file. A cell that starts like a formula is kept as text. */
function download(list: Creator[], bdName: Map<string, string>) {
  const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const rows = [[...IMPORT_COLUMNS, "stage", "bd"], ...list.map((c) => [...IMPORT_COLUMNS.map((k) => c[k]), STAGE_NAME[c.stage], c.bd_id ? bdName.get(c.bd_id) : ""])];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `affiliates-${myDay()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function Creators({ data, done, onOpen }: { data: AffiliateData; done: Done; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [bd, setBd] = useState("");
  const [tier, setTier] = useState("");
  const [category, setCategory] = useState("");
  const [level, setLevel] = useState("");
  const [posted, setPosted] = useState("");
  const [range, setRange] = useState("");
  const [region, setRegion] = useState("");
  const [contact, setContact] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [sheet, setSheet] = useState<"add" | "import" | null>(null);
  const bdName = new Map(data.bds.map((b) => [b.id, b.name]));
  const listed = (key: "category" | "region") => [...new Set(data.creators.flatMap((c) => (c[key] ? [c[key]] : [])))].sort();
  const find = q.trim().replace(/^@/, "").toLowerCase();
  // Everything but the tier, so the tier cards count what the other filters leave.
  const matched = data.creators.filter((c) =>
    (!find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find)) &&
    (!bd || (bd === "none" ? !c.bd_id : c.bd_id === bd)) &&
    (!category || c.category === category) &&
    (!region || c.region === region) &&
    (!contact || Boolean(c.whatsapp) === (contact === "whatsapp")) &&
    (!level || String(c.level) === level) &&
    (!posted || (c.stage === "video" || c.stage === "sale") === (posted === "yes")) &&
    (!range || inRange(c.month_gmv, range)));
  const shown = matched.filter((c) => !tier || tierOf(c.month_gmv, c.joined_on) === tier)
    .sort((a, b) => (b.month_gmv ?? -1) - (a.month_gmv ?? -1)); // biggest sellers first, no figure last
  const reset = () => setLimit(PAGE);
  const filter = (name: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <label className={`aos-filter${value ? " on" : ""}`}>{name}
      <select value={value} onChange={(e) => { set(e.target.value); reset(); }}>
        <option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
  // Only creators that match the current filters can be moved, so nothing hidden changes BD by accident.
  const chosen = shown.filter((c) => picked.has(c.id)).map((c) => c.id);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const assign = async (to: string) => {
    const r = await post({ action: "assign", ids: chosen.slice(0, MOST), bdId: to === "none" ? null : to });
    if (await done(r, `${r.moved ?? 0} creators ${to === "none" ? "unassigned" : "assigned"}`)) setPicked(new Set());
  };
  const unassigned = data.creators.filter((c) => !c.bd_id).length;
  return (
    <>
      <div className="aos-filters">
        {filter("BD", bd, setBd, [["none", `No BD (${unassigned})`], ...data.bds.map((b): [string, string] => [b.id, b.name])])}
        {filter("Tier", tier, setTier, TIERS.map((t) => [t, t]))}
        {filter("Contact", contact, setContact, [["whatsapp", "Has WhatsApp"], ["tiktok", "TikTok only"]])}
        {filter("Category", category, setCategory, listed("category").map((c) => [c, c]))}
        {filter("Level", level, setLevel, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), `Lv ${n}`]))}
        {filter("Video Or LIVE", posted, setPosted, [["yes", "Posted"], ["no", "Not yet"]])}
        {filter("Sales Range", range, setRange, RANGES.map(([k, label]) => [k, label]))}
        {filter("Location", region, setRegion, listed("region").map((c) => [c, c]))}
        <button type="button" className="ad-btn-ghost aos-export" disabled={!shown.length} onClick={() => download(shown, bdName)}>Export</button>
      </div>
      <TierBoard creators={matched} picked={tier} onPick={(t) => { setTier(t); reset(); }} />
      <div className="ad-bar">
        <Search value={q} onChange={(v) => { setQ(v); reset(); }} placeholder="Search username or name" />
        <button type="button" className="ad-btn-ghost" onClick={() => setSheet("add")}><Icon name="plus" size={15} /> Add creator</button>
        <button type="button" className="ad-btn-ghost" onClick={() => setSheet("import")}><Icon name="doc" size={15} /> Import list</button>
      </div>
      {chosen.length > 0 && (
        <div className="ad-bar">
          <b>{chosen.length} selected</b>
          <select className="np-input" style={{ width: "auto" }} aria-label="Assign selected to" value="" onChange={(e) => e.target.value && void assign(e.target.value)}>
            <option value="">Assign to…</option>
            {data.bds.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="none">Nobody</option>
          </select>
        </div>
      )}
      <section className="v2-card" style={{ padding: "8px 12px" }}>
        <div className="v2-tablewrap">
          <table className="v2-table ad-table">
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all shown" checked={shown.length > 0 && chosen.length === shown.length} onChange={(e) => setPicked(new Set(e.target.checked ? shown.map((c) => c.id) : []))} /></th>
              <th>Creator</th><th>Tier</th><th>Stage</th><th>Category</th><th className="num">Followers</th><th className="num">Monthly sales</th><th className="num">This month via us</th><th>Suggested</th><th className="num">All time via us</th><th className="num">Videos</th><th>BD</th>
            </tr></thead>
            <tbody>
              {shown.slice(0, limit).map((c) => {
                const t = tierOf(c.month_gmv, c.joined_on);
                return (
                  <tr key={c.id} className="click" onClick={() => onOpen(c.id)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select @${c.handle}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} /></td>
                    <td><button type="button" style={{ all: "unset", cursor: "pointer" }}><b>@{c.handle}</b></button>{c.name && <div className="v2-small">{c.name}</div>}</td>
                    <td>{t ? <Pill tone={TONE[t]}>{t}</Pill> : "—"}</td>
                    <td className="ad-nowrap">{STAGE_NAME[c.stage]}</td>
                    <td>{c.category ?? "—"}</td>
                    <td className="num">{num(c.followers)}</td>
                    <td className="num">{rm(c.month_gmv)}</td>
                    <td className="num">{rm(c.month?.paid ?? null)}</td>
                    <td>{c.month?.last != null && tierOf(c.month.last, c.joined_on) ? <Pill tone={TONE[tierOf(c.month.last, c.joined_on)!]}>{tierOf(c.month.last, c.joined_on)}</Pill> : "—"}</td>
                    <td className="num">{rm(c.tt?.paid ?? null)}</td>
                    <td className="num">{num(c.tt?.videos ?? null)}</td>
                    <td className="ad-nowrap">{c.bd_id ? bdName.get(c.bd_id) ?? "—" : <Pill tone="warn">No BD</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!shown.length && <p className="v2-muted" style={{ padding: 12 }}>{data.creators.length ? "No creators match." : "No creators yet. Add one, or import a list."}</p>}
        {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit})</button>}
      </section>
      {sheet === "add" && <AddSheet data={data} done={done} onClose={() => setSheet(null)} />}
      {sheet === "import" && <ImportSheet data={data} done={done} onClose={() => setSheet(null)} />}
    </>
  );
}

function BdPick({ data, value, onChange }: { data: AffiliateData; value: string; onChange: (v: string) => void }) {
  return (
    <label className="v2-small">BD
      <select className="np-input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">No BD yet</option>{data.bds.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

const FIELDS: [string, string, string?][] = [
  ["handle", "TikTok username"], ["name", "Name"], ["category", "Category"], ["followers", "Followers"], ["level", "Creator level (1 to 8)"],
  ["month_gmv", "Sales this month (RM)"], ["region", "Location"], ["whatsapp", "WhatsApp number"], ["joined_on", "Joined us on", "date"], ["note", "Note"],
];

function AddSheet({ data, done, onClose }: { data: AffiliateData; done: Done; onClose: () => void }) {
  const [f, setF] = useState<Record<string, string>>({});
  const [bd, setBd] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await done(await post({ action: "add", creator: f, bdId: bd || null }), "Creator added")) onClose();
    else setBusy(false);
  };
  return (
    <Sheet title="Add creator" onClose={onClose}>
      <form className="v2-stack" style={{ gap: 10 }} onSubmit={save}>
        {FIELDS.map(([key, label, type]) => (
          <label key={key} className="v2-small">{label}
            <input className="np-input" type={type ?? "text"} required={key === "handle"} value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
          </label>
        ))}
        <BdPick data={data} value={bd} onChange={setBd} />
        <button type="submit" className="ad-btn-ghost on" disabled={busy}>Add</button>
      </form>
    </Sheet>
  );
}

function ImportSheet({ data, done, onClose }: { data: AffiliateData; done: Done; onClose: () => void }) {
  const [csv, setCsv] = useState("");
  const [bd, setBd] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Reply | null>(null);
  const [kalodata, setKalodata] = useState(false);
  const [problem, setProblem] = useState("");
  const [waOnly, setWaOnly] = useState(false);
  const [sheetRows, setSheetRows] = useState<Record<string, string>[] | null>(null);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setResult(null);
    setProblem("");
    const excel = /\.xlsx$/i.test(file.name);
    try {
      const rows = excel ? await readSheet(await file.arrayBuffer()) : null;
      setSheetRows(rows);
      setCsv(rows ? kalodataCsv(rows, waOnly) : await file.text());
      setKalodata(excel);
    } catch (e) {
      setCsv("");
      setKalodata(false);
      setProblem(e instanceof Error ? e.message : "That file can't be read.");
    }
  };
  const run = async () => {
    setBusy(true);
    const r = await post({ action: "import", csv, bdId: bd || null, update: kalodata });
    if (await done(r, `${r.added ?? 0} creators added${r.updated ? `, ${r.updated} updated` : ""}`)) setResult(r);
    setBusy(false);
  };
  return (
    <Sheet title="Import list" onClose={onClose} wide>
      <div className="v2-stack" style={{ gap: 10 }}>
        <p className="v2-small">Choose a Kalodata Excel export (new creators are added, sales and followers of existing ones are updated), or a CSV file, or paste from a spreadsheet. The first line names the columns; only <b>handle</b> is required: {IMPORT_COLUMNS.join(", ")}.</p>
        <input type="file" accept=".xlsx,.csv,text/csv,text/plain" aria-label="Excel or CSV file" onChange={(e) => void choose(e.target.files?.[0])} />
        {kalodata && sheetRows && (
          <label className="v2-small"><input type="checkbox" checked={waOnly} onChange={(e) => { setWaOnly(e.target.checked); setCsv(kalodataCsv(sheetRows, e.target.checked)); setResult(null); }} /> Only creators with a WhatsApp number ({readImport(kalodataCsv(sheetRows, true)).creators.length} of {readImport(kalodataCsv(sheetRows)).creators.length})</label>
        )}
        {problem && <p className="v2-small" role="alert">{problem}</p>}
        <textarea className="np-input" rows={8} aria-label="Creator list" value={csv} placeholder="handle,name,category,month_gmv" onChange={(e) => { setCsv(e.target.value); setResult(null); }} />
        <BdPick data={data} value={bd} onChange={setBd} />
        <button type="button" className="ad-btn-ghost on" disabled={busy || !csv.trim()} onClick={run}>Import</button>
        {result && (
          <div className="v2-small">
            <b>{result.added} added.</b> {result.updated ? `${result.updated} updated. ` : ""}{result.skipped ? `${result.skipped} already in the database (left unchanged).` : ""}
            {result.problems?.map((p) => <div key={p}>{p}</div>)}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** One BD's day: what is due, where their creators are, and how many wait in the pool. */
function Today({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  const [picked, setPicked] = useState("");
  const bd = active.find((b) => b.id === picked) ?? active[0];
  if (!bd) return <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p>;
  const mine = data.creators.filter((c) => c.bd_id === bd.id);
  const todos = mine.map((c) => ({ c, todo: todoFor(c, data.settings.protection_days) }));
  const due = (Object.keys(TODO) as Todo[]).flatMap((kind) => todos.filter((t) => t.todo === kind));
  const contacted = mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)) === myDay()).length;
  const at = (...stages: string[]) => mine.filter((c) => stages.includes(c.stage)).length;
  const got = (v: number) => (v ? num(v) : "—");
  const unowned = data.creators.filter((c) => !c.bd_id).length;
  return (
    <>
      <div className="ad-bar">
        <select className="np-input" style={{ width: "auto" }} aria-label="BD" value={bd.id} onChange={(e) => setPicked(e.target.value)}>
          {active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="v2-small"><b>{mine.length}</b> creators, <b>{due.length}</b> to do today</span>
      </div>
      <MyMonth key={bd.id} data={data} bdId={bd.id} />
      <section className="aos-card">
        <div className="aos-rings">
          <Ring label="Contacted today" value={got(contacted)} />
          <Ring label="Samples" value={got(at("sample", "showcase"))} />
          <Ring label="Videos" value={got(at("video", "sale"))} />
          <Ring label="Sales (RM)" value="—" />
        </div>
      </section>
      <div className="aos-grid4">
        <ToneCard tone="amber" tag="Sample requested" value={got(at("sample"))} note="Approve in Partner Center" />
        <ToneCard tone="purple" tag="In showcase" value={got(at("showcase"))} note="Added our product" />
        <ToneCard tone="red" tag="No video yet" value={got(todos.filter((t) => t.todo === "risk").length)} note={`Past ${data.settings.protection_days} days`} />
        <ToneCard tone="green" tag="Video done" value={got(at("video", "sale"))} note="Video or LIVE" />
      </div>
      <SamplesToChase creators={mine} onOpen={onOpen} />
      <div className="aos-two">
        <section className="aos-card">
          <header><b>Do Next</b><span>{due.length} waiting</span></header>
          {due.slice(0, PAGE).map(({ c, todo }) => (
            <div key={c.id} className="aos-row">
              <span className="aos-av">{tierOf(c.month_gmv, c.joined_on) ?? "·"}</span>
              <div><b>@{c.handle}</b><small>{[...new Set([todo && TODO[todo].name, STAGE_NAME[c.stage], c.category].filter(Boolean))].join(" · ")}</small></div>
              <button type="button" className="ad-btn-ghost" onClick={() => onOpen(c.id)}>Open</button>
            </div>
          ))}
          {!due.length && <p className="v2-muted">{mine.length ? "Nothing due today." : "No creators assigned to this BD yet."}</p>}
        </section>
        <ToneCard tone="dark" tag="Find new creators" value={got(unowned)} note="Creators in the pool with no BD yet" />
      </div>
    </>
  );
}

function Rules({ data, done }: { data: AffiliateData; done: Done }) {
  const [commission, setCommission] = useState(String(data.settings.commission_pct));
  const [days, setDays] = useState(String(data.settings.protection_days));
  const [penalty, setPenalty] = useState(data.settings.churn_penalty === null ? "" : String(data.settings.churn_penalty));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await done(await post({ action: "settings", commission_pct: commission, protection_days: days, churn_penalty: penalty }), "Rules saved");
  };
  return (
    <section className="v2-card">
      <form className="v2-stack" style={{ gap: 12, maxWidth: 360 }} onSubmit={save}>
        <label className="v2-small">Commission (%)<input className="np-input" inputMode="decimal" required value={commission} onChange={(e) => setCommission(e.target.value)} /></label>
        <label className="v2-small">Protection days (no video or LIVE, then another BD can take over)<input className="np-input" inputMode="numeric" required value={days} onChange={(e) => setDays(e.target.value)} /></label>
        <label className="v2-small">Churn penalty (RM, only for reasons the BD controls)<input className="np-input" inputMode="decimal" placeholder="Not decided yet" value={penalty} onChange={(e) => setPenalty(e.target.value)} /></label>
        <button type="submit" className="ad-btn-ghost on">Save</button>
      </form>
      <p className="v2-small">Tiers by sales this month: S RM 100K and up, A RM 10K to 100K, B RM 1K to 10K, C under RM 1K. N: first 45 days with us. Every BD and the Manager can work and assign any tier.</p>
    </section>
  );
}
