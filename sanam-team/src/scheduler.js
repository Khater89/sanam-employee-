// المجدول: كل دقيقة بيشغّل طابور الأحداث، وبمواعيد ثابتة بتوقيت عمّان:
// - كل دقيقة: الموظفين بيردوا على رسائل غرفة الفريق
// - كل 10 دقايق: سما بتنشر البوستات المعتمدة اللي إجى وقتها
// - كل ساعة: فحص المهل
// - 8 مساءً: التقرير اليومي
// - الأحد 9 الصبح: سما بتجهّز بوستات الأسبوع (دفعة موافقة وحدة)
import { ammanNow } from "./config.js";

export function startScheduler(team, store, { every = 60_000 } = {}) {
  let busy = false;
  let n = 0;
  async function once(key, fn) {
    const done = await store.find("log", { status: "job", ref: key }, { limit: 1 });
    if (done.length) return;
    await store.insert("log", { kind: "scheduler", status: "job", ref: key, data: {} });
    await fn();
  }
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      n++;
      await team.processEvents(20);
      await team.room.processInbox();
      const t = ammanNow();
      if (n % 10 === 1) await team.sama.publishDue();
      if (n % 60 === 1) await team.slaCheck();
      if (t.hour === 20) await once(`report:${t.date}`, () => team.dailyReport());
      if (t.weekday === "Sun" && t.hour === 9) await once(`plan:${t.date}`, () => team.sama.planWeek({ weekStart: t.date }));
    } catch (e) {
      console.error("[scheduler]", e);
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(tick, every);
  tick();
  return () => clearInterval(timer);
}
