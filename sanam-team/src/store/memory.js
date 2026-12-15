// تخزين بالذاكرة: للاختبارات وللتجربة بدون قاعدة بيانات.
const COLS = ["kind", "status", "lead_id", "ref", "due_at"];

export function memoryStore() {
  const tables = {};
  let seq = 0;
  const t = (name) => (tables[name] ||= new Map());
  const clone = (x) => (x == null ? x : structuredClone(x));

  return {
    tables,
    async insert(coll, row) {
      const id = ++seq;
      const now = new Date().toISOString();
      const r = { id, kind: null, status: null, lead_id: null, ref: null, due_at: null, data: {}, created_at: now, updated_at: now, ...clone(row) };
      t(coll).set(id, r);
      return clone(r);
    },
    async update(coll, id, patch) {
      const r = t(coll).get(Number(id));
      if (!r) throw new Error(`${coll} ${id} not found`);
      const p = clone(patch);
      for (const c of COLS) if (c in p) r[c] = p[c];
      if (p.data) r.data = { ...r.data, ...p.data };
      r.updated_at = new Date().toISOString();
      return clone(r);
    },
    async get(coll, id) {
      return clone(t(coll).get(Number(id)) || null);
    },
    async find(coll, where = {}, opt = {}) {
      let rows = [...t(coll).values()].filter((r) =>
        Object.entries(where).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));
      if (opt.dueBefore) rows = rows.filter((r) => r.due_at && r.due_at <= opt.dueBefore);
      if (opt.since) rows = rows.filter((r) => r.created_at >= opt.since);
      rows.sort((a, b) => (opt.desc ? b.id - a.id : a.id - b.id));
      if (opt.limit) rows = rows.slice(0, opt.limit);
      return clone(rows);
    },
    // ياخذ دفعة أحداث ويعلّمها "قيد المعالجة" عشان ما تنعالج مرتين
    async claim(coll, limit = 10) {
      const rows = [...t(coll).values()].filter((r) => r.status === "new").sort((a, b) => a.id - b.id).slice(0, limit);
      for (const r of rows) r.status = "processing";
      return clone(rows);
    },
    async close() {},
  };
}
