"use client";

import { useState } from "react";
import type { Bd } from "@/modules/affiliate/store.ts";

type Reply = { error?: string };
type Props = { bd: Bd; done: (r: Reply, message: string) => Promise<boolean>; post: (body: Record<string, unknown>) => Promise<Reply> };
type Hit = { id: string; name: string; email: string | null; how: string; admin: boolean };

/** The Rezekii account a BD signs in with: the manager finds it and picks it. */
export function BdLogin({ bd, done, post }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const save = async (userId: string | null) => {
    if (await done(await post({ action: "bd-login", bdId: bd.id, userId }), userId ? "Sign-in set" : "Sign-in removed")) { setOpen(false); setHits(null); setQ(""); }
  };
  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/v2/admin/affiliate?accounts=${encodeURIComponent(q)}`, { cache: "no-store" }).catch(() => null);
    setHits(res?.ok ? ((await res.json()) as { accounts: Hit[] }).accounts.filter((a) => !a.admin) : []);
  };
  if (bd.user_id) return <><div className="v2-small">{bd.email ?? "Account linked"}</div><button type="button" className="ad-btn-ghost" onClick={() => window.confirm(`Remove ${bd.name}'s sign-in?`) && void save(null)}>Remove</button></>;
  if (!open) return <button type="button" className="ad-btn-ghost" onClick={() => setOpen(true)}>Set sign-in</button>;
  return (
    <div className="v2-stack" style={{ gap: 6, minWidth: 220 }}>
      <form className="ad-bar" onSubmit={find}>
        <input className="np-input" style={{ flex: 1 }} required minLength={2} aria-label={`Find ${bd.name}'s account`} placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="ad-btn-ghost on">Find</button>
      </form>
      {hits?.map((h) => <button key={h.id} type="button" className="ad-btn-ghost" style={{ textAlign: "left" }} onClick={() => void save(h.id)}>{h.name} · {h.email ?? "no email"} · {h.how}</button>)}
      {hits && !hits.length && <span className="aos-note">No account found. The BD signs up on Rezekii first.</span>}
    </div>
  );
}
