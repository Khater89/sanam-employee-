// فحص كل نص قبل ما يطلع من سنام. إذا رجع مخالفة، النص ما بيطلع.
// السياسة بتختلف حسب المكان: بوست، رد عام على تعليق، رسالة خاصة، عرض سعر معتمد.
import { SANAM } from "./config.js";

const ALWAYS = [
  { re: /مداما|madama/i, why: 'اسم "مداما"' },
  { re: /ببلاش|مجان|بلا\s*مقابل|free\s*electricity/i, why: "وعد بكهرباء ببلاش" },
  { re: /100\s*[%٪]|١٠٠\s*[%٪]|صفر\s*فاتورة|ودّ?ع\s+(ال)?فاتور/i, why: "وعد بتوفير كامل" },
  { re: /لفترة\s*محدودة|العرض\s*(بخلص|ينتهي|بينتهي)|آخر\s*فرصة|سارع|limited\s*time/i, why: "ضغط بيع" },
  { re: /موعد\s*التركيب\s*(بكرا|بكرة|يوم|الساعة)|بنركّ?ب\s*(لك|إلك)?\s*(بكرا|بكرة|خلال|بـ?\s*[0-9٠-٩])/i, why: "التزام بموعد تركيب" },
];

// \b بـ JS بيفهم حروف إنجليزي بس، فبنستعمل lookahead على أي حرف أو رقم (يونيكود)
const MONEY = /[0-9٠-٩][0-9٠-٩.,]*\s*(ألف\s*)?(دينار|د\.أ|JOD|JD)(?![\p{L}\p{N}])|ابتداء[ًا]?\s*من|أسعار\s*تبدأ|بين\s*[0-9٠-٩]+\s*و\s*[0-9٠-٩]+\s*(ألف|دينار)/iu;
const PRICE_WORDS = /(بكلّ?ف|بيكلّ?ف|تكلفة\s*النظام|سعر\s*النظام|سعره|سعرها|السعر\s*(تقريب|حوالي|بحدود))/;
const SAVING_NUMBER = /توفير\s*(بنسبة\s*)?[0-9٠-٩]+|[0-9٠-٩]+\s*[%٪]\s*توفير|بتوفّ?ر\s*[0-9٠-٩]+/;
const COMMERCIAL = /(تجاري|محل|محلات|مكاتب|مكتب|شركات|مطاعم|مطعم|فنادق|فندق)/;
const GRID = /(مربوط\s*(ع|على)\s*الشبكة|on-?grid|الربط\s*على\s*الشبكة|نظام\s*مربوط)/i;
const RUSSEIFA_INSTALLED = /(ركّ?بنا|نفّ?ذنا|شغّ?لنا|سلّ?منا|تم\s*تركيب|تم\s*تنفيذ)/;

function sentences(text) {
  return text.split(/[.!؟?\n،]+/).map((s) => s.trim()).filter(Boolean);
}

// مبلغ بالدينار مسموح بس إذا الجملة بتحكي عن فاتورة الزبون (نور بتعيد رقم الفاتورة اللي حكاه الزبون)
function hasPrice(text) {
  return sentences(text).some((s) => (MONEY.test(s) || PRICE_WORDS.test(s)) && !/فاتور/.test(s));
}

export function beforeNoPriceDate(today) {
  return today < SANAM.noPriceUntil;
}

// أرقام الدينار بالجمل اللي بتحكي عن سعر (مش عن الفاتورة)
export function priceNumbers(text) {
  const out = [];
  // أرقام عربية-هندية ← لاتيني، والفاصلة العربية للآلاف
  const norm = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٬/g, ",").replace(/٫/g, ".");
  for (const s of sentences(norm)) {
    if (/فاتور/.test(s) || !(MONEY.test(s) || PRICE_WORDS.test(s))) continue;
    for (const m of s.matchAll(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*(ألف|آلاف|الف)?/g)) {
      let n = Number(m[1].replace(/,/g, ""));
      if (m[2]) n *= 1000;
      if (n >= 100) out.push(n); // الأرقام الصغيرة (كيلو، نسبة) مش أسعار
    }
  }
  return out;
}

/**
 * @param {string} text
 * @param {"post"|"public"|"private"|"quote"} where
 * @param {{today?: string}} [ctx]
 * @returns {string[]} المخالفات. فاضية = آمن.
 */
export function check(text, where, ctx = {}) {
  const problems = [];
  if (typeof text !== "string" || !text.trim()) return ["النص فاضي"];
  for (const { re, why } of ALWAYS) if (re.test(text)) problems.push(why);
  if (/الرصيفة/.test(text) && RUSSEIFA_INSTALLED.test(text)) problems.push("الرصيفة موصوف كأنه انركّب (صممناه بس)");
  if (sentences(text).some((s) => COMMERCIAL.test(s) && GRID.test(s) && !/(مش|ما\s|بدون|ممنوع|لا\s)/.test(s))) {
    problems.push("نظام مربوط على الشبكة للتجاري (التجاري هجين أو منفصل بس)");
  }
  if (where !== "quote" && SAVING_NUMBER.test(text)) problems.push("رقم توفير");

  const words = text.trim().split(/\s+/).length;
  if (where === "post") {
    if (MONEY.test(text) || /دينار|JOD|JD|السعر|بسعر/.test(text)) problems.push("سعر أو مبلغ ببوست");
    if (/خصم|عرض\s*خاص/.test(text)) problems.push("خصم أو عرض");
    if (/تعرفة|هيئة\s*تنظيم|EMRC|دعم\s*حكومي|إعفاء/.test(text)) problems.push("معلومة تعرفة أو هيئة بدون مصدر");
    if (!text.includes(SANAM.whatsapp) && !text.includes(SANAM.quoteLink)) problems.push("ما في دعوة تواصل");
    if (words < 25 || words > 180) problems.push(`طول البوست ${words} كلمة`);
  }
  if (where === "public") {
    if (hasPrice(text) || /دينار|JOD|JD/.test(text)) problems.push("سعر بالرد العام");
    if (/[0-9٠-٩]{7,}/.test(text.replace(SANAM.whatsapp, ""))) problems.push("رقم ببيانات شخصية بالرد العام");
    if (words > 40) problems.push("الرد العام طويل");
  }
  if (where === "public" || where === "private") {
    // طلب عبد الرحمن (7 كانون الأول 2026): اسمه ما بيظهر للزبائن أبداً
    if (/عبد\s*ال?رّ?حمن|عبدالرحمن|abd\s*-?\s*al?\s*-?\s*rahman/i.test(text)) problems.push("اسم صاحب الشركة بكلام للزبون");
    if (/ملاحظة\s*(لك|إلك|الك|داخلية)|الرد\s*للزبون|البطاقة|بطاقة\s*الزبون|^\s*-{3,}\s*$/m.test(text)) problems.push("ملاحظة داخلية وصلت للزبون");
  }
  if (where === "private") {
    // قرار عبد الرحمن 7 كانون الأول 2026: الأسعار التقريبية مسموحة، بس من تقدير المهندس.
    // نور ما بتكتب رقم سعر إلا إذا هو نفسه من التقدير اللي وصل الزبون.
    const allowed = new Set((ctx.allowedPrices || []).map(Number));
    const bad = priceNumbers(text).filter((n) => !allowed.has(n));
    if (bad.length) problems.push(`سعر مش من تقدير المهندس (${bad.join("، ")})`);
    if (words > 160) problems.push("الرسالة طويلة");
  }
  return problems;
}
