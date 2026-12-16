"use client";

import { useEffect, useState } from "react";
import { useDemo } from "@/components/demo";
import { Pill } from "@/components/admin/bits";
import { when } from "@/components/admin/live-lists";

const API = "/api/v2/admin/ai-connections";

type Grant = { id: string; kind: "app" | "key"; name: string; hint: string | null; created_at: string; last_used_at: string | null };
type Action = { tool: string; ok: boolean; note: string | null; at: string; grant: { name: string } | null };
type Data = { address: string; grants: Grant[]; actions: Action[] };

const TOOL: Record<string, string> = {
  list_channels: "Listed Channels",
  get_tiktok_settings: "Read TikTok Settings",
  get_upload_link: "Got Upload Link",
  create_post: "Created Post",
  list_posts: "Listed Posts",
  cancel_post: "Cancelled Post",
  retry_post: "Retried Post",
};

/**
 * AI Connections (owner, 16 Dec 2026): Claude, Codex, Grok and other AI apps post through Rezekii's connector. Her connected apps
 * and Access Keys, a way to make a key (shown once) and remove any of them, and what they did lately. Admins only for now.
 */
export function AiConnectionsCard() {
  const { toast } = useDemo();
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = () =>
    fetch(API, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Data>) : Promise.reject()))
      .then((x) => { setD(x); setFailed(false); })
      .catch(() => setFailed(true));
  useEffect(() => { void load(); }, []);

  const send = async (body: unknown) => {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const x = (await r?.json().catch(() => null)) as { error?: string; key?: string } | null;
    if (!r?.ok) { toast(x?.error ?? "Didn't go through. Please try again."); return null; }
    return x;
  };
  const copy = (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(() => toast(`${what} copied`), () => toast("Couldn't copy. Select it and copy instead."));
  };
  const createKey = async () => {
    if (!name.trim()) return toast("Name the key first, e.g. the AI app it's for.");
    setBusy(true);
    const x = await send({ name: name.trim() });
    setBusy(false);
    if (x?.key) { setMade(x.key); setName(""); void load(); }
  };
  const revoke = async (g: Grant) => {
    if (confirm !== g.id) return setConfirm(g.id);
    setConfirm(null);
    if (await send({ revoke: g.id })) { toast(`${g.name} removed`); void load(); }
  };

  return (
    <section className="v2-card" style={{ padding: "6px 20px" }}>
      <div className="v2-card-h">
        <h2 className="v2-h2">AI Connections</h2>
        <span className="v2-small">Claude, Codex, Grok and other AI apps post through Rezekii with this connector. Yours only.</span>
      </div>
      {failed ? <p className="v2-muted">Couldn&apos;t load your AI connections. Refresh to try again.</p> : !d ? <p className="v2-muted">Loading…</p> : (
        <div className="ad-list">
          <div className="ad-row">
            <span className="main"><b>Connector Address</b><small style={{ overflowWrap: "anywhere" }}>{d.address}</small></span>
            <button type="button" className="np-btn v2-btn-sm" onClick={() => copy(d.address, "Address")}>Copy</button>
          </div>
          <div className="ad-row">
            <span className="main">
              <b>How To Connect</b>
              <small>Claude: Settings › Connectors › Add Custom Connector, paste the address, then Connect and Allow.</small>
              <small>Codex: <code>codex mcp add rezekii --url {d.address}</code>, then <code>codex mcp login rezekii</code>.</small>
              <small>Grok: Connectors › Custom, paste the address. Apps that only take a key: make an Access Key below and send it as &quot;Authorization: Bearer &lt;key&gt;&quot;.</small>
            </span>
          </div>

          {d.grants.map((g) => (
            <div key={g.id} className="ad-row">
              <span className="main">
                <b>{g.name}</b>
                <small>{g.kind === "key" ? `Access Key ••••${g.hint ?? ""}` : "Connected App"} · Added {when(g.created_at)} · {g.last_used_at ? `Last used ${when(g.last_used_at)}` : "Not used yet"}</small>
              </span>
              <button type="button" className="np-btn v2-btn-sm" style={confirm === g.id ? { background: "var(--red)" } : undefined} onClick={() => void revoke(g)}>
                {confirm === g.id ? "Confirm Remove" : "Remove"}
              </button>
            </div>
          ))}
          {d.grants.length === 0 && <p className="v2-muted" style={{ padding: "13px 0", margin: 0 }}>No AI apps connected yet.</p>}

          {made ? (
            <div className="ad-row">
              <span className="main">
                <b>Your New Access Key</b>
                <small>Copy it now. It won&apos;t be shown again.</small>
                <code style={{ overflowWrap: "anywhere", userSelect: "all", padding: "8px 10px", borderRadius: 10, background: "var(--surface2)" }}>{made}</code>
              </span>
              <button type="button" className="np-btn v2-btn-sm" onClick={() => copy(made, "Key")}>Copy</button>
              <button type="button" className="np-btn v2-btn-sm" style={{ background: "var(--surface2)", color: "var(--text)", boxShadow: "none" }} onClick={() => setMade(null)}>Done</button>
            </div>
          ) : (
            <div className="ad-row">
              <span className="main"><b>Create Access Key</b><small>For AI apps that take a key instead of Connect.</small></span>
              <input className="np-input" style={{ flex: "1 1 180px", minHeight: 36, padding: "6px 12px" }} placeholder="Key name, e.g. Grok API" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              <button type="button" className="np-btn v2-btn-sm" disabled={busy} onClick={() => void createKey()}>{busy ? "Creating…" : "Create Key"}</button>
            </div>
          )}

          <div className="ad-row"><span className="main"><b>Recent Activity</b></span></div>
          {d.actions.map((a, i) => (
            <div key={`${a.at}-${i}`} className="ad-row">
              <span className="main"><b>{TOOL[a.tool] ?? a.tool}</b><small>{a.grant?.name ?? "Removed connection"} · {when(a.at)}{a.note ? ` · ${a.note}` : ""}</small></span>
              <Pill tone={a.ok ? "ok" : "bad"}>{a.ok ? "Done" : "Failed"}</Pill>
            </div>
          ))}
          {d.actions.length === 0 && <p className="v2-muted" style={{ padding: "13px 0", margin: 0 }}>Nothing yet.</p>}
        </div>
      )}
    </section>
  );
}
