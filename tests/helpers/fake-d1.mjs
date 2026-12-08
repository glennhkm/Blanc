// A D1Database stand-in built on node:sqlite, shaped like Cloudflare's binding:
// prepare(sql).bind(...).all()/first()/run(), db.batch([stmt]), db.exec(sql).
// Blobs come back as number arrays, as D1 has returned them.
import { DatabaseSync } from "node:sqlite";

function d1Value(v) {
  return v instanceof Uint8Array ? Array.from(v) : v;
}
function d1Row(row) {
  if (!row) return null;
  const out = {};
  for (const [k, v] of Object.entries(row)) out[k] = d1Value(v);
  return out;
}

class FakeStatement {
  constructor(raw, sql, params = []) {
    this.raw = raw;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new FakeStatement(this.raw, this.sql, params);
  }
  async all() {
    return { results: this.raw.prepare(this.sql).all(...this.params).map(d1Row), success: true };
  }
  async first() {
    return d1Row(this.raw.prepare(this.sql).get(...this.params) ?? null);
  }
  async run() {
    const r = this.raw.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
  _runSync() {
    return this.raw.prepare(this.sql).run(...this.params);
  }
}

export class FakeD1 {
  constructor(raw = new DatabaseSync(":memory:")) {
    this.raw = raw;
    this.calls = [];
  }
  prepare(sql) {
    this.calls.push("prepare");
    return new FakeStatement(this.raw, sql);
  }
  async batch(statements) {
    this.calls.push("batch");
    this.raw.exec("BEGIN");
    try {
      const out = statements.map((s) => s._runSync());
      this.raw.exec("COMMIT");
      return out.map((r) => ({ success: true, meta: { changes: Number(r.changes) } }));
    } catch (err) {
      this.raw.exec("ROLLBACK");
      throw err;
    }
  }
  async exec(sql) {
    this.calls.push("exec");
    this.raw.exec(sql);
    return { count: 1 };
  }
}
