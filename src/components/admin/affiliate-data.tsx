"use client";

import { useEffect, useState } from "react";

/** Line icons for this section only (24px grid), after the design's. */
const ICONS = {
  bag: "M6 8h12l1 12H5zM9 8V6a3 3 0 0 1 6 0v2",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1.5 1.5M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1.5-1.5",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-5-6.7",
  truck: "M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  data: "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  send: "M4 12 20 4l-6 16-3-7zM11 13l9-9",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-6-4-6-1s6 1 6 1zM12 7c2-4 6-4 6-1s-6 1-6 1z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  phone: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2",
  chat: "M4 5h16v11H9l-5 4z",
  note: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h4",
  book: "M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1 2-2 5-2 9-1V5c-4-1-7-1-9 1zM12 6v14",
  table: "M4 4h16v16H4zM4 10h16M4 15h16M10 10v10",
  down: "M12 4v11M7 10l5 5 5-5M5 20h14",
  chip: "M7 7h10v10H7zM10 10h4v4h-4zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  report: "M4 20V11M10 20V5M16 20v-6M3 20h18",
  check: "M5 12.5 10 17 19 7",
  build: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l3 3M15 15l3 3M6 18l3-3M15 9l3-3",
  warn: "M12 4 2 20h20zM12 10v4M12 17h.01",
};
type Name = keyof typeof ICONS;
function Glyph({ name, size = 16 }: { name: Name; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

type Hue = "pink" | "green" | "blue" | "ink" | "leaf" | "violet" | "amber";
type Card = [Name, Hue, string, [Name, string][]];
const FLOW: Card[] = [
  ["bag", "pink", "TikTok Shop", [["link", "Product links"], ["users", "Showcase, videos, sales"], ["truck", "Sample status"]]],
  ["data", "green", "Rezekii", [["users", "Creators and owners"], ["send", "Contact log and stages"], ["gift", "Sample tracking"], ["target", "Tiers"], ["doc", "Templates"]]],
];
const OUT: Card[] = [
  ["phone", "blue", "BD Phones", [["chat", "WhatsApp, own numbers"]]],
  ["note", "ink", "Notion", [["book", "SOPs, training, meeting notes"]]],
  ["table", "leaf", "Sheets", [["down", "Export the creator list"]]],
  ["chip", "violet", "AI Agents", [["lock", "Read-only access (not built yet)"]]],
];
const ASK: [Name, Hue, string, string][] = [
  ["note", "ink", "What is Notion for?", "The handbook: guide, SOPs, training, meeting notes. Not live numbers, which go out of date the same day. Not connected to Rezekii."],
  ["table", "leaf", "Excel or Sheets?", "Affiliates has an Export button. Filter first, then export."],
  ["chip", "violet", "AI agents and part-timers?", "Same screens, same guide. A read-only key for an agent is not built yet."],
  ["report", "amber", "Weekly report?", "Optional: a one-way summary page into Notion. Not built yet."],
];
const TAGS: Record<string, [Name, Hue]> = {
  "Ready": ["check", "leaf"], "To Build": ["build", "blue"], "Limit": ["warn", "amber"],
  "Partner Center": ["link", "blue"], "Needs Seller": ["lock", "violet"],
};

/** Where the data lives and what TikTok gives us. Each line says only what Rezekii does today. */
export function DataAndApi() {
  const [levels, setLevels] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/v2/admin/affiliate?allocation=1", { cache: "no-store" })
      .then(async (r) => r.ok && setLevels(((await r.json()) as { withLevel: number }).withLevel))
      .catch(() => {});
  }, []);
  const have: [string, string, string][] = [
    ["Ready", "Product links with the commission you pick", "Ready and in use"],
    ["Ready", "Showcase, videos, LIVEs, sales and sample status per creator", "Ready, for creators in our campaigns"],
    ["Ready", "Creator level and how they sell (video or LIVE)", levels === null ? "Ready" : `Ready, level for ${levels.toLocaleString("en-MY")} campaign creators`],
    ["To Build", "Courier steps for each sample", "Not built yet"],
    ["To Build", "Knowing when a creator taps a link", "Needs a Rezekii short link"],
    ["Limit", "Sales by month", "TikTok gives totals only. Rezekii keeps a daily copy from 17 Dec 2026"],
    ["Limit", "Where a creator lives", "Not shared by TikTok. The BD or creator enters it"],
    ["Limit", "Which link a creator used", "Not shared by TikTok"],
    ["Limit", "Replies on BDs' own WhatsApp", "No API for personal WhatsApp. The BD sets the stage to Replied"],
    ["Partner Center", "Approve samples", "Done in Partner Center"],
    ["Needs Seller", "Chat with creators inside TikTok", "Only if each seller connects Rezekii"],
  ];
  const box = ([icon, hue, name, lines]: Card) => (
    <div key={name} className={`aos-node h-${hue}`}>
      <b><i className="aos-tile"><Glyph name={icon} size={19} /></i>{name}</b>
      {lines.map(([mark, text]) => <span key={text}><Glyph name={mark} size={14} />{text}</span>)}
    </div>
  );
  return (
    <div className="v2-stack" style={{ gap: 14, marginTop: 22 }}>
      <div>
        <h2 className="aos-h2 aos-dtitle">Data, Notion And API</h2>
        <p className="aos-dsub">Where the data lives, who reads it, and what TikTok gives us</p>
      </div>
      <section className="aos-card">
        <header><b>Where Things Live</b><span>One home for live data</span></header>
        <div className="aos-flow">{box(FLOW[0])}<em>→</em>{box(FLOW[1])}<em>→</em><div className="v2-stack" style={{ gap: 8 }}>{OUT.map(box)}</div></div>
      </section>
      <div className="aos-asks">
        {ASK.map(([icon, hue, q, a]) => <section key={q} className={`aos-card aos-ask h-${hue}`}><i className="aos-tile"><Glyph name={icon} size={19} /></i><b>{q}</b><p className="aos-note">{a}</p></section>)}
      </div>
      <section className="aos-card">
        <header><b>TikTok API: What We Have</b></header>
        <div className="v2-tablewrap"><table className="v2-table ad-table"><tbody>
          {have.map(([tag, what, note]) => <tr key={what}><td><span className={`aos-tag h-${TAGS[tag][1]}`}><Glyph name={TAGS[tag][0]} size={13} />{tag}</span></td><td><b>{what}</b></td><td>{note}</td></tr>)}
        </tbody></table></div>
      </section>
    </div>
  );
}
