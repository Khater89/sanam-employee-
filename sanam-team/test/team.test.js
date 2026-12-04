// غرفة الفريق: رسائل ومهام داخلية، تسليم بين المراحل، ردود تلقائية بحدود، وما في إشي بيطلع لفيسبوك
import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryStore } from "../src/store/memory.js";
import { makeTeam } from "../src/orchestrator.js";
import { makeServer } from "../src/server.js";
import { fakeClaude, fakeMeta, sysHas, text, toolUse } from "./helpers.js";

const cfgOn = { claudeReady: true, teamDailyLimit: 40, nourEnabled: true };

test("رسالة من المدير للمهندس: المهندس بيرد لحاله والرد بيرجع للمدير بنفس الموضوع", async () => {
  const store = memoryStore();
  const meta = fakeMeta();
  const client = fakeClaude([{ match: sysHas("غرفة الفريق"), reply: () => text("تمام، بخلّص تصميمه اليوم.") }]);
  const team = makeTeam({ store, meta, client, cfg: cfgOn });
  const m = await team.room.send({ from: "manager", to: "engineer", text: "وين وصل تصميم أبو خالد؟", kind: "task", due_days: 1 });
  assert.ok(m.due_at);
  assert.equal(await team.room.processInbox(), 1);

  const all = await store.find("team_msgs", {});
  assert.equal(all.length, 2);
  const reply = all[1];
  assert.equal(reply.data.from, "engineer");
  assert.equal(reply.ref, "manager");
  assert.equal(reply.data.thread, m.id);
  assert.equal(reply.data.reply_to, m.id);
  assert.equal((await store.get("team_msgs", m.id)).status, "read");
  // ولا إشي طلع لفيسبوك
  assert.equal(meta.calls.length, 0);
  // المهندس شاف ملف غرفة الفريق بتعليماته
  assert.ok(client.calls[0].system[0].text.includes("team-room.md"));
});

test("لا_رد: الموظف ما بيرد على شكراً، والرسائل لعبد الرحمن ما بيردّ عليها حدا", async () => {
  const store = memoryStore();
  const client = fakeClaude([{ match: sysHas("غرفة الفريق"), reply: () => text("لا_رد") }]);
  const team = makeTeam({ store, meta: fakeMeta(), client, cfg: cfgOn });
  await team.room.send({ from: "pricing", to: "engineer", text: "شكراً" });
  await team.room.send({ from: "manager", to: "owner", text: "عندك عرض بستنى" });
  await team.room.processInbox();
  assert.equal(client.calls.length, 1);
  assert.equal((await store.find("team_msgs", {})).length, 2);
  const [own] = await store.find("team_msgs", { ref: "owner" });
  assert.equal(own.status, "new");
});

test("حماية من اللف: بعد 6 ردود بنفس الموضوع بيوقفوا، وفي حد يومي", async () => {
  const store = memoryStore();
  const client = fakeClaude(Array.from({ length: 20 }, () => ({ match: sysHas("غرفة الفريق"), reply: () => text("طيب، وإنت؟") })));
  const team = makeTeam({ store, meta: fakeMeta(), client, cfg: cfgOn });
  await team.room.send({ from: "sama", to: "nour", text: "شو أكثر سؤال اليوم؟" });
  for (let i = 0; i < 10; i++) await team.room.processInbox();
  const msgs = await store.find("team_msgs", {});
  assert.equal(Math.max(...msgs.map((m) => m.data.depth)), 6);
  assert.equal(client.calls.length, 6);

  // الحد اليومي
  const store2 = memoryStore();
  const client2 = fakeClaude(Array.from({ length: 5 }, () => ({ match: () => true, reply: () => text("لا_رد") })));
  const team2 = makeTeam({ store: store2, meta: fakeMeta(), client: client2, cfg: { ...cfgOn, teamDailyLimit: 2 } });
  for (let i = 0; i < 4; i++) await team2.room.send({ from: "owner", to: "it", text: `سؤال ${i}` });
  await team2.room.processInbox();
  assert.equal(client2.calls.length, 2);
  assert.equal((await store2.find("team_msgs", { status: "new" })).length, 2);
});

test("بدون مفتاح Claude: الرسائل بتستنى وما في أي طلب", async () => {
  const store = memoryStore();
  const client = fakeClaude([]);
  const team = makeTeam({ store, meta: fakeMeta(), client, cfg: { claudeReady: false } });
  await team.room.send({ from: "owner", to: "manager", text: "شو الوضع؟" });
  assert.equal(await team.room.processInbox(), 0);
  assert.equal(client.calls.length, 0);
});

test("الموظف بيبعت مهمة لزميل بأداة، والمستلم بيعلّمها خلصت", async () => {
  const store = memoryStore();
  const lead = await store.insert("leads", { kind: "lead", status: "designed", data: { a: { name: "أم يزن" }, history: [] } });
  const client = fakeClaude([
    { match: (p) => sysHas("غرفة الفريق")(p) && p.messages.length === 1, reply: () => toolUse(["send_team_message", { to: "pricing", text: "سعّر أم يزن لو سمحت", kind: "task", lead_id: lead.id, due_days: 1 }]) },
    { match: sysHas("غرفة الفريق"), reply: () => text("بعتت للتسعير.") },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client, cfg: cfgOn });
  await team.room.send({ from: "owner", to: "manager", text: "خلّي التسعير يخلّص أم يزن" });
  await team.room.processInbox(1);
  const task = (await store.find("team_msgs", { ref: "pricing" }))[0];
  assert.equal(task.kind, "task");
  assert.equal(task.lead_id, lead.id);
  assert.equal(task.data.from, "manager");
  const open = await team.room.openTasks();
  assert.equal(open.length, 1);

  // التسعير ما بقدر يعلّم مهمة مش إله
  const [ownerMsg] = await store.find("team_msgs", { ref: "manager" });
  await assert.rejects(team.room.tools("pricing").find((t) => t.name === "mark_task_done").run({ id: ownerMsg.id }), /مش إلك/);
  await team.room.tools("pricing").find((t) => t.name === "mark_task_done").run({ id: task.id });
  assert.equal((await team.room.openTasks()).length, 0);
});

test("التسليم بين المراحل بيطلع رسالة مرة وحدة، والخطأ بيروح لعبد الرحمن ومهندس IT", async () => {
  const store = memoryStore();
  const client = fakeClaude([
    { match: (p) => p.messages.length === 1, reply: () => toolUse(["save_design", { stype: "grid", kwp: 20, kwac: 20, phase: "3ph", annual_kwh: 1, summary: "x", site_visit_questions: [] }]) },
    { match: () => true, reply: () => text("وقفت") },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client, fetchImpl: async () => { throw new Error("offline"); }, cfg: { claudeReady: false } });
  const row = await store.insert("leads", { kind: "lead", status: "qualified", data: { a: { name: "محل الياسمين", property: "commercial", system: "hybrid", area: "الزرقاء", bill_jd: 400 }, history: [] } });
  await team.advance(row.id);
  await team.advance(row.id);
  const msgs = await store.find("team_msgs", {});
  const handoffs = msgs.filter((m) => m.kind === "handoff");
  assert.equal(handoffs.length, 1);
  assert.equal(handoffs[0].data.from, "nour");
  assert.equal(handoffs[0].ref, "engineer");
  assert.ok(msgs.some((m) => m.kind === "alert" && m.ref === "owner"));
  assert.equal(msgs.filter((m) => m.kind === "alert" && m.ref === "owner").length, 1);
});

test("اللوحة: عبد الرحمن بيبعت للكل ولموظف، وبيشوف الرسائل بالحالة", async () => {
  const store = memoryStore();
  const cfg = { adminToken: "adm", claudeReady: false };
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]), cfg });
  const srv = makeServer({ team, store, cfg }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const post = (p, b) => fetch(base + p, { method: "POST", headers: { Authorization: "Bearer adm", "Content-Type": "application/json" }, body: JSON.stringify(b) });
  try {
    assert.equal((await fetch(`${base}/api/team`, { method: "POST", body: "{}" })).status, 401);
    assert.equal((await post("/api/team", { to: "nobody", text: "x" })).status, 400);
    assert.equal((await post("/api/team", { to: "all", text: "يوم الجمعة عطلة" })).status, 200);
    assert.equal((await post("/api/team", { to: "sama", text: "اكتبي عن الشتا", kind: "task", due_days: 2 })).status, 200);
    const s = await (await fetch(`${base}/api/state`, { headers: { Authorization: "Bearer adm" } })).json();
    assert.equal(s.team.length, 2);
    const ann = s.team.find((t) => t.to === "all");
    assert.equal(ann.kind, "announce");
    assert.equal(ann.status, "read");
    const task = s.team.find((t) => t.to === "sama");
    assert.equal(task.kind, "task");
    assert.equal(task.status, "new");
    assert.equal((await post(`/api/team/${task.id}/done`, {})).status, 200);
    assert.equal((await store.get("team_msgs", task.id)).status, "done");
  } finally {
    srv.close();
  }
});

test("التحويل لزميل ما بيصفّر العمق، ورسائل عبد الرحمن الكثيرة ما بتسد طابور الموظفين", async () => {
  const store = memoryStore();
  // كل موظف بيحوّل لزميله بدل ما يرد: لازم يوقفوا عند الحد
  const script = Array.from({ length: 30 }, (_, i) => [
    { match: (p) => sysHas("غرفة الفريق")(p) && p.messages.length === 1, reply: () => toolUse(["send_team_message", { to: i % 2 ? "engineer" : "pricing", text: "مش عندي، شوفها إنت" }]) },
    { match: sysHas("غرفة الفريق"), reply: () => text("لا_رد") },
  ]).flat();
  const client = fakeClaude(script);
  const team = makeTeam({ store, meta: fakeMeta(), client, cfg: { ...cfgOn, teamDailyLimit: 100 } });
  await team.room.send({ from: "owner", to: "engineer", text: "سعّر هالزبون" });
  for (let i = 0; i < 12; i++) await team.room.processInbox();
  const msgs = await store.find("team_msgs", {});
  assert.ok(msgs.length <= 8, `انبعت ${msgs.length}`);
  assert.equal(Math.max(...msgs.map((m) => m.data.depth)), 6);

  const store2 = memoryStore();
  const client2 = fakeClaude([{ match: () => true, reply: () => text("لا_رد") }]);
  const team2 = makeTeam({ store: store2, meta: fakeMeta(), client: client2, cfg: cfgOn });
  for (let i = 0; i < 55; i++) await team2.room.send({ from: "manager", to: "owner", text: `تنبيه ${i}` });
  await team2.room.send({ from: "owner", to: "it", text: "افحص النظام" });
  assert.equal(await team2.room.processInbox(), 1);
});
