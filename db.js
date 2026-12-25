// ================================================================
// LEADERBOARD — db.js
// IndexedDB local store.
//
// Version 1 (original): one store — active_rounds (live round cache)
// Version 2 (local-first): five stores —
//   active_rounds  live round write-through cache (unchanged)
//   players        local player / friends list
//   courses        course definitions
//   rounds         completed and paused round history
//   settings       owner profile, theme, preferences
//
// Load this file under one ?v= tag everywhere (app.js, local.js, sw2.js):
// two tags are two copies, each with its own connection.
// ================================================================

const DB_NAME    = 'leaderboard_local';
const DB_VERSION = 5;          // v5: adds tournaments store for Tournament Hub
const STORE_ACTIVE        = 'active_rounds';
const STORE_PLAYERS       = 'players';
const STORE_COURSES       = 'courses';
const STORE_ROUNDS        = 'rounds';
const STORE_SETTINGS      = 'settings';
const STORE_COMPETITIONS  = 'competitions';
const STORE_TOURNAMENTS   = 'tournaments';

// ── Internal: open (or reuse) the database ──────────────────────
// iOS can kill the connection while the app is in the background. Sometimes the
// next request then fails, and sometimes it never answers at all, which left the
// app waiting for ever (a round stuck at "Starting…"). So every request goes through
// run(): one that goes quiet is cancelled and tried once more on a new connection.
const QUIET_MS = [4000, 8000];   // how long a request may go quiet, first try then second
const OPEN_MS  = 5000;
const LOST     = ['InvalidStateError', 'UnknownError', 'AbortError', 'TransactionInactiveError'];
const noAnswer = () => Object.assign(new Error('This phone\'s storage is not responding. Close Leaderboard completely, open it again and try once more.'), { name: 'StorageTimeout' });

let _db = null;
// Tracks whether a re-open is already in flight to avoid parallel attempts.
let _dbOpening = null;

function dropDB(db) {
  if (_db === db) _db = null;
  try { db.close(); } catch {}
}

function openDB() {
  if (_db) return Promise.resolve(_db);
  if (_dbOpening) return _dbOpening;
  _dbOpening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    let late = false;
    const timer = setTimeout(() => { late = true; _dbOpening = null; reject(noAnswer()); }, OPEN_MS);

    req.onupgradeneeded = e => {
      clearTimeout(timer);   // an upgrade takes as long as it needs
      const db      = e.target.result;
      const oldVer  = e.oldVersion;

      // Version 1 store — create only if not present (upgrade from scratch)
      if (!db.objectStoreNames.contains(STORE_ACTIVE)) {
        db.createObjectStore(STORE_ACTIVE, { keyPath: 'roundId' });
      }

      // Version 2 stores — only created on upgrade from v1 or fresh install
      if (oldVer < 2) {
        if (!db.objectStoreNames.contains(STORE_PLAYERS)) {
          const ps = db.createObjectStore(STORE_PLAYERS, { keyPath: 'id' });
          ps.createIndex('name',      'name',      { unique: false });
          ps.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_COURSES)) {
          const cs = db.createObjectStore(STORE_COURSES, { keyPath: 'id' });
          cs.createIndex('name',      'name',      { unique: false });
          cs.createIndex('isDefault', 'isDefault', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_ROUNDS)) {
          const rs = db.createObjectStore(STORE_ROUNDS, { keyPath: 'id' });
          rs.createIndex('status',      'status',      { unique: false });
          rs.createIndex('completedAt', 'completedAt', { unique: false });
          rs.createIndex('createdAt',   'createdAt',   { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
      }

      // Version 3 store — competitions
      if (oldVer < 3) {
        if (!db.objectStoreNames.contains(STORE_COMPETITIONS)) {
          const comp = db.createObjectStore(STORE_COMPETITIONS, { keyPath: 'id' });
          comp.createIndex('competitionId', 'competitionId', { unique: false });
          comp.createIndex('createdAt',     'createdAt',     { unique: false });
        }
      }

      // Version 4 migration — add sharedId, version, courseRating/slopeRating/yards to courses
      // Safe additive-only migration: new fields default to null/1, existing data untouched
      if (oldVer < 4 && oldVer > 0) {
        const tx        = e.target.transaction;
        const courseObj = tx.objectStore(STORE_COURSES);
        const curReq    = courseObj.openCursor();
        curReq.onsuccess = ev => {
          const cursor = ev.target.result;
          if (!cursor) return;
          const c = cursor.value;
          // Migrate tees: add courseRating, slopeRating, yards if missing
          const migratedTees = (c.tees ?? []).map(t => ({
            ...t,
            courseRating:  t.courseRating  ?? null,
            slopeRating:   t.slopeRating   ?? null,
            yards:         t.yards         ?? Array(18).fill(null),
          }));
          cursor.update({
            ...c,
            sharedId: c.sharedId ?? null,
            version:  c.version  ?? 1,
            town:     c.town     ?? null,
            country:  c.country  ?? null,
            tees:     migratedTees,
          });
          cursor.continue();
        };
      }

      // Version 5 migration — add tournaments store
      // Stores full tournament records locally, keyed by tournament code.
      // Schema:
      //   code         string (PK)  — e.g. "ABC123"
      //   name         string
      //   status       string       — "upcoming" | "active" | "completed" | "expired"
      //   format       string       — "stableford" | "strokeplay" | "betterball" | "combined" | "best2"
      //   hcpMode      string       — "none" | "manual" | "auto"
      //   hcpStrength  number|null  — 2 | 3 | 4 (auto mode only)
      //   totalRounds  number
      //   currentRound number
      //   courses      array        — [{ roundNum, courseId }]
      //   expiresAt    number       — Unix ms
      //   createdAt    number       — Unix ms
      //   isOrganiser  boolean      — true if this device created the tournament
      //   organiserHash string|null — SHA-256 of organiserSecret (organiser devices only)
      //   rounds       array        — [{ roundNum, status, groupIds, courseId, startedAt, finalisedAt }]
      //   rosterCachedAt number|null — Unix ms of last roster fetch
      if (oldVer < 5) {
        if (!db.objectStoreNames.contains(STORE_TOURNAMENTS)) {
          const ts = db.createObjectStore(STORE_TOURNAMENTS, { keyPath: 'code' });
          ts.createIndex('status',    'status',    { unique: false });
          ts.createIndex('createdAt', 'createdAt', { unique: false });
        }
      }
    };

    req.onsuccess = e => {
      clearTimeout(timer);
      const db = e.target.result;
      if (late) { db.close(); return; }
      _db = db;
      _dbOpening = null;
      // If another tab (or a SW upgrade) triggers a version change, close
      // gracefully so the new connection isn't blocked, and the next
      // operation here re-opens cleanly.
      db.onversionchange = () => dropDB(db);
      // Also handle the case where the browser closes the connection without
      // a version change (iOS background eviction).
      db.onclose = () => { if (_db === db) _db = null; };
      resolve(db);
    };
    req.onerror = e => { clearTimeout(timer); if (!late) _dbOpening = null; reject(e.target.error); };
  });
  return _dbOpening;
}

// One transaction on one store. work(store, done, alive) makes the requests, calls done(result)
// at the end, and alive() whenever a longer job makes progress.
function attempt(db, name, mode, work, quietMs) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    let timer;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        reject(noAnswer());
        // Cancelled, so a late write can't land on top of a newer one
        try { tx.abort(); } catch {}
      }, quietMs);
    };
    const done = value => { clearTimeout(timer); resolve(value); };
    const fail = err => { clearTimeout(timer); reject(err); };
    tx.onerror = e => fail(e.target.error);
    tx.onabort = () => fail(tx.error ?? new DOMException('The save was cancelled', 'AbortError'));
    alive();
    try { work(tx.objectStore(name), done, alive, fail); } catch (err) { fail(err); }
  });
}

async function run(name, mode, work) {
  for (let i = 0; ; i++) {
    let db;
    try {
      db = await openDB();
      return await attempt(db, name, mode, work, QUIET_MS[i]);
    } catch (err) {
      if (i || !(err?.name === 'StorageTimeout' || LOST.includes(err?.name))) throw err;
      console.warn('[db] trying again on a new connection:', name, err.name);
      if (db) dropDB(db);
    }
  }
}

// ── Generic helpers ──────────────────────────────────────────────
const collect = (makeReq, keep = () => true) => (store, done, alive) => {
  const results = [];
  makeReq(store).onsuccess = e => {
    const cursor = e.target.result;
    if (!cursor) { done(results); return; }
    alive();
    if (keep(cursor.value)) results.push(cursor.value);
    cursor.continue();
  };
};

function idbGet(store, key) {
  return run(store, 'readonly', (s, done) => { s.get(key).onsuccess = e => done(e.target.result ?? null); });
}

function idbPut(store, record) {
  return run(store, 'readwrite', (s, done) => { s.put(record).onsuccess = () => done(); });
}

function idbDelete(store, key) {
  return run(store, 'readwrite', (s, done) => { s.delete(key).onsuccess = () => done(); });
}

function idbGetAll(store) {
  return run(store, 'readonly', collect(s => s.openCursor()));
}

function idbGetByIndex(store, indexName, value) {
  return run(store, 'readonly', collect(s => s.index(indexName).openCursor(IDBKeyRange.only(value))));
}

// Clear an entire store (used by backup restore)
function idbClearStore(store) {
  return run(store, 'readwrite', (s, done) => { s.clear().onsuccess = () => done(); });
}

// Bulk-put many records into a store in a single transaction
function idbPutMany(store, records) {
  if (!records.length) return Promise.resolve();
  return run(store, 'readwrite', (s, done, alive) => {
    records.forEach(r => { s.put(r).onsuccess = alive; });
    s.transaction.oncomplete = () => done();
  });
}

// ================================================================
// ACTIVE ROUNDS
// ================================================================

export async function idbSave(roundId, state, dirty = true) {
  await idbPut(STORE_ACTIVE, { roundId, state, dirty, savedAt: Date.now() });
}

// ── Sequence-guarded save (Stage 1 reliability) ──────────────────
// Writes only if seq >= the stored seq, preventing older async saves
// from overwriting newer data.  Returns true if the write happened,
// false if it was skipped because a newer record already exists.
export function idbSaveSeq(roundId, state, seq) {
  return run(STORE_ACTIVE, 'readwrite', (store, done) => {
    store.get(roundId).onsuccess = e => {
      const existing = e.target.result;
      if (existing && typeof existing.seq === 'number' && existing.seq > seq) {
        // A newer save already won — skip this write silently
        done(false);
        return;
      }
      store.put({ roundId, state, dirty: true, savedAt: Date.now(), seq }).onsuccess = () => done(true);
    };
  });
}

export function idbLoad(roundId) {
  return idbGet(STORE_ACTIVE, roundId);
}

export async function idbMarkClean(roundId) {
  const rec = await idbLoad(roundId);
  if (rec) await idbPut(STORE_ACTIVE, { ...rec, dirty: false });
}

export function idbClear(roundId) {
  return idbDelete(STORE_ACTIVE, roundId);
}

export function idbGetDirty() {
  return run(STORE_ACTIVE, 'readonly', collect(s => s.openCursor(), rec => rec.dirty));
}

// ================================================================
// PLAYERS store
// ================================================================

export const players = {
  get:    id      => idbGet(STORE_PLAYERS, id),
  getAll: ()      => idbGetAll(STORE_PLAYERS),
  put:    record  => idbPut(STORE_PLAYERS, record),
  delete: id      => idbDelete(STORE_PLAYERS, id),
  clear:  ()      => idbClearStore(STORE_PLAYERS),
  putMany: records => idbPutMany(STORE_PLAYERS, records),
};

// ================================================================
// COURSES store
// ================================================================

export const courses = {
  get:    id      => idbGet(STORE_COURSES, id),
  getAll: ()      => idbGetAll(STORE_COURSES),
  put:    record  => idbPut(STORE_COURSES, record),
  delete: id      => idbDelete(STORE_COURSES, id),
  clear:  ()      => idbClearStore(STORE_COURSES),
  putMany: records => idbPutMany(STORE_COURSES, records),
  getDefaults: () => idbGetByIndex(STORE_COURSES, 'isDefault', true),
};

// ================================================================
// ROUNDS store
// ================================================================

export const rounds = {
  get:    id      => idbGet(STORE_ROUNDS, id),
  getAll: ()      => idbGetAll(STORE_ROUNDS),
  put:    record  => idbPut(STORE_ROUNDS, record),
  delete: id      => idbDelete(STORE_ROUNDS, id),
  clear:  ()      => idbClearStore(STORE_ROUNDS),
  putMany: records => idbPutMany(STORE_ROUNDS, records),
  getByStatus: status => idbGetByIndex(STORE_ROUNDS, 'status', status),

  // Atomic get-then-put in a single readwrite transaction.  Avoids iOS Safari
  // IDB hangs caused by opening two separate transactions with an await between them.
  getAndPut: (id, updateFn) =>
    run(STORE_ROUNDS, 'readwrite', (store, done, _alive, fail) => {
      store.get(id).onsuccess = e => {
        const existing = e.target.result;
        if (!existing) { fail(new Error('Round not found: ' + id)); return; }
        let updated;
        try { updated = updateFn(existing); } catch (err) { fail(err); return; }
        store.put(updated).onsuccess = () => done();
      };
    }),
};

// ================================================================
// SETTINGS store
// ================================================================

export const settings = {
  get:    key    => idbGet(STORE_SETTINGS, key).then(r => r?.value ?? null),
  set:    (key, value) => idbPut(STORE_SETTINGS, { key, value }),
  delete: key    => idbDelete(STORE_SETTINGS, key),
  getAll: ()     => idbGetAll(STORE_SETTINGS),
  clear:  ()     => idbClearStore(STORE_SETTINGS),
  putMany: records => idbPutMany(STORE_SETTINGS, records),
};

// ================================================================
// COMPETITIONS store
// ================================================================

export const competitions = {
  get:    id      => idbGet(STORE_COMPETITIONS, id),
  getAll: ()      => idbGetAll(STORE_COMPETITIONS),
  put:    record  => idbPut(STORE_COMPETITIONS, record),
  delete: id      => idbDelete(STORE_COMPETITIONS, id),
  clear:  ()      => idbClearStore(STORE_COMPETITIONS),
  putMany: records => idbPutMany(STORE_COMPETITIONS, records),
  getByCompetitionId: competitionId =>
    idbGetByIndex(STORE_COMPETITIONS, 'competitionId', competitionId),
};

// ================================================================
// TOURNAMENTS store  (v5)
// ================================================================

export const tournaments = {
  get:         code    => idbGet(STORE_TOURNAMENTS, code),
  getAll:      ()      => idbGetAll(STORE_TOURNAMENTS),
  put:         record  => idbPut(STORE_TOURNAMENTS, record),
  delete:      code    => idbDelete(STORE_TOURNAMENTS, code),
  clear:       ()      => idbClearStore(STORE_TOURNAMENTS),
  putMany:     records => idbPutMany(STORE_TOURNAMENTS, records),
  getByStatus: status  => idbGetByIndex(STORE_TOURNAMENTS, 'status', status),
};
