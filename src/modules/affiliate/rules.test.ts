import { test } from "node:test";
import assert from "node:assert/strict";
import { amount, cleanHandle, cleanPhone, readCreator, readImport, tierOf } from "./rules.ts";

test("tiers follow this month's sales", () => {
  assert.deepEqual([100_000, 99_999.99, 10_000, 9_999, 1_000, 999, 0].map((g) => tierOf(g, null)), ["S", "A", "A", "B", "B", "C", "C"]);
  assert.equal(tierOf(null, null), null);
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
