"use client";

import { Device } from "./wa-device";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { TODO } from "@/components/admin/affiliate-creator";
import { fillTemplate, myDay, STAGE_NAME, TEMPLATE_INFO, templatesOf, tierOf, todoFor, type Stage, type TemplateKey } from "@/modules/affiliate/rules.ts";
import { LINK_FAILED, logoutWanted, stillWanted } from "@/modules/affiliate/wa-rules.ts";
import type { AffiliateData, Creator } from "@/modules/affiliate/store.ts";
import type { WaMessage, WaNumber, WaState } from "@/modules/affiliate/wa.ts";
import type { Chat } from "@/modules/affiliate/wa-rules.ts";

const QUICK: [TemplateKey, string][] = [["T2", "🎁 Sample"], ["T3", "📦 Sent"], ["T4", "🎬 Video"], ["T5", "💰 Sales"]];
const STEPS: Stage[] = ["contacted", "replied", "sample", "showcase", "video", "sale"];
const rm = (n: number | null) => (n === null ? "—" : `RM ${n.toLocaleString("en-MY", { maximumFractionDigits: 0 })}`);
const clock = (at: string) => new Date(at).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
const hour = (h: number) => (h === 0 || h === 24 ? "12am" : h === 12 ? "12pm" : h < 12 ? `${h}am` : `${h - 12}pm`);
const EMOJIS = "😀😃😄😁😆😅😂🤣😊😇🙂😉😍🥰😘😋😎🤗🤝🙏👍👏💪👋❤️💚🔥✨🎉🎁📦🛍️💰🌟✅📹🎬📲".match(/\p{Extended_Pictographic}(?:\uFE0F)?/gu) ?? [];
const API = "/api/v2/admin/affiliate/wa";
const FILTERS = [["all", "All"], ["unread", "Unread"], ["follow", "Follow up"], ["creator", "Creators"], ["person", "Others"], ["group", "Groups"], ["broadcast", "Broadcast"], ["status", "Status"]] as const;
const KIND_TAG: Record<string, string> = { person: "Other contact", group: "Group", broadcast: "Broadcast", status: "Status" };
type Filter = (typeof FILTERS)[number][0];
/** Parts of WhatsApp that this page cannot do yet. */
const LATER = "Not available yet.";
const PROXY_ERROR: Record<string, string> = {
  no_connect: "This IP did not connect. Check the address and password. No code until it works.",
  same_ip: "Another BD already uses this IP. Each BD needs its own.",
};

/** The IP this BD's number goes out through. Keyed by BD, so what was typed never moves to another one. */
function IpCard({ n, busy, save }: { n: WaNumber | undefined; busy: boolean; save: (v: Record<string, string>) => Promise<boolean> }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const saved: Record<string, string> = { type: n?.proxy_type ?? "socks5", host: n?.proxy_host ?? "", port: String(n?.proxy_port ?? ""), user: n?.proxy_user ?? "", password: "" };
  const v = (k: string) => typed[k] ?? saved[k];
  const set = (k: string) => (e: { target: { value: string } }) => setTyped({ ...typed, [k]: e.target.value });
  const locked = n?.state === "connected";
  const testing = !!n?.proxy_host && !n.proxy_ip && !n.proxy_error && stillWanted(n.proxy_wanted_at);
  const unanswered = !!n?.proxy_host && !n.proxy_ip && !n.proxy_error && !testing;
  const country = n?.proxy_country === "MY" ? "Malaysia" : n?.proxy_country;
  return (
    <form className="aos-wp-ip" onSubmit={(e) => { e.preventDefault(); void save({ type: v("type"), host: v("host"), port: v("port"), user: v("user"), password: v("password") }).then((ok) => { if (ok) setTyped({}); }); }}>
      <b>IP address</b>
      <label>Type
        <select value={v("type")} onChange={set("type")} disabled={locked}><option value="socks5">SOCKS5</option><option value="http">HTTP</option></select>
      </label>
      <label>Address<input value={v("host")} onChange={set("host")} disabled={locked} placeholder="Leave empty = office network" autoComplete="off" /></label>
      <label>Port<input value={v("port")} onChange={set("port")} disabled={locked} inputMode="numeric" autoComplete="off" /></label>
      <label>Username<input value={v("user")} onChange={set("user")} disabled={locked} autoComplete="off" /></label>
      <label>Password<input type="password" value={v("password")} onChange={set("password")} disabled={locked} autoComplete="new-password" placeholder={n?.proxy_user ? "Saved. Leave empty to keep it" : ""} /></label>
      {!locked && <button type="submit" disabled={busy || testing}>{testing ? "Testing…" : "Save and test"}</button>}
      {n?.proxy_ip && <p className="ok">✓ {locked ? "Connected through" : "IP works:"} {n.proxy_ip}{country ? ` (${country})` : ""}{locked ? "" : ". Put the same IP in this BD's emulator."}</p>}
      {n?.proxy_error && <p className="bad">✕ {PROXY_ERROR[n.proxy_error] ?? PROXY_ERROR.no_connect}</p>}
      {unanswered && <p className="bad">The office computer did not answer. Save again.</p>}
      {locked && <p>To change the IP, log out first.</p>}
      {!n?.proxy_host && !locked && <p>Empty means the office network.</p>}
    </form>
  );
}

const listTime = (at: string) => {
  const day = (d: Date) => d.toLocaleDateString("en-MY", { day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });
  return day(new Date(at)) === day(new Date()) ? new Date(at).toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }) : day(new Date(at));
};

/**
 * One WhatsApp area for each BD, laid out like WhatsApp on a phone (owner, 21 Dec 2026): linked by phone number and code,
 * and only for replying. Warm-up and first contact happen on the phones themselves.
 * The numbers are run by a program on the office computer; this page shows what it reported and leaves it instructions.
 */
export function WhatsApp({ data, onOpen }: { data: AffiliateData; onOpen: (id: string) => void }) {
  const active = data.bds.filter((b) => b.active);
  // The WhatsApp button on My Creators opens this page on that BD and that creator.
  const query = useSearchParams();
  const [bdId, setBdId] = useState(query.get("bd") ?? "");
  const [creatorId, setCreatorId] = useState(query.get("chat") ?? "");
  const [phone, setPhone] = useState("");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Filter>("all");
  // The phone's three-dot menu.
  const [more, setMore] = useState(false);
  const [emoji, setEmoji] = useState(false);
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
  const url = bd ? `${API}?bd=${bd.id}${creatorId ? `&creator=${creatorId}` : ""}` : null;

  const load = useCallback(async (from: string, stale: () => boolean = () => false) => {
    const res = await fetch(from, { cache: "no-store" }).catch(() => null);
    if (stale()) return;
    if (res?.ok) { const next = (await res.json()) as WaState; if (!stale()) { setWa(next); setError(""); } }
    else setError("WhatsApp status did not load. Trying again.");
  }, []);
  const jobs = !!wa?.numbers.some((n) => n.state !== "connected" && (stillWanted(n.link_wanted_at) || (!n.proxy_ip && !n.proxy_error && stillWanted(n.proxy_wanted_at))));
  useEffect(() => {
    if (!url) return;
    let gone = false;
    const go = () => void load(url, () => gone);
    go();
    const timer = setInterval(go, jobs ? 1500 : 5000);
    return () => { gone = true; clearInterval(timer); };
  }, [url, load, jobs]);

  // The open chat counts as read, also for what arrives while it is open.
  const unreadHere = wa?.chats.find((c) => c.creator_id === creatorId)?.unread ?? 0;
  useEffect(() => {
    if (!unreadHere || !bd?.id || !creatorId) return;
    void fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "read", bdId: bd.id, creatorId }) }).catch(() => null);
  }, [unreadHere, bd?.id, creatorId]);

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
  // Every chat of the number: a creator's, or another contact, a group, a broadcast or status.
  const chats = (wa?.chats ?? []).flatMap((chat) => {
    if (chat.kind !== "creator") return [{ chat, c: null as Creator | null, title: chat.name || (chat.creator_id.startsWith("k:") ? chat.creator_id.slice(2).split("@")[0] : "") }];
    const c = mine.find((x) => x.id === chat.creator_id);
    return c ? [{ chat, c, title: c.name || `@${c.handle}` }] : [];
  });
  const unreadChats = chats.filter((x) => x.chat.unread).length;
  const shown = chats.filter(({ chat, c, title }) => (tab === "all" || (tab === "unread" && chat.unread > 0) || (tab === "follow" && !!c && due(c)) || tab === chat.kind) && (!find || `${c?.handle ?? ""} ${title}`.toLowerCase().includes(find)));
  const creator = mine.find((c) => c.id === creatorId) ?? null;
  // A chat that is not a creator: shown read-only.
  const other = creator ? null : chats.find((x) => x.c === null && x.chat.creator_id === creatorId) ?? null;
  const draftRow = creator && !find && tab === "all" && !chats.some((x) => x.c?.id === creator.id) ? creator : null;
  const tier = creator ? tierOf(creator.month_gmv, creator.joined_on) : null;
  const todo = creator ? todoFor(creator, data.settings.protection_days) : null;
  // The server's last answer may still be for the chat opened before this one.
  const messages = (wa?.messages ?? []).filter((m) => (creator ? m.creator_id === creator.id : other ? !m.creator_id && `k:${m.chat_key}` === creatorId : false));
  const at = creator ? STEPS.indexOf(creator.stage) : -1;
  const leaving = logoutWanted(numberOf(bd.id)?.logout_wanted_at);
  const logout = () => { if (window.confirm(`Log out ${bd.name}'s WhatsApp?`)) void post({ action: "logout" }); };
  const clear = () => { setText(""); setKey(null); setEmoji(false); };
  const pick = (id: string) => { setBdId(id); setCreatorId(""); setQ(""); setTab("all"); setPhone(""); setMore(false); setLimit(50); clear(); };
  const fill = (k: TemplateKey) => { setKey(k); if (creator) setText(fillTemplate(templatesOf(data.settings.templates)[k], { Nama: creator.name || creator.handle, BD: bd.name, Komisen: `${data.settings.commission_pct}%` })); };
  const send = async () => { const to = creator?.id ?? (other && (other.chat.kind === "person" || other.chat.kind === "group") ? other.chat.creator_id : ""); if (to && (await post({ action: "send", creatorId: to, body: text }))) clear(); };
  const remove = async () => {
    if (!ask || !(await post({ action: ask.action, creatorId: ask.id }))) return;
    if (ask.action === "delete-chat" && ask.id === creatorId) setCreatorId("");
    setAsk(null);
  };
  const initial = (s: string) => s.charAt(0).toUpperCase();
  const photos = wa?.photos ?? {};
  /** Round face: the WhatsApp profile photo when we have one, otherwise the first letter. */
  const face = (name: string, contact?: string | null, cls = "") => {
    const url = contact ? photos[contact.startsWith("k:") ? contact.slice(2) : contact.replace(/\D/g, "") || contact] : undefined;
    return <span className={`aos-wa-face${cls ? ` ${cls}` : ""}`}>{url ? <img src={url} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}<span className="ltr">{initial(name)}</span></span>;
  };
  const bubble = (m: WaMessage) => (
    <p key={m.id} className={`aos-wa-bubble${m.bd_id === bd.id && m.direction === "out" ? " out" : ""}`}>
      {m.body}
      <small>{clock(m.at)}{m.status === "queued" || m.status === "sending" ? " · sending…" : m.status === "failed" ? " · not sent" : ""}</small>
    </p>
  );
  const mineNow = numberOf(bd.id);
  const linking = !connected && stillWanted(mineNow?.link_wanted_at);
  const code = linking ? mineNow?.pair_code : null;
  const untested = !!mineNow?.proxy_host && !mineNow.proxy_ip;
  const link = () => void post({ action: "link", phone: phone || mineNow?.link_phone || "" });
  // The sign-in screens of the phone: the number first, then the code to type on that phone.
  const connect = (
    <div className="aos-wp-link">
      <h2>WhatsApp {bd.name}</h2>
      {wa && !wa.online && <p className="warn">The office computer is offline.</p>}
      {code ? (
        <>
          <p>Enter this code on your phone</p>
          <strong>{code.slice(0, 4)}-{code.slice(4)}</strong>
          <small>WhatsApp → Linked devices → Link a device → Link with phone number instead</small>
          <p>Waiting… The code changes by itself. Always use the one shown now.</p>
          <button type="button" className="alt" disabled={busy} onClick={link}>Get a new code</button>
        </>
      ) : (
        <>
          <label>Phone number
            <input inputMode="tel" autoComplete="off" placeholder="012-345 6789" value={phone || (mineNow?.link_phone ? `+${mineNow.link_phone}` : "")} onChange={(e) => setPhone(e.target.value)} />
          </label>
          {mineNow?.link_error && <p className="warn">{LINK_FAILED}</p>}
          <button type="button" className="go" disabled={busy || linking || untested || !(phone || mineNow?.link_phone)} onClick={link}>{linking ? "Getting code…" : "Next"}</button>
        </>
      )}
    </div>
  );
  return (
    <>
      <header className="aos-wa-title">
        <div>
          <div className="aos-eye">BD view</div>
          <h1>Whats<span>App</span></h1>
          <p className="aos-wa-who">{bd.name}</p>
        </div>
        <Device key={bd.id} bd={bd} sync={!wa ? "Checking..." : !wa.online ? "Offline" : connected ? "Connected" : "Not linked"} />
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
        <div className="aos-wp">
          <div className={`aos-wp-phone aos-wp-web${creator || other ? " open" : ""}${!creator && !other && wa && !connected ? " solo" : ""}`}>
            {!creator && !other && wa && !connected ? connect : (
              <>
                <div className="aos-wp-pane">
                  <div className="aos-wp-top">
                    {face(bd.name, "me", "me")}
                    <small className="aos-wp-status" title={mineNow?.proxy_ip ?? ""}>{connected ? "● Connected" : "○ Not connected"}</small>
                    <button type="button" aria-label="Menu" aria-expanded={more} onClick={() => setMore(!more)}>⋮</button>
                  </div>
                  {more && (
                    <div className="aos-wp-more">
                      <button type="button" disabled={busy || leaving || !connected || !wa?.online} onClick={() => { setMore(false); logout(); }}>{leaving ? "Logging out…" : "Log out"}</button>
                      {["Linked devices", "Starred", "Settings"].map((x) => <button key={x} type="button" disabled title={LATER}>{x}</button>)}
                    </div>
                  )}
                  <label className="aos-wp-search"><Icon name="search" size={15} /><input aria-label="Search creator" placeholder="Search or start a new chat" value={q} onChange={(e) => setQ(e.target.value)} /></label>
                  <div className="aos-wp-chips">
                    {FILTERS.map(([v, l]) => <button key={v} type="button" className={tab === v ? "on" : ""} onClick={() => setTab(v)}>{l}{v === "unread" && unreadChats ? ` ${unreadChats}` : ""}</button>)}
                  </div>
                  <div className="aos-wp-list">
                    {draftRow && (
                      <button type="button" className="aos-wp-row active" onClick={() => undefined}>
                        {face(draftRow.name || draftRow.handle, draftRow.whatsapp)}
                        <span className="who"><b>{draftRow.name || `@${draftRow.handle}`}</b><small>Type a message to start</small></span>
                      </button>
                    )}
                    {shown.slice(0, limit).map(({ chat, c, title }) => (
                      <button key={chat.creator_id} type="button" className={`aos-wp-row${chat.creator_id === creatorId ? " active" : ""}`} onClick={() => { setCreatorId(chat.creator_id); clear(); }} onContextMenu={(e) => { e.preventDefault(); setMenu({ id: chat.creator_id, x: Math.min(e.clientX, window.innerWidth - 232), y: Math.min(e.clientY, window.innerHeight - 110) }); }}>
                        {face(title || "?", c?.whatsapp ?? chat.creator_id)}
                        <span className="who"><b>{title}{!c && <em className="aos-wp-kind">{KIND_TAG[chat.kind]}</em>}</b><small>{chat.direction === "out" && chat.body ? "✓ " : ""}{chat.body}</small></span>
                        <span className={`meta${chat.unread ? " new" : ""}`}>{listTime(chat.at)}{chat.unread > 0 && <i>{chat.unread}</i>}</span>
                      </button>
                    ))}
                    {!shown.length && !draftRow && <p className="aos-wa-none">{tab === "unread" ? "No unread messages." : tab === "follow" ? "No follow-up due." : chats.length ? "No chats match." : "Chats show here when someone writes."}</p>}
                    {shown.length > limit && <button type="button" className="ad-btn-ghost" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit})</button>}
                  </div>
                </div>
                <div className="aos-wp-chatpane">
                  {other && (
                    <>
                      <div className="aos-wp-top chat">
                        <button type="button" className="back" aria-label="Back to chats" onClick={() => { setCreatorId(""); clear(); }}>←</button>
                        {face(other.title || "?", other.chat.creator_id)}
                        <span className="who"><b>{other.title}</b><small>{KIND_TAG[other.chat.kind]}</small></span>
                      </div>
                      <div className="aos-wp-msgs">
                        {messages.length ? messages.map((m) => (
                          <p key={m.id} className={`aos-wa-bubble${m.direction === "out" ? " out" : ""}`}>
                            {m.direction === "in" && m.sender && other.chat.kind === "group" && <strong className="aos-wp-sender">{m.sender}</strong>}
                            {m.body}
                            <small>{clock(m.at)}</small>
                          </p>
                        )) : <span className="aos-wp-pill">No messages yet.</span>}
                      </div>
                      {emoji && connected && (other.chat.kind === "person" || other.chat.kind === "group") && (
                        <div className="aos-wp-emoji" role="listbox" aria-label="Emoji">
                          {EMOJIS.map((e) => <button key={e} type="button" onClick={() => setText((t) => t + e)}>{e}</button>)}
                        </div>
                      )}
                      {!connected ? <p className="aos-wp-lock">{bd.name}'s number is not connected.</p> : other.chat.kind !== "person" && other.chat.kind !== "group"
                        ? <p className="aos-wp-lock">{other.chat.kind === "status" ? "Status updates are view only." : "Broadcasts are view only."}</p>
                        : <div className="aos-wp-send">
                          <div className="in">
                            <button type="button" aria-label="Emoji" className={emoji ? "on" : ""} onClick={() => setEmoji(!emoji)}>🙂</button>
                            <textarea rows={text ? 5 : 1} aria-label="Message" value={text} maxLength={4000} placeholder="Type a message" onChange={(e) => setText(e.target.value)} />
                            <button type="button" disabled title={LATER} aria-label="Attach">📎</button>
                          </div>
                          {text.trim()
                            ? <button type="button" className="round" aria-label="Send" disabled={busy || !connected} onClick={() => void send()}>➤</button>
                            : <button type="button" className="round" disabled title={LATER} aria-label="Voice message">🎤</button>}
                        </div>}
                    </>
                  )}
                  {other ? null : creator ? (
                    <>
                      <div className="aos-wp-top chat">
                        <button type="button" className="back" aria-label="Back to chats" onClick={() => { setCreatorId(""); clear(); }}>←</button>
                        {face(creator.name || creator.handle, creator.whatsapp)}
                        <span className="who"><b>{creator.name || `@${creator.handle}`}</b><small>@{creator.handle}{creator.whatsapp ? ` · ${creator.whatsapp}` : ""}</small></span>
                      </div>
                      <div className="aos-wp-msgs">
                        {messages.length ? messages.map(bubble) : <span className="aos-wp-pill">{connected ? "No messages yet." : `${bd.name}'s number is not connected.`}</span>}
                      </div>
                      {emoji && connected && (
                        <div className="aos-wp-emoji" role="listbox" aria-label="Emoji">
                          {EMOJIS.map((e) => <button key={e} type="button" onClick={() => setText((t) => t + e)}>{e}</button>)}
                        </div>
                      )}
                      {!connected ? <p className="aos-wp-lock">{bd.name}'s number is not connected.</p> : <div className="aos-wp-send">
                        <div className="in">
                          <button type="button" aria-label="Emoji" className={emoji ? "on" : ""} onClick={() => setEmoji(!emoji)}>🙂</button>
                          <textarea rows={text ? 5 : 1} aria-label="Message" value={text} maxLength={4000} placeholder="Type a message" onChange={(e) => setText(e.target.value)} />
                          <button type="button" disabled title={LATER} aria-label="Attach">📎</button>
                        </div>
                        {text.trim()
                          ? <button type="button" className="round" aria-label="Send" disabled={busy || !connected} onClick={() => void send()}>➤</button>
                          : <button type="button" className="round" disabled title={LATER} aria-label="Voice message">🎤</button>}
                      </div>}
                    </>
                  ) : (
                    <div className="aos-wp-empty"><b>WhatsApp for {bd.name}</b><span>Pick a chat on the left. Rezekii is a linked device, like WhatsApp Web, so the phone stays online as well.</span></div>
                  )}
                </div>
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
          ) : other ? (
            <section className="aos-wp-side">
              <div className="aos-wa-tier">
                <small>{KIND_TAG[other.chat.kind].toUpperCase()}</small>
                <strong>{other.title}</strong>
                <small>Not in the creator list, so there is no sales or progress here.</small>
              </div>
            </section>
          ) : wa ? <IpCard key={bd.id} n={mineNow} busy={busy} save={(v) => post({ action: "proxy", ...v })} /> : null}
        </div>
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
