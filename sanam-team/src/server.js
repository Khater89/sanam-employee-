// HTTP: webhook فيسبوك، نموذج الموقع، ولوحة عبد الرحمن (/admin).
import http from "node:http";
import crypto from "node:crypto";
import { config } from "./config.js";
import { verifySignature, parseWebhook } from "./meta.js";
import { STAGES } from "./lead.js";
import { ADMIN_HTML, PRIVACY_HTML } from "./admin-page.js";
import { makeChat, cleanHistory, CHAT_AGENTS } from "./agents/chat.js";
import { MEMBERS } from "./team-room.js";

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
    try {
      if (path === "/health") return send(res, 200, { ok: true });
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
          return send(res, 200, await team.decide(Number(m[1]), !!body.approve, { note: body.note, price: Number(body.price) || undefined }));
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
        if ((m = path.match(/^\/api\/posts\/(\d+)$/)) && req.method === "POST") {
          const p = await store.get("posts", Number(m[1]));
          if (!p || !["pending", "approved"].includes(p.status)) return send(res, 400, { error: "البوست مش قابل للتعديل" });
          await store.update("posts", p.id, { data: { text: String(body.text || p.data.text) } });
          return send(res, 200, { ok: true });
        }
        if (path === "/api/chat" && req.method === "POST") {
          if (!CHAT_AGENTS[body.agent]) return send(res, 400, { error: "الموظف مش معروف" });
          if (!cfg.claudeReady) return send(res, 503, { error: "الموظفين لسا مش موصولين بـ Claude. لازم تحط ANTHROPIC_API_KEY بإعدادات Railway." });
          const history = cleanHistory(body.messages);
          if (!history.length) return send(res, 400, { error: "اكتب رسالتك" });
          return send(res, 200, { text: await chat(body.agent, history) });
        }
        // ---- غرفة الفريق ----
        if (path === "/api/team" && req.method === "POST") {
          const to = String(body.to || "");
          if (to !== "all" && !MEMBERS[to]) return send(res, 400, { error: "اختار الموظف" });
          const m = await team.room.send({ from: "owner", to, text: body.text, kind: body.kind === "task" ? "task" : "message",
            lead_id: body.lead_id ? Number(body.lead_id) : null, reply_to: body.reply_to ? Number(body.reply_to) : null, due_days: body.due_days });
          // رد عبد الرحمن على رسالة إله = شافها
          if (body.reply_to) {
            const parent = await store.get("team_msgs", Number(body.reply_to));
            if (parent?.ref === "owner" && parent.status === "new") await store.update("team_msgs", parent.id, { status: "read" });
          }
          team.room.processInbox().catch((e) => console.error("processInbox", e));
          return send(res, 200, { ok: true, id: m.id });
        }
        if ((m = path.match(/^\/api\/team\/(\d+)\/(read|done)$/)) && req.method === "POST") {
          await team.room.setStatus(Number(m[1]), m[2]);
          return send(res, 200, { ok: true });
        }
        if (path === "/api/team/read-all" && req.method === "POST") {
          for (const x of await store.find("team_msgs", { ref: "owner", status: "new", kind: ["message", "handoff", "alert", "announce"] })) await store.update("team_msgs", x.id, { status: "read" });
          return send(res, 200, { ok: true });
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
  const [leads, approvals, tasks, openPosts, published, reports, log, team] = await Promise.all([
    store.find("leads", { kind: "lead" }, { desc: true, limit: 200 }),
    store.find("approvals", { status: "pending" }),
    store.find("tasks", { status: "open" }),
    // كل البوستات المفتوحة بدون حد (دفعات الموافقة لازم تنعرض كاملة)، والمنشور آخر 20 بس
    store.find("posts", { status: ["pending", "approved", "failed"] }),
    store.find("posts", { status: "published" }, { desc: true, limit: 20 }),
    store.find("log", { status: "daily_report" }, { desc: true, limit: 1 }),
    store.find("log", {}, { desc: true, limit: 80 }),
    store.find("team_msgs", {}, { desc: true, limit: 120 }),
  ]);
  const posts = [...openPosts, ...published];
  // نشاط الموظفين: بدون مهام المجدول الداخلية، وبدون تفاصيل ثقيلة
  const activity = log
    .filter((l) => l.kind !== "scheduler")
    .slice(0, 40)
    .map((l) => ({ id: l.id, agent: l.kind, action: l.status, at: l.created_at, lead_id: l.data?.lead_id ?? null, ok: l.data?.ok, error: l.data?.error || null }));
  return {
    stages: STAGES, leads, approvals, tasks, posts, activity,
    team: team.map((t) => ({ id: t.id, kind: t.kind, status: t.status, lead_id: t.lead_id, due_at: t.due_at, at: t.created_at, from: t.data.from, to: t.ref, text: t.data.text, thread: t.data.thread || t.id, reply_to: t.data.reply_to || null })),
    report: reports[0]?.data?.text || "",
    report_at: reports[0]?.created_at || null,
    mode: { claudeReady: !!cfg.claudeReady, facebookReady: !!(cfg.pageToken && cfg.pageId), dryRun: !!cfg.dryRun, samaAutoPublish: !!cfg.samaAutoPublish, nourEnabled: cfg.nourEnabled !== false },
  };
}
