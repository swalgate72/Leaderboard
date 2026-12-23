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
async function cloudFetch(path, { method = 'GET', body = null, auth = true, timeoutMs = 10000 } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const id = cloudIdentity();
  if (auth && id) headers.Authorization = 'Bearer ' + id.deviceToken;
  if (auth === 'required' && !id) throw new CloudError('no_identity', 'This device is not set up for cloud features yet.');

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(CLOUD_API + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
      signal: ctrl?.signal, cache: 'no-store', referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new CloudError('offline', "Couldn't connect. Check your signal and try again.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) {
    const e = j?.error ?? {};
    // Token no longer valid (device revoked): drop it so a fresh identity can be made.
    if (res.status === 401 && auth && id) forgetCloudIdentity();
    throw new CloudError(e.code || `http_${res.status}`, e.message || `Request failed (${res.status})`, res.status);
  }
  return j.data;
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
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ ...inv, at: Date.now() })); } catch {}
}

export function takePendingInvite() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (!v?.code || Date.now() - (v.at ?? 0) > PENDING_TTL) return null;
    return v;
  } catch { return null; }
}

export function peekPendingInvite() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch { return null; }
}
