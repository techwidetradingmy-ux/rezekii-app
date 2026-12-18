import { NextResponse, type NextRequest } from "next/server";
import { programKeyOk, sync } from "@/modules/affiliate/wa.ts";
import { readSync } from "@/modules/affiliate/wa-rules.ts";

export const dynamic = "force-dynamic";

/** The WhatsApp program on the office computer calls this: it reports, and is told what to do. Its own key, not a sign-in. */
export async function POST(req: NextRequest) {
  const key = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  try {
    if (!(await programKeyOk(key))) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: "Send JSON." }, { status: 400 });
    return NextResponse.json(await sync(readSync(body)));
  } catch (err) {
    console.error("[wa-sync]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
