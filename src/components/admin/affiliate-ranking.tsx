"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { Pill } from "@/components/admin/bits";
import { funnelOf, myDay } from "@/modules/affiliate/rules.ts";
import type { AffiliateData } from "@/modules/affiliate/store.ts";

type Reply = { error?: string };
type Props = { data: AffiliateData; done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };
const got = (v: number) => (v ? v.toLocaleString("en-MY") : "—");

/** The BDs in order of sales or videos this month, with adding and pausing a BD in the same place. */
export function BdRanking({ data, done, post }: Props) {
  const [by, setBy] = useState<"sales" | "videos">("sales");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const month = myDay().slice(0, 7);
  const rows = data.bds.map((b) => {
    const mine = data.creators.filter((c) => c.bd_id === b.id);
    return {
      b, creators: mine.length, posted: funnelOf(mine).posted,
      outreach: mine.filter((c) => c.last_contact_at && myDay(new Date(c.last_contact_at)).startsWith(month)).length,
      videos: mine.reduce((n, c) => n + (c.month?.videos ?? 0), 0),
      sales: Math.round(mine.reduce((n, c) => n + (c.month?.paid ?? 0), 0)),
    };
  }).sort((x, y) => Number(y.b.active) - Number(x.b.active) || y[by] - x[by] || y.creators - x.creators);
  const since = data.creators.map((c) => c.month?.since).filter((d): d is string => !!d).sort()[0];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await done(await post({ action: "bd", name, email }), "BD added")) { setName(""); setEmail(""); }
  };
  return (
    <section className="aos-card v2-stack" style={{ gap: 12 }}>
      <div className="ad-bar">
        <button type="button" className={`ad-btn-ghost${by === "sales" ? " on" : ""}`} aria-pressed={by === "sales"} onClick={() => setBy("sales")}>By sales</button>
        <button type="button" className={`ad-btn-ghost${by === "videos" ? " on" : ""}`} aria-pressed={by === "videos"} onClick={() => setBy("videos")}>By videos</button>
      </div>
      <div className="v2-tablewrap">
        <table className="v2-table ad-table">
          <thead><tr><th>#</th><th>BD</th><th className="num">Sales this month</th><th className="num">Videos this month</th><th className="num">Creators</th><th className="num">Contacted this month</th><th className="num">Posted</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.b.id}>
                <td>{r.b.active && r[by] > 0 ? i + 1 : "—"}</td>
                <td><b>{r.b.name}</b>{r.b.email && <div className="v2-small">{r.b.email}</div>}</td>
                <td className="num">{r.sales ? `RM ${got(r.sales)}` : "—"}</td>
                <td className="num">{got(r.videos)}</td>
                <td className="num">{got(r.creators)}</td>
                <td className="num">{got(r.outreach)}</td>
                <td className="num">{got(r.posted)}</td>
                <td><Pill tone={r.b.active ? "ok" : "mute"}>{r.b.active ? "Active" : "Paused"}</Pill></td>
                <td><button type="button" className="ad-btn-ghost" onClick={async () => void done(await post({ action: "bd-active", bdId: r.b.id, active: !r.b.active }), r.b.active ? "BD paused" : "BD active")}>{r.b.active ? "Pause" : "Activate"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.bds.length && <p className="v2-muted">No BDs yet. Add your first one below.</p>}
      <p className="aos-note">Sales and videos are what each BD&apos;s creators did in our TikTok campaigns{since ? `, recorded since ${since}` : ""}. A paused BD gets no new creators; their current creators stay until you move them.</p>
      <form className="ad-bar" onSubmit={add}>
        <input className="np-input" style={{ flex: "1 1 160px" }} required aria-label="BD name" placeholder="BD name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="np-input" style={{ flex: "1 1 200px" }} type="email" aria-label="BD email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit" className="ad-btn-ghost on"><Icon name="plus" size={15} /> Add BD</button>
      </form>
    </section>
  );
}
