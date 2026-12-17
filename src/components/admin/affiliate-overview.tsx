"use client";

import { Icon, type IconName } from "@/components/icons";
import { overviewOf, TIERS, type Tier } from "@/modules/affiliate/rules.ts";
import type { AffiliateData } from "@/modules/affiliate/store.ts";

const TIER: Record<Tier, { name: string; color: string }> = {
  S: { name: "Grand", color: "#1b1608" }, A: { name: "Top", color: "#0fae6e" }, B: { name: "Growing", color: "#2f6fe0" }, C: { name: "Starter", color: "#b9c4bf" }, N: { name: "New", color: "#e89a2b" },
};
export const BD_COLOR = ["#0fae6e", "#2f6fe0", "#7c3aed", "#e89a2b", "#d6456b"];
const n = (v: number) => v.toLocaleString("en-MY");
/** Nothing recorded yet reads as a dash, never as a real zero. */
const got = (v: number | null) => (v ? n(v) : "—");

function Card({ label, value, note, icon, dark }: { label: string; value: string; note: string; icon: IconName; dark?: boolean }) {
  return (
    <div className={`aos-kpi ${dark ? "dark" : ""}`}>
      <span className="aos-kpi-icon"><Icon name={icon} size={16} /></span>
      <div className="aos-label">{label}</div>
      <div className="aos-big">{value}</div>
      <div className="aos-note">{note}</div>
    </div>
  );
}

export function AffiliateOverview({ data }: { data: AffiliateData }) {
  const active = data.bds.filter((b) => b.active);
  const o = overviewOf(data.creators, active.map((b) => b.id));
  const f = o.funnel;
  const steps: [string, string, number | null][] = [
    ["Outreached", "Contacts the BD records", f.outreached || null],
    ["Opened Link", "Needs the short link", null],
    ["Replied", "BD marks Replied", f.replied || null],
    ["Requested Sample", "Recorded stage", f.requested || null],
    ["Received Sample", "Needs sample tracking", null],
    ["Posted", "Video or LIVE", f.posted || null],
    ["Made Sales", "Recorded stage", f.sold || null],
  ];
  const lead = active.map((b, i) => ({ b, i, posted: o.bds[i].posted })).sort((x, y) => y.posted - x.posted)[0];
  let at = 0;
  const ring = o.ranked
    ? `conic-gradient(${TIERS.map((t) => { const from = at; at += (o.tiers[t] / o.ranked) * 100; return `${TIER[t].color} ${from}% ${at}%`; }).join(",")})`
    : "#e6ece9";
  return (
    <>
      <div className="aos-kpis">
        <Card dark label="Sales via us" value="—" note="TikTok sales not connected yet" icon="wallet" />
        <Card label="Affiliates" value={n(o.affiliates)} note="Creators in Rezekii" icon="users" />
        <Card label="Sample requests" value={got(f.requested)} note="Recorded in Rezekii" icon="gift" />
        <Card label="Posted" value={got(f.posted)} note="Video or LIVE" icon="video" />
        <Card label="Selling" value={got(f.sold)} note="At least 1 sale" icon="bag" />
      </div>
      <div className="aos-two">
        <section className="aos-card">
          <header><b>Funnel</b><span>% = moved on from the step above</span></header>
          <div className="aos-funnel">
            {steps.map(([name, note, v], i) => {
              const above = i ? steps[i - 1][2] : null;
              const width = 100 - i * 9.5;
              return (
                <div key={name} className="aos-step">
                  <div className="aos-shape"><i className={v ? "on" : ""} style={{ width: `${width}%`, opacity: v ? 1 - (6 - i) * 0.04 : 1 }} /></div>
                  <div><b>{name}</b><small>{note}</small></div>
                  <strong>{got(v)}</strong>
                  <span className="aos-pct">{v && above ? <em>{Math.round((v / above) * 100)}%</em> : null}</span>
                </div>
              );
            })}
          </div>
          <p className="aos-warn">
            <Icon name="alert" size={15} />
            <span>{f.requested ? <><b>Only {n(f.sold)} of {n(f.requested)} made a sale.</b> {n(f.requested - f.posted)} not posted · {n(f.posted - f.sold)} posted with no sale yet.</> : "No sample requests recorded yet. TikTok sample and sales data is not connected."}</span>
          </p>
        </section>
        <div className="aos-col">
          <section className="aos-card">
            <header><b>Leading Now</b><span>All time</span></header>
            <div className="aos-leads">
              <div className="aos-lead sales"><div className="aos-label">Most sales</div><b>—</b><small>Needs TikTok sales</small></div>
              <div className="aos-lead videos">
                <div className="aos-label">Most videos</div>
                {lead?.posted ? <><b><i className="aos-dot" style={{ background: BD_COLOR[lead.i % BD_COLOR.length] }} />{lead.b.name}</b><strong>{n(lead.posted)}</strong><small>creators posted</small></> : <><b>—</b><small>Nobody has posted yet</small></>}
              </div>
            </div>
          </section>
          <section className="aos-card">
            <header><b>Tier Mix</b><span>{n(o.ranked)} ranked</span></header>
            <div className="aos-mix">
              <div className="aos-donut" style={{ background: ring }}><div><b>{n(o.ranked)}</b><small>affiliates</small></div></div>
              <ul>
                {TIERS.map((t) => <li key={t}><span className="aos-shield" style={{ background: TIER[t].color }}>{t}</span>{t} · {TIER[t].name}<b>{got(o.tiers[t])}</b></li>)}
              </ul>
            </div>
            {o.affiliates > o.ranked && <p className="aos-note">{n(o.affiliates - o.ranked)} have no monthly sales figure yet, so no tier.</p>}
          </section>
        </div>
      </div>
      <section className="aos-card">
        <header><b>Targets This Month</b><span>Counting from what is recorded</span></header>
        <div className="aos-targets">
          {active.map((b, i) => (
            <div key={b.id} className="aos-target">
              <div className="aos-target-head"><b><i className="aos-dot" style={{ background: BD_COLOR[i % BD_COLOR.length] }} />{b.name}</b><small>Targets not set</small></div>
              <div className="aos-rings">
                {([["Outreach", "send", n(o.bds[i].outreachThisMonth)], ["Samples", "gift", "—"], ["Videos", "video", "—"], ["Sales", "wallet", "—"]] as const).map(([name, icon, v]) => (
                  <div key={name}><span>{v}</span><small><Icon name={icon} size={12} /> {name}</small></div>
                ))}
              </div>
            </div>
          ))}
          {!active.length && <p className="aos-note">No active BD yet.</p>}
        </div>
      </section>
    </>
  );
}
