"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Pill } from "@/components/admin/bits";
import { Allocation } from "@/components/admin/affiliate-allocation";
import { TargetsCard } from "@/components/admin/affiliate-targets";
import { funnelOf, myDay, reached, tierOf, TIERS } from "@/modules/affiliate/rules.ts";
import type { AffiliateData } from "@/modules/affiliate/store.ts";

type Reply = { error?: string };
type Props = { data: AffiliateData; done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };
/** A BD's list, or the assign screen, opens on this same page and is kept in the address. */
const go = (query: string) => { window.history.pushState(null, "", `${window.location.pathname}${query}`); window.scrollTo({ top: 0 }); };
const got = (v: number) => (v ? v.toLocaleString("en-MY") : "—");
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `${(v / 1e3).toFixed(1)}K` : Math.round(v).toLocaleString("en-MY"));
const COLOURS = ["#00a862", "#2563eb", "#7c3aed", "#d97706", "#0891b2", "#db2777"];
type Entry = { id: string; name: string; colour: string; value: number };
/** The three AI BDs keep their own colour and icon whatever order they are listed in. */
const AGENTS = [
  { match: /claude/i, colour: "#f97316", light: "#ffc48a", dark: "#9a3b06", icon: (
    <svg viewBox="0 0 40 40"><path fill="#fff" d="M32 8c-10 .5-18 7-20 17l-3 8c-.4 1 .6 1.8 1.5 1.2l4.5-4.2c10 .5 17-8 17-22z" /><path fill="none" stroke="var(--c)" strokeWidth="1.8" strokeLinecap="round" d="M13 30c3-8 8-13 14-16M19 21l5 1M17 25l5 .5" /></svg>
  ) },
  { match: /codex/i, colour: "#7c3aed", light: "#c4a5ff", dark: "#3b1285", icon: (
    <svg viewBox="0 0 40 40" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 12l9 8-9 8" /><path d="M22 29h10" /><circle cx="29" cy="12" r="2.2" fill="#fff" stroke="none" opacity=".75" /></svg>
  ) },
  { match: /^ai\b/i, colour: "#00a862", light: "#5ff0b0", dark: "#05603f", icon: (
    <svg viewBox="0 0 40 40" fill="#fff"><path d="M18 7c1.3 7.6 4.4 10.7 12 12-7.6 1.3-10.7 4.4-12 12-1.3-7.6-4.4-10.7-12-12 7.6-1.3 10.7-4.4 12-12z" /><path opacity=".85" d="M30.5 5c.5 3 1.7 4.2 4.7 4.7-3 .5-4.2 1.7-4.7 4.7-.5-3-1.7-4.2-4.7-4.7 3-.5 4.2-1.7 4.7-4.7z" /><circle cx="31" cy="30" r="2" opacity=".7" /></svg>
  ) },
];
const agentOf = (name: string) => AGENTS.find((a) => a.match.test(name.trim()));

/** The first three on steps: second, first, third. The rest are listed underneath. A zero keeps its column but takes no place. */
function Podium({ title, note, list, money }: { title: string; note: string; list: Entry[]; money?: boolean }) {
  const ranked = [...list].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const show = (v: number) => (v ? `${money ? "RM " : ""}${short(v)}` : "—");
  const steps = [1, 0, 2].filter((i) => ranked[i]);
  return (
    <section className="aos-card">
      <header><b>{title}</b><span>{note}</span></header>
      <div className="aos-podium">
        {steps.map((i) => {
          const r = ranked[i];
          const place = r.value ? i + 1 : 0;
          const agent = agentOf(r.name);
          return (
            <div key={r.id} className="aos-step" style={{ ["--c" as string]: r.colour }}>
              <span className="aos-crown" aria-hidden="true">{place === 1 ? "👑" : ""}</span>
              <strong>{show(r.value)}</strong>
              <span className="aos-who"><i />{r.name}</span>
              <div className={`aos-block p${i + 1}`}>
                {agent ? (
                  <span className="aos-agent" style={{ ["--a" as string]: agent.light, ["--d" as string]: agent.dark }} aria-hidden="true">{agent.icon}{place ? <b>{place}</b> : null}</span>
                ) : <em>{place || "—"}</em>}
              </div>
            </div>
          );
        })}
      </div>
      {ranked.slice(3).map((r, i) => <div key={r.id} className="aos-rest"><span>{i + 4}. {r.name}</span><b>{show(r.value)}</b></div>)}
    </section>
  );
}

/** The BD ranking: podiums for sales and videos, sample to sale and tier mix, then adding and pausing a BD. */
export function BdRanking({ data, done, post, onOpen }: Props & { onOpen: (id: string) => void }) {
  const query = useSearchParams();
  const bdId = query.get("bd"), assigning = query.has("assign");
  const [period, setPeriod] = useState<"month" | "all">("all");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const month = myDay().slice(0, 7);
  // A paused BD with no creators has been cancelled: it is not shown.
  const rows = data.bds.filter((b) => b.active || data.creators.some((c) => c.bd_id === b.id)).map((b, i) => {
    const mine = data.creators.filter((c) => c.bd_id === b.id);
    return {
      b, id: b.id, name: b.name, colour: agentOf(b.name)?.colour ?? COLOURS[i % COLOURS.length],
      creators: mine.length, posted: funnelOf(mine).posted,
      sold: reached(mine, month).sales, goal: Number(data.targets.find((t) => t.bd_id === b.id && t.month === month)?.sales ?? 0),
      outreach: mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)).startsWith(month)).length,
      videos: mine.reduce((n, c) => n + ((period === "all" ? c.tt?.videos : c.month?.videos) ?? 0), 0),
      sales: Math.round(mine.reduce((n, c) => n + ((period === "all" ? c.tt?.paid : c.month?.paid) ?? 0), 0)),
      funnel: [
        mine.filter((c) => c.tt && c.tt.samplesDone + c.tt.samplesWaiting > 0).length,
        mine.filter((c) => c.tt && c.tt.videos + c.tt.lives > 0).length,
        mine.filter((c) => c.tt && c.tt.paid > 0).length,
      ],
      tiers: TIERS.map((t) => mine.filter((c) => tierOf(c.month_gmv, c.joined_on) === t).length),
    };
  });
  // Every BD keeps their columns, with or without numbers yet.
  const most = Math.max(1, ...rows.flatMap((r) => r.funnel));
  const since = data.creators.map((c) => c.month?.since).filter((d): d is string => !!d).sort()[0];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await done(await post({ action: "bd", name, email }), "BD added")) { setName(""); setEmail(""); }
  };
  const when = period === "all" ? "All time" : "This month";
  if (bdId || assigning) return <Allocation key={bdId ?? "assign"} data={data} done={done} post={post} bdId={bdId} onBack={() => go("")} onAssign={() => go("?assign=1")} onOpen={onOpen} />;
  return (
    <div className="v2-stack" style={{ gap: 14 }}>
      <div className="ad-bar">
        <button type="button" className={`ad-btn-ghost${period === "month" ? " on" : ""}`} aria-pressed={period === "month"} onClick={() => setPeriod("month")}>This Month</button>
        <button type="button" className={`ad-btn-ghost${period === "all" ? " on" : ""}`} aria-pressed={period === "all"} onClick={() => setPeriod("all")}>All Time</button>
        <button type="button" className="ad-btn-ghost on" onClick={() => go("?assign=1")}>Assign Creators</button>
        <span className="aos-note">{period === "month" && since ? `Recorded since ${since}` : "Sales and videos in our TikTok campaigns"}</span>
      </div>
      {!rows.length ? <p className="v2-muted">No BDs yet. Add your first one below.</p> : (
        <>
          <div className="aos-two">
            <Podium title="Sales Via Us" note={when} money list={rows.map((r) => ({ id: r.id, name: r.name, colour: r.colour, value: r.sales }))} />
            <Podium title="Videos" note={when} list={rows.map((r) => ({ id: r.id, name: r.name, colour: r.colour, value: r.videos }))} />
          </div>
          <div className="aos-two">
            <section className="aos-card">
              <header><b>Sample To Sale, By BD</b><span>Got sample · Posted · Made sales</span></header>
              <div className="aos-groups">
                {rows.map((r) => (
                  <div key={r.id}>
                    <div className="aos-bars">{r.funnel.map((n, i) => <span key={i} title={["Got sample", "Posted", "Made sales"][i]}><b>{n}</b><i className={n ? `s${i}` : "empty"} style={{ height: n ? `${(n / most) * 100}px` : "100px" }} /></span>)}</div>
                    <span className="aos-who" style={{ ["--c" as string]: r.colour }}><i />{r.name}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="aos-card">
              <header><b>Tier Mix, By BD</b><span>By monthly sales</span></header>
              {rows.map((r) => (
                <div key={r.id} className="aos-mix">
                  <span className="aos-who" style={{ ["--c" as string]: r.colour }}><i />{r.name}</span>
                  <div>
                    <div className="aos-mixbar">{TIERS.map((t, i) => (r.tiers[i] ? <i key={t} className={`t${t}`} style={{ flex: r.tiers[i] }} /> : null))}</div>
                    <div className="aos-mixkey">{TIERS.map((t, i) => <span key={t}><i className={`t${t}`} />{t} {r.tiers[i]}</span>)}</div>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
      {!!rows.length && <TargetsCard data={data} done={done} post={post} bds={rows.filter((r) => r.b.active).map((r) => r.b)} />}
      <section className="aos-card v2-stack" style={{ gap: 12 }}>
        <header><b>BD Team</b><span>Tap a name to see their creators</span></header>
        <div className="v2-tablewrap">
          <table className="v2-table ad-table">
            <thead><tr><th>BD</th><th className="num">Creators</th><th className="num">Contacted this month</th><th className="num">Posted</th><th className="num">Sales target</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><button type="button" className="aos-bdlink" onClick={() => go(`?bd=${r.id}`)}>{r.b.name}</button>{r.b.email && <div className="v2-small">{r.b.email}</div>}</td>
                  <td className="num">{got(r.creators)}</td>
                  <td className="num">{got(r.outreach)}</td>
                  <td className="num">{got(r.posted)}</td>
                  <td className="num">{r.goal ? `${Math.floor((r.sold / r.goal) * 100)}%` : "—"}</td>
                  <td><Pill tone={r.b.active ? "ok" : "mute"}>{r.b.active ? "Active" : "Paused"}</Pill></td>
                  <td><button type="button" className="ad-btn-ghost" onClick={async () => void done(await post({ action: "bd-active", bdId: r.b.id, active: !r.b.active }), r.b.active ? "BD paused" : "BD active")}>{r.b.active ? "Pause" : "Activate"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aos-note">A paused BD gets no new creators; their current creators stay until you move them.</p>
        <form className="ad-bar" onSubmit={add}>
          <input className="np-input" style={{ flex: "1 1 160px" }} required aria-label="BD name" placeholder="BD name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="np-input" style={{ flex: "1 1 200px" }} type="email" aria-label="BD email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className="ad-btn-ghost on"><Icon name="plus" size={15} /> Add BD</button>
        </form>
      </section>
    </div>
  );
}
