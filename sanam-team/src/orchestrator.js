// المدير: بيوزّع الشغل بين الموظفين بقواعد ثابتة (knowledge/manager.md)، وبيمسك الموافقات والمهل والتقارير.
// التوجيه بالكود مش بالنموذج، عشان ما يصير لف بين الموظفين.
import { makeNour } from "./agents/nour.js";
import { makeEngineer } from "./agents/engineer.js";
import { makePricing } from "./agents/pricing.js";
import { makeSama } from "./agents/sama.js";
import { makeOps, funnelReport, reportText } from "./agents/ops.js";
import { check } from "./guard.js";
import { config, ammanNow } from "./config.js";
import { note } from "./lead.js";
import { makeTeamRoom, handoffFor } from "./team-room.js";

const MAX_STEPS = 3; // حد أقصى للتحويلات التلقائية لنفس البطاقة بالمرة الوحدة
const HOUR = 36e5;

export function makeTeam({ store, meta, client, fetchImpl, cfg = config }) {
  async function log(agent, action, detail = {}, usage) {
    await store.insert("log", { kind: agent, status: action, data: { ...detail, usage } });
  }
  const deps = { store, meta, log, client, fetchImpl };
  const nour = makeNour(deps);
  const engineer = makeEngineer(deps);
  const pricing = makePricing(deps);
  const sama = makeSama(deps);
  const ops = makeOps(deps);
  const room = makeTeamRoom({ store, log, client, cfg });

  // كل ما بطاقة توصل مرحلة جديدة، الموظف اللي خلّص بيبعت رسالة تسليم للي بعده بغرفة الفريق
  async function announce(row) {
    const h = row && handoffFor(row);
    if (!h) return;
    try {
      await room.handoff(h);
    } catch (e) {
      console.error("[team] handoff", e.message);
    }
  }

  // مين مسؤول عن كل مرحلة (جدول التوجيه)
  const ROUTES = {
    qualified: (row) => engineer.onQualified(row),
    designed: (row) => pricing.onDesigned(row),
  };

  async function advance(leadId) {
    for (let step = 0; step < MAX_STEPS; step++) {
      const row = await store.get("leads", leadId);
      await announce(row);
      const run = row && ROUTES[row.status];
      if (!run) return row;
      try {
        const next = await run(row);
        if (next?.status === row.status) return next;
      } catch (e) {
        const lead = row.data;
        lead.flag = `${row.status}: ${e.message}`;
        note(lead, "manager", `خطأ: ${e.message}`);
        await store.update("leads", leadId, { status: "needs_owner", data: lead });
        await log("manager", "agent_error", { lead_id: leadId, stage: row.status, error: e.message });
        await announce(await store.get("leads", leadId));
        await room.handoff({ from: "manager", to: "it", kind: "alert", lead_id: leadId, key: `err:${row.status}:${Date.now()}`,
          text: `صار خطأ مع ${row.data?.a?.name || `زبون #${leadId}`} بمرحلة «${row.status}»: ${e.message}. شوف إذا السبب تقني (مفتاح، صلاحية، أداة).` }).catch(() => {});
        return null;
      }
    }
    await log("manager", "loop_guard", { lead_id: leadId });
    return store.get("leads", leadId);
  }

  // ---------- الأحداث ----------
  async function ingest(events) {
    const out = [];
    for (const e of events) {
      // فيسبوك أحياناً بيبعت نفس الحدث مرتين
      const dupe = await store.find("events", { kind: e.kind, ref: e.data.mid || e.ref }, { limit: 1 });
      if (dupe.length) continue;
      out.push(await store.insert("events", { kind: e.kind, status: "new", ref: e.data.mid || e.ref, data: e.data }));
    }
    return out;
  }

  // طابور واحد بالمرة: رسالتين من نفس الزبون ورا بعض ما بيعملوا بطاقتين.
  // (النظام بيشتغل كنسخة وحدة. إذا صار أكثر من نسخة، لازم قفل بقاعدة البيانات.)
  let running = null;
  let again = false;
  function processEvents(limit = 10) {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let n = 0;
      do {
        again = false;
        n += await drain(limit);
      } while (again);
      return n;
    })().finally(() => {
      running = null;
    });
    return running;
  }

  async function drain(limit) {
    const batch = await store.claim("events", limit);
    for (const ev of batch) {
      try {
        let res = null;
        if (ev.kind === "comment" && config.nourEnabled) res = await nour.onComment(ev);
        else if (ev.kind === "message" && config.nourEnabled) res = await nour.onMessage(ev);
        else if (ev.kind === "website") res = await onWebsiteLead(ev);
        if (res?.lead_id) await advance(res.lead_id);
        await store.update("events", ev.id, { status: "done", data: { result: summarize(res) } });
      } catch (e) {
        await store.update("events", ev.id, { status: "failed", data: { error: e.message } });
        await log("manager", "event_failed", { event_id: ev.id, kind: ev.kind, error: e.message });
      }
    }
    return batch.length;
  }

  // نموذج الموقع: البيانات بتيجي جاهزة، فبتروح للتأهيل مباشرة
  async function onWebsiteLead(ev) {
    const { emptyLead, missingForDesign, normalizeSystem, priority } = await import("./lead.js");
    const lead = emptyLead("website");
    Object.assign(lead.a, ev.data.fields || {});
    lead.a.system = normalizeSystem(lead.a);
    lead.priority = priority(lead.a);
    note(lead, "manager", "طلب من الموقع");
    const status = missingForDesign(lead.a).length ? "needs_owner" : "qualified";
    if (status === "needs_owner") lead.flag = `طلب موقع ناقص: ${missingForDesign(lead.a).join("، ")}. كلّمه على الواتساب.`;
    const row = await store.insert("leads", { kind: "lead", status, ref: `w:${ev.id}`, data: lead });
    return { lead_id: row.id };
  }

  // ---------- الموافقات (عبد الرحمن بس) ----------
  async function decide(approvalId, approve, { note: ownerNote = "", price } = {}) {
    const ap = await store.get("approvals", approvalId);
    if (!ap || ap.status !== "pending") throw new Error("الموافقة مش موجودة أو انحسمت");
    await store.update("approvals", ap.id, { status: approve ? "approved" : "rejected", data: { decided_at: new Date().toISOString(), owner_note: ownerNote } });

    if (ap.kind === "post_batch") {
      for (const id of ap.data.post_ids) await store.update("posts", id, { status: approve ? "approved" : "rejected" });
      return { ok: true };
    }
    if (ap.kind === "quote") {
      const row = await store.get("leads", ap.lead_id);
      const lead = row.data;
      if (!approve) {
        note(lead, "owner", `العرض انرفض: ${ownerNote}`);
        lead.c = null;
        // يرجع للتسعير مع الملاحظة
        lead.pricing_feedback = ownerNote;
        await store.update("leads", row.id, { status: "designed", data: lead });
        advance(row.id).catch((e) => log("manager", "advance_failed", { lead_id: row.id, error: e.message }));
        return { ok: true, back_to: "pricing" };
      }
      let text = ap.data.quote_text;
      const problems = [];
      if (price > 0 && price !== ap.data.price_jd) {
        // الزبون لازم يشوف رقم واحد: نبدّل سعر المسودة بالسعر المعتمد
        const swapped = replacePrice(text, ap.data.price_jd, price);
        if (swapped === text) problems.push(`ما لقيت سعر المسودة (${ap.data.price_jd}) بنص العرض. عدّل النص بإيدك قبل الإرسال.`);
        text = swapped;
        lead.c.price_jd = price;
      }
      problems.push(...check(text, "quote"));
      let sent = { ok: false, error: "النافذة مسكّرة (أكثر من 24 ساعة) أو الزبون مش من المسنجر" };
      const lastIn = (await store.find("messages", { lead_id: row.id, kind: "in" }, { desc: true, limit: 1 }))[0];
      const open = lastIn && Date.now() - new Date(lastIn.created_at).getTime() < 23 * HOUR;
      if (!problems.length && open && lead.psid) sent = await meta.sendMessage(lead.psid, text);
      if (!sent.ok) {
        await store.insert("tasks", { kind: "send_quote", status: "open", lead_id: row.id, due_at: new Date().toISOString(), data: { title: `ابعت العرض للزبون على الواتساب (${lead.a.phone || "اطلب رقمه"})`, owner: "owner", text, problems } });
      } else {
        await store.insert("messages", { kind: "out", lead_id: row.id, ref: lead.psid, data: { channel: "messenger", text } });
      }
      note(lead, "owner", `العرض انعتمد${price ? ` بسعر ${price}` : ""}`);
      await store.update("leads", row.id, { status: "quoted", data: lead });
      await store.update("approvals", ap.id, { status: "done", data: { sent: sent.ok } });
      return { ok: true, sent: sent.ok };
    }
    return { ok: true };
  }

  // عبد الرحمن بيغيّر المرحلة يدوياً (تم الاتفاق، انركّب، ما كمّل)
  async function setStage(leadId, stage) {
    const row = await store.get("leads", leadId);
    if (!row) throw new Error("مش موجود");
    if (stage === "won" || stage === "installed") {
      const up = await (stage === "won" ? ops.onWon(row) : ops.onInstalled(row));
      await announce(up);
      return up;
    }
    note(row.data, "owner", `المرحلة: ${stage}`);
    const up = await store.update("leads", leadId, { status: stage, data: row.data });
    await advance(leadId);
    return up;
  }

  // ---------- المهل والتقارير ----------
  async function slaCheck(now = Date.now()) {
    const late = [];
    const limits = { qualified: 24, designed: 24, priced: 24, quoted: 72 };
    for (const [stage, h] of Object.entries(limits)) {
      for (const l of await store.find("leads", { status: stage, kind: "lead" })) {
        if (now - new Date(l.updated_at).getTime() > h * HOUR) late.push({ id: l.id, stage, name: l.data.a?.name });
      }
    }
    // التصميم والتسعير اللي علقوا: نعيد المحاولة مرة
    for (const l of late.filter((x) => x.stage === "qualified" || x.stage === "designed")) await advance(l.id);
    return late;
  }

  async function dailyReport() {
    const { date } = ammanNow();
    const r = await funnelReport(store, { since: new Date(Date.now() - 24 * HOUR).toISOString() });
    const late = await slaCheck();
    const tasks = await room.openTasks();
    const lateTasks = tasks.filter((t) => t.late);
    const text = `${reportText(r, date)}${late.length ? `\nمتأخر: ${late.map((l) => `#${l.id} (${l.stage})`).join("، ")}` : ""}${tasks.length ? `\nمهام الفريق المفتوحة: ${tasks.length}${lateTasks.length ? ` (متأخر ${lateTasks.length}: ${lateTasks.map((t) => `${t.to}: ${t.text.slice(0, 40)}`).join("؛ ")})` : ""}` : ""}`;
    await store.insert("log", { kind: "manager", status: "daily_report", ref: date, data: { text, ...r, late } });
    return text;
  }

  return { ingest, processEvents, advance, decide, setStage, slaCheck, dailyReport, sama, nour, engineer, pricing, ops, room, log };
}

// بيبدّل السعر بالنص بكل أشكاله: 2600 و 2,600 و 2٬600 و ٢٦٠٠
export function replacePrice(text, oldPrice, newPrice) {
  const ar = (s) => String(s).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const forms = new Set([String(oldPrice), oldPrice.toLocaleString("en-US"), oldPrice.toLocaleString("en-US").replace(/,/g, "٬"), ar(oldPrice)]);
  let out = text;
  for (const f of forms) {
    const re = new RegExp(`(?<![0-9٠-٩.,٬])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9٠-٩٬]|[.,][0-9])`, "g");
    out = out.replace(re, String(newPrice));
  }
  return out;
}

function summarize(res) {
  if (!res) return null;
  const { reply, ...rest } = res;
  return rest;
}
