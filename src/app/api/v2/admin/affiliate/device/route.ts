import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { currentUser } from "@/app/current-user";
import { storage } from "@/modules/posting/media";
import {
  encryptToken,
  decryptToken,
} from "@/modules/creator-accounts/token-crypto";
import { supabaseRest } from "@/integrations/supabase/rest";

const bucket = "rz-wa-signals";
const reply = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
type Signal = {
  id: string;
  owner: string;
  bd: string;
  slot: number;
  expires: number;
  sdp: string;
  kind: "offer" | "answer";
  phone: string | null;
};
async function store(path: string, init: RequestInit = {}) {
  const { base, headers } = storage();
  return fetch(base + path, {
    ...init,
    headers: { ...headers, ...init.headers },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}
async function write(data: Signal) {
  const encoded = encryptToken(JSON.stringify(data));
  const put = () =>
    store("/object/" + bucket + "/current", {
      method: "POST",
      headers: {
        "x-upsert": "true",
        "content-type": "application/octet-stream",
      },
      body: encoded,
    });
  let r = await put();
  if (!r.ok && (await store("/bucket/" + bucket)).status !== 200) {
    await store("/bucket", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: false,
        file_size_limit: 65536,
      }),
    });
    r = await put();
  }
  if (!r.ok) throw Error("write");
}
async function read(): Promise<Signal | null> {
  const r = await store(
    "/object/authenticated/" + bucket + "/current?ts=" + Date.now(),
  );
  if (
    r.status === 404 ||
    (r.status === 400 && /not found|does not exist/i.test(await r.text()))
  )
    return null;
  if (!r.ok) throw Error("read");
  const data: Signal = JSON.parse(decryptToken(await r.text()));
  return data.expires > Date.now() ? data : null;
}
export async function POST(req: NextRequest) {
  const secret = process.env.REZEKII_DEVICE_KEY?.trim();
  if (!secret) return reply({ error: "Office link is not configured." }, 503);
  const auth = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + secret);
  const office =
    auth.length === expected.length && timingSafeEqual(auth, expected);
  if (
    !office &&
    (req.headers.get("origin") !== req.nextUrl.origin ||
      !req.headers.get("content-type")?.startsWith("application/json"))
  )
    return reply({}, 403);
  const user = office ? null : await currentUser();
  if (!office && user?.role !== "admin") return reply({}, 403);
  if (Number(req.headers.get("content-length")) > 40000) return reply({}, 413);
  try {
    const { action, bd, sdp, id } = await req.json();
    const valid =
      typeof sdp === "string" &&
      sdp.startsWith("v=0") &&
      sdp.length < 32000 &&
      sdp.includes("m=application ") &&
      !/\nm=(audio|video)/.test(sdp);
    if (office) {
      const pending = await read();
      if (!pending || pending.kind !== "offer") return reply({});
      if (action === "poll")
        return reply({
          id: pending.id,
          sdp: pending.sdp,
          slot: pending.slot,
          phone: pending.phone,
          expires: pending.expires,
        });
      if (action === "answer" && pending.id === id && valid) {
        await write({ ...pending, kind: "answer", sdp });
        return reply({ ok: true });
      }
      return reply({}, 400);
    }
    if (!user) return reply({}, 403);
    if (
      action === "open" &&
      valid &&
      typeof bd === "string" &&
      /^[a-f0-9-]{36}$/i.test(bd)
    ) {
      const [b] = await (
        await supabaseRest(
          "aos_bds?active=is.true&id=eq." + bd + "&select=name",
        )
      ).json();
      const slot = ["AI agent", "Claude agent"].indexOf(b?.name);
      if (slot < 0)
        return reply({ error: "No emulator assigned to this BD." }, 409);
      const [num] = await (
        await supabaseRest("aos_wa_numbers?bd_id=eq." + bd + "&select=phone")
      ).json();
      const ticket = {
        id: randomUUID(),
        owner: user.id,
        bd,
        slot,
        expires: Date.now() + 45000,
      };
      await write({ ...ticket, phone: num?.phone || null, sdp, kind: "offer" });
      return reply({ id: ticket.id });
    }
    if (action === "receive" && typeof id === "string") {
      const item = await read();
      if (!item || item.id !== id || item.owner !== user.id)
        return reply({ error: "Session expired or replaced. Try again." }, 409);
      return reply(item.kind === "answer" ? { sdp: item.sdp } : {});
    }
    return reply({}, 400);
  } catch {
    return reply({ error: "Device connection unavailable. Try again." }, 503);
  }
}
