// Minimal Workers KV stand-in (get/put/delete/list), for tests only.
export function makeKV() {
  const m = new Map(), ends = new Map();
  return {
    _m: m, _ends: ends,
    async get(k, o) { const v = m.get(k); return v == null ? null : o?.type === 'json' ? JSON.parse(v) : v; },
    async put(k, v, o) { m.set(k, String(v)); o?.expirationTtl ? ends.set(k, Math.floor(Date.now() / 1000) + o.expirationTtl) : ends.delete(k); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, ...(ends.has(name) ? { expiration: ends.get(name) } : {}) })), list_complete: true }; },
  };
}
