// مسار الزبون كامل: تعليق → خاص → تأهيل بالمسنجر → المهندس → التسعير → موافقة عبد الرحمن → إرسال العرض
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { memoryStore } from "../src/store/memory.js";
import { makeTeam } from "../src/orchestrator.js";
import { makeServer } from "../src/server.js";
import { fakeClaude, fakeMeta, sysHas, json, text, toolUse } from "./helpers.js";

const noFetch = async () => { throw new Error("offline"); };

test("تعليق سعر: خاص أول، وبعدين 'وصلتك التفاصيل على الخاص'", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([{
    match: sysHas("وضع التعليقات"),
    reply: () => json({ type: "price", public_reply: "أهلاً أحمد، السعر بيعتمد على استهلاكك.", private_message: "أنا نور، المساعدة الآلية لسنام. بيت ولا مزرعة؟" }),
  }]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "comment", ref: "c1", data: { comment_id: "c1", text: "بكم نظام 5 كيلو؟", from: { id: "u1", name: "أحمد" } } }]);
  await team.processEvents();

  assert.deepEqual(meta.calls.map((c) => c.name), ["privateReply", "replyToComment"]);
  assert.match(meta.calls[1].args[1], /على الخاص/);
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.status, "qualifying");
  assert.equal(lead.data.psid, "PSID1");

  // نفس التعليق مرة ثانية من فيسبوك: ما بنرد مرتين
  await team.ingest([{ kind: "comment", ref: "c1", data: { comment_id: "c1", text: "بكم؟", from: { id: "u1" } } }]);
  await team.processEvents();
  assert.equal(meta.calls.length, 2);
});

test("الخاص فشل: ما بنقول 'وصلتك على الخاص'، بنعطي الواتساب", async () => {
  const store = memoryStore();
  const meta = fakeMeta({ privateOk: false });
  const client = fakeClaude([{ match: sysHas("وضع التعليقات"), reply: () => json({ type: "interest", public_reply: "", private_message: "أهلاً" }) }]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "comment", ref: "c9", data: { comment_id: "c9", text: "مهتم", from: { id: "u9", name: "سارة" } } }]);
  await team.processEvents();
  const pub = meta.calls.find((c) => c.name === "replyToComment").args[1];
  assert.doesNotMatch(pub, /على الخاص/);
  assert.match(pub, /0790619770/);
});

test("سبام: بينخفى وما بينحذف", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([{ match: sysHas("وضع التعليقات"), reply: () => json({ type: "spam", public_reply: "", private_message: "" }) }]);
  const team = makeTeam({ store, meta, client });
  await team.ingest([{ kind: "comment", ref: "c2", data: { comment_id: "c2", text: "اربح فلوس", from: { id: "u2" } } }]);
  await team.processEvents();
  assert.deepEqual(meta.calls.map((c) => c.name), ["hideComment"]);
});

test("المسار الكامل لحد العرض المعتمد", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([
    // نور بتسجّل المعلومات وبترد
    {
      match: (p) => sysHas("وضع المسنجر")(p) && p.messages.length === 1,
      reply: () => toolUse(["update_lead", { name: "خالد", property: "home", area: "الزرقاء", system: "grid", bill_jd: 60, phase: "1ph", owner: true, timing: "now" }]),
    },
    { match: sysHas("وضع المسنجر"), reply: () => text("أنا نور، المساعدة الآلية لسنام. تمام يا خالد، وصلتني المعلومات وهلأ مهندسنا بيشتغل على التصميم.") },
    // المهندس
    { match: (p) => sysHas("المهندس المصمم")(p) && p.messages.length === 1, reply: () => toolUse(["bill_to_kwh", { bill_jd: 60 }], ["size_grid", { monthly_kwh: 675, phase: "1ph" }]) },
    {
      match: (p) => sysHas("المهندس المصمم")(p) && p.messages.length === 3,
      reply: (p) => {
        const sized = JSON.parse(p.messages[2].content[1].content);
        assert.equal(sized.kWac, 3.6);
        return toolUse(["pvgis_yield", { kwp: sized.kWp }]);
      },
    },
    {
      match: (p) => sysHas("المهندس المصمم")(p) && p.messages.length === 5,
      reply: () => toolUse(["save_design", { stype: "grid", kwp: 5.4, kwac: 3.6, phase: "1ph", annual_kwh: 9700, summary: "نظام مربوط 5.4 kWp", site_visit_questions: ["مساحة السطح"] }]),
    },
    { match: sysHas("المهندس المصمم"), reply: () => text("خلص التصميم") },
    // التسعير
    { match: (p) => sysHas("موظف التسعير")(p) && p.messages.length === 1, reply: () => toolUse(["tool_price", { kwp: 5.4, kwac: 3.6, stype: "grid", phase: "1ph" }]) },
    {
      match: (p) => sysHas("موظف التسعير")(p) && p.messages.length === 3,
      reply: () => toolUse(["save_quote_draft", {
        price_jd: 2600, tool_low: 2100, tool_typical: 2500, tool_high: 3100, margin_pct: 20,
        market_sources: [{ title: "JoFlows", url: "https://example.org", date: "2026-08", finding: "5 kW 2,500–3,500" }],
        quote_text: "عرض سعر من سنام: نظام مربوط على الشبكة بقدرة 5.4 kWp لمنزلكم في الزرقاء. السعر الإجمالي 2600 دينار شامل التوريد والتركيب.",
      }]),
    },
    { match: sysHas("موظف التسعير"), reply: () => text("جاهز") },
  ]);
  const team = makeTeam({ store, meta, client, fetchImpl: noFetch });

  await team.ingest([{ kind: "message", ref: "P7", data: { psid: "P7", mid: "m1", text: "مرحبا، فاتورتي 60 دينار، بيت بالزرقاء سنغل فيز، بدي مربوط" } }]);
  await team.processEvents();

  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.status, "priced");
  assert.equal(lead.data.b.kwp, 5.4);
  assert.equal(lead.data.priority.level, "high");
  // نور ما بعتت أي سعر
  const sent = meta.calls.filter((c) => c.name === "sendMessage");
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0].args[1], /دينار/);

  // عبد الرحمن بيوافق، والعرض بيروح على المسنجر لأنه النافذة مفتوحة
  const [ap] = await store.find("approvals", { status: "pending" });
  assert.equal(ap.kind, "quote");
  const r = await team.decide(ap.id, true, {});
  assert.equal(r.sent, true);
  assert.equal((await store.get("leads", lead.id)).status, "quoted");
  assert.match(meta.calls.at(-1).args[1], /2600 دينار/);
});

test("التجاري ما بيتصمم مربوط حتى لو المهندس حاول", async () => {
  const store = memoryStore();
  const client = fakeClaude([
    { match: (p) => p.messages.length === 1, reply: () => toolUse(["save_design", { stype: "grid", kwp: 20, kwac: 20, phase: "3ph", annual_kwh: 1, summary: "x", site_visit_questions: [] }]) },
    { match: () => true, reply: (p) => { assert.match(p.messages[2].content[0].content, /التجاري/); return text("وقفت"); } },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client, fetchImpl: noFetch });
  const row = await store.insert("leads", { kind: "lead", status: "qualified", data: { a: { property: "commercial", system: "hybrid", area: "عمّان", bill_jd: 400 }, history: [] } });
  await team.advance(row.id);
  assert.equal((await store.get("leads", row.id)).status, "needs_owner");
});

test("السيرفر: التحقق من فيسبوك واللوحة محمية", async () => {
  const store = memoryStore();
  const cfg = { verifyToken: "vt", appSecret: "sec", pageId: "PAGE", adminToken: "adm" };
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const srv = makeServer({ team, store, cfg }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    let r = await fetch(`${base}/webhook/meta?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=42`);
    assert.equal(await r.text(), "42");
    r = await fetch(`${base}/webhook/meta?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42`);
    assert.equal(r.status, 403);
    const body = JSON.stringify({ object: "page", entry: [] });
    r = await fetch(`${base}/webhook/meta`, { method: "POST", body, headers: { "x-hub-signature-256": "sha256=bad" } });
    assert.equal(r.status, 401);
    const sig = "sha256=" + crypto.createHmac("sha256", "sec").update(body).digest("hex");
    r = await fetch(`${base}/webhook/meta`, { method: "POST", body, headers: { "x-hub-signature-256": sig } });
    assert.equal(r.status, 200);
    r = await fetch(`${base}/api/state`);
    assert.equal(r.status, 401);
    r = await fetch(`${base}/api/state`, { headers: { Authorization: "Bearer adm" } });
    assert.equal(r.status, 200);
    const st = await r.json();
    assert.ok(Array.isArray(st.activity));
    assert.equal(typeof st.mode.dryRun, "boolean");
    // دفعة بوستات معلّقة لازم تضل بالحالة حتى لو في بوستات منشورة كثير بعدها
    const pend = await store.insert("posts", { kind: "x", status: "pending", due_at: new Date().toISOString(), data: { text: "p" } });
    for (let i = 0; i < 45; i++) await store.insert("posts", { kind: "x", status: "published", due_at: new Date().toISOString(), data: { text: "x" } });
    r = await fetch(`${base}/api/state`, { headers: { Authorization: "Bearer adm" } });
    assert.ok((await r.json()).posts.some((p) => p.id === pend.id));
    r = await fetch(`${base}/api/leads/999`, { headers: { Authorization: "Bearer adm" } });
    assert.equal(r.status, 404);
  } finally {
    srv.close();
  }
});

test("رسالتين من زبون جديد بنفس اللحظة: بطاقة وحدة", async () => {
  const store = memoryStore();
  const reply = { match: sysHas("وضع المسنجر"), reply: () => text("أنا نور، المساعدة الآلية لسنام. بيت ولا مزرعة؟") };
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([reply, { ...reply }]) });
  await team.ingest([{ kind: "message", ref: "P1", data: { psid: "P1", mid: "a", text: "مرحبا" } }]);
  const first = team.processEvents();
  await team.ingest([{ kind: "message", ref: "P1", data: { psid: "P1", mid: "b", text: "بدي نظام" } }]);
  await Promise.all([first, team.processEvents()]);
  assert.equal((await store.find("leads", { kind: "lead" })).length, 1);
  assert.equal((await store.find("events", { status: "done" })).length, 2);
});

test("نور حوّلت لعبد الرحمن: البطاقة بتوقف وما بتروح للمهندس", async () => {
  const store = memoryStore();
  const client = fakeClaude([
    { match: (p) => p.messages.length === 1, reply: () => toolUse(["update_lead", { property: "home", area: "عمّان", system: "grid", bill_jd: 50, phase: "1ph" }], ["escalate_to_owner", { reason: "شكوى" }]) },
    { match: sysHas("وضع المسنجر"), reply: () => text("أنا نور، المساعدة الآلية لسنام. بتأكدلك من عبد الرحمن وبرجعلك.") },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client });
  await team.ingest([{ kind: "message", ref: "P2", data: { psid: "P2", mid: "x", text: "عندي شكوى" } }]);
  await team.processEvents();
  const [lead] = await store.find("leads", { kind: "lead" });
  assert.equal(lead.status, "needs_owner");
  assert.equal(lead.data.flag, "شكوى");
});

test("سعر معدّل من عبد الرحمن: الزبون بيشوف رقم واحد", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const team = makeTeam({ store, meta, client: fakeClaude([]) });
  const row = await store.insert("leads", { kind: "lead", status: "priced", data: { a: {}, psid: "P3", c: { price_jd: 2600 }, history: [] } });
  await store.insert("messages", { kind: "in", lead_id: row.id, data: { text: "تمام" } });
  const ap = await store.insert("approvals", { kind: "quote", status: "pending", lead_id: row.id, data: { price_jd: 2600, quote_text: "السعر الإجمالي 2,600 دينار شامل التركيب." } });
  const r = await team.decide(ap.id, true, { price: 3000 });
  assert.equal(r.sent, true);
  const sent = meta.calls.at(-1).args[1];
  assert.match(sent, /3000 دينار/);
  assert.doesNotMatch(sent, /2,?600/);
});

test("بعد التركيب: مهام المتابعة كلها بتظهر لعبد الرحمن", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const row = await store.insert("leads", { kind: "lead", status: "won", data: { a: { property: "farm" }, history: [] } });
  await team.setStage(row.id, "installed");
  const tasks = await store.find("tasks", { lead_id: row.id });
  assert.equal(tasks.length, 4);
  assert.ok(tasks.every((t) => t.data.owner === "owner"));
});

test("المحادثة مع الموظفين من اللوحة", async () => {
  const store = memoryStore();
  const client = fakeClaude([{ match: sysHas("بتحكي مع عبد الرحمن"), reply: () => text("أهلين، ما في زبائن لسا.") }]);
  const team = makeTeam({ store, meta: fakeMeta(), client });
  const cfg = { adminToken: "adm", claudeReady: true };
  const srv = makeServer({ team, store, cfg, client }).listen(0);
  const base = `http://localhost:${srv.address().port}`;
  const post = (b) => fetch(`${base}/api/chat`, { method: "POST", headers: { Authorization: "Bearer adm" }, body: JSON.stringify(b) });
  try {
    let r = await post({ agent: "hacker", messages: [{ role: "user", text: "هاي" }] });
    assert.equal(r.status, 400);
    r = await post({ agent: "manager", messages: [{ role: "assistant", text: "x" }] });
    assert.equal(r.status, 400);
    r = await post({ agent: "manager", messages: [{ role: "user", text: "شو الوضع؟" }] });
    assert.equal(r.status, 200);
    assert.match((await r.json()).text, /أهلين/);
    const logs = await store.find("log", { status: "owner_chat" });
    assert.equal(logs.length, 1);
  } finally {
    srv.close();
  }
});

test("المحادثة بدون مفتاح Claude بترد رسالة واضحة", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const srv = makeServer({ team, store, cfg: { adminToken: "adm" } }).listen(0);
  try {
    const r = await fetch(`http://localhost:${srv.address().port}/api/chat`, { method: "POST", headers: { Authorization: "Bearer adm" }, body: JSON.stringify({ agent: "sama", messages: [{ role: "user", text: "هاي" }] }) });
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /ANTHROPIC_API_KEY/);
  } finally {
    srv.close();
  }
});

test("مهندس IT بيفحص النظام وما بيكشف قيمة أي مفتاح", async () => {
  const store = memoryStore();
  const secrets = { adminToken: "adm-SECRET-1", pageToken: "EAAG-SECRET-2", appSecret: "app-SECRET-3", verifyToken: "vt-SECRET-4", databaseUrl: "postgres://u:SECRET-5@h/db" };
  const cfg = { ...secrets, claudeReady: true, pageId: "1490869464103521", dryRun: true, model: "claude-opus-5-5" };
  let toolResult = "";
  const client = fakeClaude([
    { match: (p) => sysHas("مهندس IT")(p) && p.tools?.some((t) => t.name === "system_check") && p.messages.length === 1, reply: () => toolUse(["system_check", {}]) },
    { match: (p) => { const last = p.messages.at(-1); const r = Array.isArray(last?.content) && last.content.find((c) => c.type === "tool_result"); if (r) toolResult = typeof r.content === "string" ? r.content : JSON.stringify(r.content); return !!r; }, reply: () => text("النظام شغّال بوضع التجربة.") },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client });
  await team.log("nour", "agent_error", { ok: false, error: "boom" });
  const srv = makeServer({ team, store, cfg, client }).listen(0);
  try {
    const r = await fetch(`http://localhost:${srv.address().port}/api/chat`, { method: "POST", headers: { Authorization: "Bearer adm-SECRET-1" }, body: JSON.stringify({ agent: "it", messages: [{ role: "user", text: "افحصلي النظام" }] }) });
    assert.equal(r.status, 200);
    assert.match((await r.json()).text, /وضع التجربة/);
    assert.match(toolResult, /"facebook_page":true/);
    assert.match(toolResult, /"errors":1/);
    assert.doesNotMatch(toolResult, /SECRET/);
  } finally {
    srv.close();
  }
});

const TXT = "الشمسي بيشتغل بالشتا؟ آه بيشتغل، بس إنتاجه بيقل عن الصيف لأنه النهار أقصر والشمس أوطى والغيوم بتخفف الإشعاع. عشان هيك بنصمم النظام على استهلاكك طول السنة مش على شهر واحد، وكل التفاصيل بتوصلك بعرض مكتوب قبل أي التزام.\n\nتواصل معنا على واتساب 0790619770\n#سنام #طاقة_شمسية #الأردن";
test("زر «انشر هلأ»: بوست مجدول بينشر فوراً ومرة وحدة بس", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const team = makeTeam({ store, meta, client: fakeClaude([]) });
  const p = await store.insert("posts", { kind: "x", status: "approved", due_at: new Date(Date.now() + 864e5).toISOString(), data: { text: TXT } });
  const r = await team.sama.publishNow(p.id);
  assert.equal(r.ok, true);
  assert.equal(meta.calls.filter((c) => c.name === "publishPost").length, 1);
  assert.equal((await store.get("posts", p.id)).status, "published");
  const again = await team.sama.publishNow(p.id);
  assert.equal(again.ok, false);
  assert.equal(meta.calls.filter((c) => c.name === "publishPost").length, 1);
});

test("النشر المجدول: بوست واحد بالمسا حتى لو في أكثر بنفس الموعد", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const team = makeTeam({ store, meta, client: fakeClaude([]) });
  const slot = "2026-12-04T17:00:00.000Z"; // 8 مساءً بعمّان
  for (let i = 0; i < 3; i++) await store.insert("posts", { kind: "x", status: "approved", due_at: slot, data: { text: TXT } });
  const pubs = () => meta.calls.filter((c) => c.name === "publishPost").length;
  await team.sama.publishDue("2026-12-04T17:05:00.000Z");
  await team.sama.publishDue("2026-12-04T18:00:00.000Z");
  assert.equal(pubs(), 1);
  // اليوم التالي الصبح: لسا بيستنى المسا
  await team.sama.publishDue("2026-12-05T06:00:00.000Z");
  assert.equal(pubs(), 1);
  await team.sama.publishDue("2026-12-05T17:01:00.000Z");
  await team.sama.publishDue("2026-12-05T19:00:00.000Z");
  assert.equal(pubs(), 2);
});

test("بوست فوري من سما: بينكتب «بانتظار موافقتك» وما بينشر لحاله", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([{ match: sysHas("سما"), reply: () => json({ text: TXT, image_idea: "ألواح على سطح بيوم غايم" }) }]);
  const team = makeTeam({ store, meta, client });
  const r = await team.sama.draftNow("الشمسي بالشتا");
  assert.equal(r.ok, true);
  const p = await store.get("posts", r.id);
  assert.equal(p.status, "pending");
  await team.sama.publishDue(new Date(Date.now() + 864e5).toISOString());
  assert.equal(meta.calls.filter((c) => c.name === "publishPost").length, 0);
  assert.equal((await team.sama.publishNow(r.id)).ok, true);
});

test("صورة البوست: بتنرسم، بتنعرض برابط عام بمفتاح، وبتروح مع النشر", async () => {
  const { config } = await import("../src/config.js");
  const store = memoryStore();
  const meta = fakeMeta();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080"><rect width="1080" height="1080" fill="#DCEBF5"/><circle cx="540" cy="300" r="120" fill="#DAA71E"/></svg>';
  const client = fakeClaude([{ match: sysHas("رسّامة"), reply: () => json({ svg }) }]);
  const team = makeTeam({ store, meta, client });
  const p = await store.insert("posts", { kind: "x", status: "approved", due_at: new Date().toISOString(), data: { text: TXT, image_idea: "شمس" } });
  const withImg = await team.sama.attachImage(p.id);
  assert.equal(withImg.data.image_svg, svg);
  const srv = makeServer({ team, store, cfg: { adminToken: "adm" } }).listen(0);
  try {
    const base = `http://localhost:${srv.address().port}`;
    let r = await fetch(`${base}/img/post/${p.id}-${withImg.data.image_key}.png`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "image/png");
    r = await fetch(`${base}/img/post/${p.id}-deadbeefdeadbeef.png`);
    assert.equal(r.status, 404);
    const st = await (await fetch(`${base}/api/state`, { headers: { Authorization: "Bearer adm" } })).json();
    const sp = st.posts.find((x) => x.id === p.id);
    assert.equal(sp.data.image_svg, undefined);
    assert.ok(sp.data.image_path.endsWith(".png"));
  } finally { srv.close(); }
  const old = config.publicUrl;
  config.publicUrl = "https://sanam.example";
  try {
    assert.equal((await team.sama.publishNow(p.id)).ok, true);
    const call = meta.calls.find((c) => c.name === "publishPost");
    assert.match(call.args[1], /^https:\/\/sanam\.example\/img\/post\/\d+-[a-f0-9]+\.png$/);
  } finally { config.publicUrl = old; }
});

test("رسمة فيها كتابة أو سكربت بتنرفض وبتنحط الرسمة الاحتياطية", async () => {
  const { safeSvg } = await import("../src/post-image.js");
  assert.equal(safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>سنام</text></svg>'), null);
  assert.equal(safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>'), null);
  assert.equal(safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><image href="http://x/a.png"/></svg>'), null);
  const store = memoryStore();
  const client = fakeClaude([{ match: sysHas("رسّامة"), reply: () => json({ svg: "<svg><text>x</text></svg>" }) }, { match: sysHas("رسّامة"), reply: () => json({ svg: "bad" }) }]);
  const team = makeTeam({ store, meta: fakeMeta(), client });
  const p = await store.insert("posts", { kind: "x", status: "pending", data: { text: TXT } });
  const out = await team.sama.attachImage(p.id);
  assert.equal(out.data.image_generated, false);
  assert.ok(out.data.image_svg.startsWith("<svg"));
});
