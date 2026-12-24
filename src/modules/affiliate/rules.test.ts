import { test } from "node:test";
import assert from "node:assert/strict";
import { amount, cleanHandle, cleanPhone, readCreator, readImport, tierOf , readContact, todoFor, overviewOf, fillTemplate, templatesOf, unfilled, type Stage, ttProducts, ttStats, sampleGroup, followUp, cleanTracking, topCategory, addMonths, reached, readTarget } from "./rules.ts";
import { instanceOf, readSync, readProxy, logoutWanted, waPhone, chatsOf } from "./wa-rules.ts";

test("tiers follow this month's sales", () => {
  assert.deepEqual([100_000, 99_999.99, 10_000, 9_999, 1_000, 999, 0].map((g) => tierOf(g, null)), ["S", "A", "A", "B", "B", "C", "C"]);
  assert.equal(tierOf(null, null), "N"); // no sales figure yet
});

test("N is the first 45 days with us", () => {
  const now = new Date("2026-12-17T12:00:00+08:00");
  assert.equal(tierOf(500_000, "2026-11-03", now), "N"); // day 44
  assert.equal(tierOf(500_000, "2026-11-02", now), "S"); // day 45
  assert.equal(tierOf(null, "2026-12-17", now), "N");
});

test("the same creator written differently is one handle", () => {
  for (const v of ["@Aina.Glow", " aina.glow ", "https://www.tiktok.com/@aina.glow?lang=en"]) assert.equal(cleanHandle(v), "aina.glow");
  assert.equal(cleanHandle("two words"), null);
  assert.equal(cleanHandle(""), null);
});

test("numbers and phones", () => {
  assert.deepEqual(["12,500", "RM12.5k", "1.2M", "", "lots"].map(amount), [12500, 12500, 1200000, null, null]);
  assert.equal(cleanPhone("012-345 6789"), "60123456789");
  assert.equal(cleanPhone("123"), null);
  for (const typed of ["+60 12-345 6789", "60123456789", "+60 012 345 6789"]) assert.equal(cleanPhone(typed), "60123456789", typed);
});

test("a value that can't be read is refused, not dropped", () => {
  for (const bad of [{ followers: "many" }, { level: "9" }, { joined_on: "2026-02-31" }, { joined_on: "2026-13-01" }, { joined_on: "2026-12-17 junk" }, { whatsapp: "12" }]) {
    assert.ok("error" in readCreator({ handle: "aina", ...bad }), JSON.stringify(bad));
  }
});

test("a pasted list keeps good rows and reports the rest", () => {
  const { creators, problems } = readImport('handle,name,month_gmv\r\n@aina,"Aina, KL","RM1,500"\n@AINA,again,\nbad name,x,\n');
  assert.deepEqual(creators.map((c) => [c.handle, c.name, c.month_gmv]), [["aina", "Aina, KL", 1500]]);
  assert.equal(problems.length, 2);
  assert.equal(readImport("name\nAina").creators.length, 0);
  assert.equal(readImport("handle\tfollowers\naina\t2k").creators[0].followers, 2000);
});

test("what the BD has to do today", () => {
  const now = new Date("2026-12-17T06:00:00Z");
  const c = { stage: "contacted" as const, last_contact_at: "2026-12-10T02:00:00Z", next_follow_on: null, bd_since: "2026-12-01T00:00:00Z", month_gmv: 200_000, joined_on: null };
  assert.equal(todoFor(c, 30, now), "checkin");
  assert.equal(todoFor({ ...c, month_gmv: 20_000 }, 30, now), null);
  assert.equal(todoFor({ ...c, next_follow_on: "2026-12-20" }, 30, now), null);
  assert.equal(todoFor({ ...c, next_follow_on: "2026-12-17" }, 30, now), "follow");
  assert.equal(todoFor({ ...c, stage: "new" }, 30, now), "contact");
  assert.equal(todoFor(c, 16, now), "risk");
  assert.equal(todoFor({ ...c, stage: "video", month_gmv: null }, 16, now), null);
});

test("a contact log entry", () => {
  const now = new Date("2026-12-17T06:00:00Z");
  assert.deepEqual(readContact({ channel: "whatsapp", stage: "new" }, "new", now), { channel: "whatsapp", stage: "contacted", note: null, next_follow_on: null });
  assert.deepEqual(readContact({ note: " hi " }, "replied", now), { channel: null, stage: null, note: "hi", next_follow_on: null });
  assert.ok("error" in readContact({ next_follow_on: "2026-12-16" }, "new", now));
  assert.ok("error" in readContact({ stage: "gone" }, "new", now));
});

test("overview counts each step, tiers and each BD", () => {
  const now = new Date("2026-12-17T12:00:00+08:00");
  const c = (stage: Stage, bd_id: string | null, last: string | null, gmv: number | null) => ({ stage, bd_id, last_contact_at: last, month_gmv: gmv, joined_on: null });
  const o = overviewOf([c("new", "a", null, null), c("video", "a", "2026-12-02T03:00:00Z", 20_000), c("sale", "b", "2026-11-02T03:00:00Z", 500), c("replied", null, null, null)], ["a", "b"], now);
  assert.deepEqual(o.funnel, { outreached: 3, replied: 3, requested: 2, posted: 2, sold: 1 });
  assert.equal(o.ranked, 4);
  assert.equal(o.tiers.N, 2); // no sales figure yet
  assert.equal(o.tiers.A, 1);
  assert.equal(o.tiers.C, 1);
  assert.deepEqual(o.bds.map((b) => [b.affiliates, b.posted, b.outreachThisMonth]), [[2, 1, 1], [1, 1, 0]]);
});

test("templates fill what is known and keep the rest visible", () => {
  const got = fillTemplate("Hai {Nama}! {Produk}, {Link}", { Nama: "Aina", Produk: " " });
  assert.equal(got, "Hai Aina! {Produk}, {Link}");
  assert.deepEqual(unfilled(got), ["{Produk}", "{Link}"]);
  assert.equal(templatesOf({ T2: "baru" }).T2, "baru");
  assert.match(templatesOf({}).T1, /\{Link\}/);
});

test("TikTok rows: one line per product, totals added up", () => {
  const row = (campaign_id: string, product_id: string, paid: number, sample_status: string | null, shop = "Kedai A") =>
    ({ username: "a", campaign_id, product_id, product_name: "P" + product_id, shop, paid, videos: 1, lives: 0, sample_status, as_of: "2026-12-1" + campaign_id });
  const rows = [row("1", "x", 10, "RejectCancelled"), row("2", "x", 5.5, "Completed"), row("1", "y", 0, "NotRequested", "Kedai B")];
  assert.deepEqual(ttProducts(rows).map((p) => [p.id, p.paid, p.videos, p.sample]), [["x", 15.5, 2, "Completed"], ["y", 0, 1, null]]);
  assert.deepEqual(ttStats(rows), { paid: 15.5, videos: 3, lives: 0, products: 2, selling: 1, shops: 2, campaigns: 2, samplesDone: 1, samplesWaiting: 0, topShop: "Kedai A", asOf: "2026-12-12" });
});

test("sample statuses fall into the Samples page groups", () => {
  assert.deepEqual(["Pending", "AWAITING_SHIPMENT", "Shipped", "ContentPending", "Completed", "OverdueCancelled"].map(sampleGroup),
    ["pending", "shipping", "shipping", "waiting", "completed", "overdue"]);
  assert.deepEqual(["NotRequested", "RejectCancelled", "", null].map(sampleGroup), [null, null, null, null]);
});

test("category is the one with most of their sales", () => {
  assert.equal(topCategory(["600024"], [{ category_id: "-1", value: "0.9" }, { category_id: "601450", value: "0.1" }, { category_id: "700645", value: "0.3" }]), "Health");
  assert.equal(topCategory(["600024"], null), "Kitchenware");
  assert.equal(topCategory(null, []), null);
});

test("a WhatsApp program's report keeps only what can be read", () => {
  const got = readSync({ numbers: [{ instance: "AI-1", state: "off", code: "k7qm-4xpd" }, { instance: "AI-2", state: "??" }, { instance: "AI-3", state: "off", code: "<b>" }], messages: [{ instance: "AI-1", contact: "+60 12-345 6789", kind: "received", body: " hi ", at: "bad" }, { instance: "AI-1", contact: "", kind: "sent", body: "x" }], results: [{ id: "1" }, { id: 2, ok: true }], proxies: [{ instance: "AI-2", error: "nonsense" }, { instance: "AI-3", error: "link_failed" }] }, new Date("2026-12-18T00:00:00Z"));
  assert.deepEqual(got.numbers, [{ instance: "AI-1", state: "off", phone: null, code: "K7QM4XPD" }, { instance: "AI-3", state: "off", phone: null, code: null }]);
  assert.deepEqual(got.messages, [{ instance: "AI-1", contact: "60123456789", chatKind: "person", chatName: null, sender: null, body: "hi", kind: "received", direction: "in", externalId: null, at: "2026-12-18T00:00:00.000Z" }]);
  assert.deepEqual(got.results, [{ id: 2, ok: true, externalId: null }]);
  assert.deepEqual(got.linkFailed, ["AI-3"]);
  assert.equal(instanceOf("AI 3"), "AI-3");
});

test("other chats, groups, broadcasts and status are kept as chats of their own", () => {
  const got = readSync({ messages: [{ instance: "AI-1", contact: "120363-1@g.us", chatKind: "group", chatName: "Creators MY", sender: "Ali", kind: "received", body: "hi", at: "2026-12-22T00:00:00Z" }, { instance: "AI-1", contact: "status@broadcast", chatKind: "status", kind: "received", body: "x" }] });
  assert.deepEqual(got.messages.map((m) => [m.contact, m.chatKind, m.chatName, m.sender]), [["120363-1@g.us", "group", "Creators MY", "Ali"], ["status@broadcast", "status", null, null]]);
  const log = (id: number, chat_key: string, direction: "in" | "out", body: string) => ({ id, creator_id: null, chat_key, chat_kind: "person" as const, chat_name: "Hii", sender: null, direction, body, status: "received", at: `2026-12-22T0${id}:00:00Z` });
  const chats = chatsOf([log(2, "60175783158", "in", "Hii again"), log(1, "60175783158", "in", "Hii")], new Map());
  assert.deepEqual(chats.map((c) => [c.creator_id, c.kind, c.unread]), [["k:60175783158", "person", 2]]);
});

test("a phone number is read strictly", () => {
  assert.equal(waPhone("012-345 6789"), "60123456789");
  assert.equal(waPhone("+60 12 345 6789"), "60123456789");
  assert.equal(waPhone("123"), null);
});

test("chats list the newest line and what has not been opened", () => {
  const row = (id: number, creator_id: string, direction: "in" | "out", body: string, status = "received") => ({ id, creator_id, chat_key: null, chat_kind: null, chat_name: null, sender: null, direction, body, status, at: `2026-12-21T0${id}:00:00Z` });
  const got = chatsOf([row(5, "a", "out", "unsent", "discarded"), row(4, "a", "in", "two"), row(3, "b", "out", "ok", "sent"), row(2, "a", "in", "one"), row(1, "b", "in", "hi")], new Map([["a", 2], ["b", 1]]));
  assert.deepEqual(got.map((c) => [c.creator_id, c.body, c.unread]), [["a", "two", 1], ["b", "ok", 0]]);
});

test("a delivered sample with no video is chased from day 10 and late after day 14", () => {
  const s = (delivered_on: string, videos = 0) => ({ group: "waiting" as const, videos, lives: 0, track: { delivered_on } });
  assert.deepEqual(followUp(s("2026-12-11"), "2026-12-20"), { days: 9, level: "ok" });
  assert.deepEqual(followUp(s("2026-12-10"), "2026-12-20"), { days: 10, level: "soon" });
  assert.deepEqual(followUp(s("2026-12-05"), "2026-12-20"), { days: 15, level: "late" });
  assert.equal(followUp(s("2026-12-05", 1), "2026-12-20"), null);
  assert.equal(cleanTracking(" jt 123-9 "), "JT123-9");
  assert.equal(cleanTracking("<x>"), null);
});

test("a log out request expires after three minutes", () => {
  const now = Date.parse("2026-12-19T10:00:00Z");
  assert.equal(logoutWanted("2026-12-19T09:58:00Z", now), true);
  assert.equal(logoutWanted("2026-12-19T09:56:00Z", now), false);
  assert.equal(logoutWanted(null, now), false);
});

test("monthly targets: empty is no target, and progress counts only that month", () => {
  assert.deepEqual(readTarget({ sales: "50,000", creators: "30" }), { sales: 50000, creators: 30, samples: null, posted: null });
  assert.equal(readTarget({ posted: "1.5" }), null);
  assert.equal(readTarget({ sales: "-1" }), null);
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  const mine = [{ bd_since: "2026-11-30T17:00:00Z", sent: 2, month: { paid: 10.4, videos: 1, lives: 0 } }, { bd_since: "2026-11-01T00:00:00Z", month: null }];
  assert.deepEqual(reached(mine, "2026-12"), { sales: 10, creators: 1, samples: 2, posted: 1 });
});

test("IP settings: empty means office network, and a wrong field is named", () => {
  assert.equal(readProxy({ type: "socks5", host: "", port: "", user: "", password: "" }), null);
  assert.deepEqual(readProxy({ host: " 203.0.113.25 ", port: "1080", user: "a", password: "b" }), { type: "socks5", host: "203.0.113.25", port: 1080, user: "a", password: "b" });
  assert.match(String(readProxy({ host: "http://x", port: "1080" })), /IP address/);
  assert.match(String(readProxy({ host: "203.0.113.25", port: "99999" })), /port/);
});

test("IP test results: an unreadable address counts as not connected", () => {
  const out = readSync({ proxyTests: [{ instance: "A", id: "2026-12-21T00:00:00+00:00", ip: "203.0.113.25", country: "my" }, { instance: "B", id: "x", ip: "<b>" }] });
  assert.deepEqual(out.proxyTests.map((t) => [t.instance, t.ip, t.country]), [["A", "203.0.113.25", "MY"], ["B", null, null]]);
});
test("group metadata works without a message, scopes names by instance and ignores placeholders", () => {
  const group = { instance: "BD2", contact: "120363-1@g.us", name: "Team" };
  const got = readSync({ groupNames: [
    group, { ...group, instance: "BD1" }, { ...group, name: " Updated " },
    { ...group, name: "" }, { ...group, name: "120363-1" }, { ...group, name: group.contact },
    { ...group, contact: "123@s.whatsapp.net" }, { ...group, instance: "" },
  ] });
  assert.deepEqual(got.groupNames, [{ ...group, name: "Updated" }, { ...group, instance: "BD1" }]);
  assert.deepEqual(got.messages, []);
  assert.deepEqual(readSync({}).groupNames, []);
});
