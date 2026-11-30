// نور: التعليقات + المسنجر. ملف تدريبها: knowledge/nour.md و nour-knowledge.md
import { askJSON, runAgent } from "../claude.js";
import { systemFor } from "../knowledge.js";
import { check } from "../guard.js";
import { SANAM, ammanNow } from "../config.js";
import { emptyLead, SECTION_A_FIELDS, missingForDesign, normalizeSystem, priority, note } from "../lead.js";

const FILES = ["nour", "nour-knowledge", "sanam-profile", "lead-card"];
export const PUBLIC_HANDOFF = "وصلتك كل التفاصيل على الخاص 🌞";
const DISCLOSURE = "أنا نور، المساعدة الآلية لسنام، وعبد الرحمن (مهندسنا) بيتابع معي.";

const COMMENT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["type", "public_reply", "private_message"],
  properties: {
    type: { type: "string", enum: ["price", "technical", "interest", "praise", "negative", "spam"] },
    public_reply: { type: "string", description: "رد عام قصير تحت التعليق. فاضي للسبام." },
    private_message: { type: "string", description: "أول رسالة خاصة. فاضية للمدح والسبام." },
  },
};

// قالب آمن إذا النص المولّد ما عدّى الفحص
const SAFE_PRIVATE = (name) =>
  `أهلاً ${name || ""} 🌞 ${DISCLOSURE}\nعشان نعطيك جواب دقيق: النظام لبيت ولا مزرعة ولا مصنع أو محل؟ وإذا بتقدر تبعتلنا صورة فاتورة الكهربا أو قيمتها بالشهر.`.replace("  ", " ");

export function makeNour({ store, meta, log, client, today = () => ammanNow().date }) {
  // ---------- التعليقات ----------
  async function onComment(ev) {
    const c = ev.data;
    const existing = await store.find("leads", { ref: `c:${c.comment_id}` }, { limit: 1 });
    if (existing.length) return { skipped: "handled" };

    const ask = await askJSON({
      client,
      system: systemFor("نور، موظفة الردود (وضع التعليقات)", FILES,
        `اليوم ${today()}. صنّفي التعليق واكتبي الرد العام والرسالة الخاصة حسب جدول وضع التعليقات.
الرد العام لازم ينتهي بالجملة: "${PUBLIC_HANDOFF}" (إلا للمدح والسلبي والسبام).
الرسالة الخاصة الأولى لازم تبدأ بالتعريف: "${DISCLOSURE}"`),
      user: `اسم صاحب التعليق: ${c.from?.name || "غير معروف"}\nالتعليق:\n<comment>${c.text}</comment>`,
      schema: COMMENT_SCHEMA,
      effort: "low",
    });
    await log("nour", "classify_comment", { comment_id: c.comment_id, type: ask.data?.type }, ask.usage);
    const r = ask.data || { type: "interest", public_reply: "", private_message: "" };

    if (r.type === "spam") {
      const h = await meta.hideComment(c.comment_id);
      await log("nour", "hide_spam", { comment_id: c.comment_id, ok: h.ok, error: h.error });
      return { type: "spam", hidden: h.ok };
    }

    const lead = emptyLead("comment", { comment_id: c.comment_id });
    lead.a.name = c.from?.name;
    note(lead, "nour", `تعليق (${r.type}): ${c.text.slice(0, 200)}`);

    if (r.type === "praise") {
      const pub = check(r.public_reply, "public").length ? "شكراً إلك 🌞" : r.public_reply;
      await meta.replyToComment(c.comment_id, pub);
      return { type: "praise" };
    }

    let priv = r.private_message || SAFE_PRIVATE(c.from?.name);
    if (!priv.includes("المساعدة الآلية")) priv = `${DISCLOSURE}\n${priv}`;
    const bad = check(priv, "private", { today: today() });
    if (bad.length) {
      await log("nour", "guard_block", { where: "private", problems: bad, text: priv });
      priv = SAFE_PRIVATE(c.from?.name);
    }

    // الرد الخاص أول. الجملة العامة "وصلتك التفاصيل" بس إذا الخاص وصل فعلاً.
    const sent = await meta.privateReply(c.comment_id, priv);
    let pub;
    if (sent.ok) {
      pub = r.type === "negative" ? r.public_reply : r.public_reply || PUBLIC_HANDOFF;
      if (r.type !== "negative" && !pub.includes("على الخاص")) pub = `${pub} ${PUBLIC_HANDOFF}`.trim();
      lead.psid = sent.data?.recipient_id || null;
    } else {
      pub = `أهلاً ${c.from?.name || ""}، ابعتلنا رسالة على الصفحة أو واتساب ${SANAM.whatsapp} ومنحكيلك كل التفاصيل 🌞`;
    }
    if (check(pub, "public").length) pub = sent.ok ? PUBLIC_HANDOFF : `ابعتلنا على واتساب ${SANAM.whatsapp} 🌞`;
    const pr = await meta.replyToComment(c.comment_id, pub);

    lead.stage = r.type === "negative" ? "needs_owner" : "qualifying";
    const row = await store.insert("leads", { kind: "lead", status: lead.stage, ref: `c:${c.comment_id}`, data: lead });
    if (lead.psid) await store.insert("leads", { kind: "alias", status: "alias", ref: `p:${lead.psid}`, lead_id: row.id, data: {} });
    if (sent.ok) await store.insert("messages", { kind: "out", lead_id: row.id, ref: lead.psid, data: { channel: "messenger", text: priv } });
    await log("nour", "comment_flow", { lead_id: row.id, private_ok: sent.ok, private_error: sent.error, public_ok: pr.ok });
    return { type: r.type, lead_id: row.id, private_ok: sent.ok };
  }

  // ---------- المسنجر ----------
  async function leadForPsid(psid) {
    const alias = await store.find("leads", { ref: `p:${psid}`, kind: "alias" }, { limit: 1 });
    if (alias.length) return store.get("leads", alias[0].lead_id);
    const direct = await store.find("leads", { ref: `p:${psid}`, kind: "lead" }, { limit: 1 });
    if (direct.length) return direct[0];
    const lead = emptyLead("messenger", { psid });
    return store.insert("leads", { kind: "lead", status: "new", ref: `p:${psid}`, data: lead });
  }

  async function onMessage(ev) {
    const { psid, text, attachments } = ev.data;
    let row = await leadForPsid(psid);
    const incoming = text || (attachments?.length ? `[أرسل ${attachments.map((a) => a.type).join("، ")}]` : "");
    await store.insert("messages", { kind: "in", lead_id: row.id, ref: psid, data: { channel: "messenger", text: incoming, attachments } });
    if (attachments?.some((a) => a.type === "image")) {
      note(row.data, "nour", "الزبون بعت صورة (فاتورة أو سطح؟). عبد الرحمن يشوفها.");
    }

    const history = await store.find("messages", { lead_id: row.id }, { desc: true, limit: 20 });
    const firstReply = !history.some((m) => m.kind === "out");
    const messages = toTurns(history.reverse());

    const lead = row.data;
    let handoff = null;
    let escalate = null;
    const tools = [
      {
        name: "update_lead",
        description: "سجّلي معلومة جديدة عرفتيها عن الزبون بالقسم أ من بطاقته. استخدميها كل ما الزبون يعطي معلومة.",
        input_schema: {
          type: "object",
          additionalProperties: false,
          properties: Object.fromEntries(Object.entries(SECTION_A_FIELDS).map(([k, d]) => [k, {
            type: ["bill_jd", "kwh_month", "roof_area_m2", "backup_kw", "pump_hp", "pump_hours"].includes(k) ? "number"
              : ["owner", "outages", "financing"].includes(k) ? "boolean" : "string",
            description: d,
          }])),
        },
        run: (input) => {
          Object.assign(lead.a, input);
          lead.a.system = normalizeSystem(lead.a);
          const miss = missingForDesign(lead.a);
          return { saved: Object.keys(input), still_missing_for_design: miss, commercial_rule: lead.a.property === "commercial" ? "التجاري هجين أو منفصل بس" : undefined };
        },
      },
      {
        name: "handoff_whatsapp",
        description: "لما الزبون بدو يركّب أو يحكي مع مهندس أو يبعت صور كثيرة: حوّليه للواتساب. بعدها رسالتك لازم فيها رابط الواتساب.",
        input_schema: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } },
        run: ({ reason }) => {
          handoff = reason;
          return { link: SANAM.whatsappLink, number: SANAM.whatsapp, say: "اكتبي له الرابط وإنه عبد الرحمن رح يكمّل معه" };
        },
      },
      {
        name: "escalate_to_owner",
        description: "شكوى، طلب سعر نهائي أو موعد، سؤال عن الهيئة مش بملف المعرفة، أو أي شي مش متأكدة منه.",
        input_schema: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } },
        run: ({ reason }) => {
          escalate = reason;
          return { ok: true, say: "قولي للزبون إنك بتتأكدي من عبد الرحمن وبترجعيله" };
        },
      },
    ];

    const sys = systemFor("نور، موظفة الردود (وضع المسنجر)", FILES,
      `اليوم ${today()}. ${firstReply ? `هاي أول رسالة منك لهالزبون: ابدئي بالتعريف "${DISCLOSURE}".` : ""}
بطاقة الزبون الحالية (القسم أ): ${JSON.stringify(lead.a)}
الناقص عشان التصميم: ${missingForDesign(lead.a).join("، ") || "ولا شي"}.
اكتبي رد واحد قصير بلهجة أردنية: سؤال أو سؤالين بالكثير. ${today() < SANAM.noPriceUntil ? "ممنوع أي سعر أو مدى أسعار بالدينار." : ""}`);

    let res = await runAgent({ agent: "nour", system: sys, messages, tools, effort: "low", maxTurns: 5, client });
    let reply = res.text;
    if (firstReply && reply && !reply.includes("المساعدة الآلية")) reply = `${DISCLOSURE}\n${reply}`;
    let bad = check(reply, "private", { today: today() });
    if (bad.length) {
      await log("nour", "guard_block", { where: "private", problems: bad, text: reply }, res.usage);
      res = await runAgent({
        agent: "nour", system: sys, client, tools, effort: "low", maxTurns: 3,
        messages: [...messages, { role: "assistant", content: reply || "…" }, { role: "user", content: `[ملاحظة داخلية، مش من الزبون] ردك انرفض: ${bad.join("، ")}. اكتبيه من جديد بدونها.` }],
      });
      reply = res.text;
      bad = check(reply, "private", { today: today() });
      if (bad.length) {
        reply = "سؤال مهم، بتأكدلك من عبد الرحمن وبرجعلك 🌞";
        escalate ||= `رد نور انرفض مرتين: ${bad.join("، ")}`;
      }
    }
    if (handoff && !reply.includes(SANAM.whatsapp) && !reply.includes("wa.me")) reply += `\nواتساب: ${SANAM.whatsappLink}`;

    const sent = await meta.sendMessage(psid, reply);
    await store.insert("messages", { kind: "out", lead_id: row.id, ref: psid, data: { channel: "messenger", text: reply, ok: sent.ok, error: sent.error } });

    // المرحلة الجاية
    let stage = row.status === "new" ? "qualifying" : row.status;
    const ready = missingForDesign(lead.a).length === 0;
    if (["new", "qualifying"].includes(stage) && ready) stage = "qualified";
    if (escalate) {
      note(lead, "nour", `بحاجة لعبد الرحمن: ${escalate}`);
      lead.flag = escalate;
      // التحويل التلقائي بيوقف لحد ما عبد الرحمن يشوفها
      if (["new", "qualifying", "qualified"].includes(stage)) stage = "needs_owner";
    }
    if (handoff) {
      note(lead, "nour", `تحويل للواتساب: ${handoff}`);
      lead.whatsapp_handoff = new Date().toISOString();
    }
    lead.priority = priority(lead.a);
    row = await store.update("leads", row.id, { status: stage, data: lead });
    await log("nour", "messenger_reply", { lead_id: row.id, stage, sent: sent.ok, error: sent.error, handoff: !!handoff, escalate: !!escalate }, res.usage);
    return { lead_id: row.id, stage, reply, sent: sent.ok, escalate, handoff };
  }

  return { onComment, onMessage };
}

// المحادثة لـ user/assistant بالتناوب (رسائل ورا بعض من نفس الطرف بتنجمع)
export function toTurns(rows) {
  const turns = [];
  for (const m of rows) {
    const role = m.kind === "in" ? "user" : "assistant";
    const text = m.data?.text || "";
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.content += `\n${text}`;
    else turns.push({ role, content: text });
  }
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (turns.length && turns[turns.length - 1].role !== "user") turns.push({ role: "user", content: "[الزبون ما كتب شي جديد]" });
  return turns;
}
