import { postgresStore } from "./postgres.js";

const s = await postgresStore(process.env.DATABASE_URL);
await s.migrate();
await s.close();
console.log("schema ready");
