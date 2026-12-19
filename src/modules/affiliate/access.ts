import { supabaseRest } from "../../integrations/supabase/rest.ts";
import type { AppUser } from "../accounts/users.ts";

/** Who is using Affiliate OS: an admin sees everything (bdId null), a BD only their own. null: no access. */
export type Who = { user: AppUser; bdId: string | null };

export async function affiliateWho(user: AppUser | null): Promise<Who | null> {
  if (!user) return null;
  if (user.role === "admin") return { user, bdId: null };
  // Looked up on every request, so pausing or unlinking a BD takes effect at once.
  const [bd] = (await (await supabaseRest(`aos_bds?user_id=eq.${encodeURIComponent(user.id)}&active=is.true&select=id&limit=1`)).json()) as { id: string }[];
  return bd ? { user, bdId: bd.id } : null;
}
