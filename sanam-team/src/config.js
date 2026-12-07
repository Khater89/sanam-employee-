// كل الإعدادات من متغيرات البيئة، مع قيم افتراضية آمنة.
const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  databaseUrl: env.DATABASE_URL || "",
  adminToken: env.ADMIN_TOKEN || "",
  timezone: "Asia/Amman",

  // Claude
  model: env.CLAUDE_MODEL || "claude-opus-5-5",
  claudeReady: !!env.ANTHROPIC_API_KEY,

  // Meta (فيسبوك ومسنجر)
  graphVersion: env.GRAPH_VERSION || "v23.0",
  pageId: env.FB_PAGE_ID || "",
  pageToken: env.FB_PAGE_TOKEN || "",
  appSecret: env.FB_APP_SECRET || "",
  // كلمة التحقق مش سر (الحماية من توقيع App Secret)، فلها قيمة افتراضية معروفة
  verifyToken: env.FB_VERIFY_TOKEN || (env.FB_PAGE_ID ? `sanam-${env.FB_PAGE_ID}` : ""),

  // سلامة: كل شي بيطلع لبرّا بيمر بالموافقة إلا ردود نور الآمنة
  dryRun: env.DRY_RUN === "true",
  samaAutoPublish: env.SAMA_AUTO_PUBLISH === "true", // افتراضياً: كل بوست بدو موافقة عبد الرحمن
  nourEnabled: env.NOUR_ENABLED !== "false",

  // أداة سنام للتصميم: المهندس بيشتغل عليها من خلال المساعد الذكي (نفس المفتاح على خدمة sanam-pv)
  engineerToken: env.ENGINEER_TOKEN || "",
  designToolUrl: env.DESIGN_TOOL_URL || "",

  // الرابط العام للخدمة (فيسبوك بيسحب صور البوستات منه)
  publicUrl: env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : ""),
};

// ثوابت سنام
export const SANAM = {
  whatsapp: "0790619770",
  whatsappLink: "https://wa.me/962790619770",
  quoteLink: "https://sanampv.up.railway.app/en",
  website: "https://sanampv.up.railway.app/",
  designTool: "https://sanam-pv-production.up.railway.app/",
  owner: "عبد الرحمن",
  // قرار 30 تشرين الثاني 2026: ولا سعر ولا مدى أسعار على المسنجر لحد هالتاريخ، بعدها مراجعة
  noPriceUntil: "2026-12-30",
};

export function ammanNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: config.timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute), weekday: p.weekday };
}
