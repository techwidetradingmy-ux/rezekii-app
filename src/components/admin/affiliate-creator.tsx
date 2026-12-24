"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useDemo } from "@/components/demo";
import { Pill, Search, type Tone } from "@/components/admin/bits";
import { day, when } from "@/components/admin/live-lists";
import { followDays, myDay, sampleGroup, STAGE_NAME, STAGES, TIERS, tierOf, todoFor, type Stage, type Tier, type Todo, type TtProduct } from "@/modules/affiliate/rules.ts";
import { DayBadge, SamplesToChase } from "@/components/admin/affiliate-samples";
import { MyMonth } from "@/components/admin/affiliate-targets";
import type { AffiliateData, Contact, Creator, Handover, Market, Track } from "@/modules/affiliate/store.ts";

const API = "/api/v2/admin/affiliate";
const TIER_TONE: Record<Tier, Tone> = { S: "warn", A: "ok", B: "info", C: "mute", N: "bad" };
const CHANNEL_NAME = { whatsapp: "WhatsApp", tiktok: "TikTok message", other: "Other contact" };
export const TODO: Record<Todo, { name: string; tone: Tone; help: string }> = {
  follow: { name: "Follow up today", tone: "warn", help: "The date you set has arrived." },
  checkin: { name: "Check in", tone: "info", help: "S every week, A every 2 weeks." },
  contact: { name: "To contact", tone: "ok", help: "Assigned, not contacted yet." },
  risk: { name: "No video yet", tone: "bad", help: "Past the protection days. Another BD can take over." },
};
const rm = (n: number | null | undefined) => (n == null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);
const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-MY"));
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2");
const tierPill = (c: Creator) => { const t = tierOf(c.month_gmv, c.joined_on); return t ? <Pill tone={TIER_TONE[t]}>{t}</Pill> : null; };
/** A follow-up date already set is kept when an update doesn't choose a new one. */
const keptDate = (c: Creator) => (c.next_follow_on && c.next_follow_on >= myDay() ? c.next_follow_on : "");

type Reply = { error?: string };
type Act = { done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };
type Loaded = { history: Handover[]; contacts: Contact[]; tiktok: { products: (TtProduct & { track: Track | null })[]; market: Market | null } | null; daily: { day: string; paid: number }[] | null };

const Kpi = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="aos-kpi"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>
);

function ContactForm({ creator: c, done, post, onSaved }: Act & { creator: Creator; onSaved: () => void }) {
  const [channel, setChannel] = useState("");
  const [stage, setStage] = useState<string>(c.stage);
  const [note, setNote] = useState("");
  const [next, setNext] = useState(keptDate(c) > myDay() ? keptDate(c) : "");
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

/** Everything about one creator: TikTok's figures for our campaigns, what the BD has recorded, and their details. */
export function CreatorDetail({ creator: c, data, done, post, onBack }: Act & { creator: Creator; data: AffiliateData; onBack: () => void }) {
  const { toast } = useDemo();
  const [got, setGot] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [all, setAll] = useState(false);
  const [phone, setPhone] = useState(c.whatsapp ? `+${c.whatsapp}` : "");
  const [busy, setBusy] = useState(false);
  const formAt = useRef<HTMLElement>(null);
  const phoneAt = useRef<HTMLInputElement>(null);
  useEffect(() => {
    fetch(`${API}?creator=${c.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((d: Loaded) => { setGot(d); setFailed(false); })
      .catch(() => setFailed(true));
  }, [c.id, saved]);
  const who = (id: string | null) => (id ? data.bds.find((b) => b.id === id)?.name ?? "—" : "Nobody");
  const tt = c.tt ?? null;
  const market = got?.tiktok?.market ?? null;
  const products = got?.tiktok?.products ?? [];
  const followers = c.followers ?? market?.followers ?? null;
  const level = c.level ?? market?.level ?? null;
  const name = c.name ?? market?.nickname ?? null;
  const at = STAGES.indexOf(c.stage);
  const m = c.month ?? null;
  const daily = got?.daily ?? [];
  // Each day's sales is what the total grew by since the record before.
  const bars = daily.slice(1).map((d, i) => ({ day: d.day, sales: Math.max(d.paid - daily[i].paid, 0) }));
  const week = bars.slice(-7).reduce((n, b) => n + b.sales, 0);
  const top = Math.max(...bars.map((b) => b.sales), 1);
  const now = tierOf(c.month_gmv, c.joined_on);
  const suggested = m?.last != null ? tierOf(m.last, c.joined_on) : null;
  const useMonth = async () => {
    setBusy(true);
    await done(await post({ action: "use-month", id: c.id }), "Monthly sales updated");
    setBusy(false);
  };
  const message = `Hai! Saya ${c.bd_id ? who(c.bd_id) : "[Nama]"} dari Techwide. Kami urus kempen affiliate untuk beberapa jenama yang anda promosi. Boleh kongsi nombor WhatsApp? Kami nak hantar tawaran komisen dan sampel terus kepada anda.`;
  const setStage = async (stage: Stage) => {
    if (stage === c.stage || busy) return;
    setBusy(true);
    if (await done(await post({ action: "contact", id: c.id, contact: { channel: "", stage, note: "", next_follow_on: keptDate(c) } }), `Stage: ${STAGE_NAME[stage]}`)) setSaved((n) => n + 1);
    setBusy(false);
  };
  const assign = async (to: string) => {
    setBusy(true);
    const r = await post({ action: "assign", ids: [c.id], bdId: to === "none" ? null : to });
    if (await done(r, to === "none" ? "BD removed" : `Assigned to ${who(to)}`)) setSaved((n) => n + 1);
    setBusy(false);
  };
  const clearBdHistory = async () => {
    setBusy(true);
    if (await done(await post({ action: "clear-history", id: c.id }), "BD history cleared")) setSaved((n) => n + 1);
    setClearing(false);
    setBusy(false);
  };
  const savePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    await done(await post({ action: "whatsapp", id: c.id, whatsapp: phone }), phone.trim() ? "WhatsApp number saved" : "WhatsApp number removed");
  };
  const copy = () => navigator.clipboard.writeText(message).then(() => toast("Message copied")).catch(() => toast("Couldn't copy. Select the text instead."));
  const waiting = <p className="v2-muted">{failed ? "Couldn't load. Go back and open again." : "Loading…"}</p>;
  const rows: [string, string][] = [
    ["Name", name ?? "—"], ["Category", c.category ?? "—"], ["Level", level ? `Lv ${level}` : "—"], ["Location", c.region ?? "—"],
    ["Sales this month", rm(c.month_gmv)], ["Next follow-up", day(c.next_follow_on)], ["Joined us", day(c.joined_on)],
    ["BD", c.bd_id ? `${who(c.bd_id)}, since ${day(c.bd_since)}` : "Nobody"], ["Note", c.note ?? "—"],
  ];
  return (
    <>
      <div><button type="button" className="ad-btn-ghost" onClick={onBack}>← Back</button></div>
      <section className="aos-card">
        <div className="aos-head">
          <div>
            <h2>@{c.handle} {tierPill(c)}</h2>
            <p>{[name, c.bd_id ? `BD: ${who(c.bd_id)}` : "No BD", c.last_contact_at ? `Last contact ${day(c.last_contact_at)}` : "Not contacted yet"].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="ad-bar">
            <select className="np-input" style={{ width: "auto" }} aria-label="Assign to BD" value={c.bd_id ?? ""} disabled={busy} onChange={(e) => e.target.value && e.target.value !== c.bd_id && void assign(e.target.value)}>
              {!c.bd_id && <option value="">Assign BD</option>}
              {c.bd_id && <option value={c.bd_id}>{who(c.bd_id)}</option>}
              {data.bds.filter((b) => b.active && b.id !== c.bd_id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              {c.bd_id && <option value="none">Nobody</option>}
            </select>
            <a className="ad-btn-ghost" href={`https://www.tiktok.com/@${c.handle}`} target="_blank" rel="noreferrer">Open TikTok</a>
            {c.whatsapp
              ? data.bds.some((b) => b.id === c.bd_id && b.active)
                ? <Link className="ad-btn-ghost" href={`/admin/affiliate/whatsapp?bd=${c.bd_id}&chat=${c.id}`}>Open WhatsApp</Link>
                : <Link className="ad-btn-ghost" href="/admin/affiliate/whatsapp" title="Assign an active BD to open the chat for this creator">Open WhatsApp</Link>
              : <button type="button" className="ad-btn-ghost" onClick={() => phoneAt.current?.focus()}>Add WhatsApp</button>}
            <button type="button" className="ad-btn-ghost on" onClick={() => formAt.current?.scrollIntoView({ behavior: "smooth" })}>Log Contact</button>
          </div>
        </div>
        <div className="aos-chips" style={{ marginTop: 14 }} role="group" aria-label="Stage">
          {STAGES.map((s, i) => <button key={s} type="button" aria-pressed={i === at} disabled={busy} className={i === at ? "on" : i < at ? "done" : ""} onClick={() => void setStage(s)}>{STAGE_NAME[s]}</button>)}
        </div>
      </section>
      <div className="aos-kpis">
        <Kpi label="Sales via us" value={rm(tt?.paid)} note="All time, our campaigns" />
        <Kpi label="Videos" value={num(tt?.videos)} note="For our products" />
        <Kpi label="LIVEs" value={num(tt?.lives)} note="For our products" />
        <Kpi label="Products selling" value={tt ? `${tt.selling} / ${tt.products}` : "—"} note="With sales / promoted" />
        <Kpi label="Samples done" value={num(tt?.samplesDone)} note={tt ? `${tt.samplesWaiting} waiting for a video` : undefined} />
        <Kpi label="Shops" value={num(tt?.shops)} note={tt ? `${tt.campaigns} campaigns` : undefined} />
        <Kpi label="Followers" value={num(followers)} />
        <Kpi label="All TikTok sales" value={market?.range ?? "—"} note="Last 30 days, TikTok's range" />
      </div>
      <p className="aos-note">{tt ? `TikTok figures as of ${day(tt.asOf)}.` : "Not in any of our campaigns yet, so there are no TikTok sales figures."}</p>
      <section className="aos-card">
        <header><b>This Month</b><span>{m ? `Recorded since ${day(m.since)}, last on ${day(m.latest)}` : ""}</span></header>
        {!m ? <p className="v2-muted">No daily record yet. It starts once this creator is in one of our campaigns.</p> : (
          <>
            <div className="aos-kpis">
              <Kpi label="Sales" value={rm(m.paid)} note={bars.length ? `Last 7 days ${rm(week)}` : "Counted from the first record"} />
              <Kpi label="New videos / LIVEs" value={`${m.videos} / ${m.lives}`} note="This month" />
              <Kpi label="Last month" value={rm(m.last)} note={m.last == null ? "Needs a whole month of records" : "Whole month"} />
              <Kpi label="Suggested tier" value={suggested ?? "—"} note={suggested ? `Now ${now ?? "none"}` : "After a whole month"} />
            </div>
            {bars.length > 0 && (
              <div className="aos-days" role="img" aria-label="Sales per day">
                {bars.map((b) => <i key={b.day} title={`${day(b.day)}: ${rm(b.sales)}`} style={{ height: `${Math.max((b.sales / top) * 100, 3)}%` }} />)}
              </div>
            )}
            {suggested && suggested !== now && <button type="button" className="ad-btn-ghost on" disabled={busy} onClick={() => void useMonth()}>Use last month&apos;s sales (tier {suggested})</button>}
          </>
        )}
      </section>
      <div className="aos-two">
        <div className="aos-col">
          <section className="aos-card">
            <header><b>Top Products</b><span>{products.length ? `${products.length} promoted` : ""}</span></header>
            {!got ? waiting : !got.tiktok ? <p className="v2-muted">Couldn&apos;t load the products.</p> : !products.length ? <p className="v2-muted">No products in our campaigns yet.</p> : (
              <div className="v2-tablewrap">
                <table className="v2-table ad-table">
                  <thead><tr><th>Product</th><th className="num">Sales</th><th className="num">Videos</th><th className="num">LIVEs</th><th>Sample</th></tr></thead>
                  <tbody>
                    {products.slice(0, all ? 200 : 8).map((p) => (
                      <tr key={p.id}>
                        <td style={{ minWidth: 200 }}><b>{p.name || p.id}</b>{p.shop && <div className="v2-small">{p.shop}</div>}</td>
                        <td className="num ad-nowrap">{rm(p.paid)}</td>
                        <td className="num">{p.videos}</td>
                        <td className="num">{p.lives}</td>
                        <td>
                          {p.sample ? words(p.sample) : "—"}
                          {p.track?.tracking && <div className="v2-small ad-nowrap">{p.track.courier} {p.track.tracking}</div>}
                          <div><DayBadge sample={{ group: sampleGroup(p.sample) ?? "completed", videos: p.videos, lives: p.lives, track: p.track }} /></div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!all && products.length > 8 && <button type="button" className="ad-btn-ghost" onClick={() => setAll(true)}>Show all {products.length}</button>}
          </section>
          <section className="aos-card">
            <header><b>Contact Log</b><span>{c.next_follow_on ? `Follow up ${day(c.next_follow_on)}` : ""}</span></header>
            {!got ? waiting : !got.contacts.length ? <p className="v2-muted">Nothing recorded yet.</p> : got.contacts.map((t, i) => (
              <div key={i} className="aos-row">
                <div>
                  <b>{t.channel ? CHANNEL_NAME[t.channel] : "Update"}{t.stage ? `, now ${STAGE_NAME[t.stage]}` : ""}</b>
                  <small>{[when(t.at), t.note, t.next_follow_on && `follow up ${day(t.next_follow_on)}`, t.logged_by && `by ${t.logged_by}`].filter(Boolean).join(" · ")}</small>
                </div>
              </div>
            ))}
          </section>
          <section className="aos-card" ref={formAt}>
            <header><b>Record An Update</b></header>
            <ContactForm key={`${c.stage}-${saved}`} creator={c} done={done} post={post} onSaved={() => setSaved((n) => n + 1)} />
          </section>
        </div>
        <div className="aos-col">
          <section className="aos-card">
            <header><b>WhatsApp</b></header>
            <form className="v2-stack" style={{ gap: 8 }} onSubmit={savePhone}>
              <input ref={phoneAt} className="np-input" inputMode="tel" aria-label="WhatsApp number" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button type="submit" className="ad-btn-ghost on">Save number</button>
            </form>
            {!c.whatsapp && (
              <>
                <p className="v2-small">No number yet? Send this as a TikTok message:</p>
                <div className="aos-msg">{message}</div>
                <button type="button" className="ad-btn-ghost" onClick={() => void copy()}>Copy message</button>
              </>
            )}
          </section>
          <section className="aos-card">
            <header><b>Profile</b></header>
            <dl className="ad-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </section>
          <section className="aos-card">
            <header>
              <b>BD History</b>
              {!!got?.history.length && (
                <button type="button" className="aos-bin" aria-label="Clear BD history" title="Clear BD history" onClick={() => setClearing(true)}>
                  <svg viewBox="0 0 24 24" aria-hidden><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
                </button>
              )}
            </header>
            {!got ? waiting : !got.history.length ? <p className="v2-muted">Never assigned.</p> : got.history.map((h, i) => (
              <div key={i} className="aos-row">
                <div><b>{who(h.from_bd)} → {who(h.to_bd)}</b><small>{[when(h.at), h.changed_by && `by ${h.changed_by}`].filter(Boolean).join(" · ")}</small></div>
              </div>
            ))}
          </section>
        </div>
      </div>
      {clearing && (
        <div className="aos-wa-mask" onClick={() => setClearing(false)}>
          <div className="aos-wa-ask" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <b>Clear BD history?</b>
            <div>
              <button type="button" className="ad-btn-ghost" onClick={() => setClearing(false)}>Cancel</button>
              <button type="button" className="go" disabled={busy} onClick={() => void clearBdHistory()}>Clear</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Brings the marked row to the middle of the screen. Kept outside the component so it runs once, not on every render. */
const intoView = (row: HTMLTableRowElement | null) => row?.scrollIntoView({ block: "center" });

/** One BD's page: the month, what is due today, and everyone they look after. */
export function MyCreators({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  // Arriving from a BD name on the Creators list: that BD is picked and the creator is marked.
  const query = useSearchParams();
  const at = query.get("at");
  const [picked, setPicked] = useState(query.get("bd") ?? "");
  const [q, setQ] = useState("");
  const [chip, setChip] = useState("");
  const bd = active.find((b) => b.id === picked) ?? active[0];
  if (!bd) return <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p>;
  const mine = data.creators.filter((c) => c.bd_id === bd.id);
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const tiers = TIERS.map((t) => [t, mine.filter((c) => tierOf(c.month_gmv, c.joined_on) === t).length] as const).filter(([, n]) => n);
  const todos = new Map(mine.map((c) => [c.id, todoFor(c, data.settings.protection_days)]));
  const order = Object.keys(TODO) as Todo[];
  const due = mine.filter((c) => todos.get(c.id)).length;
  const contacted = mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)) === myDay()).length;
  const unowned = data.creators.filter((c) => !c.bd_id).length;
  const shown = mine
    .filter((c) => !find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find))
    .filter((c) => !chip || (chip === "todo" ? !!todos.get(c.id) : chip === "wa" ? !!c.whatsapp : chip === "tt" ? !c.whatsapp : tierOf(c.month_gmv, c.joined_on) === chip))
    .sort((a, b) => (chip === "todo" ? order.indexOf(todos.get(a.id)!) - order.indexOf(todos.get(b.id)!) : 0) || (b.tt?.paid ?? -1) - (a.tt?.paid ?? -1));
  const total = mine.reduce((n, c) => n + (c.tt?.paid ?? 0), 0);
  return (
    <>
      <div className="ad-bar">
        <select className="np-input" style={{ width: "auto" }} aria-label="BD" value={bd.id} onChange={(e) => setPicked(e.target.value)}>
          {active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="v2-small"><b>{mine.length}</b> creators, <b>{due}</b> to do today, <b>{num(unowned)}</b> in the pool with no BD</span>
      </div>
      <MyMonth key={bd.id} data={data} bdId={bd.id} />
      <div className="aos-kpis">
        <Kpi label="My creators" value={num(mine.length)} note={tiers.length ? tiers.map(([t, n]) => `${t} ${n}`).join(" · ") : "No tier yet"} />
        <Kpi label="Sales via us" value={rm(total)} note="All time, our campaigns" />
        <Kpi label="Contacted" value={`${mine.filter((c) => c.last_contact_at).length} / ${mine.length}`} note={`${contacted} today`} />
        <Kpi label="WhatsApp saved" value={`${mine.filter((c) => c.whatsapp).length} / ${mine.length}`} />
      </div>
      <SamplesToChase creators={mine} onOpen={onOpen} />
      <div className="ad-bar">
        <Search value={q} onChange={setQ} placeholder="Search username or name" />
      </div>
      <div className="aos-chips">
        {[["", "All"], ["todo", `To do today ${due}`], ...TIERS.map((t) => [t, t]), ["wa", "WhatsApp"], ["tt", "TikTok"]].map(([k, label]) => (
          <button key={k} type="button" data-first={k === "wa" || undefined} aria-pressed={chip === k} className={chip === k ? "on" : ""} onClick={() => setChip(k)}>{label}</button>
        ))}
      </div>
      <section className="v2-card" style={{ padding: "8px 12px" }}>
        <div className="v2-tablewrap">
          <table className="v2-table ad-table">
            <thead><tr><th>Creator</th><th>Tier</th><th>Stage</th><th className="num">Sales via us</th><th className="num">Videos</th><th className="num">Followers</th><th>Contact</th><th>Last contact</th><th>Next step</th></tr></thead>
            <tbody>
              {shown.map((c) => {
                const todo = todos.get(c.id);
                return (
                  <tr key={c.id} className={`click${c.id === at ? " aos-at" : ""}`} ref={c.id === at ? intoView : undefined} onClick={() => onOpen(c.id)}>
                    <td><b>@{c.handle}</b><div className="v2-small">{c.tt?.topShop ?? c.name ?? ""}</div></td>
                    <td>{tierPill(c) ?? "—"}</td>
                    <td className="ad-nowrap">{STAGE_NAME[c.stage]}</td>
                    <td className="num ad-nowrap">{rm(c.tt?.paid)}</td>
                    <td className="num">{num(c.tt?.videos)}</td>
                    <td className="num">{num(c.followers)}</td>
                    <td onClick={(e) => c.whatsapp && e.stopPropagation()}>{c.whatsapp ? <Link className="aos-wa-jump" href={`/admin/affiliate/whatsapp?bd=${bd.id}&chat=${c.id}`}>WhatsApp</Link> : <a className="aos-tt-jump" href={`https://www.tiktok.com/@${encodeURIComponent(c.handle)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>TikTok ↗</a>}</td>
                    <td className="ad-nowrap">{day(c.last_contact_at)}</td>
                    <td><button type="button" className="ad-btn-ghost ad-nowrap">{todo ? TODO[todo].name : "Open"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!shown.length && <p className="v2-muted" style={{ padding: 12 }}>{mine.length ? "No creators match." : "No creators assigned to this BD yet."}</p>}
      </section>
    </>
  );
}
