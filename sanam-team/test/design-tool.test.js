// المهندس ↔ أداة سنام للتصميم: طلب MCP صحيح، والأخطاء بترجع واضحة
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDesignTool } from "../src/design-tool.js";

test("بيبعت tools/call بالمفتاح وبيرجّع نتيجة الأداة", async () => {
  const seen = [];
  const fetchImpl = async (url, o) => { seen.push({ url, o, body: JSON.parse(o.body) });
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify({ connected: true, project: "أحمد" }) }], isError: false } }) }; };
  const dt = makeDesignTool({ url: "https://tool.example/", token: "k".repeat(20), fetchImpl });
  const r = await dt.call("tool_status");
  assert.deepEqual(r, { ok: true, data: { connected: true, project: "أحمد" } });
  assert.equal(seen[0].url, "https://tool.example/api/engineer");
  assert.equal(seen[0].o.headers.Authorization, "Bearer " + "k".repeat(20));
  assert.equal(seen[0].body.method, "tools/call");
  assert.equal(seen[0].body.params.name, "tool_status");
  assert.deepEqual(dt.tools().map((t) => t.name), ["design_tool_status", "ask_design_assistant", "design_tool_state", "design_tool_check"]);
});

test("الأداة مش مفتوحة أو المفتاح غلط: خطأ واضح", async () => {
  const off = makeDesignTool({ url: "https://tool.example/", token: "k".repeat(20), fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ result: { content: [{ type: "text", text: "not connected" }], isError: true } }) }) });
  assert.deepEqual(await off.call("get_state"), { ok: false, error: "not connected" });
  const bad = makeDesignTool({ url: "https://tool.example/", token: "k".repeat(20), fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "unauthorized" } }) }) });
  assert.deepEqual(await bad.call("get_state"), { ok: false, error: "unauthorized" });
  const none = makeDesignTool({ url: "https://tool.example/", token: "" });
  assert.equal((await none.call("get_state")).ok, false);
});
