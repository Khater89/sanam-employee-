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

test("المهندس: تقدير من الفاتورة بكل الخيارات، والتجاري بدون مربوط", async () => {
  const { estimateFromBill, formatEstimate } = await import("../src/engine/estimate.js");
  const home = estimateFromBill({ bill_jd: 200, property: "home" });
  assert.deepEqual(home.options.map((o) => o.key), ["grid_1ph", "grid_3ph", "offgrid"]);
  assert.equal(home.best, "grid_3ph");
  for (const o of home.options) assert.ok(o.low > 0 && o.high > o.low);
  const txt = formatEstimate(home);
  assert.match(txt, /تقريبية وغير ملزمة/);
  assert.match(txt, /الأنسب لفاتورتك/);
  const com = estimateFromBill({ bill_jd: 500, property: "commercial" });
  assert.ok(!com.options.some((o) => o.stype === "grid"));
  assert.deepEqual(com.options.map((o) => o.key), ["hybrid", "offgrid"]);
  assert.throws(() => estimateFromBill({}), /الفاتورة/);
  // فاتورة صغيرة: ما في خيار مربوط بصفر كيلو أو صفر دينار
  for (const bill of [1, 20]) {
    const small = estimateFromBill({ bill_jd: bill, property: "home" });
    assert.ok(small.options.length > 0);
    for (const o of small.options) assert.ok(o.kWp > 0 && o.high > 0);
    assert.ok(small.options.some((o) => o.key === small.best));
  }
});

test("نور بتسأل المهندس عن السعر، والتقدير بيوصل الزبون مع كلامها", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer_estimate", { bill_jd: 200, property: "home" }]) },
    { match: sysHas("وضع المسنجر"), reply: () => text("أهلاً، معك نور من سنام، المساعد الذكي 🌞\nأي خيار بيناسبك أكثر؟ وإذا بدك عرض مكتوب، كمّل مع المهندس على الواتساب.") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "P7", data: { psid: "P7", mid: "e1", text: "فاتورتي 200 دينار، بكم النظام؟" } }]);
  await team.processEvents();
  const sent = meta.calls.find((c) => c.name === "sendMessage").args[1];
  assert.match(sent, /^أهلاً فيك، معك نور من سنام/);
  assert.equal(sent.match(/معك نور/g).length, 1);
  assert.match(sent, /سألت المهندس/);
  assert.match(sent, /سنغل فيز/);
  assert.match(sent, /3 فاز/);
  assert.match(sent, /منفصل/);
  assert.match(sent, /تقريبية وغير ملزمة/);
  assert.match(sent, /أي خيار بيناسبك/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.data.a.bill_jd, 200);
  assert.ok(lead.data.estimate?.options.length === 3);
});

test("سؤال فني خاص بالموقع: نور بتسأل المهندس وبتجاوب الزبون فوراً، بدون تحويل لصاحب الشركة", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer", { question: "سطحي 60 متر، بيكفي لنظام 10 كيلو؟" }]) },
    { match: sysHas("وضع الجواب على أسئلة الزبائن"), reply: () => text("نظام 10 كيلو بدو تقريباً 17 لوح، يعني حوالي 50 متر مربع بدون تظليل. فسطح 60 متر غالباً بيكفي، وبنتأكد بالكشف.") },
    { match: sysHas("وضع المسنجر"), reply: () => text("أهلاً، معك نور من سنام، المساعد الذكي 🌞\nسألت المهندس: نظام 10 كيلو بدو حوالي 50 متر، فسطحك 60 متر غالباً بيكفي، وبنتأكد بالكشف. فاتورتك الشهرية كم تقريباً؟") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "P8", data: { psid: "P8", mid: "q1", text: "سطحي 60 متر، بيكفي لنظام 10 كيلو؟" } }]);
  await team.processEvents();
  const sent = meta.calls.find((c) => c.name === "sendMessage").args[1];
  assert.match(sent, /غالباً بيكفي/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.notEqual(lead.status, "needs_owner");
  assert.ok(lead.data.history.some((h) => h.by === "engineer"));
  const engCall = client.calls.find((p) => p.system[0].text.includes("وضع الجواب على أسئلة الزبائن"));
  assert.match(engCall.messages[0].content, /سطحي 60 متر/);
});

test("المهندس ما رد: السؤال بيوصل لصاحب الشركة وما بيضيع", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer", { question: "بقدر أركّب على سطح مشترك؟" }]) },
    { match: sysHas("وضع الجواب على أسئلة الزبائن"), reply: () => ({ stop_reason: "refusal", content: [] }) },
    { match: sysHas("وضع المسنجر"), reply: () => text("سؤال مهم، بتأكدلك من المهندس وبرجعلك 🌞") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "P9", data: { psid: "P9", mid: "q9", text: "بقدر أركّب على سطح مشترك؟" } }]);
  await team.processEvents();
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.status, "needs_owner");
  assert.match(lead.data.flag, /سطح مشترك/);
});

test("وسام: نور بتعيد أرقام المهندس بدون ما تنرفض، وإذا علقت المهندس بيجاوب الزبون فعلاً", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer_estimate", { bill_jd: 50, property: "home" }]) },
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3, reply: () => text("هاي خيارات المهندس. اشتراكك سنغل فيز ولا 3 فاز؟") },
    // الرسالة الثانية: نور بتعيد سعر السنغل من التقدير (مسموح)
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3 && p.messages[2].content.includes("سنجل"), reply: () => text("تمام 👍 خيار السنغل فيز (4.8 كيلو) تقريباً 1,800 – 2,800 دينار، وهو الأنسب إلك.") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "W1", data: { psid: "W1", mid: "w1", text: "الفاتورة 50 دينار" } }]);
  await team.processEvents();
  await team.ingest([{ kind: "message", ref: "W1", data: { psid: "W1", mid: "w2", text: "نعم كامل وسنجل فيز" } }]);
  await team.processEvents();
  const msgs = meta.calls.filter((c) => c.name === "sendMessage").map((c) => c.args[1]);
  assert.match(msgs[1], /1,800 – 2,800 دينار/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.notEqual(lead.status, "needs_owner");
});

test("نور علقت مرتين (سعر من عندها): المهندس بيجاوب ورده بيوصل الزبون بدل «بتأكدلك»", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => text("النظام بكلف تقريباً 2500 دينار.") },
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3, reply: () => text("النظام بكلف حوالي 2700 دينار.") },
    { match: sysHas("وضع الجواب على أسئلة الزبائن"), reply: () => text("لشحن سيارتين مع البيت بنحتاج فاتورتك الشهرية بالدينار عشان نحسب الحجم، وغالباً بيلزم نظام 5 لـ 10 كيلو.") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "W2", data: { psid: "W2", mid: "x1", text: "كم سعر نظام يغطي سيارتين كهربا مع البيت؟" } }]);
  await team.processEvents();
  const sent = meta.calls.find((c) => c.name === "sendMessage").args[1];
  assert.match(sent, /شحن سيارتين/);
  assert.doesNotMatch(sent, /بتأكدلك/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.notEqual(lead.status, "needs_owner");
  const engCall = client.calls.find((p) => p.system[0].text.includes("وضع الجواب على أسئلة الزبائن"));
  assert.match(engCall.messages[0].content, /سيارتين/);
});

test("التسعير: البحث بدون user_location (الأردن مش مدعوم)", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../src/agents/pricing.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /country:\s*"JO"/);
});

test("المهندس وقع بخطأ وقت الإنقاذ: الزبون بياخد رد والبطاقة بتوصل لصاحب الشركة", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => text("النظام بكلف تقريباً 2500 دينار.") },
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3, reply: () => text("النظام بكلف حوالي 2700 دينار.") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "W3", data: { psid: "W3", mid: "z1", text: "بكم النظام؟" } }]);
  await team.processEvents();
  assert.match(meta.calls.find((c) => c.name === "sendMessage").args[1], /بتأكدلك/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.status, "needs_owner");
});

test("كلام بذيء على المسنجر: اعتذار وإنهاء فوري، وما في ردود بعدها", async () => {
  const { ABUSE_END } = await import("../src/agents/nour.js");
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([]); // ما في أي طلب لـ Claude
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "A1", data: { psid: "A1", mid: "a1", text: "يلعن ابوك شو هالأسعار" } }]);
  await team.processEvents();
  await team.ingest([{ kind: "message", ref: "A1", data: { psid: "A1", mid: "a2", text: "رد علي" } }]);
  await team.processEvents();
  const sent = meta.calls.filter((c) => c.name === "sendMessage").map((c) => c.args[1]);
  assert.deepEqual(sent, [ABUSE_END]);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.ok(lead.data.blocked);
  assert.equal(lead.status, "lost");
  assert.equal(client.calls.length, 0);
});

test("كلام مسيء ما بتلقطه القائمة: نور بتنهي المحادثة بالأداة", async () => {
  const { ABUSE_END } = await import("../src/agents/nour.js");
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["end_abusive_chat", { reason: "إهانة" }]) },
    { match: sysHas("وضع المسنجر"), reply: () => text("") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "A2", data: { psid: "A2", mid: "b1", text: "إنتو نصابين ووسخين" } }]);
  await team.processEvents();
  assert.deepEqual(meta.calls.filter((c) => c.name === "sendMessage").map((c) => c.args[1]), [ABUSE_END]);
});

test("تعليق بذيء: بينخفى وما بنرد", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const team = makeTeam({ store, meta, client: fakeClaude([]) });
  await team.ingest([{ kind: "comment", ref: "cx", data: { comment_id: "cx", text: "كس اختك", from: { id: "u", name: "x" } } }]);
  await team.processEvents();
  assert.deepEqual(meta.calls.map((c) => c.name), ["hideComment"]);
});

test("أرقام التواصل بتنبعت بعد الإجابة، مرة وحدة بس", async () => {
  const { CONTACTS } = await import("../src/agents/nour.js");
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer_estimate", { bill_jd: 80, property: "home" }]) },
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 3 && !p.messages[2].content.includes("شكراً"), reply: () => text("أي خيار بيناسبك؟") },
    { match: sysHas("وضع المسنجر"), reply: () => text("العفو 🌞") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "C1", data: { psid: "C1", mid: "c1", text: "فاتورتي 80 دينار بكم النظام؟" } }]);
  await team.processEvents();
  await team.ingest([{ kind: "message", ref: "C1", data: { psid: "C1", mid: "c2", text: "شكراً" } }]);
  await team.processEvents();
  const sent = meta.calls.filter((c) => c.name === "sendMessage").map((c) => c.args[1]);
  assert.ok(sent[0].includes(CONTACTS));
  assert.match(sent[0], /0790931706/);
  assert.match(sent[0], /أحمد الريماوي: 0791463739/);
  assert.ok(!sent[1].includes(CONTACTS));
});

// زبون الـ 3 شقق (14 كانون الأول 2026): الحجم على قد الاستهلاك، لكل عداد والمجموع، والتنبيه مرة وحدة
test("المهندس: 30 دينار = 450 ك.و.س، نفس الحجم للسنغل والـ 3 فاز، وما بيتكبّر فوق الاستهلاك", async () => {
  const { estimateFromBill } = await import("../src/engine/estimate.js");
  const e = estimateFromBill({ bill_jd: 30, property: "home" });
  assert.equal(e.kwh_month, 450);
  const g1 = e.options.find((o) => o.key === "grid_1ph"), g3 = e.options.find((o) => o.key === "grid_3ph");
  assert.equal(g1.kWp, 3.6);
  assert.equal(g3.kWp, 3.6);
  // الحجم ما بيزيد عن لوح واحد فوق اللي بيغطي 100% من الاستهلاك
  for (const bill of [30, 50, 80, 200]) {
    const x = estimateFromBill({ bill_jd: bill, property: "home" });
    for (const o of x.options.filter((o) => o.stype === "grid")) assert.ok(o.kWp <= (x.kwh_month * 12) / 1650 + 0.6, `${bill}: ${o.kWp}`);
  }
});

test("المهندس: أكتر من عداد، السعر لكل عداد والمجموع", async () => {
  const { estimateFromBill, formatEstimate } = await import("../src/engine/estimate.js");
  const e = estimateFromBill({ bill_jd: 30, property: "home", units: 3 });
  assert.equal(e.units, 3);
  const txt = formatEstimate(e);
  assert.match(txt, /3 عدادات/);
  const g1 = e.options.find((o) => o.key === "grid_1ph");
  assert.ok(txt.includes((g1.low * 3).toLocaleString("en-US")));
  assert.match(txt, /مش مدعوم/);
  assert.equal(txt.match(/غير ملزمة/g).length, 1);
  assert.doesNotMatch(formatEstimate(estimateFromBill({ bill_jd: 30, property: "home" })), /عدادات|المجموع/);
});

test("نور: جملة غير ملزمة ما بتتكرر، و3 شقق بتوصل المهندس كعدد عدادات", async () => {
  const { dropDisclaimer } = await import("../src/agents/nour.js");
  assert.equal(dropDisclaimer("هاي أسعار تقريبية وغير ملزمة.\nأي خيار بيناسبك؟"), "أي خيار بيناسبك؟");
  assert.equal(dropDisclaimer("هاي الأسعار تقريبية وغير ملزمة. اشتراكك سنغل فيز ولا 3 فاز؟"), "اشتراكك سنغل فيز ولا 3 فاز؟");
  assert.equal(dropDisclaimer("الأسعار تقريبية وغير ملزمة! كمّل على الواتساب: https://wa.me/962790931706"), "كمّل على الواتساب: https://wa.me/962790931706");
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    { match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1, reply: () => toolUse(["ask_engineer_estimate", { bill_jd: 30, property: "home", units: 3 }]) },
    { match: sysHas("وضع المسنجر"), reply: () => text("أهلاً، معك نور من سنام، المساعد الذكي 🌞\nهاي الأسعار تقريبية وغير ملزمة، والسعر النهائي بيتحدد بعد الكشف.\nأي خيار بيناسبك أكثر؟") },
  ]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "message", ref: "P30", data: { psid: "P30", mid: "u1", text: "عندي 3 شقق، كل وحدة فاتورتها 30 دينار" } }]);
  await team.processEvents();
  const sent = meta.calls.find((c) => c.name === "sendMessage").args[1];
  assert.match(sent, /3 عدادات/);
  assert.equal(sent.match(/غير ملزمة/g).length, 1);
  assert.match(sent, /أي خيار بيناسبك/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.data.a.units, 3);
  assert.equal(lead.data.estimate.units, 3);
});
