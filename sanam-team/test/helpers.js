// أدوات الاختبار: Claude وهمي بردود مكتوبة مسبقاً، وفيسبوك وهمي بيسجّل كل طلب.

// script: [{match: (params) => bool, reply: (params) => response}] بالترتيب. كل رد بينستعمل مرة.
export function fakeClaude(script) {
  const calls = [];
  const queue = [...script];
  return {
    calls,
    beta: {
      messages: {
        async create(params) {
          calls.push(params);
          const i = queue.findIndex((s) => s.match(params));
          if (i < 0) throw new Error(`fakeClaude: ما في رد لـ ${params.system?.[0]?.text?.slice(0, 80)}`);
          const [s] = queue.splice(i, 1);
          return { usage: { input_tokens: 100, output_tokens: 50 }, ...s.reply(params) };
        },
      },
    },
  };
}

export const sysHas = (s) => (p) => p.system?.[0]?.text?.includes(s);
export const text = (t) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
export const json = (o) => text(JSON.stringify(o));
export const toolUse = (...uses) => ({
  stop_reason: "tool_use",
  content: uses.map(([name, input], i) => ({ type: "tool_use", id: `tu_${name}_${i}_${Math.random()}`, name, input })),
});

export function fakeMeta({ privateOk = true } = {}) {
  const calls = [];
  const rec = (name, ok = true, extra = {}) => async (...args) => {
    calls.push({ name, args });
    return ok ? { ok: true, id: `${name}_${calls.length}`, data: extra } : { ok: false, error: "fail" };
  };
  return {
    calls,
    privateReply: rec("privateReply", privateOk, { recipient_id: "PSID1" }),
    replyToComment: rec("replyToComment"),
    hideComment: rec("hideComment"),
    sendMessage: rec("sendMessage"),
    publishPost: rec("publishPost"),
    recentPosts: async () => [],
  };
}
