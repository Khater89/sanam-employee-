// صور بوستات سما: رسمة لموضوع البوست بألوان شعار سنام، بدون لوغو وبدون كتابة (طلب عبد الرحمن 2026-12-04).
// Claude بيرسم SVG، والكود بيفحصه وبيحوّله PNG. إذا الرسمة ما زبطت، في رسمة احتياطية بالكود.
import crypto from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import { askJSON } from "./claude.js";

export const PALETTE = { dark: "#0F4D1A", olive: "#5A7A26", green: "#3B7D27", amber: "#FFB81C", sun: "#DAA71E", ink: "#1B2416", white: "#FFFFFF", mist: "#F3F6EE", sky: "#DCEBF5", skyDeep: "#9CC3DE", earth: "#C9B48A" };

const SCHEMA = { type: "object", additionalProperties: false, required: ["svg"], properties: { svg: { type: "string" } } };

const SYSTEM = `إنتِ رسّامة سنام (شركة طاقة شمسية بالأردن). بترسمي رسمة واحدة لبوست فيسبوك، بصيغة SVG.
القواعد:
- <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080">.
- ستايل فلات فكتور نظيف وحديث، مستوحى من شعار سنام: شمس ذهبية وورق أخضر وألواح شمسية.
- الألوان من هاي بس: ${Object.values(PALETTE).join(" ")}.
- الرسمة عن موضوع البوست بالذات (مثلاً: بيت أردني بسطح عليه ألواح وخزانات مي، مزرعة فيها بير ومضخة، غيوم وشتا، مخطط بسيط...).
- ممنوع أي كتابة أو حروف أو أرقام، وممنوع لوغو أو اسم الشركة، وممنوع وجوه ناس بتفاصيل.
- عناصر مسموحة: rect circle ellipse line polyline polygon path g linearGradient radialGradient stop defs. ممنوع image وscript وforeignObject وtext وروابط خارجية وفلاتر.
- خلفية كاملة تغطي الـ 1080×1080. الحجم أقل من 25 ألف حرف.`;

const BANNED = /<\s*(script|image|foreignObject|text|tspan|iframe|use|style|filter|a)\b|on\w+\s*=|href\s*=|url\(\s*['"]?(?!#)/i;

export function safeSvg(svg) {
  const s = String(svg || "").trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return null;
  if (s.length > 40000 || BANNED.test(s)) return null;
  try { toPng(s); } catch { return null; }
  return s;
}

export function toPng(svg) {
  return new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: "width", value: 1080 } }).render().asPng();
}

// رسمة احتياطية: شمس وألواح وتلال بألوان الشعار
export function fallbackSvg(seed = 1) {
  const P = PALETTE;
  const sx = 300 + (seed * 137) % 480;
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return `<line x1="${sx + Math.cos(a) * 110}" y1="${260 + Math.sin(a) * 110}" x2="${sx + Math.cos(a) * 150}" y2="${260 + Math.sin(a) * 150}" stroke="${P.amber}" stroke-width="14" stroke-linecap="round"/>`;
  }).join("");
  const panels = Array.from({ length: 4 }, (_, i) =>
    `<polygon points="${170 + i * 190},760 ${330 + i * 190},760 ${360 + i * 190},900 ${140 + i * 190},900" fill="${P.dark}" stroke="${P.white}" stroke-width="6"/><line x1="${250 + i * 190}" y1="760" x2="${250 + i * 190}" y2="900" stroke="${P.skyDeep}" stroke-width="4"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.sky}"/><stop offset="1" stop-color="${P.white}"/></linearGradient></defs><rect width="1080" height="1080" fill="url(#s)"/><circle cx="${sx}" cy="260" r="90" fill="${P.sun}"/>${rays}<path d="M0 700 Q270 560 540 680 T1080 640 V1080 H0Z" fill="${P.olive}"/><path d="M0 820 Q300 720 620 820 T1080 800 V1080 H0Z" fill="${P.green}"/>${panels}<rect x="0" y="960" width="1080" height="120" fill="${P.dark}"/></svg>`;
}

export async function drawPostImage({ text, image_idea, pillar, client, log }) {
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await askJSON({
        client, system: SYSTEM, effort: "low", schema: SCHEMA,
        user: `موضوع البوست: ${pillar || ""}\nفكرة الصورة: ${image_idea || ""}\n\nنص البوست:\n${String(text || "").slice(0, 1500)}${feedback ? `\n\nالرسمة السابقة انرفضت: ${feedback}` : ""}`,
      });
      if (log) await log("sama", "draw_image", { attempt }, r.usage);
      const svg = safeSvg(r.data?.svg);
      if (svg) return { svg, generated: true };
      feedback = "SVG مش سليم أو فيه عناصر ممنوعة";
    } catch (e) {
      feedback = e.message;
    }
  }
  return { svg: fallbackSvg(String(text || "").length), generated: false };
}

export const newImageKey = () => crypto.randomBytes(9).toString("hex");
