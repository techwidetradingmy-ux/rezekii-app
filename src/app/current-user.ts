import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { cookies } from "next/headers";
import { SESSION_COOKIE, userForSession } from "@/modules/accounts/session.ts";
import type { AppUser } from "@/modules/accounts/users.ts";

/**
 * Rezekii's connector for AI apps (owner, 16 Dec 2026): the website's own posting code runs as the admin the AI app's connection
 * belongs to, so it posts with the same checks and credits as the website. Only /api/mcp sets it, after checking the token.
 */
const acting = new AsyncLocalStorage<AppUser>();
export const actAs = <T>(user: AppUser, run: () => Promise<T>): Promise<T> => acting.run(user, run);

/**
 * The signed-in account for server components, or null. A database hiccup counts as signed out rather than crashing the page.
 * Looked up once per request: the page and the menu both ask for it.
 */
export const currentUser = cache(async (): Promise<AppUser | null> => {
  const as = acting.getStore();
  if (as) return as;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    return await userForSession(token);
  } catch (err) {
    console.error("[session] lookup failed", err instanceof Error ? err.message : err);
    return null;
  }
});
