import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPost } from "../src/check.js";

const GOOD = `بمنطقة الرصيفة، الكهرباء مش دايماً موثوقة، والموقع بده يشتغل ليل نهار.
صممنا نظام منفصل بقدرة 68.4 kWp: 114 لوح، إنفرتر 50 kW، وبطاريات تخزين 184.3 kWh.
كل رقم بهالنظام إله سبب، وكله مبني على قياس الموقع واستهلاكه الحقيقي.
عندك موقع زيه؟ ابعتلنا فاتورتك على واتساب 0790619770، ومنحكيلك شو بيناسبك.
#سنام #طاقة_شمسية #الأردن`;

test("بوست سليم بيعدّي", () => {
  assert.deepEqual(checkPost(GOOD), []);
});

test("مداما ممنوعة", () => {
  assert.ok(checkPost(GOOD + " مداما").includes('اسم "مداما"'));
});

test("كهرباء ببلاش ممنوعة", () => {
  assert.ok(checkPost(GOOD.replace("كل رقم", "كهرباء ببلاش وكل رقم")).length > 0);
});

test("الأسعار ممنوعة", () => {
  assert.ok(checkPost(GOOD + " ابتداءً من 2000 دينار").includes("سعر أو مبلغ"));
});

test("ضغط البيع ممنوع", () => {
  assert.ok(checkPost(GOOD + " العرض لفترة محدودة").includes("ضغط بيع أو عرض"));
});

test("الرصيفة ما انركّب", () => {
  assert.ok(checkPost(GOOD.replace("صممنا", "ركّبنا")).includes("الرصيفة موصوف كأنه انركّب"));
});

test("لازم دعوة تواصل", () => {
  const noCta = GOOD.replace("ابعتلنا فاتورتك على واتساب 0790619770، ومنحكيلك شو بيناسبك.", "");
  assert.ok(checkPost(noCta).some((p) => p.includes("دعوة تواصل")));
});

test("التجاري مع المربوط ممنوع", () => {
  assert.ok(checkPost(GOOD + " نظام مربوط على الشبكة للمحلات التجارية").includes("نظام مربوط على الشبكة مع التجاري"));
});

test("تعرفة الكهرباء ممنوعة", () => {
  assert.ok(checkPost(GOOD + " حسب التعرفة الجديدة").length > 0);
});

test("التوفير بأرقام عربية ممنوع", () => {
  assert.ok(checkPost(GOOD + " توفير بنسبة ٣٠٪").includes("رقم توفير"));
});

test("المربوط للشركات ممنوع", () => {
  assert.ok(checkPost(GOOD + " نظام مربوط على الشبكة للشركات").includes("نظام مربوط على الشبكة مع التجاري"));
});
