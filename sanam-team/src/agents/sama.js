// سما: خطة بوستات أسبوعية → دفعة موافقة وحدة لعبد الرحمن → نشر بمواعيدها. ملف تدريبها: knowledge/sama.md
import { askJSON } from "../claude.js";
import { systemFor } from "../knowledge.js";
import { check } from "../guard.js";
import { config, SANAM, ammanNow } from "../config.js";
import { drawPostImage, newImageKey } from "../post-image.js";

// محاور المحتوى بالدور
export const PILLARS = [
  { id: "education", title: "توعية هندسية بسيطة", brief: "معلومة هندسية بسيطة: الاتجاه والتظليل، الفرق بين مربوط وهجين ومنفصل، كيف تقرأ فاتورتك، الشمسي بالشتاء. بدون أرقام توفير أو أسعار." },
  { id: "process", title: "طريقة شغلنا", brief: "خطوات سنام الست: استشارة، كشف، تصميم، عرض مكتوب، توريد وتركيب، فحص وتسليم. العرض المكتوب قبل أي التزام." },
  { id: "farms", title: "المزارع وضخ المياه", brief: "ضخ المياه بالشمس للمزارع، مع بطاريات أو بدونها، والتصميم حسب البير والمضخة." },
  { id: "project", title: "مشاريعنا", brief: "مشروع الرصيفة: نظام منفصل 68.4 kWp، 114 لوح 600 واط، انفيرتر 50 kW، بطاريات 184.3 kWh. التصميم مكتمل وما انركّب: اكتبي 'صممنا' بس." },
  { id: "faq", title: "سؤال شائع", brief: "سؤال بيسألوه الناس على الصفحة والجواب الصادق المختصر (مثلاً: المربوط بيطفي وقت الانقطاع؟)." },
  { id: "services", title: "خدماتنا", brief: "خدمة وحدة من الست: التوريد، التصميم، التركيب، المنفصل وضخ المياه، شواحن السيارات، المشروع المتكامل." },
];

const POST_SCHEMA = {
  type: "object", additionalProperties: false, required: ["text", "image_idea"],
  properties: { text: { type: "string" }, image_idea: { type: "string", description: "فكرة صورة بدون أي نسبة أو سعر أو ادعاء" } },
};

// أيام النشر بتوقيت عمّان: الأحد، الثلاثاء، الخميس الساعة 8 مساءً
const SLOTS = [{ dayOffset: 0, hour: 20 }, { dayOffset: 2, hour: 20 }, { dayOffset: 4, hour: 20 }];

export function ammanSlotToISO(baseDate, dayOffset, hour) {
  // الأردن على UTC+3 طول السنة
  const d = new Date(`${baseDate}T00:00:00+03:00`);
  d.setUTCDate(d.getUTCDate() + dayOffset);
  d.setUTCHours(d.getUTCHours() + hour);
  return d.toISOString();
}

export const postImagePath = (p) => (p.data.image_svg && p.data.image_key ? `/img/post/${p.id}-${p.data.image_key}.png` : "");

export function makeSama({ store, meta, log, client }) {
  // رسمة للبوست (بألوان الشعار وعن موضوعه). بترجع البوست بعد التحديث.
  async function attachImage(id) {
    const p = await store.get("posts", id);
    if (!p) return null;
    const img = await drawPostImage({ text: p.data.text, image_idea: p.data.image_idea, pillar: p.data.pillar, client, log });
    return store.update("posts", id, { data: { image_svg: img.svg, image_key: newImageKey(), image_generated: img.generated } });
  }
  async function ensureImage(p) {
    return p.data.image_svg ? p : (await attachImage(p.id)) || p;
  }
  const imageUrl = (p) => (config.publicUrl && postImagePath(p) ? config.publicUrl + postImagePath(p) : undefined);
  // بوستات مفتوحة بدون صورة (قبل ما تنضاف الميزة): وحدة كل مرة
  async function backfillImages() {
    const open = await store.find("posts", { status: ["pending", "approved"] }, { limit: 50 });
    const p = open.find((x) => !x.data.image_svg);
    if (p) await attachImage(p.id);
    return !!p;
  }

  async function planWeek({ weekStart = ammanNow().date } = {}) {
    const recent = [
      ...(await meta.recentPosts(8)),
      ...(await store.find("posts", {}, { desc: true, limit: 8 })).map((p) => p.data.text),
    ].filter(Boolean);
    const weekNo = Math.floor(new Date(weekStart).getTime() / (7 * 864e5));
    const ids = [];

    for (let i = 0; i < SLOTS.length; i++) {
      const pillar = PILLARS[(weekNo * SLOTS.length + i) % PILLARS.length];
      let feedback = "";
      let post = null;
      for (let attempt = 0; attempt < 3 && !post; attempt++) {
        const r = await askJSON({
          client,
          system: systemFor("سما، موظفة التسويق على فيسبوك", ["sama", "sanam-profile", "sanam-brand"],
            `آخر سطر بالبوست: دعوة تواصل فيها واتساب ${SANAM.whatsapp} أو رابط العرض ${SANAM.quoteLink}، وبعدها هاشتاغات #سنام #طاقة_شمسية #الأردن.`),
          user: `محور البوست: ${pillar.title}\n${pillar.brief}\n\nآخر بوستات (لا تكرريها):\n${recent.slice(0, 10).map((t, k) => `(${k + 1}) ${t}`).join("\n\n") || "ما في"}${feedback ? `\n\nالمحاولة السابقة انرفضت: ${feedback}` : ""}`,
          schema: POST_SCHEMA,
          effort: "medium",
        });
        await log("sama", "draft_post", { pillar: pillar.id, attempt }, r.usage);
        if (!r.data) { feedback = "ما رجع نص"; continue; }
        const bad = [...check(r.data.text, "post"), ...check(r.data.image_idea, "public").filter((x) => !x.includes("طويل"))];
        if (bad.length) feedback = bad.join("، ");
        else post = r.data;
      }
      if (!post) {
        await log("sama", "post_failed", { pillar: pillar.id, feedback });
        continue;
      }
      recent.unshift(post.text);
      const row = await store.insert("posts", {
        kind: pillar.id,
        status: config.samaAutoPublish ? "approved" : "pending",
        due_at: ammanSlotToISO(weekStart, SLOTS[i].dayOffset, SLOTS[i].hour),
        data: { ...post, pillar: pillar.title },
      });
      ids.push(row.id);
      await attachImage(row.id);
    }

    if (ids.length && !config.samaAutoPublish) {
      await store.insert("approvals", {
        kind: "post_batch", status: "pending",
        data: { summary: `بوستات أسبوع ${weekStart} (${ids.length})`, post_ids: ids },
      });
    }
    return ids;
  }

  // بوست مجدول واحد باليوم بس (قرار عبد الرحمن 2026-12-04). الزيادة بتتأجل لأول مسا فاضي الساعة 8.
  async function publishDue(now = new Date().toISOString()) {
    const t = ammanNow(new Date(now));
    const recent = await store.find("posts", { status: "published" }, { desc: true, limit: 30 });
    const tonight = (iso) => { const a = ammanNow(new Date(iso)); return a.date === t.date && a.hour >= 20; };
    if (recent.some((p) => p.data.published_at && tonight(p.data.published_at))) return 0;
    const all = (await store.find("posts", { status: "approved" }, { dueBefore: now, limit: 50 })).sort((a, b) => (a.due_at < b.due_at ? -1 : 1));
    // بوست فاته موعده بيوم سابق: بيستنى لحد الساعة 8 مسا
    const due = all.filter((p) => ammanNow(new Date(p.due_at)).date === t.date || t.hour >= 20).slice(0, 1);
    for (const p of due) {
      const bad = check(p.data.text, "post"); // فحص أخير قبل النشر
      if (bad.length) {
        await store.update("posts", p.id, { status: "failed", data: { error: bad.join("، ") } });
        continue;
      }
      const withImg = await ensureImage(p);
      const r = await meta.publishPost(p.data.text, imageUrl(withImg));
      await store.update("posts", p.id, { status: r.ok ? "published" : "failed", data: { fb_id: r.id, error: r.error, published_at: now } });
      await log("sama", r.ok ? "published" : "publish_failed", { post_id: p.id, fb_id: r.id, error: r.error });
    }
    return due.length;
  }

  // بوست فوري بطلب عبد الرحمن، برا البرنامج. بينحفظ «بانتظار موافقتك» وما بينشر إلا بزر «انشر هلأ».
  async function draftNow(topic = "") {
    topic = String(topic || "").trim().slice(0, 300);
    const recent = [
      ...(await meta.recentPosts(8)),
      ...(await store.find("posts", {}, { desc: true, limit: 8 })).map((p) => p.data.text),
    ].filter(Boolean);
    const pillar = topic ? { id: "instant", title: "طلب عبد الرحمن", brief: topic } : PILLARS[Math.floor(Math.random() * PILLARS.length)];
    let feedback = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await askJSON({
        client,
        system: systemFor("سما، موظفة التسويق على فيسبوك", ["sama", "sanam-profile", "sanam-brand"],
          `آخر سطر بالبوست: دعوة تواصل فيها واتساب ${SANAM.whatsapp} أو رابط العرض ${SANAM.quoteLink}، وبعدها هاشتاغات #سنام #طاقة_شمسية #الأردن.`),
        user: `بوست فوري طلبه عبد الرحمن هلأ.\nالموضوع: ${pillar.title}\n${pillar.brief}\n\nآخر بوستات (لا تكرريها):\n${recent.slice(0, 10).map((t, k) => `(${k + 1}) ${t}`).join("\n\n") || "ما في"}${feedback ? `\n\nالمحاولة السابقة انرفضت: ${feedback}` : ""}`,
        schema: POST_SCHEMA,
        effort: "medium",
      });
      await log("sama", "draft_post", { pillar: pillar.id, attempt, instant: true }, r.usage);
      if (!r.data) { feedback = "ما رجع نص"; continue; }
      const bad = [...check(r.data.text, "post"), ...check(r.data.image_idea, "public").filter((x) => !x.includes("طويل"))];
      if (bad.length) { feedback = bad.join("، "); continue; }
      const row = await store.insert("posts", {
        kind: "instant", status: "pending", due_at: new Date().toISOString(),
        data: { ...r.data, pillar: topic ? `بوست فوري: ${topic.slice(0, 60)}` : `بوست فوري: ${pillar.title}`, instant: true },
      });
      await attachImage(row.id);
      return { ok: true, id: row.id, text: r.data.text };
    }
    await log("sama", "post_failed", { pillar: pillar.id, feedback, instant: true });
    return { ok: false, error: `سما ما قدرت تكتب بوست سليم: ${feedback}` };
  }

  // نشر فوري لبوست واحد بطلب عبد الرحمن من اللوحة (زر «انشر هلأ»)
  async function publishNow(id) {
    const p = await store.get("posts", id);
    if (!p || !["pending", "approved"].includes(p.status)) return { ok: false, error: "البوست مش جاهز للنشر" };
    const bad = check(p.data.text, "post");
    if (bad.length) return { ok: false, error: bad.join("، ") };
    const withImg = await ensureImage(p);
    const r = await meta.publishPost(p.data.text, imageUrl(withImg));
    await store.update("posts", p.id, { status: r.ok ? "published" : "failed", due_at: new Date().toISOString(), data: { fb_id: r.id, error: r.error, published_at: new Date().toISOString(), now: true } });
    await log("sama", r.ok ? "published" : "publish_failed", { post_id: p.id, fb_id: r.id, error: r.error, now: true });
    return { ok: r.ok, fb_id: r.id, error: r.error, dry: !!r.dry };
  }

  return { planWeek, publishDue, publishNow, draftNow, attachImage, backfillImages };
}
