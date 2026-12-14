// نور: التعليقات + المسنجر. ملف تدريبها: knowledge/nour.md و nour-knowledge.md
import { askJSON, runAgent } from "../claude.js";
import { systemFor } from "../knowledge.js";
import { check } from "../guard.js";
import { SANAM, ammanNow } from "../config.js";
import { estimateFromBill, formatEstimate } from "../engine/estimate.js";
import { emptyLead, SECTION_A_FIELDS, missingForDesign, normalizeSystem, priority, note } from "../lead.js";

const FILES = ["nour", "nour-knowledge", "sanam-profile", "lead-card"];
export const PUBLIC_HANDOFF = "بعتنالك رسالة على الخاص 🌞";
// بعد ما نور تخلّص مع زبون جاي من تعليق، بترجع تكتب تحت تعليقه
export const PUBLIC_DONE = "تمت الإجابة على استفسارك على الخاص 🌞 وإذا عندك أي سؤال ثاني إحنا جاهزين.";
// التعريف مرة وحدة بأول رسالة. بدون اسم صاحب الشركة (طلب عبد الرحمن 7 كانون الأول 2026)
export const DISCLOSURE = "معك نور من سنام، المساعد الذكي 🌞";
const INTRO = /معك\s*نور|أنا\s*نور|نور\s*من\s*سنام|المساعد[ةه]?\s*(الذكي|الآلي)/;
const FALLBACK = "سؤال مهم، بتأكدلك من المهندس وبرجعلك 🌞";

// طلب عبد الرحمن (10 كانون الأول 2026): بعد الإجابة على استفسار الزبون، أرقام التواصل (مرة وحدة لكل زبون)
export const CONTACTS = `للتواصل معنا:
📞 0790931706 اتصال وواتساب
💬 0790619770 واتساب
👷 المهندس أحمد الريماوي: 0791463739 اتصال`;

// طلب عبد الرحمن (10 كانون الأول 2026): كلام بذيء ← اعتذار وإنهاء المحادثة فوراً، وما في ردود بعدها
export const ABUSE_END = "نعتذر، ما بنقدر نكمّل المحادثة بهالأسلوب. نتمنالك يوم طيب.";
const B = (w) => `(?<![\\p{L}])(?:${w})(?![\\p{L}])`;
const ABUSE = new RegExp([
  B("كس|كسم|كسمك|كسختك|كس\\s*اختك|كس\\s*امك|طيز|طيزك|زب|زبي|زبر|منيك|منيوك|نيك|نيكك|انيك|بنيك|شرموط|شرموطة|شراميط|قحبة|قحاب|عرص|معرص|خول|لوطي|ابن\\s*الشرموطة|ابن\\s*القحبة|يلعن\\s*(?:ابوك|أبوك|امك|أمك|دينك|اختك|أختك)|تفو|خرا|خرى"),
  "\\b(?:fuck\\w*|shit|bitch\\w*|asshole|motherfucker|dick|pussy)\\b",
].join("|"), "iu");
export const isAbusive = (t) => ABUSE.test(String(t || ""));

// قواعد الكلام مع الزبون. بتنحط بتعليمات التعليقات والمسنجر.
const VOICE = `قواعد الكلام مع الزبون (أهم من أي مثال بالملفات):
- كل كلمة بتكتبيها بتوصل للزبون حرفياً. ممنوع عناوين زي "الرد للزبون:" وممنوع ملاحظات داخلية زي "ملاحظة لك" أو "سجّلت ببطاقة الزبون". التسجيل بالأدوات بس.
- ممنوع تذكري اسم صاحب الشركة ولا اسم أي موظف. إذا لازم تحكي عن حدا قولي "المهندس" أو "فريق سنام".
- احترافية، بسيطة، وقريبة من القلب، بلهجة أردنية. جمل قصيرة وإيموجي واحد بالكثير.
- إذا سلّم أو صبّح: ردّي التحية زي الناس ("أهلاً، صباح النور!").
- جاوبي سؤال الزبون أول وبوضوح، وبعدين اسألي سؤال واحد (اثنين بالكثير) عشان تكمّلي.
- السؤال الفني العام بتجاوبيه بالدردشة من ملف المعرفة. أي سؤال فني أو تصميم أو خاص بموقع الزبون أو بالهيئة ومش متأكدة منه: اسألي المهندس بأداة ask_engineer وجاوبي الزبون من جوابه بنفس الرسالة. ما بتحكي "بتأكد وبرجعلك" لسؤال المهندس بيقدر يجاوبه.
- السؤال عن السعر أو التكلفة: اطلبي قيمة فاتورة الكهربا الشهرية بالدينار. لما تعرفيها، اسألي المهندس بأداة ask_engineer_estimate، والنظام بيحط تقديره (كل الخيارات بأسعار تقريبية) برسالتك. إنتِ ما بتكتبي أي رقم سعر من عندك أبداً.
- التقسيط: "نعم موجود، وبيعتمد على حجم النظام" والتفاصيل مع المهندس.
- ممنوع تعيدي سؤال الزبون جاوب عليه أو معلومته موجودة بالبطاقة.
- لا تخلّي رسالة مقطوعة: كل رسالة بتخلص بجملة كاملة.`;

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
  `أهلاً ${name || ""}، ${DISCLOSURE}\nتفضل، شو استفسارك؟ وإذا بتفكر بنظام طاقة شمسية، احكيلي النظام لبيت ولا مزرعة ولا مصنع أو محل؟`.replace(" ،", "،");

// التقدير فيه جملة "تقريبية وغير ملزمة"، فما بنعيدها بكلام نور (كانت تطلع مرتين)
export function dropDisclaimer(text) {
  const DISC = /غير\s*ملزم|أسعار\s*تقريبي|الأسعار\s*تقريبي|السعر\s*النهائي\s*بيتحدد/;
  // بنشيل الجملة نفسها بس، مش السطر كله: السؤال أو رابط الواتساب اللي بعدها بيضل
  return (text || "")
    .split("\n")
    .map((l) => (DISC.test(l) ? l.split(/(?<=[.!؟?])\s+/).filter((x) => !DISC.test(x)).join(" ") : l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// بيشيل أي شي داخلي ممكن يتسرّب للزبون: عنوان "الرد للزبون:"، وكل اللي بعد "---" أو "ملاحظة لك"
export function cleanReply(text) {
  if (!text) return "";
  // "ملاحظة إلك:" حتى لو بنص السطر: كل اللي بعدها داخلي
  const cut = text.search(/[*_]*\s*ملاحظة\s*(لك|إلك|الك|داخلية|للفريق|للإدارة|لعبد)/);
  if (cut >= 0) text = text.slice(0, cut);
  const out = [];
  for (let line of text.split("\n")) {
    const bare = line.replace(/[*_#>]/g, "").trim();
    if (/^[-—_=]{3,}$/.test(bare) || /^ملاحظة\s*(لك|إلك|داخلية|للفريق|للإدارة|لعبد)/.test(bare)) break;
    line = line.replace(/^\s*[*_]*\s*(الرد\s*(للزبون|على\s*الزبون|المقترح)?|رسالة\s*(للزبون)?|نص\s*الرد)\s*[*_]*\s*[:：]\s*[*_]*/, "");
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// بعد أول رسالة: التعريف ما بيتكرر
export function dropIntro(text) {
  const lines = text.split("\n");
  if (INTRO.test(lines[0])) {
    // بنشيل الجملة اللي فيها التعريف بس، وبنخلّي الجواب اللي بعدها
    const parts = lines[0].split(/(?<=[.!؟?])\s+/);
    const kept = parts.filter((p) => !INTRO.test(p));
    lines[0] = kept.join(" ").trim();
  }
  const out = lines.filter((l, i) => i > 0 || l.trim()).join("\n").trim();
  return out || text;
}

export function makeNour({ store, meta, log, client, engineer = null, today = () => ammanNow().date }) {
  // ---------- التعليقات ----------
  async function onComment(ev) {
    const c = ev.data;
    const existing = await store.find("leads", { ref: `c:${c.comment_id}` }, { limit: 1 });
    if (existing.length) return { skipped: "handled" };
    if (isAbusive(c.text)) {
      // تعليق بذيء: بينخفى (ما بينحذف) وما بنرد عليه
      const h = await meta.hideComment(c.comment_id);
      await log("nour", "hide_abusive", { comment_id: c.comment_id, ok: h.ok, error: h.error });
      return { type: "spam", hidden: h.ok };
    }

    const ask = await askJSON({
      client,
      system: systemFor("نور، موظفة الردود (وضع التعليقات)", FILES,
        `اليوم ${today()}. صنّفي التعليق واكتبي الرد العام والرسالة الخاصة حسب جدول وضع التعليقات.
الرد العام قصير وبينتهي بالجملة: "${PUBLIC_HANDOFF}" (إلا للمدح والسلبي والسبام).
الرسالة الخاصة الأولى بتبدأ بتحية وبعدها التعريف: "${DISCLOSURE}"، وبعدين بتجاوب على التعليق إذا فيه سؤال، وبتسأل سؤال واحد بس.
${VOICE}`),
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
      const pub = cleanReply(r.public_reply);
      await meta.replyToComment(c.comment_id, check(pub, "public").length ? "شكراً إلك 🌞" : pub);
      return { type: "praise" };
    }

    let priv = cleanReply(r.private_message) || SAFE_PRIVATE(c.from?.name);
    if (!INTRO.test(priv)) priv = `${DISCLOSURE}\n${priv}`;
    const bad = check(priv, "private", { today: today() });
    if (bad.length) {
      await log("nour", "guard_block", { where: "private", problems: bad, text: priv });
      priv = SAFE_PRIVATE(c.from?.name);
    }

    // الرد الخاص أول. الجملة العامة "وصلتك التفاصيل" بس إذا الخاص وصل فعلاً.
    const sent = await meta.privateReply(c.comment_id, priv);
    let pub;
    if (sent.ok) {
      pub = cleanReply(r.public_reply);
      pub = r.type === "negative" ? pub : pub || PUBLIC_HANDOFF;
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
    if (sent.ok) {
      // التعليق نفسه أول المحادثة، عشان نور تعرف شو سأل وإنها عرّفت حالها
      await store.insert("messages", { kind: "in", lead_id: row.id, ref: lead.psid, data: { channel: "comment", text: `[تعليق الزبون على بوست الصفحة] ${c.text}` } });
    }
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

    // محادثة انتهت بسبب كلام بذيء: ما في ردود بعدها
    if (row.data.blocked) {
      await log("nour", "blocked_ignore", { lead_id: row.id });
      return { lead_id: row.id, stage: row.status, blocked: true };
    }
    if (isAbusive(incoming)) return endAbusive(row, psid, "كلام بذيء بالرسالة");

    const history = await store.find("messages", { lead_id: row.id }, { desc: true, limit: 20 });
    const firstReply = !history.some((m) => m.kind === "out");
    const messages = toTurns(history.reverse());

    const lead = row.data;
    let handoff = null;
    let escalate = null;
    let done = null;
    let abusive = null;
    let estimate = null;
    const asked = [];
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
          return { link: SANAM.whatsappLink, number: SANAM.whatsapp, say: "اكتبي له الرابط وإنه المهندس رح يكمّل معه على الواتساب (بدون أي اسم)" };
        },
      },
      ...(engineer ? [{
        name: "ask_engineer",
        description: "اسألي المهندس أي سؤال فني أو تصميم أو خاص بموقع الزبون أو بتعليمات الهيئة (مثلاً: سطحي 80 متر بيكفي؟ شو الفرق لوضعي؟ البطارية كم بتشغّل؟ بقدر أركّب على سطح مشترك؟). بيجاوب فوراً، وإنتِ بتوصّلي جوابه للزبون بكلامك وبنفس الرسالة.",
        input_schema: { type: "object", additionalProperties: false, required: ["question"], properties: { question: { type: "string", description: "سؤال الزبون كامل مع أي تفاصيل حكاها" } } },
        run: async ({ question }) => {
          const r = await engineer.answerQuestion({ question, a: lead.a, leadId: row.id });
          asked.push(question);
          if (!r.answer) {
            // ما في جواب: السؤال ما بيضيع، بيوصل لعبد الرحمن بلوحة التحكم
            escalate ||= `المهندس ما قدر يجاوب سؤال الزبون: ${question.slice(0, 200)}`;
            return { ok: false, say: "المهندس ما رد هلأ. قولي للزبون إنك بتتأكدي من المهندس وبترجعيله." };
          }
          if (r.out_of_scope) return { ok: true, engineer_answer: r.answer, say: "هاد خارج اختصاص المهندس: إذا شكوى استعملي escalate_to_owner." };
          return { ok: true, engineer_answer: r.answer, say: "جاوبي الزبون من هاد الجواب بكلامك (بدون أسعار وبدون أسماء)، وبعدين سؤال واحد إذا لازم." };
        },
      }] : []),
      {
        name: "escalate_to_owner",
        description: "بس لـ: شكوى أو زبون زعلان، طلب سعر نهائي أو عقد أو موعد تركيب، أو طلب خارج الطاقة الشمسية. الأسئلة الفنية بتروح لـ ask_engineer مش هون.",
        input_schema: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } },
        run: ({ reason }) => {
          escalate = reason;
          return { ok: true, say: "قولي للزبون إنك بتتأكدي من المهندس وبترجعيله (بدون أي اسم)" };
        },
      },
      {
        name: "ask_engineer_estimate",
        description: "اسألي المهندس عن تقدير أسعار من فاتورة الزبون الشهرية بالدينار. بيرجّع كل الخيارات (مربوط سنغل فيز، مربوط 3 فاز، الأنسب للفاتورة، منفصل) بأسعار تقريبية، والنظام بيحطها برسالتك حرفياً. استعمليها لما الزبون يسأل عن السعر وتكون الفاتورة بالدينار معروفة.",
        input_schema: {
          type: "object", additionalProperties: false, required: ["bill_jd"],
          properties: {
            bill_jd: { type: "number", description: "الفاتورة الشهرية بالدينار" },
            property: { type: "string", enum: ["home", "farm", "industrial", "commercial"], description: "إذا معروف" },
            units: { type: "integer", description: "عدد الشقق/العدادات إذا الزبون بده نظام لأكتر من وحدة. bill_jd وقتها فاتورة كل وحدة لحالها (مش المجموع). إذا الزبون عطى مجموع الفواتير، اقسميه على العدد." },
          },
        },
        run: async ({ bill_jd, property, units }) => {
          lead.a.bill_jd = bill_jd;
          if (property) lead.a.property = property;
          if (units >= 1) lead.a.units = units;
          const e = estimateFromBill({ ...lead.a, property: lead.a.property || "home" });
          estimate = e; // بينحفظ بالبطاقة بس إذا وصل الزبون فعلاً
          await log("engineer", "quick_estimate", { lead_id: row.id, bill_jd, property: lead.a.property || "home(افتراضي)", best: e.best });
          return {
            ok: true,
            options: e.options.map((o) => ({ option: o.key, kwp: o.kWp, battery_kwh: o.batKWh, approx_jd: `${o.low}-${o.high}` })),
            best: e.best,
            say: "التقدير رح ينحط برسالتك تلقائياً، ومعه جملة إنه تقريبي وغير ملزم. ما تعيدي الأرقام وما تعيدي جملة إنه تقريبي. اكتبي جملة قصيرة بعده: إذا بده عرض مكتوب دقيق بيكمّل مع المهندس، أو اسأليه أي خيار بيناسبه.",
          };
        },
      },
      {
        name: "end_abusive_chat",
        description: "إذا الزبون استعمل كلام بذيء أو مسيء أو شتايم: استعمليها فوراً. النظام بيعتذر وبينهي المحادثة وما بيرد عليه بعدها. ما تكتبي إشي ثاني.",
        input_schema: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } },
        run: ({ reason }) => {
          abusive = reason;
          return { ok: true, say: "خلص، ما تكتبي إشي." };
        },
      },
      {
        name: "all_answered",
        description: "لما تكوني جاوبتي كل أسئلة الزبون وما ضل عنده استفسار (أو حوّلتيه للواتساب). بنكتب تحت تعليقه العام إنه انجاوب على الخاص.",
        input_schema: { type: "object", additionalProperties: false, required: ["summary"], properties: { summary: { type: "string" } } },
        run: ({ summary }) => {
          done = summary;
          return { ok: true };
        },
      },
    ];

    const sys = systemFor("نور، موظفة الردود (وضع المسنجر)", FILES,
      `اليوم ${today()}. ${firstReply
        ? `هاي أول رسالة منك لهالزبون: ابدئي بالتحية وبعدها التعريف "${DISCLOSURE}". مثال لو صبّح: "أهلاً، صباح النور! معك نور من سنام، المساعد الذكي. تفضل، شو استفسارك؟"`
        : "إنتِ عرّفتي حالك قبل بهالمحادثة: ممنوع تعيدي التعريف أو تحكي إنك رد آلي مرة ثانية."}
بطاقة الزبون الحالية (القسم أ، معلومات معروفة ما بتنسأل عنها): ${JSON.stringify(lead.a)}
الناقص عشان التصميم: ${missingForDesign(lead.a).join("، ") || "ولا شي"}.
اكتبي رد واحد قصير. ممنوع تكتبي أي سعر أو مدى أسعار من عندك: الأسعار بس من ask_engineer_estimate، والنظام بيحطها. بتقدري تعيدي أرقام التقدير نفسها حرفياً إذا الزبون سأل عن خيار.
${lead.estimate ? `المهندس عطى الزبون تقدير قبل (فاتورة ${lead.estimate.bill_jd} د.أ). ما تطلبيه مرة ثانية إلا إذا الفاتورة تغيّرت.` : ""}
${VOICE}`);

    let res = await runAgent({ agent: "nour", system: sys, messages, tools, effort: "low", maxTurns: 5, client });
    if (abusive) return endAbusive(row, psid, abusive);
    const polish = (r) => {
      let t = cleanReply(r.text);
      if (r.stop === "max_tokens") t = "";
      if (!t) return t;
      if (firstReply && !INTRO.test(t)) t = `${DISCLOSURE}\n${t}`;
      if (!firstReply) t = dropIntro(t);
      return t;
    };
    let reply = polish(res);
    // الأسعار اللي مسموح نور تعيدها: بس أرقام تقدير المهندس
    const priceCtx = () => {
      const ests = [lead.estimate, estimate].filter(Boolean);
      const prices = ests.flatMap((e) => (e.options || []).flatMap((o) => {
        const p = [o.low, o.high, o.typical];
        return e.units > 1 ? [...p, ...p.map((x) => x * e.units)] : p; // مجموع العدادات كمان من التقدير
      }));
      return { today: today(), allowedPrices: prices };
    };
    let bad = check(reply, "private", priceCtx());
    if (bad.length) {
      await log("nour", "guard_block", { where: "private", problems: bad, text: reply }, res.usage);
      res = await runAgent({
        agent: "nour", system: sys, client, tools, effort: "low", maxTurns: 3,
        messages: [...messages, { role: "assistant", content: reply || "…" }, { role: "user", content: `[ملاحظة داخلية، مش من الزبون] ردك انرفض: ${bad.join("، ")}. اكتبيه من جديد بدونها.` }],
      });
      if (abusive) return endAbusive(row, psid, abusive);
      reply = polish(res);
      bad = check(reply, "private", priceCtx());
      // نور علقت مرتين: ما بنخلّي الزبون يستنى. المهندس بيجاوب على رسالته فعلاً.
      if (bad.length && engineer) {
        const lastIn = [...messages].reverse().find((m) => m.role === "user" && typeof m.content === "string")?.content || "";
        const context = messages.slice(-6).map((m) => `${m.role === "user" ? "الزبون" : "نور"}: ${typeof m.content === "string" ? m.content : ""}`).join("\n").slice(-2500);
        let r = { answer: "" };
        try {
          r = await engineer.answerQuestion({ question: `${lastIn}\n\nسياق المحادثة:\n${context}`, a: lead.a, leadId: row.id });
        } catch (e) {
          await log("engineer", "agent_error", { lead_id: row.id, where: "rescue", error: e.message });
        }
        const ans = cleanReply(r.answer || "");
        const ansBad = ans && !r.out_of_scope ? check(ans, "private", priceCtx()) : ["ما في جواب"];
        await log("nour", "engineer_rescue", { lead_id: row.id, ok: !ansBad.length, problems: ansBad });
        if (!ansBad.length) {
          reply = dropIntro(ans);
          asked.push(lastIn.slice(0, 200));
          bad = [];
        }
      }
      if (bad.length) {
        reply = FALLBACK;
        done = null; // ما جاوبنا فعلاً، فما بنكتب "تمت الإجابة" تحت التعليق
        escalate ||= `رد نور انرفض مرتين: ${bad.join("، ")}`;
      }
    }
    if (handoff && !reply.includes(SANAM.whatsapp) && !reply.includes("wa.me")) reply += `\nواتساب: ${SANAM.whatsappLink}`;
    // تقدير المهندس: نص ثابت من محرّك الأسعار، بينحط قبل كلام نور (ونور ما بتكتب أرقام من عندها)
    if (estimate && reply !== FALLBACK) {
      const intro = firstReply ? `أهلاً فيك، ${DISCLOSURE}\n` : "";
      reply = `${intro}سألت المهندس، وهاد تقديره 👇\n\n${formatEstimate(estimate)}\n\n${dropDisclaimer(dropIntro(reply))}`.trim();
      note(lead, "engineer", `تقدير سريع من فاتورة ${estimate.bill_jd} د.أ: ${estimate.options.map((o) => `${o.key} ${o.kWp}kWp ${o.low}-${o.high}`).join("، ")}`);
    }

    // بعد الإجابة على استفسار الزبون: أرقام التواصل، مرة وحدة
    const answered = reply !== FALLBACK && (done || handoff || estimate || asked.length);
    const withContacts = answered && !lead.contacts_sent && !escalate;
    if (withContacts) reply = `${reply}\n\n${CONTACTS}`;

    const sent = await meta.sendMessage(psid, reply);
    if (withContacts && sent.ok) lead.contacts_sent = new Date().toISOString();
    if (estimate && sent.ok && reply.includes("سألت المهندس")) lead.estimate = { ...estimate, at: new Date().toISOString() };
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
    if (asked.length) note(lead, "engineer", `جاوب سؤال الزبون: ${asked.join(" | ").slice(0, 300)}`);
    if (handoff) {
      note(lead, "nour", `تحويل للواتساب: ${handoff}`);
      lead.whatsapp_handoff = new Date().toISOString();
    }
    // الزبون جاي من تعليق وخلصنا معه: رد عام تحت تعليقه إنه انجاوب على الخاص (مرة وحدة)
    if (sent.ok && !escalate && (handoff || done) && lead.comment_id && !lead.public_done) {
      const pd = await meta.replyToComment(lead.comment_id, PUBLIC_DONE);
      if (pd.ok) lead.public_done = new Date().toISOString();
      note(lead, "nour", `رد عام: انجاوب على الخاص (${pd.ok ? "تم" : pd.error}) ${done || ""}`.trim());
    }
    lead.priority = priority(lead.a);
    row = await store.update("leads", row.id, { status: stage, data: lead });
    await log("nour", "messenger_reply", { lead_id: row.id, stage, sent: sent.ok, error: sent.error, handoff: !!handoff, escalate: !!escalate, done: !!done }, res.usage);
    return { lead_id: row.id, stage, reply, sent: sent.ok, escalate, handoff, done };
  }

  async function endAbusive(row, psid, reason) {
    const lead = row.data;
    const sent = await meta.sendMessage(psid, ABUSE_END);
    await store.insert("messages", { kind: "out", lead_id: row.id, ref: psid, data: { channel: "messenger", text: ABUSE_END, ok: sent.ok, error: sent.error } });
    lead.blocked = { at: new Date().toISOString(), reason };
    note(lead, "nour", `انتهت المحادثة بسبب كلام بذيء (${reason}). ما في ردود بعدها.`);
    const updated = await store.update("leads", row.id, { status: "lost", data: lead });
    await log("nour", "abusive_end", { lead_id: row.id, sent: sent.ok, reason });
    return { lead_id: updated.id, stage: "lost", blocked: true, reply: ABUSE_END, sent: sent.ok };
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
