"use client";

import { useEffect, useState } from "react";
import { salesTier, splitEvenly, TIERS } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Allocation as Data } from "@/modules/affiliate/store.ts";

type Reply = { error?: string; moved?: number };
type Props = {
  data: AffiliateData; done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply>;
  /** One BD's own list; null is the assign screen with every active BD. */
  bdId: string | null; onBack: () => void; onAssign: () => void; onOpen: (id: string) => void;
};
type Row = { handle: string; shop: string | null; paid: number; id: string | null; owner: string };
const SHOWN = 11;
const rm = (n: number) => `RM ${Math.round(n).toLocaleString("en-MY")}`;
const total = (rows: Row[]) => rows.reduce((n, r) => n + r.paid, 0);

export function Allocation({ data, done, post, bdId, onBack, onAssign, onOpen }: Props) {
  const [campaign, setCampaign] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/v2/admin/affiliate?allocation=1", { cache: "no-store" })
      .then(async (r) => (r.ok ? setCampaign((await r.json()) as Data) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);
  if (failed) return <p className="v2-muted">Couldn&apos;t load. Please try again.</p>;
  if (!campaign) return <p className="v2-muted">Loading…</p>;

  const active = data.bds.filter((b) => b.active);
  const bds = bdId ? data.bds.filter((b) => b.id === bdId) : data.bds.filter((b) => b.active || data.creators.some((c) => c.bd_id === b.id));
  const shop = new Map(campaign.top.map((c) => [c.handle, c.shop]));
  const saved: Row[] = data.creators.filter((c) => c.bd_id).map((c) => ({ handle: c.handle, shop: shop.get(c.handle) ?? null, paid: c.tt?.paid ?? 0, id: c.id, owner: c.bd_id! }));
  const taken = new Set(saved.map((r) => r.handle));
  // The proposal is only for the assign screen, and nothing in it is saved until the manager says so.
  const free = bdId ? [] : campaign.top.filter((c) => !taken.has(c.handle));
  const split = splitEvenly(free, active.map((b) => b.id));
  const proposed: Row[] = free.flatMap((c) => { const owner = moves[c.handle] ?? split.get(c); return owner ? [{ handle: c.handle, shop: c.shop, paid: c.paid, id: null, owner }] : []; });
  const rows = [...saved, ...proposed].sort((a, b) => b.paid - a.paid || a.handle.localeCompare(b.handle));

  const move = async (r: Row, to: string) => {
    if (!r.id) return setMoves({ ...moves, [r.handle]: to });
    const reply = await post({ action: "assign", ids: [r.id], bdId: to === "none" ? null : to });
    await done(reply, `@${r.handle} moved`);
  };
  const save = async () => {
    setBusy(true);
    const reply = await post({ action: "split", owners: proposed.map((r) => ({ handle: r.handle, bdId: r.owner })) });
    if (await done(reply, `${reply.moved ?? 0} creators assigned`)) setMoves({});
    setBusy(false);
  };
  const line = (r: Row) => (
    <li key={r.handle} className="aos-alrow">
      <i className={`aos-badge t${salesTier(r.paid)}`}>{salesTier(r.paid)}</i>
      <div>
        {r.id ? <button type="button" onClick={() => onOpen(r.id!)}>@{r.handle}</button> : <b>@{r.handle}</b>}
        <span>{r.shop ?? "—"}</span>
      </div>
      <em>{rm(r.paid)}</em>
      <select aria-label={`Move @${r.handle}`} value="" onChange={(e) => e.target.value && void move(r, e.target.value)}>
        <option value="">Move</option>
        {active.filter((b) => b.id !== r.owner).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        {r.id && <option value="none">Nobody</option>}
      </select>
    </li>
  );
  const best = rows[0];

  return (
    <div className="v2-stack" style={{ gap: 14 }}>
      <div className="ad-bar">
        <button type="button" className="ad-btn-ghost" onClick={onBack}>← BD Ranking</button>
        {bdId ? <button type="button" className="ad-btn-ghost" onClick={onAssign}>Assign Creators</button> : (
          <>
            <button type="button" className="ad-btn-ghost" disabled={!Object.keys(moves).length} onClick={() => setMoves({})}>Split Again</button>
            <button type="button" className="ad-btn-ghost on" disabled={busy || !proposed.length} onClick={save}>Save Assignments</button>
          </>
        )}
      </div>
      {!bdId && (
        <p className="aos-note">
          {proposed.length ? `Not saved yet: ${proposed.length} creators with RM 1K or more in sales via our campaigns, sorted by sales and shared out evenly.` : "Every creator with RM 1K or more in sales via our campaigns has a BD."}
        </p>
      )}
      <div className={bdId ? "v2-stack" : "aos-alcols"}>
        {bds.map((b) => {
          const mine = rows.filter((r) => r.owner === b.id);
          const head = bdId ? mine : mine.slice(0, SHOWN), rest = bdId ? [] : mine.slice(SHOWN);
          return (
            <section key={b.id} className="aos-card">
              <header><b>{b.name}</b><span>{b.active ? "" : "Paused"}</span></header>
              <div className="aos-alstats">
                <div><span>Creators</span><strong>{mine.length}</strong></div>
                <div><span>Sales Via Us</span><strong>{rm(total(mine))}</strong></div>
              </div>
              <p className="aos-note">{(["S", "A", "B"] as const).map((t) => `${mine.filter((r) => salesTier(r.paid) === t).length} Tier ${t}`).join(" · ")}</p>
              <div className="aos-alhead"><span>Tier</span><span>Creator</span><span>Sales</span><span>Move</span></div>
              <ul className="aos-allist">
                {head.map(line)}
                {!mine.length && [0, 1, 2].map((i) => <li key={i} className="aos-alrow aos-blank"><i className="aos-badge">—</i><div><b>—</b><span>—</span></div><em>—</em><select disabled aria-label="Move"><option>Move</option></select></li>)}
              </ul>
              {rest.length > 0 && (
                <details>
                  <summary>+ {rest.length} more creators · {rm(total(rest))}</summary>
                  <ul className="aos-allist">{rest.map(line)}</ul>
                </details>
              )}
            </section>
          );
        })}
      </div>
      {bdId && !rows.some((r) => r.owner === bdId) && <p className="v2-muted">Use Assign Creators to give this BD their creators.</p>}
      <p className="aos-note">Tier badges here use all-time sales via our campaigns (S RM 100K+, A RM 10K, B RM 1K).</p>
      {!bdId && (
        <div className="aos-three">
          <section className="aos-card"><header><b>Creator Pool · {campaign.pool.toLocaleString("en-MY")}</b></header><p className="aos-note">Under RM 1K in sales, or posted with no sale yet.</p></section>
          <section className="aos-card"><header><b>Not Started · {campaign.notStarted.toLocaleString("en-MY")}</b></header><p className="aos-note">In our campaigns but no video, LIVE or sale yet. No BD for now.</p></section>
          <section className="aos-card"><header><b>Check Before Saving</b></header><p className="aos-note">{best ? `@${best.handle} alone is ${rm(best.paid)}, so that BD's total is higher. ` : ""}Accounts run by the same person should go to one BD.</p></section>
        </div>
      )}
    </div>
  );
}
