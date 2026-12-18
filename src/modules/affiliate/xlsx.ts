/** Reads a Kalodata "Creator" Excel export in the browser, with no library, and turns it into the list the import reads. */
import { cleanPhone } from "./rules.ts";

/** The files inside a zip, unpacked on demand. */
function unzip(buf: ArrayBuffer): (name: string) => Promise<string | null> {
  const v = new DataView(buf), text = new TextDecoder();
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This is not an Excel file.");
  const files = new Map<string, { method: number; size: number; at: number }>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const len = v.getUint16(p + 28, true);
    files.set(text.decode(new Uint8Array(buf, p + 46, len)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const data = new Uint8Array(buf, start, f.size);
    if (f.method === 0) return text.decode(data);
    return new Response(new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}

const unescape = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#x?[0-9a-f]+);/gi, (all, e: string) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[e.toLowerCase()] ?? all;
});
const texts = (xml: string) => unescape([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

/** The first sheet as rows of cell texts, keyed by the first row's names. */
export async function readSheet(buf: ArrayBuffer): Promise<Record<string, string>[]> {
  const file = unzip(buf);
  const shared = [...((await file("xl/sharedStrings.xml")) ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const sheet = await file("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("The Excel file has no sheet.");
  const rows = [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells: Record<string, string> = {};
    for (const [, attrs, body] of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = /\br="([A-Z]+)/.exec(attrs)?.[1];
      if (!col || body === undefined) continue;
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      cells[col] = /\bt="s"/.test(attrs) ? (shared[Number(raw)] ?? "") : raw === undefined ? texts(body) : unescape(raw);
    }
    return cells;
  });
  const [head = {}, ...body] = rows;
  return body.map((r) => Object.fromEntries(Object.entries(head).map(([col, name]) => [name.trim(), (r[col] ?? "").trim()])));
}

/** Kalodata's columns as the import's CSV. Revenue is the last 30 days, so it is this month's sales. */
export function kalodataCsv(rows: Record<string, string>[], whatsappOnly = false): string {
  if (!rows.length || !("Handle" in rows[0]) || !("Revenue(RM)" in rows[0])) throw new Error("This is not a Kalodata creator export.");
  const num = (s: string | undefined) => (s && Number.isFinite(Number(s)) ? String(Math.round(Number(s) * 100) / 100) : "");
  const cell = (s: string) => (/[",\n\r\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const out = rows.filter((r) => !whatsappOnly || cleanPhone(r.whatsapp)).map((r) => [
    r.Handle, r.Nickname ?? "", num(r.Followers), num(r["Revenue(RM)"]), cleanPhone(r.whatsapp) ?? "",
    r["Date Range"] ? `Kalodata ${r["Date Range"]}` : "Kalodata",
  ].map(cell).join(","));
  return ["handle,name,followers,month_gmv,whatsapp,note", ...out].join("\n");
}
