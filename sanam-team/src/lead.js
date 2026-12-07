// بطاقة الزبون: الملف المشترك اللي بيتنقّل بين الموظفين (shared/lead-card.md).

// المراحل بالترتيب. اللي عليها tool بتطابق حالات أداة سنام.
export const STAGES = {
  new: { ar: "جديد", owner: "nour" },
  qualifying: { ar: "قيد التأهيل", owner: "nour" },
  qualified: { ar: "مؤهّل، بانتظار التصميم", owner: "engineer" },
  designed: { ar: "تم التصميم", owner: "pricing", tool: "designed" },
  priced: { ar: "عرض بانتظار موافقة عبد الرحمن", owner: "owner" },
  quoted: { ar: "تم إرسال العرض", owner: "nour", tool: "quoted" },
  won: { ar: "تم الاتفاق", owner: "projects", tool: "won" },
  installed: { ar: "مركّب", owner: "aftersales", tool: "installed" },
  lost: { ar: "ما كمّل", owner: null, tool: "lost" },
  needs_owner: { ar: "بحاجة لعبد الرحمن", owner: "owner" },
};

// القسم أ: اللي نور بتجمعه
export const SECTION_A_FIELDS = {
  name: "اسم الزبون",
  phone: "رقم الهاتف أو الواتساب",
  area: "المنطقة أو المدينة",
  property: "نوع المكان: home | farm | industrial | commercial",
  system: "النظام المطلوب: grid | hybrid | offgrid | unsure",
  goal: "الهدف: تخفيض الفاتورة، انقطاع الكهربا، ضخ مياه، شحن سيارة",
  bill_jd: "معدل الفاتورة الشهرية بالدينار",
  kwh_month: "معدل الاستهلاك الشهري ك.و.س",
  phase: "الاشتراك: 1ph | 3ph",
  tariff: "فئة التعرفة إذا معروفة: dom_sub | dom_nosub | commercial | ind_small | agri ...",
  mount: "مكان التركيب: roof | ground | elevated",
  roof_area_m2: "مساحة السطح أو الأرض م²",
  shading: "تظليل أو عوائق",
  owner: "مالك المكان؟ true | false",
  outages: "في انقطاع كهربا؟ true | false",
  backup_kw: "الأحمال الحرجة وقت الانقطاع ك.و",
  pump_hp: "قدرة المضخة حصان",
  pump_hours: "ساعات تشغيل المضخة باليوم",
  night_loads: "أحمال الليل",
  timing: "متى بدو يركّب: now | 3m | later",
  financing: "سأل عن تقسيط؟ true | false",
};

export function emptyLead(channel, ref = {}) {
  return {
    stage: "new",
    channel, // comment | messenger | website | whatsapp | referral
    psid: ref.psid || null,
    comment_id: ref.comment_id || null,
    a: {}, // القسم أ: نور
    b: null, // القسم ب: المهندس
    c: null, // القسم ج: التسعير
    history: [], // سجل الحركات: {at, by, what}
    transfers_today: { date: null, n: 0 },
  };
}

// التجاري: هجين أو منفصل بس. هاي القاعدة بتنفرض بالكود مش بس بالتعليمات.
export function normalizeSystem(a) {
  if (a.property === "commercial" && (a.system === "grid" || !a.system || a.system === "unsure")) {
    return a.outages ? "hybrid" : a.system === "grid" ? "hybrid" : a.system || "unsure";
  }
  return a.system;
}

export function monthlyKWh(a) {
  if (a.kwh_month > 0) return Number(a.kwh_month);
  return null;
}

// شو ناقص عشان البطاقة تروح للمهندس
export function missingForDesign(a) {
  const miss = [];
  if (!a.property) miss.push("property");
  if (!a.area) miss.push("area");
  if (!a.system || a.system === "unsure") miss.push("system");
  if (!(a.bill_jd > 0) && !(a.kwh_month > 0) && !(a.property === "farm" && a.pump_hp > 0)) miss.push("bill_jd");
  if ((a.property === "home" || !a.property) && !a.phase) miss.push("phase");
  if (a.property === "farm" && a.system !== "grid" && !(a.pump_hp > 0) && !(a.kwh_month > 0)) miss.push("pump_hp");
  return miss;
}

// نقاط الأولوية (القسم د)
export function priority(a) {
  let s = 0;
  const bill = Number(a.bill_jd) || 0;
  if (bill > 80 || a.property === "farm" || a.property === "industrial") s += 3;
  else if (bill >= 40) s += 2;
  if (a.owner === true) s += 2;
  if (bill > 0 || a.phone) s += 2;
  if (a.timing === "now" || a.timing === "3m") s += 2;
  if (a.financing === true) s += 1;
  return { score: s, level: s >= 8 ? "high" : s >= 4 ? "normal" : "later" };
}

export function note(lead, by, what) {
  lead.history.push({ at: new Date().toISOString(), by, what });
  return lead;
}
