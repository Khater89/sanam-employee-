// تشغيل موظف: Claude + أدوات الموظف، بحلقة محدودة.
// المنطق (مين بيشتغل، متى، والموافقات) بالكود. Claude بيكتب ويقرّر ضمن أدوات موظفه بس.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

let client;
const getClient = () => (client ||= new Anthropic());

/**
 * @param {object} o
 * @param {string} o.agent           اسم الموظف (للسجل)
 * @param {string} o.system          تعليمات الموظف (من ملف الدور والمعرفة)
 * @param {Array}  o.messages        المحادثة
 * @param {Array}  [o.tools]         [{name, description, input_schema, run(input) => string|object}]
 * @param {Array}  [o.serverTools]   أدوات Anthropic (مثل web_search)
 * @param {"low"|"medium"|"high"} [o.effort]
 * @param {number} [o.maxTurns]      حماية من اللف
 * @param {object} [o.client]        للاختبار
 * @returns {Promise<{text: string, usage: object, turns: number, stop: string}>}
 */
export async function runAgent({ agent, system, messages, tools = [], serverTools = [], effort = "medium", maxTurns = 8, client: c }) {
  const api = c || getClient();
  const msgs = [...messages];
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  const defs = [
    ...tools.map(({ name, description, input_schema }) => ({ name, description, input_schema })),
    ...serverTools,
  ];
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

  for (let turn = 1; turn <= maxTurns; turn++) {
    const res = await api.beta.messages.create({
      model: config.model,
      max_tokens: 16000,
      // التعليمات ثابتة، فبنخزّنها مؤقتاً عشان التكلفة
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: msgs,
      tools: defs.length ? defs : undefined,
      thinking: { type: "adaptive" },
      output_config: { effort },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    for (const k of Object.keys(usage)) usage[k] += res.usage?.[k] || 0;

    if (res.stop_reason === "refusal") {
      return { text: "", usage, turns: turn, stop: "refusal" };
    }
    msgs.push({ role: "assistant", content: res.content });

    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason !== "tool_use") {
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      return { text, usage, turns: turn, stop: res.stop_reason };
    }

    const results = [];
    for (const block of res.content.filter((b) => b.type === "tool_use")) {
      const tool = byName[block.name];
      let content;
      let isError = false;
      try {
        if (!tool) throw new Error(`أداة مش معروفة: ${block.name}`);
        const out = await tool.run(block.input || {});
        content = typeof out === "string" ? out : JSON.stringify(out);
      } catch (e) {
        content = `خطأ: ${e.message}`;
        isError = true;
      }
      results.push({ type: "tool_result", tool_use_id: block.id, content, is_error: isError || undefined });
    }
    msgs.push({ role: "user", content: results });
  }
  return { text: "", usage, turns: maxTurns, stop: "max_turns" };
}

/**
 * طلب واحد برد JSON مضمون الشكل (structured outputs).
 * @returns {Promise<{data: object|null, usage: object, stop: string}>}
 */
export async function askJSON({ system, user, schema, effort = "low", client: c }) {
  const api = c || getClient();
  const res = await api.beta.messages.create({
    model: config.model,
    max_tokens: 16000,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
    thinking: { type: "adaptive" },
    output_config: { effort, format: { type: "json_schema", schema } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  if (res.stop_reason === "refusal") return { data: null, usage: res.usage, stop: "refusal" };
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return { data: JSON.parse(text), usage: res.usage, stop: res.stop_reason };
  } catch {
    return { data: null, usage: res.usage, stop: "bad_json" };
  }
}

// خطأ من Claude بلغة عبد الرحمن، عشان يعرف شو يعمل (بدون تفاصيل تقنية ولا مفاتيح)
export function claudeErrorAr(e) {
  const msg = String(e?.error?.error?.message || e?.message || "");
  const status = e?.status;
  if (/credit balance/i.test(msg)) return "رصيد Claude خلص، فالموظفين ما بيقدروا يردوا. اشحن الرصيد من console.anthropic.com (Plans & Billing) وبعدها جرّب مرة ثانية.";
  if (status === 401 || /api key|authentication/i.test(msg)) return "مفتاح Claude مش شغّال. لازم تحط مفتاح جديد بـ ANTHROPIC_API_KEY بإعدادات Railway.";
  if (status === 429) return "Claude مضغوط هلأ. استنى دقيقة وجرّب مرة ثانية.";
  if (status === 529 || status >= 500) return "Claude واقف شوي من عندهم. جرّب بعد شوي.";
  return null;
}
