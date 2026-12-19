"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { useDemo } from "@/components/demo";
import { Search } from "@/components/admin/bits";
import { cleanHandle, fillTemplate, STAGE_NAME, TEMPLATE_INFO, TEMPLATE_KEYS, templatesOf, tierOf, unfilled, type TemplateKey } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Creator } from "@/modules/affiliate/store.ts";

type Reply = { error?: string };
type Done = (r: Reply, message: string) => Promise<boolean>;
type Post = (body: Record<string, unknown>) => Promise<Reply>;
type Props = { data: AffiliateData; done: Done; post: Post };

const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-MY", { maximumFractionDigits: 0 }));

function useCopy() {
  const { toast } = useDemo();
  return async (text: string, message = "Copied") => {
    const ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
    toast(ok ? message : "Couldn't copy. Select the text and copy it.");
    return ok;
  };
}

function BdSelect({ data, value, onChange }: { data: AffiliateData; value: string; onChange: (v: string) => void }) {
  return (
    <label className="aos-filter on">BD
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {data.bds.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

/** Creators nobody looks after yet, and the first message to send one. Copying it makes them the BD's and records the outreach. */
export function Pool({ data, done, post }: Props) {
  const copy = useCopy();
  const active = data.bds.filter((b) => b.active);
  const [bdId, setBdId] = useState("");
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"month_gmv" | "followers">("month_gmv");
  const [limit, setLimit] = useState(50);
  const [picked, setPicked] = useState<string | null>(null);
  const [product, setProduct] = useState("");
  const [link, setLink] = useState("");
  const [commission, setCommission] = useState(String(data.settings.commission_pct));
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const bd = active.find((b) => b.id === bdId) ?? active[0];
  const unowned = data.creators.filter((c) => !c.bd_id);
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const shown = unowned
    .filter((c) => (!find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find)) && (!level || String(c.level) === level) && (!category || c.category === category))
    .sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1));
  const to = unowned.find((c) => c.id === picked) ?? null;
  const pct = commission.trim() ? `${commission.trim()}%` : "";
  const message = to ? fillTemplate(templatesOf(data.settings.templates).T1, { Nama: to.name || to.handle, BD: bd?.name ?? "", Produk: product, Komisen: pct, Link: link }) : "";
  const missing = unfilled(message);
  const send = async () => {
    if (!to || !bd) return;
    setBusy(true);
    // Copy first: browsers only allow it straight after the tap.
    if (await copy(message)) {
      if (await done(await post({ action: "send", id: to.id, bdId: bd.id, product }), `Copied. @${to.handle} is now ${bd.name}'s.`)) setPicked(null);
    }
    setBusy(false);
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = cleanHandle(handle);
    if (await done(await post({ action: "add", creator: { handle } }), `@${h} added to the pool`)) setHandle("");
  };
  const pick = (name: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <label className={`aos-filter${value ? " on" : ""}`}>{name}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
  return (
    <div className="aos-two">
      <section className="aos-card">
        <header><b>Pool</b><span>{unowned.length} with no BD</span></header>
        <Search value={q} onChange={setQ} placeholder="Search username or name" />
        <div className="aos-filters" style={{ margin: "10px 0" }}>
          {pick("Level", level, setLevel, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), `Lv ${n}`]))}
          {pick("Category", category, setCategory, [...new Set(unowned.flatMap((c) => (c.category ? [c.category] : [])))].sort().map((c) => [c, c]))}
          <label className="aos-filter">Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="month_gmv">Sales</option><option value="followers">Followers</option></select>
          </label>
        </div>
        {shown.slice(0, limit).map((c) => <PoolRow key={c.id} c={c} on={c.id === picked} onPick={() => setPicked(c.id)} />)}
        {!shown.length && <p className="v2-muted">{unowned.length ? "No creators match." : "The pool is empty. Add a creator below."}</p>}
        {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit})</button>}
        <form className="ad-bar" style={{ marginTop: 12 }} onSubmit={add}>
          <b>Not in the Pool?</b>
          <input className="np-input" style={{ flex: "1 1 160px" }} required aria-label="TikTok username" placeholder="@tiktok_username" value={handle} onChange={(e) => setHandle(e.target.value)} />
          <button type="submit" className="ad-btn-ghost on">Add Creator</button>
        </form>
      </section>
      <section className="aos-card aos-send">
        <header><b>Send A Product Link</b><span>{to ? `To @${to.handle}` : "Pick a creator"}</span></header>
        {!bd ? <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p> : (
          <div className="v2-stack" style={{ gap: 10 }}>
            <BdSelect data={data} value={bd.id} onChange={setBdId} />
            <label className="v2-small">Product name<input className="np-input" maxLength={150} value={product} onChange={(e) => setProduct(e.target.value)} /></label>
            <label className="v2-small">Product link<input className="np-input" type="url" placeholder="Paste the TikTok product link" value={link} onChange={(e) => setLink(e.target.value)} /></label>
            <label className="v2-small">Creator commission (%)<input className="np-input" inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} /></label>
            {to ? (
              <>
                <div className="aos-msg">{message}</div>
                <div className="ad-bar">
                  <button type="button" className="ad-btn-ghost on" disabled={busy || missing.length > 0} onClick={send}><Icon name="doc" size={15} /> Copy Message (T1)</button>
                  <button type="button" className="ad-btn-ghost" disabled={!link} onClick={() => void copy(link, "Link copied")}>Link Only</button>
                </div>
                <p className="aos-note">{missing.length ? "Fill in the product and link first." : "Copying records your outreach and makes this creator yours. Paste it into your own WhatsApp."}</p>
              </>
            ) : <p className="v2-muted">Choose Send Link on a creator.</p>}
          </div>
        )}
      </section>
    </div>
  );
}

function PoolRow({ c, on, onPick }: { c: Creator; on: boolean; onPick: () => void }) {
  return (
    <div className="aos-row">
      <span className="aos-av">{tierOf(c.month_gmv, c.joined_on) ?? "·"}</span>
      <div>
        <b>@{c.handle}</b>
        <small>{[c.level ? `Lv ${c.level}` : null, `${num(c.followers)} followers`, `RM ${num(c.month_gmv)} this month`, c.stage === "new" ? null : STAGE_NAME[c.stage]].filter(Boolean).join(" · ")}</small>
      </div>
      <button type="button" className={`ad-btn-ghost${on ? " on" : ""}`} onClick={onPick}>Send Link</button>
    </div>
  );
}

const FILL: [string, string][] = [["Produk", "Product"], ["Komisen", "Commission"], ["Link", "Product link"], ["Kurier", "Courier"], ["Tracking", "Tracking number"]];
const DOES: [string, string, string][] = [
  ["Add To Showcase", "Add to showcase", "Tap your link. TikTok opens the add popup."],
  ["Request Sample", "Request free sample", "In the showcase, ask for the free sample."],
  ["Post With Basket", "Product", "Post a video with the yellow basket."],
];

/** The five messages, filled from the boxes on the right, ready to copy. A new wording is saved for every BD. */
export function TemplatesPage({ data, done, post }: Props) {
  const copy = useCopy();
  const texts = templatesOf(data.settings.templates);
  const mine = data.creators.filter((c) => c.bd_id);
  const [creatorId, setCreatorId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({ Komisen: `${data.settings.commission_pct}%` });
  const [editing, setEditing] = useState<TemplateKey | null>(null);
  const [draft, setDraft] = useState("");
  const creator = data.creators.find((c) => c.id === creatorId);
  const bdName = data.bds.find((b) => b.id === creator?.bd_id)?.name ?? "";
  const filled = { ...values, Nama: creator ? creator.name || creator.handle : "", BD: bdName };
  const save = async (key: TemplateKey, text: string) => {
    if (await done(await post({ action: "template", key, text }), "Message saved")) setEditing(null);
  };
  return (
    <div className="aos-two">
      <div className="v2-stack" style={{ gap: 14 }}>
        {TEMPLATE_KEYS.map((key) => {
          const message = fillTemplate(texts[key], filled);
          return (
            <section key={key} className="aos-card">
              <header><b>{key} · {TEMPLATE_INFO[key].name}</b><span>{TEMPLATE_INFO[key].when}</span></header>
              {editing === key ? (
                <div className="v2-stack" style={{ gap: 8 }}>
                  <textarea className="np-input" rows={6} maxLength={1500} aria-label={`${key} wording`} value={draft} onChange={(e) => setDraft(e.target.value)} />
                  <p className="aos-note">Words in {"{braces}"} are filled in: Nama, BD, Produk, Komisen, Link, Kurier, Tracking.</p>
                  <div className="ad-bar">
                    <button type="button" className="ad-btn-ghost on" onClick={() => void save(key, draft)}>Save</button>
                    <button type="button" className="ad-btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                    {data.settings.templates?.[key] && <button type="button" className="ad-btn-ghost" onClick={() => void save(key, "")}>Use original</button>}
                  </div>
                </div>
              ) : (
                <>
                  <div className="aos-msg">{message}</div>
                  <div className="ad-bar">
                    <button type="button" className="ad-btn-ghost on" onClick={() => void copy(message)}><Icon name="doc" size={15} /> Copy</button>
                    {!data.self && <button type="button" className="ad-btn-ghost" onClick={() => { setEditing(key); setDraft(texts[key]); }}><Icon name="edit" size={15} /> Edit</button>}
                    {unfilled(message).length > 0 && <span className="aos-note">Still to fill: {unfilled(message).join(" ")}</span>}
                  </div>
                </>
              )}
            </section>
          );
        })}
      </div>
      <div className="v2-stack" style={{ gap: 14 }}>
        <section className="aos-card">
          <header><b>Fill In</b><span>Goes into all five</span></header>
          <div className="v2-stack" style={{ gap: 8 }}>
            <label className="v2-small">Creator (also fills the BD name)
              <select className="np-input" value={creatorId} onChange={(e) => setCreatorId(e.target.value)}>
                <option value="">Choose…</option>{mine.map((c) => <option key={c.id} value={c.id}>@{c.handle}</option>)}
              </select>
            </label>
            {FILL.map(([k, label]) => (
              <label key={k} className="v2-small">{label}<input className="np-input" value={values[k] ?? ""} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></label>
            ))}
          </div>
        </section>
        <section className="aos-card">
          <header><b>What The Creator Does</b><span>Drawings, not TikTok screens</span></header>
          <div className="aos-phones">
            {DOES.map(([name, button, text], i) => (
              <figure key={name}>
                <div className={`aos-phone p${i}`}><i /><i /><em>{button}</em></div>
                <figcaption><b>{i + 1}. {name}</b>{text}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

const STEPS: [string, string, string, string, string][] = [
  ["search", "Find", "Pick a creator in Pool & Links, or add any @handle.", "", "Shows their sales, level and who looks after them."],
  ["send", "Reach Out", "Copy message T1 and send it on your own WhatsApp.", "Gets your message with the product link.", "Makes them yours and records the contact."],
  ["whatsapp", "Reply", "Set the stage to Replied, then send T2: how to get a free sample.", "Replies to you on WhatsApp.", "Counts the reply in your funnel."],
  ["gift", "Sample Request", "Approve it in Partner Center, then set the stage.", "Taps the link, adds to showcase, requests a free sample.", "Keeps the stage you set. TikTok sample data is not connected yet."],
  ["box", "Delivery", "Send T3. No video a few days after delivery? Send T4.", "Receives the sample.", "Reminds you on your follow-up date."],
  ["video", "Video & Sales", "Check in by tier with T5.", "Posts a video with the yellow basket.", "Sets the tier from this month's sales."],
];

export function Guide({ data }: { data: AffiliateData }) {
  const base = data.self ? "/bd" : "/admin/affiliate";
  const unowned = data.creators.filter((c) => !c.bd_id).length;
  const { commission_pct: pct, protection_days: days } = data.settings;
  const card = (title: string, lines: React.ReactNode[]) => (
    <section className="aos-card"><header><b>{title}</b></header><ul className="aos-list">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul></section>
  );
  return (
    <>
      <div className="ad-bar">
        <Link className="ad-btn-ghost" href={`${base}/templates`}>Open Templates</Link>
        <Link className="ad-btn-ghost on" href={`${base}/pool`}>Start: Find Creators</Link>
      </div>
      <div className="aos-steps">
        {STEPS.map(([icon, name, you, creator, auto], i) => (
          <section key={name} className="aos-card">
            <span className="aos-stepic"><Icon name={icon as React.ComponentProps<typeof Icon>["name"]} size={20} /></span>
            <small>STEP {i + 1}</small><b>{name}</b>
            <dl>
              <dt>You</dt><dd>{you}</dd>
              <dt className="c">Creator</dt><dd>{creator || "—"}</dd>
              <dt className="r">Rezekii</dt><dd>{auto}</dd>
            </dl>
          </section>
        ))}
      </div>
      <div className="aos-three">
        {card("Where To Find Creators", [<><b>Pool</b>: {unowned} creators have no BD yet.</>, <><b>Anyone else</b>: add their @handle in Pool &amp; Links.</>, "A creator with a BD is not in the Pool, so two BDs never contact the same one."])}
        {card("What Gets Counted", [<><b>Outreach</b>: when you copy a first message.</>, <><b>Replied, sample, video</b>: when you set the stage.</>, <><b>Sales</b>: the figure recorded on the creator.</>])}
        {card("The Rules", [<>Commission is <b>{pct}%</b> for now.</>, <>No video or LIVE in <b>{days} days</b>: another BD can take over.</>, <><b>S</b> weekly · <b>A</b> every 2 weeks · <b>B</b> your choice · <b>C</b> batch message.</>])}
      </div>
      <section className="aos-card">
        <header><b>Your First Day</b></header>
        <ol className="aos-first">{["Sign in to Rezekii", "Read this page", "Pick today's creators in the Pool", "Send T1 to each, from your WhatsApp", "Mark Replied when they answer"].map((t) => <li key={t}>{t}</li>)}</ol>
      </section>
    </>
  );
}
