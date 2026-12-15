// فيسبوك ومسنجر عن طريق Graph API.
// كل الدوال بترجع {ok, id?, error?} وما بترمي، عشان موظف واحد فاشل ما يوقّف الباقي.
import crypto from "node:crypto";
import { config } from "./config.js";

export function makeMeta({ fetchImpl = fetch, cfg = config } = {}) {
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;

  async function call(path, { method = "POST", body, query } = {}) {
    if (cfg.dryRun) {
      console.log(`[meta dry-run] ${method} ${path}`, JSON.stringify(body || query || {}));
      return { ok: true, id: `dry_${Date.now()}`, dry: true };
    }
    const url = new URL(`${base}/${path}`);
    url.searchParams.set("access_token", cfg.pageToken);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
    try {
      const res = await fetchImpl(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) return { ok: false, error: data.error?.message || `HTTP ${res.status}`, code: data.error?.code };
      return { ok: true, id: data.id || data.message_id || data.post_id, data };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  return {
    // رد خاص واحد على التعليق (مسموح مرة وحدة لكل تعليق وخلال 7 أيام)
    privateReply: (commentId, text) =>
      call(`${cfg.pageId}/messages`, { body: { recipient: { comment_id: commentId }, message: { text } } }),
    // رد عام تحت التعليق
    replyToComment: (commentId, text) => call(`${commentId}/comments`, { body: { message: text } }),
    // إخفاء (مش حذف) تعليق سبام أو مسيء
    hideComment: (commentId) => call(commentId, { body: { is_hidden: true } }),
    // رسالة مسنجر ضمن نافذة 24 ساعة
    sendMessage: (psid, text) =>
      call(`${cfg.pageId}/messages`, { body: { recipient: { id: psid }, messaging_type: "RESPONSE", message: { text } } }),
    publishPost: (message, imageUrl) =>
      imageUrl
        ? call(`${cfg.pageId}/photos`, { body: { url: imageUrl, caption: message, published: true } })
        : call(`${cfg.pageId}/feed`, { body: { message } }),
    recentPosts: async (limit = 8) => {
      const r = await call(`${cfg.pageId}/posts`, { method: "GET", query: { fields: "message,created_time", limit: String(limit) } });
      return r.ok && r.data?.data ? r.data.data.map((p) => p.message).filter(Boolean) : [];
    },
  };
}

// التحقق إنه الطلب جاي من فيسبوك فعلاً (X-Hub-Signature-256)
export function verifySignature(rawBody, header, appSecret = config.appSecret) {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const got = header.slice(7);
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

// يحوّل webhook فيسبوك لأحداث بسيطة
export function parseWebhook(body, pageId = config.pageId) {
  const events = [];
  if (body?.object !== "page") return events;
  for (const entry of body.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (ch.field === "feed" && v.item === "comment" && v.verb === "add" && v.from?.id !== pageId) {
        events.push({
          kind: "comment",
          ref: v.comment_id,
          data: { comment_id: v.comment_id, post_id: v.post_id, parent_id: v.parent_id, text: v.message || "", from: v.from || {} },
        });
      }
    }
    for (const m of entry.messaging || []) {
      if (m.message && !m.message.is_echo && m.sender?.id !== pageId) {
        events.push({
          kind: "message",
          ref: m.sender.id,
          data: { psid: m.sender.id, mid: m.message.mid, text: m.message.text || "", attachments: m.message.attachments || [], at: m.timestamp },
        });
      }
    }
  }
  return events;
}
