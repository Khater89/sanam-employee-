import { config } from "./config.js";
import { openStore } from "./store/index.js";
import { makeMeta } from "./meta.js";
import { makeTeam } from "./orchestrator.js";
import { makeServer } from "./server.js";
import { startScheduler } from "./scheduler.js";
import { loadOverrides } from "./knowledge.js";

const missing = ["ANTHROPIC_API_KEY", "ADMIN_TOKEN"].filter((k) => !process.env[k]);
if (missing.length) console.warn(`[sanam-team] ناقص: ${missing.join(", ")}`);
if (!config.pageToken) console.warn("[sanam-team] ما في FB_PAGE_TOKEN: فيسبوك مش مربوط");

const store = await openStore(config.databaseUrl);
const edits = await loadOverrides(store);
if (edits) console.log(`[sanam-team] ${edits} تعديل تدريب معتمد من المدرّب`);
const meta = makeMeta();
const team = makeTeam({ store, meta });
const server = makeServer({ team, store });
server.requestTimeout = 15 * 60 * 1000; // المهندس ممكن يستنى أداة التصميم كم دقيقة (تصميم كامل + محاكاة)
server.listen(config.port, () => console.log(`[sanam-team] شغّال على ${config.port}${config.dryRun ? " (dry-run)" : ""}`));
startScheduler(team, store);
