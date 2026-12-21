// ================================================================
// LEADERBOARD — cloudflare-worker.js
// Deploy this as the Cloudflare Worker at:
//   https://leaderboardsync.sw-77d.workers.dev
//
// KV Namespaces required:
//   Binding name: COURSE_LIBRARY  — approved / pending courses
//   Binding name: GAMES           — game codes, scores, tournaments
//   Binding name: PLAYER_PROFILES — permanent player profiles (no TTL)
//   Binding name: FRIEND_CODES    — short-lived 5-digit swap codes (TTL)
//   Add in Cloudflare dashboard → Workers → leaderboardsync → Settings → Variables → KV Namespace Bindings
//
// All existing game-code routes are preserved unchanged.
// New routes added in Stage 7 (courses):
//   GET  /courses              — list approved courses (paginated)
//   GET  /courses/:id          — get single course by sharedId
//   POST /courses/submit       — submit a course to the pending queue
//   GET  /admin/courses/pending — list pending courses (admin only)
//   POST /admin/courses/approve/:id — approve a pending course
//   PUT  /admin/courses/:id    — edit an approved course
//
// New routes added in Stage 9 (player profiles):
//   POST /player               — create profile → { id, alias, name, handicapIndex }
//   GET  /player/:id           — fetch profile by UUID
//   GET  /player/alias/:alias  — reverse-lookup by alias
//   PUT  /player/:id           — update profile (body must include id matching path)
//   GET  /players?ids=a,b,c    — batch fetch up to 50 profiles
//   POST /friend-code          — generate 5-digit swap code (10-min TTL)
//   POST /friend-swap          — { myId, theirCode } → resolve both profiles
//
// New routes added in Phase 1 of the Cloudflare spec (D1, under /api/*):
//   D1 binding required: DB  (database "leaderboard",
//   schema in cloudflare/migrations/0001_identity_invites.sql)
//   POST   /api/players                — create player + device token (returned once)
//   GET    /api/me                     — current player + devices        (Bearer token)
//   PATCH  /api/me                     — update name / handicap          (Bearer token)
//   POST   /api/invites/friend         — create/reuse 6-char friend code (Bearer token)
//   GET    /api/invites/:code          — resolve code for confirm screen (token optional)
//   POST   /api/invites/:code/accept   — accept friend invite, idempotent (Bearer token)
//   POST   /api/invites/:code/revoke   — owner revokes an invite         (Bearer token)
//   GET    /api/friends                — list cloud friends              (Bearer token)
//   DELETE /api/friends/:playerId      — remove a friendship             (Bearer token)
//
// Admin routes require the header: X-Admin-Key: <ADMIN_SECRET env var>
// ================================================================

// ── CORS headers ─────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Organiser-Secret',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

function err(msg, status = 400) {
  return json({ error: msg }, status);
}

// ── Generate a permanent short course ID ─────────────────────────
// Format: c_XXXXXXXX  (8 lowercase alphanumeric chars)
function genCourseId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o/1/i/l ambiguity
  let id = 'c_';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  for (const b of arr) id += chars[b % chars.length];
  return id;
}

// ── Admin auth ───────────────────────────────────────────────────
function isAdmin(request, env) {
  return request.headers.get('X-Admin-Key') === env.ADMIN_SECRET;
}

// ── Organiser auth ───────────────────────────────────────────────
// The organiser's device sends X-Organiser-Secret (the raw 16-char secret).
// We SHA-256 it and compare against the hash stored in the tournament record.
async function isOrganiser(request, tournRecord) {
  const secret = request.headers.get('X-Organiser-Secret');
  if (!secret || !tournRecord?.organiserHash) return false;
  const encoded = new TextEncoder().encode(secret);
  const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
  const hashHex = Array.from(new Uint8Array(hashBuf))
    .map(b => b.toString(16).padStart(2, '0')).join('');
  return hashHex === tournRecord.organiserHash;
}

// ── Generate a tournament player ID ──────────────────────────────
// Format: P-XXXXXXXX  (8 lowercase alphanumeric chars)
function genPlayerId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr   = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return 'P-' + Array.from(arr, b => chars[b % chars.length]).join('');
}

// ── Tournament TTL helpers ────────────────────────────────────────
// Map duration label → seconds; add 30-day grace period after expiry.
const DURATION_MAP = {
  '1w':  7   * 24 * 3600,
  '1m':  30  * 24 * 3600,
  '3m':  90  * 24 * 3600,
  '6m':  180 * 24 * 3600,
  '12m': 365 * 24 * 3600,
};
const GRACE_SECS = 30 * 24 * 3600; // 30 days after expiry before KV purges

// ── Generate a random share code ─────────────────────────────────
// Format: N uppercase alphanumeric chars, no 0/O/1/I ambiguity
function makeCode(n) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr   = new Uint8Array(n);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => chars[b % chars.length]).join('');
}

// ── Generate a UUID v4 (used as profile write token) ─────────────
function genUUID() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}

// ── Generate a player alias ───────────────────────────────────────
// Format: WORD-NNNN  e.g. STEVE-4821
// Word is the first token of the supplied name, uppercased, max 12 chars.
function makeAlias(name) {
  const word = (name ?? 'PLAYER').trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 12) || 'PLAYER';
  const arr  = new Uint8Array(2);
  crypto.getRandomValues(arr);
  const num  = ((arr[0] << 8) | arr[1]) % 10000;
  return `${word}-${String(num).padStart(4, '0')}`;
}

// ================================================================
// MAIN HANDLER
// ================================================================
export default {
  async fetch(request, env, ctx) {
    const url    = new URL(request.url);
    const path   = url.pathname;
    const method = request.method;

    // Handle CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    // ── Phase 1: D1-backed identity + invite API ─────────────────
    if (path.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx, url, path, method);
      } catch (e) {
        console.error('[api]', method, path, e && e.message);
        return apiErr('server_error', 'Something went wrong. Please try again.', 500);
      }
    }

    // ── NEW: Course library routes ────────────────────────────────

    // GET /courses — list approved courses
    if (method === 'GET' && path === '/courses') {
      return handleCourseList(request, env, url);
    }

    // POST /courses/submit — submit to pending queue
    if (method === 'POST' && path === '/courses/submit') {
      return handleCourseSubmit(request, env);
    }

    // GET /courses/:id — single approved course
    if (method === 'GET' && path.startsWith('/courses/') && path.split('/').length === 3) {
      const id = path.split('/')[2];
      return handleCourseGet(id, env);
    }

    // POST /players — upload player list, return share code
    if (method === 'POST' && path === '/players') {
      return handlePlayersUpload(request, env);
    }

    // GET /players/:code — retrieve shared player list
    if (method === 'GET' && path.startsWith('/players/') && path.split('/').length === 3) {
      return handlePlayersDownload(path.split('/')[2].toUpperCase(), env);
    }

    // ── Admin: KV key listing (for admin-codes.html) ──────────────
    if (path === '/admin/kv-list') {
      if (!isAdmin(request, env)) return err('Unauthorized', 401);
      return handleAdminKvList(request, env, url);
    }

    // ── Admin: KV single-key read (for admin-codes.html) ─────────
    if (path === '/admin/kv-get') {
      if (!isAdmin(request, env)) return err('Unauthorized', 401);
      return handleAdminKvGet(request, env, url);
    }

    // Admin routes
    if (path.startsWith('/admin/courses')) {
      if (!isAdmin(request, env)) return err('Unauthorized', 401);

      // GET /admin/courses/pending
      if (method === 'GET' && path === '/admin/courses/pending') {
        return handleAdminPending(env, url);
      }

      // POST /admin/courses/approve/:id
      if (method === 'POST' && path.match(/^\/admin\/courses\/approve\/[^/]+$/)) {
        const id = path.split('/').pop();
        return handleAdminApprove(id, request, env);
      }

      // PUT /admin/courses/pending/:id — edit a pending course
      if (method === 'PUT' && path.match(/^\/admin\/courses\/pending\/[^/]+$/)) {
        const id = path.split('/').pop();
        return handleAdminEditPending(id, request, env);
      }

      // PUT /admin/courses/:id — edit an approved course
      if (method === 'PUT' && path.match(/^\/admin\/courses\/[^/]+$/)) {
        const id = path.split('/').pop();
        return handleAdminEdit(id, request, env);
      }

      // DELETE /admin/courses/pending/:id — delete a pending course
      if (method === 'DELETE' && path.match(/^\/admin\/courses\/pending\/[^/]+$/)) {
        const id = path.split('/').pop();
        return handleAdminDeletePending(id, env);
      }

      // DELETE /admin/courses/:id — delete an approved course
      if (method === 'DELETE' && path.match(/^\/admin\/courses\/[^/]+$/)) {
        const id = path.split('/').pop();
        return handleAdminDeleteApproved(id, env);
      }

      return err('Not found', 404);
    }

    // ── Player profile routes (Stage 9) ──────────────────────────

    // POST /player — create profile
    if (method === 'POST' && path === '/player') {
      return handlePlayerCreate(request, env);
    }

    // GET /player/alias/:alias — reverse lookup (before /:id to avoid clash)
    if (method === 'GET' && path.startsWith('/player/alias/')) {
      const alias = path.slice('/player/alias/'.length);
      return handlePlayerAlias(alias, env);
    }

    // GET /player/:id — fetch by UUID
    if (method === 'GET' && path.startsWith('/player/') && path.split('/').length === 3) {
      const id = path.split('/')[2];
      return handlePlayerGet(id, env);
    }

    // PUT /player/:id — update profile
    if (method === 'PUT' && path.startsWith('/player/') && path.split('/').length === 3) {
      const id = path.split('/')[2];
      return handlePlayerUpdate(id, request, env);
    }

    // GET /players?ids=a,b,c — batch fetch (note: plural, different from /players/:code)
    if (method === 'GET' && path === '/players' && url.searchParams.has('ids')) {
      return handlePlayersBatch(url, env);
    }

    // POST /friend-code — generate a 5-digit swap code
    if (method === 'POST' && path === '/friend-code') {
      return handleFriendCode(request, env);
    }

    // POST /friend-swap — resolve a swap code
    if (method === 'POST' && path === '/friend-swap') {
      return handleFriendSwap(request, env);
    }

    // GET /pending-friends/:id — fetch and consume pending reverse-friend entries
    if (method === 'GET' && path.startsWith('/pending-friends/') && path.split('/').length === 3) {
      return handlePendingFriends(path.split('/')[2], env);
    }

    // ── Route: health check ───────────────────────────────────────
    if (path === '/' || path === '/health') {
      return json({ ok: true, service: 'leaderboardsync' });
    }

    // ── POST /game — store a game setup, return a share code ──────
    if (method === 'POST' && path === '/game') {
      return handleGameCreate(request, env);
    }

    // ── GET /game/:code — retrieve a stored game setup ────────────
    if (method === 'GET' && path.startsWith('/game/') && path.split('/').length === 3) {
      return handleGameGet(path.split('/')[2].toUpperCase(), env);
    }

    // ── PUT /scores/:code — push/merge group scores for a game ────
    if (method === 'PUT' && path.startsWith('/scores/') && path.split('/').length === 3) {
      return handleScoresPut(path.split('/')[2].toUpperCase(), request, env);
    }

    // ── GET /scores/:code — retrieve all group scores for a game ──
    if (method === 'GET' && path.startsWith('/scores/') && path.split('/').length === 3) {
      return handleScoresGet(path.split('/')[2].toUpperCase(), env);
    }

    // ── Tournament routes ─────────────────────────────────────────

    // POST /tournament — create a new tournament
    if (method === 'POST' && path === '/tournament') {
      return handleTournamentCreate(request, env);
    }

    // GET /tournament/:code — fetch tournament details
    if (method === 'GET' && path.match(/^\/tournament\/[A-Z0-9]+$/)) {
      return handleTournamentGet(path.split('/')[2], env);
    }

    // PUT /tournament/:code — update tournament (organiser only)
    if (method === 'PUT' && path.match(/^\/tournament\/[A-Z0-9]+$/)) {
      return handleTournamentUpdate(path.split('/')[2], request, env);
    }

    // POST /tournament/:code/finalise/:round — finalise a round (organiser only)
    if (method === 'POST' && path.match(/^\/tournament\/[A-Z0-9]+\/finalise\/\d+$/)) {
      const parts = path.split('/');
      return handleRoundFinalise(parts[2], parseInt(parts[4], 10), request, env);
    }

    // GET /roster/:code — fetch roster
    if (method === 'GET' && path.match(/^\/roster\/[A-Z0-9]+$/)) {
      return handleRosterGet(path.split('/')[2], env);
    }

    // POST /roster/:code — create roster (organiser only, called at tournament creation)
    if (method === 'POST' && path.match(/^\/roster\/[A-Z0-9]+$/)) {
      return handleRosterCreate(path.split('/')[2], request, env);
    }

    // POST /roster/:code/add — add a player to an existing roster (organiser only)
    if (method === 'POST' && path.match(/^\/roster\/[A-Z0-9]+\/add$/)) {
      return handleRosterAddPlayer(path.split('/')[2], request, env);
    }

    // POST /roster/:code/adjust — manual handicap adjustment (organiser only)
    if (method === 'POST' && path.match(/^\/roster\/[A-Z0-9]+\/adjust$/)) {
      return handleRosterAdjust(path.split('/')[2], request, env);
    }

    // POST /roster/:code/claim — claim players for a group (no auth needed)
    if (method === 'POST' && path.match(/^\/roster\/[A-Z0-9]+\/claim$/)) {
      return handleRosterClaim(path.split('/')[2], request, env);
    }

    // GET /roster/:code/claimed/:round — get claimed players for a round
    if (method === 'GET' && path.match(/^\/roster\/[A-Z0-9]+\/claimed\/\d+$/)) {
      const parts = path.split('/');
      return handleRosterClaimedGet(parts[2], parseInt(parts[4], 10), env);
    }

    return err('Not found', 404);
  },
};

// ================================================================
// COURSE LIBRARY HANDLERS
// ================================================================

// KV key patterns:
//   course:approved:<id>   — approved course record
//   course:pending:<id>    — pending course record
//   course:index           — JSON array of approved ids (for listing)
//   course:pending:index   — JSON array of pending ids

async function handleCourseList(request, env, url) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const q       = (url.searchParams.get('q') ?? '').toLowerCase().trim();
  const cursor  = url.searchParams.get('cursor') ?? undefined;
  const limit   = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 200);

  // List all approved keys
  const listResult = await env.COURSE_LIBRARY.list({ prefix: 'course:approved:', cursor, limit });
  const keys       = listResult.keys.map(k => k.name);

  // Fetch each course
  const courses = await Promise.all(
    keys.map(k => env.COURSE_LIBRARY.get(k, { type: 'json' }))
  );

  // Filter by search query if provided
  let results = courses.filter(Boolean);
  if (q) {
    results = results.filter(c =>
      (c.name     ?? '').toLowerCase().includes(q) ||
      (c.location ?? '').toLowerCase().includes(q) ||
      (c.town     ?? '').toLowerCase().includes(q) ||
      (c.country  ?? '').toLowerCase().includes(q)
    );
  }

  return json({
    courses:    results,
    cursor:     listResult.list_complete ? null : listResult.cursor,
    complete:   listResult.list_complete,
  });
}

async function handleCourseGet(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const course = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!course) return err('Course not found', 404);
  return json(course);
}

async function handleCourseSubmit(request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); }
  catch { return err('Invalid JSON'); }

  // Basic validation
  if (!body.name || typeof body.name !== 'string') return err('name required');
  if (!Array.isArray(body.tees) || body.tees.length === 0) return err('tees array required');

  const id = genCourseId();
  const record = {
    id,
    name:         body.name.trim(),
    location:     body.location ?? null,
    town:         body.town     ?? null,
    country:      body.country  ?? null,
    tees:         body.tees,
    status:       'pending',
    submittedAt:  body.submittedAt ?? new Date().toISOString(),
    approvedAt:   null,
    version:      1,
  };

  await env.COURSE_LIBRARY.put('course:pending:' + id, JSON.stringify(record));

  return json({ id, status: 'pending', version: 1 }, 201);
}

async function handleAdminPending(env, url) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const cursor = url.searchParams.get('cursor') ?? undefined;
  const limit  = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 200);

  const listResult = await env.COURSE_LIBRARY.list({ prefix: 'course:pending:', cursor, limit });
  // Exclude the index key — it's a JSON array, not a course record
  const keys       = listResult.keys.map(k => k.name).filter(k => k !== 'course:pending:index');

  const courses = await Promise.all(
    keys.map(k => env.COURSE_LIBRARY.get(k, { type: 'json' }))
  );

  return json({
    courses:  courses.filter(Boolean),
    cursor:   listResult.list_complete ? null : listResult.cursor,
    complete: listResult.list_complete,
  });
}

async function handleAdminApprove(id, request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const pending = await env.COURSE_LIBRARY.get('course:pending:' + id, { type: 'json' });
  if (!pending) return err('Pending course not found', 404);

  // Optional override from request body (admin can fix typos before approving)
  let overrides = {};
  try { overrides = await request.json(); } catch { /* no body — fine */ }

  const approved = {
    ...pending,
    ...overrides,
    id,
    status:     'approved',
    approvedAt: new Date().toISOString(),
  };

  // Move from pending → approved
  await env.COURSE_LIBRARY.put('course:approved:' + id, JSON.stringify(approved));
  await env.COURSE_LIBRARY.delete('course:pending:' + id);

  return json({ id, status: 'approved' });
}

async function handleAdminEdit(id, request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const existing = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!existing) return err('Approved course not found', 404);

  let updates;
  try { updates = await request.json(); }
  catch { return err('Invalid JSON'); }

  const updated = {
    ...existing,
    ...updates,
    id,                                   // id is immutable
    status:    'approved',                // status is immutable via this route
    version:   (existing.version ?? 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  await env.COURSE_LIBRARY.put('course:approved:' + id, JSON.stringify(updated));

  return json({ id, version: updated.version });
}

async function handleAdminEditPending(id, request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const existing = await env.COURSE_LIBRARY.get('course:pending:' + id, { type: 'json' });
  if (!existing) return err('Pending course not found', 404);

  let updates;
  try { updates = await request.json(); }
  catch { return err('Invalid JSON'); }

  const updated = {
    ...existing,
    ...updates,
    id,
    status:    'pending',
    updatedAt: new Date().toISOString(),
  };

  await env.COURSE_LIBRARY.put('course:pending:' + id, JSON.stringify(updated));

  return json({ id });
}

async function handleAdminDeletePending(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const existing = await env.COURSE_LIBRARY.get('course:pending:' + id, { type: 'json' });
  if (!existing) return err('Pending course not found', 404);
  await env.COURSE_LIBRARY.delete('course:pending:' + id);
  return json({ id, deleted: true });
}

async function handleAdminDeleteApproved(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const existing = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!existing) return err('Approved course not found', 404);
  await env.COURSE_LIBRARY.delete('course:approved:' + id);
  return json({ id, deleted: true });
}

// ================================================================
// GAME SETUP HANDLERS
// ================================================================

async function handleGameCreate(request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  const ttlHours = typeof body.ttlHours === 'number' && body.ttlHours > 0
    ? body.ttlHours
    : 24;
  const ttlSecs = Math.min(ttlHours * 3600, 366 * 24 * 3600); // cap at 366 days

  const code = makeCode(6);
  const record = {
    code,
    course:    body.course  ?? null,
    format:    body.format  ?? null,
    players:   body.players ?? [],
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttlSecs * 1000).toISOString(),
  };

  await env.GAMES.put('game:' + code, JSON.stringify(record), { expirationTtl: ttlSecs });
  return json({ code, expiresAt: record.expiresAt }, 201);
}

async function handleGameGet(code, env) {
  if (!env.GAMES) return err('KV not configured', 503);
  const raw = await env.GAMES.get('game:' + code);
  if (!raw) return err('Code not found or expired', 404);
  return json(JSON.parse(raw));
}

// ================================================================
// SCORES HANDLERS
// ================================================================
// Scores are stored per-group under: scores:<code>:<round>:<groupId>
// (round is included in the key so multi-round tournaments don't overwrite)
// Each group's record: { code, round, group, players:[...], updatedAt }
// TTL matches the game's ttlHours (default 90 days) but we use a fixed
// 90-day TTL here since we don't look up the game record on every push.
//
// Legacy keys (scores:<code>:<groupId>) are also listed on GET so old data
// still appears — they lack a round prefix and are treated as round 1.

const SCORES_TTL = 90 * 24 * 3600; // 90 days in seconds

async function handleScoresPut(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  const rounds = body.rounds;
  if (!Array.isArray(rounds) || rounds.length === 0) return err('rounds array required');

  // Store each group's scores separately so multiple groups can push independently.
  // Key includes round number so tournament rounds never overwrite each other.
  await Promise.all(rounds.map(r => {
    const roundNum = r.round ?? 1;
    const groupId  = String(r.group ?? 'default').slice(0, 60);
    const record = {
      code,
      round:     roundNum,
      group:     groupId,
      players:   r.players ?? [],
      updatedAt: new Date().toISOString(),
    };
    return env.GAMES.put(
      `scores:${code}:r${roundNum}:${groupId}`,
      JSON.stringify(record),
      { expirationTtl: SCORES_TTL }
    );
  }));

  // If this is a hub tournament, mark the round as inProgress so the
  // detail screen shows live status and finalise is allowed.
  try {
    const tournRecord = await env.GAMES.get('tourn:' + code, { type: 'json' });
    if (tournRecord?.rounds) {
      let changed = false;
      const roundNums = [...new Set(rounds.map(r => r.round ?? 1))];
      const updatedRounds = tournRecord.rounds.map(r => {
        if (roundNums.includes(r.roundNum) && r.status === 'scheduled') {
          changed = true;
          return { ...r, status: 'inProgress', startedAt: Date.now() };
        }
        return r;
      });
      if (changed) {
        await env.GAMES.put('tourn:' + code, JSON.stringify({ ...tournRecord, rounds: updatedRounds }), { expirationTtl: SCORES_TTL });
      }
    }
  } catch {}

  return json({ ok: true, stored: rounds.length });
}

async function handleScoresGet(code, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  // List all group entries for this code
  const listResult = await env.GAMES.list({ prefix: `scores:${code}:` });
  if (!listResult.keys.length) return err('No scores found for this code', 404);

  const records = await Promise.all(
    listResult.keys.map(k => env.GAMES.get(k.name, { type: 'json' }))
  );

  return json({ rounds: records.filter(Boolean) });
}

// ================================================================
// PLAYER SHARE HANDLERS (Stage 8)
// ================================================================

async function handlePlayersUpload(request, env) {
  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  if (!Array.isArray(body.players) || body.players.length === 0) return err('players array required');

  const code   = makeCode(6);
  const ttl    = 24 * 3600; // 24 hours
  const record = {
    code,
    players:   body.players,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };

  await env.GAMES.put('players:' + code, JSON.stringify(record), { expirationTtl: ttl });
  return json({ code, expiresAt: record.expiresAt }, 201);
}

async function handlePlayersDownload(code, env) {
  const raw = await env.GAMES.get('players:' + code);
  if (!raw) return err('Code not found or expired', 404);
  const record = JSON.parse(raw);
  return json({ players: record.players, expiresAt: record.expiresAt });
}

// ================================================================
// ADMIN KV INSPECTION HANDLERS (for admin-codes.html)
// ================================================================

// GET /admin/kv-list?prefix=<prefix>
// Returns all KV keys under the given prefix (no values).
// Used by admin-codes.html to enumerate game: and scores: keys.
async function handleAdminKvList(request, env, url) {
  if (!env.GAMES) return err('KV not configured', 503);

  const prefix = url.searchParams.get('prefix') ?? '';
  // Only allow safe prefixes — prevent full KV dumps
  const allowed = ['game:', 'scores:', 'players:'];
  if (!allowed.some(p => prefix.startsWith(p) || prefix === p.replace(':', '') || prefix === '')) {
    return err('Prefix not allowed', 400);
  }

  const keys   = [];
  let cursor   = undefined;
  let complete = false;

  // Page through all keys (up to 1000)
  while (!complete && keys.length < 1000) {
    const result = await env.GAMES.list({ prefix, cursor, limit: 200 });
    result.keys.forEach(k => keys.push(k.name));
    complete = result.list_complete;
    cursor   = result.cursor;
  }

  return json({ keys, count: keys.length });
}

// GET /admin/kv-get?key=<full-kv-key>
// Returns the JSON value stored at a single KV key.
// Only game: keys are allowed (scores: are too large to be useful individually).
async function handleAdminKvGet(request, env, url) {
  if (!env.GAMES) return err('KV not configured', 503);

  const key = url.searchParams.get('key') ?? '';
  if (!key.startsWith('game:')) return err('Only game: keys can be retrieved', 400);

  const raw = await env.GAMES.get(key);
  if (!raw) return err('Key not found', 404);

  try {
    return json(JSON.parse(raw));
  } catch {
    return json({ raw });
  }
}

// ================================================================
// TOURNAMENT HANDLERS
// ================================================================
//
// KV key patterns (all in GAMES namespace):
//   tourn:<CODE>              — tournament master record
//   roster:<CODE>             — persistent player roster
//   roster:<CODE>:adj:<ROUND> — stored adjustment results per round
//                               (existence = already applied; idempotency key)
//
// Tournament master record shape:
//   { code, name, format, hcpMode, hcpStrength, totalRounds, currentRound,
//     courses: [{ roundNum, courseId }], status, expiresAt, createdAt,
//     organiserHash, rounds: [{ roundNum, status, groupIds, courseId,
//     startedAt, finalisedAt }] }
//
// Roster record shape:
//   { code, players: [{ playerId, name, originalHcp, adjustedHcp,
//     teamId|null, adjustments: [{ round, before, after, delta, mean }] }],
//     updatedAt }

async function handleTournamentCreate(request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  // Required fields
  if (!body.name || typeof body.name !== 'string') return err('name required');
  if (!body.duration || !DURATION_MAP[body.duration])
    return err('duration must be one of: ' + Object.keys(DURATION_MAP).join(', '));
  if (!body.format) return err('format required');
  if (!body.organiserHash || typeof body.organiserHash !== 'string')
    return err('organiserHash required');

  const totalRounds = Math.max(1, Math.min(parseInt(body.totalRounds ?? 1, 10), 52));
  const ttlSecs     = DURATION_MAP[body.duration] + GRACE_SECS;
  const expiresAt   = Date.now() + DURATION_MAP[body.duration] * 1000;

  const code = makeCode(6);

  // Build initial rounds array
  const roundsArr = [];
  for (let i = 1; i <= totalRounds; i++) {
    roundsArr.push({
      roundNum:     i,
      status:       'scheduled',  // scheduled | inProgress | awaitingFinalisation | finalised
      groupIds:     [],
      courseId:     body.courses?.[i - 1]?.courseId ?? null,
      startedAt:    null,
      finalisedAt:  null,
    });
  }

  const record = {
    code,
    name:          body.name.trim(),
    format:        body.format,
    hcpMode:       body.hcpMode       ?? 'none',   // none | manual | auto
    hcpStrength:   body.hcpStrength   ?? 3,         // 2 | 3 | 4 (auto only)
    totalRounds,
    currentRound:  1,
    courses:       body.courses       ?? [],
    status:        'upcoming',  // upcoming | active | completed | expired
    organiserHash: body.organiserHash,
    expiresAt,
    createdAt:     Date.now(),
    rounds:        roundsArr,
  };

  await env.GAMES.put('tourn:' + code, JSON.stringify(record), { expirationTtl: ttlSecs });
  return json({ code, expiresAt }, 201);
}

async function handleTournamentGet(code, env) {
  if (!env.GAMES) return err('KV not configured', 503);
  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found or expired', 404);
  // Never expose organiserHash to clients
  const { organiserHash: _oh, ...safe } = record;
  return json(safe);
}

async function handleTournamentUpdate(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);
  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);
  if (!await isOrganiser(request, record)) return err('Unauthorized', 401);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  // Only allow safe fields to be updated
  const allowed = ['name', 'status', 'currentRound', 'courses', 'hcpMode', 'hcpStrength', 'rounds'];
  const updates = {};
  for (const k of allowed) {
    if (k in body) updates[k] = body[k];
  }

  const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  const updated = { ...record, ...updates, updatedAt: Date.now() };
  await env.GAMES.put('tourn:' + code, JSON.stringify(updated), { expirationTtl: ttlRemaining });
  return json({ ok: true });
}

// ── Round finalisation ────────────────────────────────────────────
// Worker-authoritative: all handicap adjustment logic lives here.
// Idempotency: if roster:<CODE>:adj:<ROUND> already exists, return
// its stored results without recalculating.
async function handleRoundFinalise(code, roundNum, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);
  if (!await isOrganiser(request, record)) return err('Unauthorized', 401);

  const roundMeta = record.rounds?.find(r => r.roundNum === roundNum);
  if (!roundMeta) return err('Round not found', 404);
  // Allow finalising even if still 'scheduled' — scores may have been pushed
  // without an explicit round-start step (hub tournament flow).
  if (roundMeta.status === 'finalised') {
    // Already done — return cached result if available
    const adjKey = `roster:${code}:adj:${roundNum}`;
    const existingAdj = await env.GAMES.get(adjKey, { type: 'json' });
    if (existingAdj) return json({ ok: true, adjustments: existingAdj.adjustments, cached: true });
  }

  let body;
  try { body = await request.json(); } catch { body = {}; }
  const force = !!body.force;

  // ── Idempotency check ─────────────────────────────────────────
  const adjKey     = `roster:${code}:adj:${roundNum}`;
  const existingAdj = await env.GAMES.get(adjKey, { type: 'json' });
  if (existingAdj) {
    // Already finalised — return stored results
    return json({ ok: true, adjustments: existingAdj.adjustments, cached: true });
  }

  // ── Collect submitted scores for this round ───────────────────
  const listResult = await env.GAMES.list({ prefix: `scores:${code}:r${roundNum}:` });
  const groupRecords = await Promise.all(
    listResult.keys.map(k => env.GAMES.get(k.name, { type: 'json' }))
  );
  const allGroups = groupRecords.filter(Boolean);

  // Flatten to per-player scores: last submitted score wins for same playerId+round.
  // Also build a name-based map as fallback for clients that don't send playerId.
  const playerScoreMap = new Map();  // keyed by playerId
  const playerScoreByName = new Map(); // keyed by lowercased name
  for (const group of allGroups) {
    for (const p of (group.players ?? [])) {
      const key = p.playerId;
      if (key) {
        const existing = playerScoreMap.get(key);
        if (!existing || group.updatedAt > (existing._updatedAt ?? '')) {
          playerScoreMap.set(key, { ...p, _updatedAt: group.updatedAt });
        }
      }
      if (p.name) {
        const nameKey = p.name.toLowerCase().trim();
        const existing = playerScoreByName.get(nameKey);
        if (!existing || group.updatedAt > (existing._updatedAt ?? '')) {
          playerScoreByName.set(nameKey, { ...p, _updatedAt: group.updatedAt });
        }
      }
    }
  }

  // Fetch roster
  const roster = await env.GAMES.get('roster:' + code, { type: 'json' });
  if (!roster) return err('Roster not found', 404);

  // ── Determine valid scores (completed all 18 holes, not DNF) ──
  // A player is valid if holesPlayed === 18 (or holes array length 18 with all scored).
  const validScores = [];
  const excludedPlayers = [];

  for (const rp of roster.players) {
    // Match by playerId first, fall back to name for clients that don't send playerId
    const submitted = playerScoreMap.get(rp.playerId)
      ?? playerScoreByName.get((rp.name ?? '').toLowerCase().trim());
    if (!submitted) {
      excludedPlayers.push({ playerId: rp.playerId, name: rp.name, reason: 'no_score' });
      continue;
    }
    const holesPlayed = submitted.holesPlayed
      ?? (Array.isArray(submitted.holes) ? submitted.holes.filter(h => h != null).length : 0);
    if (holesPlayed < 18) {
      excludedPlayers.push({ playerId: rp.playerId, name: rp.name, reason: 'incomplete' });
      continue;
    }
    // Client sends pts (stableford points); also accept points for future use
    validScores.push({ playerId: rp.playerId, name: rp.name, points: submitted.pts ?? submitted.points ?? 0 });
  }

  // ── Force-finalise confirmation gate ─────────────────────────
  // If there are excluded players and force is not set, return a preview
  // so the client can show the confirmation UI.
  if (excludedPlayers.length > 0 && !force) {
    const mean = validScores.length >= 2
      ? validScores.reduce((s, p) => s + p.points, 0) / validScores.length
      : null;
    return json({
      ok:              false,
      requiresConfirm: true,
      excluded:        excludedPlayers,
      validCount:      validScores.length,
      meanPreview:     mean !== null ? Math.round(mean * 10) / 10 : null,
    }, 200);
  }

  // ── Compute adjustments (auto mode, not the final round) ──────
  let adjustments = [];
  const isAutoMode   = record.hcpMode === 'auto';
  const isFinalRound = roundNum >= record.totalRounds;

  if (isAutoMode && !isFinalRound) {
    if (validScores.length < 2) {
      // Not enough scores — skip adjustment, record warning
      adjustments = [];
    } else {
      const mean     = validScores.reduce((s, p) => s + p.points, 0) / validScores.length;
      const strength = record.hcpStrength ?? 3;

      adjustments = roster.players.map(rp => {
        const valid = validScores.find(v => v.playerId === rp.playerId);
        if (!valid) {
          // Excluded player — no adjustment
          return {
            playerId:    rp.playerId,
            name:        rp.name,
            before:      rp.adjustedHcp,
            after:       rp.adjustedHcp,
            delta:       0,
            mean:        Math.round(mean * 10) / 10,
            excluded:    true,
          };
        }
        // Adjustment = (mean - playerPoints) / strength, rounded to 1 d.p.
        const rawDelta   = (mean - valid.points) / strength;
        const delta      = Math.round(rawDelta * 10) / 10;
        const before     = rp.adjustedHcp;
        const after      = Math.round((before + delta) * 10) / 10;
        return {
          playerId: rp.playerId,
          name:     rp.name,
          before,
          after,
          delta,
          mean:     Math.round(mean * 10) / 10,
          excluded: false,
        };
      });

      // Apply adjusted indices back to the roster
      const updatedPlayers = roster.players.map(rp => {
        const adj = adjustments.find(a => a.playerId === rp.playerId);
        if (!adj || adj.excluded) return rp;
        return {
          ...rp,
          adjustedHcp: adj.after,
          adjustments: [
            ...(rp.adjustments ?? []),
            { round: roundNum, before: adj.before, after: adj.after, delta: adj.delta, mean: adj.mean },
          ],
        };
      });

      // Update roster with new adjusted indices
      const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
      const updatedRoster = { ...roster, players: updatedPlayers, updatedAt: Date.now() };
      await env.GAMES.put('roster:' + code, JSON.stringify(updatedRoster), { expirationTtl: ttlRemaining });
    }
  }

  // ── Store adjustment results (idempotency key) ────────────────
  const adjRecord = { adjustments, finalisedAt: Date.now(), roundNum, code };
  const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  await env.GAMES.put(adjKey, JSON.stringify(adjRecord), { expirationTtl: ttlRemaining });

  // ── Mark round as finalised in tournament record ──────────────
  const updatedRounds = record.rounds.map(r =>
    r.roundNum === roundNum
      ? { ...r, status: 'finalised', finalisedAt: Date.now() }
      : r
  );
  // Advance currentRound if this is the current one and not the last
  const nextRound = (!isFinalRound && record.currentRound === roundNum)
    ? roundNum + 1
    : record.currentRound;
  const tournStatus = isFinalRound ? 'completed' : record.status;

  const updatedRecord = {
    ...record,
    rounds:       updatedRounds,
    currentRound: nextRound,
    status:       tournStatus,
    updatedAt:    Date.now(),
  };
  await env.GAMES.put('tourn:' + code, JSON.stringify(updatedRecord), { expirationTtl: ttlRemaining });

  return json({ ok: true, adjustments, excluded: excludedPlayers });
}

// ================================================================
// ROSTER HANDLERS
// ================================================================

async function handleRosterGet(code, env) {
  if (!env.GAMES) return err('KV not configured', 503);
  const roster = await env.GAMES.get('roster:' + code, { type: 'json' });
  if (!roster) return err('Roster not found', 404);
  return json(roster);
}

async function handleRosterCreate(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  // Verify tournament exists and caller is organiser
  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);
  if (!await isOrganiser(request, record)) return err('Unauthorized', 401);

  // Check roster doesn't already exist
  const existing = await env.GAMES.get('roster:' + code, { type: 'json' });
  if (existing) return err('Roster already exists; use /roster/:code/add to add players', 409);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  if (!Array.isArray(body.players)) return err('players array required');

  // Assign persistent player IDs to each player
  const players = body.players.map(p => ({
    playerId:    genPlayerId(),
    name:        String(p.name ?? '').trim(),
    originalHcp: p.handicapIndex ?? p.originalHcp ?? 0,
    adjustedHcp: p.handicapIndex ?? p.originalHcp ?? 0,
    teamId:      p.teamId ?? null,
    friendsId:   p.friendsId ?? null,  // local Friends record reference
    adjustments: [],
  }));

  const roster = {
    code,
    players,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  await env.GAMES.put('roster:' + code, JSON.stringify(roster), { expirationTtl: ttlRemaining });
  return json({ ok: true, players: players.map(p => ({ playerId: p.playerId, name: p.name })) }, 201);
}

async function handleRosterAddPlayer(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);
  if (!await isOrganiser(request, record)) return err('Unauthorized', 401);

  const roster = await env.GAMES.get('roster:' + code, { type: 'json' });
  if (!roster) return err('Roster not found — create it first', 404);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  if (!body.name) return err('name required');

  const newPlayer = {
    playerId:    genPlayerId(),
    name:        String(body.name).trim(),
    originalHcp: body.handicapIndex ?? 0,
    adjustedHcp: body.handicapIndex ?? 0,
    teamId:      body.teamId   ?? null,
    friendsId:   body.friendsId ?? null,
    adjustments: [],
  };

  const updatedRoster = {
    ...roster,
    players:   [...roster.players, newPlayer],
    updatedAt: Date.now(),
  };

  const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  await env.GAMES.put('roster:' + code, JSON.stringify(updatedRoster), { expirationTtl: ttlRemaining });
  return json({ ok: true, playerId: newPlayer.playerId, name: newPlayer.name }, 201);
}

// ================================================================
// PLAYER PROFILE HANDLERS (Stage 9)
// ================================================================
//
// KV key patterns:
//   profile:<uuid>        — profile record (PLAYER_PROFILES, no TTL)
//   alias:<ALIAS>         — uuid pointer for reverse lookup (PLAYER_PROFILES, no TTL)
//   fcode:<5DIGIT>        — { profileId } with 10-min TTL (FRIEND_CODES)
//
// Profile record shape:
//   { id, alias, name, handicapIndex, createdAt, updatedAt }
//
// The UUID is the write token: only the device that created the profile
// knows it and proves ownership by including it in PUT requests.

async function handlePlayerCreate(request, env) {
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  if (!body.name || typeof body.name !== 'string') return err('name required');

  const id    = genUUID();
  const alias = makeAlias(body.name);

  // Ensure alias uniqueness — regenerate up to 5 times if collision
  let finalAlias = alias;
  for (let i = 0; i < 5; i++) {
    const existing = await env.PLAYER_PROFILES.get('alias:' + finalAlias);
    if (!existing) break;
    finalAlias = makeAlias(body.name); // try again with fresh random suffix
  }

  const now = new Date().toISOString();
  const profile = {
    id,
    alias:         finalAlias,
    name:          body.name.trim(),
    handicapIndex: typeof body.handicapIndex === 'number' ? body.handicapIndex : null,
    createdAt:     now,
    updatedAt:     now,
  };

  // Store profile and alias pointer atomically (best-effort; KV is eventually consistent)
  await Promise.all([
    env.PLAYER_PROFILES.put('profile:' + id,           JSON.stringify(profile)),
    env.PLAYER_PROFILES.put('alias:'   + finalAlias,   id),
  ]);

  return json({ id, alias: finalAlias, name: profile.name, handicapIndex: profile.handicapIndex }, 201);
}

async function handlePlayerGet(id, env) {
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);
  const profile = await env.PLAYER_PROFILES.get('profile:' + id, { type: 'json' });
  if (!profile) return err('Profile not found', 404);
  return json(profile);
}

async function handlePlayerAlias(alias, env) {
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);
  const id = await env.PLAYER_PROFILES.get('alias:' + alias.toUpperCase());
  if (!id) return err('Alias not found', 404);
  const profile = await env.PLAYER_PROFILES.get('profile:' + id, { type: 'json' });
  if (!profile) return err('Profile not found', 404);
  return json(profile);
}

async function handlePlayerUpdate(id, request, env) {
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  // UUID in body must match path — this is the write token
  if (body.id !== id) return err('id in body must match URL', 403);

  const existing = await env.PLAYER_PROFILES.get('profile:' + id, { type: 'json' });
  if (!existing) return err('Profile not found', 404);

  // Only allow safe fields to be updated; id/alias/createdAt are immutable
  const updated = {
    ...existing,
    name:          typeof body.name          === 'string' ? body.name.trim() : existing.name,
    handicapIndex: typeof body.handicapIndex === 'number' ? body.handicapIndex : existing.handicapIndex,
    updatedAt:     new Date().toISOString(),
  };

  await env.PLAYER_PROFILES.put('profile:' + id, JSON.stringify(updated));
  return json({ id, alias: updated.alias, name: updated.name, handicapIndex: updated.handicapIndex });
}

async function handlePlayersBatch(url, env) {
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);

  const raw = url.searchParams.get('ids') ?? '';
  const ids = raw.split(',').map(s => s.trim()).filter(Boolean).slice(0, 50);
  if (!ids.length) return err('ids query param required', 400);

  const profiles = await Promise.all(
    ids.map(id => env.PLAYER_PROFILES.get('profile:' + id, { type: 'json' }))
  );

  // Return map of id → profile (null for not found)
  const result = {};
  ids.forEach((id, i) => { result[id] = profiles[i] ?? null; });
  return json({ profiles: result });
}

// ── Friend swap code flow ─────────────────────────────────────────
// POST /friend-code { myId }
//   → generate a 5-digit code, store { profileId: myId } with 10-min TTL
//   → return { code, expiresAt }
//
// POST /friend-swap { myId, theirCode }
//   → look up code → get their profile
//   → verify myId exists
//   → delete code (one-time use)
//   → return { me: <myProfile>, them: <theirProfile> }

const FRIEND_CODE_TTL = 10 * 60; // 10 minutes in seconds

async function handleFriendCode(request, env) {
  if (!env.FRIEND_CODES)    return err('FRIEND_CODES KV not configured', 503);
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  if (!body.myId || typeof body.myId !== 'string') return err('myId required');

  // Verify profile exists
  const profile = await env.PLAYER_PROFILES.get('profile:' + body.myId, { type: 'json' });
  if (!profile) return err('Profile not found', 404);

  // Generate a unique 5-digit code (retry on collision)
  let code;
  for (let i = 0; i < 10; i++) {
    const candidate = makeCode(5); // 5 chars from safe alphabet
    const existing  = await env.FRIEND_CODES.get('fcode:' + candidate);
    if (!existing) { code = candidate; break; }
  }
  if (!code) return err('Could not generate unique code — please retry', 503);

  const expiresAt = new Date(Date.now() + FRIEND_CODE_TTL * 1000).toISOString();
  await env.FRIEND_CODES.put(
    'fcode:' + code,
    JSON.stringify({ profileId: body.myId, createdAt: new Date().toISOString() }),
    { expirationTtl: FRIEND_CODE_TTL }
  );

  return json({ code, expiresAt }, 201);
}

async function handleFriendSwap(request, env) {
  if (!env.FRIEND_CODES)    return err('FRIEND_CODES KV not configured', 503);
  if (!env.PLAYER_PROFILES) return err('PLAYER_PROFILES KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  if (!body.myId      || typeof body.myId      !== 'string') return err('myId required');
  if (!body.theirCode || typeof body.theirCode !== 'string') return err('theirCode required');

  const code = body.theirCode.toUpperCase().trim();

  // Look up swap code
  const codeRecord = await env.FRIEND_CODES.get('fcode:' + code, { type: 'json' });
  if (!codeRecord) return err('Code not found or expired', 404);

  const theirId = codeRecord.profileId;
  if (theirId === body.myId) return err('Cannot swap with yourself', 400);

  // Fetch both profiles in parallel
  const [me, them] = await Promise.all([
    env.PLAYER_PROFILES.get('profile:' + body.myId, { type: 'json' }),
    env.PLAYER_PROFILES.get('profile:' + theirId,   { type: 'json' }),
  ]);

  if (!me)   return err('Your profile not found', 404);
  if (!them) return err('Their profile not found', 404);

  // Delete code — one-time use
  await env.FRIEND_CODES.delete('fcode:' + code);

  // Write a pending-friend entry for the other person (them → me) so their
  // device can pick up the reverse link next time they open the app.
  // TTL: 30 days — plenty of time for them to open the app.
  await env.FRIEND_CODES.put(
    `pfriend:${theirId}:${body.myId}`,
    JSON.stringify({ profile: me, addedAt: new Date().toISOString() }),
    { expirationTtl: 30 * 24 * 60 * 60 }
  );

  return json({ me, them });
}

// GET /pending-friends/:myId
// Returns all pending reverse-friend profiles queued for this user, then
// deletes them (consume-once). The other person added us via swap; this
// lets our device pick up the reverse link on next app open.
async function handlePendingFriends(myId, env) {
  if (!env.FRIEND_CODES) return err('FRIEND_CODES KV not configured', 503);
  if (!myId) return err('id required', 400);

  // List all keys matching pfriend:<myId>:*
  const prefix = `pfriend:${myId}:`;
  const list   = await env.FRIEND_CODES.list({ prefix });
  if (!list.keys.length) return json({ friends: [] });

  // Fetch all entries in parallel, then delete them
  const entries = await Promise.all(list.keys.map(k => env.FRIEND_CODES.get(k.name, { type: 'json' })));
  await Promise.all(list.keys.map(k => env.FRIEND_CODES.delete(k.name)));

  const friends = entries.filter(Boolean).map(e => e.profile).filter(Boolean);
  return json({ friends });
}

async function handleRosterAdjust(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);
  if (!await isOrganiser(request, record)) return err('Unauthorized', 401);

  const roster = await env.GAMES.get('roster:' + code, { type: 'json' });
  if (!roster) return err('Roster not found', 404);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }
  // body.adjustments: [{ playerId, newAdjustedHcp }]
  if (!Array.isArray(body.adjustments)) return err('adjustments array required');

  const adjMap = new Map(body.adjustments.map(a => [a.playerId, a.newAdjustedHcp]));
  const updatedPlayers = roster.players.map(p => {
    if (!adjMap.has(p.playerId)) return p;
    const after = adjMap.get(p.playerId);
    const delta = Math.round((after - p.adjustedHcp) * 10) / 10;
    return {
      ...p,
      adjustedHcp: after,
      adjustments: [
        ...(p.adjustments ?? []),
        { round: body.round ?? null, before: p.adjustedHcp, after, delta, mean: null, manual: true },
      ],
    };
  });

  const updatedRoster = { ...roster, players: updatedPlayers, updatedAt: Date.now() };
  const ttlRemaining  = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  await env.GAMES.put('roster:' + code, JSON.stringify(updatedRoster), { expirationTtl: ttlRemaining });
  return json({ ok: true });
}

// ── Player claiming ───────────────────────────────────────────────
// KV key: claimed:CODE:ROUND → { [playerId]: { groupId, claimedAt, playerName } }
// No auth required — any scorer can claim players for their group.
// Returns 409 with conflictingPlayers if any are already taken.

async function handleRosterClaim(code, request, env) {
  if (!env.GAMES) return err('KV not configured', 503);

  const record = await env.GAMES.get('tourn:' + code, { type: 'json' });
  if (!record) return err('Tournament not found', 404);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  const roundNum  = parseInt(body.roundNum ?? 1, 10);
  const playerIds = body.playerIds;
  const groupId   = body.groupId ?? `g${Date.now()}`;
  const playerNames = body.playerNames ?? {};  // { [playerId]: name } for error messages

  if (!Array.isArray(playerIds) || !playerIds.length) return err('playerIds array required');

  const claimKey = `claimed:${code}:${roundNum}`;
  const existing = (await env.GAMES.get(claimKey, { type: 'json' })) ?? {};

  // Check for conflicts — players already claimed by a different group
  const conflicting = playerIds
    .filter(pid => existing[pid] && existing[pid].groupId !== groupId)
    .map(pid => ({ playerId: pid, name: playerNames[pid] ?? pid, groupId: existing[pid].groupId }));

  if (conflicting.length) {
    return json({ ok: false, conflictingPlayers: conflicting }, 409);
  }

  // Claim the players
  const now = Date.now();
  for (const pid of playerIds) {
    existing[pid] = { groupId, claimedAt: now, playerName: playerNames[pid] ?? null };
  }

  const ttlRemaining = Math.max(1, Math.floor((record.expiresAt - Date.now()) / 1000) + GRACE_SECS);
  await env.GAMES.put(claimKey, JSON.stringify(existing), { expirationTtl: ttlRemaining });
  return json({ ok: true, groupId });
}

async function handleRosterClaimedGet(code, roundNum, env) {
  if (!env.GAMES) return err('KV not configured', 503);
  const claimKey = `claimed:${code}:${roundNum}`;
  const claimed  = (await env.GAMES.get(claimKey, { type: 'json' })) ?? {};
  return json({ claimed });
}

// ================================================================
// PHASE 1 API — identity, device tokens, invite codes, friendships
// Storage: D1 (binding DB). See cloudflare/migrations/.
// Responses: { ok: true, data } or { ok: false, error: { code, message } }
// Device tokens are never logged or stored; only their SHA-256 hash.
// ================================================================

const INVITE_ALPHABET   = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 31 chars, no 0/O/1/I/L
const INVITE_CODE_LEN   = 6;
const FRIEND_INVITE_TTL = 24 * 3600;      // seconds
const FRIEND_REUSE_MIN  = 3600;           // reuse an open code if it has >1h left
const APP_ORIGIN        = 'https://ldrbd.app';

const API_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  ...CORS,
};

function apiOk(data, status = 200) {
  return new Response(JSON.stringify({ ok: true, data }), { status, headers: API_HEADERS });
}

function apiErr(code, message, status = 400, extra = null) {
  const error = { code, message };
  if (extra) Object.assign(error, extra);
  return new Response(JSON.stringify({ ok: false, error }), { status, headers: API_HEADERS });
}

const nowIso = () => new Date().toISOString();

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

function base64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function newDeviceToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return base64url(b);
}

// Unbiased 6-char code: reject bytes >= 248 (8 × 31) so every char is equally likely.
function newInviteCode() {
  let out = '';
  while (out.length < INVITE_CODE_LEN) {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b >= 248) continue;
      out += INVITE_ALPHABET[b % 31];
      if (out.length === INVITE_CODE_LEN) break;
    }
  }
  return out;
}

/** Uppercase, drop spaces/hyphens. Returns null unless it is a valid 6-char code. */
function normaliseInviteCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[\s\-]/g, '');
  if (c.length !== INVITE_CODE_LEN) return null;
  for (const ch of c) if (!INVITE_ALPHABET.includes(ch)) return null;
  return c;
}

function cleanDisplayName(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return s.length >= 1 && s.length <= 60 ? s : null;
}

/** null/undefined/'' → null (no handicap); otherwise a number from +10 (−10) to 54, 1 dp. */
function cleanHandicap(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < -10 || n > 54) return { ok: false };
  return { ok: true, value: Math.round(n * 10) / 10 };
}

async function readJson(request, maxBytes = 16 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) return { tooLarge: true };
  if (!text) return { body: {} };
  try {
    const body = JSON.parse(text);
    return { body: body && typeof body === 'object' && !Array.isArray(body) ? body : null };
  } catch { return { body: null }; }
}

async function clientKey(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  return 'ip:' + (await sha256Hex('lb-rl:' + ip)).slice(0, 32);
}

/**
 * Fixed-window counter in D1. Returns true if this hit is within the limit.
 * peek=true reads the counter without counting a hit.
 */
async function rateLimit(env, key, limit, windowSecs, { peek = false } = {}) {
  const t = Math.floor(Date.now() / 1000);
  const winStart = t - (t % windowSecs);
  if (peek) {
    const row = await env.DB.prepare('SELECT window_start, count FROM rate_limits WHERE key = ?').bind(key).first();
    return !row || row.window_start < winStart || row.count < limit;
  }
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count        = CASE WHEN rate_limits.window_start < ?2 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start < ?2 THEN ?2 ELSE rate_limits.window_start END
     RETURNING count`
  ).bind(key, winStart).first();
  return (row?.count ?? 1) <= limit;
}

const tooMany = () => apiErr('rate_limited', 'Too many attempts. Please wait a few minutes and try again.', 429);

/** Resolve the Bearer token to { player, deviceId } or null. */
async function authenticate(request, env, ctx) {
  const h = request.headers.get('Authorization') || '';
  const m = h.match(/^Bearer\s+([A-Za-z0-9_\-]{32,128})$/);
  if (!m) return null;
  const hash = await sha256Hex(m[1]);
  const row = await env.DB.prepare(
    `SELECT d.id AS device_id, d.last_seen_at, p.id, p.display_name, p.handicap_index, p.status, p.created_at
       FROM devices d JOIN players p ON p.id = d.player_id
      WHERE d.token_hash = ? AND d.revoked_at IS NULL AND p.status = 'active'`
  ).bind(hash).first();
  if (!row) return null;
  // Touch last_seen_at at most once an hour, off the response path.
  const last = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
  if (Date.now() - last > 3600 * 1000) {
    const p = env.DB.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').bind(nowIso(), row.device_id).run();
    if (ctx?.waitUntil) ctx.waitUntil(p.catch(() => {})); else await p.catch(() => {});
  }
  return { deviceId: row.device_id, player: row };
}

const publicPlayer = p => ({
  id: p.id,
  displayName: p.display_name,
  handicapIndex: p.handicap_index ?? null,
});

const friendPair = (a, b) => (a < b ? [a, b] : [b, a]);

// ── Router ───────────────────────────────────────────────────────
async function handleApi(request, env, ctx, url, path, method) {
  if (!env.DB) return apiErr('not_configured', 'Cloud features are not set up yet.', 503);

  const parts = path.split('/').filter(Boolean); // ['api', ...]
  const seg = parts.slice(1);

  if (method === 'GET' && seg[0] === 'health') return apiOk({ db: true });

  if (seg[0] === 'players' && seg.length === 1 && method === 'POST') return apiCreatePlayer(request, env);

  if (seg[0] === 'invites' && seg.length === 2 && seg[1] !== 'friend' && method === 'GET') {
    return apiResolveInvite(request, env, ctx, seg[1]);
  }

  // Everything below needs a device token.
  const auth = await authenticate(request, env, ctx);
  if (!auth) return apiErr('unauthorised', 'This device is not signed in.', 401);

  if (seg[0] === 'me' && seg.length === 1) {
    if (method === 'GET')   return apiGetMe(env, auth);
    if (method === 'PATCH') return apiPatchMe(request, env, auth);
  }
  if (seg[0] === 'invites') {
    if (seg.length === 2 && seg[1] === 'friend' && method === 'POST') return apiCreateFriendInvite(request, env, auth, url);
    if (seg.length === 3 && seg[2] === 'accept' && method === 'POST') return apiAcceptFriendInvite(request, env, auth, seg[1]);
    if (seg.length === 3 && seg[2] === 'revoke' && method === 'POST') return apiRevokeInvite(env, auth, seg[1]);
  }
  if (seg[0] === 'friends') {
    if (seg.length === 1 && method === 'GET')    return apiListFriends(env, auth);
    if (seg.length === 2 && method === 'DELETE') return apiRemoveFriend(env, auth, seg[1]);
  }
  return apiErr('not_found', 'Not found.', 404);
}

// ── POST /api/players ────────────────────────────────────────────
async function apiCreatePlayer(request, env) {
  if (!(await rateLimit(env, 'create_player:' + (await clientKey(request)), 20, 3600))) return tooMany();
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  if (!body) return apiErr('invalid_json', 'Request body must be JSON.', 400);

  const displayName = cleanDisplayName(body.displayName);
  if (!displayName) return apiErr('invalid_name', 'Please enter your name (up to 60 characters).', 422);
  const hcp = cleanHandicap(body.handicapIndex);
  if (!hcp.ok) return apiErr('invalid_handicap', 'Handicap index must be between +10 and 54.', 422);
  const label = typeof body.deviceLabel === 'string' ? body.deviceLabel.slice(0, 40) : null;
  const legacyAlias = typeof body.legacyAlias === 'string' && /^[A-Z]{1,12}-\d{4}$/.test(body.legacyAlias)
    ? body.legacyAlias : null;

  const playerId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const token    = newDeviceToken();
  const ts       = nowIso();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO players (id, display_name, handicap_index, status, legacy_alias, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?)`
    ).bind(playerId, displayName, hcp.value, legacyAlias, ts, ts),
    env.DB.prepare(
      `INSERT INTO devices (id, player_id, token_hash, label, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(deviceId, playerId, await sha256Hex(token), label, ts, ts),
  ]);

  return apiOk({
    player: { id: playerId, displayName, handicapIndex: hcp.value },
    deviceId,
    deviceToken: token,
  }, 201);
}

// ── GET /api/me ──────────────────────────────────────────────────
async function apiGetMe(env, auth) {
  const { results } = await env.DB.prepare(
    `SELECT id, label, created_at, last_seen_at FROM devices
      WHERE player_id = ? AND revoked_at IS NULL ORDER BY created_at`
  ).bind(auth.player.id).all();
  return apiOk({
    player: publicPlayer(auth.player),
    deviceId: auth.deviceId,
    devices: results.map(d => ({
      id: d.id, label: d.label, createdAt: d.created_at, lastSeenAt: d.last_seen_at,
      thisDevice: d.id === auth.deviceId,
    })),
  });
}

// ── PATCH /api/me ────────────────────────────────────────────────
async function apiPatchMe(request, env, auth) {
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  if (!body) return apiErr('invalid_json', 'Request body must be JSON.', 400);
  let name = auth.player.display_name;
  let hcpVal = auth.player.handicap_index ?? null;
  if ('displayName' in body) {
    name = cleanDisplayName(body.displayName);
    if (!name) return apiErr('invalid_name', 'Please enter your name (up to 60 characters).', 422);
  }
  if ('handicapIndex' in body) {
    const h = cleanHandicap(body.handicapIndex);
    if (!h.ok) return apiErr('invalid_handicap', 'Handicap index must be between +10 and 54.', 422);
    hcpVal = h.value;
  }
  await env.DB.prepare('UPDATE players SET display_name = ?, handicap_index = ?, updated_at = ? WHERE id = ?')
    .bind(name, hcpVal, nowIso(), auth.player.id).run();
  return apiOk({ player: { id: auth.player.id, displayName: name, handicapIndex: hcpVal } });
}

// ── POST /api/invites/friend ─────────────────────────────────────
// Body (optional): { fresh: true } revokes any open code and issues a new one.
async function apiCreateFriendInvite(request, env, auth, url) {
  const { body } = await readJson(request);
  const fresh = !!body?.fresh;
  const me = auth.player.id;
  const ts = nowIso();

  if (!fresh) {
    const open = await env.DB.prepare(
      `SELECT code, expires_at FROM invites
        WHERE created_by_player_id = ? AND type = 'friend' AND status = 'active' AND expires_at > ?
        ORDER BY created_at DESC LIMIT 1`
    ).bind(me, new Date(Date.now() + FRIEND_REUSE_MIN * 1000).toISOString()).first();
    if (open) return apiOk(inviteView('friend', open.code, open.expires_at));
  } else {
    await env.DB.prepare(
      `UPDATE invites SET status = 'revoked', revoked_at = ?
        WHERE created_by_player_id = ? AND type = 'friend' AND status = 'active'`
    ).bind(ts, me).run();
  }

  if (!(await rateLimit(env, 'friend_invite:' + me, 20, 86400))) return tooMany();

  const expiresAt = new Date(Date.now() + FRIEND_INVITE_TTL * 1000).toISOString();
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newInviteCode();
    // Free the code if an old row still says 'active' but has expired.
    await env.DB.prepare(
      `UPDATE invites SET status = 'expired' WHERE code = ? AND status = 'active' AND expires_at <= ?`
    ).bind(code, ts).run();
    try {
      await env.DB.prepare(
        `INSERT INTO invites (id, code, type, created_by_player_id, status, max_uses, use_count, expires_at, created_at)
         VALUES (?, ?, 'friend', ?, 'active', 1, 0, ?, ?)`
      ).bind(crypto.randomUUID(), code, me, expiresAt, ts).run();
      return apiOk(inviteView('friend', code, expiresAt), 201);
    } catch (e) {
      if (!/UNIQUE/i.test(e?.message ?? '')) throw e; // collision with an active code: try another
    }
  }
  return apiErr('server_busy', 'Could not create a code. Please try again.', 503);
}

function inviteView(type, code, expiresAt) {
  const prefix = { friend: 'f', tournament: 't', guest_claim: 'c' }[type] ?? 'f';
  return { type, code, url: `${APP_ORIGIN}/${prefix}/${code}`, expiresAt };
}

/** Find the most relevant invite row for a code (active first, else the latest). */
async function findInvite(env, code) {
  return env.DB.prepare(
    `SELECT i.*, p.display_name AS inviter_name, p.status AS inviter_status
       FROM invites i JOIN players p ON p.id = i.created_by_player_id
      WHERE i.code = ?
      ORDER BY (i.status = 'active') DESC, i.created_at DESC LIMIT 1`
  ).bind(code).first();
}

function inviteProblem(inv) {
  if (!inv) return apiErr('invite_not_found', "We couldn't find that code. Check it and try again.", 404);
  if (inv.inviter_status !== 'active') return apiErr('invite_not_found', "We couldn't find that code. Check it and try again.", 404);
  if (inv.status === 'revoked') return apiErr('invite_revoked', 'This code has been cancelled. Ask for a new one.', 410);
  if (inv.status === 'used')    return apiErr('invite_used', 'This code has already been used. Ask for a new one.', 410);
  if (inv.status === 'expired' || Date.parse(inv.expires_at) <= Date.now()) {
    return apiErr('invite_expired', 'This code has expired. Ask for a new one.', 410);
  }
  return null;
}

// ── GET /api/invites/:code ───────────────────────────────────────
async function apiResolveInvite(request, env, ctx, rawCode) {
  const rlKey = 'invite_fail:' + (await clientKey(request));
  if (!(await rateLimit(env, rlKey, 20, 600, { peek: true }))) return tooMany();

  const code = normaliseInviteCode(rawCode);
  const inv = code ? await findInvite(env, code) : null;
  const problem = inviteProblem(inv);
  // Used codes are not "guesses": the person may simply be re-opening their own link.
  if (problem && (!inv || inv.status !== 'used')) await rateLimit(env, rlKey, 20, 600);

  const auth = await authenticate(request, env, ctx);

  // Re-opening a friend link you already accepted: show it as connected, not as an error.
  if (inv && inv.type === 'friend' && inv.status === 'used' && auth && inv.used_by_player_id === auth.player.id) {
    return apiOk({ type: 'friend', inviter: { displayName: inv.inviter_name }, expiresAt: inv.expires_at,
                   alreadyConnected: true, isOwn: false });
  }
  if (problem) return problem;
  if (inv.type !== 'friend') return apiErr('invite_unsupported', 'Please update Leaderboard to use this code.', 422);

  let alreadyConnected = false;
  const isOwn = !!auth && auth.player.id === inv.created_by_player_id;
  if (auth && !isOwn) {
    const [lo, hi] = friendPair(auth.player.id, inv.created_by_player_id);
    alreadyConnected = !!(await env.DB.prepare(
      'SELECT 1 FROM friendships WHERE player_low_id = ? AND player_high_id = ?').bind(lo, hi).first());
  }
  return apiOk({
    type: 'friend',
    inviter: { displayName: inv.inviter_name },
    expiresAt: inv.expires_at,
    alreadyConnected,
    isOwn,
  });
}

// ── POST /api/invites/:code/accept ───────────────────────────────
async function apiAcceptFriendInvite(request, env, auth, rawCode) {
  const code = normaliseInviteCode(rawCode);
  if (!code) return apiErr('invite_not_found', "We couldn't find that code. Check it and try again.", 404);
  const inv = await findInvite(env, code);
  const me = auth.player.id;

  if (inv && inv.type !== 'friend' && !inviteProblem(inv)) {
    return apiErr('invite_unsupported', 'Please update Leaderboard to use this code.', 422);
  }

  const inviterView = async () => {
    const p = await env.DB.prepare('SELECT id, display_name, handicap_index FROM players WHERE id = ?')
      .bind(inv.created_by_player_id).first();
    return publicPlayer(p);
  };

  // Idempotent retry by the same person (double-tap, flaky network).
  if (inv && inv.status === 'used' && inv.used_by_player_id === me) {
    return apiOk({ friend: await inviterView(), alreadyConnected: true });
  }
  const problem = inviteProblem(inv);
  if (problem) return problem;
  if (inv.created_by_player_id === me) {
    return apiErr('own_invite', "That's your own code. Show it to your friend so they can scan it.", 409);
  }

  const [lo, hi] = friendPair(me, inv.created_by_player_id);
  const existing = await env.DB.prepare(
    'SELECT 1 FROM friendships WHERE player_low_id = ? AND player_high_id = ?').bind(lo, hi).first();
  if (existing) return apiOk({ friend: await inviterView(), alreadyConnected: true });

  const ts = nowIso();
  // One transaction: consume the code only if still active, and add the friendship only if we consumed it.
  const [upd] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE invites SET status = 'used', use_count = use_count + 1, used_by_player_id = ?, used_at = ?
        WHERE id = ? AND status = 'active' AND expires_at > ?`
    ).bind(me, ts, inv.id, ts),
    env.DB.prepare(
      `INSERT OR IGNORE INTO friendships (player_low_id, player_high_id, created_at)
       SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM invites WHERE id = ? AND status = 'used' AND used_by_player_id = ?)`
    ).bind(lo, hi, ts, inv.id, me),
  ]);
  if (!upd?.meta?.changes) {
    // Someone else used it a moment ago.
    return apiErr('invite_used', 'This code has already been used. Ask for a new one.', 410);
  }
  return apiOk({ friend: await inviterView(), alreadyConnected: false });
}

// ── POST /api/invites/:code/revoke ───────────────────────────────
async function apiRevokeInvite(env, auth, rawCode) {
  const code = normaliseInviteCode(rawCode);
  if (!code) return apiErr('invite_not_found', 'Invite not found.', 404);
  const res = await env.DB.prepare(
    `UPDATE invites SET status = 'revoked', revoked_at = ?
      WHERE code = ? AND status = 'active' AND created_by_player_id = ?`
  ).bind(nowIso(), code, auth.player.id).run();
  if (!res.meta?.changes) return apiErr('invite_not_found', 'Invite not found.', 404);
  return apiOk({ revoked: true });
}

// ── GET /api/friends ─────────────────────────────────────────────
async function apiListFriends(env, auth) {
  const me = auth.player.id;
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.display_name, p.handicap_index, f.created_at AS since
       FROM friendships f
       JOIN players p ON p.id = CASE WHEN f.player_low_id = ?1 THEN f.player_high_id ELSE f.player_low_id END
      WHERE (f.player_low_id = ?1 OR f.player_high_id = ?1) AND p.status = 'active'
      ORDER BY p.display_name COLLATE NOCASE`
  ).bind(me).all();
  return apiOk({ friends: results.map(r => ({ ...publicPlayer(r), since: r.since })) });
}

// ── DELETE /api/friends/:playerId ────────────────────────────────
async function apiRemoveFriend(env, auth, otherId) {
  if (!/^[0-9a-f\-]{36}$/i.test(otherId)) return apiErr('not_found', 'Friend not found.', 404);
  const [lo, hi] = friendPair(auth.player.id, otherId.toLowerCase());
  await env.DB.prepare('DELETE FROM friendships WHERE player_low_id = ? AND player_high_id = ?').bind(lo, hi).run();
  return apiOk({ removed: true });
}
