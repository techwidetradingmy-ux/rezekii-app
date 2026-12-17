import { supabaseRest } from "../../integrations/supabase/rest.ts";
import type { NewContact, NewCreator, Stage, TemplateKey, Templates } from "./rules.ts";

export type Bd = { id: string; name: string; email: string | null; active: boolean };
export type Creator = NewCreator & { id: string; bd_id: string | null; bd_since: string | null; created_at: string; stage: Stage; last_contact_at: string | null; next_follow_on: string | null };
export type Contact = NewContact & { at: string; bd_id: string | null; logged_by: string | null };
export type Settings = { commission_pct: number; protection_days: number; churn_penalty: number | null; templates: Partial<Templates> };
export type Handover = { at: string; from_bd: string | null; to_bd: string | null; changed_by: string | null };
export type AffiliateData = { creators: Creator[]; bds: Bd[]; settings: Settings };

const COLS = "id,handle,name,category,followers,level,month_gmv,region,whatsapp,joined_on,note,bd_id,bd_since,created_at,stage,last_contact_at,next_follow_on";
const send = (method: "POST" | "PATCH", body: unknown, prefer = "return=representation"): RequestInit => ({ method, headers: { prefer }, body: JSON.stringify(body) });

/** The database hands out at most 1,000 rows at a time, so the list is read in pages. */
async function allCreators(): Promise<Creator[]> {
  const out: Creator[] = [];
  for (let from = 0; ; from += 1000) {
    const page = (await (await supabaseRest(`aos_creators?select=${COLS}&order=created_at.desc,id&limit=1000&offset=${from}`)).json()) as Creator[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

export async function affiliateData(): Promise<AffiliateData> {
  const [creators, bds, settings] = await Promise.all([
    allCreators(),
    supabaseRest("aos_bds?select=id,name,email,active&order=name").then((r) => r.json() as Promise<Bd[]>),
    supabaseRest("aos_settings?select=commission_pct,protection_days,churn_penalty,templates&limit=1").then((r) => r.json() as Promise<Settings[]>),
  ]);
  return { creators, bds, settings: settings[0] ?? { commission_pct: 10, protection_days: 30, churn_penalty: null, templates: {} } };
}

/** Adds creators, skipping any handle already in the database (their details and BD stay as they are). Returns how many were new. */
export async function addCreators(list: NewCreator[], bdId: string | null, by: string): Promise<number> {
  let added = 0;
  const since = bdId ? new Date().toISOString() : null;
  for (let i = 0; i < list.length; i += 500) {
    const rows = list.slice(i, i + 500).map((c) => ({ ...c, bd_id: bdId, bd_since: since, bd_changed_by: by, added_by: by }));
    const res = await supabaseRest("aos_creators?on_conflict=handle&select=id", send("POST", rows, "resolution=ignore-duplicates,return=representation"));
    added += ((await res.json()) as unknown[]).length;
  }
  return added;
}

/** A paused or unknown BD can't be given creators. */
export async function isActiveBd(id: string): Promise<boolean> {
  return ((await (await supabaseRest(`aos_bds?id=eq.${id}&active=is.true&select=id`)).json()) as unknown[]).length > 0;
}

/** Gives creators to a BD (or to nobody). Ones already with that BD are left alone, so their start date stays. */
export async function assignCreators(ids: string[], bdId: string | null, by: string): Promise<number> {
  const other = bdId ? `or=(bd_id.is.null,bd_id.neq.${bdId})` : "bd_id=not.is.null";
  let moved = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const res = await supabaseRest(
      `aos_creators?id=in.(${ids.slice(i, i + 100).join(",")})&${other}&select=id`,
      send("PATCH", { bd_id: bdId, bd_since: bdId ? new Date().toISOString() : null, bd_changed_by: by }),
    );
    moved += ((await res.json()) as unknown[]).length;
  }
  return moved;
}

export async function history(creatorId: string): Promise<Handover[]> {
  return (await supabaseRest(`aos_assignments?creator_id=eq.${creatorId}&select=at,from_bd,to_bd,changed_by&order=at.desc,id.desc&limit=50`)).json();
}

/** False when a BD with that name is already there. */
export async function addBd(name: string, email: string | null): Promise<boolean> {
  try {
    await supabaseRest("aos_bds", send("POST", { name, email }, "return=minimal"));
    return true;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Supabase 409")) return false;
    throw err;
  }
}

export async function setBdActive(id: string, active: boolean): Promise<void> {
  await supabaseRest(`aos_bds?id=eq.${id}`, send("PATCH", { active }, "return=minimal"));
}

export async function saveSettings(s: Omit<Settings, "templates">, by: string): Promise<void> {
  await supabaseRest("aos_settings?id=is.true", send("PATCH", { ...s, updated_by: by, updated_at: new Date().toISOString() }, "return=minimal"));
}

export async function contacts(creatorId: string): Promise<Contact[]> {
  return (await supabaseRest(`aos_contacts?creator_id=eq.${creatorId}&select=at,bd_id,channel,stage,note,next_follow_on,logged_by&order=at.desc,id.desc&limit=50`)).json();
}

export async function stageOf(creatorId: string): Promise<Stage | null> {
  return ((await (await supabaseRest(`aos_creators?id=eq.${creatorId}&select=stage`)).json()) as { stage: Stage }[])[0]?.stage ?? null;
}

/** The database updates the creator's stage, last contact and follow-up date in the same step. */
export async function logContact(creatorId: string, c: NewContact, by: string): Promise<void> {
  await supabaseRest("aos_contacts", send("POST", { creator_id: creatorId, ...c, logged_by: by }, "return=minimal"));
}

/** Gives a creator to a BD only if nobody has them, then says who has them now, so two BDs can't both take one. */
export async function claimCreator(id: string, bdId: string, by: string): Promise<string | null> {
  await supabaseRest(`aos_creators?id=eq.${id}&bd_id=is.null`, send("PATCH", { bd_id: bdId, bd_since: new Date().toISOString(), bd_changed_by: by }, "return=minimal"));
  return ((await (await supabaseRest(`aos_creators?id=eq.${id}&select=bd_id`)).json()) as { bd_id: string | null }[])[0]?.bd_id ?? null;
}

/** An empty text goes back to the built-in wording. */
export async function saveTemplate(key: TemplateKey, text: string, by: string): Promise<void> {
  const [row] = (await (await supabaseRest("aos_settings?select=templates&limit=1")).json()) as { templates: Partial<Templates> | null }[];
  const templates = { ...row?.templates };
  if (text) templates[key] = text;
  else delete templates[key];
  await supabaseRest("aos_settings?id=is.true", send("PATCH", { templates, updated_by: by, updated_at: new Date().toISOString() }, "return=minimal"));
}
