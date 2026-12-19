"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [["today", "Today"], ["mine", "My Creators"], ["whatsapp", "WhatsApp"], ["samples", "Samples"], ["pool", "Pool & Links"], ["templates", "Templates"], ["guide", "How It Works"]];

export function BdNav() {
  const now = usePathname().split("/")[2] || "today";
  const signOut = async () => {
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
    window.location.href = "/signin?next=/bd";
  };
  return (
    <nav className="aos ad-bar" aria-label="BD menu" style={{ marginBottom: 16 }}>
      <b style={{ marginRight: 8 }}>Rezekii · BD</b>
      {TABS.map(([slug, name]) => <Link key={slug} href={`/bd/${slug}`} className={`ad-btn-ghost${now === slug ? " on" : ""}`} aria-current={now === slug ? "page" : undefined}>{name}</Link>)}
      <button type="button" className="ad-btn-ghost" style={{ marginLeft: "auto" }} onClick={() => void signOut()}>Sign out</button>
    </nav>
  );
}
