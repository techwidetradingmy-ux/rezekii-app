"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { Pill, type Tone } from "@/components/admin/bits";

type Card = [React.ComponentProps<typeof Icon>["name"], string, string[]];
const FLOW: Card[] = [["box", "TikTok Shop", ["Product links", "Showcase, videos, sales", "Sample status"]], ["doc", "Rezekii", ["Creators and owners", "Contact log and stages", "Sample tracking", "Tiers", "Templates"]]];
const OUT: Card[] = [["whatsapp", "BD Phones", ["WhatsApp, own numbers"]], ["doc", "Notion", ["SOPs, training, meeting notes"]], ["doc", "Sheets", ["Export the creator list"]], ["search", "AI Agents", ["Read-only access (not built yet)"]]];
const ASK: [string, string][] = [
  ["What is Notion for?", "The handbook: guide, SOPs, training, meeting notes. Not live numbers, which go out of date the same day. Not connected to Rezekii."],
  ["Excel or Sheets?", "Affiliates has an Export button. Filter first, then export."],
  ["AI agents and part-timers?", "Same screens, same guide. A read-only key for an agent is not built yet."],
  ["Weekly report?", "Optional: a one-way summary page into Notion. Not built yet."],
];

/** Where the data lives and what TikTok gives us. Each line says only what Rezekii does today. */
export function DataAndApi() {
  const [levels, setLevels] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/v2/admin/affiliate?allocation=1", { cache: "no-store" })
      .then(async (r) => r.ok && setLevels(((await r.json()) as { withLevel: number }).withLevel))
      .catch(() => {});
  }, []);
  const have: [string, Tone, string, string][] = [
    ["Ready", "ok", "Product links with the commission you pick", "Ready and in use"],
    ["Ready", "ok", "Showcase, videos, LIVEs, sales and sample status per creator", "Ready, for creators in our campaigns"],
    ["Ready", "ok", "Creator level and how they sell (video or LIVE)", levels === null ? "Ready" : `Ready, level for ${levels.toLocaleString("en-MY")} campaign creators`],
    ["To Build", "info", "Courier steps for each sample", "Not built yet"],
    ["To Build", "info", "Knowing when a creator taps a link", "Needs a Rezekii short link"],
    ["Limit", "warn", "Sales by month", "TikTok gives totals only. Rezekii keeps a daily copy from 17 Dec 2026"],
    ["Limit", "warn", "Where a creator lives", "Not shared by TikTok. The BD or creator enters it"],
    ["Limit", "warn", "Which link a creator used", "Not shared by TikTok"],
    ["Limit", "warn", "Replies on BDs' own WhatsApp", "No API for personal WhatsApp. The BD sets the stage to Replied"],
    ["Partner Center", "info", "Approve samples", "Done in Partner Center"],
    ["Needs Seller", "mute", "Chat with creators inside TikTok", "Only if each seller connects Rezekii"],
  ];
  const box = ([icon, name, lines]: Card) => (
    <div key={name} className="aos-node"><b><Icon name={icon} size={18} /> {name}</b>{lines.map((l) => <span key={l}>{l}</span>)}</div>
  );
  return (
    <div className="v2-stack" style={{ gap: 14, marginTop: 14 }}>
      <h2 className="aos-h2">Data, Notion And API</h2>
      <section className="aos-card">
        <header><b>Where Things Live</b><span>One home for live data</span></header>
        <div className="aos-flow">{box(FLOW[0])}<em>→</em>{box(FLOW[1])}<em>→</em><div className="v2-stack" style={{ gap: 8 }}>{OUT.map(box)}</div></div>
      </section>
      <div className="aos-steps">{ASK.map(([q, a]) => <section key={q} className="aos-card"><b>{q}</b><p className="aos-note">{a}</p></section>)}</div>
      <section className="aos-card">
        <header><b>TikTok API: What We Have</b></header>
        <div className="v2-tablewrap"><table className="v2-table ad-table"><tbody>
          {have.map(([tag, tone, what, note]) => <tr key={what}><td><Pill tone={tone}>{tag}</Pill></td><td><b>{what}</b></td><td>{note}</td></tr>)}
        </tbody></table></div>
      </section>
    </div>
  );
}
