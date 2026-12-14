// المهندس المصمم: بيصمم على محرّك أداة سنام نفسه. ملف تدريبه: knowledge/engineer.md
import { runAgent } from "../claude.js";
import { systemFor } from "../knowledge.js";
import { coordsFor, kwhFromBill, sectorFor, sizeGrid, sizeOffgrid, sizePump, pvgisYield } from "../engine/design.js";
import { note } from "../lead.js";
import { estimateFromBill } from "../engine/estimate.js";

export function makeEngineer({ store, log, client, fetchImpl = fetch }) {
  async function onQualified(leadRow) {
    const lead = leadRow.data;
    const a = lead.a;
    const sector = sectorFor(a);
    const site = coordsFor(a.area);
    let design = null;

    const tools = [
      {
        name: "bill_to_kwh",
        description: "يحوّل فاتورة شهرية بالدينار لك.و.س حسب شرائح تعرفة الهيئة (نفس أداة سنام).",
        input_schema: { type: "object", additionalProperties: false, required: ["bill_jd"], properties: { bill_jd: { type: "number" }, sector: { type: "string" } } },
        run: ({ bill_jd, sector: s }) => kwhFromBill(bill_jd, s || sector),
      },
      {
        name: "size_grid",
        description: "تحجيم نظام مربوط أو هجين مربوط حسب نظام 58/2024 (حد 3.6 kW سنغل و10 kW ثلاث فاز للمنزلي، DC/AC، آلية الربط). نفس دالة sizeFromBills بأداة سنام.",
        input_schema: {
          type: "object", additionalProperties: false, required: ["monthly_kwh", "phase"],
          properties: {
            monthly_kwh: { type: "number" }, phase: { type: "string", enum: ["1ph", "3ph"] },
            sector: { type: "string" }, module_w: { type: "number" },
            mech: { type: "string", enum: ["netOn", "netOff", "zero", "sellAll"] },
          },
        },
        run: (i) => sizeGrid({ monthlyKWh: i.monthly_kwh, phase: i.phase, sector: i.sector || sector, moduleW: i.module_w || 600, mech: i.mech || "netOn" }),
      },
      {
        name: "size_offgrid",
        description: "تحجيم مبدئي لنظام منفصل أو بطاريات هجين: kWp والبطارية من الطاقة اليومية والليلية.",
        input_schema: {
          type: "object", additionalProperties: false, required: ["daily_kwh"],
          properties: { daily_kwh: { type: "number" }, night_kwh: { type: "number" }, autonomy_days: { type: "number" }, peak_kw: { type: "number" } },
        },
        run: (i) => sizeOffgrid({ dailyKWh: i.daily_kwh, nightKWh: i.night_kwh, autonomyDays: i.autonomy_days || 1, peakKW: i.peak_kw }),
      },
      {
        name: "size_pump",
        description: "تحجيم مبدئي لضخ مياه شمسي من قدرة المضخة بالحصان.",
        input_schema: { type: "object", additionalProperties: false, required: ["hp"], properties: { hp: { type: "number" }, hours: { type: "number" } } },
        run: (i) => sizePump(i),
      },
      {
        name: "pvgis_yield",
        description: "الإنتاج السنوي والشهري المتوقع من PVGIS لموقع الزبون.",
        input_schema: { type: "object", additionalProperties: false, required: ["kwp"], properties: { kwp: { type: "number" }, tilt: { type: "number" }, azimuth: { type: "number" } } },
        run: (i) => pvgisYield({ lat: site.lat, lon: site.lon, kWp: i.kwp, angle: i.tilt ?? 25, aspect: i.azimuth ?? 0 }, fetchImpl),
      },
      {
        name: "save_design",
        description: "احفظ التصميم بالقسم ب من بطاقة الزبون. آخر خطوة.",
        input_schema: {
          type: "object", additionalProperties: false,
          required: ["stype", "kwp", "kwac", "phase", "annual_kwh", "summary", "site_visit_questions"],
          properties: {
            stype: { type: "string", enum: ["grid", "hybrid", "offgrid", "offgrid_nb"] },
            mech: { type: "string" },
            kwp: { type: "number" }, kwac: { type: "number" }, modules: { type: "number" }, module_w: { type: "number" },
            phase: { type: "string", enum: ["1ph", "3ph"] },
            battery_kwh: { type: "number" }, battery_hv: { type: "boolean" },
            mount: { type: "string", enum: ["roof", "ground", "elevated"] },
            annual_kwh: { type: "number" }, coverage_pct: { type: "number" },
            emrc_limits: { type: "string" }, assumptions: { type: "string" },
            summary: { type: "string", description: "ملخص فني للعرض بالعربي الفصيح البسيط" },
            site_visit_questions: { type: "array", items: { type: "string" } },
            needs_owner_review: { type: "boolean", description: "أكبر من 20 kWp أو منفصل أو في شي مش متأكد منه" },
          },
        },
        run: (d) => {
          if (a.property === "commercial" && d.stype === "grid") throw new Error("التجاري هجين أو منفصل بس. غيّر نوع النظام.");
          design = { ...d, sector, site, at: new Date().toISOString(), engine: "أداة سنام jo-rules.js + price.js" };
          return { saved: true };
        },
      },
    ];

    const res = await runAgent({
      agent: "engineer",
      client,
      system: systemFor("المهندس المصمم", ["engineer", "engineer-quick", "sanam-profile", "lead-card"],
        `الموقع: ${site.city} (${site.lat}, ${site.lon}). فئة التعرفة: ${sector}.
صمّم باستخدام الأدوات (هي محرّك أداة سنام نفسه). لا تخمّن أرقام الهيئة من عندك. احفظ بـ save_design بالآخر.`),
      messages: [{ role: "user", content: `بطاقة الزبون (القسم أ):\n${JSON.stringify(a, null, 1)}` }],
      tools,
      effort: "medium",
      maxTurns: 10,
    });
    await log("engineer", "design", { lead_id: leadRow.id, ok: !!design, stop: res.stop }, res.usage);

    if (!design) {
      note(lead, "engineer", `ما قدرت أكمّل التصميم: ${res.text?.slice(0, 300) || res.stop}`);
      lead.flag = "التصميم ما اكتمل";
      return store.update("leads", leadRow.id, { status: "needs_owner", data: lead });
    }
    lead.b = design;
    note(lead, "engineer", `تصميم ${design.stype} ${design.kwp} kWp`);
    return store.update("leads", leadRow.id, { status: "designed", data: lead });
  }

  // سؤال من نور عن زبون (فني، تصميم، الموقع، الهيئة): المهندس بيجاوب فوراً، ونور بتوصّل الجواب.
  // طلب عبد الرحمن 7 كانون الأول 2026: "المهندس لازم يرد على كل إشي".
  async function answerQuestion({ question, a = {}, leadId = null }) {
    const sector = sectorFor(a);
    const site = coordsFor(a.area);
    const tools = [
      {
        name: "bill_to_kwh",
        description: "فاتورة شهرية بالدينار → ك.و.س حسب شرائح التعرفة.",
        input_schema: { type: "object", additionalProperties: false, required: ["bill_jd"], properties: { bill_jd: { type: "number" }, sector: { type: "string" } } },
        run: ({ bill_jd, sector: s2 }) => kwhFromBill(bill_jd, s2 || sector),
      },
      {
        name: "size_grid",
        description: "حجم النظام المربوط المسموح حسب نظام 58/2024 (حد 3.6 kW سنغل و10 kW ثلاث فاز للمنزلي).",
        input_schema: { type: "object", additionalProperties: false, required: ["monthly_kwh", "phase"], properties: { monthly_kwh: { type: "number" }, phase: { type: "string", enum: ["1ph", "3ph"] }, sector: { type: "string" } } },
        run: (i) => sizeGrid({ monthlyKWh: i.monthly_kwh, phase: i.phase, sector: i.sector || sector }),
      },
      {
        name: "size_offgrid",
        description: "تحجيم مبدئي لمنفصل أو هجين: kWp والبطارية من الطاقة اليومية والليلية.",
        input_schema: { type: "object", additionalProperties: false, required: ["daily_kwh"], properties: { daily_kwh: { type: "number" }, night_kwh: { type: "number" }, autonomy_days: { type: "number" }, peak_kw: { type: "number" } } },
        run: (i) => sizeOffgrid({ dailyKWh: i.daily_kwh, nightKWh: i.night_kwh, autonomyDays: i.autonomy_days || 1, peakKW: i.peak_kw }),
      },
      {
        name: "size_pump",
        description: "تحجيم مبدئي لضخ مياه شمسي من قدرة المضخة بالحصان.",
        input_schema: { type: "object", additionalProperties: false, required: ["hp"], properties: { hp: { type: "number" }, hours: { type: "number" } } },
        run: (i) => sizePump(i),
      },
      {
        name: "pvgis_yield",
        description: "الإنتاج السنوي والشهري المتوقع لموقع الزبون.",
        input_schema: { type: "object", additionalProperties: false, required: ["kwp"], properties: { kwp: { type: "number" }, tilt: { type: "number" }, azimuth: { type: "number" } } },
        run: (i) => pvgisYield({ lat: site.lat, lon: site.lon, kWp: i.kwp, angle: i.tilt ?? 25, aspect: i.azimuth ?? 0 }, fetchImpl),
      },
      {
        name: "estimate_options",
        description: "خيارات الأنظمة من الفاتورة بالدينار (للحجم والمقارنة بين الخيارات). الأسعار ما بتكتبها بجوابك: نور بتبعتها بأداتها.",
        input_schema: { type: "object", additionalProperties: false, required: ["bill_jd"], properties: { bill_jd: { type: "number" }, property: { type: "string" }, units: { type: "integer", description: "عدد العدادات، والفاتورة لكل عداد" } } },
        run: (i) => estimateFromBill({ ...a, bill_jd: i.bill_jd, units: i.units ?? a.units, property: i.property || a.property || "home" }),
      },
    ];
    const res = await runAgent({
      agent: "engineer",
      client,
      system: systemFor("المهندس المصمم (وضع الجواب على أسئلة الزبائن عن طريق نور)", ["engineer", "engineer-quick", "nour-knowledge", "sanam-profile"],
        `نور (موظفة الردود) بتسألك سؤال زبون. جاوب فوراً وبشكل مباشر، وهي رح توصّل جوابك للزبون.
- جاوب بجمل قصيرة وبسيطة بلهجة أردنية محترمة، 2 لـ 5 جمل. الجواب نفسه، بدون مقدمات وبدون تحية.
- استعمل الأدوات للأرقام الفنية (الحجم، الإنتاج، حدود الهيئة). لا تخمّن أرقام الهيئة من عندك، وإذا المعلومة مش بالملفات احكي إنها بتتأكد بالكشف أو حسب آخر تعليمات.
- ممنوع أي سعر بالدينار أو مدى أسعار بجوابك (نور عندها أداة الأسعار). ممنوع موعد تركيب أو التزام مالي.
- التجاري: هجين أو منفصل بس، ما في ربط على الشبكة.
- إذا الجواب بيعتمد على معلومة ناقصة (الفاتورة، الاشتراك، صورة السطح، المساحة، المضخة)، جاوب اللي بتقدر عليه وقول بالضبط شو المعلومة اللي بتلزم.
- ممنوع تذكر اسم صاحب الشركة. ممنوع تحوّل السؤال لحدا ثاني: إنت الجواب.
- إذا السؤال شكوى أو خارج الطاقة الشمسية، ابدأ جوابك بـ "خارج اختصاصي:".`),
      messages: [{ role: "user", content: `بطاقة الزبون (القسم أ): ${JSON.stringify(a)}\nالموقع: ${site.city}، التعرفة: ${sector}\n\nسؤال الزبون:\n<question>${question}</question>` }],
      tools,
      effort: "low",
      maxTurns: 6,
    });
    const answer = (res.text || "").trim();
    await log("engineer", "answer_question", { lead_id: leadId, ok: !!answer, stop: res.stop, question: question.slice(0, 200) }, res.usage);
    return { answer, out_of_scope: answer.startsWith("خارج اختصاصي") };
  }

  return { onQualified, answerQuestion };
}
