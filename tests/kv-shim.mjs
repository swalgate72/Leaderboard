// Minimal Workers KV stand-in (get/put/delete/list), for tests only.
export function makeKV() {
  const m = new Map();
  return {
    _m: m,
    async get(k, o) { const v = m.get(k); return v == null ? null : o?.type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; },
  };
}
