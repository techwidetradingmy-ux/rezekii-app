import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { currentUser } from "@/app/current-user";
import { checkAuthorize } from "@/modules/ai/connections.ts";
import "../oauth.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Connect an AI App · Rezekii", robots: { index: false, follow: false } };

/** Where the app goes back to, in plain words: a website, an app on this computer, or the app itself. */
function place(uri: string): string {
  const u = new URL(uri);
  if (u.protocol === "https:") return u.host;
  if (u.protocol === "http:") return `an app on this computer (${u.host})`;
  return `the ${u.protocol.replace(":", "")} app`;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="oa-page">
      <div className="oa-card">
        <div className="oa-brand"><Image src="/master-logo-transparent.png" alt="" width={28} height={28} />Rezekii</div>
        {children}
      </div>
    </main>
  );
}

/**
 * Connect an AI App (owner, 16 Dec 2026): Claude, Codex, Grok or another AI app asks to post through Rezekii's connector. Admins
 * only for now. Allow gives the app a connection; it shows in Admin › System › Settings › AI Connections, where it can be removed.
 */
export default async function Authorize({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") q.set(k, v);
  const check = await checkAuthorize(q);
  if (!check.ok)
    return (
      <Shell>
        <h1>This AI App Can&apos;t Connect</h1>
        <p>{check.error}</p>
      </Shell>
    );
  const user = await currentUser();
  if (!user) redirect(`/api/oauth/signin?${q}`);
  const hidden = [...q.entries()].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  if (user.role !== "admin")
    return (
      <Shell>
        <h1>Only Admins Can Connect AI Apps</h1>
        <p>Connecting AI apps to Rezekii is for Rezekii admins for now.</p>
        <form method="post" action="/api/oauth/authorize" className="oa-actions">
          {hidden}
          <button type="submit" name="decision" value="deny" className="np-btn oa-ghost">Go Back</button>
        </form>
      </Shell>
    );
  return (
    <Shell>
      <h1>Allow {check.client.name} to use Rezekii?</h1>
      <p>Signed in as <b>{user.display_name ?? user.email ?? "you"}</b>. It can:</p>
      <ul className="oa-list">
        <li>See your connected channels, credits and posts.</li>
        <li>Upload videos and photos, and create, schedule, cancel and retry posts. Scheduled posts use your credits.</li>
      </ul>
      <p>
        It goes back to <b>{place(check.ask.redirectUri)}</b>. Remove it any time in Admin › System › Settings › AI Connections. Only allow
        apps you started connecting yourself.
      </p>
      <form method="post" action="/api/oauth/authorize" className="oa-actions">
        {hidden}
        <button type="submit" name="decision" value="deny" className="np-btn oa-ghost">Cancel</button>
        <button type="submit" name="decision" value="allow" className="np-btn">Allow</button>
      </form>
    </Shell>
  );
}
