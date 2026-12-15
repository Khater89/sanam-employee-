// المدرّب: بيراجع شغل الموظفين (ملاحظات عبد الرحمن + الأخطاء) وبيقترح تعديلات على ملفات تدريبهم.
// ولا تعديل بينطبق بدون موافقة عبد الرحمن: الاقتراح بيروح لطابور الموافقات (kind: kb_edit).
// بعد الموافقة التعديل بينحفظ بجدول kb وبيتطبّق فوراً على الموظف. ملف تدريبه: knowledge/coach.md
import { runAgent } from "../claude.js";
import { systemFor, kb, KB_FILES, kbInfo, hashText, setOverride } from "../knowledge.js";

// مين بيستعمل كل ملف (للعرض وللمدرّب)
export const FILE_USERS = {
  manager: ["المدير"], "lead-card": ["المدير", "نور", "المهندس", "التسعير"],
  sama: ["سما"], "sanam-brand": ["سما"],
  nour: ["نور"], "nour-knowledge": ["نور"],
  engineer: ["المهندس المصمم"], pricing: ["التسعير"], "pricing-knowledge": ["التسعير"],
  projects: ["المشاريع"], aftersales: ["ما بعد البيع"], finance: ["المالية"], it: ["مهندس IT"],
  coach: ["المدرّب"], "sanam-profile": ["كل الموظفين"],
};

// المدرّب ما بيعدّل ملفه هو
export const LOCKED_FILES = new Set(["coach"]);
export const MAX_PENDING = 5;
const MAX_OLD = 1500;
const MAX_NEW = 4000;
const ERRORS = new Set(["post_failed", "publish_failed", "agent_error", "advance_failed", "event_failed", "guard_block", "loop_guard"]);
const AGENT_OF = { post_batch: "sama", quote: "pricing", kb_edit: "coach" };

const count = (hay, needle) => (needle ? hay.split(needle).length - 1 : 0);
// Postgres بيرجّع Date والذاكرة بترجّع نص: بنقارن بالأرقام
const ms = (t) => (t ? new Date(t).getTime() : NaN);

// قفل لكل ملف: موافقتين بنفس اللحظة على نفس الملف ما بيمسحوا بعض
const locks = new Map();
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

export function makeCoach({ store, log, client }) {
  // ملاحظات عبد الرحمن والأخطاء آخر كم يوم
  async function feedback(days = 7) {
    const sinceMs = Date.now() - Math.min(Math.max(Number(days) || 7, 1), 30) * 864e5;
    const since = new Date(sinceMs).toISOString();
    const [logs, decided, posts] = await Promise.all([
      store.find("log", {}, { since }),
      store.find("approvals", { status: ["approved", "rejected", "done"] }, { desc: true, limit: 80 }),
      store.find("posts", {}, { desc: true, limit: 40 }),
    ]);
    const errors = logs.filter((l) => ERRORS.has(l.status) || l.data?.ok === false).slice(-40).map((l) => ({
      employee: l.kind, what: l.status, at: l.created_at,
      problems: l.data?.problems, feedback: l.data?.feedback, error: l.data?.error ? String(l.data.error).slice(0, 200) : undefined,
      text: l.data?.text ? String(l.data.text).slice(0, 400) : undefined,
    }));
    const owner_notes = decided
      .filter((a) => a.data?.owner_note && ms(a.data.decided_at || a.updated_at) >= sinceMs)
      .map((a) => ({ employee: AGENT_OF[a.kind] || a.kind, decision: a.status === "rejected" ? "رفض" : "وافق", note: a.data.owner_note, at: a.data.decided_at }));
    const owner_edits = posts
      .filter((p) => p.data?.original_text && p.data.original_text !== p.data.text && ms(p.updated_at) >= sinceMs)
      .map((p) => ({ employee: "sama", what: "عبد الرحمن عدّل نص البوست قبل النشر", before: p.data.original_text.slice(0, 600), after: String(p.data.text).slice(0, 600) }));
    const by_employee = {};
    for (const e of errors) by_employee[e.employee] = (by_employee[e.employee] || 0) + 1;
    return { since, errors_count: errors.length, by_employee, owner_notes, owner_edits, errors };
  }

  async function pending() {
    return store.find("approvals", { kind: "kb_edit", status: "pending" });
  }

  // اقتراح تعديل: نص قديم موجود مرة وحدة بالملف ← نص جديد. ما بيتطبّق قبل الموافقة.
  async function proposeEdit({ file, old_text, new_text, reason }, by = "coach") {
    file = String(file || "").replace(/\.md$/, "");
    old_text = String(old_text ?? "");
    new_text = String(new_text ?? "");
    reason = String(reason || "").trim();
    if (!KB_FILES.includes(file)) throw new Error(`ملف مش موجود: ${file}. الملفات: ${KB_FILES.join("، ")}`);
    if (LOCKED_FILES.has(file)) throw new Error("المدرّب ما بيعدّل ملفه هو. هاد بيصير من عبد الرحمن أو مهندس IT.");
    if (!reason) throw new Error("اكتب السبب بجملة وحدة");
    if (!old_text.trim()) throw new Error("لازم نص قديم من الملف (عشان نعرف وين التعديل). لإضافة سطر، خذ السطر اللي قبله وحطه بالقديم والجديد مع السطر الجديد.");
    if (old_text === new_text) throw new Error("النص الجديد نفس القديم");
    if (old_text.length > MAX_OLD) throw new Error(`التعديل كبير (${old_text.length} حرف). قسّمه لتعديلات أصغر، ممنوع تمسح أقسام كاملة.`);
    if (new_text.length > MAX_NEW) throw new Error("النص الجديد طويل كثير");
    if (old_text.length > 200 && new_text.trim().length < old_text.length / 4) throw new Error("التعديل بيمسح معظم النص. أصغر تعديل بيحل المشكلة بس.");
    const current = kb(file);
    const n = count(current, old_text);
    if (n !== 1) throw new Error(n ? `النص القديم موجود ${n} مرات. زيد كلمات حواليه عشان يصير مرة وحدة.` : "النص القديم مش موجود بالملف حرفياً. اقرأ الملف (read_file) وانسخ منه بالحرف.");
    const open = await pending();
    if (open.length >= MAX_PENDING) throw new Error(`في ${open.length} اقتراحات لسا بتستنى عبد الرحمن. استنى لحد ما يحسمهم.`);
    if (open.some((a) => a.data.file === file && a.data.old_text === old_text)) throw new Error("في اقتراح على نفس النص لسا بيستنى");
    const who = (FILE_USERS[file] || [file]).join("، ");
    const ap = await store.insert("approvals", {
      kind: "kb_edit", status: "pending", ref: file,
      data: { file, who, old_text, new_text, reason, by, base_hash: hashText(current), summary: `المدرّب: تعديل على ملف ${who}: ${reason}`.slice(0, 200) },
    });
    await log("coach", "kb_proposal", { approval_id: ap.id, file, reason });
    return { approval_id: ap.id, status: "بانتظار موافقة عبد الرحمن" };
  }

  // بعد موافقة عبد الرحمن (من orchestrator.decide)
  function applyEdit(ap, finalNew, ownerNote = "") {
    return withLock(`kb:${ap.data.file}`, () => applyLocked(ap, finalNew, ownerNote));
  }
  async function applyLocked(apIn, finalNew, ownerNote) {
    // نقرأ الموافقة من جديد جوّا القفل: إذا انحسمت بطلب ثاني، ما منطبّقها مرتين
    const ap = await store.get("approvals", apIn.id);
    if (!ap || ap.status !== "pending") throw new Error("الموافقة مش موجودة أو انحسمت");
    const { file, old_text } = ap.data;
    const new_text = typeof finalNew === "string" && finalNew.trim() ? finalNew : ap.data.new_text;
    const current = kb(file);
    const n = count(current, old_text);
    if (n !== 1) {
      await log("coach", "kb_edit_failed", { approval_id: ap.id, file, ok: false, error: "الملف تغيّر بعد الاقتراح" });
      throw new Error("الملف تغيّر بعد ما انكتب الاقتراح، والنص القديم مش موجود فيه مرة وحدة. خلي المدرّب يكتب الاقتراح من جديد.");
    }
    const text = current.replace(old_text, () => new_text);
    for (const r of await store.find("kb", { ref: file, status: "active" })) await store.update("kb", r.id, { status: "replaced" });
    const row = await store.insert("kb", { kind: "edit", status: "active", ref: file, data: { text, prev_text: current, old_text, new_text, reason: ap.data.reason, approval_id: ap.id } });
    setOverride(file, text, { id: row.id, at: row.created_at });
    await store.update("approvals", ap.id, { status: "done", data: { decided_at: new Date().toISOString(), owner_note: ownerNote, kb_id: row.id, owner_changed: new_text !== ap.data.new_text } });
    await log("coach", "kb_edit_applied", { approval_id: ap.id, file, kb_id: row.id });
    return { ok: true, file, kb_id: row.id };
  }

  // تعديلات انطبقت (للتقرير وللرجوع)
  async function history(limit = 20) {
    const rows = await store.find("kb", {}, { desc: true, limit });
    return rows.map((r) => ({ kb_id: r.id, file: r.ref, status: r.status === "active" ? "شغّال" : "اتبدّل", reason: r.data.reason, at: r.created_at, old_text: r.data.old_text?.slice(0, 300), new_text: r.data.new_text?.slice(0, 300) }));
  }

  function tools() {
    return [
      {
        name: "list_files",
        description: "قائمة ملفات تدريب الموظفين: مين بيستعمل كل ملف، طوله، وإذا انعدّل.",
        input_schema: { type: "object", properties: {}, additionalProperties: false },
        run: async () => KB_FILES.map((f) => ({ file: f, used_by: FILE_USERS[f] || [], chars: kb(f).length, locked: LOCKED_FILES.has(f) || undefined, ...kbInfo(f) })),
      },
      {
        name: "read_file",
        description: "اقرأ ملف تدريب موظف كما هو هلأ (مع أي تعديل معتمد).",
        input_schema: { type: "object", properties: { file: { type: "string", enum: KB_FILES } }, required: ["file"], additionalProperties: false },
        run: async ({ file }) => kb(String(file).replace(/\.md$/, "")),
      },
      {
        name: "review_feedback",
        description: "ملاحظات عبد الرحمن (رفض أو موافقة مع ملاحظة، تعديلاته على البوستات) وأخطاء الموظفين (نص وقّفه الفحص، بوست ما زبط، خطأ) لآخر كم يوم، وتعديلات التدريب اللي انطبقت.",
        input_schema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false },
        run: async ({ days }) => ({ ...(await feedback(days)), applied_edits: await history(10), pending_proposals: (await pending()).map((a) => ({ id: a.id, file: a.data.file, reason: a.data.reason })) }),
      },
      {
        name: "propose_edit",
        description: "اقترح تعديل على ملف تدريب. old_text لازم يكون منسوخ بالحرف من الملف وموجود مرة وحدة. new_text بيحل محله. reason جملة وحدة بلغة بسيطة لعبد الرحمن. الاقتراح بيروح لعبد الرحمن وما بيتطبّق قبل موافقته.",
        input_schema: {
          type: "object",
          properties: { file: { type: "string", enum: KB_FILES }, old_text: { type: "string" }, new_text: { type: "string" }, reason: { type: "string" } },
          required: ["file", "old_text", "new_text", "reason"], additionalProperties: false,
        },
        run: async (input) => proposeEdit(input),
      },
    ];
  }

  // المراجعة الأسبوعية: بتطلّع تقرير وممكن اقتراحات (بتستنى الموافقة)
  async function weeklyReview() {
    const system = systemFor("المدرّب، مسؤول عن تصحيح وتطوير موظفي سنام", ["coach", "sanam-profile"], `هاي المراجعة الأسبوعية.
1. استعمل review_feedback لآخر 7 أيام.
2. إذا في نمط واضح (غلط تكرر، أو ملاحظة من عبد الرحمن)، اقرأ ملف الموظف (read_file) واقترح أصغر تعديل بيحله (propose_edit). بالكثير 3 اقتراحات.
3. إذا ما في نمط، ما تقترح إشي.
4. آخر إشي اكتب التقرير الأسبوعي حسب القالب بملفك، قصير وبلغة بسيطة.`);
    const res = await runAgent({ agent: "coach", system, messages: [{ role: "user", content: "ابدأ المراجعة الأسبوعية." }], tools: tools(), effort: "medium", maxTurns: 10, client });
    await log("coach", "weekly_review", { ok: !!res.text, text: res.text, stop: res.stop }, res.usage);
    return res.text;
  }

  return { feedback, proposeEdit, applyEdit, history, pending, tools, weeklyReview };
}
