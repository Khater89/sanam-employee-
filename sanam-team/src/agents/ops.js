// منسّق المشاريع، ما بعد البيع، والمالية.
// شغلهم مبني على قوائم فحص ومواعيد ثابتة (knowledge/projects.md, aftersales.md, finance.md)،
// فالكود بيطبّقها مباشرة بدون نموذج: أرخص وما بيغلط بالمواعيد.
import { note, STAGES } from "../lead.js";

const DAY = 864e5;
const at = (days, from = Date.now()) => new Date(from + days * DAY).toISOString();

// المراحل السبع (SurgePV). [منزلي <10 kWp, تجاري/أكبر] بالأيام: الحد الأعلى للمدى
export const PHASES = [
  { k: "site", ar: "الكشف على الموقع", days: [3, 14] },
  { k: "design", ar: "التصميم النهائي بعد الكشف", days: [7, 28] },
  { k: "permit", ar: "الترخيص والربط مع شركة التوزيع", days: [56, 84], gridOnly: true },
  { k: "procure", ar: "طلب المواد", days: [21, 56] },
  { k: "install", ar: "التركيب", days: [3, 42] },
  { k: "commission", ar: "الفحص والتشغيل", days: [1, 7] },
  { k: "handover", ar: "التسليم", days: [2, 14] },
];

export const CHECKLISTS = {
  site: ["بيانات المالك والملكية", "صورة قمر صناعي ومراجعة مسبقة", "السطح: المساحة، الحالة، الخزانات، العوائق، التظليل", "الكهربا: الاشتراك، العداد، لوحة التوزيع، مكان الانفيرتر والبطاريات", "للأرضي والمزارع: التربة، الميل، القواعد، مسافة الكابل", "صور لكل بند"],
  permit: ["التأكد إنه التصميم ضمن نظام 58/2024", "طلب الربط", "هوية المالك وإثبات الملكية", "فاتورة حديثة ورقم العداد", "المخطط الأحادي من أداة سنام", "مواصفات وشهادات الألواح والانفيرتر", "⚠️ القائمة الرسمية من موقع شركة التوزيع"],
  install: ["الفريق والموعد بعد موافقة عبد الرحمن", "توثيق أي ضرر موجود قبل الشغل", "السلامة: الأحزمة ومنطقة العمل", "التأريض ومسارات الكوابل وأرقام الانفيرترات", "صور بعد التركيب وتنظيف الموقع"],
  commission: ["فحص العزل والاستمرارية", "Voc و Isc لكل string مقابل التصميم", "فحص حراري إذا متوفر", "تشغيل الانفيرتر وربط تطبيق المراقبة", "قراءة الأساس: إنتاج أول أسبوع مقابل المحاكاة"],
  handover: ["ملف الزبون: المخطط، الضمانات، دليل الاستخدام، رقم الدعم", "شرح تطبيق المراقبة", "طلب موافقة على صور المشروع لسما"],
};

export function makeOps({ store, log }) {
  async function task(lead_id, kind, days, title, extra = {}) {
    return store.insert("tasks", { kind, status: "open", lead_id, due_at: at(days), data: { title, ...extra } });
  }

  // منسّق المشاريع: الزبون وافق
  async function onWon(row) {
    const lead = row.data;
    const big = (lead.b?.kwp || 0) >= 10 || lead.a.property !== "home";
    const grid = ["grid", "hybrid"].includes(lead.b?.stype);
    let t = Date.now();
    const plan = PHASES.filter((p) => grid || !p.gridOnly).map((p) => {
      const d = p.days[big ? 1 : 0];
      t += d * DAY;
      return { k: p.k, ar: p.ar, due: new Date(t).toISOString().slice(0, 10), status: "open", checklist: (CHECKLISTS[p.k] || []).map((x) => ({ item: x, done: false })) };
    });
    lead.project = { plan, started: new Date().toISOString(), note: "المدد تقديرية عالمية (SurgePV). بنحدّثها بمددنا الحقيقية بعد 5 مشاريع." };
    lead.finance = paymentSchedule(lead.c?.price_jd);
    note(lead, "projects", `خطة مشروع ${plan.length} مراحل`);
    await task(row.id, "site_visit", 2, `رتّب موعد كشف لـ ${lead.a.name || "الزبون"} (${lead.a.area || ""})`, { owner: "owner" });
    if (lead.finance) await task(row.id, "invoice", 0, `فاتورة الدفعة الأولى ${lead.finance[0].jd} JD (مسودة، بموافقتك)`, { owner: "owner" });
    await log("projects", "plan", { lead_id: row.id, phases: plan.length });
    return store.update("leads", row.id, { status: "won", data: lead });
  }

  // ما بعد البيع: النظام انركّب
  async function onInstalled(row) {
    const lead = row.data;
    const dusty = ["farm", "industrial"].includes(lead.a.property);
    await task(row.id, "baseline", 7, "قارن إنتاج أول أسبوع مع المحاكاة (تنبيه إذا أقل من 80%)", { owner: "owner" });
    await task(row.id, "review_request", 30, "اطلب تقييم وإحالة من الزبون، وموافقة على صور المشروع (مسودة رسالة)", { owner: "owner" });
    await task(row.id, "monthly_check", 30, "فحص الإنتاج الشهري", { owner: "owner" });
    await task(row.id, "cleaning", dusty ? 60 : 180, "تذكير تنظيف الألواح حسب الغبار والإنتاج", { owner: "owner" });
    note(lead, "aftersales", "متابعة ما بعد البيع انجدولت");
    await log("aftersales", "schedule", { lead_id: row.id });
    return store.update("leads", row.id, { status: "installed", data: lead });
  }

  return { onWon, onInstalled };
}

// جدول الدفعات ⚠️ افتراضي 50/40/10 لحد ما عبد الرحمن يحدد
export function paymentSchedule(total, split = (process.env.PAYMENT_SPLIT || "50,40,10").split(",").map(Number)) {
  if (!(total > 0)) return null;
  const names = ["عند التوقيع", "عند التوريد", "بعد التشغيل"];
  return split.map((p, i) => ({ when: names[i] || `دفعة ${i + 1}`, pct: p, jd: Math.round((total * p) / 100), paid: false }));
}

// المالية + المدير: تقرير القمع والتكلفة
export async function funnelReport(store, { since } = {}) {
  const leads = await store.find("leads", { kind: "lead" });
  const count = {};
  for (const l of leads) count[l.status] = (count[l.status] || 0) + 1;
  const logs = await store.find("log", {}, since ? { since } : {});
  const tokens = logs.reduce((a, l) => {
    a.in += l.data?.usage?.input_tokens || 0;
    a.out += l.data?.usage?.output_tokens || 0;
    return a;
  }, { in: 0, out: 0 });
  // Claude Opus 5.5: $4 / $20 لكل مليون توكن
  const usd = (tokens.in * 4 + tokens.out * 20) / 1e6;
  const pending = await store.find("approvals", { status: "pending" });
  const high = leads.filter((l) => l.data?.priority?.level === "high" && !["lost", "installed"].includes(l.status));
  const flagged = leads.filter((l) => l.data?.flag && l.status === "needs_owner");
  const byStage = Object.entries(STAGES).map(([k, s]) => ({ k, ar: s.ar, n: count[k] || 0 }));
  return { byStage, total: leads.length, pending: pending.length, high: high.length, flagged, usd: +usd.toFixed(2), tokens };
}

export function reportText(r, date) {
  const lines = [`تقرير سنام – ${date}`, `زبائن: ${r.total} (أولوية عالية مفتوحة: ${r.high})`];
  lines.push(r.byStage.filter((s) => s.n).map((s) => `${s.ar}: ${s.n}`).join(" · ") || "ما في زبائن لسا");
  lines.push(`بدها قرارك: ${r.pending} موافقة`);
  if (r.flagged.length) lines.push(`محتاجينك: ${r.flagged.map((l) => `#${l.id} ${l.data.flag}`).join("؛ ")}`);
  lines.push(`تكلفة الموظفين الآليين: $${r.usd}`);
  return lines.join("\n");
}
