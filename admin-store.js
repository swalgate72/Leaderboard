// ================================================================
// LEADERBOARD ADMIN — admin-store.js
// What the admin app keeps on the phone, in its own IndexedDB database: the last lists it was sent, so they can be read
// without signal, and the actions waiting to go. Signing out wipes both. The session itself is a cookie no script can read.
//   data     { who, role, expiresAt, at, requests, pending, approved, tourns, flags }
//   outbox   [{ id, who, kind, label, path, method, body, seen, at, stuck }]   stuck = why a person has to look again
// ================================================================

let opening = null;
const open = () => (opening ??= new Promise((yes, no) => {
  const r = indexedDB.open('lb-admin', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => yes(r.result);
  r.onerror = () => no(r.error);
}).catch(e => { opening = null; throw e; }));

const run = async (mode, go) => {
  const db = await open();
  return new Promise((yes, no) => {
    const t = db.transaction('kv', mode), r = go(t.objectStore('kv'));
    t.oncomplete = () => yes(r?.result); t.onerror = t.onabort = () => no(t.error);
  });
};
export const read = key => run('readonly', s => s.get(key));
export const write = (key, value) => run('readwrite', s => s.put(value, key));
export const wipe = () => run('readwrite', s => s.clear());
