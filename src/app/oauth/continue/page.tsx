import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** After signing in to connect an AI app: back to the Allow page with the app's request (kept for 15 minutes). */
export default async function Continue() {
  const saved = (await cookies()).get("rz_oauth")?.value;
  redirect(saved ? `/oauth/authorize?${saved}` : "/admin");
}
