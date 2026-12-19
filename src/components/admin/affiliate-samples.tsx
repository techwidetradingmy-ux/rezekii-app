"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
  // On a narrow screen the panel sits under the list, so bring it into view.
  const pick = (k: string) => {
    setPicked(k);
    if (window.matchMedia("(max-width: 900px)").matches) requestAnimationFrame(() => document.querySelector(".aos-parcel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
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
            <div key={key(s)} className={`aos-row aos-pickrow${chosen === s ? " on" : ""}`}>
              <button type="button" className="aos-pick" aria-pressed={chosen === s} onClick={() => pick(key(s))}>
                {s.image ? <img className="aos-pic" src={s.image} alt="" loading="lazy" /> : <span className="aos-pic" />}
                <span><b>@{s.username}</b>{tierFor(s) ? ` · Tier ${tierFor(s)}` : ""}<small>{s.product}</small>{s.track?.tracking && <small>{s.track.courier} {s.track.tracking}</small>}</span>
                <DayBadge sample={s} />
              </button>
              {next(s)}
            </div>
          ))}
          {!list.length && <p className="v2-muted">No samples at this step{bd || tier || find ? " for these filters" : " right now"}.</p>}
          {list.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit})</button>}
        </section>
        {chosen && (
          <SamplePanel key={key(chosen)} sample={chosen} save={save} message={tell(chosen)} phone={creator.get(chosen.username)?.whatsapp ?? null}>
            {creator.get(chosen.username)
              ? <button type="button" className="ad-btn-ghost" onClick={() => onOpen(creator.get(chosen.username)!.id)}>Profile</button>
              : <button type="button" className="ad-btn-ghost" onClick={() => void add(chosen)}>Add</button>}
          </SamplePanel>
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

const STEPS = [
  ["Requested", "requested_on", "M9 4h6v3H9zM9 5H6v15h12V5h-3M9 12h6M9 16h4"],
  ["Approved", "approved_on", "M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10"],
  ["Shipped", "shipped_on", "M3 6h11v10H3zM14 9h4l3 4v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  ["Delivered", "delivered_on", "M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6"],
  ["Video posted", "posted_on", "M3 6h13v12H3zM16 10l5-3v10l-5-3"],
] as const;
/** What each stage is waiting for, by TikTok's five steps. */
const NOW = ["Waiting for approval", "Waiting for the seller to ship", "On the way to the creator", "Delivered \u00b7 waiting for video", "Video posted"];
const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);

/** The right side: where the picked sample is, and its parcel. */
export function SamplePanel({ sample, save, message, phone, children }: ParcelProps & { children?: React.ReactNode }) {
  const at = sampleStage(sample.status);
  const posts = sample.videos + sample.lives;
  return (
    <section className="aos-card aos-parcel">
      <div className="aos-parcel-head">
        {sample.image ? <img className="aos-pic" src={sample.image} alt="" /> : <span className="aos-pic" />}
        <div><b>@{sample.username}</b><small>{sample.product}</small></div>
        {children}
      </div>
      <div className={`aos-now s${at > 0 ? at : 0}`}>
        <span>{at > 0 ? `Step ${at} of 5` : "Stopped"}</span>
        <b>{at > 0 ? NOW[at - 1] : statusLook(sample.status)[0]}</b>
        <DayBadge sample={sample} />
      </div>
      {at > 0 && (
        <ol className="aos-line">
          {STEPS.map(([name, field, path], i) => {
            const state = i + 1 < at || at === 5 ? "done" : i + 1 === at ? "here" : "todo";
            const on = state === "todo" ? null : sample.track?.[field];
            return (
              <li key={name} className={state} aria-current={state === "here" ? "step" : undefined}>
                <i><Icon path={path} /></i>
                <span>{name}</span>
                <small>{on ? `${sample.track?.seeded ? "by " : ""}${day(on)}` : state === "here" ? "Now" : ""}</small>
              </li>
            );
          })}
        </ol>
      )}
      {at > 0 && at < 4 && posts > 0 && <p className="aos-note">This creator already has {posts} video{posts > 1 ? "s" : ""} / LIVE for this product.</p>}
      {at >= 2 && <Parcel sample={sample} save={save} message={message} phone={phone} />}
    </section>
  );
}

type ParcelProps = { sample: Sample; save: (s: Sample, courier: string, tracking: string) => Promise<void>; message: string; phone: string | null };

/** Courier and tracking number, copied by hand from TikTok Partner Center. Nothing is sent from here. */
function Parcel({ sample, save, message, phone }: ParcelProps) {
  const { toast } = useDemo();
  const [courier, setCourier] = useState(sample.track?.courier ?? "");
  const [tracking, setTracking] = useState(sample.track?.tracking ?? "");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const saved = Boolean(sample.track?.courier && sample.track.tracking);
  const page = COURIERS[sample.track?.courier ?? ""];
  const copy = (text: string, done: string) => navigator.clipboard.writeText(text).then(() => toast(done)).catch(() => toast("Couldn\u2019t copy."));
  if (saved && !editing) {
    return (
      <div className="aos-ticket">
        <span>{sample.track!.courier}<button type="button" onClick={() => setEditing(true)}>Edit</button></span>
        <b>{sample.track!.tracking}</b>
        <div className="ad-bar">
          {phone
            ? <a className="ad-btn-ghost on" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
            : <button type="button" className="ad-btn-ghost on" onClick={() => void copy(message, "Message copied")}>Copy message</button>}
          {page && <a className="ad-btn-ghost" href={page} target="_blank" rel="noreferrer" onClick={() => void copy(sample.track!.tracking!, "Tracking number copied")}>Track parcel</a>}
        </div>
      </div>
    );
  }
  return (
    <form className="aos-ticket" onSubmit={(e) => { e.preventDefault(); setBusy(true); void save(sample, courier, tracking).then(() => setEditing(false)).finally(() => setBusy(false)); }}>
      <span>Add tracking number</span>
      <select className="np-input" aria-label="Courier" value={courier} onChange={(e) => setCourier(e.target.value)} required>
        <option value="">Choose courier…</option>{Object.keys(COURIERS).map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <input className="np-input" aria-label="Tracking number" value={tracking} maxLength={50} onChange={(e) => setTracking(e.target.value)} placeholder="Number from TikTok Partner Center" required />
      <button type="submit" className="ad-btn-ghost on" disabled={busy || !courier || !cleanTracking(tracking)}>Save</button>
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
  const samplesPage = usePathname().startsWith("/bd") ? "/bd/samples" : "/admin/affiliate/samples";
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
      <Link className="ad-btn-ghost" href={samplesPage}>Open Samples</Link>
    </section>
  );
}
