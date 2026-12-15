// HTTP: webhook فيسبوك، نموذج الموقع، ولوحة عبد الرحمن (/admin).
import http from "node:http";
import crypto from "node:crypto";
import { config } from "./config.js";
import { verifySignature, parseWebhook } from "./meta.js";
import { STAGES } from "./lead.js";
import { ADMIN_HTML, PRIVACY_HTML } from "./admin-page.js";
import { makeChat, cleanHistory, CHAT_AGENTS } from "./agents/chat.js";
import { toPng } from "./post-image.js";
import { postImagePath } from "./agents/sama.js";

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const send = (res, code, body, type = "application/json; charset=utf-8") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

function sameSecret(a, b) {
  if (!a || !b) return false;
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function isAdmin(req, cfg) {
  const h = req.headers.authorization || "";
  return sameSecret(h.replace(/^Bearer\s+/i, ""), cfg.adminToken);
}

export function makeServer({ team, store, cfg = config, client }) {
  const chat = makeChat({ store, log: team.log, client, team, cfg });
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const path = url.pathname;
    let m0;
    try {
      if (path === "/health") return send(res, 200, { ok: true });
      // صورة البوست: عامة بمفتاح عشوائي، لأنه فيسبوك بيسحبها من هون
      if ((m0 = path.match(/^\/img\/post\/(\d+)-([a-f0-9]{8,40})\.png$/))) {
        const p = await store.get("posts", Number(m0[1]));
        if (!p || !p.data.image_svg || p.data.image_key !== m0[2]) return send(res, 404, "not found", "text/plain");
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" });
        return res.end(toPng(p.data.image_svg));
      }
      if (path === "/privacy") return send(res, 200, PRIVACY_HTML, "text/html; charset=utf-8");

      // ---- فيسبوك ----
      if (path === "/webhook/meta" && req.method === "GET") {
        const ok = url.searchParams.get("hub.mode") === "subscribe" && sameSecret(url.searchParams.get("hub.verify_token"), cfg.verifyToken);
        return ok ? send(res, 200, url.searchParams.get("hub.challenge") || "", "text/plain") : send(res, 403, "forbidden", "text/plain");
      }
      if (path === "/webhook/meta" && req.method === "POST") {
        const raw = await readBody(req);
        if (!verifySignature(raw, req.headers["x-hub-signature-256"], cfg.appSecret)) return send(res, 401, { error: "bad signature" });
        const events = parseWebhook(JSON.parse(raw.toString("utf8")), cfg.pageId);
        await team.ingest(events);
        send(res, 200, { ok: true }); // فيسبوك بدو رد سريع، الشغل بيكمّل بعدين
        team.processEvents().catch((e) => console.error("processEvents", e));
        return;
      }

      // ---- نموذج الموقع (طلب عرض سعر) ----
      if (path === "/api/website-lead" && req.method === "POST") {
        if (!sameSecret(req.headers["x-form-key"], process.env.FORM_KEY)) return send(res, 401, { error: "bad key" });
        const body = JSON.parse((await readBody(req, 2e4)).toString("utf8"));
        await team.ingest([{ kind: "website", ref: `w:${Date.now()}`, data: { fields: pick(body) } }]);
        team.processEvents().catch((e) => console.error("processEvents", e));
        return send(res, 202, { ok: true });
      }

      // ---- لوحة عبد الرحمن ----
      if (path === "/admin") return send(res, 200, ADMIN_HTML, "text/html; charset=utf-8");
      if (path.startsWith("/api/")) {
        if (!isAdmin(req, cfg)) return send(res, 401, { error: "unauthorized" });
        const body = req.method === "POST" ? JSON.parse((await readBody(req, 1e5)).toString("utf8") || "{}") : {};
        let m;
        if (path === "/api/state") return send(res, 200, await state(store, cfg));
        if ((m = path.match(/^\/api\/leads\/(\d+)$/)) && req.method === "GET") {
          const id = Number(m[1]);
          const lead = await store.get("leads", id);
          if (!lead || lead.kind !== "lead") return send(res, 404, { error: "الزبون مش موجود" });
          const [messages, tasks] = await Promise.all([
            store.find("messages", { lead_id: id }, { desc: true, limit: 60 }),
            store.find("tasks", { lead_id: id }, { desc: true, limit: 30 }),
          ]);
          return send(res, 200, { lead, messages: messages.reverse(), tasks });
        }
        if ((m = path.match(/^\/api\/approvals\/(\d+)$/)) && req.method === "POST") {
          return send(res, 200, await team.decide(Number(m[1]), !!body.approve, { note: body.note, price: Number(body.price) || undefined, text: typeof body.text === "string" ? body.text : undefined }));
        }
        if ((m = path.match(/^\/api\/leads\/(\d+)\/stage$/)) && req.method === "POST") {
          if (!STAGES[body.stage]) return send(res, 400, { error: "مرحلة مش معروفة" });
          await team.setStage(Number(m[1]), body.stage);
          return send(res, 200, { ok: true });
        }
        if ((m = path.match(/^\/api\/tasks\/(\d+)\/done$/)) && req.method === "POST") {
          await store.update("tasks", Number(m[1]), { status: "done" });
          return send(res, 200, { ok: true });
        }
        if ((m = path.match(/^\/api\/posts\/(\d+)\/image$/)) && req.method === "POST") {
          const p = await store.get("posts", Number(m[1]));
          if (!p || !["pending", "approved"].includes(p.status)) return send(res, 400, { error: "البوست مش قابل للتعديل" });
          await team.sama.attachImage(p.id);
          return send(res, 200, { ok: true });
        }
        if ((m = path.match(/^\/api\/posts\/(\d+)\/publish$/)) && req.method === "POST") {
          const r = await team.sama.publishNow(Number(m[1]));
          return send(res, r.ok ? 200 : 400, r.ok ? r : { error: r.error || "النشر ما زبط" });
        }
        if ((m = path.match(/^\/api\/posts\/(\d+)$/)) && req.method === "POST") {
          const p = await store.get("posts", Number(m[1]));
          if (!p || !["pending", "approved"].includes(p.status)) return send(res, 400, { error: "البوست مش قابل للتعديل" });
          const text = String(body.text || p.data.text);
          // النسخة الأولى من سما بتضل محفوظة، عشان المدرّب يتعلم من تعديلات عبد الرحمن
          await store.update("posts", p.id, { data: { text, ...(text !== p.data.text && !p.data.original_text ? { original_text: p.data.text } : {}) } });
          return send(res, 200, { ok: true });
        }
        if (path === "/api/chat" && req.method === "POST") {
          if (!CHAT_AGENTS[body.agent]) return send(res, 400, { error: "الموظف مش معروف" });
          if (!cfg.claudeReady) return send(res, 503, { error: "الموظفين لسا مش موصولين بـ Claude. لازم تحط ANTHROPIC_API_KEY بإعدادات Railway." });
          const history = cleanHistory(body.messages);
          if (!history.length) return send(res, 400, { error: "اكتب رسالتك" });
          return send(res, 200, { text: await chat(body.agent, history) });
        }
        if (path === "/api/sama/instant" && req.method === "POST") {
          if (!cfg.claudeReady) return send(res, 503, { error: "سما لسا مش موصولة بـ Claude." });
          const r = await team.sama.draftNow(body.topic);
          return send(res, r.ok ? 200 : 422, r.ok ? r : { error: r.error });
        }
        if (path === "/api/sama/plan" && req.method === "POST") return send(res, 200, { ids: await team.sama.planWeek() });
        if (path === "/api/report" && req.method === "POST") return send(res, 200, { text: await team.dailyReport() });
      }
      send(res, 404, { error: "not found" });
    } catch (e) {
      console.error(e);
      if (!res.headersSent) send(res, 500, { error: e.message });
    }
  });
}

const FORM_FIELDS = ["name", "phone", "area", "property", "system", "bill_jd", "kwh_month", "phase", "mount", "roof_area_m2", "outages", "pump_hp", "timing", "notes"];
function pick(body) {
  const out = {};
  for (const k of FORM_FIELDS) if (body[k] !== undefined && body[k] !== "") out[k] = typeof body[k] === "string" ? body[k].slice(0, 300) : body[k];
  for (const k of ["bill_jd", "kwh_month", "roof_area_m2", "pump_hp"]) if (out[k] != null) out[k] = Number(out[k]) || undefined;
  return out;
}

async function state(store, cfg) {
  const [leads, approvals, tasks, openPosts, published, reports, log] = await Promise.all([
    store.find("leads", { kind: "lead" }, { desc: true, limit: 200 }),
    store.find("approvals", { status: "pending" }),
    store.find("tasks", { status: "open" }),
    // كل البوستات المفتوحة بدون حد (دفعات الموافقة لازم تنعرض كاملة)، والمنشور آخر 20 بس
    store.find("posts", { status: ["pending", "approved", "failed"] }),
    store.find("posts", { status: "published" }, { desc: true, limit: 20 }),
    store.find("log", { status: "daily_report" }, { desc: true, limit: 1 }),
    store.find("log", {}, { desc: true, limit: 80 }),
  ]);
  // الـ SVG تقيل: اللوحة بتاخذ رابط الصورة بس
  const posts = [...openPosts, ...published].map((p) => {
    const { image_svg, ...data } = p.data;
    return { ...p, data: { ...data, image_path: postImagePath(p) } };
  });
  // نشاط الموظفين: بدون مهام المجدول الداخلية، وبدون تفاصيل ثقيلة
  const activity = log
    .filter((l) => l.kind !== "scheduler")
    .slice(0, 40)
    .map((l) => ({ id: l.id, agent: l.kind, action: l.status, at: l.created_at, lead_id: l.data?.lead_id ?? null, ok: l.data?.ok, error: l.data?.error || null }));
  return {
    stages: STAGES, leads, approvals, tasks, posts, activity,
    report: reports[0]?.data?.text || "",
    report_at: reports[0]?.created_at || null,
    mode: { claudeReady: !!cfg.claudeReady, facebookReady: !!(cfg.pageToken && cfg.pageId), dryRun: !!cfg.dryRun, samaAutoPublish: !!cfg.samaAutoPublish, nourEnabled: cfg.nourEnabled !== false },
  };
}
