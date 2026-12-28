// ================================================================
// LEADERBOARD — js/cloud.js
// Client for the Phase 1 Cloudflare API (D1-backed, under /api/* on
// the existing sync Worker): device identity, friend invite codes and
// cloud friendships.
//
// Local-first: nothing here blocks scoring or local play. Every call
// can fail (offline, Worker not yet set up) and callers treat failure
// as "connect to complete this".
//
// The device token is stored only in localStorage on this device.
// It is never put in a URL, QR code, log line or backup file.
// ================================================================

export const CLOUD_API = 'https://leaderboardsync.sw-77d.workers.dev/api';
export const APP_ORIGIN = 'https://ldrbd.app';
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const IDENTITY_KEY = 'lb-cloud-identity';   // { playerId, deviceId, deviceToken, displayName, handicapIndex, createdAt }
const PENDING_KEY  = 'lb-pending-invite';   // { type, code, at }
const PENDING_TTL  = 7 * 24 * 3600 * 1000;

export class CloudError extends Error {
  constructor(code, message, status = 0) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

// ── Identity storage ─────────────────────────────────────────────
export function cloudIdentity() {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    const v = raw ? JSON.parse(raw) : null;
    return v?.playerId && v?.deviceToken ? v : null;
  } catch { return null; }
}

function saveIdentity(v) {
  try { localStorage.setItem(IDENTITY_KEY, JSON.stringify(v)); } catch {}
}

export function forgetCloudIdentity() {
  try { localStorage.removeItem(IDENTITY_KEY); } catch {}
}

// ── Fetch wrapper ────────────────────────────────────────────────
async function cloudFetch(path, { method = 'GET', body = null, auth = true, timeoutMs = 10000,
                                  rawBody = null, headers: extraHeaders = null, rawResponse = false } = {}) {
  const headers = { ...(extraHeaders ?? {}) };
  if (body) headers['Content-Type'] = 'application/json';
  if (rawBody) headers['Content-Type'] = 'application/octet-stream';
  const id = cloudIdentity();
  if (auth && id) headers.Authorization = 'Bearer ' + id.deviceToken;
  if (auth === 'required' && !id) throw new CloudError('no_identity', 'This device is not set up for cloud features yet.');

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(CLOUD_API + path, {
      method, headers, body: rawBody ?? (body ? JSON.stringify(body) : undefined),
      signal: ctrl?.signal, cache: 'no-store', referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new CloudError('offline', "Couldn't connect. Check your signal and try again.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (rawResponse && res.ok) return res;
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) {
    const e = j?.error ?? {};
    // Token no longer accepted (device revoked). Keep the identity so its backup isn't
    // orphaned by a silently created new player; the app offers recovery instead.
    if (res.status === 401 && auth && id) {
      if (e.reason === 'unknown_device') {
        // The cloud has never seen this token (for example after the database moved). Nothing can
        // be orphaned, so drop it: the app links this phone again and uploads its data as a new backup.
        forgetCloudIdentity();
        try { localStorage.removeItem('lb-cloud-backup'); localStorage.removeItem('lb-cloud-recovery'); } catch {}
        try { window.dispatchEvent(new CustomEvent('lb-cloud-relink')); } catch {}
      } else {
        saveIdentity({ ...id, rejectedAt: new Date().toISOString() });
      }
    }
    const err = new CloudError(e.code || `http_${res.status}`, e.message || `Request failed (${res.status})`, res.status);
    if (e.current !== undefined) err.current = e.current;
    if (e.reason) err.reason = e.reason;
    if (e.canMove) err.canMove = true;
    throw err;
  }
  if (id?.rejectedAt && auth) { const { rejectedAt, ...rest } = id; saveIdentity(rest); }
  return j.data;
}

/** Replace this device's identity, e.g. after redeeming a recovery code. */
export function adoptCloudIdentity({ player, deviceId, deviceToken }) {
  saveIdentity({
    playerId: player.id, deviceId, deviceToken,
    displayName: player.displayName, handicapIndex: player.handicapIndex ?? null,
    createdAt: new Date().toISOString(), recovered: true,
  });
  return cloudIdentity();
}

function deviceLabel() {
  const ua = navigator.userAgent || '';
  if (/iPad/.test(ua)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Browser';
}

// ── Identity ─────────────────────────────────────────────────────
let _ensuring = null;

/**
 * Make sure this device has a cloud player identity. Creates one on
 * first use (name + handicap only). Returns the identity, or null if
 * there is no name yet or the cloud can't be reached right now.
 */
export function ensureCloudIdentity({ displayName, handicapIndex = null, legacyAlias = null } = {}) {
  const existing = cloudIdentity();
  if (existing) return Promise.resolve(existing);
  const name = (displayName ?? '').trim();
  if (!name) return Promise.resolve(null);
  if (_ensuring) return _ensuring;
  _ensuring = (async () => {
    try {
      const d = await cloudFetch('/players', {
        method: 'POST', auth: false,
        body: { displayName: name, handicapIndex: handicapIndex ?? null, deviceLabel: deviceLabel(), legacyAlias },
      });
      const v = {
        playerId: d.player.id,
        deviceId: d.deviceId,
        deviceToken: d.deviceToken,
        displayName: d.player.displayName,
        handicapIndex: d.player.handicapIndex,
        createdAt: new Date().toISOString(),
      };
      saveIdentity(v);
      return v;
    } catch (e) {
      console.warn('[cloud] identity not created yet:', e.code);
      return null;
    }
  })().finally(() => { _ensuring = null; });
  return _ensuring;
}

/** Push name/handicap to the cloud if they differ from what we last sent. Never throws. */
export async function syncCloudProfile({ displayName, handicapIndex = null }) {
  const id = cloudIdentity();
  if (!id) return;
  const name = (displayName ?? '').trim();
  const patch = {};
  if (name && name !== id.displayName) patch.displayName = name;
  if ((handicapIndex ?? null) !== (id.handicapIndex ?? null)) patch.handicapIndex = handicapIndex ?? null;
  if (!Object.keys(patch).length) return;
  try {
    const d = await cloudFetch('/me', { method: 'PATCH', body: patch, auth: 'required' });
    saveIdentity({ ...id, displayName: d.player.displayName, handicapIndex: d.player.handicapIndex });
  } catch (e) {
    console.warn('[cloud] profile sync failed:', e.code);
  }
}

// ── Invites ──────────────────────────────────────────────────────

/** Uppercase, strip spaces and hyphens. Returns the 6-char code or null. */
export function normaliseInviteCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[\s\-]/g, '');
  if (c.length !== 6) return null;
  for (const ch of c) if (!INVITE_ALPHABET.includes(ch)) return null;
  return c;
}

export function createFriendInvite({ fresh = false } = {}) {
  return cloudFetch('/invites/friend', { method: 'POST', body: fresh ? { fresh: true } : {}, auth: 'required' });
}

export function resolveInvite(code) {
  return cloudFetch('/invites/' + encodeURIComponent(code));
}

export function acceptFriendInvite(code) {
  return cloudFetch(`/invites/${encodeURIComponent(code)}/accept`, { method: 'POST', auth: 'required' });
}

export function listCloudFriends() {
  return cloudFetch('/friends', { auth: 'required' }).then(d => d.friends ?? []);
}

export function removeCloudFriend(playerId) {
  return cloudFetch('/friends/' + encodeURIComponent(playerId), { method: 'DELETE', auth: 'required' });
}

// ── Pending invite (survives profile creation and reloads) ───────

/**
 * Read an invite from the current URL: /f/CODE (if served directly)
 * or ?f=CODE (what Vercel and the service worker redirect /f/CODE to).
 */
export function inviteFromLocation(loc = window.location) {
  const m = loc.pathname.match(/^\/(f)\/([A-Za-z0-9\-]{6,8})\/?$/);
  if (m) return { type: 'friend', code: normaliseInviteCode(m[2]) };
  const p = new URLSearchParams(loc.search);
  if (p.has('f')) return { type: 'friend', code: normaliseInviteCode(p.get('f')) };
  return null;
}

export function setPendingInvite(inv) {
  if (!inv?.code) return;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ at: Date.now(), ...inv })); } catch {}
}

/** The invite waiting for an answer. It stays until clearPendingInvite(), so closing the app doesn't lose it. */
export function peekPendingInvite() {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
    return v?.code && Date.now() - (v.at ?? 0) <= PENDING_TTL ? v : null;
  } catch { return null; }
}

/** Answered, or no use any more. With a code, only that invite is cleared. */
export function clearPendingInvite(code = null) {
  if (code && peekPendingInvite()?.code !== code) return;
  try { localStorage.removeItem(PENDING_KEY); } catch {}
}

// ── Cloud backup (Phase 2) ───────────────────────────────────────

export function getCloudMe() {
  return cloudFetch('/me', { auth: 'required' });
}

/** Ask for a course to be added to the library. Works with or without a cloud identity. */
export function requestCourse(request) {
  return cloudFetch('/course-requests', { method: 'POST', body: request });
}

// Provisional courses this player asked for: seen only by them until validated
export const myCourses    = () => cloudFetch('/my-courses', { auth: 'required' });
export const checkCourse  = (id, version) => cloudFetch(`/my-courses/${encodeURIComponent(id)}/check`, { method: 'POST', auth: 'required', body: { version } });
export const reportCourse = (id, report) => cloudFetch(`/my-courses/${encodeURIComponent(id)}/report`, { method: 'POST', auth: 'required', body: report, timeoutMs: 45000 });

export function getBackupMeta() {
  return cloudFetch('/me/backup', { auth: 'required' });
}

/**
 * Upload backup bytes. Throws CloudError; code 'backup_conflict' carries
 * err.current (the newer cloud backup's details).
 */
export function putBackup({ bytes, encoding, checksum, baseRevision, backupId, schemaVersion, appVersion, dataBytes, force = false }) {
  return cloudFetch('/me/backup', {
    method: 'PUT', auth: 'required', rawBody: bytes, timeoutMs: 60000,
    headers: {
      'X-Backup-Id': backupId,
      'X-Base-Revision': String(baseRevision ?? 0),
      'X-Schema-Version': String(schemaVersion),
      'X-App-Version': String(appVersion ?? ''),
      'X-Checksum-Sha256': checksum,
      'X-Backup-Encoding': encoding,
      'X-Data-Bytes': String(dataBytes ?? ''),
      ...(force ? { 'X-Force': '1' } : {}),
    },
  });
}

/** Download the current cloud backup. Returns { bytes, encoding, checksum, revision, backupId, createdAt }. */
export async function downloadBackup() {
  const res = await cloudFetch('/me/backup/download', { auth: 'required', rawResponse: true, timeoutMs: 60000 });
  const bytes = new Uint8Array(await res.arrayBuffer());
  return {
    bytes,
    encoding: res.headers.get('X-Backup-Encoding') || 'identity',
    checksum: res.headers.get('X-Checksum-Sha256') || '',
    revision: Number(res.headers.get('X-Backup-Revision') || 0),
    backupId: res.headers.get('X-Backup-Id') || '',
    createdAt: res.headers.get('X-Created-At') || '',
    schemaVersion: Number(res.headers.get('X-Schema-Version') || 0),
  };
}

export function deleteCloudBackup() {
  return cloudFetch('/me/backup', { method: 'DELETE', auth: 'required' });
}

export function createRecoveryCode() {
  return cloudFetch('/recovery/code/create', { method: 'POST', auth: 'required' });
}

/** Prove identity on a new device. Saves the new device identity; returns { player, recoveryCode }. */
export async function redeemRecoveryCode(code) {
  const d = await cloudFetch('/recovery/code/redeem', { method: 'POST', auth: false, body: { code, deviceLabel: deviceLabel() } });
  adoptCloudIdentity(d);
  return d;
}

// ── Recovery and privacy (Phase 3) ───────────────────────────────

export function cloudHealth() {
  return cloudFetch('/health', { auth: false, timeoutMs: 6000 });
}

export function revokeCloudDevice(deviceId) {
  return cloudFetch('/me/devices/' + encodeURIComponent(deviceId), { method: 'DELETE', auth: 'required' });
}

export function addRecoveryEmail(email, { move = false } = {}) {
  return cloudFetch('/me/recovery-email', { method: 'POST', auth: 'required', body: { email, ...(move ? { move } : {}) } });
}

export function removeRecoveryEmail() {
  return cloudFetch('/me/recovery-email', { method: 'DELETE', auth: 'required' });
}

/** What a confirmation link is for: { hint, playerId, displayName, move? }. Doesn't use the link up. */
export function checkRecoveryEmailLink(token) {
  return cloudFetch('/recovery-email/check', { method: 'POST', auth: false, body: { token } });
}

/** Confirm a recovery email. Only the Confirm button calls this. Works in any browser: the token is the proof,
 *  and the email goes to the player who asked for the link, not to this device's profile. */
export function verifyRecoveryEmail(token, { move = false } = {}) {
  return cloudFetch('/recovery-email/verify', { method: 'POST', auth: false, body: { token, ...(move ? { move } : {}) } });
}

/** Ask for a sign-in code by email. The answer is the same whether or not the address is set up. */
export function startEmailRecovery(email) {
  return cloudFetch('/recovery/email/start', { method: 'POST', auth: false, body: { email } });
}

export async function redeemEmailRecovery(code) {
  const d = await cloudFetch('/recovery/email/redeem', { method: 'POST', auth: false, body: { code, deviceLabel: deviceLabel() } });
  adoptCloudIdentity(d);
  return d;
}

/** Old phone: a 10-minute single-use move code for a new phone. Contains no token or data. */
export function createTransferCode() {
  return cloudFetch('/me/transfer', { method: 'POST', auth: 'required' });
}

export async function redeemTransferCode(code) {
  const d = await cloudFetch('/transfer/redeem', { method: 'POST', auth: false, body: { code, deviceLabel: deviceLabel() } });
  adoptCloudIdentity(d);
  return d;
}

export function exportCloudAccount() {
  return cloudFetch('/me/export', { auth: 'required' });
}

export async function deleteCloudAccount() {
  const d = await cloudFetch('/me', { method: 'DELETE', auth: 'required', body: { confirm: 'DELETE' } });
  forgetCloudIdentity();
  return d;
}

/**
 * Read a one-time code from the link (#recover=, #move=, #verify-email=, or the
 * same as ?query) and remove it from the address bar and history straight away.
 * Links use the # form so the code never reaches a web server's logs.
 */
export function takeRecoveryParams(loc = window.location) {
  const q = new URLSearchParams(loc.search);
  const h = new URLSearchParams(loc.hash.replace(/^#/, ''));
  const out = {};
  for (const [k, name] of [['recover', 'recover'], ['move', 'move'], ['verify-email', 'verifyEmail']]) {
    for (const p of [h, q]) if (p.has(k)) { out[name] = out[name] ?? p.get(k); p.delete(k); }
  }
  if (Object.keys(out).length) {
    try {
      const qs = q.toString(), hs = h.toString();
      history.replaceState(history.state, '', loc.pathname + (qs ? '?' + qs : '') + (hs ? '#' + hs : ''));
    } catch {}
  }
  return out;
}
