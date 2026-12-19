"use client";

import { useState } from "react";
import { addMonths, myDay, reached, TARGET_KEYS, TARGET_NAME, type TargetKey } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Bd } from "@/modules/affiliate/store.ts";

type Reply = { error?: string };
type Props = { data: AffiliateData; done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };
type Typed = Record<string, Partial<Record<TargetKey, string>>>;
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const num = (v: number) => v.toLocaleString("en-MY");

const saved = (data: AffiliateData, month: string): Typed =>
  Object.fromEntries(data.targets.filter((t) => t.month === month).map((t) => [t.bd_id, Object.fromEntries(TARGET_KEYS.map((k) => [k, t[k] === null ? "" : String(Number(t[k]))]))]));

/** One month's targets for every BD, typed by the manager. An empty box is no target. */
export function TargetsCard({ data, done, post, bds }: Props & { bds: Bd[] }) {
  const [month, setMonth] = useState(myDay().slice(0, 7));
  const [edit, setEdit] = useState<Typed | null>(null);
  const [busy, setBusy] = useState(false);
  const values = edit ?? saved(data, month);
  const turn = (n: number) => { setMonth(addMonths(month, n)); setEdit(null); };
  const last = saved(data, addMonths(month, -1));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const rows = bds.map((b) => ({ bdId: b.id, ...values[b.id] }));
    if (await done(await post({ action: "targets", month, rows }), "Targets saved")) setEdit(null);
    setBusy(false);
  };
  return (
    <form className="aos-card v2-stack" style={{ gap: 12 }} onSubmit={save}>
      <header style={{ marginBottom: 0 }}><b>Monthly Targets</b><span>An empty box is no target</span></header>
      <div className="ad-bar">
        <button type="button" className="ad-btn-ghost" aria-label="Previous month" onClick={() => turn(-1)}>‹</button>
        <b>{monthName(month)}</b>
        <button type="button" className="ad-btn-ghost" aria-label="Next month" onClick={() => turn(1)}>›</button>
        <button type="button" className="ad-btn-ghost" disabled={!Object.keys(last).length} onClick={() => setEdit(last)}>Copy last month</button>
      </div>
      <div className="v2-tablewrap">
        <table className="v2-table ad-table">
          <thead><tr><th>BD</th>{TARGET_KEYS.map((k) => <th key={k}>{TARGET_NAME[k]}</th>)}</tr></thead>
          <tbody>
            {bds.map((b) => (
              <tr key={b.id}>
                <td><b>{b.name}</b></td>
                {TARGET_KEYS.map((k) => (
                  <td key={k}><input className="np-input" style={{ width: "100%", minWidth: 80 }} inputMode="decimal" aria-label={`${b.name} ${TARGET_NAME[k]}`} placeholder="—" value={values[b.id]?.[k] ?? ""} onChange={(e) => setEdit({ ...values, [b.id]: { ...values[b.id], [k]: e.target.value } })} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div><button type="submit" className="ad-btn-ghost on" disabled={busy || !edit}>Save targets</button></div>
    </form>
  );
}

/** This month against its targets, at the top of a BD's My Creators page. Real records only. */
export function MyMonth({ data, bdId }: { data: AffiliateData; bdId: string }) {
  const today = myDay(), month = today.slice(0, 7);
  const target = data.targets.find((t) => t.bd_id === bdId && t.month === month);
  const have = reached(data.creators.filter((c) => c.bd_id === bdId), month);
  const goal = target?.sales ? Number(target.sales) : null;
  const left = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate() - Number(today.slice(8)) + 1;
  return (
    <>
      <div className="aos-banner">
        <span className="aos-tag">Sales, {monthName(month)}</span>
        <strong>RM {num(have.sales)}{goal ? ` / RM ${num(goal)}` : ""}</strong>
        {goal ? `${Math.floor((have.sales / goal) * 100)}% · ${have.sales < goal ? `RM ${num(Math.ceil(goal - have.sales))} to go` : "target reached"} · ` : "No sales target · "}
        {left} {left === 1 ? "day" : "days"} left
      </div>
      <section className="aos-card">
        <header><b>This Month</b><span>Samples are counted from 19 December 2026, when records began</span></header>
        {TARGET_KEYS.filter((k) => k !== "sales").map((k) => {
          const to = target?.[k] ?? null;
          return (
            <div key={k} className="aos-fun">
              <b>{TARGET_NAME[k]}</b>
              <div className="aos-bar">{to ? <i style={{ width: `${Math.min(100, (have[k] / to) * 100)}%` }} /> : null}</div>
              <strong>{num(have[k])}</strong>
              <span className="aos-note">{to ? `/ ${num(to)}` : "—"}</span>
            </div>
          );
        })}
      </section>
    </>
  );
}
