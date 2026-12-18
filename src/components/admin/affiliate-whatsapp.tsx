"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { TODO } from "@/components/admin/affiliate-creator";
import { fillTemplate, myDay, STAGE_NAME, TEMPLATE_INFO, templatesOf, tierOf, todoFor, type Stage, type TemplateKey } from "@/modules/affiliate/rules.ts";
import type { AffiliateData, Creator } from "@/modules/affiliate/store.ts";

const QUICK: [TemplateKey, string][] = [["T1", "👋 Invite"], ["T2", "🎁 Sample"], ["T3", "📦 Sent"], ["T4", "🎬 Video"], ["T5", "💰 Sales"]];
const STEPS: Stage[] = ["contacted", "replied", "sample", "showcase", "video", "sale"];
const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);

/**
 * One WhatsApp area for each BD, in the design the owner approved on 18 Dec 2026.
 * No number is connected yet and nothing is sent: Evolution API and Chatwoot are a later block.
 */
export function WhatsApp({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  const [bdId, setBdId] = useState("");
  const [creatorId, setCreatorId] = useState("");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "unread" | "follow">("all");
  const [key, setKey] = useState<TemplateKey | null>(null);
  const [limit, setLimit] = useState(50);
  const bd = active.find((b) => b.id === bdId) ?? active[0];
  if (!bd) return <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p>;
  const reachable = (id: string) => data.creators.filter((c) => c.bd_id === id && c.whatsapp);
  const mine = reachable(bd.id);
  const due = (c: Creator) => !!c.next_follow_on && c.next_follow_on <= myDay();
  const find = q.trim().replace(/^@/, "").toLowerCase();
  // Nothing can be unread until a number is connected.
  const shown = mine.filter((c) => (tab === "all" || (tab === "follow" && due(c))) && (!find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find)));
  const creator = mine.find((c) => c.id === creatorId) ?? null;
  const tier = creator ? tierOf(creator.month_gmv, creator.joined_on) : null;
  const todo = creator ? todoFor(creator, data.settings.protection_days) : null;
  const message = creator && key ? fillTemplate(templatesOf(data.settings.templates)[key], { Nama: creator.name || creator.handle, BD: bd.name, Komisen: `${data.settings.commission_pct}%` }) : "";
  const at = creator ? STEPS.indexOf(creator.stage) : -1;
  const pick = (id: string) => { setBdId(id); setCreatorId(""); setQ(""); setTab("all"); setKey(null); setLimit(50); };
  const initial = (c: Creator) => (c.name || c.handle).charAt(0).toUpperCase();
  return (
    <>
      <header>
        <div className="aos-eye">BD view</div>
        <h1>{bd.name} <span>WhatsApp</span></h1>
      </header>
      <div className="aos-wa-bds" role="tablist" aria-label="BD">
        {active.map((b, i) => (
          <button key={b.id} type="button" role="tab" aria-selected={b.id === bd.id} className={`aos-wa-bd c${i % 3}${b.id === bd.id ? " on" : ""}`} onClick={() => pick(b.id)}>
            <span className="num">{i + 1}</span>
            <span><b>{b.name}</b><small>○ Not connected</small></span>
          </button>
        ))}
      </div>
      <div className={`aos-wa${creator ? " open" : ""}`}>
        <section className="aos-wa-side">
          <label className="aos-wa-search"><Icon name="search" size={15} /><input aria-label="Search creator" placeholder="Search creator" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <div className="aos-wa-tabs">
            {([["all", "All"], ["unread", "Unread"], ["follow", "Follow up"]] as const).map(([v, l]) => <button key={v} type="button" className={tab === v ? "on" : ""} onClick={() => setTab(v)}>{l}</button>)}
          </div>
          <div className="aos-wa-list">
            {shown.slice(0, limit).map((c) => (
              <button key={c.id} type="button" className={`aos-wa-chat${c.id === creator?.id ? " on" : ""}`} onClick={() => { setCreatorId(c.id); setKey(null); }}>
                <span className="aos-wa-face">{initial(c)}</span>
                <span><b>{c.name || `@${c.handle}`}</b><small>{due(c) ? "Follow up due" : STAGE_NAME[c.stage]}</small></span>
                <em>{tierOf(c.month_gmv, c.joined_on) ?? ""}</em>
              </button>
            ))}
            {!shown.length && <p className="aos-wa-none">{tab === "unread" ? "No unread messages." : tab === "follow" ? "No follow-up due." : mine.length ? "No creators match." : `${bd.name}'s creators with WhatsApp show here.`}</p>}
            {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit})</button>}
          </div>
        </section>
        {!creator ? (
          <section className="aos-wa-empty">
            <h2>Connect <span>{bd.name}</span>&apos;s WhatsApp</h2>
            <ol>
              <li><b>1</b>Get a new number for {bd.name}</li>
              <li><b>2</b>Scan the QR code with that phone</li>
              <li><b>3</b>Warm up, then start chatting</li>
            </ol>
            <button type="button" className="aos-wa-go" disabled>Show QR code</button>
            <small>QR connection is not set up yet.</small>
          </section>
        ) : (
          <>
            <section className="aos-wa-main">
              <div className="aos-wa-head">
                <span className="aos-wa-face">{initial(creator)}</span>
                <span><b>{creator.name || `@${creator.handle}`}</b><small>@{creator.handle}</small></span>
                <em>{STAGE_NAME[creator.stage]}</em>
              </div>
              <div className="aos-wa-msgs"><span>No messages yet. {bd.name}&apos;s number is not connected.</span></div>
              <div className="aos-wa-quick">
                {QUICK.map(([k, label]) => <button key={k} type="button" title={TEMPLATE_INFO[k].name} className={k === key ? "on" : ""} onClick={() => setKey(k)}>{label}</button>)}
              </div>
              <div className="aos-wa-send">
                <textarea rows={message ? 5 : 1} readOnly aria-label="Message" value={message} placeholder="Tap a button above to fill the message" />
                <button type="button" disabled>Send</button>
              </div>
            </section>
            <section className="aos-wa-info">
              <div className="aos-wa-tier">
                <small>{[tier ? `TIER ${tier}` : "NO TIER", creator.level ? `Lv ${creator.level}` : null, creator.category].filter(Boolean).join(" · ")}</small>
                <strong>{rm(creator.month_gmv)}</strong>
                <small>Sales this month</small>
              </div>
              <ol className="aos-wa-steps">
                {STEPS.map((s, i) => <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>{STAGE_NAME[s]}</li>)}
              </ol>
              <p className="aos-wa-next">⏰ Next: {todo ? TODO[todo].name : creator.next_follow_on ? `follow up on ${creator.next_follow_on}` : "nothing due"}</p>
              <button type="button" className="ad-btn-ghost" onClick={() => onOpen(creator.id)}>Open profile</button>
            </section>
          </>
        )}
      </div>
    </>
  );
}
