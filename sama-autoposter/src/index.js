// سما: بتكتب بوست وبتفحصه وبتنشره على صفحة Sanam PV. بتشتغل مرة وبتطلع (Railway cron).
import { PILLARS } from "./rules.js";
import { checkPost } from "./check.js";
import { generatePost } from "./generate.js";
import { getRecentPosts, publishPost } from "./facebook.js";

const MAX_ATTEMPTS = 3;

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`لازم تحط ${name} بإعدادات Railway`);
  return v;
}

// المحور بيتبدّل كل مرة حسب رقم اليوم من بداية السنة
export function pickPillar(date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start) / 86400000);
  return PILLARS[day % PILLARS.length];
}

async function main() {
  const dryRun = process.env.DRY_RUN === "true";
  required("ANTHROPIC_API_KEY");
  const pageId = process.env.FB_PAGE_ID || "1490869464103521"; // Sanam PV
  const token = dryRun ? process.env.FB_PAGE_TOKEN : required("FB_PAGE_TOKEN");

  const pillar = pickPillar();
  let recentPosts = [];
  if (token) {
    try {
      recentPosts = await getRecentPosts(pageId, token);
    } catch (e) {
      console.warn(`ما قدرت أقرأ البوستات السابقة: ${e.message}`);
    }
  }

  let feedback = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const out = await generatePost({ pillar, recentPosts, feedback });
    const problems = checkPost(out.post);
    if (!out.self_check_passed) problems.push("سما نفسها مش متأكدة من البوست");

    console.log(`--- محاولة ${attempt} (${pillar.title}) ---\n${out.post}\n`);
    if (problems.length === 0) {
      if (dryRun) {
        console.log("DRY_RUN: البوست جاهز وما انشر.");
        return;
      }
      const id = await publishPost(pageId, token, out.post);
      console.log(`انشر على الصفحة: ${id}`);
      return;
    }
    feedback = problems.join("، ");
    console.warn(`انرفض: ${feedback}`);
  }
  console.error(`ما نشرت إشي اليوم: ${MAX_ATTEMPTS} محاولات فشلت بالفحص.`);
  process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`خطأ: ${e.message}`);
    process.exitCode = 1;
  });
}
