"use client";

import { Icon } from "@/components/icons";
import { funnelOf, overviewOf, TIER_PLAY, TIERS, tierOf, type Tier } from "@/modules/affiliate/rules.ts";
import type { AffiliateData } from "@/modules/affiliate/store.ts";

export const TIER_NAME: Record<Tier, [string, string]> = {
  S: ["Grand", "RM 100K and up a month"], A: ["Top", "RM 10K to 100K"], B: ["Growing", "RM 1K to 10K"], C: ["Starter", "Under RM 1K"], N: ["New", "First 45 days"],
};
const n = (v: number) => v.toLocaleString("en-MY");
/** Nothing recorded yet reads as a dash, never as a real zero. */
const got = (v: number | null) => (v ? n(v) : "—");

export function Tone({ tone, tag, value, note }: { tone: "green" | "purple" | "amber" | "red" | "dark"; tag: string; value: string; note: string }) {
  return (
    <div className={`aos-tone ${tone}`}>
      <span className="aos-tag">{tag}</span>
      <strong>{value}</strong>
      {note}
    </div>
  );
}

export function Ring({ value, label }: { value: string; label: string }) {
  return <div><div className={`aos-ring ${value === "—" ? "" : "on"}`}>{value}</div><small>{label}</small></div>;
}

export function AffiliateOverview({ data }: { data: AffiliateData }) {
  const active = data.bds.filter((b) => b.active);
  const o = overviewOf(data.creators, active.map((b) => b.id));
  const f = o.funnel;
  const steps: [string, string, number | null][] = [
    ["Outreached", "Contacts the BD records", f.outreached || null],
    ["Opened link", "Needs the short link", null],
    ["Replied", "BD marks Replied", f.replied || null],
    ["Requested sample", "Recorded stage", f.requested || null],
    ["Received", "Needs sample tracking", null],
    ["Posted", "Video or LIVE", f.posted || null],
    ["Made sales", "Recorded stage", f.sold || null],
  ];
  const top = Math.max(1, ...steps.map(([, , v]) => v ?? 0));
  const lead = active.map((b, i) => ({ b, posted: o.bds[i].posted })).sort((x, y) => y.posted - x.posted)[0];
  return (
    <>
      <section className="aos-banner">
        <span className="aos-tag">Sales via us</span>
        <strong>—</strong>
        TikTok sales are not connected yet{f.sold ? ` · ${n(f.sold)} affiliates marked with a sale` : ""}
      </section>
      <div className="aos-grid4">
        <Tone tone="green" tag="Affiliates" value={n(o.affiliates)} note="Creators in Rezekii" />
        <Tone tone="purple" tag="Sample requests" value={got(f.requested)} note="Recorded in Rezekii" />
        <Tone tone="amber" tag="Posted" value={got(f.posted)} note="Video or LIVE" />
        <Tone tone="red" tag="Stuck" value={got(f.requested - f.posted)} note="Asked for a sample, no video yet" />
      </div>
      <div className="aos-two">
        <section className="aos-card">
          <header><b>Where Creators Drop Off</b><span>% = moved on from the step above</span></header>
          {steps.map(([name, note, v], i) => {
            const above = i ? steps[i - 1][2] : null;
            return (
              <div key={name} className="aos-fun">
                <div><b>{name}</b><small>{note}</small></div>
                <div className="aos-bar"><i style={{ width: `${((v ?? 0) / top) * 100}%` }} /></div>
                <strong>{got(v)}</strong>
                <span className="aos-pct">{v && above ? <em>{Math.round((v / above) * 100)}%</em> : null}</span>
              </div>
            );
          })}
          <p className="aos-warn">
            <Icon name="alert" size={15} />
            <span>{f.requested ? <><b>Only {n(f.sold)} of {n(f.requested)} made a sale.</b> {n(f.requested - f.posted)} not posted · {n(f.posted - f.sold)} posted with no sale yet.</> : "No sample requests recorded yet. TikTok sample and sales data is not connected."}</span>
          </p>
        </section>
        <div className="aos-col">
          <section className="aos-card">
            <header><b>Leading Now</b><span>All time</span></header>
            <div className="aos-row"><span className="aos-av">🏆</span><div><b>—</b><small>Most sales: needs TikTok sales</small></div></div>
            <div className="aos-row">
              <span className="aos-av">🎬</span>
              <div><b>{lead?.posted ? lead.b.name : "—"}</b><small>{lead?.posted ? "Most creators posted" : "Nobody has posted yet"}</small></div>
              {lead?.posted ? <b>{n(lead.posted)}</b> : null}
            </div>
          </section>
        </div>
      </div>
      <section className="aos-card">
        <header><b>By Tier</b><span>{n(o.ranked)} ranked</span></header>
        <div className="v2-tablewrap">
          <table className="v2-table ad-table">
            <thead><tr><th>Tier</th><th className="num">Creators</th><th className="num">Contacted</th><th className="num">Replied</th><th className="num">Posted</th><th className="num">Sales via us, this month</th><th>What to watch</th></tr></thead>
            <tbody>
              {TIERS.map((t) => {
                const mine = data.creators.filter((c) => tierOf(c.month_gmv, c.joined_on) === t);
                const step = funnelOf(mine);
                const paid = Math.round(mine.reduce((sum, c) => sum + (c.month?.paid ?? 0), 0));
                return (
                  <tr key={t}>
                    <td><b>{t} · {TIER_NAME[t][0]}</b><div className="v2-small">{TIER_NAME[t][1]}</div></td>
                    <td className="num">{got(mine.length)}</td>
                    <td className="num">{got(step.outreached)}</td>
                    <td className="num">{got(step.replied)}</td>
                    <td className="num">{got(step.posted)}</td>
                    <td className="num">{paid ? `RM ${n(paid)}` : "—"}</td>
                    <td>{TIER_PLAY[t].watch}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {o.affiliates > o.ranked && <p className="aos-note">{n(o.affiliates - o.ranked)} have no monthly sales figure yet, so no tier.</p>}
      </section>
      <section className="aos-card">
        <header><b>Targets This Month</b><span>Targets not set yet</span></header>
        <div className="aos-targets">
          {active.map((b, i) => (
            <div key={b.id}>
              <div className="aos-target-head"><b>{b.name}</b></div>
              <div className="aos-rings">
                <Ring label="Outreach" value={got(o.bds[i].outreachThisMonth)} />
                <Ring label="Samples" value="—" />
                <Ring label="Videos" value="—" />
                <Ring label="Sales" value="—" />
              </div>
            </div>
          ))}
          {!active.length && <p className="aos-note">No active BD yet.</p>}
        </div>
      </section>
    </>
  );
}
