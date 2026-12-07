// تقدير سريع من الفاتورة (طلب عبد الرحمن 7 كانون الأول 2026):
// الزبون بيعطي فاتورته بالدينار، نور بتسأل المهندس، والمهندس بيرجّع كل الخيارات بأسعار تقريبية.
// كله من محرّك أداة سنام (jo-rules.js + price.js)، بدون Claude، فالأرقام ثابتة وما بتتخترع.
import { kwhFromBill, sectorFor, sizeGrid, sizeOffgrid, toolPrice } from "./design.js";

// إنتاج سنوي تقريبي لكل kWp بالأردن (متحفظ، أقل من PVGIS لعمّان ≈ 1,750). نفس أساس "تغطية الاستهلاك" ببطاقة المهندس.
const KWH_PER_KWP_YEAR = 1650;
const round = (x, step = 50) => Math.round(x / step) * step;
const jd = (x) => round(x).toLocaleString("en-US");

function priced(o, sector) {
  const p = toolPrice({ kWp: o.kWp, kWac: o.kWac, stype: o.stype, phase: o.phase, sector, batKWh: o.batKWh || 0 });
  return { ...o, low: round(p.low), high: round(p.high), typical: round(p.typical) };
}

/**
 * @param {{bill_jd:number, property?:string, tariff?:string}} a  القسم أ من بطاقة الزبون
 * @returns {{bill_jd, kwh_month, sector, options: Array, best: string|null, src: string}}
 */
export function estimateFromBill(a) {
  const bill = Number(a.bill_jd);
  if (!(bill > 0)) throw new Error("لازم قيمة الفاتورة الشهرية بالدينار");
  const sector = sectorFor(a);
  const { kwh } = kwhFromBill(bill, sector);
  const options = [];
  const property = a.property || "home";

  // المربوط على الشبكة: مش للتجاري (قاعدة سنام)
  if (property !== "commercial") {
    const phases = property === "home" ? ["1ph", "3ph"] : ["3ph"];
    for (const phase of phases) {
      const g = sizeGrid({ monthlyKWh: kwh, sector, phase });
      if (!(g.kWp > 0) || !(g.kWac > 0)) continue; // الفاتورة صغيرة وما في انفيرتر قياسي بيناسب
      const coverage = Math.min(100, Math.round((g.kWp * KWH_PER_KWP_YEAR * 100) / (kwh * 12)));
      options.push(priced({ key: `grid_${phase}`, stype: "grid", phase, kWp: g.kWp, kWac: g.kWac, coverage }, sector));
    }
  }

  // المنفصل حسب الفاتورة: الطاقة اليومية كاملة، ونص الاستهلاك بالليل من البطاريات
  const daily = kwh / 30;
  const off = sizeOffgrid({ dailyKWh: daily });
  options.push(priced({ key: "offgrid", stype: "offgrid", phase: "3ph", kWp: off.kWp, kWac: off.kWac, batKWh: off.batKWh, coverage: 100 }, sector));

  // التجاري: بدل المربوط، هجين (نفس الألواح، بطارية أصغر للانقطاع)
  if (property === "commercial") {
    const hyb = sizeOffgrid({ dailyKWh: daily, nightKWh: daily * 0.25 });
    options.unshift(priced({ key: "hybrid", stype: "hybrid", phase: "3ph", kWp: hyb.kWp, kWac: hyb.kWac, batKWh: hyb.batKWh, coverage: null }, sector));
  }

  // الأنسب لفاتورتك: نفس اشتراك الزبون إذا بيغطي، وإلا أصغر نظام مربوط بيغطي، وإلا الأكبر المسموح
  const grids = options.filter((o) => o.stype === "grid");
  const own = grids.find((o) => o.phase === a.phase && o.coverage >= 90);
  const best = own || grids.find((o) => o.coverage >= 95) || grids[grids.length - 1] || options[0];
  return { bill_jd: bill, kwh_month: kwh, sector, options, best: best?.key || null, src: "محرّك أسعار أداة سنام (تشرين الثاني 2026)" };
}

const LABEL = {
  grid_1ph: "مربوط على الشبكة، اشتراك سنغل فيز",
  grid_3ph: "مربوط على الشبكة، اشتراك 3 فاز",
  hybrid: "هجين (ألواح مع بطاريات للانقطاع)",
  offgrid: "منفصل عن الشبكة ببطاريات",
};

// النص اللي بيوصل للزبون. ثابت من الكود، مش من Claude.
export function formatEstimate(e) {
  const lines = [`تقدير المهندس حسب فاتورتك (${e.bill_jd} دينار بالشهر، يعني تقريباً ${e.kwh_month.toLocaleString("en-US")} ك.و.س):`];
  for (const o of e.options) {
    const size = `${o.kWp} كيلو واط${o.batKWh ? ` مع بطاريات حوالي ${o.batKWh >= 1 ? Math.round(o.batKWh) : o.batKWh.toFixed(1)} ك.و.س` : ""}`;
    const cover = o.stype === "grid" && o.coverage < 95 ? ` (بيغطي حوالي ${o.coverage}% من استهلاكك، بسبب حد الهيئة للاشتراك)` : "";
    const star = o.key === e.best ? " ⭐ الأنسب لفاتورتك" : "";
    lines.push(`• ${LABEL[o.key]}: نظام ${size}${cover}، تقريباً ${jd(o.low)} – ${jd(o.high)} دينار${star}`);
  }
  lines.push("هاي أسعار تقريبية وغير ملزمة. السعر النهائي بيتحدد بعد كشف الموقع والعرض المكتوب.");
  return lines.join("\n");
}
