"use client";

import { useEffect, useState } from "react";
import { useDemo } from "@/components/demo";
import { Search } from "@/components/admin/bits";
import { day } from "@/components/admin/live-lists";
import { fillTemplate, SAMPLE_GROUPS, templatesOf, TIERS, tierOf, type SampleGroup } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Sample } from "@/modules/affiliate/store.ts";
import { SAMPLE_STEPS, sampleStage, statusLook } from "@/modules/tap/stages.ts";

const APPROVE = "https://partner.tiktokshop.com/affiliate-campaign/sample-requests?market=6&tab=to_review";
const GROUP: Record<SampleGroup, { name: string; tone: string; help: string }> = {
  pending: { name: "Pending approval", tone: "amber", help: "Approve or reject in TikTok Partner Center. Rezekii does not approve for you." },
  shipping: { name: "Approved / Shipping", tone: "dark", help: "Waiting for the seller to ship, or on the way. Tracking is in Partner Center." },
  waiting: { name: "Waiting for video", tone: "purple", help: "The sample arrived and there is no post yet. Send a reminder." },
  completed: { name: "Completed", tone: "green", help: "TikTok says the post requirement is met. Check the sales before sending another." },
  overdue: { name: "Overdue", tone: "red", help: "TikTok cancelled it as overdue. Follow up before sending this creator another sample." },
};
const rm = (n: number) => `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`;
const PAGE = 100;

type Reply = { error?: string };
type Act = { done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };

/** Every sample in our campaigns by step, with what the BD can do about each. */
export function Samples({ data, done, post, onOpen }: Act & { data: AffiliateData; onOpen: (id: string) => void }) {
  const { toast } = useDemo();
  const [rows, setRows] = useState<Sample[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<SampleGroup>("pending");
  const [bd, setBd] = useState("");
  const [tier, setTier] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState("");
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    fetch("/api/v2/admin/affiliate?samples=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((d: { samples: Sample[] }) => setRows(d.samples))
      .catch(() => setFailed(true));
  }, []);
  if (!rows) return <p className="v2-muted">{failed ? "Couldn\u2019t load the samples. Refresh to try again." : "Loading\u2026"}</p>;

  const creator = new Map(data.creators.map((c) => [c.handle, c]));
  const tierFor = (s: Sample) => { const c = creator.get(s.username); return c ? tierOf(c.month_gmv, c.joined_on) : null; };
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const matched = rows.filter((s) =>
    (!bd || creator.get(s.username)?.bd_id === bd) &&
    (!tier || tierFor(s) === tier) &&
    (!find || `${s.username} ${s.nick ?? ""} ${s.product} ${s.shop ?? ""}`.toLowerCase().includes(find)));
  const list = matched.filter((s) => s.group === group);
  const key = (s: Sample) => `${s.username}|${s.product}`;
  const chosen = list.find((s) => key(s) === picked) ?? list[0];
  const change = (fn: () => void) => { fn(); setLimit(PAGE); setPicked(""); };

  const reminder = (s: Sample) => fillTemplate(templatesOf(data.settings.templates).T4, { Nama: s.nick?.trim() || s.username, Produk: s.product });
  const copy = (s: Sample) => navigator.clipboard.writeText(reminder(s)).then(() => toast("Reminder copied")).catch(() => toast("Couldn\u2019t copy the message."));
  const add = async (s: Sample) => void done(await post({ action: "add", creator: { handle: s.username, name: s.nick ?? "" }, bdId: bd || null }), "Added to Affiliates");

  const next = (s: Sample) => {
    const c = creator.get(s.username);
    if (s.group === "pending" || s.group === "shipping") return <a className="ad-btn-ghost on" href={APPROVE} target="_blank" rel="noreferrer">{s.group === "pending" ? "Approve in TikTok" : "Check in TikTok"}</a>;
    if (s.group === "completed") return c ? <button type="button" className="ad-btn-ghost on" onClick={() => onOpen(c.id)}>Open creator</button> : <button type="button" className="ad-btn-ghost on" onClick={() => void add(s)}>Add to Affiliates</button>;
    return c?.whatsapp
      ? <a className="ad-btn-ghost on" href={`https://wa.me/${c.whatsapp}?text=${encodeURIComponent(reminder(s))}`} target="_blank" rel="noreferrer">WhatsApp reminder</a>
      : <button type="button" className="ad-btn-ghost on" onClick={() => void copy(s)}>Copy reminder</button>;
  };

  return (
    <>
      <div className="aos-sflow">
        {SAMPLE_GROUPS.map((g) => {
          const of = matched.filter((s) => s.group === g);
          return (
            <button key={g} type="button" aria-pressed={g === group} className={`aos-tone ${GROUP[g].tone}${g === group ? " on" : ""}`} onClick={() => change(() => setGroup(g))}>
              <b>{of.length.toLocaleString("en-MY")}</b><strong>{GROUP[g].name}</strong><small>{new Set(of.map((s) => s.username)).size} creators</small>
            </button>
          );
        })}
      </div>
      <div className="aos-filters">
        <label className={`aos-filter${bd ? " on" : ""}`}>BD
          <select value={bd} onChange={(e) => change(() => setBd(e.target.value))}>
            <option value="">All creators</option>{data.bds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className={`aos-filter${tier ? " on" : ""}`}>Tier
          <select value={tier} onChange={(e) => change(() => setTier(e.target.value))}>
            <option value="">All</option>{TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <Search value={q} onChange={(v) => change(() => setQ(v))} placeholder="Search creator, product or shop" />
      </div>
      <div className="aos-samples">
        <section className="aos-card">
          <header><b>{GROUP[group].name}</b><span>{list.length} samples</span></header>
          <p className="aos-note">{GROUP[group].help}</p>
          {list.slice(0, limit).map((s) => (
            <div key={key(s)} className="aos-row">
              {s.image ? <img className="aos-pic" src={s.image} alt="" loading="lazy" /> : <span className="aos-pic" />}
              <div><b>@{s.username}</b>{tierFor(s) ? ` · Tier ${tierFor(s)}` : ""}<small>{s.product}</small></div>
              <button type="button" className="ad-btn-ghost" onClick={() => setPicked(key(s))}>View</button>
              {next(s)}
            </div>
          ))}
          {!list.length && <p className="v2-muted">No samples at this step{bd || tier || find ? " for these filters" : " right now"}.</p>}
          {list.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit})</button>}
        </section>
        {chosen && (
          <section className="aos-card">
            <header><b>@{chosen.username}</b></header>
            <p>{chosen.product}</p>
            {chosen.shop && <p className="aos-note">{chosen.shop}</p>}
            {sampleStage(chosen.status) > 0
              ? SAMPLE_STEPS.map((step, i) => <div key={step} className={`aos-track${i < sampleStage(chosen.status) ? " done" : ""}`}>{step}</div>)
              : <p><b>{statusLook(chosen.status)[0]}</b></p>}
            <dl className="ad-kv">
              <div><dt>Sales</dt><dd>{rm(chosen.paid)}</dd></div>
              <div><dt>Videos / LIVEs</dt><dd>{chosen.videos} / {chosen.lives}</dd></div>
              <div><dt>BD</dt><dd>{data.bds.find((b) => b.id === creator.get(chosen.username)?.bd_id)?.name ?? "Nobody"}</dd></div>
              <div><dt>TikTok data as of</dt><dd>{day(chosen.asOf)}</dd></div>
            </dl>
            <div className="ad-bar">
              {creator.get(chosen.username)
                ? <button type="button" className="ad-btn-ghost" onClick={() => onOpen(creator.get(chosen.username)!.id)}>Open creator</button>
                : <button type="button" className="ad-btn-ghost" onClick={() => void add(chosen)}>Add to Affiliates</button>}
              <a className="ad-btn-ghost" href={`https://www.tiktok.com/@${chosen.username}`} target="_blank" rel="noreferrer">Open TikTok</a>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
