// ================================================================
// LEADERBOARD — js/cloud-backup.js
// Automatic backup of this device's local data to Leaderboard cloud
// (the Cloudflare Worker, /api/me/backup), plus verified restore.
//
// What is backed up: exactly what "Download backup file" exports —
// profile, players/friends, courses, rounds/history, competitions and
// settings — gzipped when the browser supports it. Never included:
// device tokens, recovery codes (they live in localStorage, not IDB).
//
// Local-first: local data is never deleted or changed by a backup.
// A restore replaces local data only after the download has been
// checked (checksum, format, schema) and a safety copy of the current
// local data has been saved on this device.
//
// app.js passes in exportBackup/importBackup so this module shares the
// app's single local.js instance.
// ================================================================

import { cloudIdentity, getBackupMeta, putBackup, downloadBackup } from './cloud.js?v=20261225d';

const STATE_KEY     = 'lb-cloud-backup';
const DEBOUNCE_MS   = 15 * 1000;       // wait after the last change
const MIN_GAP_MS    = 60 * 1000;       // at most one automatic upload a minute
const CHECK_MS      = 3 * 60 * 1000;   // look for unnoticed changes every 3 minutes
const RETRY_MS      = [60e3, 5 * 60e3, 15 * 60e3];
export const BACKUP_SCHEMA = 1;

let deps = null;            // { exportBackup, importBackup, appVersion, onChange }
let debounceTimer = null;
let retryTimer = null;
let running = null;
let started = false;
let retryCount = 0;
let stopped = false;         // logging out: nothing more may be uploaded or written from this page

// ── Persistent state ─────────────────────────────────────────────
// { status: 'ok'|'pending'|'offline'|'failed'|'conflict'|'signed_out'|'no_identity'|'uploading',
//   revision, backupId, lastSuccessAt, lastDataHash, dirtyAt, error, conflict }
export function backupState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) || '{}') || {}; } catch { return {}; }
}

function setState(patch) {
  if (stopped) return { ...backupState(), ...patch };
  const next = { ...backupState(), ...patch };
  try { localStorage.setItem(STATE_KEY, JSON.stringify(next)); } catch {}
  try { deps?.onChange?.(next); } catch {}
  return next;
}

// ── Helpers ──────────────────────────────────────────────────────
async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

/** Hash of the backed-up data, ignoring the export timestamp, to skip uploads when nothing changed. */
async function dataHash(json) {
  const o = JSON.parse(json);
  delete o.exportedAt; delete o.checksum;
  return sha256Hex(new TextEncoder().encode(JSON.stringify(o)));
}

async function gzip(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser is too old to open the cloud backup. Please update it and try again.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const isOnline = () => (typeof navigator === 'undefined' || navigator.onLine !== false);

// ── Status text (plain words, no technical terms) ────────────────
export function backupStatusText(st = backupState()) {
  const t = st.lastSuccessAt ? new Date(st.lastSuccessAt) : null;
  const when = t
    ? (t.toDateString() === new Date().toDateString()
        ? t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
          t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))
    : null;
  switch (st.status) {
    case 'ok':          return { tone: 'ok',   text: `Backed up to Leaderboard cloud · ${when}` };
    case 'uploading':   return { tone: 'busy', text: 'Backing up…' };
    case 'pending':     return { tone: 'busy', text: 'Waiting to back up' + (when ? ` · last ${when}` : '') };
    case 'offline':     return { tone: 'warn', text: 'Backup pending: will upload when you’re online' + (when ? ` · last ${when}` : '') };
    case 'failed':      return { tone: 'bad',  text: 'Backup failed. Tap Back up now to retry' + (when ? ` · last ${when}` : '') };
    case 'conflict':    return { tone: 'bad',  text: 'Backup paused: another device has a newer backup' };
    case 'signed_out':  return { tone: 'bad',  text: 'This phone is signed out of Leaderboard cloud' };
    case 'no_identity': return { tone: 'warn', text: 'Cloud backup starts once you’re online' };
    default:            return { tone: 'busy', text: when ? `Backed up to Leaderboard cloud · ${when}` : 'Not backed up yet' };
  }
}

// ── Upload ───────────────────────────────────────────────────────
/**
 * Back up now. manual = the player tapped (skips the once-a-minute limit
 * and the "nothing changed" check). force = overwrite a newer cloud
 * backup after the player chose "Keep this phone's version".
 * Returns the new state.
 */
export function backupNow({ manual = false, force = false } = {}) {
  if (running) return running;
  running = (async () => {
    clearTimeout(debounceTimer); debounceTimer = null;
    const st = backupState();
    if (!deps || stopped) return st;
    if (!cloudIdentity()) return setState({ status: 'no_identity' });
    if (cloudIdentity()?.rejectedAt) return setState({ status: 'signed_out' });
    if (st.status === 'conflict' && !force) return st;     // waits for the player's choice
    if (!isOnline()) return setState({ status: 'offline', dirtyAt: st.dirtyAt ?? new Date().toISOString() });
    if (!manual && !force && st.lastAttemptAt && Date.now() - Date.parse(st.lastAttemptAt) < MIN_GAP_MS) {
      scheduleBackup(MIN_GAP_MS - (Date.now() - Date.parse(st.lastAttemptAt)) + 500);
      return st;
    }

    const json = await deps.exportBackup();
    const hash = await dataHash(json);
    if (!manual && !force && hash === st.lastDataHash && st.revision) {
      return setState({ status: 'ok', dirtyAt: null, error: null });
    }

    setState({ status: 'uploading', lastAttemptAt: new Date().toISOString() });
    const raw = new TextEncoder().encode(json);
    const gz = await gzip(raw);
    const bytes = gz ?? raw;
    const encoding = gz ? 'gzip' : 'identity';
    try {
      const d = await putBackup({
        bytes, encoding,
        checksum: await sha256Hex(bytes),
        baseRevision: force ? (st.conflict?.revision ?? st.revision ?? 0) : (st.revision ?? 0),
        backupId: crypto.randomUUID(),
        schemaVersion: BACKUP_SCHEMA,
        appVersion: deps.appVersion,
        dataBytes: raw.byteLength,
        force,
      });
      retryCount = 0;
      return setState({
        status: 'ok', revision: d.backup.revision, backupId: d.backup.backupId,
        lastSuccessAt: d.backup.createdAt, lastDataHash: hash, dirtyAt: null, error: null, conflict: null,
        sizeBytes: d.backup.sizeBytes,
      });
    } catch (e) {
      if (e.code === 'backup_conflict') return setState({ status: 'conflict', conflict: e.current ?? null, error: null });
      if (e.code === 'unauthorised') {
        if (cloudIdentity()) return setState({ status: 'signed_out', error: e.message });
        clearBackupState();                       // unknown device: the app links again and re-uploads
        return setState({ status: 'no_identity' });
      }
      if (e.code === 'offline')         { scheduleRetry(); return setState({ status: 'offline', error: null, dirtyAt: st.dirtyAt ?? new Date().toISOString() }); }
      scheduleRetry();
      return setState({ status: 'failed', error: e.message || String(e) });
    }
  })().finally(() => { running = null; });
  return running;
}

function scheduleBackup(ms = DEBOUNCE_MS) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { backupNow().catch(() => {}); }, ms);
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const ms = RETRY_MS[Math.min(retryCount, RETRY_MS.length - 1)];
  retryCount++;
  retryTimer = setTimeout(() => { backupNow().catch(() => {}); }, ms);
}

/**
 * After recovering an identity on this phone: hold automatic uploads until the
 * player either restores the cloud backup or chooses to keep this phone's data,
 * so a new phone's empty data can never overwrite their cloud backup.
 */
export function holdForRestore(info) {
  if (info) setState({ status: 'conflict', conflict: info, revision: info.revision, lastDataHash: null, dirtyAt: null });
  else setState({ status: 'pending', revision: 0, conflict: null, lastDataHash: null });
}

/** After "Decide later": keep the conflict but stop nagging this session. */
export function clearBackupState() {
  try { localStorage.removeItem(STATE_KEY); } catch {}
}

/** Call after any material local change (round saved, profile, friends, courses, settings). */
export function backupSoon() {
  const st = backupState();
  if (st.status === 'conflict') return;
  setState({ status: isOnline() ? 'pending' : 'offline', dirtyAt: st.dirtyAt ?? new Date().toISOString() });
  scheduleBackup();
}

/** Logging out: stop all uploads and state writes until the page reloads. resumeCloudBackup undoes it if logging out fails. */
export function stopCloudBackup() {
  stopped = true;
  clearTimeout(debounceTimer); clearTimeout(retryTimer);
}
export function resumeCloudBackup() { stopped = false; }

/** Give this module the app's export/import functions (needed for restore too). */
export function configureCloudBackup(d) {
  deps = { ...(deps ?? {}), ...d };
}

/** Wire automatic backup. Safe to call more than once. */
export function startCloudBackup(d) {
  if (d) configureCloudBackup(d);
  if (started) { backupNow().catch(() => {}); return; }
  started = true;
  window.addEventListener('online', () => {
    const st = backupState();
    if (st.status === 'offline' || st.status === 'failed' || st.status === 'pending') {
      setState({ status: 'pending' });
      retryCount = 0;
      backupNow().catch(() => {});
    }
  });
  window.addEventListener('offline', () => {
    const st = backupState();
    if (st.status === 'pending' || st.status === 'uploading') setState({ status: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    // Leaving the app: back up anything waiting (or any change we weren't told about).
    if (document.visibilityState === 'hidden') backupNow().catch(() => {});
  });
  setInterval(() => { if (document.visibilityState !== 'hidden') backupNow().catch(() => {}); }, CHECK_MS);
  backupNow().catch(() => {});
}

// ── Restore ──────────────────────────────────────────────────────
/** Details of the current cloud backup, or null if there isn't one. */
export async function cloudBackupInfo() {
  const d = await getBackupMeta();
  return d.backup;
}

/**
 * Download and check the current cloud backup without changing anything.
 * Returns { json, info, counts } or throws with a plain-language message.
 */
export async function fetchVerifiedCloudBackup() {
  const dl = await downloadBackup();
  if ((await sha256Hex(dl.bytes)) !== dl.checksum) {
    throw new Error('The cloud backup did not download correctly. Nothing was changed. Please try again.');
  }
  const raw = dl.encoding === 'gzip' ? await gunzip(dl.bytes) : dl.bytes;
  const json = new TextDecoder().decode(raw);
  let o;
  try { o = JSON.parse(json); } catch { throw new Error('The cloud backup could not be read. Nothing was changed.'); }
  if (!o || typeof o !== 'object' || !o.schema || o.schema > BACKUP_SCHEMA || !Array.isArray(o.players ?? [])) {
    throw new Error('This cloud backup was made by a newer version of Leaderboard. Update the app and try again.');
  }
  // Inner checksum written by exportBackup (the same check a backup file gets).
  if (o.checksum) {
    const { checksum, ...rest } = o;
    const inner = await sha256Hex(new TextEncoder().encode(JSON.stringify(rest)));
    if (inner !== checksum) throw new Error('The cloud backup failed its check. Nothing was changed.');
  }
  return {
    json,
    info: { revision: dl.revision, backupId: dl.backupId, createdAt: dl.createdAt },
    counts: {
      players: o.players?.length ?? 0, courses: o.courses?.length ?? 0,
      rounds: o.rounds?.length ?? 0, competitions: o.competitions?.length ?? 0,
      owner: o.owner ? `${o.owner.first_name ?? o.owner.firstName ?? ''} ${o.owner.last_name ?? o.owner.lastName ?? ''}`.trim() : '',
    },
  };
}

// Safety copy of local data, kept on this device in its own small database.
function safetyDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('lb-safety', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('copies');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSafetyCopy(json) {
  const db = await safetyDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('copies', 'readwrite');
    tx.objectStore('copies').put({ at: new Date().toISOString(), json }, 'before-restore');
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getSafetyCopy() {
  const db = await safetyDb();
  const v = await new Promise((resolve, reject) => {
    const req = db.transaction('copies').objectStore('copies').get('before-restore');
    req.onsuccess = () => resolve(req.result ?? null); req.onerror = () => reject(req.error);
  });
  db.close();
  return v;
}

/**
 * Replace local data with a backup already checked by fetchVerifiedCloudBackup.
 * Saves a safety copy first; if importing fails, local data is put back.
 */
export async function applyCloudRestore({ json, info }) {
  const before = await deps.exportBackup();
  await saveSafetyCopy(before);
  try {
    await deps.importBackup(json);
  } catch (e) {
    // importBackup refuses before touching anything when rounds are unfinished;
    // for any other failure, put the safety copy back.
    if (!/unfinished round/i.test(e?.message ?? '')) await deps.importBackup(before).catch(() => {});
    throw e;
  }
  setState({
    status: 'ok', revision: info.revision, backupId: info.backupId, lastSuccessAt: info.createdAt,
    lastDataHash: await dataHash(json), dirtyAt: null, error: null, conflict: null,
  });
}
