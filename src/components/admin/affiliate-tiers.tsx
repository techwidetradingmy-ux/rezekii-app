import { TIERS, tierOf, type Tier } from "@/modules/affiliate/rules.ts";
import type { Creator } from "@/modules/affiliate/store.ts";

const INFO: Record<Tier, { name: string; range: string; follow: string; slice: string; shield: [string, string, string] }> = {
  S: { name: "Grand", range: "RM 100K and up", follow: "Weekly check-in", slice: "#1c150a", shield: ["#1b1508", "#d4ad48", "#f6d77a"] },
  A: { name: "Top", range: "RM 10K to 100K", follow: "Every 2 weeks", slice: "#00a862", shield: ["#10a567", "#2fd08b", "#fff"] },
  B: { name: "Growing", range: "RM 1K to 10K", follow: "BD's choice", slice: "#2563eb", shield: ["#2a5fe0", "#8fb0ff", "#fff"] },
  C: { name: "Starter", range: "Under RM 1K", follow: "Batch WhatsApp", slice: "#b9c4c0", shield: ["#e6eae9", "#c3ccc9", "#4a5568"] },
  N: { name: "New", range: "First 45 days with us", follow: "Help them post first", slice: "#e3a330", shield: ["#fff4da", "#d99413", "#8a5a00"] },
};

function Shield({ tier }: { tier: Tier }) {
  const [fill, edge, ink] = INFO[tier].shield;
  return (
    <svg width="56" height="64" viewBox="0 0 56 64" aria-hidden="true">
      <path d="M28 2 52 11v20c0 15-10 25-24 31C14 56 4 46 4 31V11Z" fill={fill} stroke={edge} strokeWidth="2.5" strokeDasharray={tier === "N" ? "5 3" : undefined} />
      {tier === "S" && <path d="m17 22-1-11 7 5 5-8 5 8 7-5-1 11Z" fill={ink} />}
      {tier === "A" && <path d="m28 9 2.600 5.400 5.900.800-4.300 4.100 1.100 5.800-5.300-2.800-5.300 2.800 1.100-5.800-4.300-4.100 5.900-.800Z" fill={ink} />}
      {tier === "B" && <path d="m19 22 9-8 9 8" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />}
      {tier === "C" && <circle cx="28" cy="17" r="3.500" fill="#8b9794" />}
      {tier === "N" && <path d="M28 24c0-7-4-9-9-9 0 6 3 9 9 9Zm0 0c0-7 4-9 9-9 0 6-3 9-9 9Z" fill={edge} />}
      <text x="28" y="46" textAnchor="middle" fontSize="20" fontWeight="800" fill={ink}>{tier}</text>
    </svg>
  );
}

/** How the creators split by tier: a ring and one card each. A card filters the list; tapping it again shows everyone. */
export function TierBoard({ creators, picked, onPick }: { creators: Creator[]; picked: string; onPick: (tier: string) => void }) {
  const count: Record<Tier, number> = { S: 0, A: 0, B: 0, C: 0, N: 0 };
  for (const c of creators) {
    const t = tierOf(c.month_gmv, c.joined_on);
    if (t) count[t]++;
  }
  const total = creators.length;
  const unranked = total - TIERS.reduce((n, t) => n + count[t], 0);
  let at = 0;
  // Creators with no sales figure yet have no tier: they stay the pale part of the ring.
  const slices = TIERS.map((t) => { const from = at; at += total ? (count[t] / total) * 100 : 0; return `${INFO[t].slice} ${from}% ${at}%`; });
  return (
    <section className="aos-card">
      <header><b>Tiers</b><span>The higher the tier, the closer the follow-up</span></header>
      <div className="aos-tiers">
        <div className="aos-donut" style={{ background: `conic-gradient(${slices.join(", ")}, #e9f2ee ${at}% 100%)` }}>
          <div><b>{total.toLocaleString("en-MY")}</b><small>affiliates</small></div>
        </div>
        {TIERS.map((t) => (
          <button key={t} type="button" className={`aos-tier ${t}${picked === t ? " on" : ""}`} aria-pressed={picked === t} onClick={() => onPick(picked === t ? "" : t)}>
            <Shield tier={t} />
            <b>{t} · {INFO[t].name}</b>
            <strong>{count[t] ? count[t].toLocaleString("en-MY") : "—"}</strong>
            <small>{INFO[t].range}</small>
            <em>{INFO[t].follow}</em>
          </button>
        ))}
      </div>
      {unranked > 0 && <p className="aos-note">{unranked.toLocaleString("en-MY")} of them have no sales figure yet, so no tier.</p>}
    </section>
  );
}
