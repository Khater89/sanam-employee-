// تخزين على Postgres (Railway Postgres أو مشروع Supabase جديد). نفس واجهة memory.js.
import pg from "pg";
import { readFile } from "node:fs/promises";

const COLS = ["kind", "status", "lead_id", "ref", "due_at"];
const TABLES = new Set(["leads", "events", "approvals", "messages", "posts", "tasks", "log", "team_msgs"]);
const tbl = (c) => {
  if (!TABLES.has(c)) throw new Error(`unknown table ${c}`);
  return c;
};

export async function postgresStore(url) {
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, max: 5, ssl: local ? false : { rejectUnauthorized: false } });
  const q = (text, params) => pool.query(text, params).then((r) => r.rows);

  function whereSql(where, opt, params) {
    const parts = [];
    for (const [k, v] of Object.entries(where)) {
      if (!COLS.includes(k)) throw new Error(`bad column ${k}`);
      params.push(v);
      parts.push(Array.isArray(v) ? `${k} = ANY($${params.length})` : `${k} = $${params.length}`);
    }
    if (opt.dueBefore) {
      params.push(opt.dueBefore);
      parts.push(`due_at <= $${params.length}`);
    }
    if (opt.since) {
      params.push(opt.since);
      parts.push(`created_at >= $${params.length}`);
    }
    return parts.length ? `WHERE ${parts.join(" AND ")}` : "";
  }

  return {
    async migrate() {
      const sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
      await pool.query(sql);
    },
    async insert(coll, row) {
      const cols = COLS.filter((c) => row[c] !== undefined);
      const vals = cols.map((c) => row[c]);
      vals.push(JSON.stringify(row.data || {}));
      const ph = vals.map((_, i) => `$${i + 1}`).join(",");
      const [r] = await q(`INSERT INTO ${tbl(coll)} (${[...cols, "data"].join(",")}) VALUES (${ph}) RETURNING *`, vals);
      return r;
    },
    async update(coll, id, patch) {
      const sets = [];
      const params = [];
      for (const c of COLS) {
        if (c in patch) {
          params.push(patch[c]);
          sets.push(`${c} = $${params.length}`);
        }
      }
      if (patch.data) {
        params.push(JSON.stringify(patch.data));
        sets.push(`data = data || $${params.length}::jsonb`);
      }
      sets.push("updated_at = now()");
      params.push(id);
      const [r] = await q(`UPDATE ${tbl(coll)} SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`, params);
      if (!r) throw new Error(`${coll} ${id} not found`);
      return r;
    },
    async get(coll, id) {
      const [r] = await q(`SELECT * FROM ${tbl(coll)} WHERE id = $1`, [id]);
      return r || null;
    },
    async find(coll, where = {}, opt = {}) {
      const params = [];
      const w = whereSql(where, opt, params);
      const lim = opt.limit ? ` LIMIT ${Number(opt.limit)}` : "";
      return q(`SELECT * FROM ${tbl(coll)} ${w} ORDER BY id ${opt.desc ? "DESC" : "ASC"}${lim}`, params);
    },
    async claim(coll, limit = 10) {
      return q(
        `UPDATE ${tbl(coll)} SET status = 'processing', updated_at = now()
         WHERE id IN (SELECT id FROM ${tbl(coll)} WHERE status = 'new' ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [limit],
      );
    },
    async close() {
      await pool.end();
    },
  };
}
