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
// The version-1 active_rounds store and all its functions are
// UNCHANGED so the existing live-scoring path keeps working.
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
let _db = null;
// Tracks whether a re-open is already in flight to avoid parallel attempts.
let _dbOpening = null;

function openDB() {
  // Reuse cached connection only if it is still healthy.
  // On iOS/Safari the connection can be killed externally (another tab opens,
  // the page goes to background, or the browser decides to evict the connection).
  // In that case _db exists but db.transaction() throws "database connection is
  // closing". Detect this by checking objectStoreNames — if the connection was
  // closed the DOMStringList is replaced with a frozen empty one.
  if (_db && _db.objectStoreNames.contains(STORE_SETTINGS)) return Promise.resolve(_db);
  if (_db) _db = null; // stale — force re-open

  if (_dbOpening) return _dbOpening;
  _dbOpening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = e => {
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
      _db = e.target.result;
      _dbOpening = null;
      // If another tab (or a SW upgrade) triggers a version change, close
      // gracefully so the new connection isn't blocked and _db is cleared
      // so the next operation here re-opens cleanly.
      _db.onversionchange = () => { _db.close(); _db = null; };
      // Also handle the case where the browser closes the connection without
      // a version change (iOS background eviction).
      _db.onclose = () => { _db = null; };
      resolve(_db);
    };
    req.onerror = e => { _dbOpening = null; reject(e.target.error); };
  });
  return _dbOpening;
}

// ── Generic helpers ──────────────────────────────────────────────
function idbGet(store, key) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key);
    req.onsuccess = e => resolve(e.target.result ?? null);
    req.onerror   = e => reject(e.target.error);
  }));
}

function idbPut(store, record) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).put(record);
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  }));
}

function idbDelete(store, key) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  }));
}

function idbGetAll(store) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const results = [];
    const req = db.transaction(store, 'readonly').objectStore(store).openCursor();
    req.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) { results.push(cursor.value); cursor.continue(); }
      else resolve(results);
    };
    req.onerror = e => reject(e.target.error);
  }));
}

function idbGetByIndex(store, indexName, value) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const results = [];
    const idx = db.transaction(store, 'readonly').objectStore(store).index(indexName);
    const req = idx.openCursor(IDBKeyRange.only(value));
    req.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) { results.push(cursor.value); cursor.continue(); }
      else resolve(results);
    };
    req.onerror = e => reject(e.target.error);
  }));
}

// Clear an entire store (used by backup restore)
function idbClearStore(store) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).clear();
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  }));
}

// Bulk-put many records into a store in a single transaction
function idbPutMany(store, records) {
  if (!records.length) return Promise.resolve();
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx  = db.transaction(store, 'readwrite');
    const obj = tx.objectStore(store);
    records.forEach(r => obj.put(r));
    tx.oncomplete = () => resolve();
    tx.onerror    = e => reject(e.target.error);
  }));
}

// ================================================================
// ACTIVE ROUNDS — original API, unchanged
// ================================================================

export async function idbSave(roundId, state, dirty = true) {
  const db   = await openDB();
  const rec  = { roundId, state, dirty, savedAt: Date.now() };
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_ACTIVE, 'readwrite');
    const req = tx.objectStore(STORE_ACTIVE).put(rec);
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  });
}

// ── Sequence-guarded save (Stage 1 reliability) ──────────────────
// Writes only if seq >= the stored seq, preventing older async saves
// from overwriting newer data.  Returns true if the write happened,
// false if it was skipped because a newer record already exists.
export async function idbSaveSeq(roundId, state, seq) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx      = db.transaction(STORE_ACTIVE, 'readwrite');
    const store   = tx.objectStore(STORE_ACTIVE);
    const getReq  = store.get(roundId);
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (existing && typeof existing.seq === 'number' && existing.seq > seq) {
        // A newer save already won — skip this write silently
        resolve(false);
        return;
      }
      const putReq = store.put({ roundId, state, dirty: true, savedAt: Date.now(), seq });
      putReq.onsuccess = () => resolve(true);
      putReq.onerror   = e => reject(e.target.error);
    };
    getReq.onerror = e => reject(e.target.error);
  });
}

export async function idbLoad(roundId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_ACTIVE, 'readonly');
    const req = tx.objectStore(STORE_ACTIVE).get(roundId);
    req.onsuccess = e => resolve(e.target.result ?? null);
    req.onerror   = e => reject(e.target.error);
  });
}

export async function idbMarkClean(roundId) {
  const db  = await openDB();
  const rec = await idbLoad(roundId);
  if (!rec) return;
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_ACTIVE, 'readwrite');
    const req = tx.objectStore(STORE_ACTIVE).put({ ...rec, dirty: false });
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  });
}

export async function idbClear(roundId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_ACTIVE, 'readwrite');
    const req = tx.objectStore(STORE_ACTIVE).delete(roundId);
    req.onsuccess = () => resolve();
    req.onerror   = e => reject(e.target.error);
  });
}

export async function idbGetDirty() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx      = db.transaction(STORE_ACTIVE, 'readonly');
    const results = [];
    const req     = tx.objectStore(STORE_ACTIVE).openCursor();
    req.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) {
        if (cursor.value.dirty) results.push(cursor.value);
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    req.onerror = e => reject(e.target.error);
  });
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

  // Atomic get-then-put in a single readwrite transaction using the shared
  // db connection.  Avoids iOS Safari IDB hangs caused by opening two
  // separate transactions (or two openDB() calls) with an await between them.
  getAndPut: (id, updateFn) =>
    openDB().then(db => new Promise((resolve, reject) => {
      const tx      = db.transaction(STORE_ROUNDS, 'readwrite');
      const store   = tx.objectStore(STORE_ROUNDS);
      const getReq  = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (!existing) { reject(new Error('Round not found: ' + id)); return; }
        let updated;
        try { updated = updateFn(existing); } catch (err) { reject(err); return; }
        const putReq = store.put(updated);
        putReq.onsuccess = () => resolve();
        putReq.onerror   = ev => reject(ev.target.error);
      };
      getReq.onerror = ev => reject(ev.target.error);
      tx.onerror     = ev => reject(ev.target.error);
    })),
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
