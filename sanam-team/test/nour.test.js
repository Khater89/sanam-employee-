// نور: ملاحظات عبد الرحمن على أول محادثة حقيقية (7 كانون الأول 2026)
import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryStore } from "../src/store/memory.js";
import { makeTeam } from "../src/orchestrator.js";
import { cleanReply, dropIntro, PUBLIC_DONE, DISCLOSURE } from "../src/agents/nour.js";
import { check } from "../src/guard.js";
import { fakeClaude, fakeMeta, sysHas, json, text, toolUse } from "./helpers.js";

test("نور: الملاحظات الداخلية ما بتوصل للزبون", () => {
  const leaked = "الرد للزبون:\n\nتمام، يعني بيت بعمّان 👍\nبدك النظام مربوط ولا هجين؟\n\n---\nملاحظة لك: سجّلت المنطقة (عمّان) ببطاقة الزبون.";
  assert.equal(cleanReply(leaked), "تمام، يعني بيت بعمّان 👍\nبدك النظام مربوط ولا هجين؟");
  assert.equal(cleanReply("**الرد للزبون:** أهلاً فيك"), "أهلاً فيك");
  assert.equal(cleanReply("أهلاً\nملاحظة داخلية: الزبون مستعجل"), "أهلاً");
  // مثال حقيقي ثاني من عبد الرحمن
  const real = "تمام، كمّل مع المهندس على الواتساب 👇 ملاحظة إلك: ما عدّلت البطاقة لأنه \"فيلا\" بتنحسب بيت، وهو أصلاً مسجّل هيك. حوّلت الزبون على الواتساب.";
  assert.equal(cleanReply(real), "تمام، كمّل مع المهندس على الواتساب 👇");
  assert.ok(check("ما عدّلت البطاقة لأنه فيلا", "private").some((p) => p.includes("داخلية")));
});

test("نور: التعريف ما بيتكرر بعد أول رسالة", () => {
  assert.equal(dropIntro("أهلاً فيك، معك نور من سنام 🌞\nفاتورة 200 رقم كبير."), "فاتورة 200 رقم كبير.");
  assert.equal(dropIntro("تمام، بيت بعمّان.\nمربوط ولا هجين؟"), "تمام، بيت بعمّان.\nمربوط ولا هجين؟");
  assert.equal(dropIntro("معك نور من سنام، المساعد الذكي. نعم، التقسيط موجود."), "نعم، التقسيط موجود.");
});

test("guard: اسم صاحب الشركة والملاحظات الداخلية ممنوعة بكلام الزبون", () => {
  assert.ok(check("عبد الرحمن بيتابع معك", "private").some((p) => p.includes("اسم")));
  assert.ok(check("كمّل مع عبدالرحمن على الواتساب", "public").some((p) => p.includes("اسم")));
  assert.ok(check("أهلاً\n---\nملاحظة لك: تمام", "private").some((p) => p.includes("داخلية")));
  assert.deepEqual(check("كمّل مع المهندس على الواتساب 0790619770", "private"), []);
  assert.ok(!DISCLOSURE.includes("عبد"));
});

test("زبون من تعليق: التعريف مرة وحدة، وبعد ما يخلص رد عام إنه انجاوب على الخاص", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: sysHas("وضع التعليقات"), reply: () => json({ type: "interest", public_reply: "", private_message: `أهلاً، صباح النور! ${DISCLOSURE}\nتفضل، شو استفسارك؟` }) },
    // أول رد بالمسنجر: لازم تكون شايفة التعليق ورسالتها الأولى
    {
      match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3 && p.messages[0].content.includes("صباح الخير"),
      reply: () => text("أهلاً فيك، معك نور من سنام 🌞\nأكيد، التقسيط موجود وبيعتمد على حجم النظام. النظام لبيت ولا مزرعة؟"),
    },
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 5, reply: () => toolUse(["update_lead", { property: "home" }], ["all_answered", { summary: "سأل عن التقسيط" }]) },
    { match: sysHas("وضع المسنجر"), reply: () => text("تمام 👍 المهندس بيكمّل معك بالتفاصيل.") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "comment", ref: "c5", data: { comment_id: "c5", text: "صباح الخير", from: { id: "u5", name: "سامي" } } }]);
  await team.processEvents();
  await team.ingest([{ kind: "message", ref: "PSID1", data: { psid: "PSID1", mid: "m1", text: "في تقسيط؟" } }]);
  await team.processEvents();
  const first = meta.calls.filter((c) => c.name === "sendMessage")[0].args[1];
  assert.doesNotMatch(first, /معك نور/);
  assert.match(first, /التقسيط موجود/);
  // الرد العام لسا مرة وحدة (لما بعتنا الخاص)
  assert.equal(meta.calls.filter((c) => c.name === "replyToComment").length, 1);

  await team.ingest([{ kind: "message", ref: "PSID1", data: { psid: "PSID1", mid: "m2", text: "بيت، شكراً" } }]);
  await team.processEvents();
  const pubs = meta.calls.filter((c) => c.name === "replyToComment").map((c) => c.args[1]);
  assert.deepEqual(pubs.slice(1), [PUBLIC_DONE]);
  for (const c of meta.calls) assert.doesNotMatch(String(c.args[1]), /عبد\s*الرحمن/);
});
