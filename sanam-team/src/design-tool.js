// الربط مع أداة سنام للتصميم (المساعد الذكي) عن طريق رابط المهندس /api/engineer (MCP).
// الأداة بتشتغل على المشروع المفتوح بمتصفح عبد الرحمن، فلازم تكون مفتوحة وزر «🔗 ربط المهندس» شغّال.
// المفتاح ENGINEER_TOKEN نفسه على خدمتين Railway: sanam-pv وsanam-team.
import { config, SANAM } from "./config.js";

export function makeDesignTool({ url = config.designToolUrl || SANAM.designTool, token = config.engineerToken, fetchImpl = fetch } = {}) {
  const endpoint = new URL("/api/engineer", url).toString();
  let seq = 0;
  async function call(name, args = {}, timeoutMs = 290000) {
    if (!token) return { ok: false, error: "ENGINEER_TOKEN مش مضاف بإعدادات Railway لخدمة sanam-team" };
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: "tools/call", params: { name, arguments: args } }),
        signal: ac.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) return { ok: false, error: j.error?.message || `أداة التصميم ردت ${r.status}` };
      const txt = (j.result?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      let data = txt;
      try { data = JSON.parse(txt); } catch { /* نص عادي */ }
      return j.result?.isError ? { ok: false, error: typeof data === "string" ? data : data.error || txt } : { ok: true, data };
    } catch (e) {
      return { ok: false, error: e.name === "AbortError" ? "أداة التصميم ما ردت بالوقت" : `ما قدرت أوصل لأداة التصميم: ${e.message}` };
    } finally {
      clearTimeout(t);
    }
  }

  // أدوات Claude للمهندس
  const tools = () => [
    {
      name: "design_tool_status",
      description: "افحص إذا أداة سنام للتصميم مفتوحة عند عبد الرحمن ومربوطة بالمهندس، وشو المشروع المفتوح. استعملها أول.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => call("tool_status", {}, 30000),
    },
    {
      name: "ask_design_assistant",
      description: "ابعت طلب بالكلام للمساعد الذكي بأداة سنام، وهو بيشتغل على المشروع المفتوح بكل أدوات الأداة (مشروع جديد، الموقع، الفواتير أو الأحمال، رسم السطح، التصميم، فحص الـ strings، المحاكاة) وبيرجّع جوابه. اكتب الطلب كامل بالأرقام، مثلاً: «مشروع جديد باسم أحمد، هجين على سطح بالزرقاء، فاتورة 60 دينار بالشهر، صمّم النظام كامل وشغّل المحاكاة».",
      input_schema: { type: "object", required: ["message"], properties: { message: { type: "string" } }, additionalProperties: false },
      run: async ({ message }) => call("ask_assistant", { message }),
    },
    {
      name: "design_tool_state",
      description: "اقرأ المشروع المفتوح بأداة التصميم: النوع، الموقع، الاستهلاك، المعدات، الـ strings والفحوصات، السطح، ونتائج المحاكاة.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => call("get_state", {}, 60000),
    },
    {
      name: "design_tool_check",
      description: "اطلب من أداة التصميم قائمة المشاكل بالمشروع المفتوح (فحوصات فاشلة، مدخلات ناقصة، أخطاء).",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => call("check_errors", {}, 60000),
    },
  ];

  return { call, tools, ready: !!token };
}
