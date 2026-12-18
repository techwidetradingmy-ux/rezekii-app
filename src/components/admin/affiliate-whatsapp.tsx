"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { Pill, Search } from "@/components/admin/bits";
import { fillTemplate, STAGE_NAME, TEMPLATE_INFO, TEMPLATE_KEYS, templatesOf, tierOf, type TemplateKey } from "@/modules/affiliate/rules.ts";
import type { AffiliateData } from "@/modules/affiliate/store.ts";

/**
 * One WhatsApp area for each BD (owner, 18 Dec 2026). This is the frame only: no number is connected and nothing is sent.
 * The connection (Evolution API, Chatwoot) is a later block; until then there are no messages to show.
 */
export function WhatsApp({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  const [bdId, setBdId] = useState("");
  const [creatorId, setCreatorId] = useState("");
  const [q, setQ] = useState("");
  const [key, setKey] = useState<TemplateKey>("T1");
  const [limit, setLimit] = useState(50);
  const bd = active.find((b) => b.id === bdId) ?? active[0];
  if (!bd) return <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p>;
  const reachable = (id: string) => data.creators.filter((c) => c.bd_id === id && c.whatsapp);
  const mine = reachable(bd.id);
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const shown = mine.filter((c) => !find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find));
  const creator = mine.find((c) => c.id === creatorId) ?? null;
  const tier = creator ? tierOf(creator.month_gmv, creator.joined_on) : null;
  const message = creator ? fillTemplate(templatesOf(data.settings.templates)[key], { Nama: creator.name || creator.handle, BD: bd.name, Komisen: `${data.settings.commission_pct}%` }) : "";
  return (
    <>
      <div className="aos-wa-bds" role="tablist" aria-label="BD">
        {active.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={b.id === bd.id} className={`aos-card aos-wa-bd${b.id === bd.id ? " on" : ""}`}
            onClick={() => { setBdId(b.id); setCreatorId(""); setQ(""); setLimit(50); }}>
            <b>{b.name} WhatsApp</b>
            <Pill tone="mute">Not connected</Pill>
            <small>No number yet · {reachable(b.id).length} creators with WhatsApp</small>
          </button>
        ))}
      </div>
      <div className="aos-wa">
        <section className="aos-card">
          <header><b>Chats</b><span>{mine.length}</span></header>
          <Search value={q} onChange={setQ} placeholder="Search username or name" />
          <div className="aos-wa-list">
            {shown.slice(0, limit).map((c) => (
              <button key={c.id} type="button" className={`aos-wa-chat${c.id === creator?.id ? " on" : ""}`} onClick={() => setCreatorId(c.id)}>
                <span className="aos-av">{tierOf(c.month_gmv, c.joined_on) ?? "·"}</span>
                <span><b>@{c.handle}</b><small>{STAGE_NAME[c.stage]} · No messages yet</small></span>
              </button>
            ))}
            {!shown.length && <p className="v2-muted">{mine.length ? "No creators match." : `${bd.name} has no creator with a WhatsApp number yet.`}</p>}
            {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit})</button>}
          </div>
        </section>
        <section className="aos-card aos-wa-talk">
          <header><b>{creator ? `@${creator.handle}` : `${bd.name} Chat`}</b><span>Not connected</span></header>
          <div className="aos-wa-body">
            <Icon name="whatsapp" size={28} />
            <p>No messages yet. They show here once {bd.name}&apos;s number is connected.</p>
          </div>
          <div className="aos-chips">
            {TEMPLATE_KEYS.map((k) => <button key={k} type="button" className={k === key ? "on" : ""} title={TEMPLATE_INFO[k].name} onClick={() => setKey(k)}>{k}</button>)}
          </div>
          <textarea className="np-input" rows={5} readOnly aria-label="Message" value={message} placeholder="Pick a chat to preview the message" />
          <button type="button" className="ad-btn-ghost on" disabled>Send</button>
        </section>
        <section className="aos-card">
          <header><b>Creator</b></header>
          {creator ? (
            <>
              <dl className="aos-wa-info">
                <dt>Name</dt><dd>{creator.name || "—"}</dd>
                <dt>Tier</dt><dd>{tier ?? "—"}</dd>
                <dt>Stage</dt><dd>{STAGE_NAME[creator.stage]}</dd>
                <dt>Category</dt><dd>{creator.category ?? "—"}</dd>
                <dt>Followers</dt><dd>{creator.followers?.toLocaleString("en-MY") ?? "—"}</dd>
                <dt>Monthly sales</dt><dd>{creator.month_gmv === null ? "—" : `RM ${creator.month_gmv.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`}</dd>
                <dt>Next follow-up</dt><dd>{creator.next_follow_on ?? "—"}</dd>
              </dl>
              <button type="button" className="ad-btn-ghost" onClick={() => onOpen(creator.id)}>Open profile</button>
            </>
          ) : <p className="v2-muted">Pick a chat.</p>}
        </section>
      </div>
    </>
  );
}
