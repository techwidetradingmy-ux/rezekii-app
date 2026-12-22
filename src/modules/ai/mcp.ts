/**
 * Rezekii's connector for AI apps (owner, 16 Dec 2026): the Model Context Protocol (MCP), which Claude, Codex, Grok and others
 * speak. Stateless Streamable HTTP: each POST carries a JSON-RPC message and gets its answer as JSON. Only tools are offered.
 */
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SERVER_INFO = { name: "rezekii", title: "Rezekii", version: "1.0.0" };

export const INSTRUCTIONS = [
  "Rezekii posts videos and photos to the user's own connected TikTok, Facebook Page, Instagram, Threads and Shopee accounts.",
  "Start with list_channels. Before create_post, show the user the exact video or photos, the channels, each caption and the time, and post only after they say yes.",
  "A video comes from a public link (video_url) or a file uploaded with get_upload_link. Times without an offset are Malaysia time (UTC+8).",
  "Each scheduled channel uses Rezekii credits; drafts are free. Use list_posts to check how posts went, cancel_post and retry_post to fix them, update_post to change a draft or scheduled post, delete_post to cancel one (never for published posts).",
].join(" ");

/** A mistake the AI app can fix (a wrong channel, a caption too long): its words go back to the app as the tool's answer. */
export class ToolError extends Error {}

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (args: Record<string, unknown>) => Promise<unknown>;
};

type Id = string | number | null;
type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
export type Reply = { jsonrpc: "2.0"; id: Id; result?: unknown; error?: { code: number; message: string } };

const ok = (id: Id, result: unknown): Reply => ({ jsonrpc: "2.0", id, result });
export const rpcError = (id: Id, code: number, message: string): Reply => ({ jsonrpc: "2.0", id, error: { code, message } });

/** The version both sides speak: the app's own when Rezekii knows it, otherwise Rezekii's newest. */
export const pickVersion = (asked: unknown) => (typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0]);

/**
 * Answers one JSON-RPC message. Notifications (no id) get no answer. `done` hears every tool call, for the action log.
 */
export async function answer(msg: unknown, tools: Tool[], done?: (tool: string, ok: boolean, note: string) => Promise<void>): Promise<Reply | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return rpcError(null, -32600, "Invalid request");
  const m = msg as Message;
  const hasId = "id" in m && m.id !== undefined;
  const id: Id = typeof m.id === "string" || typeof m.id === "number" ? m.id : null;
  if (typeof m.method !== "string") return hasId ? rpcError(id, -32600, "Invalid request") : null;
  if (!hasId) return null;
  const params = (m.params && typeof m.params === "object" ? m.params : {}) as Record<string, unknown>;

  switch (m.method) {
    case "initialize":
      return ok(id, { protocolVersion: pickVersion(params.protocolVersion), capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}) })) });
    case "resources/list":
      return ok(id, { resources: [] });
    case "resources/templates/list":
      return ok(id, { resourceTemplates: [] });
    case "prompts/list":
      return ok(id, { prompts: [] });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {}) as Record<string, unknown>;
      try {
        const result = await tool.run(args);
        await done?.(tool.name, true, summary(result)).catch(() => {});
        const text = JSON.stringify(result, null, 2);
        return ok(id, { content: [{ type: "text", text }], ...(result && typeof result === "object" && !Array.isArray(result) ? { structuredContent: result } : {}), isError: false });
      } catch (err) {
        const known = err instanceof ToolError;
        if (!known) console.error(`[mcp] ${tool.name}`, err instanceof Error ? err.message : err);
        const message = known ? err.message : "Rezekii couldn't do that just now. Please try again.";
        await done?.(tool.name, false, message).catch(() => {});
        return ok(id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${m.method}`);
  }
}

/** A short line for the action log: the ids a tool made or touched. */
function summary(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const r = result as Record<string, unknown>;
  const bits = ["post_key", "post_id", "goes_out_at", "count"].filter((k) => r[k] !== undefined && r[k] !== null).map((k) => `${k} ${String(r[k])}`);
  return bits.join(" · ");
}
