import { memoryStore } from "./memory.js";
import { postgresStore } from "./postgres.js";

export async function openStore(url) {
  if (!url) {
    console.warn("[store] ما في DATABASE_URL: التخزين بالذاكرة وبيروح مع إعادة التشغيل");
    return memoryStore();
  }
  const s = await postgresStore(url);
  await s.migrate();
  return s;
}
