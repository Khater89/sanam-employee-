// المهندس بيستخدم محرّك أداة سنام نفسه (jo-rules.js و price.js) + PVGIS للإنتاج.
import JORules from "./jo-rules.js";
import { estimate, PRICE_SRC } from "./price.js";

export { JORules, PRICE_SRC };

// نفس قائمة المدن بأداة التصميم
export const CITIES = {
  "الرصيفة": [32.0175, 36.0435], "عمّان": [31.9539, 35.9106], "عمان": [31.9539, 35.9106], "الزرقاء": [32.0728, 36.088],
  "إربد": [32.5556, 35.85], "اربد": [32.5556, 35.85], "المفرق": [32.3429, 36.208], "السلط": [32.0392, 35.7272],
  "مادبا": [31.716, 35.7939], "الكرك": [31.1853, 35.7048], "الطفيلة": [30.8375, 35.6044], "معان": [30.1962, 35.7341],
  "العقبة": [29.5321, 35.0063], "الأغوار": [32.196, 35.62], "دير علا": [32.196, 35.62], "الأزرق": [31.88, 36.83],
};

export function coordsFor(area) {
  const s = String(area || "");
  for (const [name, c] of Object.entries(CITIES)) if (s.includes(name)) return { lat: c[0], lon: c[1], city: name };
  return { lat: 31.9539, lon: 35.9106, city: "عمّان (افتراضي، المنطقة مش معروفة)" };
}

// فاتورة شهرية بالدينار → ك.و.س (عكس شرائح التعرفة)
export function kwhFromBill(jd, sector = "dom_sub") {
  const T = JORules.TARIFF[sector] || JORules.TARIFF.dom_sub;
  let lo = 0, hi = 100000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (JORules.energyCharge(mid, sector) < jd) lo = mid; else hi = mid;
  }
  return { kwh: Math.round(lo), tariff: T.ar, src: T.src };
}

export function sectorFor(a) {
  if (a.tariff && JORules.TARIFF[a.tariff]) return a.tariff;
  return { home: "dom_sub", commercial: "commercial", industrial: "ind_small", farm: "agri" }[a.property] || "dom_sub";
}

// تحجيم المربوط/الهجين المربوط حسب الهيئة (نظام 58/2024)
export function sizeGrid({ monthlyKWh, sector, phase = "3ph", moduleW = 600, mech = "netOn" }) {
  const r = JORules.sizeFromBills({ bills: Array(12).fill(monthlyKWh), sector, phase, mech, moduleW });
  return {
    kWac: r.inverterKW, kWp: r.kWp, modules: r.nModules, moduleW, kwAllowed: +r.kwAllowed.toFixed(2), capPct: r.capPct,
    dcac: r.dcac, warnings: r.warnings, steps: r.steps.map((x) => ({ k: x.k, v: typeof x.v === "number" ? +x.v.toFixed(2) : x.v, u: x.u, src: x.s })),
    phaseSwitchKWh: JORules.PHASE_SWITCH_KWH, regime: "نظام 58/2024 (النافذ). مشروع تعديل أيلول 2026 غير نافذ.",
  };
}

// تحجيم مبدئي للمنفصل/الهجين: الطاقة اليومية والبطارية
export function sizeOffgrid({ dailyKWh, nightKWh, autonomyDays = 1, yieldPerKWpDay = 5.0, moduleW = 600, dod = 0.9, peakKW }) {
  const pr = 0.75; // خسائر البطارية والانفيرتر والحرارة لنظام منفصل
  const kWp = dailyKWh / (yieldPerKWpDay * pr);
  const modules = Math.ceil((kWp * 1000) / moduleW);
  const batKWh = ((nightKWh ?? dailyKWh * 0.5) * autonomyDays) / dod;
  return {
    kWp: +((modules * moduleW) / 1000).toFixed(2), modules, moduleW,
    batKWh: +batKWh.toFixed(1), kWac: peakKW ? Math.ceil(peakKW * 1.25) : Math.ceil(kWp * 0.8),
    assumptions: `إنتاج ${yieldPerKWpDay} ك.و.س/kWp/يوم (شتاء أقل)، PR ${pr}، عمق تفريغ ${dod}، ${autonomyDays} يوم استقلالية. مبدئي لحد ما المهندس يكمّل بأداة سنام.`,
  };
}

// مضخة ماء: حصان → kWp (قاعدة سوقية: 1.3–1.5 kWp لكل حصان) — مبدئي
export function sizePump({ hp, hours = 7 }) {
  const kW = hp * 0.746;
  const kWp = +(kW * 1.4).toFixed(1);
  return { kWp, kWac: Math.ceil(kW * 1.25), dailyKWh: +(kW * hours).toFixed(1), assumptions: "1.4 kWp لكل ك.و مضخة، انفيرتر مضخة VFD. مبدئي." };
}

// إنتاج سنوي من PVGIS (PVcalc). إذا ما زبط: قاعدة الهيئة 150 ك.و.س/ك.و/شهر.
export async function pvgisYield({ lat, lon, kWp, angle = 25, aspect = 0, loss = 14 }, fetchImpl = fetch) {
  const url = `https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=${lat}&lon=${lon}&peakpower=${kWp}&loss=${loss}&angle=${angle}&aspect=${aspect}&outputformat=json`;
  try {
    const r = await fetchImpl(url);
    const j = await r.json();
    const Ey = j?.outputs?.totals?.fixed?.E_y;
    const monthly = (j?.outputs?.monthly?.fixed || []).map((m) => Math.round(m.E_m));
    if (Ey > 0) return { annualKWh: Math.round(Ey), specific: Math.round(Ey / kWp), monthly, src: "PVGIS 5.3" };
  } catch { /* fall through */ }
  const annual = Math.round(kWp * JORules.SIZING.kWhPerKWMonth * 12);
  return { annualKWh: annual, specific: Math.round(annual / kWp), monthly: [], src: "تقدير الهيئة 150 ك.و.س/ك.و/شهر (PVGIS ما رد)" };
}

// سعر أداة سنام (منخفض / نموذجي / مرتفع)
export function toolPrice({ kWp, kWac, stype, phase, sector, batKWh = 0, batHV = false, mount = "roof" }) {
  const e = estimate({ kWp, kWac, stype, phase, sector, batKWh, batHV, mount });
  return {
    segment: e.segAr, low: Math.round(e.tot[0]), typical: Math.round(e.tot[1]), high: Math.round(e.tot[2]),
    lines: e.lines.map((l) => ({ item: l.k, low: Math.round(l.v[0]), typical: Math.round(l.v[1]), high: Math.round(l.v[2]), note: l.note })),
    src: e.src,
  };
}
