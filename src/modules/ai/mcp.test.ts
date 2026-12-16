import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, PROTOCOL_VERSIONS, ToolError, type Tool } from "./mcp.ts";

const echo: Tool = {
  name: "echo",
  title: "Echo",
  description: "Says it back.",
  inputSchema: { type: "object", properties: { text: { type: "string" } } },
  annotations: { readOnlyHint: true },
  run: async (a) => {
    if (a.text === "fail") throw new ToolError("That channel isn't connected.");
    if (a.text === "crash") throw new Error("database down");
    return { post_id: "p1", said: a.text };
  },
};

test("the connector introduces itself in the version the app speaks, or its newest", async () => {
  const r = (await answer({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude" } } }, [echo])) as { result: { protocolVersion: string; capabilities: unknown; serverInfo: { name: string } } };
  assert.equal(r.result.protocolVersion, "2025-06-18");
  assert.deepEqual(r.result.capabilities, { tools: { listChanged: false } });
  assert.equal(r.result.serverInfo.name, "rezekii");
  const later = (await answer({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2099-01-01" } }, [echo])) as { result: { protocolVersion: string } };
  assert.equal(later.result.protocolVersion, PROTOCOL_VERSIONS[0]);
});

test("notifications get no answer; ping and the tool list do", async () => {
  assert.equal(await answer({ jsonrpc: "2.0", method: "notifications/initialized" }, [echo]), null);
  assert.deepEqual(await answer({ jsonrpc: "2.0", id: "a", method: "ping" }, [echo]), { jsonrpc: "2.0", id: "a", result: {} });
  const list = (await answer({ jsonrpc: "2.0", id: 3, method: "tools/list" }, [echo])) as { result: { tools: Record<string, unknown>[] } };
  assert.deepEqual(list.result.tools, [{ name: "echo", title: "Echo", description: "Says it back.", inputSchema: echo.inputSchema, annotations: { readOnlyHint: true } }]);
  assert.ok(!("run" in list.result.tools[0]));
});

test("a tool's answer comes back as text and as data, and is written to the log", async () => {
  const logged: [string, boolean, string][] = [];
  const r = (await answer({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } }, [echo], async (...x) => { logged.push(x); })) as { result: { content: { text: string }[]; structuredContent: unknown; isError: boolean } };
  assert.equal(r.result.isError, false);
  assert.deepEqual(JSON.parse(r.result.content[0].text), { post_id: "p1", said: "hi" });
  assert.deepEqual(r.result.structuredContent, { post_id: "p1", said: "hi" });
  assert.deepEqual(logged, [["echo", true, "post_id p1"]]);
});

test("a mistake the app can fix comes back in plain words; anything else is a general retry message", async () => {
  const logged: [string, boolean, string][] = [];
  const done = async (...x: [string, boolean, string]) => { logged.push(x); };
  const fixable = (await answer({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "echo", arguments: { text: "fail" } } }, [echo], done)) as { result: { content: { text: string }[]; isError: boolean } };
  assert.equal(fixable.result.isError, true);
  assert.equal(fixable.result.content[0].text, "That channel isn't connected.");
  const crash = (await answer({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "echo", arguments: { text: "crash" } } }, [echo], done)) as { result: { content: { text: string }[]; isError: boolean } };
  assert.equal(crash.result.isError, true);
  assert.doesNotMatch(crash.result.content[0].text, /database/);
  assert.deepEqual(logged.map(([, ok]) => ok), [false, false]);
});

test("unknown tools, unknown methods and broken messages are JSON-RPC errors", async () => {
  assert.deepEqual(await answer({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "nope" } }, [echo]), { jsonrpc: "2.0", id: 7, error: { code: -32602, message: "Unknown tool: nope" } });
  assert.equal(((await answer({ jsonrpc: "2.0", id: 8, method: "sampling/createMessage" }, [echo])) as { error: { code: number } }).error.code, -32601);
  assert.equal(((await answer("nonsense", [echo])) as { error: { code: number } }).error.code, -32600);
  assert.deepEqual(await answer({ jsonrpc: "2.0", id: 9, method: "prompts/list" }, [echo]), { jsonrpc: "2.0", id: 9, result: { prompts: [] } });
});
