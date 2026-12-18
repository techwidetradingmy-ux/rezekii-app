"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDemo } from "@/components/demo";
import { Search } from "@/components/admin/bits";
import { day } from "@/components/admin/live-lists";
import { cleanTracking, CONTENT_DAYS, COURIERS, fillTemplate, followUp, SAMPLE_GROUPS, templatesOf, TIERS, tierOf, type SampleGroup } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Sample } from "@/modules/affiliate/store.ts";
import { sampleStage, statusLook } from "@/modules/tap/stages.ts";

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
  const load = () =>
    fetch("/api/v2/admin/affiliate?samples=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((d: { samples: Sample[] }) => setRows(d.samples))
      .catch(() => setFailed(true));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows) return <p className="v2-muted">{failed ? "Couldn\u2019t load the samples. Refresh to try again." : "Loading\u2026"}</p>;

  const creator = new Map(data.creators.map((c) => [c.handle, c]));
  const tierFor = (s: Sample) => { const c = creator.get(s.username); return c ? tierOf(c.month_gmv, c.joined_on) : null; };
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const matched = rows.filter((s) =>
    (!bd || creator.get(s.username)?.bd_id === bd) &&
    (!tier || tierFor(s) === tier) &&
    (!find || `${s.username} ${s.nick ?? ""} ${s.product} ${s.shop ?? ""}`.toLowerCase().includes(find)));
  // Waiting for a video: the longest wait first.
  const list = matched.filter((s) => s.group === group).sort((a, b) => (followUp(b)?.days ?? -1) - (followUp(a)?.days ?? -1));
  const due = matched.map((s) => followUp(s)).filter((f) => f !== null);
  const key = (s: Sample) => `${s.username}|${s.product}`;
  const chosen = list.find((s) => key(s) === picked) ?? list[0];
  const change = (fn: () => void) => { fn(); setLimit(PAGE); setPicked(""); };

  const reminder = (s: Sample) => fillTemplate(templatesOf(data.settings.templates).T4, { Nama: s.nick?.trim() || s.username, Produk: s.product });
  const copy = (s: Sample) => navigator.clipboard.writeText(reminder(s)).then(() => toast("Reminder copied")).catch(() => toast("Couldn\u2019t copy the message."));
  const add = async (s: Sample) => void done(await post({ action: "add", creator: { handle: s.username, name: s.nick ?? "" }, bdId: bd || null }), "Added to Affiliates");

  const tell = (s: Sample) => fillTemplate(templatesOf(data.settings.templates).T3, { Nama: s.nick?.trim() || s.username, Produk: s.product, Kurier: s.track?.courier ?? "", Tracking: s.track?.tracking ?? "" });
  const save = async (s: Sample, courier: string, tracking: string) => {
    if (await done(await post({ action: "track", username: s.username, productId: s.productId, courier, tracking }), "Tracking saved")) await load();
  };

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
      {group === "waiting" && (
        <p className="aos-note"><b>{due.filter((f) => f.level === "soon").length}</b> due soon · <b>{due.filter((f) => f.level === "late").length}</b> over {CONTENT_DAYS} days</p>
      )}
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
              <div><b>@{s.username}</b>{tierFor(s) ? ` · Tier ${tierFor(s)}` : ""}<small>{s.product}</small>{s.track?.tracking && <small>{s.track.courier} {s.track.tracking}</small>}</div>
              <DayBadge sample={s} />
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
              ? <Steps sample={chosen} />
              : <p><b>{statusLook(chosen.status)[0]}</b></p>}
            <DayBadge sample={chosen} />
            {sampleStage(chosen.status) >= 2 && <Parcel key={key(chosen)} sample={chosen} save={save} message={tell(chosen)} phone={creator.get(chosen.username)?.whatsapp ?? null} />}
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

/** "Day 11 / 14" on a delivered sample with no video; "+" when it arrived before records began. */
export function DayBadge({ sample }: { sample: Pick<Sample, "group" | "videos" | "lives" | "track"> }) {
  const f = followUp(sample);
  return f && <span className={`aos-day ${f.level}`}>Day {f.days}{sample.track?.seeded ? "+" : ""} / {CONTENT_DAYS}</span>;
}

const STEPS = [["Requested", "requested_on"], ["To ship", "approved_on"], ["Shipped", "shipped_on"], ["Delivered", "delivered_on"], ["Video posted", "posted_on"]] as const;
function Steps({ sample }: { sample: Sample }) {
  const at = sampleStage(sample.status);
  return STEPS.map(([name, field], i) => (
    <div key={name} className={`aos-track${i < at || sample.track?.[field] ? " done" : ""}`}>{name}{sample.track?.[field] && <small>{sample.track.seeded ? "by " : ""}{day(sample.track[field])}</small>}</div>
  ));
}

/** Courier and tracking number, copied by hand from TikTok Partner Center. Nothing is sent from here. */
function Parcel({ sample, save, message, phone }: { sample: Sample; save: (s: Sample, courier: string, tracking: string) => Promise<void>; message: string; phone: string | null }) {
  const { toast } = useDemo();
  const [courier, setCourier] = useState(sample.track?.courier ?? "");
  const [tracking, setTracking] = useState(sample.track?.tracking ?? "");
  const [busy, setBusy] = useState(false);
  const saved = sample.track?.courier && sample.track.tracking;
  const changed = courier !== (sample.track?.courier ?? "") || cleanTracking(tracking) !== (sample.track?.tracking ?? "");
  const page = COURIERS[sample.track?.courier ?? ""];
  const copy = (text: string, done: string) => navigator.clipboard.writeText(text).then(() => toast(done)).catch(() => toast("Couldn\u2019t copy."));
  return (
    <form className="v2-stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setBusy(true); void save(sample, courier, tracking).finally(() => setBusy(false)); }}>
      <label className="v2-small">Courier
        <select className="np-input" value={courier} onChange={(e) => setCourier(e.target.value)}>
          <option value="">Choose…</option>{Object.keys(COURIERS).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label className="v2-small">Tracking number
        <input className="np-input" value={tracking} maxLength={50} onChange={(e) => setTracking(e.target.value)} placeholder="From TikTok Partner Center" />
      </label>
      {changed && <button type="submit" className="ad-btn-ghost on" disabled={busy}>Save tracking</button>}
      {saved && !changed && (
        <div className="ad-bar">
          {phone
            ? <a className="ad-btn-ghost on" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send tracking on WhatsApp</a>
            : <button type="button" className="ad-btn-ghost on" onClick={() => void copy(message, "Message copied")}>Copy tracking message</button>}
          {page && <a className="ad-btn-ghost" href={page} target="_blank" rel="noreferrer" onClick={() => void copy(sample.track?.tracking ?? "", "Tracking number copied")}>Open courier page</a>}
        </div>
      )}
    </form>
  );
}

/** On Today: this BD's delivered samples that are due soon or late. Handled on the Samples page. */
export function SamplesToChase({ creators, onOpen }: { creators: AffiliateData["creators"]; onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<Sample[]>([]);
  useEffect(() => {
    fetch("/api/v2/admin/affiliate?samples=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((d: { samples: Sample[] }) => setRows(d.samples))
      .catch(() => setRows([]));
  }, []);
  const mine = new Map(creators.map((c) => [c.handle, c.id]));
  const chase = rows.filter((s) => mine.has(s.username) && (followUp(s)?.level ?? "ok") !== "ok").sort((a, b) => followUp(b)!.days - followUp(a)!.days);
  if (!chase.length) return null;
  return (
    <section className="aos-card">
      <header><b>Samples To Chase</b><span>{chase.length} with no video</span></header>
      {chase.slice(0, 10).map((s) => (
        <div key={`${s.username}|${s.productId}`} className="aos-row">
          <DayBadge sample={s} />
          <div><b>@{s.username}</b><small>{s.product}</small></div>
          <button type="button" className="ad-btn-ghost" onClick={() => onOpen(mine.get(s.username)!)}>Open</button>
        </div>
      ))}
      <Link className="ad-btn-ghost" href="/admin/affiliate/samples">Open Samples</Link>
    </section>
  );
}
