"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { TODO } from "@/components/admin/affiliate-creator";
import { fillTemplate, myDay, STAGE_NAME, TEMPLATE_INFO, templatesOf, tierOf, todoFor, type Stage, type TemplateKey } from "@/modules/affiliate/rules.ts";
import { logoutWanted, WARM_DAYS } from "@/modules/affiliate/wa-rules.ts";
import type { AffiliateData, Creator } from "@/modules/affiliate/store.ts";
import type { WaMessage, WaState } from "@/modules/affiliate/wa.ts";

const QUICK: [TemplateKey, string][] = [["T1", "👋 Invite"], ["T2", "🎁 Sample"], ["T3", "📦 Sent"], ["T4", "🎬 Video"], ["T5", "💰 Sales"]];
const STEPS: Stage[] = ["contacted", "replied", "sample", "showcase", "video", "sale"];
const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);
const clock = (at: string) => new Date(at).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
const hour = (h: number) => (h === 0 || h === 24 ? "12am" : h === 12 ? "12pm" : h < 12 ? `${h}am` : `${h - 12}pm`);
const API = "/api/v2/admin/affiliate/wa";
const FILTERS = [["all", "All"], ["unread", "Unread"], ["follow", "Follow up"], ["fav", "Favourites"], ["group", "Groups"]] as const;
type Filter = (typeof FILTERS)[number][0];
const PAGES = [["Chats", "💬"], ["Updates", "◎"], ["Communities", "👥"], ["Calls", "📞"]] as const;
type Page = (typeof PAGES)[number][0];
/** Parts of WhatsApp that this page cannot do yet; they come with the real app on the virtual phone. */
const LATER = "Not connected yet. This works in WhatsApp on the virtual phone.";

/**
 * One WhatsApp area for each BD, laid out like the current WhatsApp on a phone (owner, 21 Dec 2026), and the warm-up between our own numbers.
 * The numbers are run by a program on the office computer; this page shows what it reported and leaves it instructions.
 */
export function WhatsApp({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  // The WhatsApp button on My Creators opens this page on that BD and that creator.
  const query = useSearchParams();
  const [bdId, setBdId] = useState(query.get("bd") ?? "");
  const [creatorId, setCreatorId] = useState(query.get("chat") ?? "");
  const [peerId, setPeerId] = useState("");
  const [warming, setWarming] = useState(false);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Filter>("all");
  // The bottom bar of the phone, and its three-dot menu.
  const [page, setPage] = useState<Page>("Chats");
  const [more, setMore] = useState(false);
  const [key, setKey] = useState<TemplateKey | null>(null);
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(50);
  const [wa, setWa] = useState<WaState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Right-click on a chat: the menu, then one question before anything is removed.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [ask, setAsk] = useState<{ id: string; action: "clear-chat" | "delete-chat" } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const shut = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); };
    window.addEventListener("click", shut);
    window.addEventListener("scroll", shut, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", shut); window.removeEventListener("scroll", shut, true); window.removeEventListener("keydown", key); };
  }, [menu]);
  const bd = active.find((b) => b.id === bdId) ?? active[0];
  // A number that isn't linked shows its QR code straight away, with no button to press.
  const mineNow = wa?.numbers.find((n) => n.bd_id === bd?.id);
  const needQr = !!bd && !warming && !!wa?.online && mineNow?.state !== "connected";
  const waiting = needQr && !mineNow?.qr;
  const qrFor = needQr ? bd.id : "";
  const others = active.filter((b) => b.id !== bd?.id);
  const peer = others.find((b) => b.id === peerId) ?? others[0];
  const chatWith = warming ? (peer ? `&peer=${peer.id}` : "") : creatorId ? `&creator=${creatorId}` : "";
  const url = bd ? `${API}?bd=${bd.id}${chatWith}` : null;

  const load = useCallback(async (from: string, stale: () => boolean = () => false) => {
    const res = await fetch(from, { cache: "no-store" }).catch(() => null);
    if (stale()) return;
    if (res?.ok) { const next = (await res.json()) as WaState; if (!stale()) { setWa(next); setError(""); } }
    else setError("WhatsApp status did not load. Trying again.");
  }, []);
  useEffect(() => {
    if (!url) return;
    let gone = false;
    const go = () => void load(url, () => gone);
    go();
    // Look more often while a QR code is on its way.
    const timer = setInterval(go, waiting ? 1500 : 5000);
    return () => { gone = true; clearInterval(timer); };
  }, [url, load, waiting]);
  useEffect(() => {
    if (!qrFor) return;
    // Only while someone is looking: the office computer keeps a code ready for 3 minutes after each ask.
    const ask = () => { if (document.visibilityState === "visible") void fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bdId: qrFor, action: "qr" }) }).catch(() => null); };
    ask();
    const timer = setInterval(ask, 60_000);
    document.addEventListener("visibilitychange", ask);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", ask); };
  }, [qrFor]);

  if (!bd) return <p className="v2-muted">No active BD yet. Add one under Manager, BD Ranking.</p>;

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bdId: bd.id, ...body }) }).catch(() => null);
    const message = res?.ok ? "" : ((await res?.json().catch(() => null)) as { error?: string } | null)?.error || "That did not save. Please try again.";
    if (url) await load(url);
    setError(message);
    setBusy(false);
    return !message;
  };

  const numberOf = (id: string) => wa?.numbers.find((n) => n.bd_id === id);
  const isOn = (id: string) => numberOf(id)?.state === "connected";
  const connected = isOn(bd.id);
  const mine = data.creators.filter((c) => c.bd_id === bd.id && c.whatsapp);
  const due = (c: Creator) => !!c.next_follow_on && c.next_follow_on <= myDay();
  const find = q.trim().replace(/^@/, "").toLowerCase();
  const shown = mine.filter((c) => (c.id === creatorId || !wa?.hidden.includes(c.id)) && (tab === "all" || (tab === "follow" && due(c))) && (!find || `${c.handle} ${c.name ?? ""}`.toLowerCase().includes(find)));
  const creator = mine.find((c) => c.id === creatorId) ?? null;
  const tier = creator ? tierOf(creator.month_gmv, creator.joined_on) : null;
  const todo = creator ? todoFor(creator, data.settings.protection_days) : null;
  const messages = (wa?.messages ?? []).filter((m) => (warming ? m.peer_bd_id !== null && (m.bd_id === peer?.id || m.peer_bd_id === peer?.id) : m.creator_id === creator?.id));
  const draft = warming ? undefined : [...messages].reverse().find((m) => m.status === "draft");
  const at = creator ? STEPS.indexOf(creator.stage) : -1;
  const leaving = logoutWanted(numberOf(bd.id)?.logout_wanted_at);
  const logout = () => { if (window.confirm(`Log out ${bd.name}'s WhatsApp?`)) void post({ action: "logout" }); };
  const clear = () => { setText(""); setKey(null); };
  const pick = (id: string) => { setBdId(id); setCreatorId(""); setPeerId(""); setQ(""); setTab("all"); setPage("Chats"); setMore(false); setLimit(50); clear(); };
  const fill = (k: TemplateKey) => { setKey(k); if (creator) setText(fillTemplate(templatesOf(data.settings.templates)[k], { Nama: creator.name || creator.handle, BD: bd.name, Komisen: `${data.settings.commission_pct}%` })); };
  const send = async () => { if (creator && (await post({ action: "send", creatorId: creator.id, body: text }))) clear(); };
  const remove = async () => {
    if (!ask || !(await post({ action: ask.action, creatorId: ask.id }))) return;
    if (ask.action === "delete-chat" && ask.id === creatorId) setCreatorId("");
    setAsk(null);
  };
  const initial = (s: string) => s.charAt(0).toUpperCase();
  const bubble = (m: WaMessage) => (
    <p key={m.id} className={`aos-wa-bubble${m.bd_id === bd.id && m.direction === "out" ? " out" : ""}`}>
      {m.body}
      <small>{clock(m.at)}{m.status === "queued" || m.status === "sending" ? " · sending…" : m.status === "failed" ? " · not sent" : ""}</small>
    </p>
  );
  const qr = numberOf(bd.id)?.qr;
  const connect = (
    <section className="aos-wa-empty">
      <h2>Connect <span>{bd.name}</span>&apos;s WhatsApp</h2>
      {qr && numberOf(bd.id)?.state === "qr" ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- a one-off code drawn by the office computer */}
          <img className="aos-wa-qr" src={qr} alt={`QR code to link ${bd.name}'s WhatsApp`} />
          <small>WhatsApp → Linked devices → Link a device</small>
        </>
      ) : (
        <>
          <div className="aos-wa-qr wait">{wa && !wa.online ? "Office computer offline" : "Getting QR code…"}</div>
          {wa && !wa.online && <small>The office computer is not linked to this page yet.</small>}
        </>
      )}
    </section>
  );
  const warm = wa?.warm;
  const linked = active.filter((b) => isOn(b.id)).length;
  const day = warm?.warm_since ? Math.min(WARM_DAYS, Math.floor((Date.now() - Date.parse(warm.warm_since)) / 86_400_000) + 1) : 0;
  const setting = (k: "daily_limit" | "from_hour" | "to_hour" | "gap_min" | "gap_max", label: string, options: number[], show: (n: number) => string) => warm && (
    <label>{label}
      <select value={warm[k]} disabled={busy} onChange={(e) => void post({ action: "warm-settings", ...warm, [k]: Number(e.target.value) })}>
        {[...new Set([...options, warm[k]])].sort((a, b) => a - b).map((o) => <option key={o} value={o}>{show(o)}</option>)}
      </select>
    </label>
  );
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const stop = <button type="button" className="aos-wa-stop" disabled={busy} onClick={() => void post({ action: "stop" })}>■ Stop all</button>;

  return (
    <>
      <header className="aos-wa-title">
        <div>
          <div className="aos-eye">BD view</div>
          <h1>{warming ? <>Warm <span>Up</span></> : <>Whats<span>App</span></>}</h1>
          {!warming && <p className="aos-wa-who">{bd.name}</p>}
        </div>
        <button type="button" className={warming ? "ad-btn-ghost" : "aos-wa-warm"} onClick={() => { setWarming(!warming); setCreatorId(""); clear(); }}>{warming ? "← Back to chats" : "🔥 Warm Up"}</button>
      </header>
      <div className="aos-wa-bds" role="tablist" aria-label="BD">
        {active.map((b, i) => (
          <button key={b.id} type="button" role="tab" aria-selected={b.id === bd.id} className={`aos-wa-bd c${i % 3}${b.id === bd.id ? " on" : ""}`} onClick={() => pick(b.id)}>
            <span className="num">{i + 1}</span>
            <span><b>{b.name}</b><small>{isOn(b.id) ? "● Connected" : "○ Not connected"}</small></span>
          </button>
        ))}
      </div>
      {error && <p className="aos-wa-error" role="alert">{error}</p>}
      {(warming || connected) && (
        <div className="aos-wa-controls">
          {warming ? (
            <>
              <label className="aos-wa-switch"><input type="checkbox" checked={!!warm?.warm_on} disabled={busy || !warm || (!warm.warm_on && linked < 2)} onChange={(e) => void post({ action: "warm", on: e.target.checked })} />Warm up</label>
              {setting("daily_limit", "Daily limit", [5, 10, 15, 20, 30], (n) => `${n} msgs`)}
              {setting("from_hour", "From", range(6, 22), hour)}
              {setting("to_hour", "To", range(7, 23), hour)}
              {setting("gap_min", "Gap from", [5, 8, 10, 15, 30], (n) => `${n} min`)}
              {setting("gap_max", "Gap to", [15, 25, 30, 45, 60], (n) => `${n} min`)}
            </>
          ) : (
            <label className="aos-wa-switch"><input type="checkbox" checked={!!numberOf(bd.id)?.drafts} disabled={busy} onChange={(e) => void post({ action: "drafts", on: e.target.checked })} />Reply drafts</label>
          )}
          {stop}
          {!warming && <button type="button" className="ad-btn-ghost" disabled={busy || leaving || !wa?.online} onClick={logout}>{leaving ? "Logging out…" : "Log out"}</button>}
        </div>
      )}
      {warming ? (
        linked < 2 || !peer ? (
          <div className="aos-wa solo">
            <section className="aos-wa-empty">
              <h2>Connect at least <span>2 numbers</span></h2>
              {warm?.warm_on && stop}
              <button type="button" className="aos-wa-go" onClick={() => setWarming(false)}>Back to chats</button>
            </section>
          </div>
        ) : (
          <div className="aos-wa open">
            <section className="aos-wa-side">
              <div className="aos-wa-list">
                {others.map((b) => (
                  <button key={b.id} type="button" className={`aos-wa-chat${b.id === peer.id ? " on" : ""}`} onClick={() => setPeerId(b.id)}>
                    <span className="aos-wa-face">{active.indexOf(b) + 1}</span>
                    <span><b>{b.name}</b><small>{isOn(b.id) ? "Connected" : "Not connected"}</small></span>
                  </button>
                ))}
              </div>
            </section>
            <section className="aos-wa-main">
              <div className="aos-wa-head"><span className="aos-wa-face">{active.indexOf(peer) + 1}</span><span><b>{bd.name} ↔ {peer.name}</b><small>Our own numbers</small></span></div>
              <div className={`aos-wa-msgs${messages.length ? " list" : ""}`}>{messages.length ? messages.map(bubble) : <span>No warm-up messages yet.</span>}</div>
            </section>
            <section className="aos-wa-info">
              <div className="aos-wa-tier"><small>TODAY · {bd.name}</small><strong>{wa?.today ?? 0}/{warm?.daily_limit ?? 10}</strong><small>messages sent</small></div>
              <p className="aos-wa-next">{day ? `Day ${day} of ${WARM_DAYS}` : "Not started"}</p>
            </section>
          </div>
        )
      ) : (
        <div className="aos-wp">
          <div className="aos-wp-phone">
            {creator ? (
              <>
                <div className="aos-wp-top chat">
                  <button type="button" aria-label="Back to chats" onClick={() => { setCreatorId(""); clear(); }}>←</button>
                  <span className="aos-wa-face">{initial(creator.name || creator.handle)}</span>
                  <span className="who"><b>{creator.name || `@${creator.handle}`}</b><small>@{creator.handle}</small></span>
                  <button type="button" disabled title={LATER} aria-label="Video call">📹</button>
                  <button type="button" disabled title={LATER} aria-label="Voice call">📞</button>
                </div>
                <div className="aos-wp-msgs">
                  {messages.some((m) => m.status !== "draft") ? messages.filter((m) => m.status !== "draft").map(bubble) : <span className="aos-wp-pill">{connected ? "No messages yet." : `${bd.name}'s number is not connected.`}</span>}
                </div>
                {draft && (
                  <div className="aos-wa-draft">
                    <small>DRAFT · not sent</small>
                    <p>{draft.body}</p>
                    <button type="button" className="aos-wa-go" disabled={busy || !connected} onClick={() => void post({ action: "send", creatorId: creator.id, body: draft.body, draftId: draft.id })}>Send</button>
                    <button type="button" className="ad-btn-ghost" disabled={busy} onClick={async () => { const body = draft.body; if (await post({ action: "discard", draftId: draft.id })) setText(body); }}>Edit</button>
                    <button type="button" className="ad-btn-ghost" disabled={busy} onClick={() => void post({ action: "discard", draftId: draft.id })}>Discard</button>
                  </div>
                )}
                <div className="aos-wp-send">
                  <div className="in">
                    <span aria-hidden>🙂</span>
                    <textarea rows={text ? 5 : 1} aria-label="Message" value={text} maxLength={4000} placeholder="Message" onChange={(e) => setText(e.target.value)} />
                    <button type="button" disabled title={LATER} aria-label="Attach">📎</button>
                    <button type="button" disabled title={LATER} aria-label="Camera">📷</button>
                  </div>
                  {text.trim()
                    ? <button type="button" className="round" aria-label="Send" disabled={busy || !connected} onClick={() => void send()}>➤</button>
                    : <button type="button" className="round" disabled title={LATER} aria-label="Voice message">🎤</button>}
                </div>
              </>
            ) : (
              <>
                <div className="aos-wp-top">
                  <b className={page === "Chats" ? "brand" : ""}>{page === "Chats" ? "WhatsApp" : page}</b>
                  <button type="button" disabled title={LATER} aria-label="Camera">📷</button>
                  <button type="button" aria-label="Menu" aria-expanded={more} onClick={() => setMore(!more)}>⋮</button>
                </div>
                {more && (
                  <div className="aos-wp-more">
                    <button type="button" disabled={busy || leaving || !connected || !wa?.online} onClick={() => { setMore(false); logout(); }}>{leaving ? "Logging out…" : "Log out"}</button>
                    {["New group", "New broadcast", "Linked devices", "Starred", "Settings"].map((x) => <button key={x} type="button" disabled title={LATER}>{x}</button>)}
                  </div>
                )}
                {page === "Chats" ? (
                  <>
                    <label className="aos-wp-search"><Icon name="search" size={15} /><input aria-label="Search creator" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
                    <div className="aos-wp-chips">
                      {FILTERS.map(([v, l]) => <button key={v} type="button" className={tab === v ? "on" : ""} onClick={() => setTab(v)}>{l}</button>)}
                    </div>
                    <div className="aos-wp-list">
                      {shown.slice(0, limit).map((c) => (
                        <button key={c.id} type="button" className="aos-wp-row" onClick={() => { setCreatorId(c.id); clear(); }} onContextMenu={(e) => { e.preventDefault(); setMenu({ id: c.id, x: Math.min(e.clientX, window.innerWidth - 232), y: Math.min(e.clientY, window.innerHeight - 110) }); }}>
                          <span className="aos-wa-face">{initial(c.name || c.handle)}</span>
                          <span className="who"><b>{c.name || `@${c.handle}`}</b><small>{due(c) ? "Follow up due" : STAGE_NAME[c.stage]}</small></span>
                          <em>{tierOf(c.month_gmv, c.joined_on) ?? ""}</em>
                        </button>
                      ))}
                      {!shown.length && <p className="aos-wa-none">{tab === "fav" || tab === "group" ? LATER : tab === "unread" ? "No unread messages." : tab === "follow" ? "No follow-up due." : mine.length ? "No creators match." : `${bd.name}'s creators with WhatsApp show here.`}</p>}
                      {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit})</button>}
                    </div>
                  </>
                ) : (
                  <div className="aos-wp-list"><p className="aos-wa-none">{LATER}</p></div>
                )}
                <nav className="aos-wp-nav">
                  {PAGES.map(([p, icon]) => <button key={p} type="button" className={page === p ? "on" : ""} onClick={() => { setPage(p); setMore(false); }}><i aria-hidden>{icon}</i>{p}</button>)}
                </nav>
              </>
            )}
          </div>
          {creator ? (
            <section className="aos-wp-side">
              {!connected && <button type="button" className="aos-wa-go" onClick={() => setCreatorId("")}>Connect WhatsApp</button>}
              <div className="aos-wa-tier">
                <small>{[tier ? `TIER ${tier}` : "NO TIER", creator.level ? `Lv ${creator.level}` : null, creator.category].filter(Boolean).join(" · ")}</small>
                <strong>{rm(creator.month_gmv)}</strong>
                <small>Sales this month</small>
              </div>
              <ol className="aos-wa-steps">
                {STEPS.map((s, i) => <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>{STAGE_NAME[s]}</li>)}
              </ol>
              <p className="aos-wa-next">⏰ Next: {todo ? TODO[todo].name : creator.next_follow_on ? `follow up on ${creator.next_follow_on}` : "nothing due"}</p>
              <div className="aos-wa-quick">
                {QUICK.map(([k, label]) => <button key={k} type="button" title={TEMPLATE_INFO[k].name} className={k === key ? "on" : ""} onClick={() => fill(k)}>{label}</button>)}
              </div>
              <button type="button" className="ad-btn-ghost" onClick={() => onOpen(creator.id)}>Open profile</button>
            </section>
          ) : (
            !connected && <section className="aos-wp-side wide">{connect}</section>
          )}
        </div>
      )}
      {menu && (
        <div className="aos-wa-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitem" onClick={() => setAsk({ id: menu.id, action: "clear-chat" })}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M7 21h13M5 13l8-8 6 6-8 8H8l-3-3a2 2 0 0 1 0-3zM9 9l6 6" /></svg>Clear chat history
          </button>
          <button type="button" role="menuitem" className="red" onClick={() => setAsk({ id: menu.id, action: "delete-chat" })}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>Delete chat
          </button>
        </div>
      )}
      {ask && (
        <div className="aos-wa-mask" onClick={() => setAsk(null)}>
          <div className="aos-wa-ask" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <b>{ask.action === "clear-chat" ? "Clear chat history?" : "Delete chat?"}</b>
            <div>
              <button type="button" className="ad-btn-ghost" onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" className="go" disabled={busy} onClick={() => void remove()}>{ask.action === "clear-chat" ? "Clear" : "Delete"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
