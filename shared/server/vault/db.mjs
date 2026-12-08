// One small async database interface over Cloudflare D1 (production) and node:sqlite (dev, tests).
// Both speak SQLite, so every query in shared/server/vault is written once.
//
//   all(sql, ...params)   -> rows
//   first(sql, ...params) -> row | null
//   run(sql, ...params)   -> { changes }
//   batch([{ sql, params }]) -> atomic: all statements or none
//   exec(multiStatementSql)

/** Blob columns arrive as Uint8Array (node:sqlite), ArrayBuffer or number[] (D1). */
export function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  return new Uint8Array(0);
}

function plainRow(row) {
  return row ? { ...row } : null;
}

/** @param {import("node:sqlite").DatabaseSync} raw */
export function createSqliteDb(raw) {
  return {
    kind: "sqlite",
    raw,
    async all(sql, ...params) {
      return raw.prepare(sql).all(...params).map(plainRow);
    },
    async first(sql, ...params) {
      return plainRow(raw.prepare(sql).get(...params) ?? null);
    },
    async run(sql, ...params) {
      return { changes: Number(raw.prepare(sql).run(...params).changes) };
    },
    async batch(statements) {
      raw.exec("BEGIN");
      try {
        for (const { sql, params = [] } of statements) raw.prepare(sql).run(...params);
        raw.exec("COMMIT");
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
    async exec(sql) {
      raw.exec(sql);
    },
  };
}

/** @param {object} d1 A Cloudflare D1Database binding. */
export function createD1Db(d1) {
  return {
    kind: "d1",
    raw: d1,
    async all(sql, ...params) {
      const res = await d1.prepare(sql).bind(...params).all();
      return res.results || [];
    },
    async first(sql, ...params) {
      return (await d1.prepare(sql).bind(...params).first()) ?? null;
    },
    async run(sql, ...params) {
      const res = await d1.prepare(sql).bind(...params).run();
      return { changes: Number(res?.meta?.changes ?? 0) };
    },
    async batch(statements) {
      await d1.batch(statements.map(({ sql, params = [] }) => d1.prepare(sql).bind(...params)));
    },
    async exec(sql) {
      // D1's exec takes one statement per line; batch the statements instead.
      const parts = sql.split(";").map((s) => s.trim()).filter(Boolean);
      await d1.batch(parts.map((s) => d1.prepare(s)));
    },
  };
}
