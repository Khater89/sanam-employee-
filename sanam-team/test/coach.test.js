// المدرّب: بيقترح تعديل على تدريب موظف، وما بيتطبّق إلا بموافقة عبد الرحمن
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { memoryStore } from "../src/store/memory.js";
import { makeTeam } from "../src/orchestrator.js";
import { makeServer } from "../src/server.js";
import { kb, baseKb, resetOverrides, loadOverrides, systemFor } from "../src/knowledge.js";
import { fakeClaude, fakeMeta, sysHas, text, toolUse } from "./helpers.js";

beforeEach(() => resetOverrides());

// سطر حقيقي موجود مرة وحدة بملف نور
function lineOnce(file) {
  const all = baseKb(file);
  return all.split("\n").find((l) => l.trim().length > 20 && all.split(l).length === 2);
}

test("المدرّب: الاقتراح ما بيتطبّق قبل الموافقة، وبعدها بيوصل لتعليمات الموظف", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const old = lineOnce("nour");
  const r = await team.coach.proposeEdit({ file: "nour", old_text: old, new_text: `${old}\n- الرد العام جملتين بالكثير.`, reason: "الردود العامة طويلة" });
  assert.equal(kb("nour"), baseKb("nour"));
  const ap = await store.get("approvals", r.approval_id);
  assert.equal(ap.kind, "kb_edit");
  assert.equal(ap.status, "pending");

  await team.decide(ap.id, true, {});
  assert.match(kb("nour"), /الرد العام جملتين بالكثير/);
  assert.match(systemFor("نور", ["nour"]), /الرد العام جملتين بالكثير/);
  assert.equal((await store.get("approvals", ap.id)).status, "done");

  // بعد إعادة التشغيل التعديل بيرجع من قاعدة البيانات
  resetOverrides();
  assert.doesNotMatch(kb("nour"), /الرد العام جملتين بالكثير/);
  assert.equal(await loadOverrides(store), 1);
  assert.match(kb("nour"), /الرد العام جملتين بالكثير/);
});

test("المدرّب: الرفض ما بيغيّر إشي، وعبد الرحمن بيقدر يعدّل النص قبل الموافقة", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const old = lineOnce("sama");
  const a = await team.coach.proposeEdit({ file: "sama", old_text: old, new_text: `${old} (أ)`, reason: "تجربة" });
  await team.decide(a.approval_id, false, { note: "مش هيك" });
  assert.equal(kb("sama"), baseKb("sama"));

  const b = await team.coach.proposeEdit({ file: "sama", old_text: old, new_text: `${old} (ب)`, reason: "تجربة" });
  await team.decide(b.approval_id, true, { text: `${old} (نص عبد الرحمن)` });
  assert.ok(kb("sama").includes(`${old} (نص عبد الرحمن)`));
  assert.ok(!kb("sama").includes("(ب)"));
  const fb = await team.coach.feedback(7);
  assert.ok(fb.owner_notes.some((n) => n.note === "مش هيك" && n.decision === "رفض"));
});

test("المدرّب: حدود الاقتراح", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const p = (x) => team.coach.proposeEdit({ file: "nour", old_text: lineOnce("nour"), new_text: "جديد", reason: "سبب", ...x });
  await assert.rejects(p({ file: "coach", old_text: lineOnce("coach") }), /ملفه/);
  await assert.rejects(p({ file: "nothing" }), /مش موجود/);
  await assert.rejects(p({ old_text: "نص مش موجود بالملف أبداً 123" }), /مش موجود بالملف/);
  await assert.rejects(p({ reason: "" }), /السبب/);
  await assert.rejects(p({ old_text: baseKb("nour").slice(0, 1600) }), /كبير/);
  for (let i = 0; i < 5; i++) await team.coach.proposeEdit({ file: "nour", old_text: lineOnce("nour"), new_text: `x${i}`, reason: "r" }).catch(() => {});
  const files = ["sama", "engineer", "pricing", "projects", "finance"];
  for (const f of files) await team.coach.proposeEdit({ file: f, old_text: lineOnce(f), new_text: "y", reason: "r" }).catch(() => {});
  assert.ok((await team.coach.pending()).length <= 5);
});

test("المدرّب: إذا الملف تغيّر بعد الاقتراح، الموافقة ما بتخرّبه وبتضل معلّقة", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const old = lineOnce("engineer");
  const a = await team.coach.proposeEdit({ file: "engineer", old_text: old, new_text: "أ", reason: "r1" });
  const b = await team.coach.proposeEdit({ file: "engineer", old_text: `${old}\n`, new_text: "ب\n", reason: "r2" }).catch(() => null);
  await team.decide(a.approval_id, true, {});
  if (b) {
    await assert.rejects(team.decide(b.approval_id, true, {}), /تغيّر/);
    assert.equal((await store.get("approvals", b.approval_id)).status, "pending");
  }
  assert.ok(kb("engineer").includes("أ"));
});

test("المحادثة مع المدرّب: بيقرأ الأخطاء وبيقترح، والاقتراح بيستنى عبد الرحمن", async () => {
  const store = memoryStore();
  const old = lineOnce("nour");
  const client = fakeClaude([
    { match: (p) => sysHas("المدرّب")(p) && p.tools?.some((t) => t.name === "propose_edit") && p.messages.length === 1, reply: () => toolUse(["review_feedback", { days: 7 }]) },
    { match: (p) => p.messages.length === 3, reply: () => toolUse(["propose_edit", { file: "nour", old_text: old, new_text: `${old}\n- قصّري.`, reason: "ردود طويلة" }]) },
    { match: (p) => p.messages.length === 5, reply: () => text("اقترحت تعديل على نور، بستنى موافقتك.") },
  ]);
  const team = makeTeam({ store, meta: fakeMeta(), client });
  await team.log("nour", "guard_block", { where: "public", problems: ["الرد العام طويل"], text: "..." });
  const cfg = { adminToken: "t", claudeReady: true };
  const srv = makeServer({ team, store, cfg, client }).listen(0);
  try {
    const r = await fetch(`http://localhost:${srv.address().port}/api/chat`, { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ agent: "coach", messages: [{ role: "user", text: "نور بتطوّل، صلّحها" }] }) });
    assert.equal(r.status, 200);
    assert.match((await r.json()).text, /موافقتك/);
    const fbResult = client.calls[1].messages[2].content[0].content;
    assert.match(fbResult, /الرد العام طويل/);
    const pend = await team.coach.pending();
    assert.equal(pend.length, 1);
    assert.equal(kb("nour"), baseKb("nour"));
    // الموافقة من اللوحة
    const d = await fetch(`http://localhost:${srv.address().port}/api/approvals/${pend[0].id}`, { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ approve: true }) });
    assert.equal(d.status, 200);
    assert.match(kb("nour"), /- قصّري\./);
  } finally {
    srv.close();
  }
});

test("تعديل عبد الرحمن على بوست سما بينحفظ كملاحظة للمدرّب", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const post = await store.insert("posts", { status: "pending", data: { text: "نص سما" } });
  const srv = makeServer({ team, store, cfg: { adminToken: "t" } }).listen(0);
  try {
    await fetch(`http://localhost:${srv.address().port}/api/posts/${post.id}`, { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ text: "نص عبد الرحمن" }) });
    const fb = await team.coach.feedback(7);
    assert.equal(fb.owner_edits.length, 1);
    assert.equal(fb.owner_edits[0].before, "نص سما");
  } finally {
    srv.close();
  }
});

test("المدرّب: موافقتين بنفس اللحظة على نفس الملف، التعديلين بيضلّوا", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const lines = baseKb("pricing").split("\n").filter((l) => l.trim().length > 20 && baseKb("pricing").split(l).length === 2);
  const a = await team.coach.proposeEdit({ file: "pricing", old_text: lines[0], new_text: `${lines[0]} [أ]`, reason: "r" });
  const b = await team.coach.proposeEdit({ file: "pricing", old_text: lines[lines.length - 1], new_text: `${lines[lines.length - 1]} [ب]`, reason: "r" });
  const [ra, rb, rDup] = await Promise.allSettled([team.decide(a.approval_id, true, {}), team.decide(b.approval_id, true, {}), team.decide(a.approval_id, true, {})]);
  assert.equal(ra.status, "fulfilled");
  assert.equal(rb.status, "fulfilled");
  assert.equal(rDup.status, "rejected");
  assert.ok(kb("pricing").includes("[أ]") && kb("pricing").includes("[ب]"));
  assert.equal((await store.find("kb", { ref: "pricing", status: "active" })).length, 1);
});

test("المدرّب: الملاحظات بتنقرا حتى لو التاريخ Date (Postgres)", async () => {
  const store = memoryStore();
  const team = makeTeam({ store, meta: fakeMeta(), client: fakeClaude([]) });
  const orig = store.find.bind(store);
  store.find = async (...args) => (await orig(...args)).map((r) => ({ ...r, updated_at: new Date(r.updated_at), created_at: new Date(r.created_at) }));
  await store.insert("posts", { status: "approved", data: { text: "بعد", original_text: "قبل" } });
  await store.insert("approvals", { kind: "post_batch", status: "rejected", data: { owner_note: "أقصر" } });
  const fb = await team.coach.feedback(7);
  assert.equal(fb.owner_edits.length, 1);
  assert.equal(fb.owner_notes.length, 1);
});
