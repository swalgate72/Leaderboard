// Minimal D1 stand-in (prepare/bind/first/all/run/batch) on node:sqlite, for tests only.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
export function makeD1(...sqlFiles) {
  const db = new DatabaseSync(':memory:');
  for (const f of sqlFiles) db.exec(fs.readFileSync(f, 'utf8'));
  const conv = v => v === undefined ? null : v;
  class Stmt {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...a) { return new Stmt(this.sql, a.map(conv)); }
    _p() { return db.prepare(this.sql); }
    async first() { const r = this._p().get(...this.args); return r ? { ...r } : null; }
    async all() { return { results: this._p().all(...this.args).map(r => ({ ...r })) }; }
    async run() {
      const s = this._p();
      if (/RETURNING/i.test(this.sql)) { const rows = s.all(...this.args); return { results: rows, meta: { changes: rows.length } }; }
      const r = s.run(...this.args); return { meta: { changes: Number(r.changes) } };
    }
  }
  return {
    _db: db,
    prepare: sql => new Stmt(sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(/^\s*SELECT/i.test(s.sql) ? await s.all() : await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
