// لوحة عبد الرحمن (/admin). الواجهة نفسها بملف admin.html جنب هالملف.
import { readFileSync } from "node:fs";

export const ADMIN_HTML = readFileSync(new URL("./admin.html", import.meta.url), "utf8");

// سياسة الخصوصية العامة (/privacy)، فيسبوك بيطلبها لتشغيل التطبيق Live.
export const PRIVACY_HTML = readFileSync(new URL("./privacy.html", import.meta.url), "utf8");
