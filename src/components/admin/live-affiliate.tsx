"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { useDemo } from "@/components/demo";
import { Sheet } from "@/components/ui";
import { AffiliateOverview } from "@/components/admin/affiliate-overview";
import "@/components/admin/affiliate.css";
import { Pill, Search, type Tone } from "@/components/admin/bits";
import { day, when } from "@/components/admin/live-lists";
import { followDays, IMPORT_COLUMNS, myDay, STAGE_NAME, STAGES, TIERS, tierOf, todoFor, type Tier, type Todo } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Contact, Creator, Handover } from "@/modules/affiliate/store.ts";

const API = "/api/v2/admin/affiliate";
const TONE: Record<Tier, Tone> = { S: "warn", A: "ok", B: "info", C: "mute", N: "bad" };
const PAGE = 100;
const MOST = 2000;
const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);
const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-MY"));

type Reply = { error?: string; added?: number; skipped?: number; moved?: number; problems?: string[] };
async function post(body: Record<string, unknown>): Promise<Reply> {
  const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { error: "No connection. Please try again." };
  const data = (await res.json().catch(() => ({}))) as Reply;
  return res.ok ? data : { error: data.error ?? "Didn't save. Please try again." };
}
type Done = (r: Reply, message: string) => Promise<boolean>;

type Page = "Dashboard" | "Today" | "BD Team" | "Pool & Links" | "Templates" | "Settings";
const PAGES: [Page, IconName][] = [["Dashboard", "grid"], ["Today", "check"], ["BD Team", "users"], ["Pool & Links", "link"], ["Templates", "doc"], ["Settings", "gear"]];
const SUB: Record<Page, [string, string]> = {
  Dashboard: ["Team Dashboard", "How the whole team is doing"],
  Today: ["Today", "What one BD has to do today"],
  "BD Team": ["BD Team", "Who looks after our creators"],
  "Pool & Links": ["Pool & Links", "Creators with no owner, and product links"],
  Templates: ["Message Templates", "T1 to T5, ready to copy"],
  Settings: ["Settings", "The rules of Affiliate OS"],
};
const TABS = [["Overview", "grid"], ["BD Ranking", "star"], ["Affiliates", "users"]] as const;
const Soon = ({ children }: { children: React.ReactNode }) => <section className="aos-card"><b>Not built yet</b><p className="aos-sub">{children}</p></section>;

export function LiveAffiliate() {
  const { toast } = useDemo();
  const [data, setData] = useState<AffiliateData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState<Page>("Dashboard");
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("Overview");
  const load = () =>
    fetch(API, { cache: "no-store" })
      .then(async (r) => (r.ok ? setData((await r.json()) as AffiliateData) : setErr(r.status === 403 ? "Sign in with a Techwide admin account to see this page." : "Couldn't load. Please try again.")))
      .catch(() => setErr("Couldn't load. Please try again."));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const done: Done = async (r, message) => {
    if (r.error) { toast(r.error); return false; }
    toast(message);
    await load();
    return true;
  };
  return (
    <div className="aos">
      <nav className="aos-side" aria-label="Affiliate OS">
        <div className="aos-brand"><i>R</i><span>Rezekii<small>AFFILIATE OS</small></span></div>
        {PAGES.map(([name, icon]) => <button key={name} type="button" className={page === name ? "on" : ""} aria-current={page === name ? "page" : undefined} onClick={() => setPage(name)}><Icon name={icon} size={16} /> {name}</button>)}
        <Link className="aos-back" href="/admin">Back to Admin</Link>
        <div className="aos-who"><b>Manager View</b>Sees every BD<br /><Link href="/admin">Back to Admin</Link></div>
      </nav>
      <div className="aos-main">
        <div className="aos-in v2-in">
          <div><h1>{SUB[page][0]}</h1><p className="aos-sub">{SUB[page][1]}</p></div>
          {page === "Dashboard" && (
            <div className="aos-tabs" role="tablist">
              {TABS.map(([name, icon]) => <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "on" : ""} onClick={() => setTab(name)}><Icon name={icon} size={15} /> {name}</button>)}
            </div>
          )}
          {!data ? <p className="v2-muted">{err ?? "Loading…"}</p> : (
            <>
              {page === "Dashboard" && tab === "Overview" && <AffiliateOverview data={data} />}
              {page === "Dashboard" && tab === "BD Ranking" && <Soon>Sales and video ranking between BDs comes after TikTok sample and sales data is connected.</Soon>}
              {page === "Dashboard" && tab === "Affiliates" && <Creators data={data} done={done} />}
              {page === "Today" && <Today data={data} done={done} />}
              {page === "BD Team" && <Team data={data} done={done} />}
              {page === "Pool & Links" && <Soon>The creator pool and short product links are the next steps.</Soon>}
              {page === "Templates" && <Soon>The T1 to T5 messages are the next steps.</Soon>}
              {page === "Settings" && <Rules data={data} done={done} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Creators({ data, done }: { data: AffiliateData; done: Done }) {
  const [q, setQ] = useState("");
  const [bd, setBd] = useState("");
  const [tier, setTier] = useState("");
  const [category, setCategory] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [sheet, setSheet] = useState<"add" | "import" | null>(null);
  const [open, setOpen] = useState<Creator | null>(null);
  const bdName = new Map(data.bds.map((b) => [b.id, b.name]));
  const categories = [...new Set(data.creators.flatMap((c) => (c.category ? [c.category] : [])))].sort();
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const shown = data.creators.filter((c) =>
    (!find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find)) &&
    (!bd || (bd === "none" ? !c.bd_id : c.bd_id === bd)) &&
    (!tier || tierOf(c.month_gmv, c.joined_on) === tier) &&
    (!category || c.category === category))
    .sort((a, b) => (b.month_gmv ?? -1) - (a.month_gmv ?? -1)); // biggest sellers first, no figure last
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
      <div className="ad-bar">
        <Search value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} placeholder="Search username or name" />
        <select className="np-input" style={{ width: "auto" }} aria-label="BD" value={bd} onChange={(e) => setBd(e.target.value)}>
          <option value="">All BDs</option><option value="none">No BD ({unassigned})</option>
          {data.bds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select className="np-input" style={{ width: "auto" }} aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="">All tiers</option>{TIERS.map((t) => <option key={t} value={t}>Tier {t}</option>)}
        </select>
        <select className="np-input" style={{ width: "auto" }} aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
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
              <th>Creator</th><th>Tier</th><th>Stage</th><th>Category</th><th className="num">Followers</th><th className="num">Sales this month</th><th>BD</th>
            </tr></thead>
            <tbody>
              {shown.slice(0, limit).map((c) => {
                const t = tierOf(c.month_gmv, c.joined_on);
                return (
                  <tr key={c.id} className="click" onClick={() => setOpen(c)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select @${c.handle}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} /></td>
                    <td><button type="button" style={{ all: "unset", cursor: "pointer" }}><b>@{c.handle}</b></button>{c.name && <div className="v2-small">{c.name}</div>}</td>
                    <td>{t ? <Pill tone={TONE[t]}>{t}</Pill> : "—"}</td>
                    <td className="ad-nowrap">{STAGE_NAME[c.stage]}</td>
                    <td>{c.category ?? "—"}</td>
                    <td className="num">{num(c.followers)}</td>
                    <td className="num">{rm(c.month_gmv)}</td>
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
      {open && <CreatorSheet creator={data.creators.find((c) => c.id === open.id) ?? open} bdName={bdName} done={done} onClose={() => setOpen(null)} />}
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
  const run = async () => {
    setBusy(true);
    const r = await post({ action: "import", csv, bdId: bd || null });
    if (await done(r, `${r.added ?? 0} creators added`)) setResult(r);
    setBusy(false);
  };
  return (
    <Sheet title="Import list" onClose={onClose} wide>
      <div className="v2-stack" style={{ gap: 10 }}>
        <p className="v2-small">Paste from a spreadsheet, or choose a CSV file. The first line names the columns; only <b>handle</b> is required: {IMPORT_COLUMNS.join(", ")}.</p>
        <input type="file" accept=".csv,text/csv,text/plain" aria-label="CSV file" onChange={(e) => void e.target.files?.[0]?.text().then((t) => { setCsv(t); setResult(null); })} />
        <textarea className="np-input" rows={8} aria-label="Creator list" value={csv} placeholder="handle,name,category,month_gmv" onChange={(e) => { setCsv(e.target.value); setResult(null); }} />
        <BdPick data={data} value={bd} onChange={setBd} />
        <button type="button" className="ad-btn-ghost on" disabled={busy || !csv.trim()} onClick={run}>Import</button>
        {result && (
          <div className="v2-small">
            <b>{result.added} added.</b> {result.skipped ? `${result.skipped} already in the database (left unchanged).` : ""}
            {result.problems?.map((p) => <div key={p}>{p}</div>)}
          </div>
        )}
      </div>
    </Sheet>
  );
}

function CreatorSheet({ creator: c, bdName, done, onClose }: { creator: Creator; bdName: Map<string, string>; done: Done; onClose: () => void }) {
  const [log, setLog] = useState<Handover[] | null>(null);
  const [talk, setTalk] = useState<Contact[]>([]);
  const [saved, setSaved] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`${API}?creator=${c.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((d: { history: Handover[]; contacts: Contact[] }) => { setLog(d.history); setTalk(d.contacts); })
      .catch(() => setFailed(true));
  }, [c.id, saved]);
  const who = (id: string | null) => (id ? bdName.get(id) ?? "—" : "Nobody");
  const rows: [string, string][] = [
    ["Name", c.name ?? "—"], ["Stage", STAGE_NAME[c.stage]], ["Next follow-up", day(c.next_follow_on)], ["Category", c.category ?? "—"], ["Followers", num(c.followers)], ["Level", c.level ? `Lv ${c.level}` : "—"],
    ["Sales this month", rm(c.month_gmv)], ["Location", c.region ?? "—"], ["WhatsApp", c.whatsapp ? `+${c.whatsapp}` : "—"],
    ["Joined us", day(c.joined_on)], ["BD", c.bd_id ? `${who(c.bd_id)}, since ${day(c.bd_since)}` : "Nobody"], ["Note", c.note ?? "—"],
  ];
  return (
    <Sheet title={`@${c.handle}`} onClose={onClose}>
      <dl className="ad-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="ad-bar">
        <a className="ad-btn-ghost" href={`https://www.tiktok.com/@${c.handle}`} target="_blank" rel="noreferrer">Open TikTok</a>
        {c.whatsapp && <a className="ad-btn-ghost" href={`https://wa.me/${c.whatsapp}`} target="_blank" rel="noreferrer">Open WhatsApp</a>}
      </div>
      <h3>Record an update</h3>
      <ContactForm key={`${c.id}-${saved}`} creator={c} done={done} onSaved={() => setSaved((n) => n + 1)} />
      <h3>Contact log</h3>
      {!talk.length ? <p className="v2-muted">{log ? "Nothing recorded yet." : failed ? "Couldn't load the log." : "Loading…"}</p> : (
        <div className="v2-stack" style={{ gap: 6 }}>
          {talk.map((t, i) => (
            <div key={i} className="v2-small">
              {when(t.at)}: <b>{t.channel ? CHANNEL_NAME[t.channel] : "Update"}</b>{t.stage ? `, now ${STAGE_NAME[t.stage]}` : ""}{t.note ? `. ${t.note}` : ""}
              {t.next_follow_on ? ` (follow up ${day(t.next_follow_on)})` : ""}{t.logged_by ? ` (by ${t.logged_by})` : ""}
            </div>
          ))}
        </div>
      )}
      <h3>BD history</h3>
      {!log ? <p className="v2-muted">{failed ? "Couldn't load the history." : "Loading…"}</p> : !log.length ? <p className="v2-muted">Never assigned.</p> : (
        <div className="v2-stack" style={{ gap: 6 }}>
          {log.map((h, i) => <div key={i} className="v2-small">{when(h.at)}: {who(h.from_bd)} → <b>{who(h.to_bd)}</b>{h.changed_by ? ` (by ${h.changed_by})` : ""}</div>)}
        </div>
      )}
    </Sheet>
  );
}

const CHANNEL_NAME = { whatsapp: "WhatsApp", tiktok: "TikTok message", other: "Other contact" };
const TODO: Record<Todo, { name: string; tone: Tone; help: string }> = {
  follow: { name: "Follow up today", tone: "warn", help: "The date you set has arrived." },
  checkin: { name: "Check in", tone: "info", help: "S every week, A every 2 weeks." },
  contact: { name: "To contact", tone: "ok", help: "Assigned, not contacted yet." },
  risk: { name: "No video yet", tone: "bad", help: "Past the protection days. Another BD can take over." },
};

function ContactForm({ creator: c, done, onSaved }: { creator: Creator; done: Done; onSaved: () => void }) {
  const [channel, setChannel] = useState("");
  const [stage, setStage] = useState<string>(c.stage);
  const [note, setNote] = useState("");
  const [next, setNext] = useState(c.next_follow_on && c.next_follow_on > myDay() ? c.next_follow_on : "");
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await done(await post({ action: "contact", id: c.id, contact: { channel, stage, note, next_follow_on: next } }), "Saved")) onSaved();
    else setBusy(false);
  };
  return (
    <form className="v2-stack" style={{ gap: 10 }} onSubmit={save}>
      <label className="v2-small">How you contacted them
        <select className="np-input" value={channel} onChange={(e) => { setChannel(e.target.value); if (e.target.value && !next) setNext(myDay(new Date(), followDays(tierOf(c.month_gmv, c.joined_on)))); }}>
          <option value="">No contact, just an update</option>
          {Object.entries(CHANNEL_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="v2-small">Stage
        <select className="np-input" value={stage} onChange={(e) => setStage(e.target.value)}>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_NAME[s]}</option>)}
        </select>
      </label>
      <label className="v2-small">Note<input className="np-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <label className="v2-small">Follow up on<input className="np-input" type="date" min={myDay()} value={next} onChange={(e) => setNext(e.target.value)} /></label>
      <button type="submit" className="ad-btn-ghost on" disabled={busy}>Save</button>
    </form>
  );
}

/** One BD's day: who to follow up, check in with or contact first, and where their creators are. */
function Today({ data, done }: { data: AffiliateData; done: Done }) {
  const active = data.bds.filter((b) => b.active);
  const [picked, setPicked] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const bd = active.find((b) => b.id === picked) ?? active[0];
  const bdName = new Map(data.bds.map((b) => [b.id, b.name]));
  if (!bd) return <p className="v2-muted">No active BD yet. Add one under BD team.</p>;
  const mine = data.creators.filter((c) => c.bd_id === bd.id);
  const todos = mine.map((c) => ({ c, todo: todoFor(c, data.settings.protection_days) }));
  const contacted = mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)) === myDay()).length;
  const open = data.creators.find((c) => c.id === openId);
  return (
    <>
      <div className="ad-bar">
        <select className="np-input" style={{ width: "auto" }} aria-label="BD" value={bd.id} onChange={(e) => setPicked(e.target.value)}>
          {active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="v2-small"><b>{mine.length}</b> creators, <b>{contacted}</b> contacted today</span>
      </div>
      <div className="v2-chips ad-chips">
        {STAGES.map((s) => <span key={s} className="v2-chip">{STAGE_NAME[s]} <b>{mine.filter((c) => c.stage === s).length}</b></span>)}
      </div>
      {(Object.keys(TODO) as Todo[]).map((kind) => {
        const list = todos.filter((t) => t.todo === kind).map((t) => t.c);
        if (!list.length) return null;
        return (
          <section key={kind} className="v2-card v2-stack" style={{ gap: 8 }}>
            <div className="ad-bar"><Pill tone={TODO[kind].tone}>{TODO[kind].name}</Pill><b>{list.length}</b><span className="v2-small">{TODO[kind].help}</span></div>
            {list.slice(0, PAGE).map((c) => (
              <div key={c.id} className="ad-bar">
                <span style={{ flex: "1 1 200px" }}><b>@{c.handle}</b><span className="v2-small"> {[c.name, STAGE_NAME[c.stage], c.category].filter(Boolean).join(" · ")}</span></span>
                <button type="button" className="ad-btn-ghost" onClick={() => setOpenId(c.id)}>Open</button>
              </div>
            ))}
          </section>
        );
      })}
      {!todos.some((t) => t.todo) && <p className="v2-muted">{mine.length ? "Nothing due today." : "No creators assigned to this BD yet."}</p>}
      {open && <CreatorSheet key={open.id} creator={open} bdName={bdName} done={done} onClose={() => setOpenId(null)} />}
    </>
  );
}

function Team({ data, done }: { data: AffiliateData; done: Done }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await done(await post({ action: "bd", name, email }), "BD added")) { setName(""); setEmail(""); }
  };
  return (
    <section className="v2-card v2-stack" style={{ gap: 12 }}>
      <form className="ad-bar" onSubmit={add}>
        <input className="np-input" style={{ flex: "1 1 160px" }} required aria-label="BD name" placeholder="BD name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="np-input" style={{ flex: "1 1 200px" }} type="email" aria-label="BD email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit" className="ad-btn-ghost on"><Icon name="plus" size={15} /> Add BD</button>
      </form>
      <div className="v2-tablewrap">
        <table className="v2-table ad-table">
          <thead><tr><th>BD</th><th>Email</th><th className="num">Creators</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.bds.map((b) => (
              <tr key={b.id}>
                <td><b>{b.name}</b></td>
                <td>{b.email ?? "—"}</td>
                <td className="num">{data.creators.filter((c) => c.bd_id === b.id).length}</td>
                <td><Pill tone={b.active ? "ok" : "mute"}>{b.active ? "Active" : "Paused"}</Pill></td>
                <td><button type="button" className="ad-btn-ghost" onClick={async () => void done(await post({ action: "bd-active", bdId: b.id, active: !b.active }), b.active ? "BD paused" : "BD active")}>{b.active ? "Pause" : "Activate"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.bds.length && <p className="v2-muted">No BDs yet. Add your first one above.</p>}
      <p className="v2-small">A paused BD gets no new creators. Their current creators stay until you move them.</p>
    </section>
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
      <p className="v2-small">Tiers by sales this month: S RM 100K and up, A RM 10K to 100K, B RM 1K to 10K, C under RM 1K. N: first 45 days with us.</p>
    </section>
  );
}
