// فحص أمان قبل النشر. إذا رجع أي مخالفة، البوست ما بينشر.
import { WHATSAPP, QUOTE_LINK } from "./rules.js";

const BANNED = [
  { re: /مداما|madama/i, why: 'اسم "مداما"' },
  { re: /ببلاش|مجان|بلا\s*مقابل|free\s*electricity/i, why: "وعد بكهرباء ببلاش أو مجاناً" },
  { re: /100\s*[%٪]|١٠٠\s*[%٪]|صفر\s*فاتورة|ودّ?ع\s+(ال)?فاتور/i, why: "وعد بتوفير كامل" },
  { re: /توفير\s*(بنسبة\s*)?[0-9٠-٩]+|[0-9٠-٩]+\s*[%٪]\s*توفير|بتوفّ?ر\s*[0-9٠-٩]+/i, why: "رقم توفير" },
  { re: /لفترة\s*محدودة|العرض\s*(بخلص|ينتهي|بينتهي)|آخر\s*فرصة|سارع|خصم|عرض\s*خاص|limited\s*time/i, why: "ضغط بيع أو عرض" },
  { re: /دينار|د\.أ|\bJOD\b|\bJD\b|\$|ابتداء[ًا]?\s*من|بسعر|أسعار\s*تبدأ|السعر/i, why: "سعر أو مبلغ" },
  { re: /تعرفة|هيئة\s*تنظيم|EMRC|دعم\s*حكومي|إعفاء\s*جمركي/i, why: "معلومة تعرفة أو هيئة تنظيم بدون مصدر" },
  { re: /موعد\s*التركيب|بنركّ?ب\s*(خلال|بـ?\s*[0-9٠-٩])|خلال\s*[0-9٠-٩]+\s*(يوم|أيام|أسبوع)/i, why: "التزام بموعد" },
];

// الرصيفة لسا ما انركّب
const RUSSEIFA_INSTALLED = /(ركّ?بنا|نفّ?ذنا|شغّ?لنا|سلّ?منا|تم\s*تركيب|تم\s*تنفيذ)/;

export function checkPost(text) {
  const problems = [];
  if (typeof text !== "string" || text.trim().length === 0) {
    return ["البوست فاضي"];
  }
  for (const { re, why } of BANNED) {
    if (re.test(text)) problems.push(why);
  }
  if (/الرصيفة/.test(text) && RUSSEIFA_INSTALLED.test(text)) {
    problems.push("الرصيفة موصوف كأنه انركّب");
  }
  // كل البوست مربوط بالتجاري لازم ما يذكر المربوط على الشبكة
  if (/(تجاري|محل|محلات|مكاتب|مكتب|شركات|مطاعم|مطعم|فنادق|فندق)/.test(text) && /(مربوط|on-?grid|الربط\s*على\s*الشبكة)/i.test(text)) {
    problems.push("نظام مربوط على الشبكة مع التجاري");
  }
  const hasCta = text.includes(WHATSAPP) || text.includes(QUOTE_LINK);
  if (!hasCta) problems.push("ما في دعوة تواصل (واتساب أو رابط عرض السعر)");
  const words = text.trim().split(/\s+/).length;
  if (words < 25 || words > 180) problems.push(`طول البوست غير مناسب (${words} كلمة)`);
  return problems;
}
