import { redirect } from "next/navigation";
import { Suspense } from "react";
import "@/app/admin.css";
import { currentUser } from "@/app/current-user";
import { BdNav } from "@/components/admin/affiliate-bdnav";
import { LiveAffiliate } from "@/components/admin/live-affiliate";
import { LangProvider } from "@/lib/i18n/client";
import { affiliateWho } from "@/modules/affiliate/access.ts";

export const dynamic = "force-dynamic";

/** Where a BD signs in (owner, 19 Dec 2026): the BD pages of Affiliate OS and nothing else of the admin. Reads English. */
export default async function BdLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/signin?in=1&next=/bd");
  if (user.role === "admin") redirect("/admin/affiliate/today");
  if (!(await affiliateWho(user))) redirect("/app");
  return (
    <LangProvider lang="en" words={null}>
      <main style={{ maxWidth: 1200, margin: "0 auto", padding: "16px 16px 48px" }}>
        <BdNav />
        <Suspense><LiveAffiliate /></Suspense>
        {children}
      </main>
    </LangProvider>
  );
}
