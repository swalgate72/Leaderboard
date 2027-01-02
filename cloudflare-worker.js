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
//   GET    /t/:code/live?rev=N         — tournaments: news as it happens (see Live updates)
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
// Phase 2 (cloud backup + recovery code; schema in cloudflare/migrations/0002_cloud_backup.sql):
//   GET    /api/me/backup              — current backup metadata or null (Bearer token)
//   PUT    /api/me/backup              — upload; raw body + X-Backup-* headers;
//                                        409 if another device uploaded since X-Base-Revision
//   GET    /api/me/backup/download     — current backup bytes             (Bearer token)
//   DELETE /api/me/backup              — delete current + kept versions   (Bearer token)
//   POST   /api/recovery/code/create   — new recovery code, shown once    (Bearer token)
//   POST   /api/recovery/code/redeem   — { code } → new device token + a fresh code
//
// Phase 3 (recovery email, device moves, privacy; schema in cloudflare/migrations/0003_recovery_security.sql):
//   Secrets: RESEND_API_KEY, EMAIL_HASH_KEY; text variable EMAIL_FROM. Without them email features are off.
//   GET    /api/health                 — { db, email }
//   DELETE /api/me                     — delete this player's cloud account (Bearer token)
//   GET    /api/me/export              — everything the cloud holds about this player (Bearer token)
//   DELETE /api/me/devices/:id         — sign a device out (own devices only) (Bearer token)
//   POST   /api/me/recovery-email      — { email, move? } → sends a confirmation link (Bearer token). An address on another
//                                        profile needs move: true (schema 0007_recovery_email_moves.sql)
//   DELETE /api/me/recovery-email      — remove the recovery email (Bearer token)
//   POST   /api/recovery-email/check   — { token } → who and which masked email the link is for; changes nothing
//   POST   /api/recovery-email/verify  — { token, move? } from the Confirm button; uses the link up
//   POST   /api/recovery/email/start   — { email } → always the same answer; emails a sign-in code if set up
//   POST   /api/recovery/email/redeem  — { code } → new device token for the existing player
//   POST   /api/me/transfer            — short-lived single-use move code for a new phone (Bearer token)
//   POST   /api/transfer/redeem        — { code } → new device token
// No recovery email address, token or code is ever stored or logged in usable form.
//
// Course requests (schema in cloudflare/migrations/0004_course_requests.sql and 0005_provisional_courses.sql):
//   Optional secret COURSE_KEY (20+ characters, for an assistant that researches courses) and
//   text variable COURSE_ALERT_EMAIL (who is told about requests and courses to validate).
//   POST   /api/course-requests             — { courseName, location, tees?, notes?, requesterName?, email? } (public, rate limited)
//     A course card may carry latitude and longitude (decimal degrees, both or neither): where the course is, for
//     sorting by nearest on the phone. The player's own position is never sent here.
//   GET    /api/course-requests?status=new  — the queue                    (X-Course-Key)
//   GET    /api/course-requests/:id         — one request with its card    (X-Course-Key)
//   PATCH  /api/course-requests/:id         — { status?, handlerNotes?, duplicateOf? } (X-Course-Key)
//   POST   /api/course-requests/:id/course  — { course, sourceNotes?, handlerNotes? }, checked and saved as provisional (X-Course-Key)
//   GET    /api/course-requests/:id/reports/:reportId/photo — a card photo (X-Course-Key)
//   GET    /api/my-courses                  — provisional courses this player asked for (Bearer token)
//   POST   /api/my-courses/:id/check        — { version }: looks right (Bearer token)
//   POST   /api/my-courses/:id/report       — { version, tee?, hole?, note, photo? }: something's wrong (Bearer token)
//   GET    /courses/logo/:version            — a club's logo, for a course whose `logo` is that version (public)
//   GET    /courses/catalogue?rev=          — the whole library, or { unchanged: true } (public)
//
// Course Admin (schema in cloudflare/migrations/0006_admin_login.sql). Secret ADMIN_EMAIL: where the first account's
// set-up link goes. Called by the admin pages through ldrbd.app/admin-api/*, with a session cookie:
//   /admin-api/auth/*     — sign in (email, password, emailed code), assistant sign-in, set-up and reset links, sign out
//   /admin-api/account/*  — settings: password, sessions, assistant tokens, audit list
//   /admin-api/courses, /course-requests, /tournaments, /live, /flags, /clubs, /kv-list, /kv-get — see ADMIN_ROUTES for each one and who may use it
//
// Club Admin and Society Admin (see CLUB ADMIN at the end; its tables are made by themselves). Called by ldrbd.app/club and /society:
//   /club-api/auth/*      — sign in (email, password, emailed code), invitation and reset links, sign out
//   /club-api/clubs/:id/* — members, staff, courses, comps, t (the tournament routes), teams, brand, reports, activity
// ================================================================

// ── CORS headers ─────────────────────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Course-Key, X-Organiser-Secret, X-Cup-Keys, ' +
    'X-Backup-Id, X-Base-Revision, X-Schema-Version, X-App-Version, X-Checksum-Sha256, X-Backup-Encoding, X-Data-Bytes, X-Force',
  'Access-Control-Max-Age': '86400',   // or every score sent has to ask first if it may be
  'Access-Control-Expose-Headers': 'X-Backup-Id, X-Backup-Revision, X-Backup-Encoding, X-Checksum-Sha256, X-Schema-Version, X-Created-At, X-Data-Bytes',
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

// ── Organiser auth ───────────────────────────────────────────────
// The organiser's device sends X-Organiser-Secret (the raw 16-char secret).
// We SHA-256 it and compare against the hash stored in the tournament record.
async function isOrganiser(request, tournRecord) {
  if (caTrust.has(request)) return true;   // from Club Admin, which has checked who it is (see caProxy)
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

    // ── Phase 1: D1-backed identity + invite API, and the signed-in admin API ──
    if (path.startsWith('/api/') || path.startsWith('/admin-api/') || path.startsWith('/club-api/')) {
      try {
        if (path.startsWith('/club-api/')) return await handleClubApi(request, env, ctx, url, path, method);
        if (path.startsWith('/admin-api/')) return await handleAdminApi(request, env, ctx, url, path, method);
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

    // GET /courses/catalogue — the whole library, for phones to keep in step with
    if (method === 'GET' && path === '/courses/catalogue') {
      return handleCatalogue(env, url);
    }

    // GET /courses/logo/:version — a club's logo
    if (method === 'GET' && path.startsWith('/courses/logo/')) return courseLogo(env, path.slice(14));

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

    // The old admin routes. The shared admin key opens nothing any more.
    if (path.startsWith('/admin/')) {
      return err('The admin key is no longer used. Sign in at ldrbd.app/admin.', 401);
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
      return handleScoresPut(path.split('/')[2].toUpperCase(), request, env, ctx);
    }

    // ── GET /scores/:code — retrieve all group scores for a game ──
    if (method === 'GET' && path.startsWith('/scores/') && path.split('/').length === 3) {
      return handleScoresGet(path.split('/')[2].toUpperCase(), env);
    }

    // ── Tournaments, from build 20261223p on (see TOURNAMENTS 2) ──
    if (path === '/t' || path.startsWith('/t/')) return handleT2(request, env, ctx, method, path);

    // ── Tournament routes ─────────────────────────────────────────
    // Older tournaments only. Kept so ones already running still open.

    // POST /tournament — create a new tournament
    if (method === 'POST' && path === '/tournament') {
      return await accessStop(request, env, ctx, 'tournament') ?? handleTournamentCreate(request, env);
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

async function handleCourseList(request, env, url, full = false) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const q       = (url.searchParams.get('q') ?? '').toLowerCase().trim();
  const cursor  = url.searchParams.get('cursor') ?? undefined;
  const limit   = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 200);

  const show = full ? c => c : publicCourse;

  // A search looks through the whole library, not just the first page
  if (q) {
    const hit = c => [c.name, c.location, c.town, c.country].some(v => String(v ?? '').toLowerCase().includes(q));
    return json({ courses: (await allCourses(env, 'course:approved:')).filter(hit).map(show), cursor: null, complete: true });
  }

  // List all approved keys
  const listResult = await env.COURSE_LIBRARY.list({ prefix: 'course:approved:', cursor, limit });
  const keys       = listResult.keys.map(k => k.name);

  // Fetch each course
  const courses = await Promise.all(
    keys.map(k => env.COURSE_LIBRARY.get(k, { type: 'json' }))
  );

  return json({
    courses:    courses.filter(Boolean).map(show),
    cursor:     listResult.list_complete ? null : listResult.cursor,
    complete:   listResult.list_complete,
  });
}

async function handleCourseGet(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const course = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!course) return err('Course not found', 404);
  return json(publicCourse(course));
}

/**
 * Where a course is, from a card: { latitude, longitude } in decimal degrees, or {} when neither is given
 * (missing or null, so a card without them never blanks the ones we hold). Problems are added to the list.
 */
function coursePosition(input, problems) {
  for (const [k, right] of [['lat', 'latitude'], ['lng', 'longitude'], ['lon', 'longitude'], ['long', 'longitude']]) {
    if (input?.[k] !== undefined && input[right] === undefined) problems.push(`use ${right}, not ${k}`);
  }
  const latitude = input?.latitude ?? null, longitude = input?.longitude ?? null;
  if (latitude === null && longitude === null) return {};
  const ok = (v, most) => typeof v === 'number' && Math.abs(v) <= most;
  if (!ok(latitude, 90)) problems.push('latitude must be a number from -90 to 90, sent together with longitude');
  if (!ok(longitude, 180)) problems.push('longitude must be a number from -180 to 180, sent together with latitude');
  return { latitude, longitude };
}
const POSITION = c => (c?.latitude != null && c?.longitude != null ? { latitude: c.latitude, longitude: c.longitude } : {});

// A club's logo. The course holds its version, the first 12 characters of the picture's hash, and the picture is in KV
// under course-logo:<version>, so an address never changes what it shows. Like the position, it isn't part of the card.
const LOGO = c => (/^[0-9a-f]{12}$/.test(c?.logo ?? '') ? { logo: c.logo } : {});
async function courseLogo(env, ver) {
  return pictureAnswer(LOGO({ logo: ver }).logo && await env.COURSE_LIBRARY?.get('course-logo:' + ver));
}
// PUT /admin-api/courses/logo — { data }: keeps a picture and answers { logo } to save with a course
async function handleAdminLogo(request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const { body, tooLarge } = await readJson(request, CLUB_ART + 2000);
  if (tooLarge) return apiErr('payload_too_large', 'That picture is too big.', 413);
  if (!clubPicture(body?.data)) return apiErr('invalid_picture', 'Use a PNG, JPG or WebP picture.', 422);
  const logo = (await sha256Hex(body.data)).slice(0, 12);
  await env.COURSE_LIBRARY.put('course-logo:' + logo, body.data);
  return apiOk({ logo });
}

/** What an admin's change does to a course. Its position isn't part of the card, so moving only that is not a new version. */
function mergeCourse(existing, updates) {
  const problems = [], sent = coursePosition(updates, problems);
  if (updates?.logo != null && !LOGO(updates).logo) problems.push('logo must be one that was uploaded');
  if (problems.length) return { problems };
  const { latitude, longitude, logo: _l, ...rest } = { ...existing, ...updates };
  const cleared = updates?.latitude === null && updates?.longitude === null;
  const card = c => JSON.stringify([c.name, c.location ?? null, c.town ?? null, c.country ?? null, (c.tees ?? []).map(({ color, ...t }) => t)]);   // a colour is not part of the card
  return { course: { ...rest, ...(cleared ? {} : { ...POSITION(existing), ...sent }), ...LOGO(updates?.logo === undefined ? existing : updates) }, sameCard: card(existing) === card(rest) };
}

async function handleCourseSubmit(request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); }
  catch { return err('Invalid JSON'); }

  // Basic validation
  if (!body.name || typeof body.name !== 'string') return err('name required');
  if (!Array.isArray(body.tees) || body.tees.length === 0) return err('tees array required');

  const problems = [], position = coursePosition(body, problems);
  if (problems.length) return err(problems.join('. '), 422);

  const id = genCourseId();
  const record = {
    id,
    name:         body.name.trim(),
    location:     body.location ?? null,
    town:         body.town     ?? null,
    country:      body.country  ?? null,
    ...position,
    tees:         body.tees,
    status:       'pending',
    submittedAt:  body.submittedAt ?? new Date().toISOString(),
    approvedAt:   null,
    version:      1,
    ...(typeof body.editOf === 'string' ? { editOf: body.editOf.slice(0, 40) } : {}),   // a suggested change to a library course
  };

  await env.COURSE_LIBRARY.put('course:pending:' + id, JSON.stringify(record));
  await libraryChanged(env);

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

  // A suggested change updates the course it was made to, rather than adding a second one
  const old = pending.editOf ? await env.COURSE_LIBRARY.get('course:approved:' + pending.editOf, { type: 'json' }) : null;
  const { editOf, ...course } = { ...pending, ...overrides };
  const ts = new Date().toISOString();
  const approved = old
    ? { ...old, name: course.name, location: course.location, town: course.town ?? old.town, country: course.country ?? old.country, ...POSITION(course), ...LOGO(course), tees: course.tees, version: (old.version ?? 1) + 1, updatedAt: ts }
    : { ...course, id, status: 'approved', approvedAt: ts };
  await env.COURSE_LIBRARY.put('course:approved:' + approved.id, JSON.stringify(approved));
  await env.COURSE_LIBRARY.delete('course:pending:' + id);
  if (old) await keepVersions(env, old, approved);
  await catalogueChanged(env, approved.id, approved);

  return json({ id: approved.id, status: 'approved', version: approved.version });
}

async function handleAdminEdit(id, request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const existing = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!existing) return err('Approved course not found', 404);

  let updates;
  try { updates = await request.json(); }
  catch { return err('Invalid JSON'); }

  const { course, sameCard, problems } = mergeCourse(existing, updates);
  if (problems) return apiErr('invalid_course', problems.join('. '), 422, { problems });
  const looks = c => JSON.stringify([POSITION(c), LOGO(c), (c.tees ?? []).map(t => t.color ?? null)]);
  const moved = sameCard && looks(existing) !== looks(course);   // a new position, logo or tee colour is not a corrected card
  const updated = {
    ...course,
    id,                                   // id is immutable
    status:    'approved',                // status is immutable via this route
    version:   (existing.version ?? 1) + (moved ? 0 : 1),
    updatedAt: new Date().toISOString(),
  };

  await env.COURSE_LIBRARY.put('course:approved:' + id, JSON.stringify(updated));
  if (!moved) await keepVersions(env, existing, updated);
  await catalogueChanged(env, id, updated);

  return json({ id, version: updated.version });
}

// POST /admin-api/courses/positions — { positions: [{ id, latitude, longitude }] }
// Fills in approved courses that have no position yet. One that has is left alone, and so is everything else on the card.
async function handleAdminPositions(request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const { body } = await readJson(request, 64 * 1024);
  const list = Array.isArray(body?.positions) ? body.positions.slice(0, 200) : [], problems = [];
  for (const p of list) if (!('latitude' in coursePosition(p, problems))) problems.push(`${p?.id}: no position`);
  if (!list.length || problems.length) return apiErr('invalid_positions', problems.join('. ') || 'Nothing to add.', 422, { problems });
  const added = [];
  for (const { id, latitude, longitude } of list) {
    const c = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
    if (!c || 'latitude' in POSITION(c)) continue;
    const next = { ...c, latitude, longitude };
    await env.COURSE_LIBRARY.put('course:approved:' + id, JSON.stringify(next));
    added.push(next);
  }
  // One write to the catalogue for all of them: KV allows one a second to the same key
  if (added.length) {
    const now = await env.COURSE_LIBRARY.get(CATALOGUE, { type: 'json' }), ids = new Set(added.map(c => c.id));
    const rest = (now?.courses ?? await allCourses(env, 'course:approved:')).filter(c => !ids.has(c.id));
    await saveCatalogue(env, [...rest, ...added], Date.now() + 120e3);
    await libraryChanged(env);
    for (const c of added.slice(0, 10)) await caCourseSaved(env, c.id, c);
  }
  return apiOk({ added: added.map(c => c.id) });
}

async function handleAdminEditPending(id, request, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);

  const existing = await env.COURSE_LIBRARY.get('course:pending:' + id, { type: 'json' });
  if (!existing) return err('Pending course not found', 404);

  let updates;
  try { updates = await request.json(); }
  catch { return err('Invalid JSON'); }

  const { course, problems } = mergeCourse(existing, updates);
  if (problems) return apiErr('invalid_course', problems.join('. '), 422, { problems });
  const updated = {
    ...course,
    id,
    editOf:    existing.editOf,           // which library course it changes was settled when it was sent
    status:    'pending',
    updatedAt: new Date().toISOString(),
  };

  await env.COURSE_LIBRARY.put('course:pending:' + id, JSON.stringify(updated));
  await libraryChanged(env);

  return json({ id });
}

async function handleAdminDeletePending(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const existing = await env.COURSE_LIBRARY.get('course:pending:' + id, { type: 'json' });
  if (!existing) return err('Pending course not found', 404);
  await env.COURSE_LIBRARY.delete('course:pending:' + id);
  await libraryChanged(env);
  return json({ id, deleted: true });
}

async function handleAdminDeleteApproved(id, env) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  const existing = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
  if (!existing) return err('Approved course not found', 404);
  await env.COURSE_LIBRARY.delete('course:approved:' + id);
  await catalogueChanged(env, id, null);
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
// From build 20270101a each group's scores are also in D1 (score_now), which never answers with an old copy, and every
// save is noted in t2_changes. So live.html can follow GET /t/<CODE>/live the way a tournament board does.
const SCORE_TABLES = [
  `CREATE TABLE IF NOT EXISTS score_now (code TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (code, k))`,
  `CREATE INDEX IF NOT EXISTS idx_score_now_at ON score_now (at)`,
];
let scoresMade = false;
async function scoresReady(env) {
  if (!await liveReady(env)) return false;
  if (scoresMade) return true;
  try { await env.DB.batch(SCORE_TABLES.map(s => env.DB.prepare(s))); scoresMade = true; } catch (e) { console.error('score tables', e); }
  return scoresMade;
}

async function handleScoresPut(code, request, env, ctx) {
  if (!env.GAMES) return err('KV not configured', 503);

  let body;
  try { body = await request.json(); } catch { return err('Invalid JSON'); }

  const rounds = body.rounds;
  if (!Array.isArray(rounds) || rounds.length === 0) return err('rounds array required');

  // Store each group's scores separately so multiple groups can push independently.
  // Key includes round number so tournament rounds never overwrite each other.
  const kept = [], live = /^[A-Z0-9]{6}$/.test(code) && await scoresReady(env);
  await Promise.all(rounds.map(async r => {
    const roundNum = r.round ?? 1;
    const groupId  = String(r.group ?? 'default').slice(0, 60);
    const record = {
      code,
      round:     roundNum,
      group:     groupId,
      players:   r.players ?? [],
      updatedAt: new Date().toISOString(),
    };
    const key = `scores:${code}:r${roundNum}:${groupId}`, text = JSON.stringify(record);
    const copy = () => env.GAMES.put(key, text, { expirationTtl: SCORES_TTL });
    if (!live) return copy();
    await cupRun(env, 'INSERT INTO score_now (code, k, v, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (code, k) DO UPDATE SET v = excluded.v, at = excluded.at', code, key, text, Date.now()).run();
    kept.push(copy);
  }));
  if (live) {
    await liveTell(env, code, '*').catch(e => console.error('live tell', e && e.message));
    // KV takes longer, and refuses more than one save a second. Nobody waits for it.
    const second = Promise.all([...kept.map(f => f()), cupRun(env, 'DELETE FROM score_now WHERE at < ?', Date.now() - SCORES_TTL * 1000).run()]).catch(e => console.error('scores kv copy', e && e.message));
    if (ctx?.waitUntil) ctx.waitUntil(second); else await second;
  }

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

  // Read before the scores, so that a change made meanwhile is never missed
  const found = new Map();
  let rev = null;
  if (await scoresReady(env)) {
    const [last, rows] = (await env.DB.batch([cupRun(env, 'SELECT MAX(id) AS id FROM t2_changes WHERE code = ?', code), cupRun(env, 'SELECT k, v FROM score_now WHERE code = ?', code)])).map(x => x.results);
    rev = last[0]?.id ?? 0;
    rows.forEach(x => found.set(x.k, JSON.parse(x.v)));
  }

  // List all group entries for this code. A group saved before D1 had them is only here.
  const listResult = await env.GAMES.list({ prefix: `scores:${code}:` });
  if (!listResult.keys.length && !found.size) return err('No scores found for this code', 404);

  await Promise.all(listResult.keys.filter(k => !found.has(k.name)).map(async k => found.set(k.name, await env.GAMES.get(k.name, { type: 'json' }))));
  const records = [...found].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, v]) => v);

  return json({ rounds: records.filter(Boolean), ...(rev != null ? { rev } : {}) });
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
// TOURNAMENTS 2
// ================================================================
// In KV (binding GAMES), and from build 20261230g in D1 too (see Live updates), all under their own keys, so older tournaments are untouched:
//   t2:<CODE>                      the tournament, its rounds and groups
//   t2:<CODE>:players              players, saved by the organiser
//   t2:<CODE>:joined               { [playerId]: { at, name?, hcp? } } — who has opened the link.
//                                  name and hcp only for someone the organiser had not listed
//   t2:<CODE>:claim:<round>:<group>  which phone is scoring a group
//   t2:<CODE>:card:<round>:<group>   that group's scores
//   t2:<CODE>:closed:<round>       every card, frozen when the round was closed
//   t2:<CODE>:pick:<round>:<team>:<turn>   Ryder Cup: a captain's pairings, in order of play. Never sent to
//                                  anyone but that captain. Once both teams are in, the round's groups are made
//                                  from them. Unlocking raises the turn, so an old pick can't come back.
//   With the dual-scorer check on, both scorers' cards are in D1. See Dual-scorer check.
//   A Ryder Cup whose captains recruit keeps its people in D1 instead of :players and :joined. See Ryder Cup squads.
//   t2del:<CODE>:<time>            an organiser deleted it for everyone then. The tournament keeps deletedAt and
//                                  can be restored by an organiser for 60 days. t2tidy clears up after that.
// The order, countback and handicap changes are worked out in the app (js/standings.js).
// The organiser's secret and each scorer's id are stored only as SHA-256.

const T2_TTL        = 400 * 24 * 3600;
const T2_DELETED    = 60 * 24 * 3600;   // js/tourn-history.js counts the same 60 days
const T2_MAX_BODY   = 200 * 1024;
const T2_MAX_CARD   = 60 * 1024;
const T2_MAX_PEOPLE = 144;
const T2_MAX_ROUNDS = 12;
const T2_ID         = /^P-[a-z0-9]{8}$/;
const T2_GROUP      = /^g\d{1,2}$/;

const t2fail = (code, message, status = 400, extra = {}) => json({ error: message, code, ...extra }, status);
const t2get  = (env, key) => env.GAMES.get('t2:' + key, { type: 'json' });
const t2put  = (env, key, value) => env.GAMES.put('t2:' + key, JSON.stringify(value), { expirationTtl: T2_TTL });
const t2text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, max);
const t2hcp  = v => (Number.isFinite(Number(v)) ? Math.min(54, Math.max(-10, Math.round(Number(v) * 10) / 10)) : 0);
const t2same = name => t2text(name, 40).toLowerCase().replace(/\s+/g, ' ');

async function t2body(request, max) {
  const text = await request.text();
  if (text.length > max) return null;
  try { const b = JSON.parse(text); return b && typeof b === 'object' && !Array.isArray(b) ? b : null; } catch { return null; }
}

function t2players(list) {
  if (!Array.isArray(list) || list.length > T2_MAX_PEOPLE) return null;
  const seen = new Set(), out = [];
  for (const p of list) {
    const name = t2text(p?.name, 40);
    if (!T2_ID.test(p?.id ?? '') || !name || seen.has(p.id)) return null;
    seen.add(p.id);
    out.push({ id: p.id, name, hcp: t2hcp(p.hcp), adj: t2hcp(p.adj ?? p.hcp), from: Math.max(1, parseInt(p.from, 10) || 1),
      ...(Array.isArray(p.changes) ? { changes: p.changes.slice(-T2_MAX_ROUNDS * 2).map(c => ({ n: parseInt(c?.n, 10) || 0, before: t2hcp(c?.before), after: t2hcp(c?.after), auto: !!c?.auto })) } : {}) });
  }
  return out;
}

// ── Ryder Cup ─────────────────────────────────────────────────────
// t.cup = { teams: { blue, red }, out: [ids withdrawn], hashes: { blue, red } }. A match is a group whose
// players are Blue's first, then Red's. js/cup.js has the same sums for the app.
const T2_CUP_GAMES = { singles: 1, betterball: 2, foursomes: 2, greensomes: 2, scramble: 2, shamble: 2, stableford: 1, stablefordpairs: 2 };
const T2_TEAMS = ['blue', 'red'];

function t2cup(c) {
  const min = parseInt(c?.min, 10) || 0;
  if (min) {   // the teams' players and captains are kept in D1: see Ryder Cup squads
    const teams = {};
    for (const k of T2_TEAMS) { const name = t2text(c.teams?.[k]?.name, 24); if (!name) return null; teams[k] = { name, short: t2text(c.teams[k].short, 4).toUpperCase() || name.slice(0, 3).toUpperCase(), players: [], captain: null, turn: 0, ...(c.club && /^#[0-9a-f]{6}$/.test(c.teams[k].colour ?? '') ? { colour: c.teams[k].colour } : {}) }; }
    return { teams, out: [], hashes: {}, min: Math.min(T2_MAX_PEOPLE / 2, Math.max(1, min)), locked: !!c.locked, ...(c.club ? { club: true, sponsor: { name: t2text(c.sponsor?.name, 40) } } : {}) };
  }
  const seen = new Set(), teams = {};
  for (const k of T2_TEAMS) {
    const x = c?.teams?.[k], players = x?.players;
    if (!x || !Array.isArray(players) || players.length > T2_MAX_PEOPLE) return null;
    for (const id of players) { if (!T2_ID.test(id) || seen.has(id)) return null; seen.add(id); }
    const name = t2text(x.name, 24);
    if (!name || !/^[0-9a-f]{64}$/.test(c.hashes?.[k] ?? '')) return null;
    const cap = x.captain ? { id: T2_ID.test(x.captain.id ?? '') ? x.captain.id : null, name: t2text(x.captain.name, 40) } : null;
    teams[k] = { name, short: t2text(x.short, 4).toUpperCase() || name.slice(0, 3).toUpperCase(), players, captain: cap?.name ? cap : null, turn: Math.max(0, parseInt(x.turn, 10) || 0) };
  }
  return { teams, out: (Array.isArray(c.out) ? c.out : []).filter(id => T2_ID.test(id)).slice(0, T2_MAX_PEOPLE), hashes: { blue: c.hashes.blue, red: c.hashes.red } };
}
const t2team = (t, k) => t.cup.teams[k].players.filter(id => !t.cup.out.includes(id));
const t2need = (t, r) => { const size = T2_CUP_GAMES[r.game]; return size * Math.floor((t.cup.min || Math.min(...T2_TEAMS.map(k => t2team(t, k).length))) / size); };
const t2pickKey = (code, r, team, turn = r.turns?.[team] ?? 0) => `${code}:pick:${r.n}:${team}:${turn}`;
// Whether these players can be this team's pairings: the right number, all in the team, nobody twice
const t2pickOk = (t, r, team, ids) => { const own = new Set(t2team(t, team)); return Array.isArray(ids) && ids.length > 0 && ids.length === t2need(t, r) && new Set(ids).size === ids.length && ids.every(id => own.has(id)); };

// Picks that still count: the team or the format may have changed since they were sent
// A change to a Club Match from a phone never changes what kind it is, or the pictures, which have their own route
const clubKeep = (was, c) => (!was.club ? c : { ...c, club: true, teams: Object.fromEntries(T2_TEAMS.map(k => [k, { ...c.teams[k], ...(was.teams[k].colour && !c.teams[k].colour ? { colour: was.teams[k].colour } : {}), ...(was.teams[k].crest ? { crest: was.teams[k].crest } : {}) }])), sponsor: { name: c.sponsor?.name ?? was.sponsor?.name ?? '', ...(was.sponsor?.art ? { art: was.sponsor.art } : {}) } });
const t2held = (t, r, team, p) => !!p && p.game === r.game && t2pickOk(t, r, team, p.ids);

// Fill in the matches of any round both captains have picked, and note who is in for the rest
async function t2reveal(env, code, t) {
  if (!t?.cup) return t;
  t = await cupFill(env, code, t);
  const picks = {};
  const rounds = await Promise.all(t.rounds.map(async r => {
    if (r.status === 'closed' || r.groups.length) return r;
    const [blue, red] = (await Promise.all(T2_TEAMS.map(k => t2get(env, t2pickKey(code, r, k))))).map((p, i) => (t2held(t, r, T2_TEAMS[i], p) ? p.ids : null));
    if (!blue || !red) { picks[r.n] = { blue: !!blue, red: !!red }; return r; }
    const size = T2_CUP_GAMES[r.game], groups = [];
    for (let i = 0; i < blue.length; i += size) groups.push({ id: `g${i / size + 1}`, time: '', players: [...blue.slice(i, i + size), ...red.slice(i, i + size)] });
    return { ...r, groups };
  }));
  return { ...t, rounds, picks };
}
const t2captain = async (env, code, t, key) => {
  const h = key && t.cup ? await sha256Hex(t2text(key, 80)) : null;
  if (h && squads(t)) {
    const row = await cupRun(env, 'SELECT role, who FROM cup_keys WHERE key_hash = ? AND code = ?', h, code).first();
    return !row ? null : row.role === 'captain' ? row.who : await clubAssists(env, code, t, row.who);
  }
  return h ? T2_TEAMS.find(k => t.cup.hashes[k] === h) ?? null : null;
};

function t2rounds(list) {
  if (!Array.isArray(list) || !list.length || list.length > T2_MAX_ROUNDS) return null;
  const out = [];
  for (const [i, r] of list.entries()) {
    const groups = Array.isArray(r?.groups) ? r.groups : [], placed = new Set(), ids = new Set();
    if (groups.length > T2_MAX_PEOPLE / 2) return null;
    for (const g of groups) {
      if (!T2_GROUP.test(g?.id ?? '') || ids.has(g.id) || !Array.isArray(g.players) || g.players.length > 4) return null;
      ids.add(g.id);
      for (const p of g.players) { if (!T2_ID.test(p) || placed.has(p)) return null; placed.add(p); }
    }
    const c = r.course, tee = c?.tee;
    const nums = a => (Array.isArray(a) && a.length <= 18 ? a.map(n => Number(n) || 0) : []);
    out.push({
      n: i + 1, status: r.status === 'closed' ? 'closed' : 'open',
      holes: ['front9', 'back9'].includes(r.holes) ? r.holes : 18, date: /^\d{4}-\d\d-\d\d$/.test(r.date ?? '') ? r.date : null,
      course: c && tee ? { id: t2text(c.id, 80), name: t2text(c.name, 80), ...(c.sharedId ? { sharedId: t2text(c.sharedId, 40) } : {}), ...(c.version ? { version: parseInt(c.version, 10) || 1 } : {}), ...(c.provisional ? { provisional: true } : {}), ...LOGO(c),
        tee: { name: t2text(tee.name, 40), ...(teeColour(tee.color) ? { color: teeColour(tee.color) } : {}), par: nums(tee.par), si: nums(tee.si), ...(Array.isArray(tee.yards) ? { yards: nums(tee.yards) } : {}), courseRating: Number(tee.courseRating) || null, slopeRating: Number(tee.slopeRating) || null } } : null,
      groups: groups.map(g => ({ id: g.id, time: /^\d\d:\d\d$/.test(g.time ?? '') ? g.time : '', players: g.players,
        ...(['blue', 'red', 'half'].includes(g.award?.to) ? { award: { to: g.award.to, note: t2text(g.award.note, 80) } } : {}) })),
      ...(T2_CUP_GAMES[r.game] ? { game: r.game, turns: Object.fromEntries(T2_TEAMS.map(k => [k, Math.max(0, parseInt(r.turns?.[k], 10) || 0)])) } : {}),
      ...(r.closedAt ? { closedAt: Number(r.closedAt) || 0 } : {}),
    });
  }
  return out;
}

const SEE = ['org', 'captain', 'scorer'];
function t2settings(s) {
  if (!s || typeof s !== 'object' || !/^[a-z0-9]{2,20}$/.test(s.game ?? '')) return null;
  const holes = a => (Array.isArray(a) ? [...new Set(a.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 18))] : []);
  const pick = (v, ok, other) => (ok.includes(v) ? v : other);
  const num  = (v, lo, hi) => (v == null || !Number.isFinite(Number(v)) ? null : Math.min(hi, Math.max(lo, Math.round(Number(v)))));
  return {
    game: s.game, mode: pick(s.mode, ['stableford', 'stroke'], null), size: num(s.size, 2, 4) ?? 4,
    pct: num(s.pct, 0, 100) ?? 100, basis: pick(s.basis, ['course', 'index'], 'course'), method: pick(s.method, ['average', 'weighted'], 'average'),
    count: num(s.count, 1, 2) ?? 1, minDrives: num(s.minDrives, 1, 9), relief: pick(s.relief, ['club1', 'club2', 'card'], 'club1'),
    drives: num(s.drives, 1, 9), drives3: num(s.drives3, 1, 9),
    change: pick(s.change, ['off', 'hand', 'auto'], 'off'), ties: pick(s.ties, ['countback', 'share'], 'countback'), lock: pick(s.lock, ['closed', 'finished'], 'closed'), dual: s.dual === true,
    ld: holes(s.ld), ntp: holes(s.ntp),
    // A Club Match or Ryder Cup: who sees scores before a round is closed (left out = everyone), and who gets the result by email
    ...(SEE.includes(s.see) ? { see: s.see } : {}), ...(s.mailCaps === false ? { mailCaps: false } : {}), ...(s.mailAsst === false ? { mailAsst: false } : {}),
  };
}

// What the organiser can set, checked. Only the fields that were sent.
function t2fields(b) {
  const out = {};
  if ('name' in b) { out.name = t2text(b.name, 60); if (!out.name) return null; }
  if ('desc' in b) out.desc = t2text(b.desc, 300);
  ['starts', 'ends'].forEach(k => { if (k in b) out[k] = /^\d{4}-\d\d-\d\d$/.test(b[k] ?? '') ? b[k] : null; });
  if ('organiser' in b) out.organiser = t2text(b.organiser, 40);
  if ('settings' in b) { out.settings = t2settings(b.settings); if (!out.settings) return null; }
  if ('rounds' in b) { out.rounds = t2rounds(b.rounds); if (!out.rounds) return null; }
  if ('cup' in b) { out.cup = t2cup(b.cup); if (!out.cup) return null; }
  if ('status' in b) out.status = b.status === 'finished' ? 'finished' : 'open';
  return out;
}

const t2strip = card => { const { state: _s, per: _p, scorerHash: _h, ...rest } = card; return rest; };

async function t2cards(env, code, t, n, keepAll = false) {
  const r = t.rounds.find(x => x.n === n), out = {};
  await Promise.all((r?.groups ?? []).map(async g => {
    const c = await t2get(env, `${code}:card:${n}:${g.id}`);
    if (c) out[g.id] = keepAll ? c : t2strip(c);
  }));
  if (r && await isDual(env, t)) Object.entries(await dualLoad(env, code, n)).forEach(([id, d]) => { const c = r.groups.some(g => g.id === id) && dualCard(d, r, t); if (c) out[id] = keepAll ? c : t2strip(c); });
  return out;
}
const t2frozen = (t, r) => r.status === 'closed' && (t.settings.lock === 'closed' || t.status === 'finished');

// Freeze the cards of a round as it closes, and of every closed round when the tournament finishes
const t2freeze = (env, code, t, next) => Promise.all(next.rounds.filter(r => t2frozen(next, r) && !(t.rounds[r.n - 1] && t2frozen(t, t.rounds[r.n - 1])))
  .map(async r => t2put(env, `${code}:closed:${r.n}`, await t2cards(env, code, next, r.n))));

/**
 * Scores this person may not see yet: those of rounds that are not closed, when the organiser has kept them to
 * organisers ('org'), captains ('captain') or scorers ('scorer') as well. A scorer is someone who has been chosen for,
 * or is scoring, a match in an open round. Everyone sees a round once it is closed.
 */
async function t2hidden(env, code, t, who) {
  const { see } = t.settings, open = t.rounds.filter(r => r.status !== 'closed');
  if (!see || !squads(t) || t.status === 'finished' || !open.length || who?.org || (see !== 'org' && who?.team)) return false;
  if (see !== 'scorer' || !who?.id) return true;
  const dual = await isDual(env, t);
  for (const r of open) {
    if (dual && Object.values(await dualLoad(env, code, r.n)).some(d => d.rows.some(x => x.person === who.id && (x.phone || x.named)))) return false;
    if ((await Promise.all(r.groups.map(g => t2get(env, `${code}:claim:${r.n}:${g.id}`)))).some(c => c?.id === who.id)) return false;
  }
  return true;
}
const t2hide = () => t2fail('hidden', 'The organiser shows the scores once the round is closed', 403);
const t2blank = (t, live) => {
  const open = new Set(t.rounds.filter(r => r.status !== 'closed').map(r => r.n)), blank = x => Object.fromEntries(Object.entries(x).map(([n, v]) => [n, open.has(Number(n)) ? {} : v]));
  return { ...live, hidden: true, scores: blank(live.scores), t: { ...live.t, rounds: live.t.rounds.map(r => (open.has(r.n) ? { ...r, groups: r.groups.map(({ award: _a, ...g }) => g) } : r)) } };
};

// Everything a phone needs to draw the tournament, in one answer
// who: see cupWho(). Only a Ryder Cup whose captains recruit answers different people differently.
async function t2live(env, code, t, who = null) {
  await env.GAMES.all?.(code);
  const { organiserHash: _o, organiserId: _i, picks, people, heads: _h, ...safe } = t;
  if (safe.cup) { const { hashes: _c, ...cup } = safe.cup; safe.cup = cup; }
  const [saved, joined] = people ? [people.map(p => ({ id: p.id, name: p.name, hcp: p.hcp, adj: p.adj, from: p.first_round, ...(p.cdh ? { cdh: p.cdh } : {}), ...(p.asst ? { asst: true } : {}), ...(p.mail ? { mail: true } : {}), ...(p.changes ? { changes: JSON.parse(p.changes) } : {}) })), Object.fromEntries(people.filter(p => p.joined_at).map(p => [p.id, {}]))]
    : await Promise.all([t2get(env, code + ':players'), t2get(env, code + ':joined')]);
  const players = saved ?? [], known = new Set(players.map(p => p.id)), scores = {}, claims = {}, seats = {}, dual = await isDual(env, t);
  const added = Object.entries(joined ?? {}).filter(([id, j]) => j.name && !known.has(id)).map(([id, j]) => ({ id, name: j.name, hcp: j.hcp, adj: j.hcp, from: j.from ?? 1, added: true }));
  await Promise.all(t.rounds.map(async r => {
    if (t2frozen(t, r)) { scores[r.n] = (await t2get(env, `${code}:closed:${r.n}`)) ?? await t2cards(env, code, t, r.n); return; }
    scores[r.n] = await t2cards(env, code, t, r.n);
    if (r.status === 'closed') return;
    claims[r.n] = {};
    await Promise.all(r.groups.map(async g => {
      const c = await t2get(env, `${code}:claim:${r.n}:${g.id}`);
      if (c) claims[r.n][g.id] = { name: c.name, at: c.at };
    }));
    // Two scorers in a group: who they are, and who has been chosen but has not started
    if (dual) Object.entries(await dualLoad(env, code, r.n)).forEach(([id, d]) => {
      if (!r.groups.some(g => g.id === id) || !d.rows.length) return;
      (seats[r.n] ??= {})[id] = dualSeats(d);
      const on = d.rows.filter(x => x.phone);
      if (on.length) claims[r.n][id] = { name: on.map(x => x.name).join(' and '), at: Math.max(...on.map(x => x.updated_at)) };
    });
  }));
  const all = { t: safe, players: [...players, ...added], joined: Object.keys(joined ?? {}), scores, claims, ...(dual ? { seats } : {}), ...(t.cup ? { picks: picks ?? {} } : {}), at: Date.now(), ...(env.live?.rev != null ? { rev: env.live.rev } : {}) }, hidden = await t2hidden(env, code, t, who), live = hidden ? t2blank(t, all) : all;
  return people ? { ...cupHide(live, who), view: { org: !!who?.org, team: who?.team ?? null, id: who?.id ?? null, sees: who?.sees ?? null, ...(who?.asst ? { asst: true } : {}) }, messages: await cupMessages(env, code, who), ...(t.cup.club ? { log: await clubNews(env, code, who, t), ...await clubMore(env, code), ...(hidden ? { notes: [] } : {}), ...await mailView(env, code, who) } : {}) } : live;
}

// Deleted by an organiser: nobody can open, join or score it until an organiser restores it
const t2gone = t => t2fail('deleted', 'The organiser has deleted this tournament', 410, { at: t.deletedAt });
const t2delKey = (code, at) => `t2del:${code}:${at}`;

async function t2delete(env, code, t) {
  if (t.deletedAt) return json({ ok: true, deletedAt: t.deletedAt });
  const deletedAt = Date.now();
  await env.GAMES.put(t2delKey(code, deletedAt), '1');
  await env.GAMES.put('t2:' + code, JSON.stringify({ ...t, deletedAt }), { expirationTtl: T2_DELETED });
  return json({ ok: true, deletedAt });
}
async function t2restore(env, code, t) {
  const { deletedAt, ...kept } = t, org = { org: true };   // only an organiser gets here
  if (!deletedAt) return json(await t2live(env, code, await t2reveal(env, code, t), org));
  if (Date.now() - deletedAt >= T2_DELETED * 1000) return t2fail('not_found', 'That code did not work', 404);
  // Always later than the deletion, so a phone can tell this copy from one read before it
  const next = { ...kept, restoredAt: Math.max(Date.now(), deletedAt + 1) };
  await t2put(env, code, next);
  await env.GAMES.delete(t2delKey(code, deletedAt));
  return json(await t2live(env, code, await t2reveal(env, code, next), org));
}
// The tournament itself expires after 60 days. This takes its players and scores with it, a tournament or two at a time.
async function t2tidy(env) {
  const due = (await kvKeys(env, 't2del:', 1000)).map(k => k.name.split(':')).filter(([, , at]) => Date.now() - Number(at) >= T2_DELETED * 1000).slice(0, 2);
  for (const [, code, at] of due) {
    const t = await t2get(env, code);
    if (!t || t.deletedAt === Number(at)) {
      const names = [...await kvKeys(env, `t2:${code}:`, 401), ...await kvKeys(env, `t2art:${code}:`, 20)].map(k => k.name);
      await Promise.all([...(t ? ['t2:' + code] : []), ...names.slice(0, 400)].map(k => env.GAMES.delete(k)));
      await cupWipe(env, [code]);
      if (names.length > 400) continue;   // the rest next time
    }
    await env.GAMES.delete(t2delKey(code, at));
  }
}
const t2tidySoon = (env, ctx) => ctx?.waitUntil(t2tidy(env).then(() => cupTidy(env)).catch(e => console.error('t2tidy', e)));

// ── Ryder Cup squads ──────────────────────────────────────────────
// From build 20261230b a Ryder Cup has t.cup.min, the smallest team the organiser allows. Its captains recruit
// their own players, so who is in it changes from many phones at once. That is kept in D1, where every phone sees
// a change at once, and not in the KV record. cupFill() puts it back into the shape older Ryder Cups have.
//   cup_people     players: their team, handicap, and player_id if they have a Leaderboard account
//   cup_teams      each team's captain
//   cup_invites    six-character codes, opened like a tournament's own: role 'captain' (once) or 'player' (a team's)
//   cup_keys       what a phone shows to be let in as a captain or a player. Stored only as SHA-256
//   cup_messages   from a captain, with the ids of exactly who each was sent to
// A captain or player is only ever sent their own team, and the matches once they are out.
// The tables are made the first time a phone asks whether this server is ready.
const CUP_TABLES = [
  `CREATE TABLE IF NOT EXISTS cup_people (code TEXT NOT NULL, id TEXT NOT NULL, team TEXT, name TEXT NOT NULL, hcp REAL NOT NULL, adj REAL NOT NULL, first_round INTEGER NOT NULL DEFAULT 1, changes TEXT, is_out INTEGER NOT NULL DEFAULT 0, player_id TEXT, joined_at INTEGER, added_at INTEGER NOT NULL, PRIMARY KEY (code, id))`,
  `CREATE INDEX IF NOT EXISTS idx_cup_people_player ON cup_people (player_id)`,
  `CREATE TABLE IF NOT EXISTS cup_teams (code TEXT NOT NULL, team TEXT NOT NULL, captain_name TEXT, captain_person TEXT, captain_player_id TEXT, claimed_at INTEGER, named_at INTEGER, touched_at INTEGER NOT NULL, PRIMARY KEY (code, team))`,
  `CREATE INDEX IF NOT EXISTS idx_cup_teams_player ON cup_teams (captain_player_id)`,
  `CREATE TABLE IF NOT EXISTS cup_invites (invite TEXT PRIMARY KEY, code TEXT NOT NULL, team TEXT NOT NULL, role TEXT NOT NULL, used_by TEXT, used_at INTEGER, made_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_cup_invites_code ON cup_invites (code, team, role)`,
  `CREATE TABLE IF NOT EXISTS cup_keys (key_hash TEXT PRIMARY KEY, code TEXT NOT NULL, role TEXT NOT NULL, who TEXT NOT NULL, made_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_cup_keys_code ON cup_keys (code, role, who)`,
  `CREATE TABLE IF NOT EXISTS cup_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, team TEXT NOT NULL, audience TEXT NOT NULL, round INTEGER, body TEXT NOT NULL, people TEXT NOT NULL, sent_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_cup_messages_code ON cup_messages (code, team)`,
];
const CUP_ALL = ['cup_people', 'cup_teams', 'cup_invites', 'cup_keys', 'cup_messages'];
const CLUB_TABLES = [
  `CREATE TABLE IF NOT EXISTS club_people (code TEXT NOT NULL, id TEXT NOT NULL, cdh TEXT, asst INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (code, id))`,
  `CREATE TABLE IF NOT EXISTS club_log (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, team TEXT, kind TEXT NOT NULL, by_name TEXT NOT NULL, lines TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 0, people TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_club_log_code ON club_log (code, id)`,
  `CREATE TABLE IF NOT EXISTS club_guest (code TEXT NOT NULL, id TEXT NOT NULL, mail TEXT NOT NULL, PRIMARY KEY (code, id))`,
  `CREATE INDEX IF NOT EXISTS idx_club_guest_mail ON club_guest (mail)`,
  `CREATE TABLE IF NOT EXISTS club_mail (code TEXT NOT NULL, who TEXT NOT NULL, email TEXT, ok INTEGER NOT NULL DEFAULT 0, pin TEXT, pin_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (code, who))`,
];
const CLUB_ALL = ['club_people', 'club_log', 'club_guest', 'club_mail'];
const CUP_MESSAGES = 60;       // from one captain in one tournament
const CUP_TEXT = 500;
let cupMade = false;
async function cupReady(env) {
  if (!env.DB) return false;
  if (cupMade) return true;
  try { await env.DB.batch([...CUP_TABLES, ...CLUB_TABLES].map(s => env.DB.prepare(s))); cupMade = true; } catch (e) { console.error('cup tables', e); }
  return cupMade;
}
const squads = t => !!t?.cup?.min;
const cupAll = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const cupRun = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);

// The tournament as the rest of this file expects it, with its teams and captains filled in
async function cupFill(env, code, t) {
  if (!squads(t)) return t;
  if (t.cup.club) await cupReady(env);
  const [people, heads, more, guests] = await Promise.all([
    cupAll(env, 'SELECT * FROM cup_people WHERE code = ? ORDER BY added_at, rowid', code), cupAll(env, 'SELECT * FROM cup_teams WHERE code = ?', code), t.cup.club ? cupAll(env, 'SELECT * FROM club_people WHERE code = ?', code) : [], t.cup.club ? cupAll(env, 'SELECT id, mail FROM club_guest WHERE code = ?', code) : []]);
  guests.forEach(m => { const p = people.find(x => x.id === m.id); if (p) p.mail = m.mail; });
  more.forEach(m => { const p = people.find(x => x.id === m.id); if (p) Object.assign(p, { cdh: m.cdh, asst: m.asst }); });
  const teams = Object.fromEntries(T2_TEAMS.map(k => {
    const h = heads.find(x => x.team === k);
    return [k, { ...t.cup.teams[k], players: people.filter(p => p.team === k).map(p => p.id), captain: h?.captain_name ? { id: h.captain_person, name: h.captain_name, here: !!h.claimed_at, told: !!h.captain_player_id } : null }];
  }));
  return { ...t, cup: { ...t.cup, teams, out: people.filter(p => p.is_out).map(p => p.id) }, people, heads };
}
// What goes in the KV record: never the teams, which would soon be out of date
function t2bare({ picks: _p, people: _q, heads: _h, ...t }) {
  if (!squads(t)) return t;
  const teams = Object.fromEntries(T2_TEAMS.map(k => [k, { ...t.cup.teams[k], players: [], captain: null }]));
  return { ...t, cup: { ...t.cup, teams, out: [] } };
}

// Who is asking: { org, team: the team they captain, id: the player they are, sees: the team they may see }
async function cupWho(request, env, code, t) {
  const who = { org: await isOrganiser(request, t), team: null, id: null, sees: null };
  const keys = (request.headers.get('X-Cup-Keys') ?? '').split(',').filter(k => /^[A-Za-z0-9_-]{32,64}$/.test(k)).slice(0, 2);
  for (const k of keys) {
    const row = await cupRun(env, 'SELECT role, who FROM cup_keys WHERE key_hash = ? AND code = ?', await sha256Hex(k), code).first();
    if (row?.role === 'captain') who.team = row.who;
    if (row?.role === 'player') who.id = row.who;
  }
  const me = who.id && await cupRun(env, 'SELECT team, is_out FROM cup_people WHERE code = ? AND id = ?', code, who.id).first();
  if (!me) who.id = null;
  // An assistant captain is a player their captain has ticked, and has no key of their own: unticked, it ends at once
  if (me && !who.team && t.cup.club) { who.team = await clubAssists(env, code, t, who.id); who.asst = !!who.team; }
  who.sees = who.team ?? me?.team ?? null;
  return who;
}
// The messages someone may read: a captain's own, and those sent to a player
async function cupMessages(env, code, who) {
  if (!who?.team && !who?.id) return [];
  const rows = await cupAll(env, 'SELECT * FROM cup_messages WHERE code = ? ORDER BY id', code);
  return rows.map(m => ({ ...m, people: JSON.parse(m.people) })).filter(m => m.team === who.team || m.people.includes(who.id))
    .map(m => ({ id: m.id, team: m.team, to: m.audience, round: m.round, text: m.body, at: m.sent_at, ...(m.team === who.team ? { mine: true, n: m.people.length, ...(who.asst && m.people.includes(who.id) ? { me: true } : {}) } : {}) }));
}
// Takes out of an answer everything this person should not see
function cupHide(live, who) {
  if (who?.org) return live;
  const { t } = live, open = new Set(t.rounds.flatMap(r => r.groups.flatMap(g => g.players)));
  if (who?.sees) t.cup.teams[who.sees].players.forEach(id => open.add(id));
  if (who?.id) open.add(who.id);
  const ok = id => open.has(id), teams = Object.fromEntries(T2_TEAMS.map(k => { const x = t.cup.teams[k]; return [k, { ...x, players: x.players.filter(ok), captain: x.captain && { name: x.captain.name, id: ok(x.captain.id) ? x.captain.id : null } }]; }));
  const seats = live.seats && Object.fromEntries(Object.entries(live.seats).map(([n, r]) => [n, Object.fromEntries(Object.entries(r).map(([g, x]) => [g, Object.fromEntries(Object.entries(x).map(([s, p]) => [s, { ...p, id: ok(p.id) ? p.id : null }]))]))]));
  return { ...live, ...(seats ? { seats } : {}), t: { ...t, cup: { ...t.cup, teams, out: t.cup.out.filter(ok) } }, players: live.players.filter(p => ok(p.id)).map(({ cdh, asst, mail, ...p }) => { const own = who?.sees && t.cup.teams[who.sees].players.includes(p.id); return { ...p, ...(cdh && own && who.team ? { cdh } : {}), ...(mail && own && who.team ? { mail } : {}), ...(asst && own ? { asst } : {}) }; }), joined: live.joined.filter(ok) };
}

// The Leaderboard account behind a request, or null. Nothing here needs one, but only an account can be sent notices.
const cupAccount = async (request, env, ctx) => (await authenticate(request, env, ctx).catch(() => null))?.player ?? null;
// Of these accounts, the ones that belong to friends of this person, or to them. Nobody else can be put in a tournament by id.
async function cupFriendsOf(env, me, ids) {
  const want = [...new Set(ids.filter(x => typeof x === 'string' && x))].slice(0, T2_MAX_PEOPLE), out = new Set();
  if (!me || !want.length) return out;
  const rows = await cupAll(env, 'SELECT player_low_id AS a, player_high_id AS b FROM friendships WHERE player_low_id = ?1 OR player_high_id = ?1', me.id);
  const mine = new Set([me.id, ...rows.map(r => (r.a === me.id ? r.b : r.a))]);
  want.forEach(x => { if (mine.has(x)) out.add(x); });
  return out;
}
const cupBefriend = (env, a, b) => {
  if (!a || !b || a === b) return [];
  const [lo, hi] = friendPair(a, b);
  return [cupRun(env, `INSERT OR IGNORE INTO friendships (player_low_id, player_high_id, created_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM players WHERE id IN (?1, ?2) AND status = 'active') = 2`, lo, hi, nowIso())];
};
async function cupKey(env, code, role, who) {
  const key = newDeviceToken();
  await env.DB.batch([
    cupRun(env, 'INSERT INTO cup_keys (key_hash, code, role, who, made_at) VALUES (?, ?, ?, ?, ?)', await sha256Hex(key), code, role, who, Date.now()),
    // Enough for someone's old and new phones
    cupRun(env, 'DELETE FROM cup_keys WHERE code = ?1 AND role = ?2 AND who = ?3 AND key_hash NOT IN (SELECT key_hash FROM cup_keys WHERE code = ?1 AND role = ?2 AND who = ?3 ORDER BY made_at DESC, rowid DESC LIMIT 6)', code, role, who),
  ]);
  return key;
}
const cupInsert = (env, code, p) => cupRun(env, `INSERT INTO cup_people (code, id, team, name, hcp, adj, first_round, changes, player_id, joined_at, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  code, p.id, p.team ?? null, p.name, p.hcp, p.adj ?? p.hcp, p.from ?? 1, p.changes ? JSON.stringify(p.changes) : null, p.cid ?? null, p.joined ?? null, Date.now());

// The organiser's choice of captain. c = null, or { id, name, hcp?, cid? }: id is their place in the team, if they play.
// The captain before loses their keys and any invite not yet used, but stays in the team.
async function cupSetCaptain(env, code, k, c, known) {
  const name = c && t2text(c.name, 40), id = c && T2_ID.test(c.id ?? '') ? c.id : null, now = Date.now();
  if (c && !name) return;
  const was = id ? await cupRun(env, 'SELECT * FROM cup_people WHERE code = ? AND id = ?', code, id).first() : null;
  const cid = c ? was?.player_id ?? (known.has(c.cid) ? c.cid : null) : null, other = k === 'blue' ? 'red' : 'blue';
  await env.DB.batch([
    cupRun(env, `DELETE FROM cup_keys WHERE code = ? AND role = 'captain' AND who = ?`, code, k),
    cupRun(env, `DELETE FROM cup_invites WHERE code = ? AND team = ? AND role = 'captain'`, code, k),
    ...(id && !was ? [cupInsert(env, code, { id, team: k, name, hcp: t2hcp(c.hcp), cid })] : id ? [cupRun(env, 'UPDATE cup_people SET team = ?, is_out = 0 WHERE code = ? AND id = ?', k, code, id)] : []),
    cupRun(env, 'UPDATE cup_teams SET captain_name = ?, captain_person = ?, captain_player_id = ?, claimed_at = NULL, named_at = ?, touched_at = ? WHERE code = ? AND team = ?', name || null, id, cid, now, now, code, k),
    // Nobody captains both
    ...(cid || id ? [cupRun(env, 'UPDATE cup_teams SET captain_name = NULL, captain_person = NULL, captain_player_id = NULL, claimed_at = NULL WHERE code = ? AND team = ? AND ((captain_player_id IS NOT NULL AND captain_player_id = ?) OR (captain_person IS NOT NULL AND captain_person = ?))', code, other, cid, id)] : []),
  ]);
}
// The organiser's changes to people and captains, from { players, removed, seats: { [id]: { team, out } }, captains: { blue, red } }
async function cupChange(request, env, ctx, code, t, body, players) {
  const caps = body.captains && typeof body.captains === 'object' ? body.captains : {}, raw = Array.isArray(body.players) ? body.players : [];
  const ids = [...raw.map(p => p?.cid), ...T2_TEAMS.map(k => caps[k]?.cid)].filter(Boolean), known = ids.length ? await cupFriendsOf(env, await cupAccount(request, env, ctx), ids) : new Set();
  const have = new Set((t.people ?? []).map(p => p.id)), played = new Set(t.rounds.flatMap(r => r.groups.flatMap(g => g.players))), todo = [], moved = [];
  const cids = new Map(raw.map(p => [p?.id, p?.cid])), taken = new Set((t.people ?? []).map(p => p.player_id).filter(Boolean));
  (players ?? []).forEach(p => {
    const changes = p.changes ? JSON.stringify(p.changes) : null;
    const was = t.cup.club && (t.people ?? []).find(x => x.id === p.id);
    if (was && (was.hcp !== p.hcp || was.adj !== p.adj)) moved.push(`${p.name}: ${clubIndex(was.adj)} to ${clubIndex(p.adj)}`);
    if (have.has(p.id)) { todo.push(cupRun(env, 'UPDATE cup_people SET hcp = ?, adj = ?, changes = ? WHERE code = ? AND id = ?', p.hcp, p.adj, changes, code, p.id)); return; }
    const cid = known.has(cids.get(p.id)) && !taken.has(cids.get(p.id)) ? cids.get(p.id) : null;
    if (cid) taken.add(cid);
    have.add(p.id); todo.push(cupInsert(env, code, { ...p, cid })); const cdh = t.cup.club && clubCdh(raw.find(x => x?.id === p.id)?.cdh); if (cdh) todo.push(clubSet(env, code, p.id, cdh));
  });
  Object.entries(body.seats ?? {}).slice(0, T2_MAX_PEOPLE).forEach(([id, s]) => {
    if (!have.has(id) || !s) return;
    if ('team' in s && !played.has(id)) todo.push(cupRun(env, 'UPDATE cup_people SET team = ? WHERE code = ? AND id = ?', T2_TEAMS.includes(s.team) ? s.team : null, code, id));
    if ('out' in s) todo.push(cupRun(env, 'UPDATE cup_people SET is_out = ? WHERE code = ? AND id = ?', s.out ? 1 : 0, code, id));
  });
  (Array.isArray(body.removed) ? body.removed : []).slice(0, T2_MAX_PEOPLE).forEach(id => todo.push(...cupTakeOut(env, code, id, played.has(id), t.cup.club)));
  if (moved.length) todo.push(clubLog(env, code, { kind: 'hcp', by: t2text(t.organiser, 40) || 'The organiser', lines: moved }));
  if (todo.length) await env.DB.batch(todo);
  for (const k of T2_TEAMS) if (k in caps) await cupSetCaptain(env, code, k, caps[k], known);
  await cupRun(env, 'UPDATE cup_teams SET touched_at = ? WHERE code = ?', Date.now(), code).run();
}
// Someone who has played stays on the board, but is not picked again
const cupTakeOut = (env, code, id, played, club = false) => (played ? [cupRun(env, 'UPDATE cup_people SET is_out = 1 WHERE code = ? AND id = ?', code, id)] : [
  cupRun(env, 'DELETE FROM cup_people WHERE code = ? AND id = ?', code, id), cupRun(env, `DELETE FROM cup_keys WHERE code = ? AND role = 'player' AND who = ?`, code, id),
  cupRun(env, 'UPDATE cup_teams SET captain_person = NULL WHERE code = ? AND captain_person = ?', code, id), ...(club ? [cupRun(env, 'DELETE FROM club_people WHERE code = ? AND id = ?', code, id), cupRun(env, 'DELETE FROM club_guest WHERE code = ? AND id = ?', code, id), cupRun(env, 'DELETE FROM club_mail WHERE code = ? AND who = ?', code, id)] : [])]);

/**
 * Someone joins, from the tournament's code (team null) or a team's invite. Safe to repeat.
 * They are matched to a place already waiting for them by account, then by name. A name is only enough when nobody has
 * that place yet, or when they came by the team's own invite, so nobody gets to see the other team by typing a name.
 * In a Club Match a captain can add someone who is not in Leaderboard yet. They are also matched by an email address
 * they have confirmed, by their CDH number, or by tapping their name on the team's own invite (claim).
 */
async function cupJoin(env, code, t, { id, name, hcp, cdh, claim }, me, team) {
  if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
  name = t2text(name || me?.display_name, 40);
  if (!T2_ID.test(id ?? '') || !name) return t2fail('invalid', 'Enter your name');
  const now = Date.now(), mine = me && t.people.find(p => p.player_id === me.id), same = t.people.find(p => t2same(p.name) === t2same(name)), locked = t2fail('locked', 'Recruiting is closed for this tournament. Ask the organiser.', 409);
  let p = mine;
  if (!p && t.cup.club) {
    const free = t.people.filter(q => !q.player_id && !q.joined_at && !q.is_out && (!team || !q.team || q.team === team)), mails = free.some(q => q.mail) ? await guestMails(env, me) : [], no = clubCdh(cdh);
    p = free.find(q => q.mail && mails.includes(q.mail)) ?? free.find(q => !q.asst && ((no && q.cdh === no) || (team && q.team === team && claim && q.id === claim)));
    if (!p && no) return t2fail('no_cdh', 'Nobody waiting to be claimed has that CDH number. Check it, or leave it out.', 404);
  }
  if (!p && same) {
    if (same.player_id && same.player_id !== me?.id) return t2fail('name_taken', `There is already a ${name} in this tournament. If that is you, ask your captain or the organiser to take you out, then try again.`, 409);
    if (team ? same.team && same.team !== team : same.joined_at) return t2fail('name_taken', team ? `There is already a ${name} in this tournament. Ask the organiser.` : `${name} has already joined. If that is you, ask your captain for your team’s invite.`, 409);
    // A name typed in must not hand anyone an assistant captain's rights
    if (same.asst && (!team || same.joined_at)) return t2fail('name_taken', `${name} is an assistant captain, so their place can’t be taken by name. If that is you, ask your captain to untick you, join again, then have them tick you.`, 409);
    p = same;
  }
  if (p) {
    if (team && p.team && p.team !== team) return t2fail('other_team', 'You are already in the other team. Ask the organiser if that is wrong.', 409);
    if (team && !p.team && t.cup.locked) return locked;
    await cupRun(env, 'UPDATE cup_people SET joined_at = COALESCE(joined_at, ?), player_id = COALESCE(player_id, ?), team = COALESCE(team, ?) WHERE code = ? AND id = ?', now, me?.id ?? null, team, code, p.id).run();
    return { id: p.id, team: p.team ?? team };
  }
  if (team && t.cup.locked) return locked;
  if (t.people.length >= T2_MAX_PEOPLE) return t2fail('full', 'This tournament is full', 409);
  if (t.people.some(x => x.id === id)) return t2fail('invalid', 'Could not join. Try again.');
  await cupInsert(env, code, { id, team, name, hcp: t2hcp(hcp ?? me?.handicap_index), from: t.rounds.find(r => r.status !== 'closed')?.n ?? 1, cid: me?.id, joined: now }).run();
  return { id, team };
}

// The email addresses this account has confirmed, as the HMACs they are kept as
const guestMails = async (env, me) => (me ? (await cupAll(env, 'SELECT email_hash AS h FROM recovery_emails WHERE player_id = ? AND verified_at IS NOT NULL', me.id).catch(() => [])).map(r => r.h) : []);
const cupInviteOf = async (env, invite) => (env.DB ? cupRun(env, 'SELECT * FROM cup_invites WHERE invite = ?', invite).first().catch(() => null) : null);
async function cupMakeInvite(env, code, team, role) {
  const old = await cupRun(env, 'SELECT invite FROM cup_invites WHERE code = ? AND team = ? AND role = ? AND used_at IS NULL ORDER BY made_at DESC', code, team, role).first();
  if (old) return old.invite;
  for (let i = 0; i < 6; i++) {
    const c = newInviteCode();
    // Not a code that already opens something else
    const used = await Promise.all([...['t2:', 'tourn:', 'game:'].map(k => env.GAMES.get(k + c)), cupInviteOf(env, c), cupRun(env, 'SELECT 1 FROM invites WHERE code = ?', c).first().catch(() => null)]);
    if (used.some(Boolean)) continue;
    await cupRun(env, 'INSERT INTO cup_invites (invite, code, team, role, made_at) VALUES (?, ?, ?, ?, ?)', c, code, team, role, Date.now()).run();
    return c;
  }
  return null;
}
// /t/INVITE: what it is for, and POST /t/INVITE/accept
async function handleCupInvite(request, env, ctx, inv, method, what) {
  const saved = await t2get(env, inv.code);
  if (env.live) env.live.code = inv.code;
  if (!saved) return t2fail('not_found', 'That code did not work', 404);
  if (saved.deletedAt) return t2gone(saved);
  const t = await t2reveal(env, inv.code, saved), k = inv.team, x = t.cup.teams[k], me = await cupAccount(request, env, ctx);
  const spent = inv.role === 'captain' && !!inv.used_at && inv.used_by !== me?.id;
  if (!what && method === 'GET') return json({ invite: { code: inv.code, role: inv.role, team: k, teamName: x.name, captain: x.captain?.name ?? '', name: t.name, organiser: t.organiser, ...(t.cup.club ? { club: true, colour: x.colour ?? null, crest: x.crest ?? null, ...(inv.role === 'player' ? { waiting: t.people.filter(p => p.team === k && !p.joined_at && !p.player_id && !p.asst && !p.is_out).map(p => ({ id: p.id, name: p.name })) } : {}) } : {}), spent, locked: inv.role === 'player' && !!t.cup.locked, finished: t.status === 'finished' } });
  if (what !== 'accept' || method !== 'POST') return err('Not found', 404);
  if (!await rateLimit(env, 'cup_accept:' + await clientKey(request), 60, 3600)) return t2fail('busy', 'Too many tries. Wait a few minutes and try again.', 429);
  const body = await t2body(request, 2000);
  if (!body) return t2fail('invalid', 'Could not join. Try again.');
  const code = inv.code;
  if (inv.role === 'player') {
    const got = await cupJoin(env, code, t, body, me, k);
    if (got instanceof Response) return got;
    const head = t.heads.find(h => h.team === k), ties = cupBefriend(env, me?.id, head?.captain_player_id);
    if (ties.length) await env.DB.batch(ties);
    return json({ code, role: 'player', team: k, player: { id: got.id, key: await cupKey(env, code, 'player', got.id) } });
  }
  // A captain's invite is for one person. They can open it again.
  if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
  const now = Date.now(), won = await cupRun(env, `UPDATE cup_invites SET used_at = COALESCE(used_at, ?1), used_by = COALESCE(used_by, ?2) WHERE invite = ?3 AND (used_at IS NULL OR (used_by IS NOT NULL AND used_by = ?2))`, now, me?.id ?? null, inv.invite).run();
  if (!won.meta.changes) return t2fail('invite_used', 'This captain invite has already been used. Ask the organiser for a new one.', 410);
  const undo = () => cupRun(env, 'UPDATE cup_invites SET used_at = NULL, used_by = NULL WHERE invite = ?', inv.invite).run(), them = t.heads.find(h => h.team !== k);
  if (!inv.used_at && me && them?.captain_player_id === me.id) { await undo(); return t2fail('other_team', `You are already captain of ${t.cup.teams[them.team].name}`, 409); }
  let id = t.heads.find(h => h.team === k)?.captain_person ?? null;
  if (!inv.used_at) {
    // Captains play unless they say otherwise on their page
    if (!id) { const got = await cupJoin(env, code, { ...t, cup: { ...t.cup, locked: false } }, body, me, k); id = got instanceof Response ? null : got.id; }
    else await cupRun(env, 'UPDATE cup_people SET player_id = COALESCE(player_id, ?), joined_at = COALESCE(joined_at, ?) WHERE code = ? AND id = ?', me?.id ?? null, now, code, id).run();
    await env.DB.batch([
      cupRun(env, 'UPDATE cup_teams SET captain_name = ?, captain_person = ?, captain_player_id = ?, claimed_at = ? WHERE code = ? AND team = ?', t2text(body.name || me?.display_name, 40) || x.captain?.name || 'Captain', id, me?.id ?? null, now, code, k),
      ...cupBefriend(env, me?.id, t.organiserId), ...cupBefriend(env, me?.id, them?.captain_player_id),
    ]);
  }
  return json({ code, role: 'captain', team: k, captain: { team: k, key: await cupKey(env, code, 'captain', k) }, player: id ? { id, key: await cupKey(env, code, 'player', id) } : null });
}

// GET /t/mine: the Ryder Cups this account has been put in, so the app can say so
async function cupMine(request, env, ctx) {
  if (!env.DB) return t2fail('not_configured', 'Not set up', 503);
  const me = await cupAccount(request, env, ctx);
  if (!me) return t2fail('no_account', 'No account', 401);
  try {
    // Places a captain made for them by email address, before they had an account
    const mails = await guestMails(env, me);
    for (const g of mails.length ? await cupAll(env, `SELECT g.code, g.id FROM club_guest g JOIN cup_people p ON p.code = g.code AND p.id = g.id WHERE g.mail IN (${mails.map(() => '?').join(',')}) AND p.player_id IS NULL AND p.joined_at IS NULL AND p.is_out = 0 AND NOT EXISTS (SELECT 1 FROM cup_people q WHERE q.code = g.code AND q.player_id = ?) LIMIT 20`, ...mails, me.id).catch(() => []) : []) await cupRun(env, 'UPDATE cup_people SET player_id = ? WHERE code = ? AND id = ? AND player_id IS NULL', me.id, g.code, g.id).run();
    const [caps, plays] = await Promise.all([
      cupAll(env, 'SELECT code, team, named_at AS at FROM cup_teams WHERE captain_player_id = ? ORDER BY named_at DESC LIMIT 20', me.id),
      cupAll(env, 'SELECT code, team, added_at AS at FROM cup_people WHERE player_id = ? AND team IS NOT NULL ORDER BY added_at DESC LIMIT 20', me.id)]);
    return json({ captain: caps, player: plays });
  } catch { return json({ captain: [], player: [] }); }   // no Ryder Cup has been made here yet
}

// The rest of a Ryder Cup's own routes, once the tournament is loaded. Null when it is not one of them.
async function handleCup(request, env, ctx, code, t, method, what, a, b) {
  // This phone's owner takes up their place: by account, or the organiser on their own phone
  if (what === 'seat' && a == null && method === 'POST') {
    const body = (await t2body(request, 2000)) ?? {}, org = await isOrganiser(request, t), me = await cupAccount(request, env, ctx), now = Date.now();
    const team = org && T2_TEAMS.includes(body.team) ? body.team : me ? t.heads.find(h => h.captain_player_id === me.id)?.team ?? null : null;
    const id = (org && t.people.find(p => p.id === body.id)?.id) || (me && t.people.find(p => p.player_id === me.id)?.id) || null;
    if (!team && !id) return t2fail('no_seat', 'You are not in this tournament any more', 404);
    await env.DB.batch([
      ...(id ? [cupRun(env, 'UPDATE cup_people SET joined_at = COALESCE(joined_at, ?), player_id = COALESCE(player_id, ?) WHERE code = ? AND id = ?', now, id === body.id ? me?.id ?? null : null, code, id)] : []),
      ...(team && (!org || t.heads.find(h => h.team === team)?.captain_player_id === me?.id) ? [cupRun(env, 'UPDATE cup_teams SET claimed_at = COALESCE(claimed_at, ?) WHERE code = ? AND team = ?', now, code, team)] : []),
    ]);
    return json({ captain: team ? { team, key: await cupKey(env, code, 'captain', team) } : null, player: id ? { id, key: await cupKey(env, code, 'player', id) } : null });
  }
  // A captain's invite from the organiser, or a team's invite from its captain or the organiser
  if (what === 'invite' && T2_TEAMS.includes(a) && b == null && method === 'POST') {
    const body = (await t2body(request, 2000)) ?? {}, org = await isOrganiser(request, t), role = body.role === 'captain' ? 'captain' : 'player';
    if (!org && (role === 'captain' || await t2captain(env, code, t, body.key) !== a)) return t2fail('not_captain', 'Only the organiser can do that', 401);
    if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
    if (role === 'player' && t.cup.locked) return t2fail('locked', 'The organiser has closed recruiting', 409);
    const invite = await cupMakeInvite(env, code, a, role);
    return invite ? json({ invite }) : t2fail('busy', 'Could not make an invite. Try again.', 503);
  }
  const captainOnly = async max => { const body = await t2body(request, max), team = body && await t2captain(env, code, t, body.key); return { body, team }; };
  const notCaptain = () => t2fail('not_captain', 'You are no longer captain of this team', 401);
  // A captain adds players to their own team, or takes them out
  if (what === 'squad' && a == null && method === 'POST') {
    const { body, team } = await captainOnly(60000);
    if (!team) return notCaptain();
    if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
    const add = (Array.isArray(body.add) ? body.add : []).slice(0, T2_MAX_PEOPLE), head = t.heads.find(h => h.team === team);
    if (t.cup.locked && add.some(p => !p?.me)) return t2fail('locked', 'The organiser has closed recruiting', 409);
    const known = await cupFriendsOf(env, add.some(p => p?.cid) ? await cupAccount(request, env, ctx) : null, add.map(p => p?.cid)), from = t.rounds.find(r => r.status !== 'closed')?.n ?? 1;
    const played = new Set(t.rounds.flatMap(r => r.groups.flatMap(g => g.players))), todo = [], refused = [], seen = new Set();
    let count = t.people.length;
    const actor = t.cup.club ? await clubActor(request, env, code, t, body) : null;
    if (actor?.asst) add.forEach(p => { if (p) delete p.me; });   // that is the captain's own place
    for (const p of add) {
      const name = t2text(p?.name, 40), cid = p?.me ? head?.captain_player_id ?? null : known.has(p?.cid) ? p.cid : null;
      if (!name || !T2_ID.test(p?.id ?? '') || seen.has(t2same(name))) continue;
      seen.add(t2same(name));
      const has = (cid && t.people.find(x => x.player_id === cid)) || t.people.find(x => t2same(x.name) === t2same(name));
      if (has?.team && has.team !== team) { refused.push(name); continue; }
      const id = has?.id ?? p.id;
      if (has) todo.push(cupRun(env, 'UPDATE cup_people SET team = ?, is_out = 0, player_id = COALESCE(player_id, ?) WHERE code = ? AND id = ?', team, cid, code, id));
      else { if (count++ >= T2_MAX_PEOPLE) return t2fail('full', 'This tournament is full', 409); todo.push(cupInsert(env, code, { id, team, name, hcp: t2hcp(p.hcp), from, cid })); }
      if (p.me) todo.push(cupRun(env, 'UPDATE cup_teams SET captain_person = ? WHERE code = ? AND team = ?', id, code, team));
    }
    const own = new Set(t.cup.teams[team].players);
    (Array.isArray(body.remove) ? body.remove : []).filter(id => own.has(id)).forEach(id => {
      todo.push(...cupTakeOut(env, code, id, played.has(id), t.cup.club));
    });
    if (actor && todo.length) { const gone = (Array.isArray(body.remove) ? body.remove : []).filter(id => own.has(id)).map(id => `${t.people.find(p => p.id === id)?.name} out`); todo.push(clubLog(env, code, { team, kind: 'team', by: actor.name, lines: [...add.map(p => t2text(p?.name, 40)).filter(n => n && !refused.includes(n)).map(n => `${n} in`), ...gone] })); }
    if (todo.length) await env.DB.batch(todo);
    return json({ refused, live: await t2live(env, code, await t2reveal(env, code, t2bare(t)), await cupWho(request, env, code, t)) });
  }
  // One way, to the whole team or to those in the round being picked or played
  if (what === 'message' && a == null && method === 'POST') {
    const { body, team } = await captainOnly(8000);
    if (!team) return notCaptain();
    const text = String(body.text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, CUP_TEXT), to = body.to === 'field' ? 'field' : 'team';
    if (!text) return t2fail('invalid', 'Type a message first');
    if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
    const r = t.rounds.find(x => x.status !== 'closed');
    let people = t2team(t, team);
    if (to === 'field') {
      const pick = r && !r.groups.length ? await t2get(env, t2pickKey(code, r, team)) : null;
      const field = new Set(r?.groups.length ? r.groups.flatMap(g => g.players) : t2held(t, r, team, pick) ? pick.ids : []);
      people = people.filter(id => field.has(id));
      if (!people.length) return t2fail('no_field', `Lock in your picks for round ${r?.n ?? ''} first, so there is somebody to send it to.`.replace('  ', ' '), 409);
    }
    if (!people.length) return t2fail('nobody', 'There is nobody in your team yet', 409);
    const actor = t.cup.club ? await clubActor(request, env, code, t, body) : null, signed = actor?.asst ? `${text}\n– ${actor.name}, assistant captain` : text;
    const sent = await cupRun(env, 'SELECT COUNT(*) AS n FROM cup_messages WHERE code = ? AND team = ?', code, team).first();
    if (sent.n >= CUP_MESSAGES) return t2fail('too_many', `A captain can send ${CUP_MESSAGES} messages in one tournament`, 429);
    await cupRun(env, 'INSERT INTO cup_messages (code, team, audience, round, body, people, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)', code, team, to, r?.n ?? null, signed, JSON.stringify(people), Date.now()).run();
    return json({ n: people.length, messages: await cupMessages(env, code, { team, asst: actor?.asst, id: actor?.id }) });
  }
  return t.cup.club ? handleClub(request, env, code, t, method, what, a, b) : null;
}
// ── Club Match ────────────────────────────────────────────────────
// A Ryder Cup between two clubs: t.cup.club, with a colour and a crest for each team and perhaps a sponsor. Blue is the
// home club and Red the away club everywhere else in this file. It adds, all in D1:
//   club_people   a player's CDH number, and whether their captain has made them an assistant captain
//   club_log      who changed what: handicaps, swaps, picks, assistants. open = 1 is for everyone, and people are told of it
// A CDH number is only ever sent to an organiser and to that club's own captains.
// Pictures are in KV under t2art:<CODE>:<slot>:<hash>, so an address never changes what it shows.
const CLUB_ART = 120 * 1024;   // as base64, about 90 KB of picture
const clubIndex = h => (h < 0 ? `+${Math.abs(h)}` : String(h));
const clubCdh = v => { const d = String(v ?? '').replace(/[\s-]/g, ''); return /^\d{6,12}$/.test(d) ? d : null; };
const clubSet = (env, code, id, cdh) => cupRun(env, 'INSERT INTO club_people (code, id, cdh) VALUES (?1, ?2, ?3) ON CONFLICT (code, id) DO UPDATE SET cdh = excluded.cdh', code, id, cdh);
const guestSet = (env, code, id, mail) => cupRun(env, 'INSERT INTO club_guest (code, id, mail) VALUES (?1, ?2, ?3) ON CONFLICT (code, id) DO UPDATE SET mail = excluded.mail', code, id, mail);
const clubLog = (env, code, { team = null, kind, by, lines, open = false, people = [] }) => cupRun(env, 'INSERT INTO club_log (code, team, kind, by_name, lines, open, people, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', code, team, kind, by, JSON.stringify(lines.slice(0, T2_MAX_PEOPLE)), open ? 1 : 0, JSON.stringify(people), Date.now());
// The team this player is an assistant captain of, or null
const clubAssists = async (env, code, t, id) => (t?.cup?.club ? (await cupRun(env, 'SELECT p.team FROM club_people c JOIN cup_people p ON p.code = c.code AND p.id = c.id WHERE c.code = ? AND c.id = ? AND c.asst = 1', code, id).first())?.team ?? null : null);
// An organiser sees every entry, a captain their own club's, and everyone the ones that are open. tell = this person should be told
async function clubNews(env, code, who, t) {
  const rows = await cupAll(env, 'SELECT * FROM club_log WHERE code = ?1 AND (open = 1 OR ?2 OR team = ?3) ORDER BY id DESC LIMIT 100', code, who?.org ? 1 : 0, who?.team ?? '');
  // An organiser can be captain of the other club, so a swap in picks that are still secret is only named once they are out
  const secret = x => x.kind === 'swap' && !x.open && x.team !== who?.team && !t.rounds.find(r => r.n === Number(/^Round (\d+)/.exec(x.lines.slice(2))?.[1]))?.groups.length;
  return rows.reverse().map(x => ({ id: x.id, team: x.team, kind: x.kind, by: x.by_name, lines: secret(x) ? ['A swap in picks that are still secret'] : JSON.parse(x.lines), at: x.at, ...(x.open ? { open: true, ...((who?.id && JSON.parse(x.people).includes(who.id)) || (who?.team && who.team !== x.team) ? { tell: true } : {}) } : {}) }));
}
// The key moments captains have added, and the league this match is in
async function clubMore(env, code) {
  if (!await leagueReady(env)) return {};
  const [notes, row] = await Promise.all([leagueNotes(env, code), cupRun(env, 'SELECT l.code, l.body FROM league_games g JOIN leagues l ON l.code = g.league WHERE g.code = ? AND l.deleted_at IS NULL', code).first()]);
  return { notes, ...(row ? { league: { code: row.code, name: JSON.parse(row.body).name } } : {}) };
}
// A scoring phone must have the players who are in the match now: one may have been swapped since it started
const cupLineUp = (t, g, card) => !t.cup?.club || !Array.isArray(card.players) || (card.players.length === g.players.length && card.players.every(p => g.players.includes(p?.id)));

// Who is making a change, and for which team: an organiser for either, a captain or an assistant for their own
async function clubActor(request, env, code, t, body) {
  if (body?.key) {
    const row = await cupRun(env, 'SELECT role, who FROM cup_keys WHERE key_hash = ? AND code = ?', await sha256Hex(t2text(body.key, 80)), code).first();
    if (row?.role === 'captain') return { team: row.who, name: t.cup.teams[row.who].captain?.name ?? 'Captain', id: t.cup.teams[row.who].captain?.id ?? null };
    const team = row && await clubAssists(env, code, t, row.who);
    if (team) return { team, asst: true, id: row.who, name: t.people.find(p => p.id === row.who)?.name ?? 'Assistant captain' };
  }
  return await isOrganiser(request, t) ? { org: true, team: T2_TEAMS.includes(body?.team) ? body.team : null, name: t2text(t.organiser, 40) || 'The organiser' } : null;
}

async function clubArt(env, code, slot, ver) {
  if (![...T2_TEAMS, 'sponsor'].includes(slot) && !/^c[a-z0-9]{1,8}$/.test(slot) || !/^[0-9a-f]{12}$/.test(ver ?? '')) return err('Not found', 404);
  return pictureAnswer(await env.GAMES.get(`t2art:${code}:${slot}:${ver}`) ?? await leagueArt(env, code, slot, ver));
}
/** A picture kept as a data URL, as itself. */
function pictureAnswer(data) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(data || '');
  if (!m) return err('Not found', 404);
  return new Response(Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)), { headers: { ...CORS, 'Content-Type': m[1], 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}
// What the picture really is, whatever it says it is
function clubPicture(data) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data ?? '');
  if (!m || data.length > CLUB_ART) return false;
  let b; try { b = atob(m[2].slice(0, 16)); } catch { return false; }
  return { png: b.startsWith('\x89PNG'), jpeg: b.startsWith('\xff\xd8\xff'), webp: b.startsWith('RIFF') && b.slice(8, 12) === 'WEBP' }[m[1]];
}
const clubBegun = async (env, code, n, groups) => {
  const held = await Promise.all(groups.flatMap(g => [t2get(env, `${code}:claim:${n}:${g.id}`), t2get(env, `${code}:card:${n}:${g.id}`)]));
  return held.some(Boolean);
};

async function handleClub(request, env, code, t, method, what, a, b) {
  if (!['art', 'roster', 'swap', 'assist', 'note', 'mail', 'result', 'approve'].includes(what) || b != null) return null;
  const body = await t2body(request, what === 'art' ? CLUB_ART + 2000 : what === 'result' ? MAIL_FILE * 2 + 4000 : 60000), me = body && await clubActor(request, env, code, t, body);
  if (!body) return t2fail('invalid', what === 'art' ? 'That picture is too big' : 'That could not be read');
  if (!me) return t2fail('not_captain', 'Only the organiser or this team’s captain can do that', 401);
  // A key moment, from a captain or the organiser. It can still be added once the match is over.
  if (what === 'note') {
    if (!await leagueReady(env)) return t2fail('not_configured', 'Key moments are not ready on the server yet', 503);
    if (a && method === 'DELETE') await cupRun(env, 'DELETE FROM club_notes WHERE code = ?1 AND id = ?2 AND (?3 OR team = ?4)', code, Number(a) || 0, me.org ? 1 : 0, me.team ?? '').run();
    else if (!a && method === 'POST') {
      const text = t2text(body.text, 80), player = t.people.find(p => p.id === body.player && p.team === me.team);
      if (!me.team) return t2fail('invalid', 'Which team?');
      if (!text) return t2fail('invalid', 'Say what happened');
      if ((await cupRun(env, 'SELECT COUNT(*) AS n FROM club_notes WHERE code = ? AND team = ?', code, me.team).first()).n >= LEAGUE_NOTES) return t2fail('too_many', `A club can add ${LEAGUE_NOTES} key moments to a match`, 409);
      await cupRun(env, 'INSERT INTO club_notes (code, team, body, player, by_name, at) VALUES (?, ?, ?, ?, ?, ?)', code, me.team, text, player?.name ?? null, me.name, Date.now()).run();
    } else return err('Not found', 404);
    return json({ live: await t2live(env, code, t, await cupWho(request, env, code, t)) });
  }
  if (what === 'mail' && a == null) return mailAddress(request, env, code, t, method, body, me);
  if (what === 'result' && a == null && method === 'POST') return mailResult(env, code, t, body, me);
  if (what === 'approve' && a == null && method === 'POST') return clubApprove(request, env, code, t, body, me);
  if (t.status === 'finished') return t2fail('finished', 'This match has finished', 409);
  const live = async (next = t2bare(t), more = {}) => json({ ...more, live: await t2live(env, code, await t2reveal(env, code, next), await cupWho(request, env, code, t)) });
  const save = async next => { const x = { ...t2bare(t), ...next, updatedAt: Date.now() }; await t2put(env, code, x); return x; };

  // A club's crest, or the sponsor's logo
  if (what === 'art' && method === 'PUT') {
    if (![...T2_TEAMS, 'sponsor'].includes(a)) return err('Not found', 404);
    if (!me.org && me.team !== a) return t2fail('not_captain', 'Only the organiser can change that', 401);
    if (body.data != null && !clubPicture(body.data)) return t2fail('invalid', 'Use a PNG, JPG or WebP picture');
    const ver = body.data ? (await sha256Hex(body.data)).slice(0, 12) : null;
    if (ver) await env.GAMES.put(`t2art:${code}:${a}:${ver}`, body.data, { expirationTtl: T2_TTL });
    const { crest: _c, ...team } = t.cup.teams[a] ?? {}, cup = a === 'sponsor' ? { ...t.cup, sponsor: { name: t.cup.sponsor?.name ?? '', ...(ver ? { art: ver } : {}) } } : { ...t.cup, teams: { ...t.cup.teams, [a]: { ...team, ...(ver ? { crest: ver } : {}) } } };
    return live(await save({ cup: t2bare({ ...t, cup }).cup }));
  }
  if (method !== 'POST' || a != null) return err('Not found', 404);
  const team = me.team;
  if (!team) return t2fail('invalid', 'Which team?');
  const own = new Set(t.cup.teams[team].players), now = t.rounds.find(r => r.status !== 'closed'), byId = new Map(t.people.map(p => [p.id, p]));

  // Players and handicaps, from a club's list or by hand: { rows: [{ id?, name, hcp, cdh? }], how: 'file' | 'hand' }
  if (what === 'roster') {
    const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, T2_MAX_PEOPLE), todo = [], lines = [], refused = [], done = new Set(), put = [];
    let count = t.people.length, moved = false;
    for (const x of rows) {
      const name = t2text(x?.name, 40), cdh = clubCdh(x?.cdh), mail = env.EMAIL_HASH_KEY && cleanEmail(x?.email), ok = x?.hcp != null && x.hcp !== '' && Number.isFinite(Number(x.hcp)), hcp = t2hcp(x?.hcp);
      const p = (own.has(x?.id) && byId.get(x.id)) || (cdh && t.people.find(q => q.cdh === cdh)) || t.people.find(q => t2same(q.name) === t2same(name));
      if (!p && (!name || !ok || put.some(q => t2same(q.name) === t2same(name) || (cdh && q.cdh === cdh)))) continue;
      if (p && p.team && p.team !== team) { refused.push(p.name); continue; }
      if (p) {
        if (done.has(p.id)) continue;
        done.add(p.id);
        if (!p.team) todo.push(cupRun(env, 'UPDATE cup_people SET team = ? WHERE code = ? AND id = ?', team, code, p.id));
        if (mail && !p.player_id) { const h = await emailHash(env, mail); if (h !== p.mail) { todo.push(guestSet(env, code, p.id, h)); lines.push(`${p.name}: email ${p.mail ? 'changed' : 'added'}`); } }
        if (ok && (p.hcp !== hcp || p.adj !== hcp)) { moved = true; todo.push(cupRun(env, 'UPDATE cup_people SET hcp = ?, adj = ? WHERE code = ? AND id = ?', hcp, hcp, code, p.id)); lines.push(`${p.name}: ${clubIndex(p.adj)} to ${clubIndex(hcp)}`); }
        if (cdh && cdh !== p.cdh) { if (t.people.some(q => q.id !== p.id && q.cdh === cdh)) { refused.push(p.name); continue; } todo.push(clubSet(env, code, p.id, cdh)); lines.push(`${p.name}: CDH number ${p.cdh ? 'changed' : 'added'}`); }
        continue;
      }
      if ((t.cup.locked && !me.org) || !T2_ID.test(x?.id ?? '') || byId.has(x.id)) { refused.push(name); continue; }
      if (count++ >= T2_MAX_PEOPLE) return t2fail('full', `A match can have ${T2_MAX_PEOPLE} players at most`, 409);
      put.push({ name, cdh }); todo.push(cupInsert(env, code, { id: x.id, team, name, hcp, from: now?.n ?? 1 })); if (cdh) todo.push(clubSet(env, code, x.id, cdh)); if (mail) todo.push(guestSet(env, code, x.id, await emailHash(env, mail)));
      lines.push(`${name} in, ${clubIndex(hcp)}`);
    }
    if (moved && now && await clubBegun(env, code, now.n, now.groups)) return t2fail('started', `Round ${now.n} is being played, so handicaps can’t change until it is closed`, 409);
    if (todo.length) await env.DB.batch([...todo, ...(lines.length ? [clubLog(env, code, { team, kind: body.how === 'file' ? 'file' : 'hcp', by: me.name, lines })] : [])]);
    return live(undefined, { refused, changed: lines.length });
  }

  // A team member with the same rights as the captain, except choosing assistants. Given and taken away by a tick.
  if (what === 'assist') {
    if (me.asst) return t2fail('not_captain', 'Only the captain or the organiser can choose assistants', 401);
    const p = own.has(body.id) ? byId.get(body.id) : null, on = !!body.on;
    if (!p || p.id === t.cup.teams[team].captain?.id) return t2fail('invalid', 'They are not in this team');
    if (!!p.asst !== on) await env.DB.batch([
      cupRun(env, 'INSERT INTO club_people (code, id, asst) VALUES (?1, ?2, ?3) ON CONFLICT (code, id) DO UPDATE SET asst = excluded.asst', code, p.id, on ? 1 : 0),
      clubLog(env, code, { team, kind: 'assist', by: me.name, lines: [`${p.name} ${on ? 'made assistant captain' : 'no longer assistant captain'}`] })]);
    return live();
  }

  // One player for another from the same squad, in the round being picked or about to be played
  const r = t.rounds.find(x => x.n === parseInt(body.round, 10)), out = byId.get(body.out), in_ = byId.get(body.in);
  if (!r || r.status === 'closed' || !out || !in_ || !own.has(in_.id) || !own.has(out.id) || in_.is_out) return t2fail('invalid', 'Choose someone from the squad who is not already playing');
  if (!r.groups.length) {
    // Still secret, so the other club hears nothing
    const key = t2pickKey(code, r, team), pick = await t2get(env, key);
    if (!t2held(t, r, team, pick) || !pick.ids.includes(out.id)) return t2fail('not_picked', 'They are not in your picks for this round', 409);
    if (pick.ids.includes(in_.id)) return t2fail('invalid', `${in_.name} is already playing`, 409);
    const ids = pick.ids.map(id => (id === out.id ? in_.id : id));
    await t2put(env, key, { ...pick, ids, at: Date.now() });
    await clubLog(env, code, { team, kind: 'swap', by: me.name, lines: [`Round ${r.n}: ${in_.name} for ${out.name}, before the pairings were out`] }).run();
    return live(undefined, { ids, turn: r.turns?.[team] ?? 0 });
  }
  const g = r.groups.find(x => x.players.includes(out.id));
  if (!g) return t2fail('not_picked', `${out.name} is not playing in this round`, 409);
  if (r.groups.some(x => x.players.includes(in_.id))) return t2fail('invalid', `${in_.name} is already playing`, 409);
  if (g.award) return t2fail('started', 'That match has already been decided', 409);
  const match = `match ${g.id.slice(1)}`, rows = await dualReady(env) ? (await dualLoad(env, code, r.n, g.id))[g.id].rows : [], card = await t2get(env, `${code}:card:${r.n}:${g.id}`);
  if (rows.some(x => Object.keys(x.holes).length) || card?.thru > 0) return t2fail('started', `Scores are in for ${match}, so its players can’t change. The organiser can award the point instead.`, 409);
  const opened = !!card || rows.some(x => x.phone) || !!await t2get(env, `${code}:claim:${r.n}:${g.id}`);
  if (opened && !me.org) return t2fail('started', `Scoring has been opened for ${match}. Only the organiser can swap a player now.`, 409);
  // Whoever had opened it starts again with the right players, and a scorer who is out of the match is no longer its scorer
  if (opened) await Promise.all(['claim', 'card'].map(k => env.GAMES.delete(`t2:${code}:${k}:${r.n}:${g.id}`)));
  if (rows.length) await cupRun(env, `DELETE FROM dual_cards WHERE code = ? AND round = ? AND grp = ?${opened ? '' : ' AND person = ?'}`, ...[code, r.n, g.id, ...(opened ? [] : [out.id])]).run();
  const players = g.players.map(id => (id === out.id ? in_.id : id)), next = await save({ rounds: t.rounds.map(x => (x.n !== r.n ? x : { ...x, groups: x.groups.map(y => (y.id === g.id ? { ...y, players } : y)) })) });
  await clubLog(env, code, { team, kind: 'swap', by: me.name, open: true, people: [...players, out.id], lines: [`Round ${r.n}, ${match}: ${in_.name} plays instead of ${out.name}`] }).run();
  return live(next);
}

// ── Approving a round ─────────────────────────────────────────────
// The organiser, either captain or an assistant captain closes the round being played, once every match is in. Closing one
// with a match unfinished is a decision about points, so that stays with the organiser (PUT /t/CODE).
function clubMatchIn(r, g, card) {
  if (g.award) return true;
  if (!card?.sent || Object.keys(card.dual?.x ?? {}).length) return false;
  const count = dualCount(r), v = (card.units?.find(u => u.key === 'blue')?.v ?? []).filter(x => x != null);
  return (card.thru ?? 0) >= count || (!/^stableford/.test(r.game) && Math.abs(v.reduce((n, x) => n + Math.sign(x), 0)) > count - v.length);
}
async function clubApprove(request, env, code, t, body, me) {
  const r = t.rounds.find(x => x.n === parseInt(body.round, 10)), who = await cupWho(request, env, code, t), live = async next => json({ live: await t2live(env, code, await t2reveal(env, code, next), who) });
  if (!r) return t2fail('invalid', 'That round could not be found');
  if (r.status === 'closed') return live(t2bare(t));   // someone else was first, or the answer was lost: it is done either way
  if (t.status === 'finished') return t2fail('finished', 'This match has finished', 409);
  if (t.rounds.find(x => x.status !== 'closed') !== r) return t2fail('invalid', 'An earlier round is still open', 409);
  if (!me.org && t.settings.see === 'org') return t2fail('hidden', 'The organiser is keeping the scores private until the round is closed, so only they can approve it', 403);
  const groups = r.groups.filter(g => g.players.length), cards = await t2cards(env, code, t, r.n), out = groups.filter(g => !clubMatchIn(r, g, cards[g.id]));
  if (!groups.length || out.length) return t2fail('not_in', out.length ? `Match ${out.map(g => g.id.slice(1)).join(', ')} ${out.length > 1 ? 'are' : 'is'} not in yet. Once every match is in you can approve the round.` : 'The matches are not out yet', 409);
  const next = { ...t2bare(t), rounds: t.rounds.map(x => (x === r ? { ...x, status: 'closed', closedAt: Date.now() } : x)), ...(t.rounds.some(x => x !== r && x.status !== 'closed') ? {} : { status: 'finished' }), updatedAt: Date.now() };
  await t2freeze(env, code, t, next);
  await t2put(env, code, next);
  await clubLog(env, code, { team: me.team, kind: 'close', by: me.name, lines: [`Round ${r.n} approved and closed`] }).run();
  return live(next);
}

// ── The result by email ───────────────────────────────────────────
// club_mail holds where to send it: who = 'org', a team's captain by its colour, or an assistant captain by their id.
// Each person enters their own address and proves it with a code, so nobody can have files sent to a stranger. It is
// kept as it is typed, because it has to be written to, shown only as a hint, and deleted with the match or after 180 days.
// The phone makes the two files (js/club-file.js), because all the sums are in the app. who = '~sent' says they have gone.
const MAIL_FILE = 2000000;   // each, as base64
const MAIL_PIN = 30 * 60 * 1000, MAIL_DAY = 60, MAIL_KEEP = 180 * 864e5;
const mailHmac = async (env, text) => { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.EMAIL_HASH_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))), x => x.toString(16).padStart(2, '0')).join(''); };
const mailSlot = me => (me.org ? 'org' : me.asst ? me.id : me.team);
const mailRows = (env, code) => cupAll(env, 'SELECT * FROM club_mail WHERE code = ?', code).catch(() => []);
// An organiser sees who has given an address, and everyone else only their own
async function mailView(env, code, who) {
  if (!who?.org && !who?.team) return {};
  const rows = await mailRows(env, code), x = r => ({ who: r.who, hint: emailHint(r.email), ok: !!r.ok }), slot = who.asst ? who.id : who.team;
  return { mail: { on: emailConfigured(env), sent: rows.find(r => r.who === '~sent')?.at ?? null, list: rows.filter(r => r.email && (who.org || r.who === slot)).map(x) } };
}
async function mailAddress(request, env, code, t, method, body, me) {
  const who = mailSlot(me), done = async (more = {}) => json({ ...more, live: await t2live(env, code, t, await cupWho(request, env, code, t)) });
  if (!who) return t2fail('invalid', 'Which team?');
  if (method === 'DELETE') { await cupRun(env, 'DELETE FROM club_mail WHERE code = ? AND who = ?', code, who).run(); return done(); }
  if (method !== 'POST') return err('Not found', 404);
  if (!emailConfigured(env)) return t2fail('not_configured', 'Email is not set up on the server. You can still download the result.', 503);
  const row = await cupRun(env, 'SELECT * FROM club_mail WHERE code = ? AND who = ?', code, who).first();
  if (body.pin != null) {
    const pin = normaliseCode(body.pin, 6);
    if (!row?.pin || Date.now() - row.pin_at > MAIL_PIN) return t2fail('pin_old', 'That code has run out. Send a new one.', 410);
    if (row.tries >= 6) return t2fail('busy', 'Too many tries. Send a new code.', 429);
    await cupRun(env, 'UPDATE club_mail SET tries = tries + 1 WHERE code = ? AND who = ?', code, who).run();
    if (!pin || await sha256Hex(`${code}:${who}:${pin}`) !== row.pin) return t2fail('pin_bad', 'That code is not right. Check the email and try again.', 400);
    await cupRun(env, 'UPDATE club_mail SET ok = 1, pin = NULL, at = ? WHERE code = ? AND who = ?', Date.now(), code, who).run();
    return done({ proof: await mailHmac(env, `lb-proof:${row.email}`) });   // so that this phone need not ask again for the next match
  }
  const email = cleanEmail(body.email);
  if (!email) return t2fail('invalid', 'Enter an email address');
  const known = typeof body.proof === 'string' && sameText(body.proof, await mailHmac(env, `lb-proof:${email}`));
  const pin = known ? null : randomCode(6);
  if (!known && (!await rateLimit(env, `club_mail:${await clientKey(request)}`, 10, 3600) || !await rateLimit(env, `club_mail_to:${await emailHash(env, email)}`, 5, 86400) || !await rateLimit(env, 'club_mail_day', MAIL_DAY, 86400))) return t2fail('busy', 'Too many codes have been sent. Try again later.', 429);
  await cupRun(env, 'INSERT INTO club_mail (code, who, email, ok, pin, pin_at, tries, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?6) ON CONFLICT (code, who) DO UPDATE SET email = excluded.email, ok = excluded.ok, pin = excluded.pin, pin_at = excluded.pin_at, tries = 0, at = excluded.at', code, who, email, known ? 1 : 0, pin && await sha256Hex(`${code}:${who}:${pin}`), Date.now()).run();
  if (known) return done({ ok: true });
  const sent = await sendEmail(env, { to: email, subject: `${groupCode(pin, 3)} is your Leaderboard code`, text: `Your code is ${groupCode(pin, 3)}\n\nEnter it in Leaderboard to get the result of a Club Match by email. It works for 30 minutes.\n\nIf you did not ask for this, ignore it and nothing will be sent to you.\n\nLeaderboard` });
  return sent.ok ? done({ asked: true }) : t2fail('email_failed', 'The code could not be emailed. Check the address, or try again in a few minutes.', 503);
}
// { pdf, xlsx, auto }. An organiser sends it to everyone it is for, a captain only to themselves. The phone that approved
// the last round sends it by itself (auto), once, to everyone it is for, whoever's phone that is.
async function mailResult(env, code, t, body, me) {
  if (!emailConfigured(env)) return t2fail('not_configured', 'Email is not set up on the server. You can still download the result.', 503);
  if (t.status !== 'finished' && !t.rounds.some(r => r.status === 'closed')) return t2fail('not_over', 'The result can be sent once a round is closed', 409);
  const is = (v, start) => typeof v === 'string' && v.length <= MAIL_FILE && v.startsWith(start) && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
  if (!is(body.pdf, 'JVBERi0') || !is(body.xlsx, 'UEsDB')) return t2fail('invalid', 'Those files could not be read');
  const rows = await mailRows(env, code), all = me.org || (!!body.auto && t.status === 'finished' && !!await cupRun(env, `SELECT id FROM club_log WHERE code = ? AND kind = 'close' AND team = ?`, code, me.team).first()), helpers = new Set(t.settings.mailAsst !== false ? t.people.filter(p => p.asst).map(p => p.id) : []);
  const to = [...new Set(rows.filter(r => r.ok && r.email && (!all ? r.who === mailSlot(me) : r.who === 'org' || (T2_TEAMS.includes(r.who) ? t.settings.mailCaps !== false : helpers.has(r.who)))).map(r => r.email))];
  if (body.auto && (!all || rows.some(r => r.who === '~sent'))) return json({ sent: 0, already: true });
  if (!to.length) return json({ sent: 0 });
  if (!await rateLimit(env, `club_result:${code}`, 10, 86400)) return t2fail('busy', 'This result has been sent many times today. Try again tomorrow.', 429);
  const name = t.name.replace(/[^\p{L}\p{N} '&()-]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Club Match', teams = T2_TEAMS.map(k => t.cup.teams[k].name);
  let sent = 0;
  for (const email of to) {
    if (!await rateLimit(env, 'club_result_day', MAIL_DAY, 86400)) break;
    const got = await sendEmail(env, { to: email, subject: `Result: ${t.name}`, text: `${teams[0]} v ${teams[1]}\n\nThe result is attached as a PDF and as a spreadsheet: every match, the points, each hole and the handicaps used.\n\nSee it in Leaderboard: ${APP_ORIGIN}/t/${code}\n\nYou asked for this on your captain’s or organiser’s page in the app, where you can also stop it.\n\nLeaderboard`,
      attachments: [{ filename: `${name}.pdf`, content: body.pdf }, { filename: `${name}.xlsx`, content: body.xlsx }] });
    if (got.ok) sent++;
  }
  if (sent && all) await cupRun(env, `INSERT INTO club_mail (code, who, at) VALUES (?1, '~sent', ?2) ON CONFLICT (code, who) DO UPDATE SET at = excluded.at`, code, Date.now()).run();
  return sent ? json({ sent, missed: to.length - sent }) : t2fail('email_failed', 'The email could not be sent. Try again in a few minutes, or download the files.', 503);
}

// ── Leagues ───────────────────────────────────────────────────────
// A season of Club Matches between several clubs. All in D1, so it has no second copy in KV:
//   leagues        one row each: body = { name, clubs, fixtures, table, first, points, games, min, sponsor, status }, rev goes up by one with each save
//                  first = what the table goes by: 'league' points or 'match' points. The other one splits clubs that are level.
//                  A fixture's result is typed in by hand. hand = the fixture was only made to hold one. leg = the fixture it is the return of.
//   league_games   which Club Match belongs to which fixture, so a match can say what league it is in
//   league_kept    a finished match as it was last seen, so the table still adds up once the match itself has expired
//   league_art     the clubs' crests and the sponsor's logo
//   club_notes     key moments a captain has added to a Club Match. Used whether or not it is in a league
// The table and the stats are added up in the app (js/league.js). This only says which matches have changed since, and
// hands them over as anyone may see them: never picks that are still secret, messages or CDH numbers.
const LEAGUE_TABLES = [
  `CREATE TABLE IF NOT EXISTS leagues (code TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, body TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, made_at INTEGER NOT NULL, at INTEGER NOT NULL, deleted_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS league_games (league TEXT NOT NULL, fixture TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY (league, fixture))`,
  `CREATE INDEX IF NOT EXISTS idx_league_games_code ON league_games (code)`,
  `CREATE TABLE IF NOT EXISTS league_kept (code TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS league_art (code TEXT NOT NULL, slot TEXT NOT NULL, ver TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (code, slot))`,
  `CREATE TABLE IF NOT EXISTS club_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, team TEXT NOT NULL, body TEXT NOT NULL, player TEXT, by_name TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_club_notes_code ON club_notes (code, id)`,
];
const LEAGUE_CLUBS = 16, LEAGUE_FIXTURES = 240, LEAGUE_NOTES = 20, LEAGUE_KEEP = 800 * 864e5;
let leagueMade = false;
async function leagueReady(env) {
  if (!env.DB) return false;
  if (!leagueMade) try { await env.DB.batch(LEAGUE_TABLES.map(s => env.DB.prepare(s))); leagueMade = true; } catch (e) { console.error('league tables', e); }
  return leagueMade;
}
const leagueOf = async (env, code) => (env.DB ? cupRun(env, 'SELECT * FROM leagues WHERE code = ?', code).first().catch(() => null) : null);

const leagueNames = v => (Array.isArray(v) ? v : []).slice(0, 2).map(n => t2text(n, 40)).filter(Boolean);
// What a phone sent, with only what belongs in it, or a sentence that says what is wrong
function leagueBody(b) {
  const num = (v, max) => Math.min(max, Math.max(0, Math.round((Number(v) || 0) * 2) / 2)), name = t2text(b.name, 60), clubs = [], fixtures = [], ids = new Set(), names = new Set();
  if (!name) return 'Give the league a name';
  for (const c of (Array.isArray(b.clubs) ? b.clubs : []).slice(0, LEAGUE_CLUBS + 1)) {
    const n = t2text(c?.name, 24), id = String(c?.id ?? '');
    if (!n || !/^c[a-z0-9]{1,8}$/.test(id) || ids.has(id) || names.has(t2same(n))) return 'Every club needs its own name';
    ids.add(id); names.add(t2same(n));
    clubs.push({ id, name: n, short: t2text(c.short, 4).toUpperCase() || n.slice(0, 3).toUpperCase(), colour: /^#[0-9a-f]{6}$/i.test(c.colour ?? '') ? c.colour.toLowerCase() : '#1b4fa3' });
  }
  if (clubs.length < 2 || clubs.length > LEAGUE_CLUBS) return `A league has 2 to ${LEAGUE_CLUBS} clubs`;
  // Who played whom in a result typed in by hand, when somebody has said
  const played = list => (Array.isArray(list) ? list : []).slice(0, 36).map(m => ({ home: leagueNames(m?.home), away: leagueNames(m?.away), side: ['home', 'away'].includes(m?.side) ? m.side : null })).filter(m => m.home.length && m.away.length);
  const typed = r => { const note = t2text(r.note, 120), by = t2text(r.by, 40), matches = played(r.matches); return { home: num(r.home, 99), away: num(r.away, 99), ...(note ? { note } : {}), ...(by ? { by } : {}), ...(matches.length ? { matches } : {}) }; };
  const games = v => { const g = (Array.isArray(v) ? v : []).filter(x => T2_CUP_GAMES[x]).slice(0, 4); return g.length ? g : ['betterball']; }, used = new Set(), codes = new Set();
  for (const f of (Array.isArray(b.fixtures) ? b.fixtures : []).slice(0, LEAGUE_FIXTURES + 1)) {
    const id = String(f?.id ?? ''), code = /^[A-Z0-9]{6}$/.test(f?.code ?? '') ? f.code : null, r = f?.result;
    if (!/^f[a-z0-9]{1,8}$/.test(id) || used.has(id) || !ids.has(f.home) || !ids.has(f.away) || f.home === f.away) return 'A fixture is between two different clubs in the league';
    if (code && codes.has(code)) return 'That Club Match is already another fixture';
    used.add(id); if (code) codes.add(code);
    fixtures.push({ id, home: f.home, away: f.away, date: /^\d{4}-\d\d-\d\d$/.test(f.date ?? '') ? f.date : null, course: f.course?.name ? { id: t2text(f.course.id, 60), name: t2text(f.course.name, 80) } : null, games: games(f.games), code, result: r && !code ? typed(r) : null, ...(f.hand && r && !code ? { hand: true } : {}), ...(/^f[a-z0-9]{1,8}$/.test(f.leg ?? '') && f.leg !== id ? { leg: f.leg } : {}) });
  }
  if (fixtures.length > LEAGUE_FIXTURES) return `A league has up to ${LEAGUE_FIXTURES} fixtures`;
  const p = b.points ?? {};
  // No table only when it says so: leagues from before this could be turned off have one
  return { name, clubs, fixtures, table: b.table !== false, first: b.first === 'match' ? 'match' : 'league', points: { win: num(p.win ?? 2, 20), draw: num(p.draw ?? 1, 20), loss: num(p.loss, 20), match: !!p.match }, games: games(b.games), min: Math.min(T2_MAX_PEOPLE / 2, Math.max(1, Math.round(Number(b.min)) || 12)), sponsor: { name: t2text(b.sponsor?.name, 40) }, status: b.status === 'finished' ? 'finished' : 'open' };
}

// The league, and for each match in it the number of its last change. A phone fetches the ones whose number is new to it.
async function leagueLive(env, row) {
  const body = JSON.parse(row.body), codes = [...new Set(body.fixtures.map(f => f.code).filter(Boolean))], [art, ...parts] = await Promise.all([
    cupAll(env, 'SELECT slot, ver FROM league_art WHERE code = ?', row.code),
    ...Array.from({ length: Math.ceil(codes.length / 80) }, (_, i) => codes.slice(i * 80, (i + 1) * 80)).map(some => cupAll(env, `SELECT code, MAX(id) AS id FROM t2_changes WHERE code IN (${some.map(() => '?').join(',')}) GROUP BY code`, ...some))]);
  const ver = Object.fromEntries(art.map(a => [a.slot, a.ver])), mark = Object.fromEntries(parts.flat().map(r => [r.code, r.id]));
  body.clubs.forEach(c => { if (ver[c.id]) c.crest = ver[c.id]; });
  if (ver.sponsor) body.sponsor.art = ver.sponsor;
  return { league: { ...body, code: row.code, rev: row.rev, createdAt: row.made_at, updatedAt: row.at }, marks: Object.fromEntries(body.fixtures.filter(f => f.code).map(f => [f.id, mark[f.code] ?? 0])) };
}

const leagueNotes = async (env, code) => (await leagueReady(env) ? cupAll(env, 'SELECT id, team, body AS text, player, by_name AS by, at FROM club_notes WHERE code = ? ORDER BY id', code) : []);
// Adds every hole's own scores to the cards in an answer. Only to the ones that are there, so nothing kept back is added.
async function clubHoles(env, code, t, live) {
  const cards = Object.fromEntries(await Promise.all(t.rounds.map(async r => [r.n, await t2cards(env, code, t, r.n, true)])));
  Object.entries(live.scores).forEach(([n, groups]) => Object.entries(groups).forEach(([g, c]) => { const s = cards[n]?.[g]?.state; if (s) c.state = { start: s.start, log: s.log.map(e => ({ g: e.g, ...(e.p ? { p: e.p } : {}), ...(e.pp ? { pp: e.pp } : {}) })) }; }));
  return live.scores;
}
// A Club Match as anyone may see it, with the holes of every card, which is where the moments come from
async function leagueMatch(env, code) {
  const mark = await env.GAMES.all?.(code) ?? 0, saved = await t2get(env, code);
  if (saved && !saved.deletedAt && saved.cup?.club) {
    const t = await t2reveal(env, code, saved), live = await t2live(env, code, t, null), in_ = new Set(t.rounds.flatMap(r => r.groups.flatMap(g => g.players)));
    await clubHoles(env, code, t, live);
    const { name, status, starts, settings, rounds, cup } = live.t, out = { live: { t: { name, status, starts, settings, rounds, cup: { club: true, min: cup.min, out: [], teams: Object.fromEntries(T2_TEAMS.map(k => [k, { name: cup.teams[k].name, players: cup.teams[k].players.filter(id => in_.has(id)) }])) } }, players: live.players.filter(p => in_.has(p.id)).map(({ id, name, hcp, adj }) => ({ id, name, hcp, adj })), scores: live.scores }, notes: await leagueNotes(env, code) };
    if (status === 'finished') await cupRun(env, 'INSERT INTO league_kept (code, body, at) VALUES (?1, ?2, ?3) ON CONFLICT (code) DO UPDATE SET body = excluded.body, at = excluded.at', code, JSON.stringify(out), Date.now()).run().catch(e => console.error('league kept', e && e.message));
    return { mark, ...out };
  }
  const kept = await cupRun(env, 'SELECT body FROM league_kept WHERE code = ?', code).first();
  return kept ? { mark, ...JSON.parse(kept.body), kept: true } : { mark, gone: true };
}

async function leagueArt(env, code, slot, ver) {
  const row = await leagueReady(env) ? await cupRun(env, 'SELECT ver, data FROM league_art WHERE code = ? AND slot = ?', code, slot).first() : null;
  return row?.ver === ver ? row.data : null;
}
async function leagueTidy(env) {
  if (!await leagueReady(env)) return;
  const due = await cupAll(env, 'SELECT code FROM leagues WHERE deleted_at < ?1 OR at < ?2 LIMIT 3', Date.now() - T2_DELETED * 1000, Date.now() - LEAGUE_KEEP);
  for (const { code } of due) await env.DB.batch(['DELETE FROM league_kept WHERE code IN (SELECT code FROM league_games WHERE league = ?1) AND code NOT IN (SELECT code FROM league_games WHERE league <> ?1)', 'DELETE FROM league_games WHERE league = ?1', 'DELETE FROM league_art WHERE code = ?1', 'DELETE FROM leagues WHERE code = ?1'].map(s => cupRun(env, s, code)));
}

async function leagueMake(request, env, ctx) {
  if (!await leagueReady(env) || !await cupReady(env) || !await liveReady(env)) return t2fail('not_configured', 'Leagues are not ready on the server yet', 503);
  const body = await t2body(request, T2_MAX_BODY), lg = body && leagueBody(body);
  if (!lg || typeof lg === 'string') return t2fail('invalid', lg || 'Some details are missing');
  if (!/^[0-9a-f]{64}$/.test(body.organiserHash ?? '')) return t2fail('invalid', 'organiserHash required');
  const bad = await accessStop(request, env, ctx, 'league') ?? await leagueLinks(env, lg, []); if (bad) return bad;
  const code = await t2newCode(env);
  if (!code) return t2fail('busy', 'Could not make a code. Try again.', 503);
  ctx?.waitUntil?.(leagueTidy(env).catch(e => console.error('league tidy', e)));
  await env.DB.batch([cupRun(env, 'INSERT INTO leagues (code, secret_hash, body, made_at, at) VALUES (?1, ?2, ?3, ?4, ?4)', code, body.organiserHash, JSON.stringify(lg), Date.now()), ...leagueGames(env, code, lg)]);
  return json({ code }, 201);
}
const leagueGames = (env, code, lg) => [cupRun(env, 'DELETE FROM league_games WHERE league = ?', code), ...lg.fixtures.filter(f => f.code).map(f => cupRun(env, 'INSERT INTO league_games (league, fixture, code) VALUES (?, ?, ?)', code, f.id, f.code))];
// A match that is new to the league has to be a Club Match that is there
async function leagueLinks(env, lg, had) {
  for (const code of lg.fixtures.map(f => f.code).filter(c => c && !had.includes(c)).slice(0, 20)) {
    const t = await t2get(env, code);
    if (!t || t.deletedAt) return t2fail('no_match', `There is no Club Match with the code ${code}`, 404);
    if (!t.cup?.club) return t2fail('no_match', `${code} is not a Club Match`, 400);
  }
  return null;
}

// The clubs in this league that someone is captain or assistant captain of, from the keys of their Club Matches in it
async function leagueCaptain(env, lg, keys) {
  const out = { clubs: new Set(), name: '' };
  for (const k of (Array.isArray(keys) ? keys : []).slice(0, 6)) {
    const f = lg.fixtures.find(x => x.code && x.code === k?.code), t = f && typeof k.key === 'string' ? await t2get(env, f.code) : null;
    if (!t || t.deletedAt || !t.cup?.club) continue;
    const team = await t2captain(env, f.code, t, k.key); if (!team) continue;
    const club = lg.clubs.find(c => t2same(c.name) === t2same(t.cup.teams[team].name))?.id ?? (team === 'blue' ? f.home : f.away);
    out.clubs.add(club); out.name ||= `${lg.clubs.find(c => c.id === club)?.name ?? 'A'} captain`;
  }
  return out;
}
// A result typed in by hand: by an organiser for any fixture, by a captain for their own club's. One scored in the app is
// never changed here. An organiser has to take the match out of the league first.
async function leagueResult(request, env, code, id, org, remove) {
  const body = await t2body(request, 30000), x = body?.fixture, num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 99;
  if (!body || (!remove && (!num(x?.result?.home) || !num(x?.result?.away)))) return t2fail('invalid', 'Enter the match score for both clubs');
  for (let i = 0; i < 4; i++) {   // again from the newest copy when somebody else saves in between
    const row = await leagueOf(env, code), lg = JSON.parse(row.body), who = org ? null : await leagueCaptain(env, lg, body.keys), mine = f => org || who.clubs.has(f.home) || who.clubs.has(f.away);
    if (!org && !who.clubs.size) return t2fail('not_captain', 'Only an organiser or a captain in this league can do that', 401);
    if (!org && lg.status === 'finished') return t2fail('finished', 'This season has finished', 409);
    let f = lg.fixtures.find(q => q.id === id);
    if (f && !mine(f)) return t2fail('not_captain', 'That fixture is between two other clubs', 401);
    if (f?.code) return t2fail('locked', 'That match is scored in Leaderboard, so its result can’t be typed in', 409);
    if (remove) {
      if (!f?.result) return json(await leagueLive(env, row));
      lg.fixtures = f.hand ? lg.fixtures.filter(q => q !== f) : lg.fixtures.map(q => (q === f ? { ...q, result: null } : q));
    } else {
      // One that was waiting to be played between the same two is used, rather than have it twice
      const open = f ? [] : lg.fixtures.filter(q => q.home === x.home && q.away === x.away && !q.code && !q.result), had = f ?? open.find(q => q.date === x.date) ?? open[0];
      const next = { ...(had ?? { id, games: lg.games, course: null, code: null, hand: true }), home: x.home, away: x.away, date: x.date ?? (f ? null : had?.date ?? null), result: { ...x.result, by: who?.name || t2text(body.by, 40) || 'The organiser' } };
      if (!mine(next)) return t2fail('not_captain', 'One of the two clubs has to be yours', 401);
      lg.fixtures = had ? lg.fixtures.map(q => (q === had ? next : q)) : [...lg.fixtures, next];
    }
    const good = leagueBody(lg);
    if (typeof good === 'string') return t2fail('invalid', good);
    const got = await cupRun(env, 'UPDATE leagues SET body = ?, rev = rev + 1, at = ? WHERE code = ? AND rev = ? AND deleted_at IS NULL', JSON.stringify(good), Date.now(), code, row.rev).run();
    if (got.meta.changes) return json(await leagueLive(env, await leagueOf(env, code)));
  }
  return t2fail('busy', 'The league is being changed. Try again.', 503);
}

async function handleLeague(request, env, ctx, row, method, what, a) {
  const { code } = row, org = await isOrganiser(request, { organiserHash: row.secret_hash }), no = () => t2fail('not_organiser', 'Only an organiser of this league can change it', 401);
  await leagueReady(env);
  if (what === 'restore' && a == null && method === 'POST') {
    if (!org) return no();
    await cupRun(env, 'UPDATE leagues SET deleted_at = NULL, at = ? WHERE code = ?', Date.now(), code).run();
    return json(await leagueLive(env, row));
  }
  if (row.deleted_at) return t2fail('deleted', 'The organiser has deleted this league', 410, { at: row.deleted_at });
  if (!what && method === 'GET') return json(await leagueLive(env, row));
  if (what === 'organiser' && method === 'GET') return org ? json({ ok: true, league: true }) : t2fail('not_organiser', 'This link is not for an organiser of this league', 401);
  // One fixture's Club Match, for the table and the stats
  if (what === 'match' && a && method === 'GET') { const f = JSON.parse(row.body).fixtures.find(x => x.id === a); return f?.code ? json(await leagueMatch(env, f.code)) : t2fail('no_match', 'That fixture has no match yet', 404); }
  if (what === 'result' && /^f[a-z0-9]{1,8}$/.test(a ?? '') && ['PUT', 'DELETE'].includes(method)) return leagueResult(request, env, code, a, org, method === 'DELETE');
  if (!org) return method === 'GET' ? err('Not found', 404) : no();
  if (!what && method === 'DELETE') { const at = Date.now(); await cupRun(env, 'UPDATE leagues SET deleted_at = ? WHERE code = ?', at, code).run(); return json({ ok: true, deletedAt: at }); }
  if (!what && method === 'PUT') {
    const body = await t2body(request, T2_MAX_BODY), lg = body && leagueBody(body);
    if (!lg || typeof lg === 'string') return t2fail('invalid', lg || 'Those changes are not valid');
    const bad = await leagueLinks(env, lg, JSON.parse(row.body).fixtures.map(f => f.code)); if (bad) return bad;
    // Two organisers: whoever saves from an older copy is told, and starts again from the newer one
    const got = await cupRun(env, 'UPDATE leagues SET body = ?, rev = rev + 1, at = ? WHERE code = ? AND rev = ?', JSON.stringify(lg), Date.now(), code, Number(body.rev) || 0).run();
    const now = await leagueOf(env, code);
    if (!got.meta.changes) return t2fail('changed', 'Another organiser has just changed this league. Check it and try again.', 409, await leagueLive(env, now));
    await env.DB.batch(leagueGames(env, code, lg));
    return json(await leagueLive(env, now));
  }
  if (what === 'art' && a && method === 'PUT') {
    if (a !== 'sponsor' && !JSON.parse(row.body).clubs.some(c => c.id === a)) return err('Not found', 404);
    const body = await t2body(request, CLUB_ART + 2000);
    if (!body) return t2fail('invalid', 'That picture is too big');
    if (body.data != null && !clubPicture(body.data)) return t2fail('invalid', 'Use a PNG, JPG or WebP picture');
    if (body.data) await cupRun(env, 'INSERT INTO league_art (code, slot, ver, data) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (code, slot) DO UPDATE SET ver = excluded.ver, data = excluded.data', code, a, (await sha256Hex(body.data)).slice(0, 12), body.data).run();
    else await cupRun(env, 'DELETE FROM league_art WHERE code = ? AND slot = ?', code, a).run();
    return json(await leagueLive(env, row));
  }
  return err('Not found', 404);
}

// Each on its own: the tables for one of the two may never have been made
const cupWipe = async (env, codes) => { if (env.DB && codes.length) await Promise.all(codes.map(c => liveWipe(env, c))); if (env.DB && codes.length) await Promise.all([CUP_ALL, CLUB_ALL, ['club_notes'], ['dual_cards', 'dual_fixes']].map(all => env.DB.batch(codes.flatMap(c => all.map(x => cupRun(env, `DELETE FROM ${x} WHERE code = ?`, c)))).catch(() => {}))); };
// Tournaments that have run out of time in KV
async function cupTidy(env) {
  const old = Date.now() - (T2_TTL + 7 * 86400) * 1000;
  if (env.DB) for (const [table, at] of [['cup_teams', 'touched_at'], ['dual_cards', 'updated_at']]) await cupWipe(env, (await cupAll(env, `SELECT code FROM ${table} GROUP BY code HAVING MAX(${at}) < ? LIMIT 5`, old).catch(() => [])).map(r => r.code));
  if (env.DB) await cupRun(env, 'DELETE FROM t2_now WHERE at < ?', old).run().catch(() => {});
  if (env.DB) await cupRun(env, 'DELETE FROM club_mail WHERE at < ?', Date.now() - MAIL_KEEP).run().catch(() => {});
}

// ── Dual-scorer check ─────────────────────────────────────────────
// With t.settings.dual on, two people score each match or group on their own phones, one a side: a = Blue or the first
// pair, b = Red or the second pair. In a group with no pairs, a and b are any two of its players. A hole is locked once
// both sides have the same scores. It never waits for a second scorer: what one of them enters counts at once.
// Both sides must be seen at the same moment, so they are kept in D1 and not in KV:
//   dual_cards   one row a side: who scores it, on which phone (SHA-256), and every hole as that side entered it
//   dual_fixes   holes settled by an organiser. Only ever added to, so it is also the record of what was changed
// Neither side can write to the other's row. The card everyone sees is put together from both by dualCard().
// The KV claim and card are still written at the start and the end, and whenever the check is switched off, so that
// everything else in this file finds what it expects.
const DUAL_TABLES = [
  `CREATE TABLE IF NOT EXISTS dual_cards (code TEXT NOT NULL, round INTEGER NOT NULL, grp TEXT NOT NULL, side TEXT NOT NULL, person TEXT, named INTEGER NOT NULL DEFAULT 0, name TEXT, phone TEXT, holes TEXT NOT NULL DEFAULT '{}', card TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (code, round, grp, side))`,
  `CREATE TABLE IF NOT EXISTS dual_fixes (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, round INTEGER NOT NULL, grp TEXT NOT NULL, hole INTEGER NOT NULL, entry TEXT NOT NULL, was TEXT NOT NULL, by_name TEXT, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_dual_fixes_code ON dual_fixes (code, round, grp)`,
];
const DUAL_SIDES = ['a', 'b'], DUAL_PAIRS = ['betterball', 'csm', 'scramble2', 'shamble2', 'foursomes', 'greensomes'];
let dualMade = false;
async function dualReady(env) {
  if (!env.DB) return false;
  if (dualMade) return true;
  try { await env.DB.batch(DUAL_TABLES.map(s => env.DB.prepare(s))); dualMade = true; } catch (e) { console.error('dual tables', e); }
  return dualMade;
}
const isDual = async (env, t) => !!t.settings?.dual && await dualReady(env);
const dualOther = s => (s === 'a' ? 'b' : 'a');
// Whose side a player is on. null when the group has no sides, or they are not in it
function dualSideOf(t, g, id) {
  const at = g.players.indexOf(id);
  if (at < 0) return null;
  if (t.cup) return at < g.players.length / 2 ? 'a' : 'b';
  return DUAL_PAIRS.includes(t.settings.game) ? (at < 2 ? 'a' : 'b') : null;
}
// Singles go off two matches at a time, matches 1 and 2, then 3 and 4, and the four score as one group: one scorer a side
// for both matches. The other match in the tee group, or null
const dualMate = (t, r, g) => (t.cup && T2_CUP_GAMES[r.game] === 1 ? r.groups[r.groups.findIndex(x => x.id === g.id) ^ 1] ?? null : null);
function dualSideIn(t, r, g, id) {
  const mate = dualMate(t, r, g);
  return dualSideOf(t, g, id) ?? (mate ? dualSideOf(t, mate, id) : null);
}
const dualRead = r => ({ ...r, holes: JSON.parse(r.holes), card: r.card ? JSON.parse(r.card) : null });
// Everything held for a round, by group: { [group]: { rows, fixes: { [hole]: latest }, log } }
async function dualLoad(env, code, n, gid = null) {
  const and = gid ? ' AND grp = ?' : '', args = gid ? [code, n, gid] : [code, n], out = {};
  const [rows, log] = await Promise.all([cupAll(env, `SELECT * FROM dual_cards WHERE code = ? AND round = ?${and} ORDER BY side`, ...args), cupAll(env, `SELECT * FROM dual_fixes WHERE code = ? AND round = ?${and} ORDER BY id`, ...args)]);
  const at = g => (out[g] ??= { rows: [], fixes: {}, log: [] });
  if (gid) at(gid);
  rows.forEach(r => at(r.grp).rows.push(dualRead(r)));
  // A hole changed since, while the check was off, is no longer as the organiser set it
  const after = f => out[f.grp]?.rows.some(x => x.holes[f.hole]?.off && x.holes[f.hole].at >= f.at);
  log.forEach(f => { const x = { hole: f.hole, entry: JSON.parse(f.entry), was: JSON.parse(f.was), by: f.by_name, at: f.at }; at(f.grp).log.push(x); if (!after(f)) at(f.grp).fixes[f.hole] = x; });
  return out;
}
const dualCount = r => (r.holes === 18 ? 18 : 9);
const dualOffset = r => (r.holes === 'back9' ? 9 : 0);
/**
 * How each hole stands, and the entry that counts:
 *   '2' both agree, '1' one scorer only, 'w' waiting for the other scorer, 'x' they differ, 'o' settled by an organiser,
 *   'p' scored while the check was off, '-' not played
 * While they differ, the entry that came in first is shown, marked as provisional.
 */
function dualHolesOf(d, r) {
  const [a, b] = DUAL_SIDES.map(s => d.rows.find(x => x.side === s));
  return Array.from({ length: dualCount(r) }, (_, i) => {
    const x = a?.holes[i], y = b?.holes[i], fix = d.fixes[i];
    if (fix) return { st: 'o', e: fix.entry };
    if (x && y) return x.k === y.k ? { st: '2', e: x } : { st: 'x', e: (y.at ?? 0) < (x.at ?? 0) ? y : x };
    if (!x && !y) return { st: '-', e: null };
    if ((x ?? y).off) return { st: 'p', e: x ?? y };
    const mine = x ? a : b, them = x ? b : a;
    return { st: them?.phone && r.status !== 'closed' && !mine.card?.sent ? 'w' : '1', e: x ?? y };
  });
}
// The group's card, in the shape a scoring phone sends (groupCard() in js/standings.js)
function dualCard(d, r, t) {
  const rows = d.rows.filter(x => x.card), lead = rows.find(x => x.side === 'a') ?? rows[0];
  if (!lead) return null;
  const holes = dualHolesOf(d, r), thru = holes.filter(h => h.e).length, count = dualCount(r), own = lead.card.players.length > 0 && holes.some(h => h.e?.s);
  const list = (i, k) => holes.map(h => h.e?.u?.[i]?.[k] ?? null), sum = (j, k) => holes.reduce((n, h) => n + (h.e?.s?.[j]?.[k] ?? 0), 0);
  const units = lead.card.units.map((u, i) => {
    const v = list(i, 0), g = list(i, 1), up = list(i, 2);
    // A match is a list of the holes played so far
    return { key: u.key, ids: u.ids, v: t.cup ? v.slice(0, thru) : v, ...(g.some(x => x != null) ? { g } : {}), ...(up.some(Boolean) ? { up: up.map(Boolean) } : {}) };
  });
  const start = lead.card.start, first = start - 1 - dualOffset(r), log = [];
  for (let i = 0; i < count; i++) { const e = holes[(first + i + count) % count].e; if (!e) break; log.push({ g: e.g, ...(e.p ? { p: e.p } : {}), ...(e.pp ? { pp: e.pp } : {}), k: e.k }); }
  const newest = [...rows].sort((x, y) => x.updated_at - y.updated_at), at = Math.max(...rows.map(x => x.updated_at), ...d.log.map(f => f.at));
  const x = {}, fix = {};
  holes.forEach((h, i) => { if (h.st === 'x') x[i] = Object.fromEntries(DUAL_SIDES.map(s => [s, d.rows.find(q => q.side === s).holes[i].k])); if (h.st === 'o') fix[i] = { k: h.e.k, by: d.fixes[i].by, at: d.fixes[i].at, was: d.fixes[i].was }; });
  return {
    units, players: lead.card.players.map((p, j) => ({ id: p.id, hcp: p.hcp, ...(own ? { gross: sum(j, 0), pts: sum(j, 1) } : {}) })), thru, count,
    ld: Object.assign({}, ...newest.map(q => q.card.ld)), ntp: Object.assign({}, ...newest.map(q => q.card.ntp)),
    sent: rows.some(q => q.card.sent), at, by: rows.map(q => q.name).join(' and '), state: { start, log }, dual: { st: holes.map(h => h.st).join(''), ...(Object.keys(x).length ? { x } : {}), ...(Object.keys(fix).length ? { fix } : {}) },
  };
}
const dualSeats = d => Object.fromEntries(d.rows.map(r => [r.side, { id: r.person, name: r.name, on: !!r.phone, named: !!r.named }]));
// What a scoring phone needs: both sides' entries, how each hole stands, and which side the phone still scores
function dualView(d, r, phone) {
  const bare = e => e && { g: e.g, ...(e.p ? { p: e.p } : {}), ...(e.pp ? { pp: e.pp } : {}), k: e.k, ...(e.off ? { off: 1 } : {}) };
  const lead = d.rows.find(x => x.card);
  return {
    side: d.rows.find(x => x.phone === phone)?.side ?? null, seats: dualSeats(d), st: dualHolesOf(d, r).map(h => h.st).join(''), start: lead?.card.start ?? null, players: lead?.card.players.map(p => p.id) ?? null,
    ...Object.fromEntries(d.rows.map(x => [x.side, Object.fromEntries(Object.entries(x.holes).map(([i, e]) => [i, bare(e)]))])),
    fix: Object.fromEntries(Object.entries(d.fixes).map(([i, f]) => [i, { ...bare(f.entry), by: f.by, at: f.at, was: f.was }])),
  };
}

// The holes in a card as a phone sends it, checked, by their place on the card
function dualEntries(card, r, from = 0) {
  const count = dualCount(r), first = (parseInt(card.state?.start, 10) || 1) - 1 - dualOffset(r), out = {}, num = v => (typeof v === 'number' && Number.isFinite(v) ? Math.min(200, Math.max(-200, v)) : null);
  (Array.isArray(card.state?.log) ? card.state.log : []).slice(0, count).forEach((e, j) => {
    const g = Array.isArray(e?.g) ? e.g.slice(0, 6).map(num) : [];
    if (!g.length) return;
    const i = ((first + j) % count + count) % count, flags = a => (Array.isArray(a) && a.some(Boolean) ? a.slice(0, 4).map(Boolean) : null), p = flags(e.p), pp = flags(e.pp);
    out[i] = {
      g, ...(p ? { p } : {}), ...(pp ? { pp } : {}), k: t2text(e.k ?? g.join('-'), 40), at: from, ...(e.o === 0 ? { o: 0 } : {}), ...(e.c === 1 ? { c: 1 } : {}), ...(e.f === 1 ? { f: 1 } : {}),
      u: card.units.slice(0, 4).map(u => [num(u?.v?.[i]), num(u?.g?.[i]), u?.up?.[i] ? 1 : 0]),
      ...(Array.isArray(card.per) ? { s: card.per.slice(0, 4).map(q => [num(q?.gross?.[i]) ?? 0, num(q?.pts?.[i]) ?? 0]) } : {}),
    };
  });
  return out;
}
const dualMeta = (card, r) => ({
  units: card.units.slice(0, 4).map(u => ({ key: t2text(u?.key, 80), ids: (Array.isArray(u?.ids) ? u.ids : []).filter(id => T2_ID.test(id)).slice(0, 4) })),
  players: (Array.isArray(card.players) ? card.players : []).slice(0, 4).map(p => ({ id: T2_ID.test(p?.id ?? '') ? p.id : '', hcp: Number(p?.hcp) || 0 })),
  ld: card.ld ?? {}, ntp: card.ntp ?? {}, sent: !!card.sent, start: Math.min(18, Math.max(1, parseInt(card.state?.start, 10) || 1 + dualOffset(r))),
});

// Who is asking: { id: the player they are, org, side: the side whose captain they are }
async function dualWho(request, env, code, t, body) {
  const side = k => (k ? DUAL_SIDES[T2_TEAMS.indexOf(k)] : null);
  if (squads(t)) { const w = await cupWho(request, env, code, t); return { id: w.id, org: w.org, side: side(w.team) }; }
  return { id: T2_ID.test(body?.id ?? '') ? body.id : null, org: await isOrganiser(request, t), side: side(t.cup ? await t2captain(env, code, t, body?.key) : null) };
}
const dualSideName = (t, g, s) => (t.cup ? t.cup.teams[T2_TEAMS[DUAL_SIDES.indexOf(s)]].name : 'this group');

/**
 * Take up a side on this phone. The person named for it comes first, then the first of that side's own players to open
 * scoring. An organiser, or that team's captain, can take a side by asking for it. Answers { side } or a Response.
 */
async function dualClaim(request, env, code, t, r, g, body, d) {
  const phone = await sha256Hex(t2text(body.scorer, 80)), held = d.rows.find(x => x.phone === phone);
  if (held) return { side: held.side, phone };
  const who = await dualWho(request, env, code, t, body), row = s => d.rows.find(x => x.side === s), name = t2text(body.name, 40) || 'Scorer';
  const may = who.org || (who.side && who.side === body.side), asked = DUAL_SIDES.includes(body.side) && may ? body.side : null;
  let side = asked ?? (who.id && d.rows.find(x => x.person === who.id)?.side) ?? dualSideIn(t, r, g, who.id);
  // No sides in this group: whichever place is free
  if (!side && who.id && g.players.includes(who.id)) side = DUAL_SIDES.find(s => !row(s)?.phone && !row(s)?.named) ?? DUAL_SIDES.find(s => !row(s)?.named) ?? 'a';
  if (!side) return t2fail('not_scorer', `Only a player in this ${t.cup ? 'match' : 'group'} can score it. The organiser can choose someone else.`, 403);
  let now = row(side);
  // Someone who was already scoring when the check was switched on, and may have been put on the wrong side
  if (now?.phone && !now.person && !now.named && !row(dualOther(side))?.phone && !row(dualOther(side))?.named && !row(dualOther(side))?.card && !asked) {
    await env.DB.batch([cupRun(env, 'DELETE FROM dual_cards WHERE code = ? AND round = ? AND grp = ? AND side = ?', code, r.n, g.id, dualOther(side)), cupRun(env, 'UPDATE dual_cards SET side = ? WHERE code = ? AND round = ? AND grp = ? AND side = ?', dualOther(side), code, r.n, g.id, side)]);
    now = null;
  }
  const self = !!who.id && now?.person === who.id;
  if (now?.named && !self && (!asked || body.late)) return t2fail('not_scorer', `${now.name} is the scorer for ${dualSideName(t, g, side)}`, 403, { name: now.name });
  if (now?.phone && !((self || asked) && body.force)) return t2fail('taken', self ? 'You are scoring this on another phone' : `${now.name || 'Someone'} is already scoring for ${dualSideName(t, g, side)}`, 409, { name: now.name, self, may: self || !!asked, side });
  // Only if nobody got there first
  const got = await cupRun(env, `INSERT INTO dual_cards (code, round, grp, side, person, named, name, phone, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    ON CONFLICT (code, round, grp, side) DO UPDATE SET person = excluded.person, named = excluded.named, name = excluded.name, phone = excluded.phone, updated_at = excluded.updated_at WHERE phone IS ?10`,
  code, r.n, g.id, side, who.id, self && now.named ? 1 : 0, name, phone, Date.now(), now?.phone ?? null).run();
  if (env.live) env.live.what = '*';   // everyone sees who scores
  if (!got.meta.changes) return t2fail('taken', `Someone is already scoring for ${dualSideName(t, g, side)}`, 409, { side });
  if (!await t2get(env, `${code}:claim:${r.n}:${g.id}`)) await t2put(env, `${code}:claim:${r.n}:${g.id}`, { hash: phone, name, id: who.id, at: Date.now() });
  return { side, phone };
}

/**
 * Switched on or off part way through. It only changes what happens from then on: the scorers, their entries and how
 * each hole stands stay in D1 while the check is off, and are there when it is switched on again. A hole scored or
 * changed while it was off is kept as that scorer's entry with off: 1, so it counts and is not marked.
 */
async function dualSwitch(env, code, t, on) {
  for (const r of t.rounds) {
    const all = await dualLoad(env, code, r.n);
    if (!on) {
      await Promise.all(r.groups.filter(g => all[g.id]).map(async g => {
        const card = dualCard(all[g.id], r, t), lead = all[g.id].rows.find(x => x.phone);
        if (card) { const { dual: _d, ...rest } = card; await t2put(env, `${code}:card:${r.n}:${g.id}`, rest); }
        if (lead) await t2put(env, `${code}:claim:${r.n}:${g.id}`, { hash: lead.phone, name: lead.name, id: lead.person, at: lead.updated_at });
      }));
      continue;
    }
    for (const g of r.groups) {
      const [held, sent] = await Promise.all([t2get(env, `${code}:claim:${r.n}:${g.id}`), t2get(env, `${code}:card:${r.n}:${g.id}`)]), since = t.dualOff ?? 0;
      const d = all[g.id] ?? { rows: [], fixes: {}, log: [] }, card = sent && Array.isArray(sent.units) && (sent.at ?? 0) >= since ? sent : null;
      const taker = held && (held.at ?? 0) >= since && !d.rows.some(x => x.phone === held.hash) ? held : null;
      if (!card && !taker) continue;   // nothing happened while it was off
      const by = held?.id ?? null, row = s => d.rows.find(x => x.side === s);
      const side = d.rows.find(x => held && x.phone === held.hash)?.side ?? (by && d.rows.find(x => x.person === by)?.side) ?? dualSideIn(t, r, g, by) ?? DUAL_SIDES.find(s => !row(s)?.phone && !row(s)?.named) ?? 'a';
      if (!row(side)) d.rows.push({ side, person: null, named: 0, name: null, phone: null, holes: {}, card: null });
      const mine = row(side), them = row(dualOther(side));
      // Someone chosen to score this side stays chosen
      if (taker && (!mine.named || mine.person === by)) Object.assign(mine, { phone: taker.hash, name: taker.name, person: mine.person === by || g.players.includes(by) || dualMate(t, r, g)?.players.includes(by) ? by : null });
      if (card) {
        const meta = dualMeta(card, r), order = c => c.players.map(p => p.id).join();
        // Started again with the players in another order: the entries from before can't be read beside it
        d.rows.forEach(x => { if (x.card && order(x.card) !== order(meta)) Object.assign(x, { holes: {}, card: null }); else if (x.card) x.card.start = meta.start; });
        const before = dualHolesOf(d, r);
        Object.entries(dualEntries(card, r, Date.now())).forEach(([i, { o: _o, c: _c, f: _f, ...e }]) => {
          if (before[i].e?.k === e.k) return;
          mine.holes[i] = { ...e, off: 1 };
          if (them) delete them.holes[i];
        });
        mine.card = meta; mine.name ??= t2text(sent.by, 40) || 'Scorer';
      }
      await env.DB.batch(d.rows.map(x => cupRun(env, `INSERT INTO dual_cards (code, round, grp, side, person, named, name, phone, holes, card, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT (code, round, grp, side) DO UPDATE SET person = excluded.person, name = excluded.name, phone = excluded.phone, holes = excluded.holes, card = excluded.card, updated_at = excluded.updated_at`,
      code, r.n, g.id, x.side, x.person, x.named, x.name, x.phone, JSON.stringify(x.holes), x.card ? JSON.stringify(x.card) : null, Date.now())));
    }
  }
}
// A phone that stops scoring while the check is off gives up its place in it too. wipe: the round was cancelled
const dualLeft = (env, code, n, gid, phone, wipe) => env.DB.batch([
  cupRun(env, 'UPDATE dual_cards SET phone = NULL, person = CASE WHEN named = 1 THEN person END WHERE code = ? AND round = ? AND grp = ? AND phone = ?', code, n, gid, phone),
  ...(wipe ? [cupRun(env, `UPDATE dual_cards SET holes = '{}', card = NULL WHERE code = ? AND round = ? AND grp = ?`, code, n, gid)] : []),
]);

// The scoring routes while the check is on
async function handleDual(request, env, code, t, r, g, method, what) {
  const n = r.n, shut = t.status === 'finished' ? 'This tournament has finished, so its scores can’t change' : t2frozen(t, r) ? `Round ${n} is closed, so its scores can’t change` : null;
  const load = async () => (await dualLoad(env, code, n, g.id))[g.id], live = async () => json(await t2live(env, code, t, squads(t) ? await cupWho(request, env, code, t) : null));
  const closed = async () => !!t.settings.see && t2hidden(env, code, t, await cupWho(request, env, code, t));
  if (what === 'card' && method === 'GET' && await closed()) return t2hide();
  if (what === 'card' && method === 'GET') { const card = dualCard(await load(), r, t); return card ? json(card) : t2fail('no_card', 'No scores yet', 404); }
  const body = await t2body(request, T2_MAX_CARD);
  if (!body) return t2fail('invalid', 'That could not be read');

  // A phone asking how things stand with the other scorer
  if (what === 'check' && method === 'POST') {
    const v = dualView(await load(), r, await sha256Hex(t2text(body.scorer, 80)));
    return json(!v.side && await closed() ? { side: null, seats: v.seats, st: '', start: null, players: null, fix: {} } : v);
  }
  if (what === 'claim' && method === 'POST') {
    if (!body.scorer) return t2fail('invalid', 'scorer required');
    if (shut) return t2fail('closed', shut, 409);
    const got = await dualClaim(request, env, code, t, r, g, body, await load());
    if (got instanceof Response) return got;
    const d = await load();
    return json({ ok: true, dual: dualView(d, r, got.phone), ...(t.settings.see ? { card: dualCard(d, r, t) } : {}) });
  }
  // The round was cancelled on this phone. Only its own side goes.
  if (what === 'claim' && method === 'DELETE') {
    const phone = await sha256Hex(t2text(body.scorer, 80));
    await cupRun(env, `UPDATE dual_cards SET phone = NULL, person = CASE WHEN named = 1 THEN person END${body.wipe && !shut ? `, holes = '{}', card = NULL` : ''}, updated_at = ? WHERE code = ? AND round = ? AND grp = ? AND phone = ?`, Date.now(), code, n, g.id, phone).run();
    const d = await load();
    if (!d.rows.some(x => x.phone || x.card)) await Promise.all(['claim', 'card'].map(k => env.GAMES.delete(`t2:${code}:${k}:${n}:${g.id}`)));
    return json({ ok: true });
  }
  if (what === 'card' && method === 'PUT') {
    const card = body.card;
    if (!body.scorer || !card || !Array.isArray(card.units) || card.units.length > 4) return t2fail('invalid', 'Those scores are not valid');
    if (shut) return t2fail('closed', shut, 409);
    if (!cupLineUp(t, g, card)) return t2fail('taken', 'The players in this match have changed, so it has to be started again', 409);
    let d = await load();
    // A phone that started with no signal takes its place now, if it is free
    const got = await dualClaim(request, env, code, t, r, g, { ...body, force: false, late: true }, d);
    if (got instanceof Response) return got;
    d = await load();
    const row = d.rows.find(x => x.side === got.side), them = d.rows.find(x => x.side !== got.side), sent = dualEntries(card, r, Date.now()), holes = { ...row.holes }, meta = dualMeta(card, r);
    const order = c => c.players.map(p => p.id).join();
    if (them?.card && order(them.card) !== order(meta)) return t2fail('line_up', 'The other scorer has different players in this group. Start again to match them.', 409);
    // o: 0 = shown from the other side's card, c: 1 = this scorer has put in their own scores for a hole they saw was
    // scored while the check was off, f: 1 = entered on a phone while the check was off, and only sent now
    Object.entries(sent).forEach(([i, { c, f, ...e }]) => {
      const was = holes[i], fix = d.fixes[i], locked = fix ? fix.entry.k : was && them?.holes[i]?.k === was.k ? was.k : null;
      if (e.o === 0) return;   // shown to this scorer from the other side's card, and not checked by them yet
      if (!was && !c && them?.holes[i]?.off) return;   // scored while the check was off, so it needs no second entry
      if (locked != null && e.k !== locked) return;   // too late: the phone is told in the answer
      holes[i] = { ...e, at: was?.k === e.k ? was.at : e.at, ...(was?.off || (f && !was && !them?.holes[i]) ? { off: 1 } : {}) };
    });
    const saved = await cupRun(env, 'UPDATE dual_cards SET holes = ?, card = ?, updated_at = ? WHERE code = ? AND round = ? AND grp = ? AND side = ? AND phone = ?', JSON.stringify(holes), JSON.stringify(meta), Date.now(), code, n, g.id, got.side, got.phone).run();
    if (!saved.meta.changes) return t2fail('taken', `Someone else is now scoring for ${dualSideName(t, g, got.side)}`, 409);
    d = await load();
    if (meta.sent || (!row.card && !them?.card)) { const whole = dualCard(d, r, t); if (whole) await t2put(env, `${code}:card:${n}:${g.id}`, whole); }
    return json({ ok: true, dual: dualView(d, r, got.phone) });
  }
  // Choosing the scorer for a side: an organiser, or that team's captain. id null = whoever opens scoring first.
  // In singles it is for the whole tee group, so for both its matches
  if (what === 'scorer' && method === 'POST') {
    const who = await dualWho(request, env, code, t, body), s = body.side;
    if (!DUAL_SIDES.includes(s)) return t2fail('invalid', 'Choose a side');
    if (!who.org && who.side !== s) return t2fail('not_captain', 'Only the organiser or this team’s captain can choose the scorer', 401);
    if (shut) return t2fail('closed', shut, 409);
    const pick = body.pick ?? null, mate = dualMate(t, r, g), groups = mate ? [g, mate] : [g];
    const rows = await Promise.all(groups.map(async x => (await dualLoad(env, code, n, x.id))[x.id].rows));
    const own = t.cup ? t.cup.teams[T2_TEAMS[DUAL_SIDES.indexOf(s)]].players : g.players.filter(id => (dualSideOf(t, g, id) ?? s) === s);
    if (pick && !own.includes(pick)) return t2fail('invalid', 'They are not on that side');
    if (pick && rows.some(q => q.some(x => x.side !== s && x.person === pick))) return t2fail('invalid', 'They already score the other side');
    const everyone = squads(t) ? t.people : [...((await t2get(env, code + ':players')) ?? []), ...Object.entries((await t2get(env, code + ':joined')) ?? {}).map(([id, j]) => ({ id, name: j.name }))];
    const name = pick ? everyone.find(p => p.id === pick && p.name)?.name ?? 'Scorer' : null;
    // What the scorer before them entered stays. Their phone is told the next time it asks.
    await env.DB.batch(groups.map((x, i) => cupRun(env, `INSERT INTO dual_cards (code, round, grp, side, person, named, name, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      ON CONFLICT (code, round, grp, side) DO UPDATE SET person = excluded.person, named = excluded.named, name = COALESCE(excluded.name, name), phone = CASE WHEN ?9 THEN phone END, updated_at = excluded.updated_at`,
    code, n, x.id, s, pick, pick ? 1 : 0, name, Date.now(), pick && rows[i].find(q => q.side === s)?.person === pick ? 1 : 0)));
    return live();
  }
  // An organiser settles a hole
  if (what === 'fix' && method === 'POST') {
    if (!await isOrganiser(request, t)) return t2fail('not_organiser', 'Only an organiser can change this', 401);
    if (shut) return t2fail('closed', shut, 409);
    const d = await load(), i = parseInt(body.hole, 10), [a, b] = DUAL_SIDES.map(s => d.rows.find(x => x.side === s)?.holes[i]);
    if (!(i >= 0 && i < dualCount(r)) || (!a && !b)) return t2fail('invalid', 'Nobody has entered that hole yet');
    // One side's entry as it stands, or other scores worked out on the organiser's phone
    let e = body.side === 'a' ? a : body.side === 'b' ? b : null;
    if (!e && body.entry) { e = dualEntries({ units: (a ?? b).u.map((_, j) => { const at = q => ({ [i]: q }); const u = body.entry.u?.[j] ?? []; return { v: at(u[0]), g: at(u[1]), up: at(u[2]) }; }), ...(Array.isArray(body.entry.s) ? { per: body.entry.s.map(q => ({ gross: { [i]: q?.[0] }, pts: { [i]: q?.[1] } })) } : {}), state: { start: dualOffset(r) + i + 1, log: [body.entry] } }, r)[i]; }
    if (!e || e.u.some(u => u[0] == null)) return t2fail('invalid', 'Those scores are not valid');
    const { at: _a, o: _o, ...entry } = e, was = { a: a?.k ?? null, b: b?.k ?? null, ...(d.fixes[i] ? { o: d.fixes[i].entry.k } : {}) };
    await cupRun(env, 'INSERT INTO dual_fixes (code, round, grp, hole, entry, was, by_name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', code, n, g.id, i, JSON.stringify(entry), JSON.stringify(was), t2text(body.name, 40) || 'The organiser', Date.now()).run();
    return live();
  }
  return err('Not found', 404);
}

// ── Live updates ──────────────────────────────────────────────────
// KV can go on answering with an old copy for a minute or more after a change, so a leaderboard read from it can't be
// live. From build 20261230g everything under t2:<CODE> is also kept in D1, which always has the latest, and is read from there:
//   t2_now       the same keys and values as KV. v NULL = deleted. KV stays as the second copy, for lists and as a way back.
//   t2_changes   one row for each change to a tournament, so a phone can ask what is new since the last one it saw
// A tournament from before then is read from KV until each part of it is next saved. <CODE>:#all says D1 has every part.
//
// GET /t/<CODE>/live?rev=N keeps the connection open (server-sent events) and looks for news once a second:
//   hello   the connection works            tick   still here, every few seconds
//   news    { rev, cards: { [round]: { [group]: card } } } when only scores changed, or { rev, all: 1 } = fetch the tournament
//   again   open a new connection. One request may only use the database so many times.
// With &once=1 it answers straight away in JSON: { rev } or the same news. The app asks that every 2 seconds, only while
// the open connection is not getting through.
// News never says who did what or holds anything private: a Ryder Cup phone fetches with its own keys.
const LIVE_TABLES = [
  `CREATE TABLE IF NOT EXISTS t2_now (k TEXT PRIMARY KEY, v TEXT, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS t2_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_t2_changes_code ON t2_changes (code, id)`,
];
const LIVE_LOOKS = 25;                // for each connection, one a second
const LIVE_KEEP  = 24 * 3600 * 1000;  // js/live.js fetches everything again if it last saw the tournament before this
const LIVE_CARDS = 6;                 // more groups than this at once: fetching everything is less work
const T2_KEY     = /^t2:([A-Z0-9]{6})(:|$)/;
let liveMade = false;
async function liveReady(env) {
  if (!env.DB) return false;
  if (liveMade) return true;
  try { await env.DB.batch(LIVE_TABLES.map(s => env.DB.prepare(s))); liveMade = true; } catch (e) { console.error('live tables', e); }
  return liveMade;
}

/** env for one request, with GAMES reading and writing tournaments in D1 as well. Without D1 it is KV alone, as before. */
async function t2env(env, ctx = null) {
  if (!await liveReady(env)) return env;
  const kv = env.GAMES, seen = new Map(), done = new Set(), read = (v, o) => (v == null ? null : o?.type === 'json' ? JSON.parse(v) : v), whole = k => k.slice(0, 9) + ':#all';
  const save = (k, v) => { seen.set(k, v); return cupRun(env, 'INSERT INTO t2_now (k, v, at) VALUES (?1, ?2, ?3) ON CONFLICT (k) DO UPDATE SET v = excluded.v, at = excluded.at', k, v, Date.now()).run(); };
  // D1 is what counts. KV refuses more than one write a second to a key, which must not lose a score.
  // A KV write can take a second or more, so with ctx nobody waits for it either.
  const second = p => { const done = p.catch(e => console.error('t2 kv copy', e && e.message)); if (!ctx?.waitUntil) return done; ctx.waitUntil(done); return null; };
  const GAMES = {
    async get(k, o) {
      if (!T2_KEY.test(k)) return kv.get(k, o);
      if (!seen.has(k)) {
        if (!done.has(k.slice(3, 9))) (await cupAll(env, 'SELECT k, v FROM t2_now WHERE k IN (?1, ?2)', k, whole(k))).forEach(r => { if (!seen.has(r.k)) seen.set(r.k, r.v); });
        if (!seen.has(k) && !seen.get(whole(k))) { const v = await kv.get(k); if (!seen.has(k)) seen.set(k, v); }
      }
      return read(seen.get(k), o);
    },
    async put(k, v, o) { if (!T2_KEY.test(k)) return kv.put(k, v, o); await save(k, v); await second(kv.put(k, v, o)); },
    async delete(k) { if (!T2_KEY.test(k)) return kv.delete(k); await save(k, null); await second(kv.delete(k)); },
    list: o => kv.list(o),
    // Everything about one tournament in one go, and the number of the last change it includes
    async all(code) {
      const [last, rows] = (await env.DB.batch([cupRun(env, 'SELECT MAX(id) AS id FROM t2_changes WHERE code = ?', code), cupRun(env, `SELECT k, v FROM t2_now WHERE k >= ?1 AND k < ?2`, `t2:${code}`, `t2:${code};`)])).map(x => x.results);
      rows.forEach(r => { if (!seen.has(r.k)) seen.set(r.k, r.v); });
      done.add(code);
      return last[0]?.id ?? 0;
    },
    fresh: code => save(`t2:${code}:#all`, '1'),
  };
  return Object.create(env, { GAMES: { value: GAMES }, DB: { value: env.DB }, live: { value: { code: null, what: null, rev: null } } });
}
/** Say that a tournament has changed. what = '<round>:<group>' when it is only that group's card, or '*'. */
const liveTell = (env, code, what) => env.DB.batch([
  cupRun(env, 'DELETE FROM t2_changes WHERE code = ? AND at < ?', code, Date.now() - LIVE_KEEP),
  cupRun(env, 'INSERT INTO t2_changes (code, what, at) VALUES (?, ?, ?)', code, what, Date.now()),
]);
const liveWipe = (env, code) => env.DB.batch([cupRun(env, 'DELETE FROM t2_now WHERE k >= ?1 AND k < ?2 AND v IS NOT NULL', `t2:${code}`, `t2:${code};`), cupRun(env, 'DELETE FROM t2_changes WHERE code = ?', code)]).catch(() => {});

/** What has changed since rev, or null. */
async function liveNews(env, code, rev) {
  const rows = await cupAll(env, 'SELECT id, what FROM t2_changes WHERE code = ? AND id > ? ORDER BY id LIMIT 200', code, rev);
  if (!rows.length) return null;
  const to = rows[rows.length - 1].id, what = [...new Set(rows.map(r => r.what))], all = { rev: to, all: 1 };
  if (what.includes('*') || what.length > LIVE_CARDS) return all;
  const on = await t2env(env), t = await t2get(on, code), dual = t && await isDual(env, t), cards = {};
  if (!t || t.deletedAt || t.settings.see) return all;   // who may see what is settled when they fetch it
  for (const w of what) {
    const [n, id] = w.split(':'), r = t.rounds.find(x => x.n === Number(n));
    if (!r || t2frozen(t, r)) return all;
    const card = dual ? dualCard((await dualLoad(env, code, r.n, id))[id], r, t) : await t2get(on, `${code}:card:${n}:${id}`);
    if (!card) return all;
    (cards[n] ??= {})[id] = t2strip(card);
  }
  return { rev: to, cards };
}
async function handleLive(request, env, ctx, code) {
  const q = new URL(request.url).searchParams;
  let rev = parseInt(q.get('rev'), 10);
  if (!/^[A-Z0-9]{6}$/.test(code) || !(rev >= 0)) return t2fail('invalid', 'rev required');
  if (!await liveReady(env)) return t2fail('not_configured', 'Live updates are not set up on the server', 503);
  if (q.get('once')) return json(await liveNews(env, code, rev) ?? { rev });
  const { readable, writable } = new TransformStream(), out = writable.getWriter(), enc = new TextEncoder();
  const send = (event, data = {}) => out.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  let gone = false;
  out.closed.catch(() => { gone = true; });
  ctx?.waitUntil((async () => {
    try {
      await send('hello');
      for (let i = 1; i <= LIVE_LOOKS && !gone; i++) {
        const news = await liveNews(env, code, rev);
        if (news) { rev = news.rev; await send('news', news); } else if (i % 4 === 0) await send('tick');
        await new Promise(done => setTimeout(done, 1000));
      }
      await send('again');
    } catch (e) { if (!gone) console.error('live', e && e.message); }
    await out.close().catch(() => {});
  })());
  return new Response(readable, { headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' } });
}

// Every tournament request comes through here, so that nothing can change without the phones watching being told
const LIVE_QUIET = ['check', 'captain', 'invite', 'mail', 'result'];   // sent as a POST, but nobody else sees a difference
async function handleT2(request, env, ctx, method, path) {
  if (!env.GAMES) return t2fail('not_configured', 'Tournaments are not set up on the server', 503);
  const [, , raw, what, a, b] = path.split('/');
  if (what === 'live' && a == null && method === 'GET') return handleLive(request, env, ctx, String(raw).toUpperCase());
  const on = await t2env(env, ctx), res = await routeT2(request, on, ctx, method, path);
  if (method !== 'GET' && res.ok && on.live?.code && !LIVE_QUIET.includes(what)) {
    // The change itself is saved. If this fails the phones find out the next time they fetch everything.
    await liveTell(env, on.live.code, what === 'card' && method === 'PUT' ? on.live.what ?? `${parseInt(a, 10)}:${b}` : '*').catch(e => console.error('live tell', e && e.message));
  }
  return res;
}

// Six characters nothing else uses: tournaments, leagues, invites and shared rounds are all opened by one
async function t2newCode(env) {
  for (let i = 0; i < 6; i++) {
    const c = makeCode(6), used = await Promise.all(['t2:', 'tourn:', 'game:'].map(k => env.GAMES.get(k + c)));
    if (!used.some(Boolean) && !(await kvKeys(env, `t2del:${c}:`, 1)).length && !await cupInviteOf(env, c) && !await leagueOf(env, c)) return c;
  }
  return null;
}

async function routeT2(request, env, ctx, method, path) {
  const [, , rawCode, what, a, b, extra] = path.split('/');
  if (extra != null) return err('Not found', 404);

  // This server knows the Ryder Cup. v 2: and captains who recruit. dual: and the dual-scorer check. dualVersion 2: which keeps holes and scorers when it is switched off and on. 3: and one scorer a side for both singles matches in a tee group. live: and phones are told of changes at once. fast: and saving a score does not wait for KV
  if (rawCode === 'cup' && method === 'GET') return json({ ok: true, ...(await cupReady(env) ? { v: 2, club: 1, clubPlus: 1, courseLogos: 1, ...(await leagueReady(env) ? { league: 1, leagueTable: 1, leagueOrder: 1 } : {}), approve: 1, clubAdmin: 1, access: 1, societies: 1 } : {}), ...(await dualReady(env) ? { dual: true, dualVersion: 3 } : {}), ...(await liveReady(env) ? { live: true } : {}), fast: true });
  if (rawCode === 'mine' && !what && method === 'GET') return cupMine(request, env, ctx);
  if (rawCode === 'league' && !what && method === 'POST') return leagueMake(request, env, ctx);
  if (rawCode === 'access' && !what && method === 'GET') return accessMine(request, env, ctx);

  if (!rawCode) {
    if (method !== 'POST') return err('Not found', 404);
    const body = await t2body(request, T2_MAX_BODY);
    const f = body && t2fields(body), players = body && t2players(body.players ?? []);
    if (f?.cup && !f.rounds?.every(r => r.game)) return t2fail('invalid', 'Every round needs a format');
    if (!f?.name || !f.settings || !f.rounds || !players) return t2fail('invalid', 'Some tournament details are missing or not valid');
    if (!/^[0-9a-f]{64}$/.test(body.organiserHash ?? '')) return t2fail('invalid', 'organiserHash required');
    if (squads(f) && !await cupReady(env)) return t2fail('not_configured', 'The Ryder Cup is not ready on the server yet', 503);
    const stop = await accessStop(request, env, ctx, !f.cup ? 'tournament' : f.cup.club ? 'club' : 'ryder', body.inLeague); if (stop) return stop;
    if (f.settings.dual && !await dualReady(env)) f.settings.dual = false;
    const code = await t2newCode(env);
    if (!code) return t2fail('busy', 'Could not make a code. Try again.', 503);
    await env.GAMES.fresh?.(code);
    t2tidySoon(env, ctx);
    const t = { desc: '', starts: null, ends: null, organiser: '', ...f, v: 2, code, status: 'open', organiserHash: body.organiserHash, createdAt: Date.now() };
    if (squads(t)) {
      t.organiserId = (await cupAccount(request, env, ctx))?.id ?? null;
      await env.DB.batch(T2_TEAMS.map(k => cupRun(env, 'INSERT INTO cup_teams (code, team, touched_at) VALUES (?, ?, ?)', code, k, Date.now())));
      await cupChange(request, env, ctx, code, t, body, players);
      await t2put(env, code, t);
      if (env.live) env.live.code = code;   // so that the admin's phone hears of it
      return json({ code }, 201);
    }
    await Promise.all([t2put(env, code, t), t2put(env, code + ':players', players)]);
    if (env.live) env.live.code = code;
    return json({ code }, 201);
  }

  const code = decodeURIComponent(rawCode).toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return t2fail('not_found', 'That code did not work', 404);
  if (what === 'art' && method === 'GET') return clubArt(env, code, a, b);
  // Before anything is read, so that a change made meanwhile is never missed
  if (!what && method === 'GET') { const rev = await env.GAMES.all?.(code); if (env.live) env.live.rev = rev; }
  const saved = await t2get(env, code);
  if (saved && env.live) env.live.code = code;
  if (!saved) {
    const inv = await cupInviteOf(env, code), league = inv ? null : await leagueOf(env, code);
    if (league && b == null) return handleLeague(request, env, ctx, league, method, what, a);
    return inv && a == null ? handleCupInvite(request, env, ctx, inv, method, what) : t2fail('not_found', 'That code did not work', 404);
  }

  // Deleting for everyone, and bringing it back
  if ((!what && method === 'DELETE') || (what === 'restore' && a == null && method === 'POST')) {
    if (!await isOrganiser(request, saved)) return t2fail('not_organiser', 'Only an organiser can change this', 401);
    if (what) return t2restore(env, code, saved);
    t2tidySoon(env, ctx);
    return t2delete(env, code, saved);
  }
  if (saved.deletedAt) return t2gone(saved);
  // Asked for every minute by phones in a Ryder Cup: a captain's messages, and whether they still have their place
  if (what === 'news' && a == null && method === 'GET' && squads(saved)) { const who = await cupWho(request, env, code, saved); return json({ view: who, messages: await cupMessages(env, code, who), ...(saved.cup.club ? { log: await clubNews(env, code, who, saved) } : {}) }); }
  const t = await t2reveal(env, code, saved);

  // The same with each hole's own scores, for the files
  if (what === 'sheet' && a == null && method === 'GET' && t.cup?.club) return json({ scores: await clubHoles(env, code, t, await t2live(env, code, t, await cupWho(request, env, code, t))) });
  if (!what && method === 'GET') return json(await t2live(env, code, t, squads(t) ? await cupWho(request, env, code, t) : null));
  if (squads(t)) { const done = await handleCup(request, env, ctx, code, t, method, what, a, b); if (done) return done; }

  // ── Organiser ─────────────────────────────────────────────────
  if (what === 'organiser' && method === 'GET') return await isOrganiser(request, t) ? json({ ok: true }) : t2fail('not_organiser', 'This link is not for an organiser of this tournament', 401);
  if (!what && method === 'PUT') {
    if (!await isOrganiser(request, t)) return t2fail('not_organiser', 'Only an organiser can change this', 401);
    const body = await t2body(request, T2_MAX_BODY), players = body?.players ? t2players(body.players) : null;
    if (t.cup && body?.cup) body.cup.hashes = { ...t.cup.hashes, ...body.cup.hashes };   // never sent out, so not sent back
    const f = body && t2fields(body);
    if (!f || (body.players && !players) || (t.cup && f.rounds && !f.rounds.every(r => r.game)) || (!t.cup && f.cup) || (f.cup && squads(f) !== squads(t))) return t2fail('invalid', 'Those changes are not valid');
    if (f.cup) f.cup = clubKeep(t.cup, f.cup.club && !t.cup.club ? t2cup({ ...body.cup, club: false }) : f.cup);
    // A phone that did not see everyone must not save its idea of who is in the teams
    if (squads(t) && body.view !== 'org') return t2fail('old_app', 'Close and reopen the app to update it, then try again.', 409);
    // An unlock is never undone by a change made from an older copy
    if (t.cup && f.rounds) f.rounds.forEach(r => T2_TEAMS.forEach(k => { r.turns[k] = Math.max(r.turns[k], t.rounds[r.n - 1]?.turns?.[k] ?? 0); }));
    // A phone with an older app says nothing of these, so they stay as they are
    if (f.settings) ['see', 'mailCaps', 'mailAsst'].forEach(k => { if (!(k in body.settings) && k in t.settings) f.settings[k] = t.settings[k]; });
    const next = { ...t2bare(t), ...f, updatedAt: Date.now() };
    // Before anything is frozen, so that cards are always read the way they were kept
    if (!!next.settings.dual !== !!t.settings.dual) { if (await dualReady(env)) { await dualSwitch(env, code, t, next.settings.dual); if (!next.settings.dual) next.dualOff = Date.now(); } else next.settings = { ...next.settings, dual: false }; }
    await t2freeze(env, code, t, next);
    if (squads(t)) {
      await cupChange(request, env, ctx, code, t, body, players);
      await t2put(env, code, next);
      return json(await t2live(env, code, await t2reveal(env, code, next), await cupWho(request, env, code, t)));
    }
    if (players) {
      await t2put(env, code + ':players', players);
      // Someone who joined by the link and was then taken out must not come back
      const gone = Array.isArray(body.removed) ? body.removed : [];
      if (gone.length) {
        const joined = (await t2get(env, code + ':joined')) ?? {};
        gone.forEach(id => { delete joined[id]; });
        await t2put(env, code + ':joined', joined);
      }
    }
    await t2put(env, code, next);
    // Answered from what was just saved: a fresh read could still be the old copy
    const live = await t2live(env, code, await t2reveal(env, code, next));
    if (players) live.players = [...players, ...live.players.filter(p => p.added && !players.some(x => x.id === p.id) && !(body.removed ?? []).includes(p.id))];
    return json(live);
  }

  // ── Joining: safe to repeat, and never adds the same person twice ──
  if (what === 'join' && method === 'POST') {
    const body = await t2body(request, 2000);
    if (!body || !T2_ID.test(body.id ?? '')) return t2fail('invalid', 'Could not join. Try again.');
    if (squads(t)) {
      const got = await cupJoin(env, code, t, body, await cupAccount(request, env, ctx), null);
      return got instanceof Response ? got : json({ id: got.id, key: await cupKey(env, code, 'player', got.id) });
    }
    if (t.status === 'finished') return t2fail('finished', 'This tournament has finished', 409);
    const players = (await t2get(env, code + ':players')) ?? [], joined = (await t2get(env, code + ':joined')) ?? {};
    let id = body.id;
    if (!players.some(p => p.id === id)) {
      const name = t2text(body.name, 40);
      if (!name) return t2fail('invalid', 'Enter your name');
      const clash = players.find(p => t2same(p.name) === t2same(name))?.id ?? Object.keys(joined).find(k => k !== id && joined[k].name && t2same(joined[k].name) === t2same(name));
      if (clash) id = clash;
      else {
        if (players.length + Object.keys(joined).length >= T2_MAX_PEOPLE && !joined[id]) return t2fail('full', 'This tournament is full', 409);
        const from = t.rounds.find(r => r.status !== 'closed')?.n ?? 1;
        joined[id] = { ...joined[id], name, hcp: t2hcp(body.hcp), from };
      }
    }
    joined[id] = { ...joined[id], at: joined[id]?.at ?? Date.now() };
    await t2put(env, code + ':joined', joined);
    return json({ id });
  }

  // ── Ryder Cup captains ────────────────────────────────────────
  // The key from a captain's private link: which team it is for, and that team's own picks only
  if (what === 'captain' && method === 'POST' && t.cup) {
    const body = await t2body(request, 2000), team = await t2captain(env, code, t, body?.key);
    if (!team) return t2fail('not_captain', 'This captain link no longer works. Ask the organiser for a new one.', 401);
    const picks = {};
    await Promise.all(t.rounds.filter(r => r.status !== 'closed').map(async r => { const p = await t2get(env, t2pickKey(code, r, team)); if (t2held(t, r, team, p)) picks[r.n] = { ids: p.ids, turn: r.turns?.[team] ?? 0 }; }));
    return json({ team, picks });
  }
  if (what === 'pick' && t.cup) {
    const r = t.rounds.find(x => x.n === parseInt(a, 10));
    if (!r || ![...T2_TEAMS, 'all'].includes(b)) return err('Not found', 404);
    if (method === 'PUT' && b !== 'all') {
      const body = await t2body(request, 20000), org = await isOrganiser(request, t);
      if (!org && await t2captain(env, code, t, body?.key) !== b) return t2fail('not_captain', 'Only this team’s captain can pick', 401);
      if (r.status === 'closed' || t.status === 'finished') return t2fail('closed', `Round ${r.n} is closed`, 409);
      // A phone that has seen a later unlock than this copy of the tournament knows the right turn
      const turn = Math.min((r.turns?.[b] ?? 0) + 5, Math.max(r.turns?.[b] ?? 0, parseInt(body?.turn, 10) || 0)), key = t2pickKey(code, r, b, turn), held = await t2get(env, key);
      if (held?.game === r.game && JSON.stringify(held.ids) === JSON.stringify(body.ids)) return json({ ok: true, turn });
      if (r.groups.length) return t2fail('revealed', 'The pairings are already out', 409);
      if (!t2pickOk(t, r, b, body?.ids)) return t2fail('bad_pick', 'The team or the format has changed. Check your picks and send them again.', 409);
      if (t2held(t, r, b, held)) return t2fail('locked', 'These pairings are already in. The organiser can unlock them.', 409);
      await t2put(env, key, { ids: body.ids, game: r.game, at: Date.now(), by: org ? 'organiser' : 'captain' });
      // The second one in settles the matches. Kept from then on, so that someone who drops out later can't undo them.
      const both = await t2reveal(env, code, { ...t2bare(t), rounds: t.rounds.map(x => (x.n === r.n ? { ...x, turns: { ...x.turns, [b]: turn } } : x)) });
      if (both.rounds[r.n - 1].groups.length) await t2put(env, code, { ...t2bare(both), updatedAt: Date.now() });
      if (t.cup.club) { const actor = await clubActor(request, env, code, t, { key: body.key, team: b }); await clubLog(env, code, { team: b, kind: 'pick', by: actor?.name ?? 'Captain', lines: [`Round ${r.n} locked in`] }).run(); }
      return json({ ok: true, turn });
    }
    // Unlock one captain's picks before the reveal, or have both pick again after it
    if (method === 'DELETE') {
      if (!await isOrganiser(request, t)) return t2fail('not_organiser', 'Only an organiser can change this', 401);
      if (r.status === 'closed') return t2fail('closed', `Round ${r.n} is closed`, 409);
      if (r.groups.length && b !== 'all') return t2fail('revealed', 'The pairings are already out', 409);
      const begun = await Promise.all(r.groups.flatMap(g => [t2get(env, `${code}:claim:${r.n}:${g.id}`), t2get(env, `${code}:card:${r.n}:${g.id}`)]));
      if (begun.some(Boolean)) return t2fail('started', 'A match in this round has started, so the pairings can’t change', 409);
      if (await dualReady(env)) await cupRun(env, 'DELETE FROM dual_cards WHERE code = ? AND round = ?', code, r.n).run();   // scorers chosen for matches that are gone
      const kept = t2bare(t), up = b === 'all' ? T2_TEAMS : [b];
      const next = { ...kept, updatedAt: Date.now(), rounds: t.rounds.map(x => (x.n !== r.n ? x : { ...x, groups: [], turns: Object.fromEntries(T2_TEAMS.map(k => [k, (x.turns?.[k] ?? 0) + (up.includes(k) ? 1 : 0)])) })) };
      await t2put(env, code, next);
      return json(await t2live(env, code, await t2reveal(env, code, next), squads(t) ? await cupWho(request, env, code, t) : null));
    }
  }

  // ── Scoring ───────────────────────────────────────────────────
  const SCORING = ['claim', 'card', 'check', 'scorer', 'fix'];
  const n = parseInt(a, 10), round = t.rounds.find(r => r.n === n), group = round?.groups.find(g => g.id === b);
  // Storage can take a minute to show both captains' picks everywhere: the phone keeps its scores and tries again
  if (SCORING.includes(what) && !group && t.cup && round && !round.groups.length) return t2fail('not_ready', 'The pairings are still arriving. Try again in a minute.', 503);
  if (SCORING.includes(what) && !group) return t2fail('no_group', 'That group is not in this round any more', 404);
  if (SCORING.includes(what) && await isDual(env, t)) return handleDual(request, env, code, t, round, group, method, what);
  if (['check', 'scorer', 'fix'].includes(what)) return t2fail('not_dual', 'The dual-scorer check is off', 409);
  const claimKey = `${code}:claim:${a}:${b}`, cardKey = `${code}:card:${a}:${b}`;

  if (what === 'claim' && (method === 'POST' || method === 'DELETE')) {
    const body = await t2body(request, 2000), key = body && await sha256Hex(t2text(body.scorer, 80));
    if (!body?.scorer) return t2fail('invalid', 'scorer required');
    const held = await t2get(env, claimKey);
    if (method === 'DELETE') {
      if (held?.hash === key) await env.GAMES.delete('t2:' + claimKey);
      if (body.wipe && held?.hash === key && round.status !== 'closed') await env.GAMES.delete('t2:' + cardKey);
      if (t.dualOff && held?.hash === key && await dualReady(env)) await dualLeft(env, code, n, group.id, key, body.wipe && round.status !== 'closed');
      return json({ ok: true });
    }
    if (t.status === 'finished') return t2fail('closed', 'This tournament has finished', 409);
    if (t2frozen(t, round)) return t2fail('closed', `Round ${n} is closed`, 409);
    // Whoever scores sees the card, so while scores are kept back it has to be someone with a reason to
    if (t.settings.see && held?.hash !== key) {
      const who = await cupWho(request, env, code, t), mate = dualMate(t, round, group);
      if (!who.org && !who.team && !(who.id && [...group.players, ...(mate?.players ?? [])].includes(who.id))) return t2fail('not_scorer', 'Only a player in this match, a captain or the organiser can score it', 403);
    }
    if (held && held.hash !== key && !body.force) return t2fail('taken', `${held.name || 'Someone'} is already scoring this group`, 409, { name: held.name });
    await t2put(env, claimKey, { hash: key, name: t2text(body.name, 40), ...(T2_ID.test(body.id ?? '') ? { id: body.id } : {}), at: Date.now() });
    const { scorerHash: _h, ...card } = (t.settings.see && await t2get(env, cardKey)) || {};
    return json({ ok: true, ...(t.settings.see ? { card: card.units ? card : null } : {}) });
  }

  if (what === 'card' && method === 'GET') {
    if (t.settings.see && await t2hidden(env, code, t, await cupWho(request, env, code, t))) return t2hide();
    const card = await t2get(env, cardKey);
    if (!card) return t2fail('no_card', 'No scores yet', 404);
    const { scorerHash: _h, ...rest } = card;
    return json(rest);
  }
  if (what === 'card' && method === 'PUT') {
    const body = await t2body(request, T2_MAX_CARD), card = body?.card;
    if (!body?.scorer || !card || !Array.isArray(card.units) || card.units.length > 4) return t2fail('invalid', 'Those scores are not valid');
    if (t.status === 'finished') return t2fail('closed', 'This tournament has finished, so its scores can’t change', 409);
    if (t2frozen(t, round)) return t2fail('closed', `Round ${n} is closed, so its scores can’t change`, 409);
    if (!cupLineUp(t, group, card)) return t2fail('taken', 'The players in this match have changed, so it has to be started again', 409);
    const held = await t2get(env, claimKey), key = await sha256Hex(t2text(body.scorer, 80));
    if (held && held.hash !== key) return t2fail('taken', `${held.name || 'Someone else'} is now scoring this group`, 409, { name: held.name });
    const { units, players, thru, count, ld, ntp, sent, state, per } = card;
    await t2put(env, cardKey, { units, players, thru, count, ld, ntp, sent: !!sent, state, ...(Array.isArray(per) ? { per: per.slice(0, 4) } : {}), at: Date.now(), by: t2text(body.name, 40), scorerHash: key });
    return json({ ok: true });
  }
  return err('Not found', 404);
}

// ================================================================
// ADMIN: TOURNAMENTS
// ================================================================
// One request may use KV 1,000 times, so a list reads at most this many tournaments (three reads each)
// and a delete removes at most this many keys.
const ADMIN_TOURN_LIST   = 250;
const ADMIN_TOURN_DELETE = 900;

async function kvKeys(env, prefix, max = Infinity) {
  const keys = [];
  let cursor;
  do {
    const page = await env.GAMES.list({ prefix, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor && keys.length < max);
  return keys.slice(0, max);
}
const timeOf = v => (v == null ? 0 : new Date(v).getTime() || 0);

async function handleAdminTournaments(env, method, path, body = null) {
  if (!env.GAMES) return err('KV not configured', 503);
  const [, , , rawCode, what, extra] = path.split('/');
  if (!rawCode && method === 'GET') { await t2tidy(await t2env(env)).catch(e => console.error('t2tidy', e)); return json(await adminTournList(env)); }
  const code = (rawCode ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code) || extra != null) return err('Not found', 404);
  if (what == null && method === 'GET') return adminTournOne(env, code);
  if (what === 'approve' && method === 'POST') return adminTournApprove(env, code, body);
  if (what === 'close' && method === 'POST') return adminTournClose(env, code);
  if (what == null && method === 'DELETE') return adminTournDelete(env, code);
  return err('Not found', 404);
}

/** A tournament as the admin's list shows it. x: { code, main, cards, saved } from its keys. Null if it has just been deleted. */
async function adminTournRow(env, x) {
  // Scores that reached the server after the tournament was deleted
  if (!x.main) return { v: 2, code: x.code, status: 'leftover', lastActivity: x.saved };
  let [t, players, joined] = await Promise.all([t2get(env, x.code), t2get(env, x.code + ':players'), t2get(env, x.code + ':joined')]);
  if (!t) return null;   // deleted a moment ago
  if (squads(t)) { const people = await cupAll(env, 'SELECT id, joined_at FROM cup_people WHERE code = ?', x.code).catch(() => []); players = people; joined = Object.fromEntries(people.filter(p => p.joined_at).map(p => [p.id, {}])); }
  const known = new Set((players ?? []).map(p => p.id));
  const added = Object.entries(joined ?? {}).filter(([id, j]) => j.name && !known.has(id)).length;
  return {
    v: 2, code: x.code, name: t.name, organiser: t.organiser ?? '', status: t.deletedAt ? 'deleted' : t.status, ...(t.deletedAt ? { deletedAt: t.deletedAt } : {}), starts: t.starts ?? null, ends: t.ends ?? null,
    createdAt: t.createdAt ?? null, lastActivity: x.saved || t.updatedAt || t.createdAt || 0,
    rounds: t.rounds.length, round: t.rounds.find(r => r.status !== 'closed')?.n ?? null,
    players: known.size + added, joined: Object.keys(joined ?? {}).length, scored: x.cards > 0,
  };
}

async function adminTournList(env) {
  const [keys, oldKeys] = await Promise.all([kvKeys(env, 't2:'), kvKeys(env, 'tourn:')]);
  const found = new Map();
  for (const k of keys) {
    const m = /^t2:([A-Z0-9]{6})(?::(.+))?$/.exec(k.name);
    if (!m) continue;
    const x = found.get(m[1]) ?? { code: m[1], main: false, cards: 0, saved: 0 };
    if (!m[2]) x.main = true;
    if (m[2]?.startsWith('card:')) x.cards++;
    // Every save renews the 400 days, so the expiry says when a key was last saved
    if (k.expiration) x.saved = Math.max(x.saved, (k.expiration - T2_TTL) * 1000);
    found.set(m[1], x);
  }
  const all = [...found.values()].sort((a, b) => b.saved - a.saved);
  const old = oldKeys.map(k => k.name.slice('tourn:'.length)).filter(c => /^[A-Z0-9]{6}$/.test(c));
  const now = all.slice(0, ADMIN_TOURN_LIST), then = old.slice(0, ADMIN_TOURN_LIST - now.length);

  const rows = await Promise.all([
    ...now.map(x => adminTournRow(env, x)),
    ...then.map(async code => {
      const [t, roster] = await Promise.all([env.GAMES.get('tourn:' + code, { type: 'json' }), env.GAMES.get('roster:' + code, { type: 'json' })]);
      if (!t) return null;
      return {
        v: 1, code, name: t.name, organiser: '', status: t.status === 'completed' || (t.expiresAt && t.expiresAt < Date.now()) ? 'finished' : 'open', starts: null, ends: null,
        createdAt: t.createdAt ?? null, lastActivity: Math.max(timeOf(t.createdAt), timeOf(t.updatedAt), timeOf(roster?.updatedAt)),
        rounds: t.totalRounds ?? 1, round: t.currentRound ?? null, players: roster?.players?.length ?? 0, joined: null, scored: null,
      };
    }),
  ]);
  return { tournaments: rows.filter(Boolean).sort((a, b) => b.lastActivity - a.lastActivity), total: all.length + old.length, read: now.length + then.length };
}

/** One tournament with its scores, as its organiser sees it: { row, live }. live.rev is the last change it includes. */
async function adminTournOne(env, code) {
  env = await t2env(env);
  const rev = await env.GAMES.all?.(code) ?? 0, t = await t2get(env, code);
  if (!t) return err('That tournament has gone', 404);
  const keys = env.live ? await cupAll(env, 'SELECT k, at FROM t2_now WHERE k >= ?1 AND k < ?2 AND v IS NOT NULL', `t2:${code}:`, `t2:${code};`) : [];
  const row = await adminTournRow(env, { code, main: true, cards: keys.filter(r => r.k.includes(':card:')).length, saved: Math.max(0, ...keys.map(r => r.at)) });
  if (t.deletedAt) return json({ row, live: null });
  if (env.live) env.live.rev = rev;
  return json({ row, live: await t2live(env, code, await t2reveal(env, code, t), squads(t) ? { org: true } : null) });
}

// Closing the round being played, once every score is in. { round, rev }: what the admin was looking at
async function adminTournApprove(env, code, body) {
  env = await t2env(env);
  const rev = await env.GAMES.all?.(code) ?? 0, live = await t2reveal(env, code, await t2get(env, code));
  if (!live || live.deletedAt) return err('That tournament has been deleted', 404);
  const r = live.rounds.find(x => x.status !== 'closed'), next = live.rounds.some(x => x.n > r?.n);
  if (live.status === 'finished' || !r || r.n !== body?.round) return err('That round has already been closed', 409);
  if (rev !== body.rev) return err('New scores have just come in. Look at the board again, then approve.', 409);
  // The new handicaps are worked out on the organiser's phone
  if (next && live.settings.change === 'auto') return err('Only its organiser can approve this round, because handicaps change before the next one', 409);
  const t = t2bare(live), now = Date.now();
  const to = { ...t, rounds: t.rounds.map(x => (x.n === r.n ? { ...x, status: 'closed', closedAt: now } : x)), ...(next ? {} : { status: 'finished', closedBy: 'admin' }), updatedAt: now };
  await t2freeze(env, code, t, to);
  await t2put(env, code, to);
  if (env.live) await liveTell(env, code, '*');
  return json({ ok: true, code, status: to.status });
}

// The same as an organiser finishing early: rounds with scores are closed as they stand, later ones are taken out
async function adminTournClose(env, code) {
  env = await t2env(env);
  const live = await t2reveal(env, code, await t2get(env, code));
  if (!live) return err('That tournament can’t be closed. It may have been deleted already.', 404);
  if (live.deletedAt) return err('Its organiser has deleted that tournament', 409);
  if (live.status === 'finished') return json({ ok: true, code, status: 'finished', rounds: live.rounds.length });
  const t = t2bare(live);
  const played = await Promise.all(t.rounds.map(async r => r.status === 'closed' || r.groups.some(g => g.award) || Object.values(await t2cards(env, code, t, r.n)).some(c => c.thru > 0)));
  const last = played.lastIndexOf(true), now = Date.now();
  // With no scores at all, round 1 is left as it was so there is something to show
  const rounds = last < 0 ? t.rounds.slice(0, 1) : t.rounds.slice(0, last + 1).map(r => ({ ...r, status: 'closed', closedAt: r.closedAt ?? now }));
  const next = { ...t, rounds, status: 'finished', closedBy: 'admin', updatedAt: now };
  await t2freeze(env, code, t, next);
  await t2put(env, code, next);
  if (env.live) await liveTell(env, code, '*');
  return json({ ok: true, code, status: 'finished', rounds: rounds.length });
}

async function adminTournDelete(env, code) {
  env = await t2env(env);
  // Whole codes only: the colon stops one code matching another. The tournament itself goes first, so nothing new can be saved to it.
  const under = (await Promise.all(['t2', 't2del', 't2art', 'roster', 'claimed', 'scores'].map(k => kvKeys(env, `${k}:${code}:`, ADMIN_TOURN_DELETE)))).flat().map(k => k.name);
  const main = [];
  for (const k of ['t2:', 'tourn:', 'roster:']) if (await env.GAMES.get(k + code)) main.push(k + code);
  if (!main.length && !under.some(k => k.startsWith('t2:'))) return err('That tournament has already gone', 404);
  const names = [...main, ...under], now = names.slice(0, ADMIN_TOURN_DELETE);
  await Promise.all(now.slice(0, main.length).map(k => env.GAMES.delete(k)));
  await Promise.all(now.slice(main.length).map(k => env.GAMES.delete(k)));
  await cupWipe(env, [code]);
  if (await scoresReady(env)) await cupRun(env, 'DELETE FROM score_now WHERE code = ?', code).run();
  if (env.live) await liveTell(env, code, '*');
  return json({ ok: true, code, deleted: now.length, left: names.length - now.length });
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
    `SELECT d.id AS device_id, d.last_seen_at, d.revoked_at, p.id, p.display_name, p.handicap_index, p.status, p.created_at
       FROM devices d JOIN players p ON p.id = d.player_id
      WHERE d.token_hash = ?`
  ).bind(hash).first();
  if (!row) return { failed: 'unknown_device' };
  if (row.revoked_at || row.status !== 'active') return { failed: 'device_revoked' };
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

  if (method === 'GET' && seg[0] === 'health') {
    const courseRequests = await env.DB.prepare('SELECT c.id, r.tees FROM request_courses c JOIN course_requests r ON r.id = c.request_id LIMIT 1').first().then(() => true, () => false);
    return apiOk({ db: true, email: emailConfigured(env), emailMove: await emailMoveReady(env), courseRequests,
      courseKey: String(env.COURSE_KEY ?? '').trim().length >= 20, courseAlerts: canEmail(env) && !!cleanEmail(env.COURSE_ALERT_EMAIL),
      adminLogin: adminReady(env) && await env.DB.prepare('SELECT 1 FROM admin_audit LIMIT 1').first().then(() => true, () => false) });
  }
  if (seg[0] === 'course-requests') return handleCourseRequests(request, env, ctx, url, seg, method);

  if (seg[0] === 'players' && seg.length === 1 && method === 'POST') return apiCreatePlayer(request, env);
  if (seg[0] === 'recovery' && seg[1] === 'code' && seg[2] === 'redeem' && seg.length === 3 && method === 'POST') {
    return apiRedeemRecoveryCode(request, env);
  }

  if (seg[0] === 'recovery' && seg[1] === 'email' && seg.length === 3 && method === 'POST') {
    if (seg[2] === 'start')  return apiStartEmailRecovery(request, env, ctx);
    if (seg[2] === 'redeem') return apiRedeemEmailRecovery(request, env);
  }
  if (seg[0] === 'recovery-email' && seg.length === 2 && method === 'POST') {
    if (seg[1] === 'check')  return apiCheckVerifyLink(request, env);
    if (seg[1] === 'verify') return apiVerifyRecoveryEmail(request, env);
  }
  if (seg[0] === 'transfer' && seg[1] === 'redeem' && seg.length === 2 && method === 'POST') {
    return apiRedeemTransfer(request, env);
  }

  if (seg[0] === 'invites' && seg.length === 2 && seg[1] !== 'friend' && method === 'GET') {
    return apiResolveInvite(request, env, ctx, seg[1]);
  }

  // Everything below needs a device token.
  const auth = await authenticate(request, env, ctx);
  if (!auth || auth.failed) {
    // unknown_device: this token was never issued by this database (for example after the
    // database moved), so the app may safely link again. device_revoked: signed out on purpose.
    const reason = auth?.failed ?? 'no_token';
    return apiErr('unauthorised', reason === 'device_revoked'
      ? 'This device was signed out of Leaderboard cloud.' : 'This device is not signed in.', 401, { reason });
  }

  if (seg[0] === 'my-courses') return handleMyCourses(request, env, ctx, seg, method, auth);
  if (seg[0] === 'me' && seg.length === 1) {
    if (method === 'GET')    return apiGetMe(env, auth);
    if (method === 'PATCH')  return apiPatchMe(request, env, auth);
    if (method === 'DELETE') return apiDeleteAccount(request, env, auth);
  }
  if (seg[0] === 'me' && seg[1] === 'export' && seg.length === 2 && method === 'GET') return apiExportAccount(env, auth);
  if (seg[0] === 'me' && seg[1] === 'devices' && seg.length === 3 && method === 'DELETE') return apiRevokeDevice(env, auth, seg[2]);
  if (seg[0] === 'me' && seg[1] === 'recovery-email' && seg.length === 2) {
    if (method === 'POST')   return apiAddRecoveryEmail(request, env, ctx, auth);
    if (method === 'DELETE') return apiRemoveRecoveryEmail(env, auth);
  }
  if (seg[0] === 'me' && seg[1] === 'transfer' && seg.length === 2 && method === 'POST') return apiCreateTransfer(env, auth);
  if (seg[0] === 'me' && seg[1] === 'backup') {
    if (seg.length === 2 && method === 'GET')    return apiBackupMeta(env, auth);
    if (seg.length === 2 && method === 'PUT')    return apiBackupUpload(request, env, auth);
    if (seg.length === 2 && method === 'DELETE') return apiBackupDelete(env, auth);
    if (seg.length === 3 && seg[2] === 'download' && method === 'GET') return apiBackupDownload(env, auth);
  }
  if (seg[0] === 'recovery' && seg[1] === 'code' && seg[2] === 'create' && seg.length === 3 && method === 'POST') {
    return apiCreateRecoveryCode(env, auth);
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
  const rec = await env.DB.prepare(
    `SELECT created_at FROM recovery_identities
      WHERE player_id = ? AND type = 'recovery_code' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`
  ).bind(auth.player.id).first().catch(() => null);
  const em = await env.DB.prepare('SELECT hint, verified_at FROM recovery_emails WHERE player_id = ?')
    .bind(auth.player.id).first().catch(() => null);
  return apiOk({
    player: publicPlayer(auth.player),
    recoveryCode: rec ? { createdAt: rec.created_at } : null,
    recoveryEmail: em ? { hint: em.hint, verifiedAt: em.verified_at } : null,
    emailAvailable: emailConfigured(env),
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

  const authRes = await authenticate(request, env, ctx);
  const auth = authRes && !authRes.failed ? authRes : null;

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

// ================================================================
// PHASE 2 API — cloud backup and recovery codes
//
// The app uploads its whole local backup (the same JSON as "Download
// backup file"), usually gzipped, as the raw request body. Metadata
// travels in X-Backup-* headers so the Worker never parses the
// payload (keeps CPU time tiny). Bytes are checked against
// X-Checksum-Sha256 and stored in D1 in ≤1 MB chunks behind
// putBackupBlob/getBackupBlob/deleteBackupBlob, so storage can move to
// R2 later without changing the app.
//
// Revisions: each successful upload bumps backups.revision. An upload
// must name the revision it was based on (X-Base-Revision); if another
// device has uploaded since, the answer is 409 backup_conflict with the
// newer backup's details, unless X-Force: 1 (after the player chose
// "Keep this phone's version").
// ================================================================

const BACKUP_MAX_BYTES       = 5 * 1024 * 1024;   // stored (compressed) bytes
const BACKUP_MAX_DATA_BYTES  = 20 * 1024 * 1024;  // uncompressed JSON
const BACKUP_CHUNK_BYTES     = 1024 * 1024;
const BACKUP_KEEP_LATEST     = 5;                 // newest versions always kept
const BACKUP_KEEP_DAILY_DAYS = 7;                 // plus the last version of each of the past 7 days
const RECOVERY_ALPHABET      = INVITE_ALPHABET;
const RECOVERY_LEN           = 16;                // 31^16 ≈ 2^79

function toBytes(v) {
  if (v == null) return new Uint8Array(0);
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return Uint8Array.from(v);
  throw new Error('Unexpected blob type');
}

async function sha256HexBytes(bytes) {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

// ── Payload storage (D1 chunks) ─────────────────────────────────
function putBackupBlobStatements(env, backupId, bytes) {
  const stmts = [];
  for (let i = 0, idx = 0; i < bytes.byteLength; i += BACKUP_CHUNK_BYTES, idx++) {
    stmts.push(env.DB.prepare('INSERT INTO backup_chunks (backup_id, idx, data) VALUES (?, ?, ?)')
      .bind(backupId, idx, bytes.slice(i, i + BACKUP_CHUNK_BYTES)));
  }
  return stmts;
}

async function getBackupBlob(env, backupId) {
  const { results } = await env.DB.prepare('SELECT data FROM backup_chunks WHERE backup_id = ? ORDER BY idx')
    .bind(backupId).all();
  if (!results.length) return null;
  const parts = results.map(r => toBytes(r.data));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

const deleteBackupBlobStatement = (env, backupId) =>
  env.DB.prepare('DELETE FROM backup_chunks WHERE backup_id = ?').bind(backupId);

// ── Metadata ─────────────────────────────────────────────────────
async function currentBackupRow(env, playerId) {
  return env.DB.prepare(
    `SELECT b.*, d.label AS device_label FROM backups b LEFT JOIN devices d ON d.id = b.device_id
      WHERE b.player_id = ?`
  ).bind(playerId).first();
}

function backupView(row, auth) {
  if (!row) return null;
  return {
    backupId: row.current_backup_id,
    revision: row.revision,
    createdAt: row.created_at,
    sizeBytes: row.size_bytes,
    dataBytes: row.data_bytes ?? null,
    encoding: row.encoding,
    schemaVersion: row.schema_version,
    appVersion: row.app_version,
    checksumSha256: row.checksum_sha256,
    deviceLabel: row.device_label ?? null,
    fromThisDevice: !!auth && row.device_id === auth.deviceId,
  };
}

// ── GET /api/me/backup ───────────────────────────────────────────
async function apiBackupMeta(env, auth) {
  const row = await currentBackupRow(env, auth.player.id);
  const v = await env.DB.prepare('SELECT COUNT(*) AS n FROM backup_versions WHERE player_id = ?')
    .bind(auth.player.id).first();
  return apiOk({ backup: backupView(row, auth), versionsKept: v?.n ?? 0 });
}

// ── PUT /api/me/backup ───────────────────────────────────────────
async function apiBackupUpload(request, env, auth) {
  const me = auth.player.id;
  const h = request.headers;
  const backupId = (h.get('X-Backup-Id') || '').toLowerCase();
  if (!/^[0-9a-f\-]{36}$/.test(backupId)) return apiErr('invalid_backup', 'Missing backup id.', 422);
  const baseRevision = Number.parseInt(h.get('X-Base-Revision') ?? '', 10);
  if (!Number.isInteger(baseRevision) || baseRevision < 0) return apiErr('invalid_backup', 'Missing base revision.', 422);
  const schemaVersion = Number.parseInt(h.get('X-Schema-Version') ?? '', 10);
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > 100) {
    return apiErr('invalid_backup', 'Unknown backup format.', 422);
  }
  const encoding = (h.get('X-Backup-Encoding') || 'identity').toLowerCase();
  if (encoding !== 'identity' && encoding !== 'gzip') return apiErr('invalid_backup', 'Unknown backup encoding.', 422);
  const checksum = (h.get('X-Checksum-Sha256') || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(checksum)) return apiErr('invalid_backup', 'Missing checksum.', 422);
  const dataBytes = Number.parseInt(h.get('X-Data-Bytes') ?? '', 10);
  if (Number.isInteger(dataBytes) && dataBytes > BACKUP_MAX_DATA_BYTES) {
    return apiErr('payload_too_large', 'This backup is too large to store.', 413);
  }
  const appVersion = (h.get('X-App-Version') || '').slice(0, 40) || null;
  const force = h.get('X-Force') === '1';

  const declared = Number.parseInt(h.get('Content-Length') ?? '', 10);
  if (Number.isInteger(declared) && declared > BACKUP_MAX_BYTES) {
    return apiErr('payload_too_large', 'This backup is too large to store.', 413);
  }
  if (!(await rateLimit(env, 'backup_upload:' + me, 60, 3600))) return tooMany();

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > BACKUP_MAX_BYTES) return apiErr('payload_too_large', 'This backup is too large to store.', 413);
  if (bytes.byteLength === 0) return apiErr('invalid_backup', 'The backup was empty.', 422);
  if (encoding === 'gzip' && !(bytes[0] === 0x1f && bytes[1] === 0x8b)) {
    return apiErr('invalid_backup', 'The backup was not in the expected format.', 422);
  }
  if (encoding === 'identity' && bytes[0] !== 0x7b /* { */) {
    return apiErr('invalid_backup', 'The backup was not in the expected format.', 422);
  }
  if ((await sha256HexBytes(bytes)) !== checksum) {
    return apiErr('checksum_mismatch', 'The backup arrived damaged. It will be sent again.', 422);
  }

  const current = await currentBackupRow(env, me);
  const currentRevision = current?.revision ?? 0;
  if (current && current.current_backup_id === backupId) {
    // Retry of an upload that already succeeded.
    return apiOk({ backup: backupView(current, auth), unchanged: true });
  }
  if (baseRevision !== currentRevision && !force) {
    return apiErr('backup_conflict', 'Another device has backed up since this one.', 409,
      { current: backupView(current, auth) });
  }

  const ts = nowIso();
  const newRevision = currentRevision + 1;
  const key = 'd1:' + backupId;
  const dataLen = Number.isInteger(dataBytes) ? dataBytes : null;
  const stmts = [
    ...putBackupBlobStatements(env, backupId, bytes),
    env.DB.prepare(
      `INSERT INTO backup_versions (backup_id, player_id, object_key, revision, schema_version, size_bytes, data_bytes,
                                    encoding, checksum_sha256, device_id, app_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(backupId, me, key, newRevision, schemaVersion, bytes.byteLength, dataLen, encoding, checksum, auth.deviceId, appVersion, ts),
    // Only moves the pointer if nobody else moved it since we read currentRevision.
    env.DB.prepare(
      `INSERT INTO backups (player_id, current_backup_id, current_object_key, revision, schema_version, size_bytes, data_bytes,
                            encoding, checksum_sha256, device_id, app_version, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12
        WHERE NOT EXISTS (SELECT 1 FROM backups WHERE player_id = ?1)
          AND ?13 = 0
       ON CONFLICT(player_id) DO NOTHING`
    ).bind(me, backupId, key, newRevision, schemaVersion, bytes.byteLength, dataLen, encoding, checksum, auth.deviceId, appVersion, ts, currentRevision),
    env.DB.prepare(
      `UPDATE backups SET current_backup_id = ?2, current_object_key = ?3, revision = ?4, schema_version = ?5,
              size_bytes = ?6, data_bytes = ?7, encoding = ?8, checksum_sha256 = ?9, device_id = ?10,
              app_version = ?11, created_at = ?12, updated_at = ?12
        WHERE player_id = ?1 AND revision = ?13`
    ).bind(me, backupId, key, newRevision, schemaVersion, bytes.byteLength, dataLen, encoding, checksum, auth.deviceId, appVersion, ts, currentRevision),
  ];
  const res = await env.DB.batch(stmts);
  const moved = (res[res.length - 2]?.meta?.changes ?? 0) + (res[res.length - 1]?.meta?.changes ?? 0);
  if (!moved) {
    // Lost a race with another device: undo our rows and report the conflict.
    await env.DB.batch([
      deleteBackupBlobStatement(env, backupId),
      env.DB.prepare('DELETE FROM backup_versions WHERE backup_id = ?').bind(backupId),
    ]);
    return apiErr('backup_conflict', 'Another device has backed up since this one.', 409,
      { current: backupView(await currentBackupRow(env, me), auth) });
  }

  await pruneBackupVersions(env, me, backupId).catch(e => console.error('[backup] prune', e && e.message));
  return apiOk({ backup: backupView(await currentBackupRow(env, me), auth) });
}

/** Keep the newest BACKUP_KEEP_LATEST versions, the newest of each of the last 7 days, and the current one. */
async function pruneBackupVersions(env, playerId, currentId) {
  const { results } = await env.DB.prepare(
    'SELECT backup_id, created_at FROM backup_versions WHERE player_id = ? ORDER BY created_at DESC, revision DESC'
  ).bind(playerId).all();
  const keep = new Set([currentId]);
  const days = new Set();
  const cutoff = Date.now() - BACKUP_KEEP_DAILY_DAYS * 86400 * 1000;
  results.forEach((r, i) => {
    if (i < BACKUP_KEEP_LATEST) keep.add(r.backup_id);
    const day = String(r.created_at).slice(0, 10);
    if (Date.parse(r.created_at) >= cutoff && !days.has(day)) { days.add(day); keep.add(r.backup_id); }
  });
  const drop = results.filter(r => !keep.has(r.backup_id)).map(r => r.backup_id);
  if (!drop.length) return;
  const stmts = [];
  for (const id of drop) {
    stmts.push(deleteBackupBlobStatement(env, id));
    stmts.push(env.DB.prepare('DELETE FROM backup_versions WHERE backup_id = ?').bind(id));
  }
  await env.DB.batch(stmts);
}

// ── GET /api/me/backup/download ──────────────────────────────────
async function apiBackupDownload(env, auth) {
  const row = await currentBackupRow(env, auth.player.id);
  if (!row) return apiErr('no_backup', 'There is no cloud backup yet.', 404);
  const bytes = await getBackupBlob(env, row.current_backup_id);
  if (!bytes) return apiErr('backup_missing', 'The cloud backup could not be read. Please try again.', 500);
  return new Response(bytes, {
    status: 200,
    headers: {
      ...CORS,
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Backup-Id': row.current_backup_id,
      'X-Backup-Revision': String(row.revision),
      'X-Backup-Encoding': row.encoding,
      'X-Checksum-Sha256': row.checksum_sha256,
      'X-Schema-Version': String(row.schema_version),
      'X-Created-At': row.created_at,
      'X-Data-Bytes': row.data_bytes == null ? '' : String(row.data_bytes),
    },
  });
}

// ── DELETE /api/me/backup ────────────────────────────────────────
async function apiBackupDelete(env, auth) {
  const me = auth.player.id;
  const { results } = await env.DB.prepare('SELECT backup_id FROM backup_versions WHERE player_id = ?').bind(me).all();
  const cur = await env.DB.prepare('SELECT current_backup_id FROM backups WHERE player_id = ?').bind(me).first();
  const ids = new Set(results.map(r => r.backup_id));
  if (cur) ids.add(cur.current_backup_id);
  const stmts = [...ids].map(id => deleteBackupBlobStatement(env, id));
  stmts.push(env.DB.prepare('DELETE FROM backup_versions WHERE player_id = ?').bind(me));
  stmts.push(env.DB.prepare('DELETE FROM backups WHERE player_id = ?').bind(me));
  await env.DB.batch(stmts);
  return apiOk({ deleted: true, versionsDeleted: ids.size });
}

// ── Recovery codes ───────────────────────────────────────────────
function newRecoveryCode() {
  let out = '';
  while (out.length < RECOVERY_LEN) {
    const buf = new Uint8Array(32);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b >= 248) continue;
      out += RECOVERY_ALPHABET[b % 31];
      if (out.length === RECOVERY_LEN) break;
    }
  }
  return out.match(/.{4}/g).join('-');
}

function normaliseRecoveryCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length !== RECOVERY_LEN) return null;
  for (const ch of c) if (!RECOVERY_ALPHABET.includes(ch)) return null;
  return c;
}

const recoveryHash = code => sha256Hex('lb-recovery:' + code);

/** Revoke this player's old codes and issue a new one. Returns the code (shown once). */
async function issueRecoveryCode(env, playerId) {
  const code = newRecoveryCode();
  const ts = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE recovery_identities SET revoked_at = ? WHERE player_id = ? AND type = 'recovery_code' AND revoked_at IS NULL`
    ).bind(ts, playerId),
    env.DB.prepare(
      `INSERT INTO recovery_identities (id, player_id, type, identifier_hash, created_at) VALUES (?, ?, 'recovery_code', ?, ?)`
    ).bind(crypto.randomUUID(), playerId, await recoveryHash(normaliseRecoveryCode(code)), ts),
  ]);
  return { code, createdAt: ts };
}

// ── POST /api/recovery/code/create ───────────────────────────────
async function apiCreateRecoveryCode(env, auth) {
  if (!(await rateLimit(env, 'recovery_create:' + auth.player.id, 10, 86400))) return tooMany();
  return apiOk(await issueRecoveryCode(env, auth.player.id), 201);
}

// ── POST /api/recovery/code/redeem ───────────────────────────────
async function apiRedeemRecoveryCode(request, env) {
  const ipKey = 'recovery_redeem:' + (await clientKey(request));
  if (!(await rateLimit(env, ipKey, 10, 3600, { peek: true }))) return tooMany();
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  const code = normaliseRecoveryCode(body?.code);
  const generic = () => apiErr('recovery_failed', "That recovery code didn't work. Check it and try again.", 400);
  if (!code) { await rateLimit(env, ipKey, 10, 3600); return generic(); }

  const row = await env.DB.prepare(
    `SELECT r.id, r.player_id FROM recovery_identities r JOIN players p ON p.id = r.player_id
      WHERE r.identifier_hash = ? AND r.type = 'recovery_code' AND r.revoked_at IS NULL AND p.status = 'active'`
  ).bind(await recoveryHash(code)).first();
  if (!row) { await rateLimit(env, ipKey, 10, 3600); return generic(); }

  // Single use: only the request that revokes it gets a device.
  const ts = nowIso();
  const used = await env.DB.prepare(
    'UPDATE recovery_identities SET revoked_at = ?, last_used_at = ? WHERE id = ? AND revoked_at IS NULL'
  ).bind(ts, ts, row.id).run();
  if (!used.meta?.changes) return generic();

  const d = await issueRecoveredDevice(env, row.player_id, body.deviceLabel);
  const fresh = await issueRecoveryCode(env, row.player_id);
  return apiOk({ ...d, recoveryCode: fresh, method: 'recovery_code' });
}

// ================================================================
// PHASE 3 API — recovery email, device moves, devices, privacy
//
// Email: the Worker never stores an address. A recovery email is kept
// as HMAC-SHA-256(lower-cased address, EMAIL_HASH_KEY) plus a masked
// hint for display (s•••@w•••.net). Sign-in emails are sent to the
// address the person types on the new phone, and only if its HMAC
// matches a confirmed recovery email. Responses never reveal whether an
// address is registered.
//
// Links and codes (magic_links): random, single use, short-lived, and
// stored only as SHA-256. Any successful recovery revokes the player's
// other open links. Nothing here logs an address, token, code or body.
// ================================================================

const LINK_TTL = {
  verify_email: 24 * 3600 * 1000,
  recover:      15 * 60 * 1000,
  transfer:     10 * 60 * 1000,
};
const EMAIL_CODE_LEN    = 12;   // 31^12 ≈ 2^59, typed as XXXX-XXXX-XXXX
const TRANSFER_CODE_LEN = 10;   // 31^10 ≈ 2^49, lives 10 minutes, typed as XXXXX-XXXXX

function emailConfigured(env) {
  return !!(env.RESEND_API_KEY && env.EMAIL_HASH_KEY && env.EMAIL_FROM);
}

function randomCode(len) {
  let out = '';
  while (out.length < len) {
    const buf = new Uint8Array(32);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b >= 248) continue;
      out += INVITE_ALPHABET[b % 31];
      if (out.length === len) break;
    }
  }
  return out;
}

function normaliseCode(raw, len) {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length !== len) return null;
  for (const ch of c) if (!INVITE_ALPHABET.includes(ch)) return null;
  return c;
}

const groupCode = (c, n) => c.match(new RegExp(`.{1,${n}}`, 'g')).join('-');
const linkHash = token => sha256Hex('lb-link:' + token);

/** Lower-case, trim. Returns null unless it looks like an email address. */
function cleanEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  if (e.length < 6 || e.length > 254) return null;
  if (!/^[^\s@<>()\[\]\\,;:"]+@[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)+$/.test(e)) return null;
  return e;
}

function emailHint(e) {
  const [user, domain] = e.split('@');
  const dot = domain.lastIndexOf('.');
  const host = domain.slice(0, dot), tld = domain.slice(dot);
  return `${user[0]}•••@${host[0]}•••${tld}`;
}

async function emailHashes(env, emails) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.EMAIL_HASH_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Promise.all(emails.map(async email => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('lb-email:' + email))), b => b.toString(16).padStart(2, '0')).join('')));
}
const emailHash = async (env, email) => (await emailHashes(env, [email]))[0];

/** Send through Resend. Returns true on success. Never logs the address or body. */
/** Shape of a secret, never its value: length, prefix and stray characters. */
function secretShape(v) {
  if (typeof v !== 'string') return 'missing';
  const t = v.trim();
  const bare = t.replace(/^["']|["']$/g, '');
  return `len=${v.length}` + (bare.startsWith('re_') ? ' prefix=re_' : ' prefix=other') +
    (t !== v ? ' has-whitespace' : '') + (/^["']|["']$/.test(t) ? ' has-quotes' : '');
}

/** Remove anything shaped like an email address from provider text. */
function scrubEmails(text) {
  return String(text || '').replace(/[^\s"'<>@]+@[^\s"'<>@]+/g, '[address]');
}

/**
 * Send via Resend. Returns { ok, status, error } where error is Resend's
 * error name and message with addresses removed. Logs the same, plus the
 * shape (never the value) of the key, and never the recipient or body.
 */
async function sendEmail(env, { to, subject, text, attachments = null }) {
  const key = String(env.RESEND_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  const from = String(env.EMAIL_FROM || '').trim().replace(/^["']|["']$/g, '');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, ...(attachments ? { attachments } : {}) }),
    });
    if (res.ok) return { ok: true, status: res.status };
    let body = '';
    try { body = await res.text(); } catch {}
    let name = '', message = '';
    try { const j = JSON.parse(body); name = j.name || ''; message = j.message || ''; } catch { message = body; }
    const error = scrubEmails(`${name} ${message}`).trim().slice(0, 300);
    const fromDomain = (from.match(/@([^>\s]+)/) || [])[1] || 'none';
    console.error(`[email] send failed status=${res.status} error=${error} key=${secretShape(env.RESEND_API_KEY)} fromDomain=${fromDomain}`);
    return { ok: false, status: res.status, error };
  } catch (e) {
    console.error('[email] send failed: network', String(e && e.message || '').slice(0, 120));
    return { ok: false, status: 0, error: 'network' };
  }
}

async function createLink(env, { purpose, playerId, token, emailHash: eh = null, hint = null }) {
  const ts = Date.now();
  await env.DB.prepare(
    `INSERT INTO magic_links (id, token_hash, purpose, player_id, email_hash, hint, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(crypto.randomUUID(), await linkHash(token), purpose, playerId, eh, hint,
         new Date(ts).toISOString(), new Date(ts + LINK_TTL[purpose]).toISOString()).run();
}

/** Mark a link used, once. Returns its row, or null if missing/expired/used/revoked. */
async function consumeLink(env, purpose, token) {
  const row = await env.DB.prepare(
    `SELECT l.* FROM magic_links l JOIN players p ON p.id = l.player_id
      WHERE l.token_hash = ? AND l.purpose = ? AND l.used_at IS NULL AND l.revoked_at IS NULL
        AND l.expires_at > ? AND p.status = 'active'`
  ).bind(await linkHash(token), purpose, nowIso()).first();
  if (!row) return null;
  const r = await env.DB.prepare('UPDATE magic_links SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL')
    .bind(nowIso(), row.id).run();
  return r.meta?.changes ? row : null;
}

function revokeLinksStatement(env, playerId, purposes) {
  const marks = purposes.map(() => '?').join(', ');
  return env.DB.prepare(
    `UPDATE magic_links SET revoked_at = ? WHERE player_id = ? AND purpose IN (${marks}) AND used_at IS NULL AND revoked_at IS NULL`
  ).bind(nowIso(), playerId, ...purposes);
}

/** New device for an existing player after any successful recovery. Revokes open sign-in and move links. */
async function issueRecoveredDevice(env, playerId, rawLabel) {
  const deviceId = crypto.randomUUID();
  const token = newDeviceToken();
  const label = typeof rawLabel === 'string' ? rawLabel.slice(0, 40) : null;
  const ts = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO devices (id, player_id, token_hash, label, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(deviceId, playerId, await sha256Hex(token), label, ts, ts),
    revokeLinksStatement(env, playerId, ['recover', 'transfer']),
  ]);
  const player = await env.DB.prepare('SELECT id, display_name, handicap_index FROM players WHERE id = ?')
    .bind(playerId).first();
  return { player: publicPlayer(player), deviceId, deviceToken: token };
}

// ── Recovery email: add / confirm / remove ──────────────────────
const EMAIL_MOVE_KEEP_MS = 365 * 24 * 3600 * 1000;

/** The other player this address recovers, or null. has_code: they can still recover without it. */
const emailOwner = (env, hash, notPlayerId) => env.DB.prepare(
  `SELECT r.player_id, p.display_name, EXISTS (SELECT 1 FROM recovery_identities i
          WHERE i.player_id = r.player_id AND i.type = 'recovery_code' AND i.revoked_at IS NULL) AS has_code
     FROM recovery_emails r JOIN players p ON p.id = r.player_id WHERE r.email_hash = ? AND r.player_id <> ?`
).bind(hash, notPlayerId).first();

/** False until migration 0007 has been run. */
const emailMoveReady = env => env.DB.prepare('SELECT 1 FROM recovery_email_moves LIMIT 1').first().then(() => true, () => false);

const tooManyMoves = () => apiErr('rate_limited', 'Too many links have been sent to this address today. Use the newest email, or try again tomorrow.', 429);

async function apiAddRecoveryEmail(request, env, ctx, auth) {
  if (!emailConfigured(env)) return apiErr('email_unavailable', 'Recovery email isn’t available yet.', 503);
  if (!(await rateLimit(env, 'email_add:' + auth.player.id, 10, 86400))) return tooMany();
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  const email = cleanEmail(body?.email);
  if (!email) return apiErr('invalid_email', 'Please enter a valid email address.', 422);
  const eh = await emailHash(env, email);
  const hint = emailHint(email);
  // On another profile: nothing is sent until the player asks for it to be moved. The link then goes to the address
  // itself, because reading that inbox is what gives the right to move it.
  const moving = !!(await emailOwner(env, eh, auth.player.id));
  if (moving && !(body.move === true && await emailMoveReady(env))) {
    return apiErr('email_in_use', 'This email already recovers another Leaderboard profile.', 409, { canMove: await emailMoveReady(env) });
  }
  if (moving && !(await rateLimit(env, 'email_move_addr:' + eh.slice(0, 32), 3, 86400))) return tooManyMoves();
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([revokeLinksStatement(env, auth.player.id, ['verify_email'])]);
  await createLink(env, { purpose: 'verify_email', playerId: auth.player.id, token, emailHash: eh, hint });
  const link = `${APP_ORIGIN}/#verify-email=${token}`;
  const sent = await sendEmail(env, {
    to: email,
    subject: moving ? 'Move your Leaderboard recovery email' : 'Confirm your Leaderboard recovery email',
    text: moving ? `Hi,\n\nThis address already recovers a Leaderboard profile. ${auth.player.display_name} has asked to use it for their profile instead.\n\nTo move it, open this link, check the names and tap Confirm:\n\n${link}\n\nThe other profile will then no longer be recoverable with this email. The link works once and expires in 24 hours. If you asked more than once, use the newest email. If you didn't ask for this, ignore this email and nothing will change.\n\nLeaderboard` : `Hi ${auth.player.display_name},\n\nOpen this link and tap Confirm to use this address to recover your Leaderboard profile on a new phone:\n\n${link}\n\nYou can open it on any phone or computer. It works once and expires in 24 hours. If you asked more than once, use the newest email. If you didn't ask for this, ignore this email and nothing will change.\n\nLeaderboard`,
  });
  /* Authenticated route: Resend's status and error name help the owner fix
     setup. They carry no key, address or token. */
  if (!sent.ok) return apiErr('email_failed', "Couldn't send the email. Please try again later.", 502,
                              { provider: { status: sent.status, error: sent.error } });
  return apiOk({ sent: true, hint, expiresInHours: 24 });
}

/**
 * Look up a confirmation link without using it up. The link is bound to the player who asked for it and to the
 * address it was sent to. Returns { row, from, body } when it can still be confirmed (from: the other profile this
 * address recovers now, if any), or { error } saying why not.
 */
async function readVerifyLink(request, env) {
  if (!emailConfigured(env)) return { error: apiErr('email_unavailable', 'Recovery email isn’t available yet.', 503) };
  const ipKey = 'email_verify:' + (await clientKey(request));
  if (!(await rateLimit(env, ipKey, 20, 3600, { peek: true }))) return { error: tooMany() };
  const { body } = await readJson(request);
  const token = typeof body?.token === 'string' && /^[A-Za-z0-9_\-]{32,64}$/.test(body.token) ? body.token : null;
  const again = 'In Leaderboard, open Profile, then Recovery email, and send a new one.';
  const row = token && await env.DB.prepare(
    `SELECT l.*, p.display_name FROM magic_links l JOIN players p ON p.id = l.player_id
      WHERE l.token_hash = ? AND l.purpose = 'verify_email' AND p.status = 'active'`
  ).bind(await linkHash(token)).first();
  if (!row) {
    await rateLimit(env, ipKey, 20, 3600);
    return { error: apiErr('link_invalid', `This link isn’t valid. ${again}`, 400) };
  }
  if (row.used_at) {
    const now = await env.DB.prepare('SELECT email_hash FROM recovery_emails WHERE player_id = ?').bind(row.player_id).first();
    return { error: apiErr('link_used', now?.email_hash === row.email_hash
      ? `This link was already used. ${row.hint} is confirmed for ${row.display_name}, so there’s nothing more to do.`
      : `This link was already used. ${again}`, 400) };
  }
  if (row.revoked_at) return { error: apiErr('link_replaced', `This link no longer works because a newer one was sent or the email was removed. Use the newest email. If you can’t find it: ${again[0].toLowerCase() + again.slice(1)}`, 400) };
  if (row.expires_at <= nowIso()) return { error: apiErr('link_expired', `This link has expired. ${again}`, 400) };
  const from = await emailOwner(env, row.email_hash, row.player_id);
  if (from && !(await emailMoveReady(env))) {
    return { error: apiErr('email_in_use', `${row.hint} already recovers another Leaderboard profile, so it can’t be added to ${row.display_name}. Use a different address, or remove it from the other profile first.`, 409) };
  }
  return { row, from, body };
}

// Opening the link only asks what it is for. Nothing is changed, so mail scanners and previews can't use it up.
async function apiCheckVerifyLink(request, env) {
  const { row, from, error } = await readVerifyLink(request, env);
  if (error) return error;
  return apiOk({ hint: row.hint, playerId: row.player_id, displayName: row.display_name, expiresAt: row.expires_at,
    // Whoever holds the link reads this inbox. They get the other profile's first name and nothing else about it.
    ...(from ? { move: { from: from.display_name.trim().split(/\s+/)[0], onlyMethod: !from.has_code } } : {}) });
}

/**
 * Sent only by the Confirm button. The email goes to the player who asked for the link, whoever opens it.
 * If it recovers another profile it is moved, but only with { move: true }: the person has seen the warning.
 * One transaction: the link is used, the old profile lets go, the new one gets it and the move is logged, or none of it.
 */
async function apiVerifyRecoveryEmail(request, env) {
  const { row, from, body, error } = await readVerifyLink(request, env);
  if (error) return error;
  const inUse = () => apiErr('email_in_use', `${row.hint} already recovers another Leaderboard profile. Update Leaderboard, then open this link again to move it.`, 409);
  if (from && body.move !== true) return inUse();
  const ts = nowIso(), hash = row.email_hash, to = row.player_id;
  const mine = 'EXISTS (SELECT 1 FROM magic_links WHERE id = ? AND used_at = ?)';   // this request used the link
  const steps = [
    env.DB.prepare('UPDATE magic_links SET used_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL').bind(ts, row.id),
    ...(from ? [
      env.DB.prepare(`DELETE FROM recovery_emails WHERE player_id = ? AND email_hash = ? AND ${mine}`).bind(from.player_id, hash, row.id, ts),
      // A sign-in code already sent to this inbox must not still open the old profile.
      env.DB.prepare(`UPDATE magic_links SET revoked_at = ? WHERE player_id = ? AND purpose = 'recover' AND used_at IS NULL AND revoked_at IS NULL AND ${mine}`)
        .bind(ts, from.player_id, row.id, ts),
      env.DB.prepare(`INSERT OR IGNORE INTO recovery_email_moves (id, at, email_hash, from_player_id, to_player_id) SELECT ?, ?, ?, ?, ? WHERE ${mine}`)
        .bind(row.id, ts, hash, from.player_id, to, row.id, ts),
      env.DB.prepare('DELETE FROM recovery_email_moves WHERE at < ?').bind(new Date(Date.now() - EMAIL_MOVE_KEEP_MS).toISOString()),
    ] : []),
    env.DB.prepare(
      `INSERT INTO recovery_emails (player_id, email_hash, hint, created_at, verified_at) SELECT ?, ?, ?, ?, ? WHERE ${mine}
       ON CONFLICT(player_id) DO UPDATE SET email_hash = excluded.email_hash, hint = excluded.hint, verified_at = excluded.verified_at`
    ).bind(to, hash, row.hint, ts, ts, row.id, ts),
    // A changed address must not leave sign-in links for the old one working.
    env.DB.prepare(`UPDATE magic_links SET revoked_at = ? WHERE player_id = ? AND purpose = 'recover' AND used_at IS NULL AND revoked_at IS NULL AND ${mine}`)
      .bind(ts, to, row.id, ts),
  ];
  let done;
  try { done = await env.DB.batch(steps); } catch (e) {
    // Another profile took the address a moment ago. Everything was rolled back, so the link still works.
    if (/UNIQUE/i.test(String(e?.message))) return inUse();
    throw e;
  }
  if (!done[0].meta?.changes) return apiErr('link_used', 'This link was already used.', 400);
  return apiOk({ verified: true, moved: !!from, hint: row.hint, playerId: to, displayName: row.display_name });
}

async function apiRemoveRecoveryEmail(env, auth) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recovery_emails WHERE player_id = ?').bind(auth.player.id),
    revokeLinksStatement(env, auth.player.id, ['verify_email', 'recover']),
  ]);
  return apiOk({ removed: true });
}

// ── Recovery by email: start / redeem ────────────────────────────
async function apiStartEmailRecovery(request, env, ctx) {
  if (!emailConfigured(env)) return apiErr('email_unavailable', 'Recovery email isn’t available yet.', 503);
  const ipKey = 'email_start:' + (await clientKey(request));
  if (!(await rateLimit(env, ipKey, 5, 3600))) return tooMany();
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  const email = cleanEmail(body?.email);
  if (!email) return apiErr('invalid_email', 'Please enter a valid email address.', 422);
  const generic = apiOk({ sent: true, expiresInMinutes: 15 });   // same answer whether or not it's registered
  const eh = await emailHash(env, email);
  if (!(await rateLimit(env, 'email_start_addr:' + eh.slice(0, 32), 3, 3600))) return generic;
  const row = await env.DB.prepare(
    `SELECT r.player_id, p.display_name FROM recovery_emails r JOIN players p ON p.id = r.player_id
      WHERE r.email_hash = ? AND p.status = 'active'`
  ).bind(eh).first();
  if (!row) return generic;
  const code = randomCode(EMAIL_CODE_LEN);
  await env.DB.batch([revokeLinksStatement(env, row.player_id, ['recover'])]);
  await createLink(env, { purpose: 'recover', playerId: row.player_id, token: code, emailHash: eh });
  const shown = groupCode(code, 4);
  const send = sendEmail(env, {
    to: email,
    subject: `Your Leaderboard sign-in code: ${shown}`,
    text: `Hi ${row.display_name},\n\nSomeone (hopefully you) asked to bring your Leaderboard profile back on a new phone.\n\nIn the Leaderboard app, enter this code:\n\n${shown}\n\nOr open this link on the phone you're setting up:\n${APP_ORIGIN}/#recover=${code}\n\nIt works once and expires in 15 minutes. If you didn't ask for this, ignore this email: nobody can sign in without the code.\n\nLeaderboard`,
  });
  if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
  return generic;
}

async function apiRedeemEmailRecovery(request, env) {
  const ipKey = 'email_redeem:' + (await clientKey(request));
  if (!(await rateLimit(env, ipKey, 10, 3600, { peek: true }))) return tooMany();
  const { body } = await readJson(request);
  const code = normaliseCode(body?.code, EMAIL_CODE_LEN);
  const fail = () => apiErr('recovery_failed', "That code didn't work or has expired. Ask for a new email and try again.", 400);
  if (!code) { await rateLimit(env, ipKey, 10, 3600); return fail(); }
  const row = await consumeLink(env, 'recover', code);
  if (!row) { await rateLimit(env, ipKey, 10, 3600); return fail(); }
  const d = await issueRecoveredDevice(env, row.player_id, body.deviceLabel);
  return apiOk({ ...d, method: 'email' });
}

// ── Move to a new phone (old phone still available) ─────────────
async function apiCreateTransfer(env, auth) {
  if (!(await rateLimit(env, 'transfer_create:' + auth.player.id, 10, 3600))) return tooMany();
  const code = randomCode(TRANSFER_CODE_LEN);
  await env.DB.batch([revokeLinksStatement(env, auth.player.id, ['transfer'])]);
  await createLink(env, { purpose: 'transfer', playerId: auth.player.id, token: code });
  return apiOk({
    code: groupCode(code, 5),
    link: `${APP_ORIGIN}/#move=${code}`,
    expiresAt: new Date(Date.now() + LINK_TTL.transfer).toISOString(),
  }, 201);
}

async function apiRedeemTransfer(request, env) {
  const ipKey = 'transfer_redeem:' + (await clientKey(request));
  if (!(await rateLimit(env, ipKey, 10, 3600, { peek: true }))) return tooMany();
  const { body } = await readJson(request);
  const code = normaliseCode(body?.code, TRANSFER_CODE_LEN);
  const fail = () => apiErr('transfer_failed', "That move code didn't work or has expired. Make a new one on your old phone.", 400);
  if (!code) { await rateLimit(env, ipKey, 10, 3600); return fail(); }
  const row = await consumeLink(env, 'transfer', code);
  if (!row) { await rateLimit(env, ipKey, 10, 3600); return fail(); }
  const d = await issueRecoveredDevice(env, row.player_id, body.deviceLabel);
  return apiOk({ ...d, method: 'transfer' });
}

// ── Devices ──────────────────────────────────────────────────────
async function apiRevokeDevice(env, auth, deviceId) {
  if (!/^[0-9a-f\-]{36}$/i.test(deviceId)) return apiErr('not_found', 'Device not found.', 404);
  // Only this player's own devices: another player's device id simply isn't found.
  const r = await env.DB.prepare(
    'UPDATE devices SET revoked_at = ? WHERE id = ? AND player_id = ? AND revoked_at IS NULL'
  ).bind(nowIso(), deviceId.toLowerCase(), auth.player.id).run();
  if (!r.meta?.changes) return apiErr('not_found', 'Device not found.', 404);
  return apiOk({ revoked: true, thisDevice: deviceId.toLowerCase() === auth.deviceId });
}

// ── Export ───────────────────────────────────────────────────────
async function apiExportAccount(env, auth) {
  const me = auth.player.id;
  const player = await env.DB.prepare('SELECT id, display_name, handicap_index, created_at, updated_at FROM players WHERE id = ?').bind(me).first();
  const devices = (await env.DB.prepare('SELECT id, label, created_at, last_seen_at, revoked_at FROM devices WHERE player_id = ? ORDER BY created_at').bind(me).all()).results;
  const moves = await emailMoveReady(env)
    ? (await env.DB.prepare('SELECT at, to_player_id FROM recovery_email_moves WHERE ?1 IN (from_player_id, to_player_id) ORDER BY at').bind(me).all()).results : [];
  const email = await env.DB.prepare('SELECT hint, created_at, verified_at FROM recovery_emails WHERE player_id = ?').bind(me).first();
  const codes = (await env.DB.prepare(`SELECT created_at, last_used_at, revoked_at FROM recovery_identities WHERE player_id = ? AND type = 'recovery_code' ORDER BY created_at`).bind(me).all()).results;
  const friends = (await env.DB.prepare(
    `SELECT p.id, p.display_name, f.created_at FROM friendships f
       JOIN players p ON p.id = CASE WHEN f.player_low_id = ?1 THEN f.player_high_id ELSE f.player_low_id END
      WHERE f.player_low_id = ?1 OR f.player_high_id = ?1`
  ).bind(me).all()).results;
  const invites = (await env.DB.prepare('SELECT type, status, created_at, expires_at, used_at FROM invites WHERE created_by_player_id = ? ORDER BY created_at').bind(me).all()).results;
  const backup = await currentBackupRow(env, me);
  const versions = (await env.DB.prepare('SELECT revision, size_bytes, created_at FROM backup_versions WHERE player_id = ? ORDER BY created_at DESC').bind(me).all()).results;
  const asked = (await env.DB.prepare('SELECT * FROM course_requests WHERE player_id = ? ORDER BY created_at').bind(me).all()).results;
  const reports = (await env.DB.prepare('SELECT * FROM course_reports WHERE player_id = ? ORDER BY created_at').bind(me).all()).results;
  return apiOk({
    exportedAt: nowIso(),
    note: 'Everything Leaderboard cloud holds about you. Recovery codes and device tokens are stored only as one-way hashes, and your recovery email address is not stored, so none of those can be shown here. Your full backup data is in the app’s backup file.',
    player: { id: player.id, displayName: player.display_name, handicapIndex: player.handicap_index, createdAt: player.created_at, updatedAt: player.updated_at },
    devices: devices.map(d => ({ id: d.id, label: d.label, createdAt: d.created_at, lastSeenAt: d.last_seen_at, signedOutAt: d.revoked_at })),
    recoveryEmail: email ? { hint: email.hint, addedAt: email.created_at, confirmedAt: email.verified_at } : null,
    recoveryEmailMoves: moves.map(m => ({ at: m.at, moved: m.to_player_id === me ? 'to this profile' : 'to another profile' })),
    recoveryCodes: codes.map(c => ({ createdAt: c.created_at, usedAt: c.last_used_at, replacedOrUsedAt: c.revoked_at })),
    mayStart: (await accessOf(env, 'player', me)).map(g => ({ what: ACCESS[g.kind]?.title ?? g.kind, from: g.from ? `society, ${g.from}` : g.source, since: g.at, until: g.endsAt })),
    friends: friends.map(f => ({ id: f.id, displayName: f.display_name, since: f.created_at })),
    invitesCreated: invites,
    cloudBackup: backup ? { revision: backup.revision, sizeBytes: backup.size_bytes, createdAt: backup.updated_at, versionsKept: versions.length } : null,
    courseRequests: asked.map(q => ({ courseName: q.course_name, location: q.location, notes: q.notes, name: q.requester_name,
      tees: q.tees, email: q.requester_email, status: q.status, createdAt: q.created_at })),
    courseReports: reports.map(x => ({ tee: x.tee, hole: x.hole, note: x.note, photo: x.photo, createdAt: x.created_at })),
    backupVersions: versions.map(v => ({ revision: v.revision, sizeBytes: v.size_bytes, createdAt: v.created_at })),
  });
}

// ── Delete account ───────────────────────────────────────────────
// Removes the backup and every version, recovery methods, open links,
// friendships and invites, and blanks the player record. Device rows
// are kept only as signed-out token hashes, so other phones learn the
// account was deleted instead of quietly linking again.
async function apiDeleteAccount(request, env, auth) {
  const { body } = await readJson(request);
  if (body?.confirm !== 'DELETE') return apiErr('confirm_required', 'Confirmation missing.', 400);
  const me = auth.player.id;
  const ts = nowIso();
  const { results } = await env.DB.prepare('SELECT backup_id FROM backup_versions WHERE player_id = ?').bind(me).all();
  const cur = await env.DB.prepare('SELECT current_backup_id FROM backups WHERE player_id = ?').bind(me).first();
  const ids = new Set(results.map(r => r.backup_id));
  if (cur) ids.add(cur.current_backup_id);
  await env.DB.batch([
    // They stay on a Ryder Cup's lists by name, no longer tied to the account
    cupRun(env, 'UPDATE cup_people SET player_id = NULL WHERE player_id = ?', me), cupRun(env, 'UPDATE cup_teams SET captain_player_id = NULL WHERE captain_player_id = ?', me), cupRun(env, 'UPDATE cup_invites SET used_by = NULL WHERE used_by = ?', me),
  ]).catch(() => {});   // no Ryder Cup has been made yet
  if (await accessReady(env)) await cupRun(env, `DELETE FROM access_grants WHERE holder = 'player' AND holder_id = ?`, me).run();
  await env.DB.batch([
    ...[...ids].map(id => deleteBackupBlobStatement(env, id)),
    env.DB.prepare('DELETE FROM backup_versions WHERE player_id = ?').bind(me),
    env.DB.prepare('DELETE FROM backups WHERE player_id = ?').bind(me),
    env.DB.prepare('DELETE FROM recovery_emails WHERE player_id = ?').bind(me),
    env.DB.prepare('DELETE FROM recovery_identities WHERE player_id = ?').bind(me),
    env.DB.prepare('DELETE FROM magic_links WHERE player_id = ?').bind(me),
    // The address left with this player, so its fingerprint goes from the log too.
    ...(await emailMoveReady(env) ? [env.DB.prepare('UPDATE recovery_email_moves SET email_hash = NULL WHERE to_player_id = ?').bind(me)] : []),
    // The course itself may still be wanted, so the request stays without anything personal.
    env.DB.prepare('UPDATE course_requests SET player_id = NULL, requester_name = NULL, requester_email = NULL, notes = NULL WHERE player_id = ?').bind(me),
    env.DB.prepare('DELETE FROM course_reports WHERE player_id = ?').bind(me),
    env.DB.prepare('UPDATE request_courses SET checked_by = NULL WHERE checked_by = ?').bind(me),
    env.DB.prepare('DELETE FROM friendships WHERE player_low_id = ?1 OR player_high_id = ?1').bind(me),
    env.DB.prepare('DELETE FROM invites WHERE created_by_player_id = ?').bind(me),
    env.DB.prepare('UPDATE invites SET used_by_player_id = NULL WHERE used_by_player_id = ?').bind(me),
    env.DB.prepare('UPDATE players SET created_by_player_id = NULL WHERE created_by_player_id = ?').bind(me),
    env.DB.prepare('UPDATE devices SET revoked_at = COALESCE(revoked_at, ?1), label = NULL WHERE player_id = ?2').bind(ts, me),
    env.DB.prepare(
      `UPDATE players SET status = 'deleted', display_name = 'Deleted player', handicap_index = NULL,
              legacy_alias = NULL, deleted_at = ?1, updated_at = ?1 WHERE id = ?2`
    ).bind(ts, me),
  ]);
  return apiOk({ deleted: true });
}

// ================================================================
// COURSE REQUESTS AND PROVISIONAL COURSES
// (schema in cloudflare/migrations/0004_course_requests.sql and 0005_provisional_courses.sql)
//
// A player asks for a course. Someone researches it and saves a card,
// which is provisional: only the people who asked for it can fetch it
// (their games carry the card to whoever joins). They check it against
// their own scorecard. The admin then approves it into the library,
// corrects it, joins it to a library course, or turns it down.
//
// COURSE_KEY (X-Course-Key) opens the queue for an assistant: it can read
// requests and save provisional cards. It cannot approve anything, or
// touch the library. The admin page comes in through ADMIN_ROUTES instead,
// which passes the role its session has.
//
// Everything typed by a player is untrusted text: cleaned and capped
// here, escaped wherever it is shown. Email addresses are never
// returned or logged, and are erased once the request is closed.
// ================================================================

const CREQ_STATUSES   = ['new', 'researching', 'provisional', 'awaiting-validation', 'approved', 'rejected', 'duplicate'];
const CREQ_OPEN       = `('new', 'researching', 'provisional', 'awaiting-validation')`;
const CREQ_KEEP_MS    = 365 * 24 * 3600 * 1000;
const CREQ_NUDGE_MS   = 90 * 24 * 3600 * 1000;
const CREQ_ALERTS_DAY = 30;   // Resend's free plan is 100 a day, shared with recovery emails
const CREQ_READY_DAY  = 40;
const CREQ_REPORTS    = 20;   // open reports kept for one course
const CREQ_PHOTO_MAX  = 900 * 1024;
const TEE_COLOURS     = ['white', 'yellow', 'red', 'blue', 'navy', 'black', 'green', 'gold', 'silver', 'orange', 'purple', 'bronze', 'pink', 'teal'];   // js/tee-pill.js has the same list
/** A tee's colour: a name from the list, #rrggbb, or two of them for a mixed tee, as "yellow/red". Anything else is null. */
const teeColour = v => { const t = (typeof v === 'string' ? v : '').trim().toLowerCase(), p = t.split('/'); return p.length <= 2 && p.every(c => TEE_COLOURS.includes(c) || /^#[0-9a-f]{6}$/.test(c)) ? t : null; };

/** One line of plain text, or '' when empty. */
const creqText = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, max).trim();
const words = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const NAME_FILLER = new Set(['the', 'golf', 'club', 'course', 'courses', 'gc', 'g', 'c', 'centre', 'center', 'country', 'and', 'links', 'resort']);
const PLACE_FILLER = new Set(['near', 'the', 'in', 'on', 'of', 'upon', 'uk', 'england', 'wales', 'scotland', 'ireland', 'northern', 'united', 'kingdom']);

/** "The Theale Golf Club" and "Theale GC" share a key. */
function courseKey(name) {
  const all = words(name), core = all.filter(w => !NAME_FILLER.has(w));
  return (core.length ? core : all).join(' ');
}
/** False only when both places are given in words and have none in common. */
function samePlace(a, b) {
  const place = s => words(s).filter(w => !PLACE_FILLER.has(w) && !/\d/.test(w) && w.length > 2);
  const x = place(a), y = new Set(place(b));
  return !x.length || !y.size || x.some(w => y.has(w));
}
const courseWhere = c => [c.location, c.town, c.country].filter(Boolean).join(', ');

async function allCourses(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.COURSE_LIBRARY.list({ prefix, cursor });
    out.push(...await Promise.all(page.keys.filter(k => k.name !== prefix + 'index').map(k => env.COURSE_LIBRARY.get(k.name, { type: 'json' }))));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out.filter(Boolean);
}

/** 'courses' or null. An unset or short COURSE_KEY opens nothing. */
function requestRole(request, env) {
  const key = String(env.COURSE_KEY ?? '').trim();
  return key.length >= 20 && request.headers.get('X-Course-Key') === key ? 'courses' : null;
}

const requestById = (env, id) => env.DB.prepare('SELECT * FROM course_requests WHERE id = ?').bind(id).first();
const courseOfRequest = (env, id) => env.DB.prepare('SELECT * FROM request_courses WHERE request_id = ?').bind(id).first();
const isChecked = c => !!c.checked_at && c.checked_version === c.version;
const later = (ctx, p, what) => {
  const done = p.catch(e => console.error(`[course-requests] ${what}:`, e && e.message));
  if (ctx?.waitUntil) ctx.waitUntil(done); else return done;
};

async function handleCourseRequests(request, env, ctx, url, seg, method, sessionRole = null) {
  if (!env.COURSE_LIBRARY) return apiErr('not_configured', 'The course library is not set up.', 503);
  if (seg.length === 1 && method === 'POST') return creqCreate(request, env, ctx);
  if (seg.length === 2 && seg[1] === 'open-count' && method === 'GET') return creqOpenCount(request, env);

  const ipKey = 'creq_key:' + (await clientKey(request));
  if (!sessionRole && !(await rateLimit(env, ipKey, 20, 3600, { peek: true }))) return tooMany();
  const role = sessionRole ?? requestRole(request, env);
  if (!role) {
    await rateLimit(env, ipKey, 20, 3600);
    return apiErr('unauthorised', 'A valid key is needed.', 401);
  }
  if (seg.length === 1 && method === 'GET') return creqList(env, ctx, url, role);

  const row = seg[1] && await requestById(env, seg[1]);
  if (!row) return apiErr('not_found', 'No such request.', 404);
  if (seg.length === 2 && method === 'GET') return creqOne(env, row.id, role);
  if (seg.length === 2 && method === 'PATCH') return creqUpdate(request, env, ctx, row, role);
  if (seg.length === 3 && seg[2] === 'course' && method === 'POST') return creqSaveCourse(request, env, ctx, row, role);
  if (seg.length === 5 && seg[2] === 'reports' && seg[4] === 'photo' && method === 'GET') return creqPhoto(env, row, seg[3]);
  if (seg.length === 3 && seg[2] === 'approve' && method === 'POST') {
    return role === 'admin' ? creqApprove(env, row) : apiErr('admin_only', 'Only the admin can approve a course.', 403);
  }
  return apiErr('not_found', 'Not found.', 404);
}

function creqView(r, role, c = null, reports = []) {
  return {
    id: r.id, createdAt: r.created_at, updatedAt: r.updated_at,
    courseName: r.course_name, location: r.location, tees: r.tees, notes: r.notes,
    ...(role === 'admin' ? { requesterName: r.requester_name, requesterId: r.player_id } : {}),
    canCheck: !!r.player_id, wantsReadyEmail: !!r.requester_email || !!r.ready_email_at, readyEmailSentAt: r.ready_email_at,
    status: r.status, duplicateOf: r.duplicate_of, courseId: r.admin_course_id,
    handledAt: r.handled_at, handlerNotes: r.handler_notes,
    course: c && {
      id: c.id, status: c.status, version: c.version, name: JSON.parse(c.card).name, sourceNotes: c.source_notes, updatedAt: c.updated_at,
      checkedAt: isChecked(c) ? c.checked_at : null, ...(role === 'admin' ? { checkedBy: isChecked(c) ? c.checked_name ?? null : null } : {}),
      reports: reports.map(x => ({ id: x.id, createdAt: x.created_at, version: x.version, tee: x.tee, hole: x.hole, note: x.note, hasPhoto: !!x.has_photo })),
    },
  };
}
const REPORT_COLUMNS = 'id, course_id, version, created_at, tee, hole, note, photo IS NOT NULL AS has_photo';

/** One request with its full card, and the card before it for comparison. */
async function creqOne(env, id, role) {
  const row = await requestById(env, id);
  const c = await env.DB.prepare('SELECT c.*, p.display_name AS checked_name FROM request_courses c LEFT JOIN players p ON p.id = c.checked_by WHERE c.request_id = ?').bind(id).first();
  if (!c) return apiOk({ request: creqView(row, role) });
  const reports = (await env.DB.prepare(`SELECT ${REPORT_COLUMNS} FROM course_reports WHERE course_id = ? AND resolved_at IS NULL ORDER BY created_at`).bind(c.id).all()).results;
  const before = await env.DB.prepare('SELECT version, card FROM course_versions WHERE course_id = ? AND version < ? ORDER BY version DESC LIMIT 1').bind(c.id, c.version).first();
  const view = creqView(row, role, c, reports);
  Object.assign(view.course, { card: JSON.parse(c.card), previous: before && { version: before.version, card: JSON.parse(before.card) } });
  return apiOk({ request: view });
}

// ── POST /api/course-requests ────────────────────────────────────
async function creqCreate(request, env, ctx) {
  const ip = await clientKey(request);
  if (!(await rateLimit(env, 'creq:' + ip, 6, 3600)) || !(await rateLimit(env, 'creq_day:' + ip, 15, 86400))) return tooMany();
  const { body, tooLarge } = await readJson(request, 8 * 1024);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  if (!body) return apiErr('invalid_request', 'Something was missing. Please try again.', 422);
  if (body.leaveBlank) return apiOk({ result: 'received' }, 201);   // only a form-filling robot sees this field

  const name = creqText(body.courseName, 100), location = creqText(body.location, 100);
  if (name.length < 2 || !courseKey(name)) return apiErr('invalid_name', 'Please enter the course name.', 422);
  if (location.length < 2) return apiErr('invalid_location', 'Please enter the town, county or postcode.', 422);
  const email = creqText(body.email, 254) ? cleanEmail(body.email) : null;
  if (creqText(body.email, 254) && !email) return apiErr('invalid_email', 'Please check the email address, or leave it blank.', 422);
  // The player, when known: a provisional course is shown only to the people who asked for it.
  const me = (await authenticate(request, env, ctx))?.player?.id ?? null;
  if (me && !(await rateLimit(env, 'creq_player:' + me, 15, 86400))) return tooMany();

  const key = courseKey(name);
  if (body.different !== true) {
    const have = (await allCourses(env, 'course:approved:')).find(c => courseKey(c.name) === key);
    if (have) return apiOk({ result: 'available', course: { id: have.id, name: have.name, location: courseWhere(have) } });
  }
  const open = (await env.DB.prepare(
    `SELECT id, location, status FROM course_requests WHERE match_key = ? AND status IN ${CREQ_OPEN} ORDER BY created_at`
  ).bind(key).all()).results.find(r => samePlace(r.location, location));
  const ts = nowIso();
  if (open) {
    const ready = !!me && ((await courseOfRequest(env, open.id))?.status === 'provisional');
    const mine = me && await env.DB.prepare('SELECT id FROM course_requests WHERE player_id = ?1 AND (id = ?2 OR duplicate_of = ?2)').bind(me, open.id).first();
    if (mine && email) await env.DB.prepare('UPDATE course_requests SET requester_email = ?, updated_at = ? WHERE id = ?').bind(email, ts, mine.id).run();
    if (mine || (!email && !me)) return apiOk({ result: 'requested', ready, willEmail: !!email });
  }
  const id = 'cr_' + genCourseId().slice(2);
  await env.DB.prepare(
    `INSERT INTO course_requests (id, created_at, updated_at, course_name, location, tees, match_key, notes, requester_name,
       requester_email, player_id, status, duplicate_of) VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
  ).bind(id, ts, name, location, creqText(body.tees, 100) || null, key, creqText(body.notes, 500) || null, creqText(body.requesterName, 60) || null,
    email, me, open ? 'duplicate' : 'new', open?.id ?? null).run();

  await later(ctx, Promise.all([
    open ? null : creqAlert(env, `Course requested: ${name}, ${location}`, `A player has asked for a course.\n\nCourse: ${name}\nLocation: ${location}`),
    creqTidy(env),
  ]), 'after insert');
  const ready = !!open && !!me && ((await courseOfRequest(env, open.id))?.status === 'provisional');
  return apiOk({ result: open ? 'requested' : 'received', ready, willEmail: !!email }, 201);
}

const canEmail = env => !!(env.RESEND_API_KEY && env.EMAIL_FROM);

/** Tells the owner of the app. Never blocks or fails what caused it. */
async function creqAlert(env, subject, text) {
  const to = cleanEmail(env.COURSE_ALERT_EMAIL);
  if (!to || !canEmail(env)) return;
  if (!(await rateLimit(env, 'creq_alerts', CREQ_ALERTS_DAY, 86400))) return;
  await sendEmail(env, { to, subject, text: `${text}\n\nSee all requests: ${APP_ORIGIN}/admin#requests\n\nLeaderboard` });
}

/**
 * Tells the people waiting for a course. No text from the request goes in: anyone can type
 * any address into the form. With erase, each address is deleted once its email has gone.
 */
async function creqTell(env, requestId, { subject, text, playersOnly = false, erase = false }) {
  const { results } = await env.DB.prepare(
    `SELECT id, requester_email FROM course_requests WHERE requester_email IS NOT NULL AND (id = ?1 OR duplicate_of = ?1)
       ${playersOnly ? 'AND player_id IS NOT NULL' : ''}`
  ).bind(requestId).all();
  const done = new Set();
  for (const r of results) {
    if (!done.has(r.requester_email)) {
      if (!canEmail(env) || !(await rateLimit(env, 'creq_ready', CREQ_READY_DAY, 86400))) break;
      const res = await sendEmail(env, { to: r.requester_email, subject,
        text: `Hello,\n\n${text}\n\n${APP_ORIGIN}\n\n${erase ? 'We have now deleted your email address from this request.' : 'We keep your email address only until this course is finished.'}\n\nLeaderboard` });
      if (!res.ok) continue;
      done.add(r.requester_email);
    }
    if (erase) await env.DB.prepare('UPDATE course_requests SET requester_email = NULL, ready_email_at = ?1 WHERE id = ?2').bind(nowIso(), r.id).run();
  }
  return { sent: done.size, notSent: results.filter(r => !done.has(r.requester_email)).length };
}

/** A year after a request was closed, or made if nothing came of it, everything about the person goes. */
async function creqTidy(env) {
  const before = new Date(Date.now() - CREQ_KEEP_MS).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE course_requests SET player_id = NULL, requester_name = NULL, requester_email = NULL, notes = NULL
        WHERE status NOT IN ('provisional', 'awaiting-validation') AND COALESCE(handled_at, created_at) < ?
          AND NOT EXISTS (SELECT 1 FROM request_courses c WHERE c.request_id = duplicate_of AND c.status = 'provisional')
          AND (player_id IS NOT NULL OR requester_name IS NOT NULL OR requester_email IS NOT NULL OR notes IS NOT NULL)`).bind(before),
    env.DB.prepare('DELETE FROM course_reports WHERE resolved_at < ?').bind(before),
    env.DB.prepare(`UPDATE request_courses SET checked_by = NULL WHERE status <> 'provisional' AND updated_at < ? AND checked_by IS NOT NULL`).bind(before),
  ]);
}

/** Courses nobody has validated for 90 days: one reminder, again every 90 days. Nothing is ever deleted for this. */
async function creqNudge(env) {
  const before = new Date(Date.now() - CREQ_NUDGE_MS).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, card, created_at FROM request_courses WHERE status = 'provisional' AND created_at < ?1 AND COALESCE(nudged_at, '') < ?1 LIMIT 20`).bind(before).all();
  if (!results.length || !cleanEmail(env.COURSE_ALERT_EMAIL) || !canEmail(env)) return;
  await env.DB.batch(results.map(c => env.DB.prepare('UPDATE request_courses SET nudged_at = ? WHERE id = ?').bind(nowIso(), c.id)));
  await creqAlert(env, `Still waiting for you: ${results.length} provisional ${results.length === 1 ? 'course' : 'courses'}`,
    `These courses have been provisional for more than 90 days:\n\n${results.map(c => `${JSON.parse(c.card).name}, since ${c.created_at.slice(0, 10)}`).join('\n')}\n\nPlayers can still use them. Please approve or correct them.`);
}

// ── GET /api/course-requests?status=new,researching ──────────────
// Public, for a watcher to poll every minute: how many requests the assistant has something to do on, and which
// moved last. That is a new or half-finished request, and a reported problem makes a request 'researching' again. Nothing about the course or player.
async function creqOpenCount(request, env) {
  if (!(await rateLimit(env, 'creq_count:' + (await clientKey(request)), 240, 3600))) return tooMany();
  const { results } = await env.DB.prepare(
    `SELECT r.id FROM course_requests r WHERE r.status IN ('new', 'researching') ORDER BY COALESCE((SELECT MAX(x.created_at)
       FROM course_reports x JOIN request_courses c ON c.id = x.course_id WHERE c.request_id = r.id AND x.resolved_at IS NULL), r.created_at) DESC`).all();
  return new Response(JSON.stringify({ open: results.length, latest_id: results[0]?.id ?? null }),
    { headers: { ...API_HEADERS, 'Cache-Control': 'public, max-age=30' } });
}

async function creqList(env, ctx, url, role) {
  const asked = (url.searchParams.get('status') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (asked.some(s => !CREQ_STATUSES.includes(s))) return apiErr('invalid_status', `status must be one of: ${CREQ_STATUSES.join(', ')}.`, 422);
  const where = asked.length ? `WHERE status IN (${asked.map(() => '?').join(', ')})` : '';
  const { results } = await env.DB.prepare(`SELECT * FROM course_requests ${where} ORDER BY created_at DESC LIMIT 200`).bind(...asked).all();
  const courses = (await env.DB.prepare(
    `SELECT c.*, p.display_name AS checked_name FROM request_courses c LEFT JOIN players p ON p.id = c.checked_by
      WHERE c.request_id IN (SELECT id FROM course_requests ${where} ORDER BY created_at DESC LIMIT 200)`).bind(...asked).all()).results;
  const reports = (await env.DB.prepare(
    `SELECT ${REPORT_COLUMNS} FROM course_reports WHERE resolved_at IS NULL ORDER BY created_at`).all()).results;
  const byRequest = new Map(courses.map(c => [c.request_id, c]));
  await later(ctx, creqTidy(env).then(() => creqNudge(env)), 'housekeeping');
  return apiOk({ requests: results.map(r => {
    const c = byRequest.get(r.id) ?? null;
    return creqView(r, role, c, c ? reports.filter(x => x.course_id === c.id) : []);
  }) });
}

// ── PATCH /api/course-requests/:id ───────────────────────────────
// { status?, handlerNotes? } or { duplicateOf } (another request asks for the same course) from either
// role. { courseId } (a library course already answers this) needs the admin.
// Once there is a provisional course, only the admin can close the request.
async function creqUpdate(request, env, ctx, row, role) {
  const { body } = await readJson(request);
  if (!body) return apiErr('invalid_request', 'Send a JSON object.', 422);
  const notes = body.handlerNotes === undefined ? row.handler_notes : creqText(body.handlerNotes, 1000) || null;
  const status = body.status ?? row.status, ts = nowIso();
  if (!CREQ_STATUSES.includes(status)) return apiErr('invalid_status', `status must be one of: ${CREQ_STATUSES.join(', ')}.`, 422);
  const course = await courseOfRequest(env, row.id);

  // Saving a card already links its course, so repeating the link changes nothing
  if (body.courseId !== undefined && course?.status === 'provisional' && body.courseId === course.id) delete body.courseId;
  if (body.courseId !== undefined || body.duplicateOf !== undefined) {
    if (role !== 'admin' && (body.courseId !== undefined || course)) return apiErr('admin_only', 'Only the admin can do this.', 403);
    if (row.status === 'approved') return apiErr('already_approved', 'This course is already in the library.', 409);
  }
  if (body.courseId !== undefined) {
    const id = String(body.courseId), approved = await env.COURSE_LIBRARY.get('course:approved:' + id, { type: 'json' });
    if (!approved) return apiErr('course_not_found', 'No such course in the library.', 404);
    await env.DB.batch([
      env.DB.prepare(`UPDATE course_requests SET status = 'approved', admin_course_id = ?1, handler_notes = ?2, handled_at = ?3, updated_at = ?3 WHERE id = ?4`).bind(id, notes, ts, row.id),
      ...creqCloseCourse(env, course, 'merged', ts, id),
    ]);
    await creqReady(env, row.id, approved.name);
    return creqOne(env, row.id, role);
  }
  if (body.duplicateOf !== undefined) {
    const main = await requestById(env, String(body.duplicateOf));
    if (!main || main.id === row.id || main.status === 'duplicate') return apiErr('request_not_found', 'No such request to join.', 404);
    const kept = await courseOfRequest(env, main.id);
    await env.DB.batch([
      // Everyone waiting on this one now waits on the other, and keeps their email
      env.DB.prepare(`UPDATE course_requests SET status = 'duplicate', duplicate_of = ?1, handler_notes = ?2, handled_at = ?3, updated_at = ?3 WHERE id = ?4`).bind(main.id, notes, ts, row.id),
      env.DB.prepare('UPDATE course_requests SET duplicate_of = ?1 WHERE duplicate_of = ?2').bind(main.id, row.id),
      ...creqCloseCourse(env, course, kept ? 'merged' : 'rejected', ts, kept?.replaced_by ?? kept?.id ?? null),
    ]);
    if (main.status === 'approved' && kept) await creqReady(env, main.id, JSON.parse(kept.card).name);
    return creqOne(env, row.id, role);
  }

  if (status !== row.status) {
    if (status === 'approved' && role === 'admin') return creqApprove(env, row);
    // Either role may say a saved card is ready for the admin, or put it back
    const saved = ['provisional', 'awaiting-validation'], move = saved.includes(status) && course?.status === 'provisional' && ['researching', ...saved].includes(row.status);
    if (!move && [...saved, 'approved'].includes(status)) return apiErr('use_course_routes', 'This status is set by saving, checking or approving a course.', 409);
    if (row.status === 'approved') return apiErr('already_approved', 'This course is already in the library.', 409);
    if (!move && role !== 'admin' && course?.status === 'provisional') return apiErr('admin_only', 'This request has a provisional course. Leave a note for the admin instead.', 403);
  }
  if (status === 'duplicate' && row.status !== 'duplicate') return apiErr('which_request', 'Send duplicateOf, the id of the request it repeats.', 422);
  const closed = status === 'rejected', reopened = status !== row.status && ['new', 'researching'].includes(status);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE course_requests SET status = ?1, handler_notes = ?2, updated_at = ?3,
              handled_at = CASE WHEN ?4 THEN COALESCE(handled_at, ?3) WHEN ?5 THEN NULL ELSE handled_at END,
              duplicate_of = CASE WHEN ?5 THEN NULL ELSE duplicate_of END,
              requester_email = CASE WHEN ?4 THEN NULL ELSE requester_email END WHERE id = ?6`
    ).bind(status, notes, ts, closed ? 1 : 0, reopened ? 1 : 0, row.id),
    // Nobody waiting on a closed request will be emailed, so their addresses go too.
    ...(closed ? [env.DB.prepare('UPDATE course_requests SET requester_email = NULL, handled_at = COALESCE(handled_at, ?1) WHERE duplicate_of = ?2').bind(ts, row.id),
      ...creqCloseCourse(env, course, 'rejected', ts)] : []),
  ]);
  return creqOne(env, row.id, role);
}

/** Statements that end a provisional course. Reports are answered and photos go. */
const creqCloseCourse = (env, course, status, ts, replacedBy = null) => (course && course.status === 'provisional' ? [
  env.DB.prepare('UPDATE request_courses SET status = ?1, replaced_by = ?2, updated_at = ?3 WHERE id = ?4').bind(status, replacedBy, ts, course.id),
  env.DB.prepare('UPDATE course_reports SET photo = NULL, resolved_at = COALESCE(resolved_at, ?1) WHERE course_id = ?2').bind(ts, course.id),
] : []);

/** Checks a course card. Returns { course } or { problems: [...] }. */
// Near misses that would otherwise be dropped without a word
const TEE_KEY_SLIPS = { slope: 'slopeRating', sr: 'slopeRating', slope_rating: 'slopeRating', rating: 'courseRating', cr: 'courseRating', course_rating: 'courseRating', strokeIndex: 'si', stroke_index: 'si', yardage: 'yards', yardages: 'yards', colour: 'color' };
function checkCourse(input) {
  const problems = [], text = (v, max) => creqText(v, max).replace(/[<>]/g, '');
  const name = text(input?.name, 100);
  if (!name) problems.push('name is missing');
  const list = Array.isArray(input?.tees) ? input.tees : [];
  if (!list.length || list.length > 16) problems.push('tees must list 1 to 16 tees');
  const position = coursePosition(input, problems);
  const seen = new Set();
  const holes = list[0]?.par?.length;
  const tees = list.slice(0, 16).map((t, i) => {
    const tee = text(t?.name, 40), at = `tee ${i + 1}${tee ? ` (${tee})` : ''}`;
    if (!tee) problems.push(`${at}: name is missing`);
    else if (seen.has(tee.toLowerCase())) problems.push(`${at}: another tee has the same name`);
    seen.add(tee.toLowerCase());
    for (const [k, right] of Object.entries(TEE_KEY_SLIPS)) if (t?.[k] !== undefined && t[right] === undefined) problems.push(`${at}: use ${right}, not ${k}`);
    const whole = (a, lo, hi) => Array.isArray(a) && a.length === holes && a.every(v => Number.isInteger(v) && v >= lo && v <= hi);
    if (holes !== 9 && holes !== 18) problems.push(`${at}: par must have 9 or 18 holes`);
    else {
      if (!whole(t?.par, 3, 6)) problems.push(`${at}: par must be ${holes} whole numbers from 3 to 6`);
      if (!whole(t?.si, 1, 18) || new Set(t.si).size !== holes) problems.push(`${at}: si must be ${holes} different whole numbers from 1 to 18`);
      if (t?.yards != null && !(Array.isArray(t.yards) && t.yards.length === holes && t.yards.every(v => v === null || (Number.isInteger(v) && v >= 40 && v <= 750)))) {
        problems.push(`${at}: yards must be ${holes} whole numbers from 40 to 750, or null`);
      }
    }
    const num = (v, lo, hi, label) => {
      if (v === null || v === undefined) return null;
      if (typeof v !== 'number' || !(v >= lo && v <= hi)) problems.push(`${at}: ${label} must be a number from ${lo} to ${hi}, or null`);
      return v;
    };
    const first = tee.toLowerCase().split(/[\s(/-]/)[0];
    const color = teeColour(t?.color) ?? (TEE_COLOURS.includes(first) ? first : null);
    return {
      name: tee, color, ...(['male', 'female'].includes(t?.gender) ? { gender: t.gender } : {}),
      par: t?.par, si: t?.si, yards: t?.yards ?? Array(holes === 9 ? 9 : 18).fill(null),
      // A 9-hole card is often rated over 18 holes or over 9, so both ranges pass
      courseRating: num(t?.courseRating, holes === 9 ? 25 : 50, 90, 'courseRating'), slopeRating: num(t?.slopeRating, 55, 155, 'slopeRating'),
    };
  });
  if (problems.length) return { problems };
  return { course: { name, location: text(input.location, 100) || null, town: text(input.town, 60) || null, country: text(input.country, 60) || null, ...position, ...LOGO(input), tees } };
}

const saveVersion = (env, id, version, by, card, notes = null) => env.DB.prepare(
  'INSERT OR REPLACE INTO course_versions (course_id, version, saved_at, saved_by, card, source_notes) VALUES (?, ?, ?, ?, ?, ?)'
).bind(id, version, nowIso(), by, typeof card === 'string' ? card : JSON.stringify(card), notes);

// ── POST /api/course-requests/:id/course — { course, sourceNotes?, handlerNotes? } ──
// Saves the provisional card. Sending it again is a correction: a new version, to be checked afresh.
async function creqSaveCourse(request, env, ctx, row, role) {
  if (['approved', 'rejected', 'duplicate'].includes(row.status)) return apiErr('request_closed', `This request is ${row.status}.`, 409);
  const { body, tooLarge } = await readJson(request, 64 * 1024);
  if (tooLarge) return apiErr('payload_too_large', 'Request too large.', 413);
  const { course, problems } = checkCourse(body?.course);
  if (problems) return apiErr('invalid_course', 'The course card has mistakes.', 422, { problems });

  const old = await courseOfRequest(env, row.id), ts = nowIso();
  // A corrected card without a position keeps the one we have. Only an admin can take it off, by clearing both boxes
  if (old && !('latitude' in course) && !(role === 'admin' && body.course.latitude === null)) Object.assign(course, POSITION(JSON.parse(old.card)));
  if (old && body.course.logo === undefined) Object.assign(course, LOGO(JSON.parse(old.card)));
  const card = JSON.stringify(course);
  const id = old?.id ?? genCourseId(), version = (old?.version ?? 0) + 1;
  const source = body.sourceNotes === undefined ? old?.source_notes ?? null : creqText(body.sourceNotes, 1000) || null;
  const reported = old && !!(await env.DB.prepare('SELECT 1 FROM course_reports WHERE course_id = ? AND resolved_at IS NULL LIMIT 1').bind(id).first());
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO request_courses (id, request_id, status, version, card, source_notes, created_at, updated_at) VALUES (?1, ?2, 'provisional', ?3, ?4, ?5, ?6, ?6)
       ON CONFLICT(request_id) DO UPDATE SET status = 'provisional', version = ?3, card = ?4, source_notes = ?5, updated_at = ?6,
         checked_by = NULL, checked_at = NULL, checked_version = NULL, replaced_by = NULL`
    ).bind(id, row.id, version, card, source, ts),
    saveVersion(env, id, version, role === 'admin' ? 'admin' : 'assistant', card, source),
    env.DB.prepare('UPDATE course_reports SET resolved_at = ?1, photo = NULL WHERE course_id = ?2 AND resolved_at IS NULL').bind(ts, id),
    env.DB.prepare(`UPDATE course_requests SET status = 'provisional', admin_course_id = ?1, handler_notes = ?2, handled_at = NULL, updated_at = ?3 WHERE id = ?4`)
      .bind(id, body.handlerNotes === undefined ? row.handler_notes : creqText(body.handlerNotes, 1000) || null, ts, row.id),
  ]);

  const corrected = old && (reported || role === 'admin');
  const check = 'Open Profile in Leaderboard, tap "My courses" and check it against your scorecard. You can play it straight away. Only you, and players in games you set up on it, can see it until we have validated it.';
  await later(ctx, Promise.all([
    role === 'admin' ? null : creqAlert(env, `Ready for you to validate: ${course.name}`,
      `${old ? 'A corrected card' : 'A provisional card'} is ready for ${course.name}, ${courseWhere(course) || row.location}. It stays private to the player who asked until you approve it.`),
    !old ? creqTell(env, row.id, { subject: `${course.name} is ready for you to check`, text: `The course you asked for is ready: ${course.name}.\n\n${check}`, playersOnly: true })
      : corrected ? creqTell(env, row.id, { subject: `${course.name} has been corrected`, text: `We have corrected the card for ${course.name}. Rounds you have already started or finished keep the card they were played on.\n\n${check}`, playersOnly: true }) : null,
  ]), 'after card');
  const similar = (await allCourses(env, 'course:approved:')).filter(c => courseKey(c.name) === courseKey(course.name));
  return apiOk({ courseId: id, version, status: 'provisional', similarInLibrary: similar.map(c => ({ id: c.id, name: c.name, location: courseWhere(c) })) }, 201);
}

// ── POST /api/course-requests/:id/approve ────────────────────────
// Admin only. Also safe to call again: it only sends "ready" emails that have not gone yet.
async function creqApprove(env, row) {
  const c = await courseOfRequest(env, row.id);
  if (row.status !== 'approved') {
    if (c?.status !== 'provisional' || ['rejected', 'duplicate'].includes(row.status)) return apiErr('no_course', 'Add a course to this request first.', 409);
    const ts = nowIso();
    const approved = { id: c.id, ...JSON.parse(c.card), status: 'approved', submittedAt: c.created_at, approvedAt: ts, version: c.version, sourceNotes: c.source_notes };
    await env.COURSE_LIBRARY.put('course:approved:' + c.id, JSON.stringify(approved));
    await catalogueChanged(env, c.id, approved);
    await env.DB.batch([
      env.DB.prepare(`UPDATE course_requests SET status = 'approved', handled_at = ?1, updated_at = ?1 WHERE id = ?2`).bind(ts, row.id),
      ...creqCloseCourse(env, c, 'approved', ts),
    ]);
  }
  const name = c && c.status !== 'merged' ? JSON.parse(c.card).name : (await env.COURSE_LIBRARY.get('course:approved:' + row.admin_course_id, { type: 'json' }))?.name;
  return apiOk({ courseId: row.admin_course_id, status: 'approved', readyEmails: await creqReady(env, row.id, name ?? row.course_name) });
}
const creqReady = (env, id, name) => creqTell(env, id, { erase: true, subject: `${name} is ready in Leaderboard`,
  text: `The course you asked for has been validated and is now in the course list for everyone: ${name}.\n\nOpen Leaderboard and it will be there when you choose a course.` });

async function creqPhoto(env, row, reportId) {
  const c = await courseOfRequest(env, row.id);
  const r = c && await env.DB.prepare('SELECT photo FROM course_reports WHERE id = ? AND course_id = ?').bind(reportId, c.id).first();
  const m = r?.photo?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return apiErr('not_found', 'No photo.', 404);
  return new Response(Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0)), { headers: { ...API_HEADERS, 'Content-Type': m[1], 'Content-Security-Policy': "default-src 'none'" } });
}

// ================================================================
// A PLAYER'S PROVISIONAL COURSES — /api/my-courses (Bearer token)
// ================================================================
const MINE = 'FROM request_courses c JOIN course_requests r ON c.request_id = COALESCE(r.duplicate_of, r.id) WHERE r.player_id = ?1';

async function handleMyCourses(request, env, ctx, seg, method, auth) {
  const me = auth.player.id;
  if (seg.length === 1 && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT c.*, (SELECT COUNT(*) FROM course_reports x WHERE x.course_id = c.id AND x.player_id = ?1 AND x.resolved_at IS NULL) AS my_reports ${MINE} ORDER BY c.created_at`).bind(me).all();
    return apiOk({ courses: results.map(c => ({
      id: c.id, status: c.status === 'provisional' && isChecked(c) ? 'awaiting-validation' : c.status, version: c.version,
      checked: isChecked(c), reported: c.my_reports > 0, replacedBy: c.replaced_by, ...(c.status === 'provisional' ? { course: JSON.parse(c.card) } : {}),
    })) });
  }
  if (seg.length !== 3 || method !== 'POST' || !['check', 'report'].includes(seg[2])) return apiErr('not_found', 'Not found.', 404);
  // Someone else's course and one that doesn't exist give the same answer
  const c = await env.DB.prepare(`SELECT c.* ${MINE} AND c.id = ?2 LIMIT 1`).bind(me, seg[1]).first();
  if (!c) return apiErr('not_found', 'This course is not one you asked for.', 404);
  if (c.status !== 'provisional') return apiErr('course_closed', 'This course has already been dealt with.', 409);
  if (!(await rateLimit(env, 'creq_check:' + me, 30, 3600))) return tooMany();
  const { body, tooLarge } = await readJson(request, CREQ_PHOTO_MAX + 8 * 1024);
  if (tooLarge) return apiErr('payload_too_large', 'That photo is too large.', 413);
  if (!body) return apiErr('invalid_request', 'Something was missing. Please try again.', 422);
  if (body.version !== c.version) return apiErr('course_changed', 'This card has been corrected since you opened it. Please look again.', 409);
  const ts = nowIso(), card = JSON.parse(c.card);

  if (seg[2] === 'check') {
    const first = !isChecked(c);
    await env.DB.batch([
      env.DB.prepare('UPDATE request_courses SET checked_by = ?1, checked_at = ?2, checked_version = version WHERE id = ?3 AND version = ?4').bind(me, ts, c.id, c.version),
      env.DB.prepare('UPDATE course_reports SET resolved_at = ?1, photo = NULL WHERE course_id = ?2 AND player_id = ?3 AND resolved_at IS NULL').bind(ts, c.id, me),
      env.DB.prepare(`UPDATE course_requests SET status = 'awaiting-validation', updated_at = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM course_reports WHERE course_id = ?3 AND resolved_at IS NULL)`).bind(ts, c.request_id, c.id),
    ]);
    if (first) await later(ctx, creqAlert(env, `Checked by a player: ${card.name}`, `A player has checked the card for ${card.name} and says it looks right. It is ready for you to approve.`), 'after check');
    return apiOk({ checked: true });
  }

  const note = creqText(body.note, 500);
  const tee = card.tees.some(t => t.name === body.tee) ? body.tee : null;
  const hole = Number.isInteger(body.hole) && body.hole >= 1 && body.hole <= card.tees[0].par.length ? body.hole : null;
  const photo = body.photo == null ? null : /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.photo) ? body.photo : undefined;
  if (photo === undefined) return apiErr('invalid_photo', 'That photo could not be read. Please try another.', 422);
  if (note.length < 2 && !photo) return apiErr('invalid_note', 'Please say what is wrong, or add a photo of the card.', 422);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM course_reports WHERE course_id = ? AND resolved_at IS NULL').bind(c.id).first();
  if (count.n >= CREQ_REPORTS) return apiErr('rate_limited', 'We already have several reports for this course and are looking at them.', 429);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO course_reports (id, course_id, version, player_id, created_at, tee, hole, note, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('cp_' + genCourseId().slice(2), c.id, c.version, me, ts, tee, hole, note || 'See photo', photo),
    env.DB.prepare('UPDATE request_courses SET checked_by = NULL, checked_at = NULL, checked_version = NULL WHERE id = ?').bind(c.id),
    env.DB.prepare(`UPDATE course_requests SET status = 'researching', updated_at = ? WHERE id = ?`).bind(ts, c.request_id),
  ]);
  await later(ctx, creqAlert(env, `Problem reported: ${card.name}`,
    `A player says something is wrong with the provisional card for ${card.name}.\n\nTee: ${tee ?? 'not given'}\nHole: ${hole ?? 'not given'}\nWhat they said: ${note || 'See photo'}${photo ? '\nThey added a photo of the card.' : ''}`), 'after report');
  return apiOk({ reported: true }, 201);
}

// ================================================================
// THE LIBRARY, AS PHONES FETCH IT — GET /courses/catalogue?rev=
// One stored record, so a phone checking for changes costs one read. KV can take a minute to
// show a new key in a listing, so a change is written straight in, and rebuilt from the
// listing the next time someone asks after two minutes.
// ================================================================
const CATALOGUE = 'catalogue';
/** What anyone may see. How a course was researched stays with the admin. */
const publicCourse = ({ sourceNotes, requestId, editOf, ...c }) => c;

async function saveCatalogue(env, courses, recheckAt) {
  const list = courses.map(publicCourse).sort((a, b) => (a.id < b.id ? -1 : 1));
  const cat = { rev: (await sha256Hex(JSON.stringify(list))).slice(0, 16), recheckAt, courses: list };
  await env.COURSE_LIBRARY.put(CATALOGUE, JSON.stringify(cat));
  return cat;
}

/** A library course was added or changed, or removed when course is null. */
async function catalogueChanged(env, id, course) {
  await libraryChanged(env);
  await caCourseSaved(env, id, course);
  try {
    const now = await env.COURSE_LIBRARY.get(CATALOGUE, { type: 'json' });
    const rest = (now?.courses ?? await allCourses(env, 'course:approved:')).filter(c => c.id !== id);
    await saveCatalogue(env, course ? [...rest, course] : rest, Date.now() + 120e3);
  } catch (e) { console.error('[catalogue]', e && e.message); }
}

async function handleCatalogue(env, url) {
  if (!env.COURSE_LIBRARY) return err('KV not configured', 503);
  let cat = await env.COURSE_LIBRARY.get(CATALOGUE, { type: 'json' });
  if (!cat || (cat.recheckAt && Date.now() > cat.recheckAt)) {
    const courses = await allCourses(env, 'course:approved:');
    cat = await saveCatalogue(env, courses, null).catch(() => cat ?? { rev: null, courses: courses.map(publicCourse) });
  }
  return json(cat.rev && url.searchParams.get('rev') === cat.rev ? { rev: cat.rev, unchanged: true } : { rev: cat.rev, courses: cat.courses });
}

/** Keeps the card a library course had before a change, when there is a database to keep it in. */
async function keepVersions(env, before, after) {
  if (!env.DB) return;
  const card = ({ name, location, town, country, tees }) => ({ name, location, town, country, tees });
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO course_versions (course_id, version, saved_at, saved_by, card) VALUES (?, ?, ?, ?, ?)').bind(before.id, before.version ?? 1, nowIso(), 'admin', JSON.stringify(card(before))),
      saveVersion(env, after.id, after.version, 'admin', card(after)),
    ]);
  } catch (e) { console.error('[course-versions]', e && e.message); }
}

// ================================================================
// COURSE ADMIN: SIGN-IN, ASSISTANT ACCESS AND THE AUDIT LIST
// (schema in cloudflare/migrations/0006_admin_login.sql)
//
// The admin pages call /admin-api/* on their own address, and Vercel passes
// it on to this Worker (vercel.json), so the session can live in a cookie
// that page scripts cannot read.
//
// An admin signs in with email, password and an emailed code, for 24 hours.
// An assistant signs in with a token an admin made, with fewer rights.
// ADMIN_ROUTES is the whole list of what a session can do, and who may do it.
//
// Secret ADMIN_EMAIL: where the one-time link that makes the first account
// is sent. It does nothing once an account exists.
// Passwords are PBKDF2 (Workers allow at most 100,000 rounds) over an HMAC
// keyed with EMAIL_HASH_KEY, so a copy of the database alone can't be guessed at.
// ================================================================

const ADMIN_COOKIE      = '__Host-lb_admin';
const ADMIN_SESSION_MS  = 24 * 3600 * 1000;
const ADMIN_LINK_MS     = 30 * 60 * 1000;
const ADMIN_CODE_MS     = 10 * 60 * 1000;
const ADMIN_LOGIN_MS    = 30 * 60 * 1000;   // how long one password entry can ask for fresh codes
const ADMIN_TRIES       = 5;                // wrong codes per sign-in, and failures before a lock
const ADMIN_RESENDS     = 5;
const ADMIN_LOCK_SECS   = 15 * 60;
const ADMIN_KEEP_MS     = 365 * 24 * 3600 * 1000;
const PBKDF2_ROUNDS     = 100000;
const ADMIN_PASSWORD_MIN = 12;

const adminBadLogin = () => apiErr('not_recognised', 'Email, password or code not recognised.', 401);
const adminLocked   = () => apiErr('locked', 'Too many attempts. Please try again in 15 minutes.', 429);
const inMs = ms => new Date(Date.now() + ms).toISOString();
const adminReady = env => emailConfigured(env);

/** The visitor's address. Vercel overwrites x-vercel-forwarded-for, but someone calling the Worker directly can invent it. */
const adminIp = request => (request.headers.get('X-Vercel-Forwarded-For') || request.headers.get('CF-Connecting-IP') || 'unknown').split(',')[0].trim().slice(0, 45);

async function adminHmac(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.EMAIL_HASH_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('lb-admin:' + text)));
}
function sameText(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}
async function hashPassword(env, password, salt = newDeviceToken(), rounds = PBKDF2_ROUNDS) {
  const key = await crypto.subtle.importKey('raw', await adminHmac(env, 'password:' + password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: rounds }, key, 256);
  return `pbkdf2-sha256$${rounds}$${salt}$${base64url(new Uint8Array(bits))}`;
}
/** Takes as long for an unknown account (no stored hash) as for a real one. */
async function checkPassword(env, password, stored) {
  const [, rounds, salt] = (stored ?? `x$${PBKDF2_ROUNDS}$no-such-account`).split('$');
  return sameText(await hashPassword(env, password, salt, Number(rounds)), stored ?? '') && !!stored;
}
const goodPassword = p => typeof p === 'string' && p.length >= ADMIN_PASSWORD_MIN && p.length <= 200;
const weakPassword = () => apiErr('weak_password', `Use a password of at least ${ADMIN_PASSWORD_MIN} characters.`, 422);

function newAdminCode() {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= 4294000000);
  return String(n[0] % 1000000).padStart(6, '0');
}
const adminCodeHash = async (env, loginId, code) => base64url(await adminHmac(env, `code:${loginId}:${code}`));

/** Counts a try before it is checked. Returns the count: over the limit means refused, until 15 minutes after the last one allowed. */
async function adminTry(env, key, limit = ADMIN_TRIES) {
  const t = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count        = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start > ?3 AND rate_limits.count >= ?4 THEN rate_limits.window_start ELSE ?2 END
     RETURNING count`
  ).bind(key, t, t - ADMIN_LOCK_SECS, limit).first();
  return row.count;
}
const adminForgive = (env, ...keys) => env.DB.batch(keys.map(k => env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(k)));

const auditInsert = (env, request, { kind, who = null, action, target = null, result = null }) => {
  const id = crypto.randomUUID();
  return { id, stmt: env.DB.prepare('INSERT INTO admin_audit (id, at, kind, who, action, target, result, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, nowIso(), kind, who, action, target && creqText(target, 160), result, adminIp(request)) };
};
const audit = async (env, request, entry) => { const { id, stmt } = auditInsert(env, request, entry); await stmt.run(); return id; };
const auditSignin = (env, request, action, who = null, result = null) => audit(env, request, { kind: 'signin', who, action, result });

/** One failure allowance for the address the person came from, and a wider one for the connection itself. */
async function adminIpTry(env, request) {
  const ip = adminIp(request), via = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = 'adm_ip:' + (await sha256Hex('lb-rl:' + ip)).slice(0, 32);
  const n = await adminTry(env, key);
  const wide = via === ip ? 0 : await adminTry(env, 'adm_via:' + (await sha256Hex('lb-rl:' + via)).slice(0, 32), 60);
  if (n === ADMIN_TRIES + 1) await auditSignin(env, request, 'Locked for 15 minutes: too many tries from this address');
  return { key, ok: n <= ADMIN_TRIES && wide <= 60 };
}

const adminCookie = (value, secs) => `${ADMIN_COOKIE}=${value}; Path=/; Max-Age=${secs}; HttpOnly; Secure; SameSite=Lax`;
function withCookie(res, value, secs) { res.headers.append('Set-Cookie', adminCookie(value, secs)); return res; }
const adminCookieValue = request => (request.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(ADMIN_COOKIE + '='))?.slice(ADMIN_COOKIE.length + 1) ?? '';

async function adminSession(request, env) {
  const token = adminCookieValue(request);
  if (!/^[A-Za-z0-9_\-]{43}$/.test(token)) return null;
  const s = await env.DB.prepare(
    `SELECT s.id, s.account_id, s.expires_at, s.token_id, a.email, t.label FROM admin_sessions s
       JOIN admin_accounts a ON a.id = s.account_id LEFT JOIN assistant_tokens t ON t.id = s.token_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND (s.token_id IS NULL OR t.revoked_at IS NULL)`
  ).bind(await sha256Hex(token), nowIso()).first();
  return s && { ...s, role: s.token_id ? 'assistant' : 'admin', who: s.token_id ? s.label : s.email };
}
const sessionView = s => ({ role: s.role, name: s.who, expiresAt: s.expires_at });

async function startAdminSession(env, accountId, tokenId = null) {
  const token = newDeviceToken(), expires = inMs(ADMIN_SESSION_MS);
  await env.DB.prepare('INSERT INTO admin_sessions (id, token_hash, account_id, token_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), await sha256Hex(token), accountId, tokenId, nowIso(), expires).run();
  return { token, expires };
}
const endSessions = (env, accountId, exceptId = '') =>
  env.DB.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL AND id <> ?').bind(nowIso(), accountId, exceptId);

/** Old rows go: sign-ins and sessions after a day or so, the audit list after a year. */
const adminTidy = env => env.DB.batch([
  env.DB.prepare('DELETE FROM admin_logins WHERE expires_at < ?').bind(inMs(-ADMIN_SESSION_MS)),
  env.DB.prepare('DELETE FROM admin_links WHERE expires_at < ?').bind(inMs(-ADMIN_SESSION_MS)),
  env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(inMs(-ADMIN_SESSION_MS)),
  env.DB.prepare('DELETE FROM admin_audit WHERE at < ?').bind(inMs(-ADMIN_KEEP_MS)),
]);

async function handleAdminApi(request, env, ctx, url, path, method) {
  if (!env.DB || !adminReady(env)) return apiErr('not_configured', 'Admin sign-in needs the database and email settings on the server.', 503);
  // Another site can make a browser send a form here, but never with this header
  if (method !== 'GET' && request.headers.get('X-Admin-Request') !== '1') return apiErr('bad_request', 'This request did not come from the admin page.', 403);
  const seg = path.split('/').filter(Boolean).slice(1);
  try {
    if (seg[0] === 'auth') return await handleAdminAuth(request, env, ctx, seg.slice(1).join('/'), method);
    return await adminDispatch(request, env, ctx, url, '/' + seg.join('/'), method);
  } catch (e) {
    if (/no such table: (admin|assistant)_/.test(e?.message ?? '')) return apiErr('no_tables', 'The admin tables have not been added to the database yet.', 503);
    throw e;
  }
}

// ── /admin-api/auth/* ────────────────────────────────────────────
async function handleAdminAuth(request, env, ctx, route, method) {
  if (method === 'GET' && route === 'state') {
    const s = await adminSession(request, env);
    if (s) return apiOk({ session: sessionView(s) });
    const any = await env.DB.prepare('SELECT 1 FROM admin_accounts LIMIT 1').first();
    return apiOk({ session: null, setupNeeded: !any, setupEmail: !any && !!cleanEmail(env.ADMIN_EMAIL) });
  }
  if (method !== 'POST') return apiErr('not_found', 'Not found.', 404);
  const { body } = await readJson(request);
  if (!body) return apiErr('invalid_request', 'Send a JSON object.', 422);
  if (route === 'login')     return adminLogin(request, env, ctx, body);
  if (route === 'resend')    return adminResend(request, env, body);
  if (route === 'code')      return adminCode(request, env, body);
  if (route === 'assistant') return assistantLogin(request, env, body);
  if (route === 'logout')    return adminLogout(request, env);
  if (route === 'forgot')    return adminForgot(request, env, ctx, body);
  if (route === 'setup')     return adminSetup(request, env);
  if (route === 'password')  return adminSetPassword(request, env, body);
  return apiErr('not_found', 'Not found.', 404);
}

const sendAdminCode = (env, to, code) => sendEmail(env, { to, subject: 'Your Leaderboard admin code',
  text: `Your Leaderboard admin code is ${code}. It expires in 10 minutes. If you didn't request this, ignore this email.` });
const codeNotSent = () => apiErr('email_failed', 'The code could not be emailed. Please try again in a few minutes.', 503);

async function adminLogin(request, env, ctx, body) {
  const email = cleanEmail(body.email) ?? '', password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const ip = await adminIpTry(env, request);
  if (!ip.ok) return adminLocked();
  const acctKey = 'adm_acct:' + (await sha256Hex('lb-rl:' + email)).slice(0, 32);
  const tries = await adminTry(env, acctKey);
  if (tries > ADMIN_TRIES) {
    if (tries === ADMIN_TRIES + 1) await auditSignin(env, request, 'Locked for 15 minutes: too many tries on one account');
    return adminLocked();
  }
  const account = email ? await env.DB.prepare('SELECT * FROM admin_accounts WHERE email = ?').bind(email).first() : null;
  if (!(await checkPassword(env, password, account?.password_hash))) {
    await auditSignin(env, request, 'Sign-in failed: wrong email or password');
    return adminBadLogin();
  }
  await adminForgive(env, acctKey, ip.key);
  // Someone with the password still can't fill the inbox, or buy endless guesses at codes
  if (!(await rateLimit(env, 'adm_codes:' + account.id, 10, 3600))) return apiErr('rate_limited', 'Too many sign-ins. Please try again in an hour.', 429);

  const id = crypto.randomUUID(), login = newDeviceToken(), code = newAdminCode(), ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO admin_logins (id, token_hash, account_id, code_hash, code_expires_at, last_sent_at, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)`
  ).bind(id, await sha256Hex(login), account.id, await adminCodeHash(env, id, code), inMs(ADMIN_CODE_MS), ts, inMs(ADMIN_LOGIN_MS)).run();
  const sent = await sendAdminCode(env, account.email, code);
  await auditSignin(env, request, 'Password accepted, code emailed', account.email, sent.ok ? 'ok' : 'email failed');
  await later(ctx, adminTidy(env), 'admin tidy');
  return sent.ok ? apiOk({ login }) : codeNotSent();
}

async function adminResend(request, env, body) {
  const hash = await sha256Hex(String(body.login ?? '')), code = newAdminCode();
  const row = await env.DB.prepare('SELECT l.*, a.email FROM admin_logins l JOIN admin_accounts a ON a.id = l.account_id WHERE l.token_hash = ?').bind(hash).first();
  if (!row || row.used_at || row.attempts >= ADMIN_TRIES || row.expires_at <= nowIso()) return apiErr('start_again', 'Please enter your email and password again.', 410);
  if (row.sends > ADMIN_RESENDS) return apiErr('rate_limited', 'No more codes can be sent for this sign-in. Please enter your email and password again.', 429);
  // The time and count are checked again as they change, so two quick presses send one code
  const won = await env.DB.prepare(
    `UPDATE admin_logins SET code_hash = ?1, code_expires_at = ?2, sends = sends + 1, last_sent_at = ?3
      WHERE id = ?4 AND sends = ?5 AND last_sent_at <= ?6 AND used_at IS NULL RETURNING id`
  ).bind(await adminCodeHash(env, row.id, code), inMs(ADMIN_CODE_MS), nowIso(), row.id, row.sends, inMs(-60 * 1000)).first();
  if (!won) return apiErr('rate_limited', 'Please wait a minute before asking for another code.', 429);
  const sent = await sendAdminCode(env, row.email, code);
  await auditSignin(env, request, 'Another code emailed', row.email, sent.ok ? 'ok' : 'email failed');
  return sent.ok ? apiOk({ sent: true, left: ADMIN_RESENDS - row.sends }) : codeNotSent();
}

async function adminCode(request, env, body) {
  const hash = await sha256Hex(String(body.login ?? '')), code = String(body.code ?? '').replace(/\D/g, '').slice(0, 10);
  // The try is counted before the code is looked at, so guesses sent together can't share one
  const row = await env.DB.prepare(
    `UPDATE admin_logins SET attempts = attempts + 1 WHERE token_hash = ? AND attempts < ? AND used_at IS NULL AND expires_at > ?
     RETURNING id, account_id, code_hash, code_expires_at, attempts`).bind(hash, ADMIN_TRIES, nowIso()).first();
  if (!row) return apiErr('start_again', 'Please enter your email and password again.', 410);
  const right = sameText(await adminCodeHash(env, row.id, code), row.code_hash) && row.code_expires_at > nowIso();
  const used = right && await env.DB.prepare('UPDATE admin_logins SET used_at = ? WHERE id = ? AND used_at IS NULL RETURNING id').bind(nowIso(), row.id).first();
  const { email } = await env.DB.prepare('SELECT email FROM admin_accounts WHERE id = ?').bind(row.account_id).first();
  if (!used) {
    const last = row.attempts >= ADMIN_TRIES;
    await auditSignin(env, request, last ? 'Sign-in stopped: five wrong codes' : 'Sign-in failed: wrong or expired code', email);
    return last ? apiErr('start_again', 'Too many wrong codes. Please enter your email and password again.', 410) : adminBadLogin();
  }
  const s = await startAdminSession(env, row.account_id);
  await auditSignin(env, request, 'Signed in', email, 'ok');
  return withCookie(apiOk({ session: { role: 'admin', name: email, expiresAt: s.expires } }), s.token, ADMIN_SESSION_MS / 1000);
}

async function assistantLogin(request, env, body) {
  const ip = await adminIpTry(env, request);
  if (!ip.ok) return adminLocked();
  const t = await env.DB.prepare('SELECT * FROM assistant_tokens WHERE token_hash = ? AND revoked_at IS NULL').bind(await sha256Hex(String(body.token ?? '').trim())).first();
  if (!t) {
    await auditSignin(env, request, 'Sign-in failed: wrong or revoked assistant token');
    return apiErr('not_recognised', 'That token was not recognised.', 401);
  }
  await adminForgive(env, ip.key);
  const s = await startAdminSession(env, t.account_id, t.id);
  await env.DB.prepare('UPDATE assistant_tokens SET last_used_at = ? WHERE id = ?').bind(nowIso(), t.id).run();
  await audit(env, request, { kind: 'assistant', who: t.label, action: 'Signed in', result: 'ok' });
  return withCookie(apiOk({ session: { role: 'assistant', name: t.label, expiresAt: s.expires } }), s.token, ADMIN_SESSION_MS / 1000);
}

async function adminLogout(request, env) {
  const s = await adminSession(request, env);
  if (s) {
    await env.DB.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ?').bind(nowIso(), s.id).run();
    await audit(env, request, { kind: s.role === 'assistant' ? 'assistant' : 'signin', who: s.who, action: 'Signed out', result: 'ok' });
  }
  return withCookie(apiOk({ signedOut: true }), '', 0);
}

async function adminLink(env, purpose, accountId, to) {
  const token = newDeviceToken();
  await env.DB.prepare('INSERT INTO admin_links (id, token_hash, purpose, account_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), await sha256Hex(token), purpose, accountId, nowIso(), inMs(ADMIN_LINK_MS)).run();
  const setup = purpose === 'setup';
  return sendEmail(env, { to, subject: setup ? 'Set up your Leaderboard admin account' : 'Reset your Leaderboard admin password',
    text: `${setup ? 'Choose the password for your Leaderboard admin account' : 'Choose a new password for Leaderboard admin'}:\n\n${APP_ORIGIN}/admin#${purpose}=${token}\n\nThe link works once, for 30 minutes. If you didn't ask for this, ignore this email.\n\nLeaderboard` });
}

/** Always the same answer, straight away, whether or not there is such an account. */
async function adminForgot(request, env, ctx, body) {
  const ip = (await sha256Hex('lb-rl:' + adminIp(request))).slice(0, 32);
  if (!(await rateLimit(env, 'adm_forgot:' + ip, 5, 3600))) return tooMany();
  const email = cleanEmail(body.email);
  await later(ctx, (async () => {
    const account = email && await env.DB.prepare('SELECT id, email FROM admin_accounts WHERE email = ?').bind(email).first();
    if (!account) return auditSignin(env, request, 'Password reset asked for, but not for an admin account');
    if (!(await rateLimit(env, 'adm_forgot_acct:' + account.id, 3, 3600))) return;
    const sent = await adminLink(env, 'reset', account.id, account.email);
    await auditSignin(env, request, 'Password reset link emailed', account.email, sent.ok ? 'ok' : 'email failed');
  })(), 'admin reset');
  return apiOk({ sent: true });
}

/** The first account only. The link always goes to ADMIN_EMAIL, whoever asks. */
async function adminSetup(request, env) {
  const to = cleanEmail(env.ADMIN_EMAIL);
  if (await env.DB.prepare('SELECT 1 FROM admin_accounts LIMIT 1').first()) return apiErr('already_set_up', 'The admin account already exists. Please sign in.', 409);
  if (!to) return apiErr('not_configured', 'Add the secret ADMIN_EMAIL to the Worker first.', 503);
  if (!(await rateLimit(env, 'adm_setup', 5, 3600))) return tooMany();
  const sent = await adminLink(env, 'setup', null, to);
  await auditSignin(env, request, 'Set-up link emailed', null, sent.ok ? 'ok' : 'email failed');
  return sent.ok ? apiOk({ sent: true, hint: emailHint(to) }) : apiErr('email_failed', 'The email could not be sent. Please try again in a few minutes.', 503);
}

/** Finishes a set-up or reset link. */
async function adminSetPassword(request, env, body) {
  if (!goodPassword(body.password)) return weakPassword();
  const ts = nowIso();
  const link = await env.DB.prepare('UPDATE admin_links SET used_at = ?1 WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1 RETURNING purpose, account_id')
    .bind(ts, await sha256Hex(String(body.token ?? ''))).first();
  const dead = () => apiErr('link_expired', 'This link has been used or has expired. Please ask for a new one.', 410);
  if (!link) return dead();
  const hash = await hashPassword(env, body.password);
  if (link.purpose === 'setup') {
    const email = cleanEmail(env.ADMIN_EMAIL);
    const made = email && await env.DB.prepare(
      `INSERT INTO admin_accounts (id, email, password_hash, created_at, password_changed_at)
       SELECT ?1, ?2, ?3, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM admin_accounts) RETURNING id`).bind(crypto.randomUUID(), email, hash, ts).first();
    if (!made) return dead();
    await auditSignin(env, request, 'Admin account created', email, 'ok');
    return apiOk({ email });
  }
  const { email } = await env.DB.prepare('SELECT email FROM admin_accounts WHERE id = ?').bind(link.account_id).first();
  await env.DB.batch([...newPasswordStatements(env, link.account_id, hash, ts), endSessions(env, link.account_id)]);
  await adminForgive(env, 'adm_acct:' + (await sha256Hex('lb-rl:' + email)).slice(0, 32));
  await auditSignin(env, request, 'Password reset, everyone signed out', email, 'ok');
  return apiOk({ email });
}
/** A new password also ends half-finished sign-ins and any other reset link. */
const newPasswordStatements = (env, accountId, hash, ts) => [
  env.DB.prepare('UPDATE admin_accounts SET password_hash = ?, password_changed_at = ? WHERE id = ?').bind(hash, ts, accountId),
  env.DB.prepare('UPDATE admin_logins SET used_at = ? WHERE account_id = ? AND used_at IS NULL').bind(ts, accountId),
  env.DB.prepare('UPDATE admin_links SET used_at = ? WHERE account_id = ? AND used_at IS NULL').bind(ts, accountId),
];

// ── Everything a signed-in session can do ────────────────────────
// [method, path, who, action, run, target]. who: 'admin' only, or 'both' (an admin or an assistant).
// action is the wording in the audit list. A leading '~' logs it for an assistant only.
const nameInKv = kind => async (env, [id]) => {
  const c = await env.COURSE_LIBRARY?.get(`course:${kind}:${id}`, { type: 'json' });
  return c ? `${c.name} (${id})` : id;
};
const nameOfRequest = async (env, [id]) => { const r = await requestById(env, id); return r ? `${r.course_name} (${id})` : id; };
const tournTarget = async (env, [raw]) => { const code = raw.toUpperCase(), t = await env.GAMES?.get('t2:' + code, { type: 'json' }); return t?.name ? `${t.name} (${code})` : code; };
const viaRequests = c => handleCourseRequests(c.request, c.env, c.ctx, c.url, c.path.split('/').filter(Boolean), c.method, c.session.role === 'admin' ? 'admin' : 'courses');
const viaTournaments = async c => handleAdminTournaments(c.env, c.method, '/admin' + c.path, c.method === 'POST' ? (await readJson(c.request)).body : null);

const ADMIN_ROUTES = [
  ['GET',    /^\/courses$/,                        'both',  null, c => handleCourseList(c.request, c.env, c.url, true)],
  ['GET',    /^\/courses\/pending$/,               'both',  '~Looked at the course lists', c => handleAdminPending(c.env, c.url)],
  ['POST',   /^\/courses\/submit$/,                'both',  'Submitted a pending course', c => handleCourseSubmit(c.request, c.env),
    async (env, m, request) => { try { return String((await request.clone().json()).name ?? ''); } catch { return null; } }],
  ['POST',   /^\/courses\/positions$/,             'admin', 'Added course positions', c => handleAdminPositions(c.request, c.env)],
  ['PUT',    /^\/courses\/logo$/,                  'both',  'Added a club logo', c => handleAdminLogo(c.request, c.env)],
  ['PUT',    /^\/courses\/pending\/([\w-]+)$/,     'both',  'Edited a pending course', c => handleAdminEditPending(c.m[0], c.request, c.env), nameInKv('pending')],
  ['POST',   /^\/courses\/approve\/([\w-]+)$/,     'admin', 'Approved a course', c => handleAdminApprove(c.m[0], c.request, c.env), nameInKv('pending')],
  ['DELETE', /^\/courses\/pending\/([\w-]+)$/,     'admin', 'Discarded a pending course', c => handleAdminDeletePending(c.m[0], c.env), nameInKv('pending')],
  ['PUT',    /^\/courses\/([\w-]+)$/,              'both',  'Edited an approved course', c => (c.session.role === 'admin' ? handleAdminEdit(c.m[0], c.request, c.env) : assistantEdit(c)), nameInKv('approved')],
  ['DELETE', /^\/courses\/([\w-]+)$/,              'admin', 'Deleted an approved course', c => handleAdminDeleteApproved(c.m[0], c.env), nameInKv('approved')],
  ['GET',    /^\/course-requests$/,                'both',  null, viaRequests],
  ['GET',    /^\/course-requests\/([\w-]+)$/,      'both',  '~Opened a course request', viaRequests, nameOfRequest],
  ['GET',    /^\/course-requests\/([\w-]+)\/reports\/[\w-]+\/photo$/, 'both', '~Opened a player’s photo', viaRequests, nameOfRequest],
  ['PATCH',  /^\/course-requests\/([\w-]+)$/,      'admin', 'Updated a course request', viaRequests, nameOfRequest],
  ['POST',   /^\/course-requests\/([\w-]+)\/course$/,  'both',  'Corrected a provisional course', viaRequests, nameOfRequest],
  ['POST',   /^\/course-requests\/([\w-]+)\/approve$/, 'admin', 'Approved a requested course', viaRequests, nameOfRequest],
  ['GET',    /^\/tournaments$/,                    'admin', null, viaTournaments],
  ['GET',    /^\/tournaments\/([A-Za-z0-9]+)$/,    'admin', null, viaTournaments],
  ['POST',   /^\/tournaments\/([A-Za-z0-9]+)\/approve$/, 'admin', 'Approved a tournament round', viaTournaments, tournTarget],
  ['POST',   /^\/tournaments\/([A-Za-z0-9]+)\/close$/, 'admin', 'Closed a tournament', viaTournaments, tournTarget],
  ['DELETE', /^\/tournaments\/([A-Za-z0-9]+)$/,    'admin', 'Deleted a tournament', viaTournaments, tournTarget],
  ['GET',    /^\/players$/,                        'admin', null, accessPlayers],
  ['PUT',    /^\/players\/rule$/,                 'admin', 'Changed who can start competitions', accessRule,
    async (env, m, request) => { const b = await request.clone().json().catch(() => null); return b?.on ? 'Only players with a tick' : 'Everyone'; }],
  ['PUT',    /^\/players\/([\w-]{1,60})\/access$/, 'admin', 'Changed a player’s access', accessSet,
    async (env, [id], request) => { const b = await request.clone().json().catch(() => null), p = await env.DB.prepare('SELECT display_name FROM players WHERE id = ?').bind(id).first(); return `${p?.display_name ?? 'Unknown player'}: ${ACCESS[b?.kind]?.title ?? '?'} ${b?.on ? 'on' : 'off'}`; }],
  ['GET',    /^\/clubs$/,                          'admin', null, caAdminList],
  ['GET',    /^\/clubs\/course\/([\w-]{1,60})$/,  'admin', null, caAdminStatus],
  ['POST',   /^\/clubs\/invite$/,                 'admin', null, caAdminInvite],   // caClub() writes it down
  ['POST',   /^\/clubs\/open$/,                   'admin', null, caOpen],   // opening the club's page is what is written down: see caHome()
  ['GET',    /^\/societies$/,                     'admin', null, caSocieties],
  ['POST',   /^\/societies$/,                     'admin', 'Created a society', caSocietyNew, async (env, m, request) => t2text((await request.clone().json().catch(() => null))?.name, 60) || null],
  ['POST',   /^\/societies\/(k_\w{1,20})\/invite$/, 'admin', null, caSocietyInvite],   // caClub() writes it down
  ['PUT',    /^\/societies\/(k_\w{1,20})\/access$/, 'admin', 'Changed a society’s access', caSocietyAccess,
    async (env, [id], request) => { const b = await request.clone().json().catch(() => null), c = await caReady(env) && await caSociety(env, id); return `${c?.name ?? 'Unknown society'}: ${ACCESS[b?.kind]?.title ?? '?'} ${b?.on ? 'on' : 'off'}`; }],
  ['GET',    /^\/kv-list$/,                        'admin', null, c => handleAdminKvList(c.request, c.env, c.url)],
  ['GET',    /^\/kv-get$/,                         'admin', null, c => handleAdminKvGet(c.request, c.env, c.url)],
  ['GET',    /^\/live$/,                           'both',  null, adminLive],
  ['GET',    /^\/flags$/,                          'admin', null, adminFlags],
  ['GET',    /^\/account$/,                        'admin', null, adminAccount],
  ['GET',    /^\/account\/audit$/,                 'admin', null, adminAuditList],
  ['POST',   /^\/account\/password$/,              'admin', 'Changed the password', adminChangePassword],
  ['POST',   /^\/account\/sign-out-everywhere$/,   'admin', 'Signed out everywhere', adminSignOutAll],
  ['POST',   /^\/account\/tokens$/,                'admin', 'Created an assistant token', adminCreateToken],
  ['DELETE', /^\/account\/tokens\/([\w-]+)$/,      'admin', 'Revoked an assistant token', adminRevokeToken,
    async (env, [id]) => (await env.DB.prepare('SELECT label FROM assistant_tokens WHERE id = ?').bind(id).first())?.label],
];

async function adminDispatch(request, env, ctx, url, path, method) {
  const session = await adminSession(request, env);
  if (!session) return apiErr('signed_out', 'Please sign in.', 401);
  const route = ADMIN_ROUTES.find(r => r[0] === method && r[1].test(path));
  if (!route) return apiErr('not_found', 'Not found.', 404);
  const [, pattern, who, label, run, target] = route, m = path.match(pattern).slice(1);
  const allowed = who === 'both' || session.role === 'admin';
  const action = label?.startsWith('~') ? (session.role === 'assistant' ? label.slice(1) : null) : label;

  // Written down before it happens, so nothing can be done without a line in the list
  const logged = action || !allowed ? await audit(env, request, {
    kind: session.role, who: session.who, action: action ?? `Tried to open ${path}`,
    target: (await target?.(env, m, request)) ?? null, result: allowed ? null : 'refused' }) : null;
  if (!allowed) return apiErr('not_allowed', 'An assistant session can’t do this.', 403);

  const res = await run({ request, env, ctx, url, path, method, m, session });
  if (logged) await env.DB.prepare('UPDATE admin_audit SET result = ? WHERE id = ?').bind(res.ok ? 'ok' : `failed (${res.status})`, logged).run();
  // Shared caches must never hold an admin answer, and other sites never need to read one
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  for (const h of Object.keys(CORS)) headers.delete(h);
  return new Response(res.body, { status: res.status, headers });
}

// ── What is new, for the admin app ───────────────────────────────
// GET /admin-api/live?t=N is asked every few seconds while the app is open, so it only reads D1, never a KV list
// (the free plan allows 1,000 of those a day). Each part is a mark that moves when that part should be fetched again:
//   requests   course requests, cards, checks and reports
//   courses    the pending and approved lists in KV. libraryChanged() counts it up
//   audit      the audit list, where the security flags come from (admin only)
//   tourns     { rev, codes }: tournaments changed since change number N (admin only)
let pulseMade = false;
async function pulseReady(env) {
  if (!env.DB) return false;
  if (pulseMade) return true;
  try { await env.DB.prepare('CREATE TABLE IF NOT EXISTS admin_pulse (what TEXT PRIMARY KEY, n INTEGER NOT NULL)').run(); pulseMade = true; } catch (e) { console.error('pulse table', e && e.message); }
  return pulseMade;
}
/** The course lists have changed. Never fails what caused it. */
async function libraryChanged(env) {
  try { if (await pulseReady(env)) await env.DB.prepare(`INSERT INTO admin_pulse (what, n) VALUES ('courses', 1) ON CONFLICT (what) DO UPDATE SET n = n + 1`).run(); }
  catch (e) { console.error('pulse', e && e.message); }
}
async function adminLive({ env, url, session }) {
  await pulseReady(env);
  const admin = session.role === 'admin', since = Math.max(0, parseInt(url.searchParams.get('t'), 10) || 0);
  const r = await env.DB.prepare(`SELECT (SELECT COUNT(*) || '|' || COALESCE(MAX(updated_at), '') FROM course_requests) AS a, (SELECT COUNT(*) || '|' || COALESCE(MAX(updated_at), '') || '|' || COALESCE(MAX(checked_at), '') FROM request_courses) AS b,
    (SELECT COUNT(*) FROM course_reports WHERE resolved_at IS NULL) AS c, (SELECT n FROM admin_pulse WHERE what = 'courses') AS n, (SELECT MAX(rowid) FROM admin_audit) AS audit`).first();
  const out = { requests: `${r.a}|${r.b}|${r.c}`, courses: r.n ?? 0 };
  if (admin) {
    out.audit = r.audit ?? 0;
    if (await liveReady(env)) {
      const { rev } = await env.DB.prepare('SELECT MAX(id) AS rev FROM t2_changes').first();
      out.tourns = { rev: Math.max(since, rev ?? 0), codes: since ? (await cupAll(env, 'SELECT DISTINCT code FROM t2_changes WHERE id > ? LIMIT 60', since)).map(x => x.code) : [] };
    }
  }
  return apiOk(out);
}

/** Things in the audit list from the last 14 days that an admin should know about. */
async function adminFlags({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT id, at, kind, who, action, target, result FROM admin_audit WHERE at > ?1 AND (result IN ('refused', 'email failed') OR action LIKE 'Locked for%' OR action LIKE 'Sign-in stopped%'
        OR action = 'Sign-in failed: wrong or revoked assistant token' OR action LIKE 'Password reset asked for, but%') ORDER BY at DESC, rowid DESC LIMIT 30`).bind(inMs(-14 * 864e5)).all();
  return apiOk({ flags: results });
}

/** An approved course goes to every phone, so an assistant's card must pass the full check, and only the card changes. */
async function assistantEdit({ request, env, m }) {
  const { body } = await readJson(request, 64 * 1024);
  const { course, problems } = checkCourse(body);
  if (problems) return apiErr('invalid_course', 'The course card has mistakes.', 422, { problems });
  return handleAdminEdit(m[0], new Request(request.url, { method: 'PUT', body: JSON.stringify({ ...course, ...(body.logo === null ? { logo: null } : {}) }) }), env);
}

// ── Settings ─────────────────────────────────────────────────────
async function adminAccount({ env, session }) {
  const live = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_sessions WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ? AND token_id IS NULL').bind(session.account_id, nowIso()).first();
  const { results } = await env.DB.prepare('SELECT id, label, created_at, last_used_at FROM assistant_tokens WHERE revoked_at IS NULL ORDER BY created_at').all();
  return apiOk({ email: session.email, sessions: live.n, tokens: results.map(t => ({ id: t.id, label: t.label, createdAt: t.created_at, lastUsedAt: t.last_used_at })) });
}

async function adminAuditList({ env, url }) {
  const kind = url.searchParams.get('kind'), before = url.searchParams.get('before') || '9999';
  const { results } = await env.DB.prepare(
    `SELECT at, kind, who, action, target, result, ip FROM admin_audit WHERE (?1 IS NULL OR kind = ?1) AND at < ?2 ORDER BY at DESC, rowid DESC LIMIT 100`).bind(kind || null, before).all();
  return apiOk({ entries: results });
}

async function adminChangePassword({ request, env, session }) {
  const { body } = await readJson(request);
  if (!goodPassword(body?.password)) return weakPassword();
  const key = 'adm_change:' + session.account_id;
  if ((await adminTry(env, key)) > ADMIN_TRIES) return adminLocked();
  const { password_hash } = await env.DB.prepare('SELECT password_hash FROM admin_accounts WHERE id = ?').bind(session.account_id).first();
  if (!(await checkPassword(env, String(body.current ?? '').slice(0, 200), password_hash))) return apiErr('not_recognised', 'Your current password was not recognised.', 403);
  await env.DB.batch([...newPasswordStatements(env, session.account_id, await hashPassword(env, body.password), nowIso()), endSessions(env, session.account_id, session.id)]);
  await adminForgive(env, key);
  return apiOk({ changed: true });
}

async function adminSignOutAll({ env, session }) {
  await endSessions(env, session.account_id).run();
  return apiOk({ signedOut: true });
}

async function adminCreateToken({ request, env, session }) {
  const { body } = await readJson(request);
  const label = creqText(body?.label, 40) || 'Assistant';
  // The name is shown on the page and in the audit list, so a token or password must not end up as one
  if (/lba_|\S{20,}/i.test(label)) return apiErr('invalid_label', 'Use a short name, such as Muse, not a token.', 422);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM assistant_tokens WHERE revoked_at IS NULL').first();
  if (n >= 5) return apiErr('too_many_tokens', 'There are already five. Revoke one first.', 409);
  const token = 'lba_' + newDeviceToken(), id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO assistant_tokens (id, token_hash, account_id, label, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, await sha256Hex(token), session.account_id, label, nowIso()).run();
  return apiOk({ id, label, token }, 201);
}

async function adminRevokeToken({ env, m }) {
  const ts = nowIso();
  const gone = await env.DB.prepare('UPDATE assistant_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL RETURNING id').bind(ts, m[0]).first();
  if (!gone) return apiErr('not_found', 'No such token.', 404);
  await env.DB.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE token_id = ? AND revoked_at IS NULL').bind(ts, m[0]).run();
  return apiOk({ revoked: true });
}

// ================================================================
// WHO MAY START WHAT
//
// Starting a tournament, Ryder Cup, Club Match or league needs access to that kind. It is given to a player's account in
// Course Admin, under Players. Anything already set up is run with its organiser's and captains' keys, as ever.
//   access_grants  one row for each thing somebody has been given. source says how they came by it:
//                    manual  ticked by an admin
//                    society from a society's own access. Worked out each time and never written for a player: see accessFromSocieties()
//                    paid    bought (source_ref = the purchase, ends_at = when it runs out). Nothing writes these yet
//                  holder is 'player' or 'club' (a society: see CLUB ADMIN). A row with an ends_at in the past gives nothing.
//   access_rule    'on' = the rule counts. Off until an admin switches it on, so that organisers can be ticked first
// ================================================================
const ACCESS = {
  tournament: { title: 'Tournament Admin', a: 'a tournament' }, ryder: { title: 'Ryder Cup Admin', a: 'a Ryder Cup' },
  club: { title: 'Club Match Admin', a: 'a Club Match' }, league: { title: 'League Admin', a: 'a league' },
};
const ACCESS_TABLES = [
  `CREATE TABLE IF NOT EXISTS access_grants (holder TEXT NOT NULL, holder_id TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL, source_ref TEXT NOT NULL DEFAULT '', given_by TEXT, at TEXT NOT NULL, ends_at TEXT, PRIMARY KEY (holder, holder_id, kind, source, source_ref))`,
  `CREATE TABLE IF NOT EXISTS access_rule (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
];
const accessMade = new WeakSet(), accessFree = new WeakSet(), accessOwn = new WeakMap();   // accessFree: requests made for a golf club. accessOwn: for a society, { may, clubId }
async function accessReady(env) {
  if (!env.DB) return false;
  if (!accessMade.has(env.DB)) try { await env.DB.batch(ACCESS_TABLES.map(s => env.DB.prepare(s))); accessMade.add(env.DB); } catch (e) { console.error('access tables', e && e.message); return false; }
  return caReady(env);
}
const accessOn = async env => (await cupRun(env, `SELECT v FROM access_rule WHERE k = 'on'`).first())?.v === '1';
const accessOf = async (env, holder, id) => (await accessReady(env) ? [...await cupAll(env, 'SELECT kind, source, at, given_by AS by, ends_at AS endsAt FROM access_grants WHERE holder = ? AND holder_id = ? AND (ends_at IS NULL OR ends_at > ?) ORDER BY at', holder, id, nowIso()), ...(holder === 'player' ? await accessFromSocieties(env, [id]) : [])] : []);
// A society's ticks are its members' too. A member is the player whose recovery email, which they confirmed from that inbox, is
// the one on the members list. A name or an address typed into a list proves nothing by itself. Nothing is kept for the player,
// so it ends as soon as they are made inactive, the society loses the tick, or either side changes the address.
const SOCIETY_MAY = `FROM recovery_emails e JOIN ca_members m ON m.email_hash = e.email_hash AND m.status = 'active' JOIN ca_clubs c ON c.id = m.club_id AND c.kind = 'society'
  JOIN access_grants g ON g.holder = 'club' AND g.holder_id = c.id AND (g.ends_at IS NULL OR g.ends_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;
const accessFromSocieties = async (env, ids) => (await cupAll(env, `SELECT DISTINCT e.player_id AS id, g.kind, g.at, g.ends_at AS endsAt, c.name AS "from" ${SOCIETY_MAY} WHERE e.player_id IN (SELECT value FROM json_each(?)) ORDER BY c.name`, JSON.stringify(ids))).map(x => ({ ...x, source: 'society' }));
const accessKinds = rows => Object.keys(ACCESS).filter(k => rows.some(r => r.kind === k));

/** GET /t/access: { on, may } for the app, which only shows what this player may start. */
async function accessMine(request, env, ctx) {
  const on = await accessReady(env) && await accessOn(env), me = await cupAccount(request, env, ctx);
  return json({ on, may: me ? accessKinds(await accessOf(env, 'player', me.id)) : [] });
}
/**
 * The refusal for someone who may not start this kind, or null. inLeague: a Club Match that goes in a league, which
 * whoever runs that league may set up: { code, secret } for a league already going, { fresh: true } for the first of a season.
 */
async function accessStop(request, env, ctx, kind, inLeague = null) {
  if (accessFree.has(request) || !env.DB) return null;
  if (!await accessReady(env)) return t2fail('busy', 'The server is busy. Try again in a minute.', 503);
  if (!await accessOn(env)) return null;
  const own = accessOwn.get(request), me = own ? null : await cupAccount(request, env, ctx), may = own ? own.may : me ? accessKinds(await accessOf(env, 'player', me.id)) : [];
  if (may.includes(kind)) return null;
  if (kind === 'club' && inLeague) {
    if (inLeague.fresh === true && may.includes('league')) return null;
    if (own && await cupRun(env, `SELECT 1 AS y FROM ca_comps WHERE code = ? AND club_id = ? AND kind = 'league'`, String(inLeague.code ?? ''), own.clubId).first()) return null;
    const league = /^[A-Z0-9]{6}$/.test(inLeague.code ?? '') && typeof inLeague.secret === 'string' ? await leagueOf(env, inLeague.code) : null;
    if (league && !league.deleted_at && JSON.parse(league.body).status !== 'finished' && sameText(await sha256Hex(inLeague.secret), league.secret_hash)) return null;
  }
  if (own) return t2fail('no_access', `Your society doesn’t have access to start ${ACCESS[kind].a}. Ask Leaderboard to switch it on.`, 403);
  // An app from before this sends no account with a tournament
  if (!request.headers.get('Authorization')) return t2fail('no_access', 'The server could not tell who you are. Close the app, open it again and try once more.', 403);
  return t2fail('no_access', `You don’t have access to start ${ACCESS[kind].a}. Ask Leaderboard to switch it on for you.`, 403);
}

// ── Course Admin, Players ────────────────────────────────────────
const ACCESS_PAGE = 50;
/** GET /admin-api/players?q=&ticked=1&from=N. Those with a tick come first, then whoever used the app last. */
async function accessPlayers({ env, url }) {
  if (!await accessReady(env)) return apiErr('not_configured', 'The access tables could not be made.', 503);
  const q = creqText(url.searchParams.get('q'), 60)?.toLowerCase() ?? '', ticked = url.searchParams.get('ticked') === '1' ? 1 : 0, from = Math.max(0, parseInt(url.searchParams.get('from'), 10) || 0);
  const rows = await cupAll(env, `SELECT * FROM (SELECT p.id, p.display_name AS name, p.handicap_index AS hcp, p.created_at AS since, (SELECT MAX(d.last_seen_at) FROM devices d WHERE d.player_id = p.id) AS seen,
      (EXISTS (SELECT 1 FROM access_grants g WHERE g.holder = 'player' AND g.holder_id = p.id) OR p.id IN (SELECT e.player_id ${SOCIETY_MAY})) AS has FROM players p WHERE p.status = 'active' AND (?1 = '' OR instr(lower(p.display_name), ?1) > 0))
    WHERE ?2 = 0 OR has = 1 ORDER BY has DESC, COALESCE(seen, since) DESC, id LIMIT ?3 OFFSET ?4`, q, ticked, ACCESS_PAGE + 1, from), list = rows.slice(0, ACCESS_PAGE);
  const given = [...await cupAll(env, `SELECT holder_id AS id, kind, source, at, ends_at AS endsAt FROM access_grants WHERE holder = 'player' AND holder_id IN (SELECT value FROM json_each(?)) ORDER BY at`, JSON.stringify(list.map(p => p.id))), ...await accessFromSocieties(env, list.map(p => p.id))];
  const n = await cupRun(env, `SELECT (SELECT COUNT(*) FROM players WHERE status = 'active') AS players, (SELECT COUNT(*) FROM players p WHERE p.status = 'active' AND (p.id IN (SELECT holder_id FROM access_grants WHERE holder = 'player') OR p.id IN (SELECT e.player_id ${SOCIETY_MAY}))) AS ticked`).first();
  return apiOk({ on: await accessOn(env), ...n, more: rows.length > ACCESS_PAGE, list: list.map(({ has: _h, ...p }) => ({ ...p, access: given.filter(g => g.id === p.id).map(({ id: _i, ...g }) => g) })) });
}
/** PUT /admin-api/players/:id/access { kind, on }: one tick. Access from a club or a purchase is not touched by it. */
async function accessSet({ request, env, m, session }) {
  const { body } = await readJson(request), kind = body?.kind, [id] = m;
  if (!Object.hasOwn(ACCESS, kind ?? '') || typeof body.on !== 'boolean') return apiErr('invalid', 'Send { kind, on }.', 422);
  if (!await accessReady(env)) return apiErr('not_configured', 'The access tables could not be made.', 503);
  if (!await cupRun(env, `SELECT 1 AS y FROM players WHERE id = ? AND status = 'active'`, id).first()) return apiErr('not_found', 'That player’s account is no longer there.', 404);
  await (body.on ? cupRun(env, `INSERT OR IGNORE INTO access_grants (holder, holder_id, kind, source, given_by, at) VALUES ('player', ?, ?, 'manual', ?, ?)`, id, kind, session.who, nowIso())
    : cupRun(env, `DELETE FROM access_grants WHERE holder = 'player' AND holder_id = ? AND kind = ? AND source = 'manual'`, id, kind)).run();
  return apiOk({ access: (await accessOf(env, 'player', id)).map(({ by: _b, ...g }) => g) });
}
/** PUT /admin-api/players/rule { on }: whether the ticks count. */
async function accessRule({ request, env }) {
  const { body } = await readJson(request);
  if (typeof body?.on !== 'boolean') return apiErr('invalid', 'Send { on }.', 422);
  if (!await accessReady(env)) return apiErr('not_configured', 'The access tables could not be made.', 503);
  await cupRun(env, `INSERT INTO access_rule (k, v) VALUES ('on', ?1) ON CONFLICT (k) DO UPDATE SET v = ?1`, body.on ? '1' : '0').run();
  return apiOk({ on: body.on });
}

// ================================================================
// CLUB ADMIN: A GOLF CLUB'S OWN SIGN-IN, MEMBERS, COURSES AND COMPETITIONS
//
// The pages at /club call /club-api/* on their own address, which Vercel passes on, like Course Admin's.
// The tables are made the first time they are needed, so there is no SQL to paste:
//   ca_clubs       one row a club: name, colours, sponsor. members_rev goes up with every change to its members
//   ca_courses     which library courses a club looks after. A course has one club
//   ca_staff       the club's captains and admins: a title, and what each may do. Someone with no email only has an entry
//   ca_accounts    sign-ins: email and password. What an account may open comes from ca_staff, looked up for every request
//   ca_logins, ca_links, ca_sessions   as in Course Admin. An emailed code is always needed
//   ca_members     the club's members and their handicap indexes. Never deleted here, only made inactive
//   ca_imports     each list that was uploaded, and what it changed
//   ca_comps       which tournaments, Club Matches and leagues belong to a club
//   ca_course_log  a full copy of a course after every change, for the history and for going back
//   ca_saved       a club's saved teams
//   ca_audit       who did what
//
// One club never sees another's. Every query about a club has its id in it, and the id only gets there after clubWho()
// has found that this account is on that club's staff. A club that isn't yours gives the same answer as none at all.
// Steve opens any club with a Course Admin session and the header X-Club-Support, which is written in both lists.
//
// A golf society is a row in ca_clubs with kind 'society', and its pages are at /society (Society Admin). It has everything above
// but a course: caClub() answers none of the course routes for one, and nobody in it can hold the 'course' tick. What it may
// start is its ticks in access_grants (holder 'club'), which its members have too (accessFromSocieties). Steve makes societies.
// ================================================================
const CA_COOKIE   = '__Host-lb_club';
const CA_PERMS    = ['comps', 'results', 'members', 'course', 'staff', 'brand', 'reports'];
const CA_MAY = { comps: 'set up competitions', results: 'approve results', members: 'manage members', course: 'edit the course', staff: 'captains and admins', brand: 'club look', reports: 'reports and data' };
const CA_JOIN_MS  = 7 * 24 * 3600 * 1000;
const CA_TRIES_IP = 15;            // a club office shares one connection
const CA_MAILS    = 60;            // invites, resets and course notices in a day, all clubs together. Resend's free plan sends 100
const CA_NOTICES  = 20;
const CA_ROWS     = 4000;
const CA_TABLES = [
  `CREATE TABLE IF NOT EXISTS ca_clubs (id TEXT PRIMARY KEY, name TEXT NOT NULL, colour TEXT, colour2 TEXT, sponsor TEXT, sponsor_art TEXT, crest TEXT, members_rev INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'club')`,
  `CREATE TABLE IF NOT EXISTS ca_courses (course_id TEXT PRIMARY KEY, club_id TEXT NOT NULL, added_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_ca_courses_club ON ca_courses (club_id)`,
  `CREATE TABLE IF NOT EXISTS ca_accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL, password_changed_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ca_staff (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT, email TEXT, perms TEXT NOT NULL DEFAULT '[]', invited_at TEXT, created_at TEXT NOT NULL, removed_at TEXT)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ca_staff_email ON ca_staff (club_id, email) WHERE email IS NOT NULL AND removed_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_ca_staff_who ON ca_staff (email)`,
  `CREATE TABLE IF NOT EXISTS ca_logins (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL, code_hash TEXT NOT NULL, code_expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sends INTEGER NOT NULL DEFAULT 1, last_sent_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS ca_links (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS ca_sessions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS ca_members (club_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, hcp REAL, cdh TEXT, email TEXT, category TEXT, status TEXT NOT NULL DEFAULT 'active', added_at TEXT NOT NULL, changed_at TEXT NOT NULL, hcp_at TEXT, left_at TEXT, email_hash TEXT, PRIMARY KEY (club_id, id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ca_members_cdh ON ca_members (club_id, cdh) WHERE cdh IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS ca_imports (id TEXT PRIMARY KEY, club_id TEXT NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL, file TEXT, counts TEXT NOT NULL, lines TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_ca_imports_club ON ca_imports (club_id, at)`,
  `CREATE TABLE IF NOT EXISTS ca_comps (code TEXT PRIMARY KEY, club_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_ca_comps_club ON ca_comps (club_id, added_at)`,
  `CREATE TABLE IF NOT EXISTS ca_course_log (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id TEXT NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL, kind TEXT NOT NULL, lines TEXT NOT NULL, card TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_ca_course_log ON ca_course_log (course_id, id)`,
  `CREATE TABLE IF NOT EXISTS ca_saved (club_id TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (club_id, k))`,
  `CREATE TABLE IF NOT EXISTS ca_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, club_id TEXT, at TEXT NOT NULL, who TEXT NOT NULL, support INTEGER NOT NULL DEFAULT 0, action TEXT NOT NULL, target TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_ca_audit_club ON ca_audit (club_id, id)`,
  `CREATE TABLE IF NOT EXISTS ca_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
];
// What tables made before societies need as well. email_hash is the member's address as recovery_emails keeps it, for societies only
const CA_ADDED = [`ALTER TABLE ca_clubs ADD COLUMN kind TEXT NOT NULL DEFAULT 'club'`, 'ALTER TABLE ca_members ADD COLUMN email_hash TEXT'];
const CA_LAST = ['CREATE INDEX IF NOT EXISTS idx_ca_members_email ON ca_members (email_hash) WHERE email_hash IS NOT NULL', `INSERT OR REPLACE INTO ca_meta (k, v) VALUES ('tables', '2')`];
// D1 allows 50 queries in one request on the free plan, so one that finds them there asks once and no more
const caMade = new WeakSet();
async function caReady(env) {
  const db = env.DB;
  if (!db) return false;
  if (caMade.has(db)) return true;
  const there = await db.prepare(`SELECT v FROM ca_meta WHERE k = 'tables'`).first().catch(() => null);
  if (there?.v !== '2') try {
    if (!there) await db.batch(CA_TABLES.map(s => db.prepare(s)));
    for (const s of CA_ADDED) await db.prepare(s).run().catch(e => { if (!/duplicate column/i.test(e?.message)) throw e; });
    await db.batch(CA_LAST.map(s => db.prepare(s)));
  } catch (e) { console.error('club admin tables', e && e.message); return false; }
  caMade.add(db);
  return true;
}
const caId = p => `${p}_` + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const caColour = v => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v.toLowerCase() : null);
const caPerms = v => { try { const p = Array.isArray(v) ? v : JSON.parse(v ?? '[]'); return CA_PERMS.filter(x => p.includes(x)); } catch { return []; } };
const caLog = (env, clubId, me, action, target = null) => cupRun(env, 'INSERT INTO ca_audit (club_id, at, who, support, action, target) VALUES (?, ?, ?, ?, ?, ?)', clubId, nowIso(), me.name, me.support ? 1 : 0, action, target && creqText(target, 200));
const caRefuse = msg => apiErr('not_allowed', msg ?? 'You have not been given permission to do that. Ask one of your admins.', 403);
const caWord = club => (club.kind === 'society' ? 'society' : 'club'), caPage = society => (society ? { name: 'Society Admin', url: `${APP_ORIGIN}/society` } : { name: 'Club Admin', url: `${APP_ORIGIN}/club` });
const caPermsIn = club => CA_PERMS.filter(p => p !== 'course' || club.kind !== 'society');
const caNone = () => apiErr('not_found', 'Not found.', 404);
const caBad = msg => apiErr('invalid', msg, 422);

/** An answer for the club's own browser only. */
function caPrivate(res) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  for (const h of Object.keys(CORS)) headers.delete(h);
  return new Response(res.body, { status: res.status, headers });
}

async function handleClubApi(request, env, ctx, url, path, method) {
  if (!env.DB || !adminReady(env) || !await caReady(env)) return apiErr('not_configured', 'These pages need the database and email settings on the server.', 503);
  // Another site can make a browser send a form here, but never with this header
  if (method !== 'GET' && request.headers.get('X-Club-Request') !== '1') return apiErr('bad_request', 'This request did not come from the right page.', 403);
  const seg = path.split('/').filter(Boolean).slice(1);
  if (seg[0] === 'auth') return caPrivate(await caAuth(request, env, ctx, seg.slice(1).join('/'), method));
  if (seg[0] === 'clubs' && /^k_[a-z0-9]{10}$/.test(seg[1] ?? '')) return caPrivate(await caClub(request, env, ctx, url, seg[1], seg.slice(2), method));
  return caNone();
}

// ── Signing in ───────────────────────────────────────────────────
const caCookie = (res, value, secs) => { res.headers.append('Set-Cookie', `${CA_COOKIE}=${value}; Path=/; Max-Age=${secs}; HttpOnly; Secure; SameSite=Lax`); return res; };
async function caSession(request, env) {
  const token = (request.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(CA_COOKIE + '='))?.slice(CA_COOKIE.length + 1) ?? '';
  if (!/^[A-Za-z0-9_\-]{43}$/.test(token)) return null;
  return cupRun(env, 'SELECT s.id, s.account_id, s.expires_at, a.email FROM ca_sessions s JOIN ca_accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?', await sha256Hex(token), nowIso()).first();
}
const caEnd = (env, accountId, except = '') => cupRun(env, 'UPDATE ca_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL AND id <> ?', nowIso(), accountId, except);
const caClubsOf = async (env, email) => (await cupAll(env, `SELECT c.id, c.name, c.kind, c.colour, c.crest, s.title, s.perms FROM ca_staff s JOIN ca_clubs c ON c.id = s.club_id WHERE s.email = ? AND s.removed_at IS NULL AND s.perms <> '[]' ORDER BY c.name`, email)).map(c => ({ ...c, perms: caPerms(c.perms) }));
const caTidy = env => env.DB.batch([
  ...['ca_logins', 'ca_links', 'ca_sessions'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE expires_at < ?`).bind(inMs(-ADMIN_SESSION_MS))),
  env.DB.prepare('DELETE FROM ca_audit WHERE at < ?').bind(inMs(-ADMIN_KEEP_MS)),
]);

async function caIpTry(env, request) {
  const ip = adminIp(request), via = request.headers.get('CF-Connecting-IP') || 'unknown', key = 'ca_ip:' + (await sha256Hex('lb-rl:' + ip)).slice(0, 32);
  const n = await adminTry(env, key, CA_TRIES_IP), wide = via === ip ? 0 : await adminTry(env, 'ca_via:' + (await sha256Hex('lb-rl:' + via)).slice(0, 32), 200);
  return { key, ok: n <= CA_TRIES_IP && wide <= 200 };
}
const caAcctKey = async email => 'ca_acct:' + (await sha256Hex('lb-rl:' + email)).slice(0, 32);

async function caAuth(request, env, ctx, route, method) {
  if (method === 'GET' && route === 'state') {
    const s = await caSession(request, env);
    return apiOk({ session: s ? { email: s.email, expiresAt: s.expires_at } : null, clubs: s ? await caClubsOf(env, s.email) : [] });
  }
  if (method !== 'POST') return caNone();
  const { body } = await readJson(request);
  if (!body) return caBad('Send a JSON object.');

  if (route === 'login') {
    const email = cleanEmail(body.email) ?? '', password = typeof body.password === 'string' ? body.password.slice(0, 200) : '', ip = await caIpTry(env, request);
    if (!ip.ok) return adminLocked();
    const key = await caAcctKey(email);
    if (await adminTry(env, key) > ADMIN_TRIES) return adminLocked();
    const a = email ? await cupRun(env, 'SELECT * FROM ca_accounts WHERE email = ?', email).first() : null;
    if (!await checkPassword(env, password, a?.password_hash)) return adminBadLogin();
    await adminForgive(env, key, ip.key);
    if (!await rateLimit(env, 'ca_codes:' + a.id, 10, 3600)) return apiErr('rate_limited', 'Too many sign-ins. Please try again in an hour.', 429);
    const id = crypto.randomUUID(), login = newDeviceToken(), code = newAdminCode();
    await cupRun(env, 'INSERT INTO ca_logins (id, token_hash, account_id, code_hash, code_expires_at, last_sent_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, await sha256Hex(login), a.id, await adminCodeHash(env, id, code), inMs(ADMIN_CODE_MS), nowIso(), inMs(ADMIN_LOGIN_MS)).run();
    await later(ctx, caTidy(env), 'club admin tidy');
    return await caSendCode(env, a.email, code, body.society === true) ? apiOk({ login }) : codeNotSent();
  }
  if (route === 'resend') {
    const row = await cupRun(env, 'SELECT l.*, a.email FROM ca_logins l JOIN ca_accounts a ON a.id = l.account_id WHERE l.token_hash = ?', await sha256Hex(String(body.login ?? ''))).first(), code = newAdminCode();
    if (!row || row.used_at || row.attempts >= ADMIN_TRIES || row.expires_at <= nowIso()) return caAgain();
    if (row.sends > ADMIN_RESENDS) return apiErr('rate_limited', 'No more codes can be sent for this sign-in. Please enter your email and password again.', 429);
    const won = await cupRun(env, 'UPDATE ca_logins SET code_hash = ?, code_expires_at = ?, sends = sends + 1, last_sent_at = ? WHERE id = ? AND sends = ? AND last_sent_at <= ? AND used_at IS NULL RETURNING id',
      await adminCodeHash(env, row.id, code), inMs(ADMIN_CODE_MS), nowIso(), row.id, row.sends, inMs(-60 * 1000)).first();
    if (!won) return apiErr('rate_limited', 'Please wait a minute before asking for another code.', 429);
    return await caSendCode(env, row.email, code, body.society === true) ? apiOk({ sent: true }) : codeNotSent();
  }
  if (route === 'code') {
    // The try is counted before the code is looked at, so guesses sent together can't share one
    const code = String(body.code ?? '').replace(/\D/g, '').slice(0, 10), row = await cupRun(env, 'UPDATE ca_logins SET attempts = attempts + 1 WHERE token_hash = ? AND attempts < ? AND used_at IS NULL AND expires_at > ? RETURNING id, account_id, code_hash, code_expires_at, attempts',
      await sha256Hex(String(body.login ?? '')), ADMIN_TRIES, nowIso()).first();
    if (!row) return caAgain();
    const right = sameText(await adminCodeHash(env, row.id, code), row.code_hash) && row.code_expires_at > nowIso();
    if (!right || !await cupRun(env, 'UPDATE ca_logins SET used_at = ? WHERE id = ? AND used_at IS NULL RETURNING id', nowIso(), row.id).first())
      return row.attempts >= ADMIN_TRIES ? apiErr('start_again', 'Too many wrong codes. Please enter your email and password again.', 410) : apiErr('not_recognised', 'That code is wrong or has run out.', 401);
    const token = newDeviceToken(), expires = inMs(ADMIN_SESSION_MS);
    await cupRun(env, 'INSERT INTO ca_sessions (id, token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), await sha256Hex(token), row.account_id, nowIso(), expires).run();
    const { email } = await cupRun(env, 'SELECT email FROM ca_accounts WHERE id = ?', row.account_id).first(), clubs = await caClubsOf(env, email), people = await cupAll(env, 'SELECT club_id, name FROM ca_staff WHERE email = ? AND removed_at IS NULL', email);
    if (people.length) await env.DB.batch(people.slice(0, 20).map(p => caLog(env, p.club_id, p, 'Signed in')));
    return caCookie(apiOk({ session: { email, expiresAt: expires }, clubs }), token, ADMIN_SESSION_MS / 1000);
  }
  if (route === 'logout') {
    const s = await caSession(request, env);
    if (s) await cupRun(env, 'UPDATE ca_sessions SET revoked_at = ? WHERE id = ?', nowIso(), s.id).run();
    return caCookie(apiOk({ signedOut: true }), '', 0);
  }
  // Always the same answer, straight away, whether or not there is such an account
  if (route === 'forgot') {
    if (!await rateLimit(env, 'ca_forgot:' + (await sha256Hex('lb-rl:' + adminIp(request))).slice(0, 32), 8, 3600)) return tooMany();
    const email = cleanEmail(body.email);
    await later(ctx, (async () => {
      const a = email && await cupRun(env, 'SELECT 1 AS y FROM ca_accounts WHERE email = ?', email).first(), staff = email && !a && (await caClubsOf(env, email))[0];
      if ((!a && !staff) || !await rateLimit(env, 'ca_forgot_acct:' + (await sha256Hex('lb-rl:' + email)).slice(0, 32), 3, 3600)) return;
      await caSendLink(env, email, a ? null : staff.name, a ? body.society === true : staff.kind === 'society');
    })(), 'club admin reset');
    return apiOk({ sent: true });
  }
  // Finishes an invitation or a reset: whoever has the link can read that inbox
  if (route === 'password') {
    if (!goodPassword(body.password)) return weakPassword();
    const ts = nowIso(), link = await cupRun(env, 'UPDATE ca_links SET used_at = ?1 WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1 RETURNING email', ts, await sha256Hex(String(body.token ?? ''))).first();
    if (!link) return apiErr('link_expired', 'This link has been used or has expired. Please ask for a new one.', 410);
    const { id } = await cupRun(env, 'INSERT INTO ca_accounts (id, email, password_hash, created_at, password_changed_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, password_changed_at = excluded.password_changed_at RETURNING id', crypto.randomUUID(), link.email, await hashPassword(env, body.password), ts).first();
    // A new password also ends every sign-in, finished or not, and any other link
    await env.DB.batch([caEnd(env, id), cupRun(env, 'UPDATE ca_logins SET used_at = ? WHERE account_id = ? AND used_at IS NULL', ts, id), cupRun(env, 'UPDATE ca_links SET used_at = ? WHERE email = ? AND used_at IS NULL', ts, link.email)]);
    await adminForgive(env, await caAcctKey(link.email));
    return apiOk({ email: link.email });
  }
  if (route === 'sign-out-everywhere') {
    const s = await caSession(request, env);
    if (!s) return apiErr('signed_out', 'Please sign in.', 401);
    await caEnd(env, s.account_id).run();
    return caCookie(apiOk({ signedOut: true }), '', 0);
  }
  return caNone();
}
const caAgain = () => apiErr('start_again', 'Please enter your email and password again.', 410);
const caSendCode = async (env, to, code, society = false) => { const p = caPage(society); return (await sendEmail(env, { to, subject: `${code} is your ${p.name} code`, text: `Your Leaderboard ${p.name} code is ${code}. It expires in 10 minutes.\n\nIf you didn't try to sign in, someone else knows your password. Please choose a new one at ${p.url}.` })).ok; };
/** An invitation (club = its name) or a new password. Both are a link that sets the password for that address. */
async function caSendLink(env, email, club = null, society = false) {
  if (!await rateLimit(env, 'ca_mail_day', CA_MAILS, 86400)) return false;
  const token = newDeviceToken(), p = caPage(society);
  await cupRun(env, 'INSERT INTO ca_links (token_hash, email, expires_at) VALUES (?, ?, ?)', await sha256Hex(token), email, inMs(club ? CA_JOIN_MS : ADMIN_LINK_MS)).run();
  return (await sendEmail(env, { to: email, subject: club ? `Your ${p.name} sign-in for ${club}` : `Reset your ${p.name} password`,
    text: club ? `${club} has given you access to its ${p.name} on Leaderboard.\n\nChoose your password here:\n\n${p.url}#join=${token}\n\nThe link works once, for 7 days. After that you sign in at ${p.url} with this email address, your password and a code we email you.\n\nIf you weren't expecting this, ignore this email.\n\nLeaderboard`
      : `Choose a new password for Leaderboard ${p.name}:\n\n${p.url}#reset=${token}\n\nThe link works once, for 30 minutes. If you didn't ask for this, ignore this email.\n\nLeaderboard` })).ok;
}

// ── One club ─────────────────────────────────────────────────────
/** Who is asking about this club, and what they may do. Null when it isn't theirs, or there is no such club. */
async function clubWho(request, env, clubId) {
  if (request.headers.get('X-Club-Support') === '1') {
    const s = await adminSession(request, env);
    return s?.role === 'admin' ? { support: true, name: 'Leaderboard support', account: s.email, id: null, perms: CA_PERMS } : { signedOut: true };
  }
  const s = await caSession(request, env);
  if (!s) return { signedOut: true };
  const row = await cupRun(env, 'SELECT id, name, title, perms FROM ca_staff WHERE club_id = ? AND email = ? AND removed_at IS NULL', clubId, s.email).first(), perms = caPerms(row?.perms);
  return row && perms.length ? { id: row.id, name: row.name, title: row.title, perms, email: s.email } : null;
}

async function caClub(request, env, ctx, url, clubId, seg, method) {
  const me = await clubWho(request, env, clubId);
  if (me?.signedOut) return apiErr('signed_out', 'Please sign in.', 401);
  const club = me && await cupRun(env, 'SELECT * FROM ca_clubs WHERE id = ?', clubId).first();
  if (!club) return caNone();
  me.perms = me.perms.filter(p => caPermsIn(club).includes(p));
  const may = (...p) => p.some(x => me.perms.includes(x)), [what, id, more] = seg;
  if (club.kind === 'society' && what === 'courses') return caNone();   // a society never looks after a course
  const c = { request, env, ctx, url, club, me, may, method, id, more, seg,
    body: async (max = 64 * 1024) => { const { body, tooLarge } = await readJson(request, max); return tooLarge ? null : body; },
    /** Writes what was done in the club's own list, and in Course Admin's when it was done from there. */
    log: async (action, target = null) => { await caLog(env, club.id, me, action, target).run(); if (me.support) await audit(env, request, { kind: 'admin', who: me.account, action: `${caPage(club.kind === 'society').name}: ${action}`, target: target ? `${club.name}: ${target}` : club.name, result: 'ok' }); } };
  if (what === undefined) return caHome(c);
  const run = { members: caMembers, staff: caStaff, courses: caCourses, comps: caComps, t: caProxy, teams: caTeams, brand: caBrand, reports: caReports, activity: caActivity, exported: caExported }[what];
  return run ? run(c) : caNone();
}
const caClubView = c => ({ id: c.id, name: c.name, kind: c.kind, colour: c.colour, colour2: c.colour2, sponsor: c.sponsor, sponsorArt: c.sponsor_art, crest: c.crest, membersRev: c.members_rev });

async function caHome({ env, club, me, method, log }) {
  if (method !== 'GET') return caNone();
  // Opening a club from Course Admin is written down, once in half an hour rather than for every page
  if (me.support && await rateLimit(env, `ca_support:${club.id}`, 1, 1800)) await log('Opened by Leaderboard support');
  const [courses, n] = await Promise.all([cupAll(env, 'SELECT course_id FROM ca_courses WHERE club_id = ? ORDER BY added_at', club.id),
    cupRun(env, `SELECT (SELECT COUNT(*) FROM ca_members WHERE club_id = ?1 AND status = 'active') AS members, (SELECT COUNT(*) FROM ca_staff WHERE club_id = ?1 AND removed_at IS NULL) AS staff, (SELECT MAX(at) FROM ca_imports WHERE club_id = ?1) AS imported`, club.id).first()]);
  return apiOk({ club: caClubView(club), me: { id: me.id, name: me.name, title: me.title ?? null, perms: me.perms, support: !!me.support }, courses: courses.map(x => x.course_id), counts: n,
    ...(club.kind === 'society' ? { access: { on: await accessReady(env) && await accessOn(env), may: accessKinds(await accessOf(env, 'club', club.id)) } } : {}) });
}

// ── Members ──────────────────────────────────────────────────────
// Names and indexes are seen by everyone on the staff, because they pick teams. Emails and CDH numbers only with the tick.
const caMember = (m, full) => ({ id: m.id, name: m.name, hcp: m.hcp, category: m.category, status: m.status, hcpAt: m.hcp_at, ...(full ? { cdh: m.cdh, email: m.email, addedAt: m.added_at, leftAt: m.left_at } : {}) });
const caHcp = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) > 54 || Number(v) < -10 ? null : Math.round(Number(v) * 10) / 10);
const caRow = r => ({ name: t2text(r?.name, 40).replace(/\s+/g, ' '), hcp: caHcp(r?.hcp), cdh: clubCdh(r?.cdh), email: cleanEmail(r?.email), category: t2text(r?.category, 40) || null });
const caIdx = h => (h === null || h === undefined ? 'no index' : clubIndex(h));

/**
 * What a list would do. A CDH number says who someone is, then name and email together, then a name only one person has.
 * kinds: new, index (the index differs), detail (only other things do), back (was inactive), same, check (a person has to
 * decide, and nobody it might be is touched), gone (not in the list, so they become inactive).
 */
function caDiff(rows, members, keep) {
  const key = n => t2same(n), by = (f, list) => { const m = new Map(); list.forEach(x => { const k = f(x); if (k) m.set(k, [...(m.get(k) ?? []), x]); }); return m; };
  const cdh = new Map(members.filter(m => m.cdh).map(m => [m.cdh, m])), names = by(m => key(m.name), members), twice = by(r => key(r.name), rows), used = new Set(), held = new Set(), out = [], seen = new Set();
  for (const r of rows) {
    const same = names.get(key(r.name)) ?? [], note = (text, who = same) => { who.forEach(m => held.add(m.id)); out.push({ kind: 'check', name: r.name, hcp: r.hcp, note: text }); };
    if (r.cdh && seen.has(r.cdh)) { note('This CDH number is in the list twice', []); continue; }
    if (r.cdh) seen.add(r.cdh);
    let m = r.cdh ? cdh.get(r.cdh) : null;
    if (!m) {
      const free = same.filter(x => !(r.cdh && x.cdh && x.cdh !== r.cdh)), mail = r.email ? free.filter(x => x.email === r.email) : [];
      if (mail.length === 1) m = mail[0];
      else if (free.length > 1) { note('More than one member has this name. Add the CDH number to the list to tell them apart'); continue; }
      else if (free.length && twice.get(key(r.name)).length > 1 && !r.cdh) { note('Two people in the list have this name. Add their CDH numbers'); continue; }
      else if (!free.length && !r.cdh && twice.get(key(r.name)).length > 1 && !same.length) { note('Two people in the list have this name. Add their CDH numbers'); continue; }
      else m = free[0] ?? null;
      // Same name, different number: a new person, unless the one we have is missing from the list. Then it may be a typing slip
      if (!m && same.length === 1 && !rows.some(x => x.cdh === same[0].cdh)) { note(`Same name as a member with a different CDH number`); continue; }
    }
    if (m && used.has(m.id)) { note(`${m.name} is in the list twice`, [m]); continue; }
    if (!m) { out.push({ kind: 'new', id: caId('m'), ...r }); continue; }
    used.add(m.id);
    // A blank in the list never wipes what we have
    const next = { name: r.name, hcp: r.hcp ?? m.hcp, cdh: r.cdh ?? m.cdh, email: r.email ?? m.email, category: r.category ?? m.category }, hcp = next.hcp !== m.hcp, what = ['name', 'cdh', 'email', 'category'].filter(k => next[k] !== m[k]);
    out.push({ kind: m.status !== 'active' ? 'back' : hcp ? 'index' : what.length ? 'detail' : 'same', id: m.id, ...next, ...(hcp ? { was: m.hcp } : {}), ...(what.length ? { what } : {}), ...(what.includes('name') ? { wasName: m.name } : {}) });
  }
  if (!keep) members.filter(m => m.status === 'active' && !used.has(m.id) && !held.has(m.id)).forEach(m => out.push({ kind: 'gone', id: m.id, name: m.name, hcp: m.hcp, category: m.category }));
  return out;
}
const CA_MEMBER_PUT = `INSERT INTO ca_members (club_id, id, name, hcp, cdh, email, category, status, added_at, changed_at, hcp_at)
  SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.name'), json_extract(value, '$.hcp'), json_extract(value, '$.cdh'), json_extract(value, '$.email'), json_extract(value, '$.category'), 'active', ?3, ?3, ?3 FROM json_each(?2) WHERE true
  ON CONFLICT (club_id, id) DO UPDATE SET name = excluded.name, cdh = excluded.cdh, email = excluded.email, category = excluded.category, status = 'active', left_at = NULL, changed_at = excluded.changed_at,
    hcp_at = CASE WHEN excluded.hcp IS ca_members.hcp THEN ca_members.hcp_at ELSE excluded.hcp_at END, hcp = excluded.hcp`;

/** For a society: each member's address, as the app keeps a confirmed recovery email, so that the two can be matched. */
async function caMailKeys(env, club, list) {
  if (club.kind !== 'society' || !list.length || !env.EMAIL_HASH_KEY) return [];
  const has = list.filter(m => m.email), hashes = await emailHashes(env, has.map(m => m.email)), by = new Map(has.map((m, i) => [m.id, hashes[i]])), keys = list.map(m => ({ id: m.id, h: by.get(m.id) ?? null }));
  return [cupRun(env, `UPDATE ca_members SET email_hash = j.h FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.h') AS h FROM json_each(?2)) AS j WHERE ca_members.club_id = ?1 AND ca_members.id = j.id`, club.id, JSON.stringify(keys))];
}

async function caMembers({ env, club, me, may, method, id, more, body, log, url }) {
  const all = () => cupAll(env, 'SELECT * FROM ca_members WHERE club_id = ? ORDER BY name COLLATE NOCASE', club.id), full = may('members');
  if (method === 'GET' && id === undefined) return apiOk({ rev: club.members_rev, members: (await all()).filter(m => full || m.status === 'active').map(m => caMember(m, full)) });
  if (!full) return caRefuse();
  if (method === 'GET' && id === 'imports') {
    if (more) { const x = await cupRun(env, 'SELECT * FROM ca_imports WHERE club_id = ? AND id = ?', club.id, more).first(); return x ? apiOk({ ...x, counts: JSON.parse(x.counts), lines: JSON.parse(x.lines) }) : caNone(); }
    return apiOk({ imports: (await cupAll(env, 'SELECT id, at, who, file, counts FROM ca_imports WHERE club_id = ? ORDER BY at DESC LIMIT 50', club.id)).map(x => ({ ...x, counts: JSON.parse(x.counts) })) });
  }
  // Only one change at a time: whoever started from an older list is told, and looks again
  const turn = async rev => cupRun(env, 'UPDATE ca_clubs SET members_rev = members_rev + 1 WHERE id = ? AND members_rev = ? RETURNING members_rev AS rev', club.id, rev).first();
  const stale = () => apiErr('changed', 'The members list has changed since you opened this. Check it again.', 409);

  // POST /members/import — { rows, apply, rev, file, keep, sure }. A daily upload from a club's system would send the same.
  if (method === 'POST' && id === 'import') {
    const b = await body(900 * 1024);
    if (!b) return apiErr('payload_too_large', 'That list is too big.', 413);
    const rows = (Array.isArray(b.rows) ? b.rows : []).map(caRow).filter(r => r.name);
    if (!rows.length) return caBad('There are no members in that list.');
    if (rows.length > CA_ROWS) return caBad(`A list can have ${CA_ROWS} members at most.`);
    const members = await all(), diff = caDiff(rows, members, !!b.keep), counts = Object.fromEntries(['new', 'index', 'detail', 'back', 'same', 'check', 'gone'].map(k => [k, diff.filter(d => d.kind === k).length]));
    const active = members.filter(m => m.status === 'active').length, many = counts.gone > 5 && counts.gone > active * 0.2;
    if (!b.apply) return apiOk({ rev: club.members_rev, counts, active, many, rows: diff.filter(d => d.kind !== 'same') });
    if (Number(b.rev) !== club.members_rev) return stale();
    if (many && !b.sure) return apiErr('many_gone', `This would make ${counts.gone} of ${active} members inactive. Confirm that the list is the whole membership.`, 409);
    const put = diff.filter(d => ['new', 'index', 'detail', 'back'].includes(d.kind)), gone = diff.filter(d => d.kind === 'gone').map(d => d.id), ts = nowIso();
    if (!await turn(club.members_rev)) return stale();
    const lines = diff.filter(d => !['same', 'check'].includes(d.kind)).map(d => ({ kind: d.kind, name: d.name, ...(d.kind === 'new' || 'was' in d ? { hcp: d.hcp } : {}), ...('was' in d ? { was: d.was } : {}), ...(d.what ? { what: d.what } : {}) }));
    const file = t2text(b.file, 80) || null;
    await env.DB.batch([
      // Numbers that move from one person to another in the same list must not trip over each other
      ...(put.length ? [cupRun(env, `UPDATE ca_members SET cdh = NULL WHERE club_id = ?1 AND id IN (SELECT json_extract(value, '$.id') FROM json_each(?2))`, club.id, JSON.stringify(put.map(({ id: x }) => ({ id: x })))), cupRun(env, CA_MEMBER_PUT, club.id, JSON.stringify(put.map(({ id: x, name, hcp, cdh, email, category }) => ({ id: x, name, hcp, cdh, email, category }))), ts),
        ...await caMailKeys(env, club, put.filter(d => d.kind === 'new' ? d.email : d.what?.includes('email')))] : []),
      ...(gone.length ? [cupRun(env, `UPDATE ca_members SET status = 'inactive', left_at = ?1, changed_at = ?1 WHERE club_id = ?2 AND id IN (SELECT value FROM json_each(?3))`, ts, club.id, JSON.stringify(gone))] : []),
      cupRun(env, 'INSERT INTO ca_imports (id, club_id, at, who, file, counts, lines) VALUES (?, ?, ?, ?, ?, ?, ?)', caId('i'), club.id, ts, me.name, file, JSON.stringify(counts), JSON.stringify(lines)),
    ]);
    await log('Uploaded the members list', `${counts.new} new, ${counts.index} index changes, ${counts.gone} inactive`);
    return apiOk({ applied: true, counts, rev: club.members_rev + 1 });
  }

  // One member by hand. Taking someone out makes them inactive, here as well.
  if ((method === 'POST' && id === undefined) || (method === 'PATCH' && /^m_\w+$/.test(id ?? ''))) {
    const b = await body(), old = id && await cupRun(env, 'SELECT * FROM ca_members WHERE club_id = ? AND id = ?', club.id, id).first();
    if (!b) return caBad('That could not be read.');
    if (id && !old) return caNone();
    for (const [k, clean, say] of [['cdh', clubCdh, 'A CDH number has 6 to 12 digits'], ['email', cleanEmail, 'That email address is not right'], ['hcp', caHcp, 'A handicap index is from +10 to 54']]) if (b[k] != null && b[k] !== '' && clean(b[k]) === null) return caBad(say);
    const r = caRow({ ...(old ?? {}), ...b }), status = b.status === 'inactive' ? 'inactive' : b.status === 'active' || !old ? 'active' : old.status, ts = nowIso();
    if (!r.name) return caBad('Enter a name.');
    const clash = r.cdh && await cupRun(env, 'SELECT name FROM ca_members WHERE club_id = ? AND cdh = ? AND id <> ?', club.id, r.cdh, id ?? '').first();
    if (clash) return apiErr('cdh_taken', `${clash.name} already has that CDH number.`, 409);
    const mid = id ?? caId('m');
    await env.DB.batch([cupRun(env, CA_MEMBER_PUT, club.id, JSON.stringify([{ id: mid, ...r }]), ts), ...await caMailKeys(env, club, [{ id: mid, email: r.email }]),
      cupRun(env, 'UPDATE ca_members SET status = ?1, left_at = ?2 WHERE club_id = ?3 AND id = ?4', status, status === 'inactive' ? old?.left_at ?? ts : null, club.id, mid),
      cupRun(env, 'UPDATE ca_clubs SET members_rev = members_rev + 1 WHERE id = ?', club.id)]);
    await log(!old ? 'Added a member' : status !== old.status ? (status === 'inactive' ? 'Made a member inactive' : 'Made a member active again') : 'Changed a member', `${r.name}${old && old.hcp !== r.hcp ? `: ${caIdx(old.hcp)} to ${caIdx(r.hcp)}` : ''}`);
    return apiOk({ member: caMember(await cupRun(env, 'SELECT * FROM ca_members WHERE club_id = ? AND id = ?', club.id, mid).first(), true) });
  }
  return caNone();
}

// ── Captains and admins ──────────────────────────────────────────
async function caStaff({ env, club, me, may, method, id, more, body, log }) {
  const full = may('staff'), rows = await cupAll(env, `SELECT s.*, a.id AS account FROM ca_staff s LEFT JOIN ca_accounts a ON a.email = s.email WHERE s.club_id = ? AND s.removed_at IS NULL ORDER BY s.name COLLATE NOCASE`, club.id);
  const view = s => ({ id: s.id, name: s.name, title: s.title, perms: caPerms(s.perms), you: s.id === me.id, ...(full ? { email: s.email, invitedAt: s.invited_at, ready: !!s.account } : {}) });
  if (method === 'GET' && id === undefined) return apiOk({ staff: rows.map(view) });
  if (!full) return caRefuse();
  const old = id ? rows.find(s => s.id === id) : null, has = new Set(me.perms);
  if (id && !old) return caNone();
  // Nobody can change what someone with more than them may do, or take over their sign-in
  const above = old && caPerms(old.perms).some(p => !has.has(p)), tooHigh = () => caRefuse(`${old.name} has permissions that you don’t have, so you can’t change that.`);
  const invite = async s => { const ok = await caSendLink(env, s.email, club.name, club.kind === 'society'); if (ok) await cupRun(env, 'UPDATE ca_staff SET invited_at = ? WHERE id = ?', nowIso(), s.id).run(); return ok; };

  if (method === 'POST' && old && more === 'invite') {
    if (!old.email || !caPerms(old.perms).length) return caBad('Give them an email address and something they may do first.');
    if (!await rateLimit(env, `ca_invite:${club.id}`, 30, 86400)) return tooMany();
    if (old.account) return apiOk({ ready: true });
    const sent = await invite(old);
    if (sent) await log('Sent an invitation', old.name);
    return sent ? apiOk({ sent: true }) : apiErr('email_failed', 'The invitation could not be emailed. Try again later.', 503);
  }
  if (method === 'DELETE' && old && !more) {
    if (old.id === me.id) return caBad('You can’t take yourself out. Ask another admin.');
    if (above) return tooHigh();
    await cupRun(env, 'UPDATE ca_staff SET removed_at = ? WHERE id = ? AND club_id = ?', nowIso(), old.id, club.id).run();
    await log('Took someone off the staff', old.name);
    return apiOk({ removed: true });
  }
  if ((method === 'POST' && !id) || (method === 'PATCH' && old && !more)) {
    const b = await body();
    if (!b) return caBad('That could not be read.');
    const name = 'name' in b || !old ? t2text(b.name, 40) : old.name, title = 'title' in b || !old ? t2text(b.title, 60) || null : old.title, was = caPerms(old?.perms), perms = ('perms' in b || !old ? caPerms(b.perms ?? []) : was).filter(p => caPermsIn(club).includes(p));
    const email = 'email' in b || !old ? (b.email ? cleanEmail(b.email) : null) : old.email;
    if (!name) return caBad('Enter a name.');
    if (b.email && !email) return caBad('That email address is not right.');
    if (perms.length && !email) return caBad('They need an email address to sign in with.');
    if (CA_PERMS.some(p => perms.includes(p) !== was.includes(p) && !has.has(p))) return caRefuse('You can only give or take away permissions that you have yourself.');
    if (above && email !== old.email) return tooHigh();
    if (old?.id === me.id && (!perms.includes('staff') || email !== old.email)) return caBad('You can’t change your own email address or take away your own access to this page. Ask another admin.');
    if (email && rows.some(s => s.email === email && s.id !== old?.id)) return apiErr('email_taken', 'Someone else here has that email address.', 409);
    const sid = old?.id ?? caId('s');
    if (old) await cupRun(env, 'UPDATE ca_staff SET name = ?, title = ?, email = ?, perms = ?, invited_at = ? WHERE id = ? AND club_id = ?', name, title, email, JSON.stringify(perms), email === old.email ? old.invited_at : null, sid, club.id).run();
    else await cupRun(env, 'INSERT INTO ca_staff (id, club_id, name, title, email, perms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', sid, club.id, name, title, email, JSON.stringify(perms), nowIso()).run();
    const given = perms.filter(p => !was.includes(p)), taken = was.filter(p => !perms.includes(p));
    await log(old ? 'Changed someone on the staff' : 'Added someone to the staff', [name, given.length && `may now: ${given.map(p => CA_MAY[p]).join(', ')}`, taken.length && `may no longer: ${taken.map(p => CA_MAY[p]).join(', ')}`].filter(Boolean).join('; '));
    // Someone new who can sign in is told at once
    const account = email && await cupRun(env, 'SELECT 1 AS y FROM ca_accounts WHERE email = ?', email).first(), first = perms.length && email && !account && (!old || email !== old.email || !was.length);
    const invited = first && b.invite !== false && await rateLimit(env, `ca_invite:${club.id}`, 30, 86400) ? await invite({ id: sid, email }) : null;
    return apiOk({ id: sid, invited });
  }
  return caNone();
}

// ── The club's courses ───────────────────────────────────────────
const CA_CARD = ['name', 'location', 'town', 'country', 'latitude', 'longitude', 'logo', 'tees'];
const caCard = c => Object.fromEntries(CA_CARD.map(k => [k, c[k] ?? null]));
/** What changed from one card to the next, in words. */
function caCardLines(a, b) {
  if (!a) return ['First version kept'];
  const out = [], label = { name: 'Name', location: 'Address', town: 'Town', country: 'Country' }, show = v => (v === null || v === undefined || v === '' ? 'blank' : v);
  for (const k of Object.keys(label)) if ((a[k] ?? null) !== (b[k] ?? null)) out.push(`${label[k]}: ${show(a[k])} to ${show(b[k])}`);
  if ((a.latitude ?? null) !== (b.latitude ?? null) || (a.longitude ?? null) !== (b.longitude ?? null)) out.push('Position on the map changed');
  if ((a.logo ?? null) !== (b.logo ?? null)) out.push(b.logo ? (a.logo ? 'Logo changed' : 'Logo added') : 'Logo taken off');
  const was = new Map((a.tees ?? []).map(t => [t.name, t])), now = new Map((b.tees ?? []).map(t => [t.name, t]));
  for (const [n, t] of now) {
    const o = was.get(n);
    if (!o) { out.push(`${n} tees added`); continue; }
    const same = (x, y) => !x && !!y && n.toLowerCase().startsWith(y);   // a blank colour shows as the one in the tee's name
    for (const [k, w] of [['courseRating', 'course rating'], ['slopeRating', 'slope'], ['color', 'colour'], ['gender', 'for']]) if ((o[k] ?? null) !== (t[k] ?? null) && !(k === 'color' && (same(o[k], t[k]) || same(t[k], o[k])))) out.push(`${n}: ${w} ${show(o[k])} to ${show(t[k])}`);
    for (const [k, w] of [['par', 'par'], ['si', 'stroke index'], ['yards', 'yards']]) {
      const holes = Math.max(o[k]?.length ?? 0, t[k]?.length ?? 0), moved = Array.from({ length: holes }, (_, i) => i).filter(i => (o[k]?.[i] ?? null) !== (t[k]?.[i] ?? null));
      if (moved.length > 4) out.push(`${n}: ${w} changed on ${moved.length} holes`); else moved.forEach(i => out.push(`${n}: hole ${i + 1} ${w} ${show(o[k]?.[i])} to ${show(t[k]?.[i])}`));
    }
  }
  for (const n of was.keys()) if (!now.has(n)) out.push(`${n} tees taken out`);
  return out;
}
/** Called after every save to the library. Keeps a full copy when the course belongs to a club. Never fails the save. */
async function caCourseSaved(env, id, course) {
  try {
    if (!course || !await caReady(env) || !await cupRun(env, 'SELECT 1 AS y FROM ca_courses WHERE course_id = ?', id).first()) return;
    const last = await cupRun(env, 'SELECT card FROM ca_course_log WHERE course_id = ? ORDER BY id DESC LIMIT 1', id).first(), card = caCard(course), lines = caCardLines(last && JSON.parse(last.card), card), by = env.caEdit ?? { who: 'Leaderboard', kind: 'admin' };
    if (last && !lines.length && !by.always) return;
    await cupRun(env, 'INSERT INTO ca_course_log (course_id, at, who, kind, lines, card) VALUES (?, ?, ?, ?, ?, ?)', id, nowIso(), by.who, by.kind, JSON.stringify([...(by.first ? [by.first] : []), ...lines].slice(0, 60)), JSON.stringify(card)).run();
    if (by.made) by.made.lines = lines;
  } catch (e) { console.error('club course log', e && e.message); }
}
/** Gives a course to a club, and starts its history with what Course Admin has already kept. */
async function caGiveCourse(env, clubId, course) {
  const got = await cupRun(env, 'INSERT OR IGNORE INTO ca_courses (course_id, club_id, added_at) VALUES (?, ?, ?) RETURNING course_id', course.id, clubId, nowIso()).first();
  if (!got || await cupRun(env, 'SELECT 1 AS y FROM ca_course_log WHERE course_id = ? LIMIT 1', course.id).first()) return;
  const old = await cupAll(env, 'SELECT version, saved_at, saved_by, card FROM course_versions WHERE course_id = ? ORDER BY version DESC LIMIT 20', course.id).catch(() => []);
  const was = old.reverse().filter(v => v.version < (course.version ?? 1)), todo = []; let prev = null;
  for (const v of was) { let card; try { card = { ...caCard(JSON.parse(v.card)), logo: undefined, latitude: undefined, longitude: undefined }; } catch { continue; } todo.push([v.saved_at, v.saved_by === 'assistant' ? 'Leaderboard assistant' : 'Leaderboard', JSON.stringify(prev ? caCardLines(prev, card) : ['First version kept']), JSON.stringify(card)]); prev = card; }
  todo.push([course.updatedAt ?? course.approvedAt ?? nowIso(), 'Leaderboard', JSON.stringify(prev ? caCardLines(prev, { ...caCard(course), logo: undefined, latitude: undefined, longitude: undefined }) : ['First version kept']), JSON.stringify(caCard(course))]);
  await env.DB.batch(todo.map(x => cupRun(env, `INSERT INTO ca_course_log (course_id, at, who, kind, lines, card) VALUES (?, ?, ?, 'before', ?, ?)`, course.id, ...x)));
}
/** Saves through the same code as Course Admin, so phones, version numbers and the catalogue all follow. */
async function caSaveCourse({ env, ctx, request, club, me, log }, id, card, { kind = 'edit', first = null, action = 'Changed a course' } = {}) {
  const made = {}, as = Object.create(env, { caEdit: { value: { who: me.name, kind: me.support ? 'support' : kind, first, made } } });
  const res = await handleAdminEdit(id, new Request(request.url, { method: 'PUT', body: JSON.stringify(card) }), as);
  if (!res.ok) return res;
  const lines = made.lines ?? [];
  if (lines.length) {
    await log(action, `${card.name}: ${lines.slice(0, 3).join('; ')}${lines.length > 3 ? `, and ${lines.length - 3} more` : ''}`);
    // It is live already. Steve is told, and doesn't have to do anything.
    if (!me.support) { await audit(env, request, { kind: 'club', who: `${me.name}, ${club.name}`.slice(0, 120), action, target: `${card.name}: ${lines.slice(0, 4).join('; ')}`, result: 'ok' });
      await later(ctx, caNotice(env, `${club.name} changed ${card.name}`, `${me.name}${me.title ? ` (${me.title})` : ''} at ${club.name} ${kind === 'restore' ? 'went back to an earlier version of' : 'changed'} ${card.name}. It is live, and there is nothing you have to approve.\n\n${[...(first ? [first] : []), ...lines].slice(0, 40).map(l => `• ${l}`).join('\n')}\n\nTo see it or undo it, open the course at ${APP_ORIGIN}/admin and choose Open Club Admin, then the course, then History.`), 'club course notice'); }
  }
  return apiOk({ saved: true, lines });
}
async function caNotice(env, subject, text) {
  const to = cleanEmail(env.COURSE_ALERT_EMAIL) ?? cleanEmail(env.ADMIN_EMAIL);
  if (to && await rateLimit(env, 'ca_notices', CA_NOTICES, 86400)) await sendEmail(env, { to, subject, text: `${text}\n\nLeaderboard` });
}
async function caCourses(c) {
  const { env, club, me, may, method, id, more, seg, body, log } = c, mine = (await cupAll(env, 'SELECT course_id FROM ca_courses WHERE club_id = ? ORDER BY added_at', club.id)).map(x => x.course_id), get = x => env.COURSE_LIBRARY.get('course:approved:' + x, { type: 'json' });
  if (method === 'GET' && !id) {
    const last = Object.fromEntries((await cupAll(env, `SELECT course_id, MAX(id) AS id, COUNT(*) AS n FROM ca_course_log WHERE course_id IN (SELECT value FROM json_each(?)) GROUP BY course_id`, JSON.stringify(mine))).map(x => [x.course_id, x]));
    return apiOk({ courses: (await Promise.all(mine.map(get))).filter(Boolean).map(x => ({ id: x.id, ...caCard(x), version: x.version ?? 1, updatedAt: x.updatedAt ?? null, entry: last[x.id]?.id ?? 0, versions: last[x.id]?.n ?? 0 })) });
  }
  // Another course for this club: only from Course Admin, because it gives the club the right to change it
  if (method === 'POST' && !id) {
    if (!me.support) return caRefuse('Ask Leaderboard to add another course.');
    const b = await body(), course = b && /^[\w-]{1,60}$/.test(b.courseId ?? '') ? await get(b.courseId) : null;
    if (!course) return caBad('There is no such course in the library.');
    const had = await cupRun(env, `SELECT c.club_id, k.name, (SELECT COUNT(*) FROM ca_staff WHERE club_id = c.club_id AND removed_at IS NULL) + (SELECT COUNT(*) FROM ca_members WHERE club_id = c.club_id) + (SELECT COUNT(*) FROM ca_comps WHERE club_id = c.club_id) AS n FROM ca_courses c JOIN ca_clubs k ON k.id = c.club_id WHERE c.course_id = ?`, course.id).first();
    if (had && had.club_id !== club.id && had.n) return apiErr('has_club', `That course already belongs to ${had.name}.`, 409);
    if (had) await cupRun(env, 'UPDATE ca_courses SET club_id = ? WHERE course_id = ?', club.id, course.id).run(); else await caGiveCourse(env, club.id, course);
    await log('Gave the club another course', course.name);
    return apiOk({ added: true });
  }
  if (!mine.includes(id)) return caNone();
  if (method === 'DELETE' && !more) {
    if (!me.support) return caRefuse();
    await cupRun(env, 'DELETE FROM ca_courses WHERE course_id = ? AND club_id = ?', id, club.id).run();
    await log('Took a course away from the club', (await get(id))?.name ?? id);
    return apiOk({ removed: true });
  }
  if (method === 'GET' && more === 'history') {
    if (seg[3]) { const x = await cupRun(env, 'SELECT id, at, who, kind, lines, card FROM ca_course_log WHERE course_id = ? AND id = ?', id, Number(seg[3]) || 0).first(); return x ? apiOk({ ...x, lines: JSON.parse(x.lines), card: JSON.parse(x.card) }) : caNone(); }
    return apiOk({ history: (await cupAll(env, 'SELECT id, at, who, kind, lines FROM ca_course_log WHERE course_id = ? ORDER BY id DESC LIMIT 200', id)).map(x => ({ ...x, lines: JSON.parse(x.lines) })) });
  }
  if (!may('course')) return caRefuse();
  const now = await get(id);
  if (!now) return caNone();
  const newest = (await cupRun(env, 'SELECT MAX(id) AS id FROM ca_course_log WHERE course_id = ?', id).first())?.id ?? 0, late = b => b.entry != null && Number(b.entry) !== newest;
  const changed = () => apiErr('changed', 'Someone else has just changed this course. Open it again to see what they did.', 409);
  if (method === 'PUT' && !more) {
    const b = await body();
    if (!b) return caBad('That could not be read.');
    if (late(b)) return changed();
    const { course, problems } = checkCourse(b.course);
    if (problems) return apiErr('invalid_course', 'The card has mistakes.', 422, { problems });
    return caSaveCourse(c, id, { ...course, ...(b.course.logo === null ? { logo: null } : {}), ...(b.course.latitude === null && b.course.longitude === null ? { latitude: null, longitude: null } : {}) });
  }
  if (method === 'POST' && more === 'logo') return handleAdminLogo(c.request, env);   // kept, and used once the course is saved with it
  if (method === 'POST' && more === 'restore') {
    const b = await body(), old = b && await cupRun(env, 'SELECT at, card FROM ca_course_log WHERE course_id = ? AND id = ?', id, Number(b.id) || 0).first();
    if (!old) return caNone();
    if (late(b)) return changed();
    const d = new Date(old.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return caSaveCourse(c, id, JSON.parse(old.card), { kind: 'restore', first: `Went back to the version of ${d}`, action: 'Went back to an earlier course version' });
  }
  return caNone();
}

// ── Looks ────────────────────────────────────────────────────────
async function caBrand(c) {
  const { env, club, may, method, id, body, log, request } = c;
  if (!may('brand')) return caRefuse();
  const keep = async () => { const b = await body(CLUB_ART + 2000); if (!b) return [apiErr('payload_too_large', 'That picture is too big.', 413)]; if (b.data === null) return [null, null]; if (!clubPicture(b.data)) return [apiErr('invalid_picture', 'Use a PNG, JPG or WebP picture.', 422)]; const ver = (await sha256Hex(b.data)).slice(0, 12); await env.COURSE_LIBRARY.put('course-logo:' + ver, b.data); return [null, ver]; };
  if (method === 'PATCH' && !id) {
    const b = await body(), name = b && ('name' in b ? t2text(b.name, 60) : club.name);
    if (!name) return caBad(`Enter the ${caWord(club)}’s name.`);
    const next = { name, colour: 'colour' in b ? caColour(b.colour) : club.colour, colour2: 'colour2' in b ? caColour(b.colour2) : club.colour2, sponsor: 'sponsor' in b ? t2text(b.sponsor, 40) || null : club.sponsor };
    await cupRun(env, 'UPDATE ca_clubs SET name = ?, colour = ?, colour2 = ?, sponsor = ? WHERE id = ?', next.name, next.colour, next.colour2, next.sponsor, club.id).run();
    await log(`Changed the ${caWord(club)}’s look`, Object.keys(next).filter(k => next[k] !== club[k]).map(k => ({ name: 'name', colour: 'main colour', colour2: 'second colour', sponsor: 'sponsor' })[k]).join(', ') || null);
    return apiOk({ club: { ...caClubView(club), ...next } });
  }
  if (method === 'PUT' && id === 'sponsor') {
    const [bad, ver] = await keep(); if (bad) return bad;
    await cupRun(env, 'UPDATE ca_clubs SET sponsor_art = ? WHERE id = ?', ver, club.id).run();
    await log(ver ? 'Changed the sponsor’s logo' : 'Took the sponsor’s logo off');
    return apiOk({ sponsorArt: ver });
  }
  // The crest is the logo on the club's courses, which is where every phone takes it from. A society has none, so it only has the crest
  if (method === 'PUT' && id === 'crest') {
    const [bad, ver] = await keep(); if (bad) return bad;
    await cupRun(env, 'UPDATE ca_clubs SET crest = ? WHERE id = ?', ver, club.id).run();
    for (const { course_id } of await cupAll(env, 'SELECT course_id FROM ca_courses WHERE club_id = ? LIMIT 4', club.id)) {
      const course = await env.COURSE_LIBRARY.get('course:approved:' + course_id, { type: 'json' });
      if (course && (course.logo ?? null) !== ver) { const res = await caSaveCourse({ ...c, request }, course_id, { name: course.name, logo: ver }); if (!res.ok) return res; }
    }
    await log(club.kind === 'society' ? (ver ? 'Changed the society’s logo' : 'Took the society’s logo off') : ver ? 'Changed the club’s crest' : 'Took the club’s crest off');
    return apiOk({ crest: ver });
  }
  return caNone();
}

// ── Competitions ─────────────────────────────────────────────────
// They are ordinary tournaments, Club Matches and leagues, run by the code under TOURNAMENTS 2. What makes one a club's is its
// row in ca_comps. A request about one of those, from someone with the tick for it, is passed on as its organiser's (caTrust).
// Nobody holds an organiser's secret for one made here, so taking away the tick takes away the access.
const caTrust = new WeakSet();
const caT2 = (env, ctx, from, method, path, body, trusted, own = null) => {
  const req = new Request('https://club.invalid' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': from.headers.get('CF-Connecting-IP') || 'unknown' }, ...(method === 'GET' || body == null ? {} : { body }) });
  if (trusted) caTrust.add(req);
  if (own) accessOwn.set(req, own); else accessFree.add(req);   // what a club may start is its own staff's ticks, which caProxy() has looked at. A society needs its own as well
  return handleT2(req, env, ctx, method, new URL(req.url).pathname);
};
/** What a change to a whole tournament needs: closing and awarding is 'results', anything else is 'comps'. */
async function caNeeds(env, code, body) {
  const need = new Set(), f = t2fields(body), on = await t2env(env), saved = await t2get(on, code);
  if (!f || !saved) return new Set(['comps']);
  const t = await t2reveal(on, code, saved), plain = r => JSON.stringify({ ...r, status: 0, closedAt: 0, groups: (r.groups ?? []).map(({ award: _a, ...g }) => g) }), end = r => JSON.stringify([r.status, (r.groups ?? []).map(g => g.award ?? null)]);
  const had = t2rounds(t.rounds) ?? t.rounds; let closes = false;
  if (f.rounds) {
    if (f.rounds.length !== had.length || f.rounds.some((r, i) => plain(r) !== plain(had[i]))) need.add('comps');
    if (f.rounds.some((r, i) => had[i] && end(r) !== end(had[i]))) { need.add('results'); closes = true; }
  }
  if ('status' in f && f.status !== t.status) { need.add('results'); closes = true; }
  for (const k of ['name', 'desc', 'starts', 'ends', 'organiser', 'settings']) if (k in f && JSON.stringify(f[k]) !== JSON.stringify(t[k] ?? (k === 'desc' || k === 'organiser' ? '' : null))) need.add('comps');
  if (f.cup || body.captains || body.seats || body.removed?.length) need.add('comps');
  // Handicaps that change because a round closed go with closing it
  if (body.players) { const was = new Map((t.people ?? await t2get(on, code + ':players') ?? []).map(p => [p.id, p])), now = t2players(body.players) ?? []; if (now.length !== was.size || now.some(p => was.get(p.id)?.name !== p.name || was.get(p.id)?.hcp !== p.hcp || (was.get(p.id).adj !== p.adj && !closes))) need.add('comps'); }
  return need;
}
const CA_RESULTS = ['result', 'approve', 'note', 'fix', 'check', 'scorer'], CA_EITHER = ['mail', 'claim', 'card'];
const CA_DID = { '': 'Changed a competition', restore: 'Brought a competition back', result: 'Entered or sent a result', approve: 'Approved a round', note: 'Changed a key moment', fix: 'Settled a hole', pick: 'Changed the picks', swap: 'Swapped a player', roster: 'Changed players or handicaps', assist: 'Changed an assistant captain', art: 'Changed a picture', message: 'Sent a team message', seat: 'Changed a captain or invite link', invite: 'Changed a captain or invite link', squad: 'Changed a team' };

async function caProxy({ request, env, ctx, club, may, method, seg, log }) {
  const [, raw, what, a, b, extra] = seg, no = () => t2fail('not_allowed', 'You have not been given permission to do that. Ask one of your admins.', 403);
  if (extra != null) return caNone();
  const make = method === 'POST' && (raw === undefined || (raw === 'league' && !what));
  if (make) {
    if (!may('comps')) return no();
    const body = await t2body(request, T2_MAX_BODY);
    if (!body) return t2fail('invalid', 'Some details are missing or not valid');
    if (body.cup && !body.cup.min) return t2fail('invalid', 'Those teams are not valid');
    body.organiserHash = await sha256Hex(newDeviceToken());   // nobody has ever seen what this is the hash of
    if (!raw && !t2text(body.organiser, 40)) body.organiser = club.name;
    const res = await caT2(env, ctx, request, 'POST', raw ? '/t/league' : '/t', JSON.stringify(body), false, club.kind === 'society' ? { clubId: club.id, may: accessKinds(await accessOf(env, 'club', club.id)) } : null), made = res.ok ? await res.clone().json() : null;
    if (made?.code) {
      const kind = raw ? 'league' : body.cup ? (body.cup.club ? 'club' : 'cup') : 't';
      await cupRun(env, 'INSERT OR IGNORE INTO ca_comps (code, club_id, kind, name, added_by, added_at) SELECT ?, ?, ?, ?, ?, ?', made.code, club.id, kind, t2text(body.name, 60), (await caWhoName(env, club, request)), nowIso()).run();
      await log(raw ? 'Made a league' : 'Made a competition', `${t2text(body.name, 60)} (${made.code})`);
    }
    return res;
  }
  if (['cup', 'mine'].includes(raw) && !what && method === 'GET') return raw === 'mine' ? json({ tournaments: [] }) : caT2(env, ctx, request, 'GET', '/t/cup', null, false);
  const code = String(raw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code) || [what, a, b].some(x => x != null && !/^[\w~-]{1,60}$/.test(x))) return caNone();
  const row = await cupRun(env, 'SELECT kind, name FROM ca_comps WHERE code = ? AND club_id = ?', code, club.id).first(), path = '/t/' + [code, what, a, b].filter(x => x != null).join('/');
  // One that isn't this club's can be looked at, as anyone with its code can, and nothing more
  if (!row) return method === 'GET' ? caT2(env, ctx, request, 'GET', path, null, false) : t2fail('not_organiser', 'This competition is not one of yours', 401);
  if (method === 'GET') return caT2(env, ctx, request, 'GET', path, null, may('comps', 'results'));
  const text = await request.text();
  if (text.length > MAIL_FILE * 2 + 4000) return t2fail('invalid', 'That is too big');
  if (!what && method === 'PUT' && row.kind !== 'league') {
    let body; try { body = JSON.parse(text); } catch { return t2fail('invalid', 'That could not be read'); }
    for (const p of await caNeeds(env, code, body ?? {})) if (!may(p)) return no();
  } else if (!(CA_EITHER.includes(what) ? may('comps', 'results') : CA_RESULTS.includes(what) ? may('results') : may('comps'))) return no();
  const res = await caT2(env, ctx, request, method, path, text || null, true);
  if (res.ok && !['mail', 'claim', 'card'].includes(what)) await log(!what && method === 'DELETE' ? 'Deleted a competition' : CA_DID[what ?? ''] ?? 'Changed a competition', `${row.name} (${code})`);
  return res;
}
const caWhoName = async (env, club, request) => (await clubWho(request, env, club.id))?.name ?? club.name;

/** The short facts about each of a club's competitions. The sums are done in D1, which doesn't count against the Worker's time. */
async function caCompRows(env, clubId) {
  const on = await liveReady(env), leagues = await leagueReady(env), cups = await cupReady(env);
  const rows = await cupAll(env, `SELECT c.code, c.kind, c.name, c.added_at, c.added_by ${on ? `, n.v IS NOT NULL AS there, json_extract(n.v, '$.name') AS t_name, json_extract(n.v, '$.status') AS t_status, json_extract(n.v, '$.starts') AS starts, json_extract(n.v, '$.deletedAt') AS gone,
      json_extract(n.v, '$.settings.game') AS game, json_extract(n.v, '$.rounds[0].game') AS cup_game, json_array_length(n.v, '$.rounds') AS rounds, (SELECT COUNT(*) FROM json_each(n.v, '$.rounds') r WHERE json_extract(r.value, '$.status') = 'closed') AS closed, json_extract(n.v, '$.cup.teams.blue.name') AS blue, json_extract(n.v, '$.cup.teams.red.name') AS red,
      (SELECT json_array_length(p.v) FROM t2_now p WHERE p.k = 't2:' || c.code || ':players') AS players` : ''}
      ${cups ? ', (SELECT COUNT(*) FROM cup_people q WHERE q.code = c.code AND q.is_out = 0) AS squad' : ''}
      ${leagues ? `, l.code IS NOT NULL AS l_there, json_extract(l.body, '$.name') AS l_name, json_extract(l.body, '$.status') AS l_status, l.deleted_at AS l_gone, json_array_length(l.body, '$.clubs') AS clubs, json_array_length(l.body, '$.fixtures') AS fixtures` : ''}
    FROM ca_comps c ${on ? `LEFT JOIN t2_now n ON n.k = 't2:' || c.code` : ''} ${leagues ? 'LEFT JOIN leagues l ON l.code = c.code' : ''} WHERE c.club_id = ? ORDER BY c.added_at DESC LIMIT 300`, clubId);
  return Promise.all(rows.map(async (r, i) => {
    if (r.kind === 'league') return { code: r.code, kind: 'league', name: r.l_name ?? r.name, status: !r.l_there ? 'gone' : r.l_gone ? 'deleted' : r.l_status, clubs: r.clubs, fixtures: r.fixtures, addedAt: r.added_at, by: r.added_by };
    // One made on a phone before D1 kept them, and not touched since
    if (!r.there && i < 60) { const t = await t2get(env, r.code); if (t) Object.assign(r, { there: 1, t_name: t.name, t_status: t.status, starts: t.starts, gone: t.deletedAt, game: t.settings?.game, rounds: t.rounds?.length, closed: t.rounds?.filter(x => x.status === 'closed').length }); }
    return { code: r.code, kind: r.kind, name: r.t_name ?? r.name, status: !r.there ? 'gone' : r.gone ? 'deleted' : r.t_status, starts: r.starts, game: r.cup_game ?? r.game, rounds: r.rounds, closed: r.closed, players: r.squad || r.players || 0, ...(r.blue ? { teams: [r.blue, r.red] } : {}), addedAt: r.added_at, by: r.added_by };
  }));
}
async function caComps({ env, club, me, may, method, id, body, log }) {
  if (method === 'GET' && !id) return apiOk({ comps: await caCompRows(env, club.id) });
  // One that was made on a phone: the organiser's own link shows that it is theirs to hand over
  if (method === 'POST' && id === 'adopt') {
    if (!may('comps')) return caRefuse();
    const b = await body(), code = String(b?.code ?? '').toUpperCase(), secret = t2text(b?.secret, 80);
    if (!/^[A-Z0-9]{6}$/.test(code) || !secret) return caBad('Paste the whole organiser link.');
    if (!await rateLimit(env, `ca_adopt:${club.id}`, 30, 3600)) return tooMany();
    const t = await t2get(await t2env(env), code), league = t ? null : await leagueOf(env, code), hash = league?.secret_hash ?? t?.organiserHash;
    if (!hash || t?.deletedAt || league?.deleted_at || !sameText(await sha256Hex(secret), hash)) return caBad('That is not an organiser’s link, or the competition has been deleted.');
    const name = league ? JSON.parse(league.body).name : t.name, won = await cupRun(env, 'INSERT OR IGNORE INTO ca_comps (code, club_id, kind, name, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING code', code, club.id, league ? 'league' : t.cup ? (t.cup.club ? 'club' : 'cup') : 't', name, me.name, nowIso()).first();
    if (!won) { const mine = await cupRun(env, 'SELECT 1 AS y FROM ca_comps WHERE code = ? AND club_id = ?', code, club.id).first(); return mine ? apiOk({ code, name }) : apiErr('has_club', 'That competition already belongs to another club or society.', 409); }
    await log('Added a competition made on a phone', `${name} (${code})`);
    return apiOk({ code, name });
  }
  return caNone();
}
async function caTeams({ env, club, may, method, body }) {
  if (!may('comps')) return caRefuse();
  if (method === 'GET') return apiOk({ teams: JSON.parse((await cupRun(env, `SELECT v FROM ca_saved WHERE club_id = ? AND k = 'teams'`, club.id).first())?.v ?? 'null') });
  if (method !== 'PUT') return caNone();
  const b = await body(1500 * 1024);
  if (!b || typeof b.teams !== 'object') return apiErr('payload_too_large', 'Those teams are too big to keep.', 413);
  await cupRun(env, `INSERT INTO ca_saved (club_id, k, v, at) VALUES (?, 'teams', ?, ?) ON CONFLICT (club_id, k) DO UPDATE SET v = excluded.v, at = excluded.at`, club.id, JSON.stringify(b.teams), nowIso()).run();
  return apiOk({ saved: true });
}

// ── Reports, and the list of what was done ───────────────────────
/** Who was in every round that has been closed. The page adds them up against the members. */
async function caReports({ env, club, may, method }) {
  if (!may('reports')) return caRefuse();
  if (method !== 'GET') return caNone();
  const comps = (await caCompRows(env, club.id)).filter(c => c.kind !== 'league' && !['gone', 'deleted'].includes(c.status)), codes = JSON.stringify(comps.map(c => c.code));
  if (!comps.length || !await liveReady(env)) return apiOk({ comps, rounds: [], people: [] });
  const rounds = await cupAll(env, `SELECT substr(n.k, 4) AS code, json_extract(r.value, '$.n') AS n, COALESCE(json_extract(r.value, '$.game'), json_extract(n.v, '$.settings.game')) AS game, COALESCE(json_extract(r.value, '$.date'), json_extract(n.v, '$.starts')) AS date,
      (SELECT json_group_array(p.value) FROM json_each(r.value, '$.groups') g, json_each(g.value, '$.players') p) AS players
    FROM t2_now n, json_each(n.v, '$.rounds') r WHERE n.k IN (SELECT 't2:' || value FROM json_each(?)) AND json_extract(r.value, '$.status') = 'closed' LIMIT 2000`, codes);
  const plain = await cupAll(env, `SELECT substr(n.k, 4, 6) AS code, COALESCE(json_extract(p.value, '$.id'), p.key) AS id, json_extract(p.value, '$.name') AS name FROM t2_now n, json_each(n.v) p
    WHERE (n.k IN (SELECT 't2:' || value || ':players' FROM json_each(?1)) OR n.k IN (SELECT 't2:' || value || ':joined' FROM json_each(?1))) AND p.type = 'object' LIMIT 20000`, codes);
  const squads_ = await cupReady(env) ? await cupAll(env, `SELECT p.code, p.id, p.name, c.cdh FROM cup_people p LEFT JOIN club_people c ON c.code = p.code AND c.id = p.id WHERE p.code IN (SELECT value FROM json_each(?)) LIMIT 20000`, codes) : [];
  return apiOk({ comps, rounds: rounds.map(r => ({ ...r, players: JSON.parse(r.players) })), people: [...plain.filter(p => p.name), ...squads_.map(({ cdh, ...p }) => ({ ...p, ...(cdh && may('members') ? { cdh } : {}) }))] });
}
async function caActivity({ env, club, may, method, url }) {
  if (!may('staff')) return caRefuse();
  if (method !== 'GET') return caNone();
  const before = parseInt(url.searchParams.get('before'), 10) || Number.MAX_SAFE_INTEGER;
  return apiOk({ entries: await cupAll(env, 'SELECT id, at, who, support, action, target FROM ca_audit WHERE club_id = ? AND id < ? ORDER BY id DESC LIMIT 100', club.id, before) });
}
/** The page makes the files from what this person can already see. This writes down that they did. */
async function caExported({ may, method, body, log }) {
  if (method !== 'POST' || !may('reports', 'members')) return caRefuse();
  await log('Downloaded data', t2text((await body())?.what, 60) || null);
  return apiOk({ noted: true });
}

// ── From Course Admin ────────────────────────────────────────────
// POST /admin-api/clubs/open { courseId }: the club that looks after a course, made the first time it is asked for
async function caOpen({ request, env }) {
  if (!await caReady(env)) return apiErr('not_configured', 'The Club Admin tables could not be made.', 503);
  const { body } = await readJson(request), club = await caClubOf(env, body?.courseId);
  return club ? apiOk(club) : apiErr('not_found', 'There is no such course in the library.', 404);
}
/** The club that looks after a course, made if it has none yet. Null when there is no such course. */
async function caClubOf(env, courseId) {
  const course = /^[\w-]{1,60}$/.test(courseId ?? '') ? await env.COURSE_LIBRARY?.get('course:approved:' + courseId, { type: 'json' }) : null;
  if (!course) return null;
  const find = () => cupRun(env, 'SELECT c.id, c.name FROM ca_courses k JOIN ca_clubs c ON c.id = k.club_id WHERE k.course_id = ?', course.id).first(), had = await find();
  if (had) return had;
  const id = caId('k'), name = t2text(course.name.split(/\s+[-–—]\s+/)[0].replace(/\s*\([^)]*\)\s*$/, ''), 60) || t2text(course.name, 60);
  await cupRun(env, 'INSERT INTO ca_clubs (id, name, crest, created_at) VALUES (?, ?, ?, ?)', id, name, LOGO(course).logo ?? null, nowIso()).run();
  await caGiveCourse(env, id, course);
  const now = await find();
  if (now.id !== id) await cupRun(env, 'DELETE FROM ca_clubs WHERE id = ?', id).run();   // two presses at once: the first one's club is the one
  return now;
}
/** The first admin of a club, asked by email to choose a password. They may do everything in their club. */
async function caAdminInvite({ request, env, ctx, url }) {
  if (!await caReady(env)) return apiErr('not_configured', 'The Club Admin tables could not be made.', 503);
  const { body: b } = await readJson(request), email = cleanEmail(b?.email);
  if (!t2text(b?.name, 40)) return caBad('Enter their name.');
  if (!email) return caBad('That email address is not right.');
  const club = await caClubOf(env, b.courseId);
  if (!club) return apiErr('not_found', 'There is no such course in the library.', 404);
  return caFirstAdmin({ request, env, ctx, url }, club, b);
}
/** Adds someone who may do everything, as support, which writes it in both lists and sends the invitation. */
async function caFirstAdmin({ request, env, ctx, url }, club, b) {
  const req = new Request('https://club.invalid/staff', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: request.headers.get('Cookie') ?? '', 'X-Admin-Request': '1', 'X-Club-Support': '1', 'CF-Connecting-IP': request.headers.get('CF-Connecting-IP') || 'unknown' }, body: JSON.stringify({ name: b.name, title: b.title, email: cleanEmail(b.email), perms: CA_PERMS }) });
  const res = await caClub(req, env, ctx, url, club.id, ['staff'], 'POST');
  return res.ok ? apiOk({ club: { id: club.id, name: club.name }, invited: (await res.json()).data.invited }) : res;
}
/** What Course Admin shows about the club on a course: who can sign in, its access, the last members list and what it changed. */
async function caAdminStatus({ env, m }) {
  const club = await caReady(env) ? await cupRun(env, 'SELECT c.id, c.name FROM ca_courses k JOIN ca_clubs c ON c.id = k.club_id WHERE k.course_id = ?', m[0]).first() : null;
  if (!club) return apiOk({ club: null });
  const [staff, n, imported, changes, access] = await Promise.all([
    cupAll(env, `SELECT s.name, s.title, s.email, s.invited_at AS invitedAt, a.id IS NOT NULL AS ready, (SELECT MAX(created_at) FROM ca_sessions x WHERE x.account_id = a.id) AS lastIn FROM ca_staff s LEFT JOIN ca_accounts a ON a.email = s.email WHERE s.club_id = ? AND s.removed_at IS NULL AND s.perms <> '[]' ORDER BY s.name COLLATE NOCASE LIMIT 50`, club.id),
    cupRun(env, `SELECT (SELECT COUNT(*) FROM ca_members WHERE club_id = ?1 AND status = 'active') AS members, (SELECT COUNT(*) FROM ca_comps WHERE club_id = ?1) AS comps`, club.id).first(),
    cupRun(env, 'SELECT at, who, file, counts FROM ca_imports WHERE club_id = ? ORDER BY at DESC LIMIT 1', club.id).first(),
    cupAll(env, `SELECT l.id, l.course_id AS courseId, l.at, l.who, l.lines FROM ca_course_log l JOIN ca_courses k ON k.course_id = l.course_id WHERE k.club_id = ? AND l.kind IN ('edit', 'restore') AND l.at > ? ORDER BY l.id DESC LIMIT 20`, club.id, inMs(-14 * 864e5)),
    accessOf(env, 'club', club.id)]);
  return apiOk({ club, ...n, staff: staff.map(s => ({ ...s, ready: !!s.ready })), imported: imported && { ...imported, counts: JSON.parse(imported.counts) }, changes: changes.map(x => ({ ...x, lines: JSON.parse(x.lines) })), access });
}
/** Which courses have a club with someone in it, for the course list. And what clubs have changed lately. */
async function caAdminList({ env }) {
  if (!await caReady(env)) return apiOk({ clubs: [], changes: [] });
  const clubs = await cupAll(env, `SELECT k.course_id AS courseId, c.id, c.name, (SELECT COUNT(*) FROM ca_staff s WHERE s.club_id = c.id AND s.removed_at IS NULL AND s.perms <> '[]') AS staff, (SELECT COUNT(*) FROM ca_members m WHERE m.club_id = c.id AND m.status = 'active') AS members FROM ca_courses k JOIN ca_clubs c ON c.id = k.club_id`);
  const changes = (await cupAll(env, `SELECT l.id, l.course_id AS courseId, l.at, l.who, l.kind, l.lines, c.name AS club FROM ca_course_log l JOIN ca_courses k ON k.course_id = l.course_id JOIN ca_clubs c ON c.id = k.club_id WHERE l.kind IN ('edit', 'restore') AND l.at > ? ORDER BY l.id DESC LIMIT 30`, inMs(-14 * 864e5))).map(x => ({ ...x, lines: JSON.parse(x.lines) }));
  return apiOk({ clubs, changes });
}

// ── Societies, from Course Admin ─────────────────────────────────
// GET  /admin-api/societies              every society, with its members, admins, access and when it was last used
// POST /admin-api/societies              { name, may: [kinds], admin: { name, title, email } }: makes one and invites its first admin
// POST /admin-api/societies/:id/invite   { name, title, email }: another admin who may do everything
// PUT  /admin-api/societies/:id/access   { kind, on }: one of its ticks, which its members have too
// Opening one is /society?support=<id>, which caHome() writes down.
const caSociety = (env, id) => cupRun(env, `SELECT * FROM ca_clubs WHERE id = ? AND kind = 'society'`, id).first();
const caPersonWrong = b => (!t2text(b?.name, 40) ? 'Enter their name.' : !cleanEmail(b.email) ? 'That email address is not right.' : null);
async function caSocieties({ env }) {
  if (!await accessReady(env)) return apiErr('not_configured', 'The society tables could not be made.', 503);
  const list = await cupAll(env, `SELECT c.id, c.name, c.crest, c.created_at AS createdAt, (SELECT COUNT(*) FROM ca_members m WHERE m.club_id = c.id AND m.status = 'active') AS members, (SELECT COUNT(*) FROM ca_comps x WHERE x.club_id = c.id) AS comps,
      (SELECT COUNT(DISTINCT e.player_id) FROM ca_members m JOIN recovery_emails e ON e.email_hash = m.email_hash WHERE m.club_id = c.id AND m.status = 'active') AS linked,
      (SELECT MAX(a.at) FROM ca_audit a WHERE a.club_id = c.id AND a.support = 0) AS lastAt FROM ca_clubs c WHERE c.kind = 'society' ORDER BY c.name COLLATE NOCASE`);
  const staff = await cupAll(env, `SELECT s.club_id AS club, s.name, s.title, s.email, s.invited_at AS invitedAt, a.id IS NOT NULL AS ready, (SELECT MAX(created_at) FROM ca_sessions x WHERE x.account_id = a.id) AS lastIn FROM ca_staff s JOIN ca_clubs c ON c.id = s.club_id AND c.kind = 'society' LEFT JOIN ca_accounts a ON a.email = s.email WHERE s.removed_at IS NULL AND s.perms <> '[]' ORDER BY s.name COLLATE NOCASE`);
  const access = await cupAll(env, `SELECT holder_id AS club, kind FROM access_grants WHERE holder = 'club' AND (ends_at IS NULL OR ends_at > ?)`, nowIso());
  return apiOk({ on: await accessOn(env), societies: list.map(s => {
    const admins = staff.filter(x => x.club === s.id).map(({ club: _c, ...x }) => ({ ...x, ready: !!x.ready }));
    return { ...s, admins, access: accessKinds(access.filter(x => x.club === s.id)), status: admins.some(x => x.ready) ? 'active' : admins.length ? 'invited' : 'empty' };
  }) });
}
async function caSocietyNew(c) {
  const { request, env } = c;
  if (!await accessReady(env)) return apiErr('not_configured', 'The society tables could not be made.', 503);
  const { body: b } = await readJson(request), name = t2text(b?.name, 60), wrong = !name ? 'Enter the society’s name.' : caPersonWrong(b.admin);
  if (wrong) return caBad(wrong);
  const may = Object.keys(ACCESS).filter(k => Array.isArray(b.may) && b.may.includes(k)), id = caId('k');
  // The name is looked at and taken in one step, so two presses can't make two
  const made = await cupRun(env, `INSERT INTO ca_clubs (id, name, kind, created_at) SELECT ?1, ?2, 'society', ?3 WHERE NOT EXISTS (SELECT 1 FROM ca_clubs WHERE kind = 'society' AND lower(name) = lower(?2)) RETURNING id, name`, id, name, nowIso()).first();
  if (!made) return apiErr('name_taken', 'There is already a society with that name.', 409);
  await env.DB.batch([...may.map(k => caTick(env, id, k, c.session)), caLog(env, id, { name: 'Leaderboard support', support: true }, 'Set up this society')]);
  const res = await caFirstAdmin(c, made, b.admin);
  // The society is there whatever became of the invitation, which can be sent again
  return res.ok ? res : apiOk({ club: made, invited: false });
}
const caTick = (env, id, kind, session) => cupRun(env, `INSERT OR IGNORE INTO access_grants (holder, holder_id, kind, source, given_by, at) VALUES ('club', ?, ?, 'manual', ?, ?)`, id, kind, session.who, nowIso());
async function caSocietyInvite(c) {
  const club = await caReady(c.env) && await caSociety(c.env, c.m[0]);
  if (!club) return caNone();
  const { body: b } = await readJson(c.request), wrong = caPersonWrong(b);
  return wrong ? caBad(wrong) : caFirstAdmin(c, club, b);
}
async function caSocietyAccess({ request, env, m, session }) {
  const { body: b } = await readJson(request), club = await accessReady(env) && await caSociety(env, m[0]);
  if (!club) return caNone();
  if (!Object.hasOwn(ACCESS, b?.kind ?? '') || typeof b.on !== 'boolean') return caBad('Send { kind, on }.');
  await env.DB.batch([b.on ? caTick(env, club.id, b.kind, session) : cupRun(env, `DELETE FROM access_grants WHERE holder = 'club' AND holder_id = ? AND kind = ?`, club.id, b.kind),
    caLog(env, club.id, { name: 'Leaderboard support', support: true }, 'Changed what the society may start', `${ACCESS[b.kind].title} ${b.on ? 'on' : 'off'}`)]);
  return apiOk({ access: accessKinds(await accessOf(env, 'club', club.id)) });
}
