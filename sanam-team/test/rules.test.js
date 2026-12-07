import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { check } from "../src/guard.js";
import { priority, missingForDesign, normalizeSystem } from "../src/lead.js";
import { sizeGrid, kwhFromBill, toolPrice } from "../src/engine/design.js";
import { verifySignature, parseWebhook } from "../src/meta.js";
import { paymentSchedule } from "../src/agents/ops.js";
import { ammanSlotToISO } from "../src/agents/sama.js";

test("guard: ممنوعات البوست", () => {
  const ok = "بتفكر تركّب طاقة شمسية؟ بنبدأ باستشارة وكشف على الموقع وتصميم على قياس بيتك، وبعدها عرض مكتوب واضح قبل أي التزام. فريق واحد من أول حديث لحد التشغيل. ابعتلنا فاتورتك على واتساب 0790619770، ومنحكيلك شو بيناسبك. #سنام #طاقة_شمسية #الأردن";
  assert.deepEqual(check(ok, "post"), []);
  assert.ok(check(ok.replace("بيتك", "بيتك زي مشروع مداما"), "post").some((p) => p.includes("مداما")));
  assert.ok(check(ok.replace("عرض مكتوب", "سعر 2000 دينار"), "post").length);
  assert.ok(check(ok.replace("فريق واحد", "كهرباء ببلاش مع فريق واحد"), "post").length);
  assert.ok(check(ok.replace(/واتساب 0790619770/, "التواصل"), "post").includes("ما في دعوة تواصل"));
});

test("guard: الرصيفة صممناه بس", () => {
  assert.ok(check("نفّذنا مشروع الرصيفة 68 kWp", "private").length);
  assert.equal(check("صمّمنا مشروع الرصيفة 68 kWp", "private").length, 0);
});

test("guard: نور ما بتكتب سعر إلا من تقدير المهندس، ورقم الفاتورة مسموح", () => {
  assert.ok(check("النظام بكلف تقريباً 2500 دينار", "private").length);
  assert.ok(check("بين 2000 و 3000 دينار", "private").length);
  assert.equal(check("تمام، فاتورتك 80 دينار بالشهر. الاشتراك سنغل ولا ثلاث فاز؟", "private").length, 0);
  assert.equal(check("خيار السنغل فيز تقريباً 1,950 – 3,050 دينار", "private", { allowedPrices: [1950, 3050] }).length, 0);
  assert.ok(check("خيار السنغل فيز تقريباً 1,800 – 3,050 دينار", "private", { allowedPrices: [1950, 3050] }).length);
  assert.equal(check("سعر النظام بيعتمد على حجمه", "private").length, 0);
  assert.ok(check("النظام بكلف تقريباً ٢٥٠٠ دينار", "private").length);
  assert.ok(check("النظام بكلف تقريباً 2 ألف دينار", "private").length);
  assert.equal(check("تقريباً ١٬٩٥٠ – ٣٬٠٥٠ دينار", "private", { allowedPrices: [1950, 3050] }).length, 0);
});

test("guard: التجاري ما بيتعرض عليه مربوط", () => {
  assert.ok(check("للمحل عندك بننصح بنظام مربوط على الشبكة", "private").length);
  assert.equal(check("للمحلات التجارية بنعمل هجين أو منفصل، مش مربوط على الشبكة", "private").length, 0);
});

test("lead: التجاري بيتحوّل لهجين، ونقاط الأولوية", () => {
  assert.equal(normalizeSystem({ property: "commercial", system: "grid" }), "hybrid");
  assert.equal(normalizeSystem({ property: "home", system: "grid" }), "grid");
  assert.deepEqual(priority({ bill_jd: 120, owner: true, timing: "now", financing: true }), { score: 10, level: "high" });
  assert.equal(priority({}).level, "later");
  assert.deepEqual(missingForDesign({ property: "home", area: "عمّان", system: "grid", bill_jd: 60 }), ["phase"]);
  assert.deepEqual(missingForDesign({ property: "home", area: "عمّان", system: "grid", bill_jd: 60, phase: "1ph" }), []);
});

test("engine: نفس حدود أداة سنام (نظام 58/2024)", () => {
  const one = sizeGrid({ monthlyKWh: 700, sector: "dom_sub", phase: "1ph" });
  assert.equal(one.kWac, 3.6);
  assert.equal(one.kWp, 5.4); // DC/AC 1.5
  const three = sizeGrid({ monthlyKWh: 2000, sector: "dom_sub", phase: "3ph" });
  assert.equal(three.kWac, 10); // سقف المنزلي 3 فاز
  assert.ok(Math.abs(kwhFromBill(60).kwh - 675) < 2); // 300×0.05 + 300×0.1 + 75×0.2 = 60
  const p = toolPrice({ kWp: 5.4, kWac: 3.6, stype: "grid", phase: "1ph", sector: "dom_sub" });
  assert.ok(p.low < p.typical && p.typical < p.high);
});

test("meta: التوقيع وتحليل الـ webhook", () => {
  const raw = Buffer.from(JSON.stringify({ a: 1 }));
  const sig = "sha256=" + crypto.createHmac("sha256", "s3").update(raw).digest("hex");
  assert.ok(verifySignature(raw, sig, "s3"));
  assert.ok(!verifySignature(raw, sig, "other"));
  const body = {
    object: "page",
    entry: [{
      changes: [
        { field: "feed", value: { item: "comment", verb: "add", comment_id: "c1", post_id: "p1", message: "بكم؟", from: { id: "u1", name: "أحمد" } } },
        { field: "feed", value: { item: "comment", verb: "add", comment_id: "c2", message: "رد الصفحة", from: { id: "PAGE" } } },
      ],
      messaging: [{ sender: { id: "u2" }, message: { mid: "m1", text: "مرحبا" } }, { sender: { id: "PAGE" }, message: { mid: "m2", text: "x", is_echo: true } }],
    }],
  };
  const ev = parseWebhook(body, "PAGE");
  assert.deepEqual(ev.map((e) => e.kind + ":" + e.ref), ["comment:c1", "message:u2"]);
});

test("ops: الدفعات ومواعيد سما بتوقيت عمّان", () => {
  assert.deepEqual(paymentSchedule(3000).map((x) => x.jd), [1500, 1200, 300]);
  assert.equal(paymentSchedule(null), null);
  assert.equal(ammanSlotToISO("2026-12-06", 0, 20), "2026-12-06T17:00:00.000Z");
  assert.equal(ammanSlotToISO("2026-12-06", 2, 20), "2026-12-08T17:00:00.000Z");
});

test("guard: الدينار بالعربي من غير ASCII \\b", () => {
  for (const t of ["السعر 2500 دينار", "النظام بـ2500 دينار", "بتطلع عليك 2,500 دينار تقريباً"]) {
    assert.ok(check(t, "private", { today: "2026-12-01" }).length, t);
  }
});
