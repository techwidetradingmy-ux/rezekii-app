"use client";

import { Suspense } from "react";
import "@/app/admin.css";
import { LiveAffiliate } from "@/components/admin/live-affiliate";

/** Affiliate OS inside the admin menu (owner, 17 Dec 2026). The screen lives here so changing page keeps the loaded data. Real data only. */
export default function AffiliateLayout({ children }: { children: React.ReactNode }) {
  return <><Suspense><LiveAffiliate /></Suspense>{children}</>;
}
