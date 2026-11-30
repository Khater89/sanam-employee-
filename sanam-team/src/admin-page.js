// لوحة عبد الرحمن (/admin). الواجهة نفسها بملف admin.html جنب هالملف.
import { readFileSync } from "node:fs";

export const ADMIN_HTML = readFileSync(new URL("./admin.html", import.meta.url), "utf8");
