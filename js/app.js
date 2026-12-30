// ================================================================
// LEADERBOARD - app.js  (v3.2 · build 20261027a)
window.APP_BUILD = '20261230b';
let _cardOpenPi = -1;
let _afterScorer = null, _scorerGateSkip = false;
// If the scorer hasn't chosen their tee yet, open their card first and run `fn` after Confirm/Cancel
function _gateScorer(fn) {
  if (_scorerGateSkip) { _scorerGateSkip = false; return false; }
  const pi = setup.players.findIndex(q => q.name && q.isScorer);
  const sp = setup.players[pi];
  const tees = allCourses?.find(c => c.id === setup.courseId)?.tees ?? [];
  if (!sp || tees.length < 2 || (sp.teeChosen && sp.teeCourseId === setup.courseId)) return false;
  sp._draftTee = undefined; sp._draftSrc = undefined;
  _cardOpenPi = pi; _afterScorer = fn;
  renderSetupPlayerList();
  document.querySelector('#setup-player-list .pp-card.pp-paired')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return true;
}
// Debug helper: window._navHist() prints screen navigation history
window._navHist = () => {
  try {
    const h = JSON.parse(sessionStorage.getItem('_nav_hist') || '[]');
    console.table(h.map(e => ({ screen: e.id, time: new Date(e.t).toLocaleTimeString() })));
    return h.map(e => e.id).join(' → ');
  } catch { return 'no history'; }
};

// UI controller. Imports data.js (Supabase) and game.js (engine).
// ================================================================

import {
  authSignIn, authSignUp, authSignOut,
  authForgotPassword, authUpdatePassword, authOnStateChange, authGetUser,
  profileLoad, profileSave, profileFindByEmail, profileFindByUsername,
  coursesLoadAll, courseLoadById, courseSave, courseDelete, coursesEnsureDefaults, courseSubmitToLibrary, coursesSync,
  playersShareExport, playersShareImport,
  roundCreate, roundSaveState, roundPlayerClaimScorer, roundComplete, roundAbandon, roundReactivate, roundDelete,
  roundsLoadActive, roundLoadById, roundsLoadHistory,
  roundPlayersSave, roundPlayersLoad,
  pushSubscriptionSave, pushSubscriptionsLoadForUser, pushSubscriptionDelete,
  friendsLoad, friendRequestsLoadPending,
  guestProfileCreate, guestProfileUpdate, guestProfileLinkEmail, guestProfileDelete,
  guestProfilesFindUnnamed,
  friendRequestSend, friendRequestAccept, friendRequestDecline, friendRemove,
  smsInviteCreate, gameInviteLoad, gameInvitesPollPending, gameInvitesLoadHistory, smsInviteLookup, smsInviteAccept,
  smsInvitesDeleteMany, invitesForRoundLoad, invitesForTournamentRoundLoad,
  smsBuildInviteLink, smsBuildMessage,
  realtimeSubscribeRound, realtimeBroadcastRound, realtimeSubscribeFriendRequests, realtimeSubscribeGameInvites, realtimeUnsubscribe,
  realtimeSubscribeTournament,
  challengeCreate, challengeUpdate, challengesLoadPending, realtimeSubscribeChallenges,
  exportBackup, importBackup,
  competitionCreate, competitionFindBySharedId,
  MULTI_USER,
} from '../provider.js?v=20261230b';

import { followSetup, isProvisional, cardOf } from './course-sync.js?v=20261230b';
import { TEE_COLOURS, readColour, teePill, teeTag, teeOfCard, paintSelect } from './tee-pill.js?v=20261230b';
import { courseList } from './course-list.js?v=20261230b';
import { BADGE, badgeHtml, createCourseCheck } from './course-check.js?v=20261230b';
import {
  FORMAT_LABELS, FORMAT_DESCS, FORMAT_MIN_PLAYERS, formatsForPlayerCount,
  calcHandicaps, strokesOnHole, indivStrokesOnHole,
  stablefordPoints, matchPlayStatus, matchPlayIsOver,
  buildInitialState, processHole, editHole,
  getResultSummary, buildScorecardRows,
  greensomesPairHandicap, foursomedPairHandicap,
  buildMultiGroupLeaderboard,
  texasTeamHandicap,
  gpsDistanceYards, buildSideCompResults,
  combinedScoreUsesNet, best2Counting, betterBallCounting, split6Totals, shortNames,
  pairTotalsMode, isScramblePairTotals, isScrambleMatch, pairShotsOnHole, concededHole,
  isOwnBallPairs, isShamblePairs, isBestTwoTeam, usesFullHandicap, drivesUsed,
  wolfOnHole, openWolfHole, wolfRecord, LONE_WOLF, BLIND_WOLF, underPar,
  rowanBefore, rowanScores, rowanRecord, rowanState, rowanLevel, rowanPlayoff,
  holeNo, holeIndex, fromHole, toCardOrder,
} from '../scoring.js?v=20261230b';
import { boardModel, boardHtml, holeDetail, shortInitials } from './board.js?v=20261230b';
import { packRound, slimState } from './round-link.js?v=20261230b';
import { GAMES, gameById, gameOfRound, gameChoices, choicesOf, isScramble, isPairsGame } from './formats.js?v=20261230b';
import { createSetup, openRules, settingsLine, courseRow, WOLF_LOGO } from './setup.js?v=20261230b';
import { createTournaments, tournamentFromLocation, keepPending, peekPending, RYDER_RULES } from './tournament.js?v=20261230b';
import { scanQr, leaderboardCode } from './scan.js?v=20261230b';
import { createUpdater } from './update.js?v=20261230b';
import { createInstall } from './install.js?v=20261230b';
import { idbSave, idbSaveSeq, idbLoad, idbMarkClean, idbClear, idbGetDirty, tournaments as idbTournaments, settings as idbSettings } from '../db.js?v=20261230b';
import {
  ensureCloudIdentity, syncCloudProfile, cloudIdentity, createFriendInvite, resolveInvite,
  acceptFriendInvite, listCloudFriends, removeCloudFriend, normaliseInviteCode,
  inviteFromLocation, setPendingInvite, peekPendingInvite, clearPendingInvite,
  getCloudMe, createRecoveryCode, redeemRecoveryCode,
  revokeCloudDevice, addRecoveryEmail, removeRecoveryEmail, checkRecoveryEmailLink, verifyRecoveryEmail, startEmailRecovery,
  redeemEmailRecovery, createTransferCode, redeemTransferCode, exportCloudAccount, deleteCloudAccount,
  takeRecoveryParams, deleteCloudBackup, cloudHealth, requestCourse, myCourses, checkCourse, reportCourse,
} from './cloud.js?v=20261230b';
import {
  configureCloudBackup, startCloudBackup, backupNow, backupSoon, backupState, backupStatusText,
  cloudBackupInfo, fetchVerifiedCloudBackup, applyCloudRestore, holdForRestore, clearBackupState,
  stopCloudBackup, resumeCloudBackup,
} from './cloud-backup.js?v=20261230b';


// ================================================================
// PLAYER COLOURS
// ================================================================
const P_HEX = ['#067a45','#2563a8','#b4532a','#6b4fb0'];

// One-time recovery codes that arrived in the URL (read and stripped at startup).
let _linkRecovery = {};

function pHex(i) { return P_HEX[i] ?? P_HEX[0]; }
// In a Ryder Cup match the first half of the card is Blue and the rest is Red
function _sideHex(state, i, rows) { return state?.tourn?.cup || gameState?.tourn?.cup ? (i < rows / 2 ? '#1b4fa3' : '#b3202c') : pHex(i); }

// ================================================================
// PUSH NOTIFICATIONS
// ================================================================

const VAPID_PUBLIC_KEY = 'BEWv5mCYwxGTuobtK7RXYt8eCjDB-fEJQUAfaqRv-iFeL8K4x37Hh4VsD9UKBges4YmtUvGoHgQCB6WAc1Taih8';

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  // Non-blocking — if sw.js doesn't exist yet, silently skip
  try {
    const res = await fetch('/sw2.js', { method: 'HEAD' }).catch(() => null);
    if (!res || !res.ok) { console.log('[sw] sw2.js not found, skipping'); return null; }
    const reg = await navigator.serviceWorker.register('/sw2.js?v=20261030s');
    console.log('[sw] registered', reg.scope);
    return reg;
  } catch (err) {
    console.warn('[sw] registration failed (non-fatal)', err);
    return null;
  }
}

async function subscribeToPush(userId) {
  if (!('PushManager' in window)) return; // not supported
  try {
    const reg = await navigator.serviceWorker.ready;
    // Check existing subscription
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      // Request permission first
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        console.log('[push] permission denied');
        return;
      }
      sub = await reg.pushManager.subscribe({
        userVisibleOnly:      true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    // Save to Supabase
    await pushSubscriptionSave(userId, {
      endpoint: sub.endpoint,
      keys: {
        p256dh: arrayBufferToBase64(sub.getKey('p256dh')),
        auth:   arrayBufferToBase64(sub.getKey('auth')),
      },
    });
    console.log('[push] subscribed and saved');
  } catch (err) {
    console.warn('[push] subscribe failed', err);
  }
}

async function sendPushToUser(recipientProfileId, payload) {
  try {
    const subs = await pushSubscriptionsLoadForUser(recipientProfileId);
    if (!subs.length) return;

    const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ6a25qcWpud25mdXlmanJnYWNmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxODIxNjgsImV4cCI6MjA5NTc1ODE2OH0.Hy-eeXpw9yv_b3LpobYFrfEZ6OwW55dHIZc4G0pPA1k';

    await Promise.allSettled(subs.map(async sub => {
      const res = await fetch('/api/send-push', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${ANON}`,
        },
        body: JSON.stringify({
          subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        }),
      });
      if (res.status === 410) {
        // Subscription expired — clean up
        await pushSubscriptionDelete(sub.endpoint);
      }
    }));
  } catch (err) {
    console.warn('[push] sendPushToUser failed', err);
  }
}

// Utility — convert VAPID key
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw     = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

function arrayBufferToBase64(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

// ================================================================
// APP STATE
// ================================================================
let currentUser    = null;
let currentProfile = null;
let allCourses     = [];
let allFriends     = [];

const setup = {
  category:        null,
  scoring:         null,
  get format() { return this.scoring; },
  courseId:        null,
  teeIdx:          0,
  holes:           18,
  numPlayers:      2,
  numGroups:       1,
  playersPerGroup: null,
  gameDate:        null,
  weather:         '',
  players:         [],
  pairs:           [],
  tournamentId:       null, // set when starting a tournament round
  tournRoundNumber:   null,
};

let roundId    = null;

// ================================================================
// SAVE-STATUS INDICATOR (Stage 1 — reliable persistence)
// ================================================================
// Monotonically increasing counter — each hole confirmation gets a
// higher seq than the last.  idbSaveSeq() uses this to prevent an
// older async write from overwriting a newer one.
let _saveSeq = 0;
function _nextSeq() { return ++_saveSeq; }

// Three states: 'saving' | 'saved' | 'failed'
let _saveStatusTimer = null;
function _setSaveStatus(state, retryFn) {
  const el    = document.getElementById('game-save-status');
  const dot   = document.getElementById('game-save-dot');
  const label = document.getElementById('game-save-label');
  if (!el || !dot || !label) return;

  clearTimeout(_saveStatusTimer);
  el.style.display = 'flex';
  el.onclick = null;

  // CSS colours the pill from data-state; 'error' is also read by the Stage 3 guard
  if (state === 'saving') {
    el.dataset.state  = 'saving';
    label.textContent = 'Saving…';
  } else if (state === 'saved') {
    el.dataset.state  = 'saved';
    label.textContent = 'Saved';
    _saveStatusTimer = setTimeout(() => { el.style.display = 'none'; }, 3000);
  } else if (state === 'failed') {
    el.dataset.state  = 'error';
    label.textContent = 'Save failed, retry';
    if (retryFn) el.onclick = () => { el.onclick = null; retryFn(); };
  }
}

// ================================================================
// CLOUDFLARE SYNC WORKER — game sharing, profile sharing, scores
// ================================================================
const SYNC_WORKER_URL = 'https://leaderboardsync.sw-77d.workers.dev';

/**
 * Low-level fetch wrapper — adds CORS headers + JSON parsing.
 */
async function _workerFetch(path, method = 'GET', body = null) {
  const url = SYNC_WORKER_URL + path;
  console.log('[_workerFetch]', method, url);
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(url, opts);
  console.log('[_workerFetch] status=', r.status, 'ok=', r.ok);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('[_workerFetch] error body:', data); throw new Error(data.error || `HTTP ${r.status}`); }
  return data;
}

// ── CF Player Profiles ───────────────────────────────────────────
// Local storage key: 'lb-player-profile'
// Shape: { id (UUID = write token), alias, name, handicapIndex, createdAt }
//
// The UUID never leaves the device except in PUT request bodies where it
// proves ownership.  Aliases (e.g. STEVE-4821) are safe to share verbally.

const CF_PROFILE_KEY = 'lb-player-profile';

/** Load the local CF profile record, or null if not yet created. */
function _cfProfileLoad() {
  try {
    const raw = localStorage.getItem(CF_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/** Persist the CF profile record locally. */
function _cfProfileSave(profile) {
  try { localStorage.setItem(CF_PROFILE_KEY, JSON.stringify(profile)); } catch {}
}

/**
 * Ensure this device has a CF player profile.
 * - If local record exists and is already synced to CF, return it.
 * - If no local record, create one on CF (using the user's name + hcp) and save locally.
 * - If local record exists but CF returns 404, re-create it.
 * Never throws — all failures are silent so as not to block app startup.
 */
async function ensureCFProfile() {
  // Only run once per session to avoid repeated CF calls
  if (ensureCFProfile._done) return _cfProfileLoad();
  ensureCFProfile._done = true;

  try {
    let local = _cfProfileLoad();

    if (local?.id) {
      // Verify it still exists on CF (quick GET)
      try {
        const remote = await _workerFetch(`/player/${local.id}`);
        // Sync name if CF has a bad/missing value (was created before profile loaded)
        const currentName = currentProfile
          ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
          : '';
        const nameBad = !remote.name || remote.name.trim() === '' || /^player$/i.test(remote.name.trim());
        // Sync handicap if it differs from what's on CF
        const currentHcp = currentProfile?.hcp ?? null;
        const hcpChanged = currentHcp !== null && currentHcp !== remote.handicapIndex;
        if ((nameBad && currentName) || hcpChanged) {
          const patch = { id: local.id };
          if (nameBad && currentName) patch.name = currentName;
          if (hcpChanged) patch.handicapIndex = currentHcp;
          await _workerFetch(`/player/${local.id}`, 'PUT', patch);
          if (patch.name) local = { ...local, name: patch.name };
          if (patch.handicapIndex !== undefined) local = { ...local, handicapIndex: patch.handicapIndex };
          _cfProfileSave(local);
        }
        return local;
      } catch (e) {
        if (!e.message?.includes('404')) throw e;
        // 404 — profile missing on CF, fall through to create
      }
    }

    // Build name from local Supabase profile
    const name = currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : '';
    const handicapIndex = currentProfile?.hcp ?? null;

    // If we still don't have a real name, don't mark _done — retry next session
    // so the profile gets a proper name once the user's profile loads.
    if (!name) {
      ensureCFProfile._done = false;
      return null;
    }

    const created = await _workerFetch('/player', 'POST', { name, handicapIndex });
    // created = { id, alias, name, handicapIndex }
    const newLocal = { ...created, createdAt: new Date().toISOString() };
    _cfProfileSave(newLocal);
    console.log('[CF] Profile created:', newLocal.alias);
    return newLocal;
  } catch (err) {
    console.warn('[CF] ensureCFProfile failed (non-fatal):', err.message);
    return _cfProfileLoad();
  }
}

/**
 * After the user saves their Supabase profile (name or hcp changed),
 * push the change to CF too if a CF profile exists.
 */
async function syncHcpToCF(newHcp) {
  try {
    const local = _cfProfileLoad();
    if (!local?.id) return;
    await _workerFetch(`/player/${local.id}`, 'PUT', { id: local.id, handicapIndex: newHcp });
    _cfProfileSave({ ...local, handicapIndex: newHcp });
  } catch (err) {
    console.warn('[CF] syncHcpToCF failed (non-fatal):', err.message);
  }
}

/**
 * Add a friend from their CF profile object.
 * Stores in local guest profiles (allFriends).
 */
async function _addFriendFromCFProfile(profile) {
  if (!profile) throw new Error('Profile not found');
  const rawName   = (profile.name ?? '').trim();
  const nameParts = rawName ? rawName.split(/\s+/) : [];
  await guestProfileCreate(currentUser?.id ?? null, {
    name:       rawName || '',
    first_name: nameParts[0] || null,
    last_name:  nameParts.slice(1).join(' ') || null,
    hcp:        profile.handicapIndex ?? null,
    cfProfileId: profile.id,
    cfAlias:     profile.alias,
  });
  allFriends = await friendsLoad(currentUser?.id ?? null);
}

// ── Game sharing ─────────────────────────────────────────────────

/**
 * Publish current game setup to the Worker.
 * Returns { code, expiresAt }.
 */
async function shareGameSetup({ ttlHours = 48, expiresAt = null, name = null } = {}) {
  const course = allCourses.find(c => c.id === setup.courseId) ?? null;
  const tee    = course?.tees?.[setup.teeIdx] ?? null;
  if (!course || !tee) throw new Error('No course/tee selected');

  const payload = {
    course: {
      name:     course.name,
      location: course.location ?? null,
      sharedId: course.sharedId ?? null, version: course.version ?? 1,
      // The chosen tee first. A provisional course can't be fetched by the others, so all of it goes along.
      ...(course.provisional ? { provisional: true } : {}),
      tees: (course.provisional ? [tee, ...course.tees.filter(t => t !== tee)] : [tee]).map(t => ({
        name: t.name, color: t.color, par: t.par, si: t.si, yards: t.yards ?? null,
        courseRating: t.courseRating ?? null, slopeRating: t.slopeRating ?? null })),
    },
    format: {
      type:       setup.scoring     ?? setup.format ?? 'stableford',
      teeIdx:     0,
      groups:     setup.numGroups   ?? setup.groups ?? 1,
      holesCount: setup.holes       ?? setup.holesCount ?? 18,
    },
    players:   (setup.players ?? []).map(p => ({
      name:      p.name,
      index:     p.hcpIndex   ?? null,
      courseHcp: p.courseHandicap ?? null,
    })),
    name:      name ?? null,
    organiser: currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : null,
    ...(expiresAt ? { expiresAt } : { ttlHours }),
  };

  return _workerFetch('/game', 'POST', payload);
}

/**
 * Fetch a game by code.
 * Returns the full game record or throws.
 */
async function fetchGameByCode(code) {
  return _workerFetch(`/game/${code.toUpperCase()}`);
}

/**
 * The course somebody else's game or code is played on: the one already here, or a copy of theirs.
 * A provisional course is matched by its id only, because a namesake may have another card.
 */
async function _courseFromOthers(c, via = null) {
  const same = c.sharedId ? allCourses.find(x => x.sharedId === c.sharedId) : null;
  const here = same ?? (c.provisional ? null : allCourses.find(x => !x.provisional && x.name.toLowerCase() === c.name.toLowerCase()));
  // Their card may have been corrected since this copy came
  const older = same?.provisional && !same.mine && (c.version ?? 1) > (same.version ?? 1) && (c.tees?.length ?? 0) >= same.tees.length;
  if (here && !older) return here;
  const id = await courseSave({
    id: older ? same.id : undefined, name: c.name, location: c.location ?? '', tees: c.tees ?? [], isDefault: false,
    ...(c.provisional && c.sharedId ? { sharedId: c.sharedId, version: c.version ?? 1, provisional: true, viaGame: via ?? 'code' } : {}),
  });
  allCourses = await coursesLoadAll();
  return allCourses.find(x => x.id === id);
}

/**
 * Import a fetched game record into the current setup.
 * Saves the course locally if not already present.
 */
async function importGameRecord(rec) {
  const courseData = rec.course;
  if (!courseData) throw new Error('No course in game record');

  // Find or create course
  const course = await _courseFromOthers(courseData, rec.code ?? null);

  // Match tee by name
  const teeIdx = course.tees?.findIndex(
    t => t.name.toLowerCase() === (courseData.tees?.[0]?.name ?? '').toLowerCase()
  ) ?? 0;

  setup.courseId = course.id;
  setup.teeIdx   = teeIdx >= 0 ? teeIdx : 0;
  setup.scoring  = rec.format?.type      ?? 'stableford';
  setup.numGroups = rec.format?.groups    ?? 1;
  setup.holes    = rec.format?.holesCount ?? 18;

  // Pre-fill players if provided and slots are empty
  if (rec.players?.length > 0 && (!setup.players || setup.players.every(p => !p.name))) {
    setup.players = rec.players.map(p => ({
      name:            p.name ?? '',
      hcpIndex:        p.index ?? 0,
      courseHandicap:  p.courseHcp ?? null,
      groupNumber:     1,
      profileId:       null,
      isScorer:        false,
    }));
  }
}

// ── Profile sharing ───────────────────────────────────────────────

/** Publish current profile as a 24-hour share code. Returns { code }. */
async function shareProfile() {
  if (!currentProfile) throw new Error('No profile loaded');
  const payload = {
    name:       `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim(),
    index:      currentProfile.hcp ?? null,
    homeCourse: currentProfile.home_course ?? null,
    courseHcp:  currentProfile.course_hcp  ?? null,
  };
  return _workerFetch('/profile', 'POST', payload);
}

/** Fetch a profile by 6-character code. Returns profile record. */
async function fetchProfileByCode(code) {
  return _workerFetch(`/profile/${code.toUpperCase()}`);
}

// ── Score upload ──────────────────────────────────────────────────

/**
 * Upload completed round scores for the game code stored in the
 * current setup.  Called at end of round.
 * @param {string} gameCode  — the 6-char code used to set up this game
 * @param {Array}  roundsArr — array of { round, group, players:[...] }
 */
async function uploadScores(gameCode, roundsArr) {
  return _workerFetch(`/scores/${gameCode.toUpperCase()}`, 'PUT', { rounds: roundsArr });
}

/**
 * Build scores payload from current gameState and push to Worker.
 * btn — the button element to show feedback on.
 */
async function pushScoresToCloud(btn) {
  // Use the same code resolution as the leaderboard: gameState.gameCode → localStorage → tournState
  let code = null;
  try { code = _lbGetCode(); } catch {}
  if (!code) try { code = localStorage.getItem('lb-game-code'); } catch {}
  console.log('[push] code=', code, 'gameState.gameCode=', gameState?.gameCode, 'gameState?', !!gameState);
  if (!code) {
    // No game code yet — open the share modal so they can generate one, then push
    openShareGameModal().catch(() => {});
    return;
  }
  // Embed code in gameState so it persists in history
  if (gameState) gameState.gameCode = code;
  if (btn) { btn.textContent = 'Pushing…'; btn.disabled = true; }
  try {
    const allStates = gameState.allGroupStates?.length > 1 ? gameState.allGroupStates : [gameState];
    const isStroke = (gs => (gs.format?.type ?? gs.scoring ?? 'stableford') === 'stroke')(gameState);
    // Use a stable groupId derived from sorted player names so two independent
    // devices pushing to the same game code don't collide on group: 1
    const makeGroupId = (gs) => (gs.names ?? []).slice().sort().join('|').toLowerCase().replace(/[^a-z0-9|]/g, '').slice(0, 40) || String(Date.now());
    // Hub tournaments store the round number on gameState directly; fall back to
    // the legacy lb-tourn-state for UUID tournaments.
    const tournRound = gameState?._hubTournRound
      ?? (() => { try { const ts = _tournState(); return (ts.active && ts.currentRound > 0) ? ts.currentRound : 1; } catch { return 1; } })();
    const rounds = allStates.map((gs, gi) => ({
      round: tournRound,
      group: makeGroupId(gs),
      players: (gs.names ?? []).map((nm, pi) => {
        const log      = gs.log ?? [];
        const grosses  = log.map(e => e.grosses?.[pi] ?? 0);
        const nets     = log.map(e => e.nets?.[pi] ?? e.grosses?.[pi] ?? 0);
        const pts      = log.reduce((sum, e) => sum + (e.holePts?.[pi] ?? e.sbPts?.[pi] ?? (gs.format === 'daytona' ? (pi < 2 ? e.holePtsA : e.holePtsB) : 0)), gs.format === 'rowan' ? rowanScores(gs)[pi] : 0);
        const grossTot = grosses.reduce((s, v) => s + v, 0);
        const netTot   = nets.reduce((s, v) => s + v, 0);
        const holesPlayed = log.length; // one entry per hole logged
        const playerId = gs.playerProfileIds?.[pi] ?? null;
        const rec = { name: nm, hcp: gs.hdcps?.[pi] ?? 0, scores: grosses, nets, grossTotal: grossTot, netTotal: netTot, pts, total: isStroke ? netTot : pts, holesPlayed };
        if (playerId) rec.playerId = playerId;
        return rec;
      }),
    }));
    await uploadScores(code, rounds);
    _lastSharedAt = new Date();
    if (btn) { btn.textContent = '✓ Pushed!'; btn.style.color = '#48bb78'; setTimeout(() => restorePushBtn(btn), 2500); }
  } catch (e) {
    if (btn) { btn.textContent = '✗ Failed — retry?'; setTimeout(() => restorePushBtn(btn), 2500); }
  } finally {
    if (btn) btn.disabled = false;
  }
}

function restorePushBtn(btn) {
  btn.textContent = 'Push Scores to Leaderboard';
  btn.style.color = '';
}

/**
 * Update all hero-banner game-code pills across setup screens and the
 * scoring screen. Call whenever a code is set or cleared.
 * @param {string|null} code
 */
function updateHeroCodePills(code) {
  const ids = ['hero-code-pill-1','hero-code-pill-2','hero-code-pill-3','hero-code-pill-home'];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (code) {
      el.textContent = code;
      el.style.display = '';
    } else {
      el.style.display = 'none';
    }
  }
  // Also update the scoring screen pill (different element, different style)
  const gamePill = document.getElementById('game-code-pill');
  if (gamePill) {
    if (code) {
      gamePill.textContent = code;
      gamePill.style.display = '';
    } else {
      gamePill.style.display = 'none';
    }
  }
}

// ── UI helpers ────────────────────────────────────────────────────

/**
 * Show the "Share Game" modal — generates a game code and displays it
 * with a live URL and expiry options.
 */
async function openShareGameModal({ expiresAt = null, ttlHours = 48, name = null } = {}) {
  // Build or reuse modal
  let modal = document.getElementById('modal-share-game');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-share-game';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box" style="max-width:360px;padding:1.5rem;text-align:center;">
        <h3 style="margin:0 0 0.25rem;font-size:1.1rem;">Multi-group Scorecard</h3>
        <p id="share-game-status" style="color:var(--text-muted,#607168);font-size:0.85rem;margin:0 0 1rem;">
          Generating code…
        </p>
        <div id="share-game-code" style="font-size:2.5rem;font-weight:800;letter-spacing:0.2em;
          color:var(--gold);margin:0.5rem 0 0.25rem;"></div>
        <div id="share-game-expiry" style="font-size:0.75rem;color:#555;
          margin-bottom:1rem;"></div>
        <div style="font-size:0.78rem;color:var(--text-muted,#607168);line-height:1.4;margin-bottom:1rem;">
          Share this code with other groups so everyone's scores show on the leaderboard together.
        </div>
        <div style="margin-bottom:0.75rem;">
          <label style="font-size:0.8rem;color:var(--text-muted,#607168);">Expiry</label>
          <select id="share-game-expiry-sel" style="
            display:block;width:100%;margin-top:0.35rem;
            background:#fff;border:1px solid var(--gold-border,rgba(6,122,69,0.35));
            color:#1a1a1a;border-radius:0.5rem;padding:0.5rem 0.75rem;font-size:0.9rem;">
            <option value="48">48 hours (default)</option>
            <option value="168">1 week</option>
            <option value="720">30 days</option>
            <option value="2160">90 days</option>
            <option value="8760">1 year</option>
            <option value="custom">Pick a date…</option>
          </select>
          <input type="date" id="share-game-expiry-date" style="
            display:none;width:100%;margin-top:0.35rem;
            background:#fff;border:1px solid var(--gold-border,rgba(6,122,69,0.35));
            color:#1a1a1a;border-radius:0.5rem;padding:0.5rem 0.75rem;font-size:0.9rem;">
        </div>
        <button id="share-game-close" class="btn btn-ghost" style="width:100%;">Close</button>
      </div>`;
    document.body.appendChild(modal);

    document.getElementById('share-game-close').addEventListener('click', () => modal.classList.remove('open'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });
    document.getElementById('share-game-expiry-sel').addEventListener('change', e => {
      const dateInput = document.getElementById('share-game-expiry-date');
      dateInput.style.display = e.target.value === 'custom' ? 'block' : 'none';
    });
  }

  modal.classList.add('open');
  const statusEl  = document.getElementById('share-game-status');
  const codeEl    = document.getElementById('share-game-code');
  const expiryEl  = document.getElementById('share-game-expiry');

  codeEl.textContent    = '…';
  expiryEl.textContent  = '';
  statusEl.textContent  = 'Generating code…';

  try {
    const result = await shareGameSetup({ ttlHours, expiresAt, name });
    const code    = result.code;
    const exp     = new Date(result.expiresAt);

    codeEl.textContent   = code;
    expiryEl.textContent = `Expires ${exp.toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' })}`;
    statusEl.textContent = 'Share this code with your group';

    // Store for score upload later, and embed in gameState for history
    try { localStorage.setItem('lb-game-code', code); } catch {}
    if (gameState) gameState.gameCode = code;
    updateHeroCodePills(code);

  } catch (err) {
    codeEl.textContent   = '–';
    statusEl.textContent = '❌ ' + (err.message ?? 'Could not generate code');
  }
}

/**
 * Show the "Join Tournament" modal — code input + active/recent tournaments.
 * On success, imports course + format into setup.
 */
function openJoinGameModal() {
  // Always rebuild so tournament state is fresh
  const existing = document.getElementById('modal-join-game');
  if (existing) existing.remove();

  const ts = _tournState();
  const hasActiveTournament = ts.active && ts.code && ts.code !== '__error__';

  // Build active tournament section
  let tournSection = '';
  if (hasActiveTournament) {
    const roundsLeft = ts.rounds - ts.currentRound;
    const statusText = roundsLeft > 0
      ? `Round ${ts.currentRound} of ${ts.rounds} · ${roundsLeft} round${roundsLeft !== 1 ? 's' : ''} remaining`
      : `All ${ts.rounds} round${ts.rounds !== 1 ? 's' : ''} complete`;
    const canStartNext = ts.currentRound < ts.rounds;

    tournSection = `
      <div style="border:1px solid rgba(6,122,69,0.35);border-radius:0.6rem;padding:0.85rem;margin-bottom:1rem;text-align:left;background:rgba(6,122,69,0.06);">
        <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.35rem;">
          <span style="font-size:1rem;">🏆</span>
          <span style="font-weight:700;font-size:0.9rem;color:var(--text);">Active Tournament</span>
          <span style="margin-left:auto;font-family:monospace;font-size:0.85rem;font-weight:800;letter-spacing:0.12em;color:var(--gold);">${ts.code}</span>
        </div>
        <div style="font-size:0.78rem;color:var(--muted,#607168);margin-bottom:0.75rem;">${statusText}</div>
        <div style="display:flex;flex-direction:column;gap:0.45rem;">
          <button id="join-modal-rejoin-btn" class="btn" style="width:100%;padding:0.55rem 0.75rem;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);color:var(--text);font-size:0.88rem;text-align:left;display:flex;align-items:center;gap:0.5rem;border-radius:0.45rem;">
            <span style="font-size:1.1rem;">🔄</span><span>Rejoin current game</span>
          </button>
          ${canStartNext ? `<button id="join-modal-next-round-btn" class="btn" style="width:100%;padding:0.55rem 0.75rem;background:rgba(6,122,69,0.12);border:1px solid rgba(6,122,69,0.4);color:var(--gold);font-size:0.88rem;text-align:left;display:flex;align-items:center;gap:0.5rem;border-radius:0.45rem;">
            <span style="font-size:1.1rem;">▶</span><span>Start Round ${ts.currentRound + 1} of ${ts.rounds}</span>
          </button>` : ''}
          <button id="join-modal-live-btn" class="btn" style="width:100%;padding:0.55rem 0.75rem;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);color:var(--text);font-size:0.88rem;text-align:left;display:flex;align-items:center;gap:0.5rem;border-radius:0.45rem;">
            <span style="font-size:1.1rem;">📊</span><span>Go to Live Leaderboard</span>
          </button>
        </div>
      </div>`;
  }

  const modal = document.createElement('div');
  modal.id = 'modal-join-game';
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal-box" style="max-width:340px;padding:1.5rem;text-align:center;">
      <h3 style="margin:0 0 0.25rem;font-size:1.1rem;">Join Tournament</h3>
      <p style="color:var(--text-muted,#607168);font-size:0.85rem;margin:0 0 1rem;line-height:1.5;">
        Enter a code to join a game, or continue your tournament below
      </p>
      ${tournSection}
      <input id="join-game-input" maxlength="6" autocomplete="off" spellcheck="false"
        placeholder="Enter 6-char code"
        style="display:block;width:100%;background:#f3f7f4 !important;
          border:1px solid rgba(6,122,69,0.5);
          color:#f0f4f8 !important;border-radius:0.5rem;padding:0.65rem 0.75rem;
          font-size:1.4rem;font-weight:700;letter-spacing:0.2em;text-align:center;
          text-transform:uppercase;margin-bottom:0.75rem;outline:none;
          -webkit-text-fill-color:#f0f4f8 !important;">
      <div id="join-game-status" style="font-size:0.82rem;color:var(--text-muted,#607168);
        min-height:1.2em;margin-bottom:0.75rem;"></div>
      <div style="display:flex;gap:0.5rem;">
        <button id="join-game-btn" class="btn btn-gold" style="flex:1;" disabled>Join</button>
        <button id="join-game-close" class="btn btn-ghost" style="flex:0 0 auto;padding:0.5rem 1rem;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const inp    = document.getElementById('join-game-input');
  const btn    = document.getElementById('join-game-btn');
  const status = document.getElementById('join-game-status');

  document.getElementById('join-game-close').addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });

  // Active tournament action buttons
  document.getElementById('join-modal-rejoin-btn')?.addEventListener('click', () => {
    modal.classList.remove('open');
    // If game is already live in memory, go straight back to scoring
    if (gameState) {
      enterGameScreen();
      return;
    }
    // Otherwise let the home screen's Active Games recovery card handle it
    // (it reads IndexedDB + lb-game-state-cache and offers resume)
    showHome();
  });

  document.getElementById('join-modal-next-round-btn')?.addEventListener('click', () => {
    modal.classList.remove('open');
    tournNewRound();
  });

  document.getElementById('join-modal-live-btn')?.addEventListener('click', () => {
    modal.classList.remove('open');
    openLiveLeaderboard();
  });

  inp.addEventListener('input', () => {
    const v = inp.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    inp.value = v;
    btn.disabled = v.length !== 6;
    status.textContent = '';
  });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !btn.disabled) btn.click(); });

  btn.addEventListener('click', async () => {
    const code = inp.value.toUpperCase().slice(0, 6);
    if (code.length !== 6) return;
    btn.disabled = true;
    btn.textContent = '⏳';
    status.textContent = 'Looking up code…';
    try {
      const rec = await fetchGameByCode(code);
      await importGameRecord(rec);

      // Store for later score upload, and embed in gameState for history
      try { localStorage.setItem('lb-game-code', code); } catch {}
      if (gameState) gameState.gameCode = code;

      status.textContent = `Joined: ${rec.course?.name ?? 'game'}`;
      modal.classList.remove('open');

      // Re-render course select to reflect imported course
      await populateCourseSelect();
      showScreen('screen-setup-course');

    } catch (err) {
      status.textContent = '❌ ' + (err.message ?? 'Code not found');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Join';
    }
  });

  modal.classList.add('open');
  setTimeout(() => inp?.focus(), 100);
}

/**
 * Show the "Share Profile" modal — generates a 24h code.
 */
async function openShareProfileModal() {
  let modal = document.getElementById('modal-share-profile');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-share-profile';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box" style="max-width:320px;padding:1.5rem;text-align:center;">
        <h3 style="margin:0 0 0.25rem;font-size:1.1rem;">Share My Profile</h3>
        <p id="share-profile-status" style="color:var(--text-muted,#607168);font-size:0.85rem;
          margin:0 0 0.75rem;line-height:1.5;">Generating code…</p>
        <div id="share-profile-code" style="font-size:2.5rem;font-weight:800;letter-spacing:0.2em;
          color:var(--gold);margin:0.5rem 0;"></div>
        <div style="font-size:0.75rem;color:var(--text-muted,#607168);margin-bottom:1rem;">
          Valid for 24 hours
        </div>
        <button id="share-profile-copy" class="btn btn-gold" style="width:100%;margin-bottom:0.5rem;">
          Copy Code
        </button>
        <button id="share-profile-close" class="btn btn-ghost" style="width:100%;">Close</button>
      </div>`;
    document.body.appendChild(modal);
    document.getElementById('share-profile-close').addEventListener('click', () => modal.classList.remove('open'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });
  }

  modal.classList.add('open');
  const statusEl = document.getElementById('share-profile-status');
  const codeEl   = document.getElementById('share-profile-code');
  const copyBtn  = document.getElementById('share-profile-copy');
  codeEl.textContent = '…';

  try {
    const result = await shareProfile();
    const code = result.code;
    codeEl.textContent   = code;
    statusEl.textContent = 'Give this code to a friend — they can add you to their friends list';

    copyBtn.onclick = async () => {
      try { await navigator.clipboard.writeText(code); }
      catch { _showCopy('Profile code', code); return; }
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy Code'; }, 2000);
    };
  } catch (err) {
    codeEl.textContent   = '–';
    statusEl.textContent = '❌ ' + (err.message ?? 'Could not generate code');
  }
}

// ================================================================
// PLAYER SHARE — Stage 8
// ================================================================

/** Generic helper: close any modal by id. */
function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
}

/** Open the Share Players modal and populate the player list. */
async function openSharePlayersModal() {
  // Reset state
  document.getElementById('share-players-error').style.display = 'none';
  document.getElementById('share-code-result').style.display   = 'none';
  document.getElementById('btn-generate-share-code').disabled  = false;

  // Populate own-profile label
  try {
    const owner = await profileLoad();
    if (owner) {
      const name = [owner.first_name, owner.last_name].filter(Boolean).join(' ') || 'My Profile';
      document.getElementById('share-self-label').textContent = name + ' (me)';
    }
  } catch { /* ignore */ }

  // Populate guest players list
  const list = document.getElementById('share-players-list');
  list.innerHTML = '';
  try {
    const players = await friendsLoad();
    if (!players || !players.length) {
      list.innerHTML = '<p style="font-size:0.88rem;opacity:0.6;text-align:center;padding:0.5rem 0;">No saved players yet.</p>';
    } else {
      players.forEach(p => {
        const label = document.createElement('label');
        label.style.cssText = 'display:flex;align-items:center;gap:0.6rem;padding:0.55rem 0;border-bottom:1px solid var(--border);cursor:pointer;';
        label.innerHTML = `
          <input type="checkbox" data-player-id="${p.id}" style="width:1.1rem;height:1.1rem;accent-color:var(--gold);">
          <span style="flex:1;font-size:0.93rem;">${p.name || (p.firstName + ' ' + (p.lastName || '')).trim()}</span>
          <span style="font-size:0.82rem;opacity:0.55;">${p.hcp != null ? 'HCP '+fmtHandicap(p.hcp) : ''}</span>`;
        list.appendChild(label);
      });
    }
  } catch (e) {
    list.innerHTML = '<p style="font-size:0.88rem;color:#fc8181;padding:0.5rem 0;">Could not load players.</p>';
  }

  document.getElementById('modal-share-players').classList.add('open');
}

/** Generate and display the share code. */
async function _generateShareCode() {
  const errEl = document.getElementById('share-players-error');
  const resultEl = document.getElementById('share-code-result');
  const btn = document.getElementById('btn-generate-share-code');
  errEl.style.display = 'none';
  resultEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Generating…';

  const includeSelf = document.getElementById('share-include-self').checked;
  const checkedBoxes = document.querySelectorAll('#share-players-list input[data-player-id]:checked');
  const playerIds = [...checkedBoxes].map(cb => cb.dataset.playerId);

  if (!includeSelf && playerIds.length === 0) {
    errEl.textContent = 'Please select at least one player to share.';
    errEl.style.display = 'block';
    btn.disabled = false;
    btn.textContent = 'Generate Code';
    return;
  }

  try {
    const code = await playersShareExport(playerIds, includeSelf);
    document.getElementById('share-code-value').textContent = code;
    const expiry = new Date(Date.now() + 24 * 3600 * 1000);
    document.getElementById('share-code-expiry').textContent =
      'Expires: ' + expiry.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
    resultEl.style.display = 'block';
    btn.textContent = 'Generate New Code';
    btn.disabled = false;
  } catch (e) {
    errEl.textContent = e.message || 'Failed to generate code. Check your connection.';
    errEl.style.display = 'block';
    btn.textContent = 'Generate Code';
    btn.disabled = false;
  }
}

/** Copy share code to clipboard. */
function _copyShareCode() {
  const code = document.getElementById('share-code-value').textContent;
  navigator.clipboard.writeText(code).then(() => {
    const btn = document.querySelector('#modal-share-players .btn-outline');
    if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = 'Copy Code'; }, 2000); }
  }).catch(() => {});
}

// ── Import Players ───────────────────────────────────────────

let _importedPlayers = [];

/** Open the Import Players modal. */
function openImportPlayersModal() {
  document.getElementById('import-players-entry').style.display       = '';
  document.getElementById('import-players-list-section').style.display = 'none';
  document.getElementById('import-code-input').value = '';
  document.getElementById('import-players-error').style.display = 'none';
  _importedPlayers = [];
  document.getElementById('modal-import-players').classList.add('open');
  setTimeout(() => document.getElementById('import-code-input').focus(), 300);
}

/** Fetch players from a share code. */
async function _fetchImportCode() {
  const code = document.getElementById('import-code-input').value.trim().toUpperCase();
  const errEl = document.getElementById('import-players-error');
  errEl.style.display = 'none';
  if (code.length < 6) {
    errEl.textContent = 'Please enter a 6-character code.';
    errEl.style.display = 'block';
    return;
  }

  try {
    _importedPlayers = await playersShareImport(code);
  } catch (e) {
    errEl.textContent = e.message || 'Could not find that code. Please check and try again.';
    errEl.style.display = 'block';
    return;
  }

  // Load existing players for duplicate detection
  let existing = [];
  try {
    const friends = await friendsLoad();
    const owner = await profileLoad();
    if (owner) {
      existing.push([owner.first_name, owner.last_name].filter(Boolean).join(' ').toLowerCase());
    }
    (friends || []).forEach(f => {
      existing.push((f.name || (f.firstName + ' ' + (f.lastName || '')).trim()).toLowerCase());
    });
  } catch { /* ignore */ }

  // Build the list UI
  const listEl = document.getElementById('import-players-list');
  listEl.innerHTML = '';
  _importedPlayers.forEach((p, i) => {
    const isDupe = existing.includes(p.name.toLowerCase());
    const div = document.createElement('div');
    div.style.cssText = 'border-bottom:1px solid var(--border);padding:0.55rem 0;';
    div.innerHTML = `
      <label style="display:flex;align-items:flex-start;gap:0.6rem;cursor:pointer;">
        <input type="checkbox" data-import-index="${i}" ${isDupe ? '' : 'checked'}
          style="width:1.1rem;height:1.1rem;margin-top:0.15rem;accent-color:var(--gold);">
        <span style="flex:1;">
          <span style="font-weight:700;font-size:0.95rem;">${p.name}</span>
          ${p.handicapIndex != null ? `<span style="font-size:0.82rem;opacity:0.6;margin-left:0.4rem;">HCP ${fmtHandicap(p.handicapIndex)}</span>` : ''}
          ${p.homeCourse ? `<br><span style="font-size:0.82rem;opacity:0.55;">${p.homeCourse}</span>` : ''}
          ${isDupe ? `<br><span style="font-size:0.8rem;color:#f6ad55;">Already in your list</span>` : ''}
        </span>
      </label>`;
    listEl.appendChild(div);
  });

  document.getElementById('import-players-entry').style.display        = 'none';
  document.getElementById('import-players-list-section').style.display = '';
  document.getElementById('import-players-list-error').style.display   = 'none';
}

function _backToCodeEntry() {
  document.getElementById('import-players-entry').style.display        = '';
  document.getElementById('import-players-list-section').style.display = 'none';
}

/** Import the selected players into local storage. */
async function _importSelectedPlayers() {
  const errEl = document.getElementById('import-players-list-error');
  errEl.style.display = 'none';

  const checked = [...document.querySelectorAll('#import-players-list input[data-import-index]:checked')];
  if (!checked.length) {
    errEl.textContent = 'Please select at least one player.';
    errEl.style.display = 'block';
    return;
  }

  // Load existing for duplicate check
  let existingNames = [];
  try {
    const friends = await friendsLoad();
    existingNames = (friends || []).map(f =>
      (f.name || (f.firstName + ' ' + (f.lastName || '')).trim()).toLowerCase()
    );
  } catch { /* ignore */ }

  let imported = 0, skipped = 0;
  for (const cb of checked) {
    const p = _importedPlayers[parseInt(cb.dataset.importIndex, 10)];
    if (!p) continue;

    const isDupe = existingNames.includes(p.name.toLowerCase());
    if (isDupe) {
      // Check if the checkbox was manually checked by user despite duplicate warning
      // We import anyway if checked (user chose to overwrite)
      try {
        const friends = await friendsLoad();
        const existing = (friends || []).find(f =>
          (f.name || (f.firstName + ' ' + (f.lastName || '')).trim()).toLowerCase() === p.name.toLowerCase()
        );
        if (existing) {
          // Update existing player
          const updated = { ...existing };
          if (p.handicapIndex != null) updated.hcp = p.handicapIndex;
          if (p.homeCourse) updated.homeCourse = p.homeCourse;
          await guestProfileUpdate(existing.id, updated);
          imported++;
        }
      } catch { skipped++; continue; }
    } else {
      try {
        const nameParts = p.name.trim().split(/\s+/);
        const firstName = nameParts[0] || p.name;
        const lastName  = nameParts.slice(1).join(' ') || '';
        await guestProfileCreate({
          name:      p.name,
          firstName, lastName,
          hcp:       p.handicapIndex ?? null,
          homeCourse: p.homeCourse ?? null,
        });
        existingNames.push(p.name.toLowerCase());
        imported++;
      } catch { skipped++; continue; }
    }
  }

  document.getElementById('modal-import-players').classList.remove('open');

  const msg = imported > 0
    ? `Imported ${imported} player${imported > 1 ? 's' : ''}${skipped ? ` (${skipped} skipped)` : ''}.`
    : 'No players were imported.';
  const _t = document.createElement('div');
  _t.textContent = msg;
  _t.style.cssText = 'position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:var(--green);color:#fff;padding:0.65rem 1.25rem;border-radius:20px;font-weight:800;font-size:0.9rem;z-index:9999;pointer-events:none;white-space:nowrap;';
  document.body.appendChild(_t);
  setTimeout(() => _t.remove(), 2800);

  // Refresh players list if visible
  if (typeof renderFriendsSection === 'function') renderFriendsSection().catch(() => {});
}

/**
 * Show the "Swap Friend Codes" modal.
 * Step 1: generate and display MY 5-digit code.
 * Step 2: enter THEIR code → POST /friend-swap → save them as a friend.
 */
async function openSwapFriendCodesModal() {
  const modal     = document.getElementById('modal-swap-friend-codes');
  const yourCodeEl = document.getElementById('swap-your-code');
  const yourAlias  = document.getElementById('swap-your-alias');
  const input      = document.getElementById('swap-their-code-input');
  const statusEl   = document.getElementById('swap-status');
  const submitBtn  = document.getElementById('btn-swap-submit');

  if (!modal) return;

  // Reset state
  if (input)    { input.value = ''; }
  if (statusEl) statusEl.textContent = '';
  if (submitBtn) submitBtn.disabled = true;
  if (yourCodeEl) yourCodeEl.textContent = '…';
  if (yourAlias)  yourAlias.textContent  = 'Your alias: —';

  // Wire close
  const closeBtn = document.getElementById('btn-swap-modal-close');
  if (closeBtn && !closeBtn._wired) {
    closeBtn._wired = true;
    closeBtn.addEventListener('click', () => modal.classList.remove('open'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });
  }

  // Wire input
  if (input && !input._wired) {
    input._wired = true;
    input.addEventListener('input', () => {
      const v = input.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 5);
      input.value = v;
      if (submitBtn) submitBtn.disabled = v.length !== 5;
      if (statusEl) statusEl.textContent = '';
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && submitBtn && !submitBtn.disabled) submitBtn.click();
    });
  }

  // Wire submit
  if (submitBtn && !submitBtn._wired) {
    submitBtn._wired = true;
    submitBtn.addEventListener('click', async () => {
      const theirCode = input.value.toUpperCase().trim();
      if (theirCode.length !== 5) return;
      const myLocal = _cfProfileLoad();
      if (!myLocal?.id) {
        if (statusEl) statusEl.textContent = 'No local profile — try again in a moment.';
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳';
      if (statusEl) statusEl.textContent = 'Looking up friend…';
      try {
        const result = await _workerFetch('/friend-swap', 'POST', {
          myId: myLocal.id, theirCode
        });
        // result = { me, them }
        if (!result?.them) throw new Error('Friend profile not found on server');
        await _addFriendFromCFProfile(result.them);
        await renderFriendsList();
        if (statusEl) statusEl.textContent = `Added: ${result.them.name}`;
        submitBtn.textContent = '✓ Done';
        input.value = '';
        setTimeout(() => modal.classList.remove('open'), 1200);
      } catch (e) {
        if (statusEl) statusEl.textContent = `${e.message || 'Code not found or expired'}`;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Add Friend';
      }
    });
  }

  modal.classList.add('open');

  // Fetch MY code in the background
  try {
    const myLocal = _cfProfileLoad() ?? await ensureCFProfile();
    if (myLocal?.alias && yourAlias) {
      yourAlias.textContent = `Your alias: ${myLocal.alias}`;
    }
    if (myLocal?.id) {
      try {
        const { code } = await _workerFetch('/friend-code', 'POST', { myId: myLocal.id });
        if (yourCodeEl) yourCodeEl.textContent = code;
      } catch (e) {
        // Profile missing from CF (e.g. KV was configured after local profile saved) — recreate
        if (e.message?.includes('404') || e.message?.includes('not found')) {
          console.warn('[swap] profile not on CF, recreating…');
          localStorage.removeItem(CF_PROFILE_KEY);
          ensureCFProfile._done = false;
          const fresh = await ensureCFProfile();
          if (fresh?.id) {
            const { code } = await _workerFetch('/friend-code', 'POST', { myId: fresh.id });
            if (yourCodeEl) yourCodeEl.textContent = code;
            if (fresh.alias && yourAlias) yourAlias.textContent = `Your alias: ${fresh.alias}`;
          } else {
            if (yourCodeEl) yourCodeEl.textContent = '—';
            if (statusEl) statusEl.textContent = 'Could not create profile.';
          }
        } else {
          if (yourCodeEl) yourCodeEl.textContent = '—';
          console.warn('[swap] code generation failed:', e.message);
        }
      }
    } else {
      if (yourCodeEl) yourCodeEl.textContent = '—';
      if (statusEl) statusEl.textContent = 'Set up your profile first.';
    }
  } catch (e) {
    if (yourCodeEl) yourCodeEl.textContent = '—';
    console.warn('[swap] modal setup failed:', e.message);
  }
}

/**
 * Show the "Add Friend by Code" modal.
 */
function openAddFriendByCodeModal() {
  let modal = document.getElementById('modal-add-friend-code');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modal-add-friend-code';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box" style="max-width:320px;padding:1.5rem;text-align:center;">
        <h3 style="margin:0 0 0.25rem;font-size:1.1rem;">Add Friend by Code</h3>
        <p style="color:var(--text-muted,#607168);font-size:0.85rem;margin:0 0 1rem;line-height:1.5;">
          Ask your friend to share their profile code and enter it here
        </p>
        <input id="friend-code-input" maxlength="6" autocomplete="off" spellcheck="false"
          placeholder="e.g. X7K2AB"
          style="display:block;width:100%;background:var(--surface2,#243045);
            border:1px solid var(--gold-border,rgba(6,122,69,0.35));
            color:var(--text,#f0f4f8);border-radius:0.5rem;padding:0.65rem 0.75rem;
            font-size:1.4rem;font-weight:700;letter-spacing:0.2em;text-align:center;
            text-transform:uppercase;margin-bottom:0.75rem;outline:none;">
        <div id="friend-code-status" style="font-size:0.82rem;color:var(--text-muted,#607168);
          min-height:1.2em;margin-bottom:0.75rem;"></div>
        <div style="display:flex;gap:0.5rem;">
          <button id="friend-code-btn" class="btn btn-gold" style="flex:1;" disabled>Add Friend</button>
          <button id="friend-code-close" class="btn btn-ghost" style="flex:0 0 auto;padding:0.5rem 1rem;">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const inp    = document.getElementById('friend-code-input');
    const btn    = document.getElementById('friend-code-btn');
    const status = document.getElementById('friend-code-status');

    document.getElementById('friend-code-close').addEventListener('click', () => modal.classList.remove('open'));
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });

    inp.addEventListener('input', () => {
      const v = inp.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
      inp.value = v;
      btn.disabled = v.length !== 6;
      status.textContent = '';
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !btn.disabled) btn.click(); });

    btn.addEventListener('click', async () => {
      const code = inp.value.toUpperCase().slice(0, 6);
      btn.disabled = true; btn.textContent = '⏳';
      status.textContent = 'Looking up profile…';
      try {
        const profile = await fetchProfileByCode(code);
        // Save to local friends list
        await guestProfileCreate({
          first_name: profile.name.split(' ')[0] ?? profile.name,
          last_name:  profile.name.split(' ').slice(1).join(' ') ?? '',
          hcp:        profile.index ?? null,
          home_course: profile.homeCourse ?? null,
          course_hcp:  profile.courseHcp ?? null,
          source:      'code-share',
        });
        allFriends = await friendsLoad(currentUser?.id ?? null);
        status.textContent = `Added: ${profile.name}`;
        modal.classList.remove('open');
      } catch (err) {
        status.textContent = '❌ ' + (err.message ?? 'Code not found or expired');
      } finally {
        btn.disabled = false; btn.textContent = 'Add Friend';
      }
    });
  }

  const inp = document.getElementById('friend-code-input');
  const btn = document.getElementById('friend-code-btn');
  if (inp) { inp.value = ''; btn.disabled = true; }
  document.getElementById('friend-code-status').textContent = '';
  modal.classList.add('open');
  setTimeout(() => inp?.focus(), 100);
}

// Expose for button wiring in HTML
window.openShareGameModal   = openShareGameModal;
window.openLiveLeaderboard  = function() {
  let code = null;
  try {
    code = gameState?.gameCode ?? localStorage.getItem('lb-game-code') ?? null;
    if (!code) {
      const ts = _tournState();
      if (ts.active && ts.code && ts.code !== '__error__') code = ts.code;
    }
  } catch {}
  if (code) {
    const a = document.createElement('a');
    a.href = `${APP_BASE_URL}live?code=${code}`; a.target = '_blank'; a.rel = 'noreferrer';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  } else {
    openShareGameModal();
  }
};
window.openJoinGameModal    = openJoinGameModal;
window.openShareProfileModal = openShareProfileModal;
window.openAddFriendByCodeModal = openAddFriendByCodeModal;

// ================================================================
// CLOUD IDENTITY + FRIEND INVITES (Phase 1, js/cloud.js)
// Local-first: every step here is best-effort and never blocks play.
// ================================================================

function _myDisplayName() {
  return currentProfile
    ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
    : '';
}

function _cloudToast(msg, ok = true) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.setAttribute('role', 'status');
  t.style.cssText = `position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:${ok ? 'var(--green)' : 'var(--red,#c53030)'};color:#fff;padding:0.65rem 1.25rem;border-radius:20px;font-weight:800;font-size:0.9rem;z-index:10000;pointer-events:none;max-width:90vw;text-align:center;`;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

/**
 * Ensure a cloud identity exists (silent migration of an existing local
 * profile), push name/handicap, pull cloud friends, then show any invite
 * that arrived by link. Safe to call repeatedly.
 */
let _cloudStartupRunning = null;
function _cloudStartup() {
  if (_cloudStartupRunning) return _cloudStartupRunning;
  _cloudStartupRunning = (async () => {
    try {
      const name = _myDisplayName();
      if (!name) return; // no local profile yet — a pending invite waits until one is made
      if (_cloudOff()) return; // the player deleted their cloud account on this phone
      // Signed out earlier? Ask once why: if the cloud has never seen this phone (the database
      // moved), cloud.js drops the old identity and a new one is made below.
      if (cloudIdentity()?.rejectedAt) { try { await getCloudMe(); } catch {} }
      const hcp = currentProfile?.hcp ?? null;
      const id = await ensureCloudIdentity({
        displayName: name,
        handicapIndex: hcp,
        legacyAlias: _cfProfileLoad()?.alias ?? null,
      });
      if (id) {
        await syncCloudProfile({ displayName: name, handicapIndex: hcp });
        await _syncCloudFriends().catch(e => console.warn('[cloud] friends sync:', e.code ?? e.message));
      }
      // Automatic cloud backup. The first run uploads existing local data as the first backup;
      // local data is never touched by a backup.
      startCloudBackup();
      backupSoon();
      const pending = peekPendingInvite();
      if (pending?.auto) await _connectFromSignup(pending.code);
      else if (pending && !document.getElementById('modal-invite-confirm').classList.contains('open')) await openInviteConfirm(pending.code, { fromLink: true });
    } catch (e) {
      console.warn('[cloud] startup:', e.code ?? e.message);
    }
  })().finally(() => { _cloudStartupRunning = null; });
  return _cloudStartupRunning;
}

function _splitName(raw) {
  const parts = (raw ?? '').trim().split(/\s+/).filter(Boolean);
  return { first_name: parts[0] ?? null, last_name: parts.slice(1).join(' ') || null };
}

/** Store or refresh one cloud friend in the local players list. Returns true if newly added. */
async function _upsertCloudFriend(cf) {
  if (!cf?.id) return false;
  const uid = currentUser?.id ?? null;
  let linked = allFriends.find(f => f.cloudPlayerId === cf.id);
  if (!linked) {
    // Link an existing local player with exactly the same name rather than duplicating them.
    const want = (cf.displayName ?? '').trim().toLowerCase();
    linked = allFriends.find(f => !f.cloudPlayerId && f.profileId && (f.name ?? '').trim().toLowerCase() === want);
  }
  if (linked?.profileId) {
    const nameChanged = (linked.name ?? '').trim() !== (cf.displayName ?? '').trim();
    const hcpChanged  = cf.handicapIndex != null && cf.handicapIndex !== linked.hcp;
    if (nameChanged || hcpChanged || !linked.cloudPlayerId) {
      await guestProfileUpdate(linked.profileId, {
        ...(nameChanged ? _splitName(cf.displayName) : {}),
        hcp: hcpChanged ? cf.handicapIndex : undefined,
        cloudPlayerId: cf.id,
      });
    }
    return false;
  }
  await guestProfileCreate(uid, { ..._splitName(cf.displayName), name: cf.displayName, hcp: cf.handicapIndex ?? null, cloudPlayerId: cf.id });
  return true;
}

async function _syncCloudFriends() {
  if (!cloudIdentity()) return;
  const friends = await listCloudFriends();
  const added = [];
  for (const cf of friends) {
    if (await _upsertCloudFriend(cf)) added.push(cf.displayName);
    allFriends = await friendsLoad(currentUser?.id ?? null);
  }
  if (added.length) {
    backupSoon();
    _cloudToast(`Friend added: ${added.join(', ')}`);
    if (document.getElementById('screen-friends')?.classList.contains('active')) renderFriendsList().catch(() => {});
  }
}

// ── Invite modal: QR + share link + code, and "enter a code" ─────
let _onFriendAdded = null; // set by setup while it waits for a new connection
// The same code is shown in the Friends pop-up ('fi') and on the Share a code page ('sc')
let _fiInvite = null, _fiAt = 'fi';
const _fiEl = id => document.getElementById(id.replace('fi-', `${_fiAt}-`));

function _fiSetStatus(msg) {
  const el = _fiEl('fi-status');
  if (el) el.textContent = msg ?? '';
}

function _fiExpiryText(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return 'Expired';
  const h = Math.floor(ms / 3600000);
  if (h >= 1) return `Works for the next ${h} hour${h === 1 ? '' : 's'}, once`;
  return `Works for the next ${Math.max(1, Math.round(ms / 60000))} min, once`;
}

async function _fiRender(inv) {
  _fiInvite = inv;
  const qrEl = _fiEl('fi-qr');
  _fiEl('fi-code').textContent = inv ? inv.code : '······';
  _fiEl('fi-expiry').textContent = inv ? _fiExpiryText(inv.expiresAt) : '';
  ['btn-fi-share', 'btn-fi-copy', 'btn-fi-new'].forEach(id => {
    const b = _fiEl(id); if (b) b.disabled = !inv && id !== 'btn-fi-new';
  });
  if (!inv) { if (qrEl) qrEl.textContent = '…'; return; }
  try {
    const qr  = await getQRMod();
    // The QR holds only the short link — never names, ids or tokens.
    const svg = await qr.toSVG(inv.url, { errorCorrectionLevel: 'M', margin: 2, width: 220, color: { dark: '#000000', light: '#ffffff' } });
    if (qrEl && _fiInvite === inv) qrEl.innerHTML = svg;
  } catch {
    if (qrEl) qrEl.textContent = 'QR unavailable — share the link or code instead';
  }
}

async function _fiLoad({ fresh = false } = {}) {
  _fiSetStatus(fresh ? 'Making a new code…' : 'Getting your code…');
  try {
    if (!cloudIdentity()) {
      await ensureCloudIdentity({ displayName: _myDisplayName(), handicapIndex: currentProfile?.hcp ?? null, legacyAlias: _cfProfileLoad()?.alias ?? null });
    }
    if (!cloudIdentity()) {
      await _fiRender(null);
      _fiSetStatus(_myDisplayName() ? "Couldn't connect. Check your signal and try again." : 'Set up your profile first.');
      return;
    }
    await _fiRender(await createFriendInvite({ fresh }));
    _fiSetStatus('');
  } catch (e) {
    await _fiRender(null);
    _fiSetStatus(e.message || "Couldn't connect. Check your signal and try again.");
  }
}

function _fiWire(shareText) {
  _fiEl('btn-fi-share')?.addEventListener('click', async () => {
    if (!_fiInvite) return;
    const text = shareText(_fiInvite.code);
    try {
      if (navigator.share) { await navigator.share({ title: 'Leaderboard', text, url: _fiInvite.url }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(`${text}\n${_fiInvite.url}`); _fiSetStatus('Link copied — paste it into a message.'); }
    catch { _showCopy('Copy this link', _fiInvite.url); }
  });
  _fiEl('btn-fi-new')?.addEventListener('click', () => _fiLoad({ fresh: true }));
}

// ── Share a code: a whole page to hold up to the person opposite ──
let _shareTimer = null, _shareBack = showHome;
function showShareCode(back = showHome) {
  _shareBack = back;
  _fiAt = 'sc';
  const page = document.getElementById('screen-share');
  if (!page._wired) {
    page._wired = true;
    _fiWire(code => `Join me on Leaderboard. Tap the link, or enter code ${code} in the app.`);
    document.getElementById('sc-back').addEventListener('click', () => _shareBack());
    document.getElementById('btn-sc-copy').addEventListener('click', async () => {
      if (!_fiInvite) return;
      try { await navigator.clipboard.writeText(_fiInvite.url); _fiSetStatus('Link copied — paste it into a message.'); }
      catch { _showCopy('Copy this link', _fiInvite.url); }
    });
  }
  document.getElementById('sc-title').textContent = `${_myDisplayName() || 'Your'}${_myDisplayName() ? '’s' : ''} code`;
  showScreen('screen-share');
  _fiRender(null);
  _fiLoad();
  clearInterval(_shareTimer);
  _shareTimer = setInterval(_shareWatch, 5000);
}
// A code works once. When somebody uses it, say who and put up the next one, so a whole group can scan in turn.
let _shareBusy = false;
async function _shareWatch() {
  const showing = () => document.getElementById('screen-share').classList.contains('active');
  if (!showing()) { clearInterval(_shareTimer); return; }
  if (_shareBusy || document.hidden || !_fiInvite || _fiAt !== 'sc') return;
  const inv = _fiInvite;
  _fiEl('fi-expiry').textContent = _fiExpiryText(inv.expiresAt);
  _shareBusy = true;
  try {
    let gone = null;
    try { await resolveInvite(inv.code); } catch (e) { gone = e.code; }
    if (!showing() || _fiInvite !== inv || !/^invite_(used|expired|revoked)$/.test(gone ?? '')) return;
    if (gone !== 'invite_used') { await _fiRender(null); _fiSetStatus('This code has expired. Make a new one.'); return; }
    const had = new Set(allFriends.map(f => f.cloudPlayerId));
    await _syncCloudFriends().catch(() => {});
    if (!showing() || _fiAt !== 'sc') return;
    const who = allFriends.filter(f => f.cloudPlayerId && !had.has(f.cloudPlayerId)).map(f => f.name);
    await _fiLoad();
    if (_fiInvite) _fiSetStatus(`${who.length ? `You’re now connected with ${who.join(' and ')}.` : 'That code has been used.'} This is a new code for the next person.`);
  } finally { _shareBusy = false; }
}

function openFriendInviteModal() {
  _fiAt = 'fi';
  const modal = document.getElementById('modal-friend-invite');
  if (!modal) return;
  if (!modal._wired) {
    modal._wired = true;
    const close = () => modal.classList.remove('open');
    document.getElementById('btn-fi-close')?.addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    _fiWire(code => `Connect with me on Leaderboard — tap the link, or enter code ${code} in Friends → Scan a code.`);
    document.getElementById('btn-fi-copy')?.addEventListener('click', async () => {
      if (!_fiInvite) return;
      try { await navigator.clipboard.writeText(_fiInvite.code); _fiSetStatus('Code copied.'); }
      catch { _showCopy('Your code', _fiInvite.code); }
    });

    const input = document.getElementById('fi-enter-code');
    const go    = document.getElementById('btn-fi-enter');
    const st    = document.getElementById('fi-enter-status');
    input?.addEventListener('input', () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9 \-]/g, '');
      go.disabled = !normaliseInviteCode(input.value);
      if (st) st.textContent = '';
    });
    const submit = async () => {
      const code = normaliseInviteCode(input.value);
      if (!code) { if (st) st.textContent = 'Codes are 6 letters and numbers, like K7P4QX.'; return; }
      go.disabled = true;
      const ok = await openInviteConfirm(code, { statusEl: st });
      go.disabled = false;
      if (ok) input.value = '';
    };
    go?.addEventListener('click', submit);
    input?.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    document.getElementById('btn-fi-scan')?.addEventListener('click', () => openScanner('friend', { statusEl: st }));
    document.getElementById('btn-fi-old-swap')?.addEventListener('click', () => { close(); openSwapFriendCodesModal(); });
  }
  const input = document.getElementById('fi-enter-code');
  if (input) input.value = '';
  const st = document.getElementById('fi-enter-status');
  if (st) st.textContent = '';
  document.getElementById('btn-fi-enter').disabled = true;
  modal.classList.add('open');
  _fiLoad();
}

// ── Confirm screen for a friend invite (link or typed code) ──────
/**
 * Resolve a code and show "X wants to connect" with Accept / Not now.
 * Nothing irreversible happens until Accept is tapped.
 * Returns true once the confirm screen is shown. onProblem(error) replaces the usual message.
 */
// The code itself is no good, rather than the signal
const _inviteDead = e => /^(invite_|own_invite)/.test(e?.code ?? '');

async function _acceptInvite(code) {
  if (!cloudIdentity()) {
    await ensureCloudIdentity({ displayName: _myDisplayName(), handicapIndex: currentProfile?.hcp ?? null, legacyAlias: _cfProfileLoad()?.alias ?? null });
  }
  const res = await acceptFriendInvite(code);
  clearPendingInvite(code);
  await _upsertCloudFriend(res.friend);
  allFriends = await friendsLoad(currentUser?.id ?? null);
  backupSoon();
  _cloudToast(res.alreadyConnected ? `You're already connected with ${res.friend.displayName}` : `You're now connected with ${res.friend.displayName}`);
  if (document.getElementById('screen-friends')?.classList.contains('active')) renderFriendsList().catch(() => {});
}

// Someone new opened a friend's link and has made their player. The page told them they would be connected,
// so there is nothing more to accept. With no signal it is kept and tried again.
async function _connectFromSignup(code) {
  try { await _acceptInvite(code); }
  catch (e) {
    if (!_inviteDead(e)) { console.warn('[invite] will try again:', e.code ?? e.message); return; }
    clearPendingInvite(code);
    setupFlow.sheet({ title: 'You’re not connected yet', text: `${e.message} Then tap Scan a code on Home.`, buttons: [{ label: 'OK', main: true }] });
  }
}
window.addEventListener('online', () => { if (currentProfile && peekPendingInvite()) _cloudStartup().catch(() => {}); });

// The first-visit page says who the invite is from
async function _renderSignupInvite() {
  const pending = peekPendingInvite(), els = document.querySelectorAll('[data-np-invite]');
  const show = (title, text) => els.forEach(el => { el.hidden = !title; el.innerHTML = title ? `<b>${_esc(title)}</b><span>${_esc(text)}</span>` : ''; });
  if (!pending) {
    const tourn = peekPending();
    if (tourn) { document.getElementById('np-sample').style.display = 'none'; show('You’re invited to a tournament', 'Create your player and it opens next.');
      const cup = tourn.secret || tourn.captain ? null : await tourneyFlow.peek(tourn.code);   // a Ryder Cup captain's or team's invite says more
      if (cup && peekPending()?.code === tourn.code) show(cup.title, cup.text);
    } else show('');
    return;
  }
  document.getElementById('np-sample').style.display = 'none';   // room for the invite above the buttons
  show('A friend has invited you', 'Create your player and you’ll be connected with them.');
  try {
    const who = (await resolveInvite(pending.code))?.inviter?.displayName;
    if (who && peekPendingInvite()?.code === pending.code) show(`${who} has invited you`, `Create your player and you’ll be connected with ${who}.`);
  } catch (e) {
    if (!_inviteDead(e)) return;
    clearPendingInvite(pending.code);
    show('That invite can’t be used', `${e.message} You can still create your player.`);
    _setNoProfileHint();
  }
}

async function openInviteConfirm(code, { fromLink = false, statusEl = null, onProblem = null } = {}) {
  const say = msg => { if (statusEl) statusEl.textContent = msg; else _cloudToast(msg, false); };
  if (statusEl) statusEl.textContent = 'Looking up code…';
  let info;
  try {
    info = await resolveInvite(code);
  } catch (e) {
    if (_inviteDead(e)) clearPendingInvite(code);   // otherwise a link's invite is kept and tried again
    if (onProblem) onProblem(e); else say(e.message || "We couldn't find that code.");
    return false;
  }
  if (statusEl) statusEl.textContent = '';

  const modal  = document.getElementById('modal-invite-confirm');
  const title  = document.getElementById('ic-title');
  const sub    = document.getElementById('ic-sub');
  const accept = document.getElementById('btn-ic-accept');
  const cancel = document.getElementById('btn-ic-cancel');
  const who    = info?.inviter?.displayName ?? 'A golfer';
  let keep = false;   // they said yes but there was no signal
  const close  = () => { modal.classList.remove('open'); if (!keep) clearPendingInvite(code); };

  title.textContent = `${who} wants to connect on Leaderboard`;
  sub.textContent = '';
  accept.disabled = false;
  accept.style.display = '';
  cancel.textContent = 'Not now';

  if (info.isOwn) {
    title.textContent = "That's your own code";
    sub.textContent = 'Show it to your friend so they can scan it or type it in.';
    accept.style.display = 'none';
    cancel.textContent = 'OK';
  } else if (info.alreadyConnected) {
    title.textContent = `You're already connected with ${who}`;
    accept.style.display = 'none';
    cancel.textContent = 'OK';
  } else {
    sub.textContent = 'You’ll each appear in the other’s Friends list.';
  }

  accept.onclick = async () => {
    accept.disabled = true;
    accept.textContent = 'Connecting…';
    try {
      await _acceptInvite(code);
      keep = false; close();
      document.getElementById('modal-friend-invite')?.classList.remove('open');
      if (document.getElementById('screen-setup')?.classList.contains('active')) _onFriendAdded?.();
      _onFriendAdded = null;
    } catch (e) {
      keep = fromLink && !_inviteDead(e);
      sub.textContent = e.message || "Couldn't connect. Try again.";
      accept.disabled = false;
    } finally {
      accept.textContent = 'Accept';
    }
  };
  cancel.onclick = close;
  modal.onclick = e => { if (e.target === modal) close(); };
  modal.classList.add('open');
  return true;
}
window.openFriendInviteModal = openFriendInviteModal;

// ── Scan QR code (js/scan.js) ────────────────────────────────────
// A scanned code goes the same way as a typed one, so the checks, messages and confirm screens are the same.
// from: 'friend', 'tournament' or 'home'. It decides what a bare code means, because only links say which kind they are.
function openScanner(from, { statusEl = null } = {}) {
  scanQr(async ({ type, code }) => {
    const kind = type ?? from;
    if (kind === 'tournament') {
      document.getElementById('modal-friend-invite')?.classList.remove('open');
      tourneyFlow.arrive({ code });
      return;
    }
    const again = message => setupFlow.sheet({ title: 'That code didn’t work', text: message, buttons: [
      { label: 'Scan again', main: true, run: () => openScanner(from) }, { label: 'Close', quiet: true }] });
    const problem = async e => {
      // From Home a bare code can be either kind, so try it as a tournament before giving up
      if (kind === 'home' && e.code === 'invite_not_found' && await tourneyFlow.exists(code)) { tourneyFlow.arrive({ code }); return; }
      if (statusEl) statusEl.textContent = e.message; else again(e.message);
    };
    if (!statusEl) _toast('Looking up code…');
    if (normaliseInviteCode(code)) await openInviteConfirm(code, { statusEl, onProblem: problem });
    else await problem({ code: 'invite_not_found', message: "We couldn't find that code. Check it and try again." });
    if (!statusEl) document.getElementById('app-toast')?.remove();
  }, { from });
}

// ================================================================
// CLOUD BACKUP (Phase 2, js/cloud-backup.js)
// Automatic backup to Leaderboard cloud, status on Profile, verified
// restore, conflict choices, recovery code. File backup is Advanced only.
// ================================================================


const RECOVERY_INFO_KEY  = 'lb-cloud-recovery';      // { createdAt } — never the code itself
const SHOW_RECOVERY_KEY  = 'lb-show-recovery-code';  // one-off: new code to show after a restore reload

// Cached /me facts for the Profile card: never the email address, only its masked hint.
const CLOUD_ME_KEY = 'lb-cloud-me';
const RECOVERY_PROMPT_KEY = 'lb-recovery-prompted';   // ISO time of the last "Not now"
const SHOW_DEVICES_KEY = 'lb-show-devices-after-restore';
const CLOUD_OFF_KEY = 'lb-cloud-off';   // set after deleting the cloud account here; cleared by Back up now or a restore
function _cloudOff() { try { return localStorage.getItem(CLOUD_OFF_KEY) === '1'; } catch { return false; } }
function _cloudOn() { try { localStorage.removeItem(CLOUD_OFF_KEY); } catch {} }
function _cloudMeInfo() {
  try { return JSON.parse(localStorage.getItem(CLOUD_ME_KEY) || '{}') || {}; } catch { return {}; }
}
function _setCloudMeInfo(v) {
  try { v ? localStorage.setItem(CLOUD_ME_KEY, JSON.stringify(v)) : localStorage.removeItem(CLOUD_ME_KEY); } catch {}
}

configureCloudBackup({ exportBackup, importBackup, appVersion: window.APP_BUILD, onChange: st => _renderBackupCard(st) });

function _recoveryInfo() {
  try { return JSON.parse(localStorage.getItem(RECOVERY_INFO_KEY) || 'null'); } catch { return null; }
}
function _setRecoveryInfo(v) {
  try { v ? localStorage.setItem(RECOVERY_INFO_KEY, JSON.stringify(v)) : localStorage.removeItem(RECOVERY_INFO_KEY); } catch {}
}

function _fmtWhen(iso) {
  if (!iso) return '';
  const t = new Date(iso);
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
         t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

let _lastBackupStatus = null;
function _renderBackupCard(st = backupState()) {
  const el = document.getElementById('cb-status');
  if (el && _cloudOff() && !cloudIdentity()) {
    el.textContent = 'Cloud backup is off on this phone. Tap Back up now to turn it on.';
    el.dataset.tone = 'warn';
  } else if (el) {
    const { tone, text } = backupStatusText(st);
    el.textContent = text;
    el.dataset.tone = tone;
  }
  const box = document.getElementById('cb-conflict');
  if (box) {
    box.style.display = st.status === 'conflict' ? '' : 'none';
    const c = st.conflict;
    const t = document.getElementById('cb-conflict-text');
    if (t && st.status === 'conflict') {
      t.innerHTML = '';
      const b = document.createElement('b');
      b.textContent = c ? `There’s a newer cloud backup from ${_fmtWhen(c.createdAt)}${c.deviceLabel ? ' on ' + c.deviceLabel : ''}.` : 'There’s a newer cloud backup.';
      t.appendChild(b);
      t.appendChild(document.createTextNode(' Choose which data to keep. Nothing is overwritten until you choose.'));
    }
  }
  const rec = document.getElementById('cb-recovery-state');
  const recBtn = document.getElementById('btn-cb-recovery');
  const info = _recoveryInfo();
  if (rec) rec.textContent = info ? `Set up ${_fmtWhen(info.createdAt)}. Make a new one if you've lost it.` : 'Lets you bring everything back on a new phone.';
  if (recBtn) recBtn.textContent = info ? 'New code' : 'Create';
  const me = _cloudMeInfo();
  const emRow = document.getElementById('cb-row-email');
  if (emRow) emRow.style.display = me.emailAvailable || me.email ? '' : 'none';
  const emState = document.getElementById('cb-email-state');
  if (emState) emState.textContent = me.email
    ? `${me.email.hint}. Only used to send you a recovery code.`
    : 'Optional. We email you a one-time code. Never shown to friends or other players.';
  const emBtn = document.getElementById('btn-cb-email');
  if (emBtn) emBtn.textContent = me.email ? 'Change' : 'Add';
  const dvState = document.getElementById('cb-devices-state');
  if (dvState) dvState.textContent = me.devices
    ? `${_plural(me.devices, 'device')} signed in, including this one.`
    : 'Phones and browsers that can use your profile.';
  if (st.status === 'ok' && st.revision) _maybePromptRecovery();
  if (st.status === 'conflict' && _lastBackupStatus && _lastBackupStatus !== 'conflict') {
    _cloudToast('Backup paused: choose which data to keep in Profile', false);
  }
  _lastBackupStatus = st.status;
}

/** Refresh recovery-code state from the cloud (Profile open). */
async function _refreshCloudProfileInfo() {
  _renderBackupCard();
  if (!cloudIdentity()) return null;
  try {
    const me = await getCloudMe();
    _setRecoveryInfo(me.recoveryCode ? { createdAt: me.recoveryCode.createdAt } : null);
    _setCloudMeInfo({ emailAvailable: !!me.emailAvailable, email: me.recoveryEmail ?? null, devices: me.devices?.length ?? 0 });
    _renderBackupCard();
    return me;
  } catch { return null; /* offline: keep cached */ }
}


// ── Recovery code sheet ──────────────────────────────────────────
function _showRecoveryCode(code, onClose = null) {
  const modal = document.getElementById('modal-recovery-code');
  if (!modal) return;
  document.getElementById('rc-code').textContent = code;
  document.getElementById('rc-status').textContent = '';
  const close = () => {
    modal.classList.remove('open');
    try { localStorage.removeItem(SHOW_RECOVERY_KEY); } catch {}
    if (onClose) { const f = onClose; onClose = null; setTimeout(f, 250); }
  };
  document.getElementById('btn-rc-close').onclick = close;
  document.getElementById('btn-rc-done').onclick = close;
  document.getElementById('btn-rc-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); document.getElementById('rc-status').textContent = 'Copied.'; }
    catch { document.getElementById('rc-status').textContent = 'Press and hold the code to copy it.'; }
  };
  modal.classList.add('open');
}

document.getElementById('btn-cb-recovery')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  if (_recoveryInfo() && !(await _ask('Make a new recovery code?', 'Your old code will stop working.', 'Make a new code'))) return;
  btn.disabled = true;
  try {
    if (!cloudIdentity()) await _cloudStartup();
    const d = await createRecoveryCode();
    _setRecoveryInfo({ createdAt: d.createdAt });
    _renderBackupCard();
    _showRecoveryCode(d.code);
  } catch (err) {
    _cloudToast(err.message || "Couldn't connect. Try again.", false);
  } finally { btn.disabled = false; }
});

// ── Back up now / conflict choices ───────────────────────────────
document.getElementById('btn-cb-now')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    _cloudOn();
    if (!cloudIdentity()) await _cloudStartup();
    const st = await backupNow({ manual: true });
    if (st.status === 'ok') _cloudToast('✅ Backed up to Leaderboard cloud');
  } finally { btn.disabled = false; }
});
document.getElementById('btn-cb-keep-local')?.addEventListener('click', async () => {
  if (!(await _ask('Replace the cloud backup with this phone’s data?', 'The newer backup from the other device is kept as an earlier version for a few days.', 'Replace it'))) return;
  const st = await backupNow({ manual: true, force: true });
  if (st.status === 'ok') _cloudToast('✅ Backed up this phone’s data');
});
document.getElementById('btn-cb-use-cloud')?.addEventListener('click', () => openCloudRestore({ needCode: false }));
document.getElementById('btn-cb-later')?.addEventListener('click', () => {
  const box = document.getElementById('cb-conflict');
  if (box) box.style.display = 'none';
});
document.getElementById('btn-cb-restore')?.addEventListener('click', () => {
  openCloudRestore({ needCode: !cloudIdentity() || !!cloudIdentity()?.rejectedAt });
});

// ── Restore sheet ────────────────────────────────────────────────
let _crVerified = null;

const _plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function _crStatus(msg) { const el = document.getElementById('cr-status'); if (el) el.textContent = msg ?? ''; }
function _crStep(which) {
  document.getElementById('cr-step-code').style.display    = which === 'code' ? '' : 'none';
  document.getElementById('cr-step-confirm').style.display = which === 'confirm' ? '' : 'none';
}

async function _crLoadCloud() {
  _crStep(null);
  _crStatus('Checking your cloud backup…');
  try {
    const info = await cloudBackupInfo();
    if (!info) { _crStatus('There’s no cloud backup for this player yet.'); holdForRestore(null); return; }
    _crVerified = await fetchVerifiedCloudBackup();
    _crVerified.info.deviceLabel = info.deviceLabel;
    const c = _crVerified.counts;
    const sum = document.getElementById('cr-summary');
    sum.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = `Backup from ${_fmtWhen(info.createdAt)}${info.deviceLabel ? ' · ' + info.deviceLabel : ''}`;
    sum.appendChild(b);
    sum.appendChild(document.createElement('br'));
    sum.appendChild(document.createTextNode(
      `${c.owner ? c.owner + ' · ' : ''}${_plural(c.players, 'player')}, ${_plural(c.courses, 'course')}, ${_plural(c.rounds, 'round')}`));
    _crStep('confirm');
    if (!currentProfile) { document.getElementById('btn-cr-apply').click(); return; }
    _crStatus('Checked and ready.');
  } catch (e) {
    _crStatus(e.message || "Couldn't connect. Nothing was changed.");
  }
}

/** Which kind of code was typed: recovery code (16), email sign-in code (12) or move code (10). */
function _codeKind(raw) {
  const n = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').length;
  return n === 16 ? 'recovery' : n === 12 ? 'email' : n === 10 ? 'move' : null;
}


let _crRecovered = false;
function openCloudRestore({ needCode, code: prefill = null, autoRedeem = false } = {}) {
  const modal = document.getElementById('modal-cloud-restore');
  if (!modal) return;
  _crVerified = null;
  _crRecovered = false;
  _crStatus('');
  // Nobody on this phone yet: the same steps are a log in, and there is nothing here to replace.
  document.getElementById('cr-title').textContent = currentProfile ? 'Restore from Leaderboard cloud' : 'Log in';
  document.getElementById('btn-cr-apply').textContent = currentProfile ? 'Restore' : 'Log in';
  document.getElementById('btn-cr-redeem').textContent = currentProfile ? 'Continue' : 'Log in';
  document.getElementById('cr-warning').style.display = currentProfile ? '' : 'none';
  const close = () => modal.classList.remove('open');
  document.getElementById('btn-cr-close').onclick = close;
  document.getElementById('btn-cr-cancel').onclick = close;
  document.getElementById('btn-cr-file').onclick = () => { close(); document.getElementById('backup-import-file')?.click(); };
  const input = document.getElementById('cr-code');
  input.value = prefill ?? '';
  input.oninput = () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9\- ]/g, ''); _crStatus(''); };

  // Email sign-in: only offered once the cloud says email is set up.
  const emailBlock = document.getElementById('cr-email-block');
  emailBlock.style.display = _cloudMeInfo().emailAvailable ? '' : 'none';
  cloudHealth().then(h => {
    _setCloudMeInfo({ ..._cloudMeInfo(), emailAvailable: !!h.email });
    emailBlock.style.display = h.email ? '' : 'none';
  }).catch(() => {});
  const emailInput = document.getElementById('cr-email');
  let codeSentTo = '';
  document.getElementById('btn-cr-email').onclick = async () => {
    const email = emailInput.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { _crStatus('Please enter your recovery email address.'); return; }
    const btn = document.getElementById('btn-cr-email');
    btn.disabled = true;
    _crStatus('Sending…');
    try {
      await startEmailRecovery(email);
      codeSentTo = email;
      // Same words whether or not the address is registered.
      _crStatus('If that email is set up for recovery, a code is on its way. It works once, for 15 minutes. Type it below.');
      input.focus();
    } catch (e) {
      _crStatus(e.message || "Couldn't connect. Try again.");
    } finally { btn.disabled = false; }
  };

  const redeem = async () => {
    const code = input.value.trim();
    const kind = _codeKind(code);
    if (!kind) { _crStatus('Codes have 16 (recovery), 12 (email) or 10 (move) letters and numbers.'); return; }
    const btn = document.getElementById('btn-cr-redeem');
    btn.disabled = true;
    _crStatus('Checking code…');
    try {
      if (kind === 'recovery') {
        const d = await redeemRecoveryCode(code);
        // The old code is now used up: keep the new one to show once the restore is done.
        try { localStorage.setItem(SHOW_RECOVERY_KEY, d.recoveryCode.code); } catch {}
        _setRecoveryInfo({ createdAt: d.recoveryCode.createdAt });
      } else if (kind === 'email') {
        await redeemEmailRecovery(code);
        if (codeSentTo) _rememberMyEmail(codeSentTo);
      } else {
        await redeemTransferCode(code);
      }
      _cloudOn();
      _crRecovered = true;   // after the restore, ask whether the old phone should stay signed in
      // Hold uploads so this phone's data can't overwrite the cloud backup before the player chooses.
      holdForRestore(await cloudBackupInfo().catch(() => null));
      await _crLoadCloud();
    } catch (e) {
      _crStatus(e.message || "That code didn't work.");
    } finally { btn.disabled = false; }
  };
  document.getElementById('btn-cr-redeem').onclick = redeem;
  input.onkeydown = e => { if (e.key === 'Enter') redeem(); };
  document.getElementById('btn-cr-apply').onclick = async () => {
    if (!_crVerified) return;
    const btn = document.getElementById('btn-cr-apply');
    btn.disabled = true;
    const loggingIn = !currentProfile;
    _crStatus(loggingIn ? 'Logging in…' : 'Restoring…');
    try {
      await applyCloudRestore(_crVerified);
      try {
        const dirty = await idbGetDirty();
        await Promise.all((dirty ?? []).map(e => idbClear(e.roundId).catch(() => {})));
      } catch {}
      try { localStorage.removeItem('lb-active-round'); } catch {}
      try { localStorage.removeItem('lb-game-state-cache'); } catch {}
      await _unpackPhoneOnly();
      // Logging back in after a log out here: no old phone to ask about.
      const wasLoggedOut = _loggedOut();
      _setLoggedOut(false);
      if (_crRecovered && !wasLoggedOut) { try { localStorage.setItem(SHOW_DEVICES_KEY, '1'); } catch {} }
      _crStatus(loggingIn ? 'You’re logged in.' : 'Restored. Reloading…');
      setTimeout(() => window.location.reload(), 400);
    } catch (e) {
      _crStatus((e.message || (loggingIn ? 'Couldn’t log in.' : 'Restore failed.')) + ' This phone’s data was not changed.');
      btn.disabled = false;
    }
  };
  if (needCode) {
    _crStep('code');
    if (autoRedeem && prefill) redeem(); else setTimeout(() => input.focus(), 50);
  } else _crLoadCloud();
  modal.classList.add('open');
}
window.openCloudRestore = openCloudRestore;

// After a restore reload: show the fresh recovery code once, then ask about the old phone.
// Also act on one-time codes that arrived by link (?recover=, ?move=, ?verify-email=).
setTimeout(() => {
  let code = null, devices = false;
  try { code = localStorage.getItem(SHOW_RECOVERY_KEY); devices = localStorage.getItem(SHOW_DEVICES_KEY) === '1'; } catch {}
  const afterCode = () => {
    if (!devices) return;
    try { localStorage.removeItem(SHOW_DEVICES_KEY); } catch {}
    openDevicesSheet({ afterRecovery: true });
  };
  if (code) _showRecoveryCode(code, afterCode); else afterCode();
}, 1200);

const VERIFY_LINK_KEY = 'lb-verify-link';   // this tab only, until Confirm or Not now

/** Act on a one-time code that arrived by link. Called once at startup, after the URL is read. */
function _handleLinkRecovery() {
  const link = _linkRecovery ?? {};
  // Opened, but the page reloaded (an update, say) before Confirm was tapped.
  if (!link.verifyEmail) { try { link.verifyEmail = sessionStorage.getItem(VERIFY_LINK_KEY); } catch {} }
  _linkRecovery = {};
  if (link.recover || link.move) {
    setTimeout(() => {
      openCloudRestore({ needCode: true, code: link.recover || link.move, autoRedeem: true });
    }, 900);
  } else if (link.verifyEmail) {
    openVerifyEmailSheet(link.verifyEmail);
  }
}

// A recovery link opened while the app is already open in this tab.
window.addEventListener('hashchange', () => {
  const got = takeRecoveryParams();
  if (Object.keys(got).length) { _linkRecovery = got; _handleLinkRecovery(); }
});

// The cloud no longer knows this phone (for example after the database moved): link again and re-upload.
let _relinkTimer = null;
window.addEventListener('lb-cloud-relink', () => {
  clearTimeout(_relinkTimer);
  _relinkTimer = setTimeout(() => { _cloudStartup().catch(() => {}); }, 1500);
});

// ── Prompt to add recovery after the first successful backup ─────
function _maybePromptRecovery() {
  if (_recoveryInfo() || _cloudMeInfo().email) return;
  let last = null;
  try { last = localStorage.getItem(RECOVERY_PROMPT_KEY); } catch {}
  if (last && Date.now() - Date.parse(last) < 7 * 86400 * 1000) return;
  // Never in the middle of a round or over another sheet.
  try { if (localStorage.getItem('lb-active-round')) return; } catch {}
  if (document.querySelector('.modal-overlay.open')) return;
  const active = document.querySelector('.screen.active')?.id;
  if (active && !['screen-home', 'screen-profile', 'screen-history', 'screen-friends'].includes(active)) return;
  if (installer.due()) return;   // one question at a time: the next backup asks this one
  const modal = document.getElementById('modal-recovery-setup');
  if (!modal || modal.classList.contains('open') || _maybePromptRecovery.busy) return;
  try { if (localStorage.getItem(SHOW_RECOVERY_KEY) || localStorage.getItem(SHOW_DEVICES_KEY)) return; } catch {}
  _maybePromptRecovery.busy = true;
  // Ask the cloud first: a restored phone may already have a recovery email or code.
  _refreshCloudProfileInfo()
    .then(me => { if (me) _showRecoveryPrompt(modal); })
    .catch(() => {}).finally(() => { _maybePromptRecovery.busy = false; });
}

function _showRecoveryPrompt(modal) {
  if (_recoveryInfo() || _cloudMeInfo().email) return;
  if (document.querySelector('.modal-overlay.open')) return;
  try { localStorage.setItem(RECOVERY_PROMPT_KEY, new Date().toISOString()); } catch {}
  const close = () => modal.classList.remove('open');
  document.getElementById('btn-rs-close').onclick = close;
  document.getElementById('btn-rs-later').onclick = close;
  const emailBtn = document.getElementById('btn-rs-email');
  emailBtn.style.display = _cloudMeInfo().emailAvailable ? '' : 'none';
  emailBtn.onclick = () => { close(); openRecoveryEmailSheet(); };
  document.getElementById('btn-rs-code').onclick = () => { close(); document.getElementById('btn-cb-recovery')?.click(); };
  modal.classList.add('open');
}

// ── Recovery email ───────────────────────────────────────────────
// The cloud keeps only a fingerprint and a masked hint of the recovery address, so the address itself is
// remembered here, on this phone, to fill in forms. It is not backed up, and is used only while it fits the hint.
const MY_EMAIL_KEY = 'lb-my-recovery-email';
const _emailHint = e => {
  const [, user, host, tld] = e.trim().toLowerCase().match(/^([^@]+)@(.+)(\.[^.]+)$/) ?? [];
  return user ? `${user[0]}•••@${host[0]}•••${tld}` : '';
};
function _rememberMyEmail(email) {
  try { email ? localStorage.setItem(MY_EMAIL_KEY, email.trim()) : localStorage.removeItem(MY_EMAIL_KEY); } catch {}
}
const _isMyEmail = email => !!email && _emailHint(email) === _cloudMeInfo().email?.hint;
function _myRecoveryEmail() {
  let email = '';
  try { email = localStorage.getItem(MY_EMAIL_KEY) ?? ''; } catch {}
  return _isMyEmail(email) ? email : '';
}

function openRecoveryEmailSheet() {
  const modal = document.getElementById('modal-recovery-email');
  if (!modal) return;
  const me = _cloudMeInfo();
  const status = document.getElementById('re-status');
  const input = document.getElementById('re-email');
  const remove = document.getElementById('btn-re-remove');
  input.value = '';
  status.textContent = me.email ? `Current recovery email: ${me.email.hint}` : '';
  remove.style.display = me.email ? '' : 'none';
  const close = () => modal.classList.remove('open');
  document.getElementById('btn-re-close').onclick = close;
  const btn = document.getElementById('btn-re-send');
  let moving = '';   // the address that recovers another profile, once we've offered to move it
  const offer = email => { moving = email; btn.textContent = email ? 'Send link to move it' : 'Send confirmation link'; };
  offer('');
  input.oninput = () => { if (moving && input.value.trim() !== moving) { offer(''); status.textContent = ''; } };
  btn.onclick = async () => {
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status.textContent = 'Please enter a valid email address.'; return; }
    btn.disabled = true;
    status.textContent = 'Sending…';
    try {
      if (!cloudIdentity()) await _cloudStartup();
      const d = await addRecoveryEmail(email, { move: email === moving });
      _rememberMyEmail(email);
      offer('');
      status.textContent = `Check your inbox (${d.hint}) and tap the link within 24 hours. It's only used after you confirm.`;
      input.value = '';
    } catch (e) {
      if (e.code === 'email_in_use' && e.canMove) {
        offer(email);
        status.textContent = `This email already recovers another Leaderboard profile. Send a confirmation link to it, to move it to ${_myDisplayName() || 'this profile'}?`;
      } else status.textContent = e.message || "Couldn't connect. Try again.";
    } finally { btn.disabled = false; }
  };
  remove.onclick = async () => {
    if (!(await _ask('Remove your recovery email?', 'You can still recover with a recovery code.', 'Remove it', { danger: true }))) return;
    try {
      await removeRecoveryEmail();
      _rememberMyEmail(null);
      _setCloudMeInfo({ ..._cloudMeInfo(), email: null });
      _renderBackupCard();
      close();
      _cloudToast('Recovery email removed');
    } catch (e) { status.textContent = e.message || "Couldn't connect. Try again."; }
  };
  modal.classList.add('open');
  setTimeout(() => input.focus(), 50);
}
document.getElementById('btn-cb-email')?.addEventListener('click', () => openRecoveryEmailSheet());

/**
 * A confirmation link was opened. Opening it changes nothing: it shows which profile and email the link is for,
 * and only the Confirm button uses it. The email always goes to the profile that asked, never to this phone's.
 */
async function openVerifyEmailSheet(token) {
  const modal = document.getElementById('modal-verify-email');
  if (!modal) return;
  const el = id => document.getElementById(id);
  const text = el('ve-text'), other = el('ve-other'), moveNote = el('ve-move'), status = el('ve-status');
  const yes = el('btn-ve-confirm'), no = el('btn-ve-close');
  const forget = () => { try { sessionStorage.removeItem(VERIFY_LINK_KEY); } catch {} };
  const mine = openVerifyEmailSheet.run = {};   // a second link opened meanwhile takes over the sheet
  try { sessionStorage.setItem(VERIFY_LINK_KEY, token); } catch {}

  const say = (msg, bad = false) => { status.textContent = msg; status.classList.toggle('is-bad', bad); };
  const button = (label, fn) => { yes.textContent = label; yes.onclick = fn; yes.disabled = false; yes.style.display = label ? '' : 'none'; };
  const clear = () => { text.textContent = ''; for (const n of [other, moveNote]) { n.textContent = ''; n.style.display = 'none'; } };
  let moving = false;
  const done = (msg, bad = false) => { forget(); clear(); say(msg, bad); button(''); no.textContent = 'Close'; };
  const failed = (e, retry) => {
    if (e.code === 'offline' || e.code === 'rate_limited' || e.status >= 500) { say(e.message, true); button('Try again', retry); }
    else done(e.message || 'This link didn’t work. Add the email again from Profile.', e.code !== 'link_used');
  };
  no.onclick = () => { forget(); modal.classList.remove('open'); };

  const confirm = async () => {
    yes.disabled = true;
    say('Confirming…');
    try {
      const d = await verifyRecoveryEmail(token, { move: moving });
      if (openVerifyEmailSheet.run !== mine) return;
      done(`✅ Done. ${d.hint} is now the recovery email${d.displayName ? ` for ${d.displayName}` : ''}.${d.moved ? ' The other profile no longer uses it.' : ''}`);
      _refreshCloudProfileInfo().catch(() => {});
    } catch (e) { if (openVerifyEmailSheet.run === mine) failed(e, confirm); }
  };

  const load = async () => {
    clear(); no.textContent = 'Not now';
    say('Checking the link…'); button('');
    try {
      const d = await checkRecoveryEmailLink(token);
      if (openVerifyEmailSheet.run !== mine) return;
      moving = !!d.move;
      text.textContent = moving ? `Move ${d.hint} to ${d.displayName}?` : `Use ${d.hint} as the recovery email for ${d.displayName}?`;
      if (moving) {
        moveNote.textContent = `This email recovers another profile now${d.move.from ? ` (${d.move.from})` : ''}. The other profile will no longer be recoverable with this email.`
          + (d.move.onlyMethod ? ' It has no recovery code either, so if its phone is lost, it can’t be brought back.' : ' It can still be recovered with its recovery code.');
        moveNote.style.display = '';
      }
      const here = cloudIdentity(), name = _myDisplayName() || here?.displayName;
      if (name && here?.playerId !== d.playerId) {
        other.textContent = `This phone is signed in as ${name}. Confirming adds the email to ${d.displayName}’s profile.`
          // On a move, this phone's profile may be the one giving the email up.
          + (moving ? '' : ` ${name}’s profile here won’t change.`);
        other.style.display = '';
      }
      say(''); button('Confirm', confirm);
    } catch (e) {
      if (openVerifyEmailSheet.run !== mine) return;
      // The cloud isn't updated yet and can't say who the link is for. It still belongs to whoever asked for it.
      if (e.status === 401 || e.status === 404) {
        text.textContent = 'Confirm this address as the recovery email for the profile that asked for it?';
        say(''); button('Confirm', confirm);
      } else failed(e, load);
    }
  };
  modal.classList.add('open');
  await load();
}

// Back from the mail app or another tab: show a recovery email that was confirmed there.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && document.getElementById('screen-profile')?.classList.contains('active')) _refreshCloudProfileInfo().catch(() => {});
});

// ── Devices ──────────────────────────────────────────────────────
async function openDevicesSheet({ afterRecovery = false } = {}) {
  const modal = document.getElementById('modal-devices');
  if (!modal) return;
  const list = document.getElementById('dv-list');
  const status = document.getElementById('dv-status');
  document.getElementById('dv-title').textContent = afterRecovery ? 'Keep your old phone signed in?' : 'Signed-in devices';
  document.getElementById('dv-intro').textContent = afterRecovery
    ? 'You’re now signed in on this phone. If you no longer have your old phone, or someone else might, sign it out. Otherwise you can keep it signed in.'
    : 'Sign out any phone or browser you no longer use. It loses access to your cloud backup straight away. Its own copy of your data stays on it.';
  const close = () => modal.classList.remove('open');
  document.getElementById('btn-dv-close').onclick = close;
  document.getElementById('btn-dv-done').onclick = close;
  status.textContent = 'Loading…';
  list.innerHTML = '';
  modal.classList.add('open');
  const render = me => {
    list.innerHTML = '';
    const devs = (me.devices ?? []).slice().sort((a, b) => (b.thisDevice - a.thisDevice) || String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)));
    for (const d of devs) {
      const row = document.createElement('div');
      row.className = 'dv-row';
      const info = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = (d.label || 'Device') + (d.thisDevice ? ' (this one)' : '');
      const small = document.createElement('small');
      small.textContent = `Added ${_fmtWhen(d.createdAt)}` + (d.lastSeenAt ? ` · last used ${_fmtWhen(d.lastSeenAt)}` : '');
      info.append(b, small);
      row.appendChild(info);
      if (!d.thisDevice) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline';
        btn.textContent = 'Sign out';
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            await revokeCloudDevice(d.id);
            status.textContent = `${d.label || 'Device'} is signed out.`;
            const fresh = await _refreshCloudProfileInfo();
            if (fresh) render(fresh);
          } catch (e) { status.textContent = e.message || "Couldn't connect. Try again."; btn.disabled = false; }
        };
        row.appendChild(btn);
      }
      list.appendChild(row);
    }
    if (status.textContent === 'Loading…') {
      status.textContent = devs.length <= 1 ? (afterRecovery ? 'No other devices are signed in.' : 'Only this device is signed in.') : '';
    }
  };
  const me = await _refreshCloudProfileInfo();
  if (!me) { status.textContent = "Couldn't connect. Try again when you're online."; return; }
  render(me);
}
document.getElementById('btn-cb-devices')?.addEventListener('click', () => openDevicesSheet());

// ── Move to a new phone ──────────────────────────────────────────
let _moveTimer = null;
document.getElementById('btn-cb-move')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    if (!cloudIdentity()) await _cloudStartup();
    const d = await createTransferCode();
    const modal = document.getElementById('modal-move');
    document.getElementById('mv-code').textContent = d.code;
    const qrEl = document.getElementById('mv-qr');
    qrEl.textContent = '…';
    try {
      const qr = await getQRMod();
      // The QR holds only the one-time move link: no token, no data.
      qrEl.innerHTML = await qr.toSVG(d.link, { errorCorrectionLevel: 'M', margin: 2, width: 200, color: { dark: '#000000', light: '#ffffff' } });
    } catch { qrEl.textContent = 'Type the code instead'; }
    const exp = document.getElementById('mv-expiry');
    const tick = () => {
      const left = Math.max(0, Date.parse(d.expiresAt) - Date.now());
      exp.textContent = left ? `Works once. Expires in ${Math.ceil(left / 60000)} min.` : 'Expired. Close and show a new code.';
      if (!left) { clearInterval(_moveTimer); qrEl.textContent = ''; }
    };
    clearInterval(_moveTimer); tick(); _moveTimer = setInterval(tick, 15000);
    const close = () => { modal.classList.remove('open'); clearInterval(_moveTimer); };
    document.getElementById('btn-mv-close').onclick = close;
    document.getElementById('btn-mv-done').onclick = close;
    modal.classList.add('open');
  } catch (err) {
    _cloudToast(err.message || "Couldn't connect. Try again.", false);
  } finally { btn.disabled = false; }
});

// ── Your data and privacy ────────────────────────────────────────
function _pvStatus(msg) { const el = document.getElementById('pv-status'); if (el) el.textContent = msg ?? ''; }
document.getElementById('btn-pv-export')?.addEventListener('click', async e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  _pvStatus('Preparing…');
  try {
    const local = JSON.parse(await exportBackup());
    let cloud = null;
    if (cloudIdentity()) { try { cloud = await exportCloudAccount(); } catch (err) { cloud = { error: err.message }; } }
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), cloudAccount: cloud, dataOnThisPhone: local }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `leaderboard-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    _pvStatus('Downloaded.');
  } catch (err) {
    _pvStatus(err.message || "Couldn't prepare the file.");
  } finally { btn.disabled = false; }
});
document.getElementById('btn-pv-delete-backup')?.addEventListener('click', async () => {
  if (!cloudIdentity()) { _pvStatus('There is no cloud backup for this phone.'); return; }
  if (!(await _ask('Delete your cloud backup and all its earlier versions?', 'The data on this phone stays. Automatic backup will make a new one the next time something changes, unless you delete your account.', 'Delete backup', { danger: true }))) return;
  try {
    await deleteCloudBackup();
    clearBackupState();
    _renderBackupCard();
    _pvStatus('Cloud backup deleted.');
  } catch (err) { _pvStatus(err.message || "Couldn't connect. Try again."); }
});
document.getElementById('btn-pv-delete-account')?.addEventListener('click', async () => {
  if (!cloudIdentity()) { _pvStatus('This phone isn’t linked to a Leaderboard cloud account.'); return; }
  if (!(await _ask('Delete your Leaderboard cloud account?', 'This removes your cloud backup, recovery email and codes, friend links and signed-in devices. It can’t be undone.', 'Delete account', { danger: true }))) return;
  if (!(await _ask('Are you sure?', 'Other phones will be signed out, and you won’t be able to recover this profile from the cloud.', 'Yes, delete it', { danger: true }))) return;
  try {
    await deleteCloudAccount();
    clearBackupState();
    _setRecoveryInfo(null);
    _setCloudMeInfo(null);
    _rememberMyEmail(null);
    try { localStorage.setItem(CLOUD_OFF_KEY, '1'); } catch {}
    _renderBackupCard();
    if (await _ask('Your cloud account is deleted', 'Also erase everything on this phone (profile, rounds, courses)? Or keep using Leaderboard here without cloud backup.', 'Erase this phone', { danger: true, no: 'Keep my data here' })) {
      try { localStorage.clear(); } catch {}
      for (const name of ['leaderboard_local', 'lb-safety']) { try { indexedDB.deleteDatabase(name); } catch {} }
      setTimeout(() => window.location.replace('/'), 300);
      return;
    }
    _pvStatus('Cloud account deleted. This phone keeps its own data and no longer backs up.');
  } catch (err) { _pvStatus(err.message || "Couldn't connect. Try again."); }
});

// ── Log out ──────────────────────────────────────────────────────
// Clears this phone and signs it out of Leaderboard cloud. Only offered once everything
// here is safely in the cloud backup and there is a way to log back in.
const LOGGED_OUT_KEY = 'lb-logged-out';
const PHONE_ONLY_KEY = 'phoneOnly';     // settings record that carries PHONE_ONLY items through the backup
const _isPhoneOnly = k => k === 'lb-tournaments' || k.startsWith('lb-organiser-secret-');
function _loggedOut() { try { return localStorage.getItem(LOGGED_OUT_KEY) === '1'; } catch { return false; } }
function _setLoggedOut(on) { try { on ? localStorage.setItem(LOGGED_OUT_KEY, '1') : localStorage.removeItem(LOGGED_OUT_KEY); } catch {} }

/** The first-visit page, worded for someone who has just logged out. */
function _setLoggedOutPage() {
  if (!_loggedOut()) return;
  document.getElementById('np-lead').textContent = 'You’re logged out';
  document.getElementById('np-text').textContent = 'Your profile, friends, courses and rounds are safe in Leaderboard cloud.';
  document.getElementById('np-sample').style.display = 'none';
  document.getElementById('no-profile-hint').style.display = 'none';
  const login = document.getElementById('btn-no-profile-login'), create = document.getElementById('btn-no-profile-create');
  login.classList.replace('btn-outline', 'btn-primary');
  create.classList.replace('btn-primary', 'btn-outline');
  create.textContent = 'Create a new player';
  document.getElementById('np-actions').prepend(login);
  document.getElementById('np-foot').textContent = 'Log in with an emailed code or your recovery code. Only create a new player if you’re someone else.';
}

/** Older tournaments keep their organiser key outside the backed-up data, so pack it in before the last backup. */
async function _packPhoneOnly() {
  const items = {};
  for (const k of Object.keys(localStorage)) if (_isPhoneOnly(k)) items[k] = localStorage.getItem(k);
  if (Object.keys(items).length) await idbSettings.set(PHONE_ONLY_KEY, items);
}
async function _unpackPhoneOnly() {
  try {
    const items = await idbSettings.get(PHONE_ONLY_KEY);
    for (const [k, v] of Object.entries(items ?? {})) {
      if (_isPhoneOnly(k) && typeof v === 'string' && localStorage.getItem(k) === null) localStorage.setItem(k, v);
    }
  } catch (e) { console.warn('[login] older tournaments not put back:', e.message); }
}

/** Empty every store in a database. Unlike deleteDatabase, this isn't held up by open connections. */
function _emptyDatabase(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    let missing = false;
    // Not on this phone: undo the open, or it would leave an empty database that the app can't use later.
    req.onupgradeneeded = () => { missing = true; req.transaction.abort(); };
    req.onerror = e => { if (missing) { e.preventDefault(); resolve(); } else reject(req.error); };
    req.onsuccess = () => {
      const db = req.result, stores = [...db.objectStoreNames];
      if (!stores.length) { db.close(); resolve(); return; }
      const tx = db.transaction(stores, 'readwrite');
      stores.forEach(s => tx.objectStore(s).clear());
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Could not clear this phone.')); };
    };
  });
}

async function _clearPhone() {
  await _emptyDatabase('leaderboard_local');
  await _emptyDatabase('lb-safety');
  // A random number that lets this phone correct tournament scores it sent. Says nothing about the player.
  const phone = localStorage.getItem('lb-tourn-phone');
  localStorage.clear();
  try { sessionStorage.clear(); } catch {}
  if (phone) localStorage.setItem('lb-tourn-phone', phone);
  _setLoggedOut(true);
}

// Logged out in another tab: this one must not carry on with the old profile.
window.addEventListener('storage', e => {
  if (e.key === LOGGED_OUT_KEY && e.newValue === '1') { stopCloudBackup(); window.location.replace('/'); }
});

const _canEmailCode = me => !!(me.emailAvailable && me.recoveryEmail?.verifiedAt);

/** What stops this phone logging out right now, or { ready, me }. Changes nothing. */
async function _logoutCheck() {
  const rounds = await _collectRecoverableRounds(currentUser?.id);
  if (rounds.length) return { stop: 'rounds', n: rounds.length };
  if (tourneyFlow.unsent()) {
    await tourneyFlow.flush().catch(() => {});
    if (tourneyFlow.unsent()) return { stop: 'scores' };
  }
  if (backupState().status === 'conflict') return { stop: 'conflict' };
  if (_cloudOff()) return { stop: 'off' };
  if (!cloudIdentity()) await _cloudStartup();
  if (!cloudIdentity()) return { stop: 'offline' };
  let me;
  try { me = await getCloudMe(); }
  catch (e) { return { stop: e.reason === 'device_revoked' ? 'revoked' : 'offline' }; }
  if (!me.recoveryCode && !_canEmailCode(me)) return { stop: 'recovery', me };
  return { ready: true, me };
}

async function openLogout() {
  const modal = document.getElementById('modal-logout');
  const body = document.getElementById('lo-body'), actions = document.getElementById('lo-actions'), status = document.getElementById('lo-status');
  let busy = false;
  const close = () => { if (!busy) modal.classList.remove('open'); };
  document.getElementById('btn-lo-close').onclick = close;
  const show = (paras, buttons) => {
    body.replaceChildren(...paras.map(t => Object.assign(document.createElement('p'), { className: 'card-text', textContent: t })));
    actions.replaceChildren(...buttons.map(([text, look, onclick]) =>
      Object.assign(document.createElement('button'), { type: 'button', className: `btn btn-full ${look}`, textContent: text, onclick })));
    status.textContent = '';
  };
  const cancel = ['Cancel', 'btn-ghost', close];
  const go = fn => () => { close(); fn(); };
  const again = ['Try again', 'btn-primary', () => openLogout()];

  show(['Checking your backup…'], []);
  modal.classList.add('open');
  let c;
  try { c = await _logoutCheck(); } catch (e) { console.warn('[logout] check:', e.message); c = { stop: 'offline' }; }
  if (!modal.classList.contains('open')) return;

  /** Last backup, sign this phone out, then clear it. Nothing is cleared unless the first two worked. */
  const logOut = async () => {
    busy = true;
    actions.querySelectorAll('button').forEach(b => { b.disabled = true; });
    const fail = msg => {
      busy = false;
      resumeCloudBackup();
      actions.querySelectorAll('button').forEach(b => { b.disabled = false; });
      status.textContent = msg;
    };
    try {
      status.textContent = 'Backing up…';
      await _packPhoneOnly();
      await backupNow().catch(() => {});                 // let an upload already under way finish first
      const st = await backupNow({ manual: true });
      if (st.status === 'conflict') { busy = false; openLogout(); return; }   // another device got in first
      if (st.status !== 'ok') { fail('Your backup didn’t finish, so you’re still logged in. Check your signal and try again.'); return; }
      stopCloudBackup();
      status.textContent = 'Logging out…';
      await revokeCloudDevice(cloudIdentity().deviceId);
    } catch (e) {
      fail(e.code === 'offline' ? 'Couldn’t connect, so you’re still logged in. Try again when you have signal.' : (e.message || 'Something went wrong. You’re still logged in.'));
      return;
    }
    await wipe(fail);
  };
  const wipe = async fail => {
    try { stopCloudBackup(); await _clearPhone(); } catch (e) {
      console.warn('[logout] clear:', e);
      fail('This phone is signed out of the cloud, but its data couldn’t be cleared. Close the app, open it and log out again.');
      return;
    }
    window.location.replace('/');
  };

  if (c.ready) {
    const ways = [
      _canEmailCode(c.me) ? `a code emailed to ${c.me.recoveryEmail.hint}` : null,
      c.me.recoveryCode ? `the recovery code you made on ${_fmtWhen(c.me.recoveryCode.createdAt)}` : null,
    ].filter(Boolean).join(', or ');
    show([
      'We’ll back up one last time, then clear your profile, friends, courses and rounds from this phone. They stay safe in Leaderboard cloud.',
      `To log back in you’ll need ${ways}.`,
      ...(_canEmailCode(c.me) ? [] : ['Make sure you have that code. Without it you can’t get back in.']),
    ], [
      ['Log out', 'btn-danger', logOut],
      ...(_canEmailCode(c.me) ? [] : [['I need a new code', 'btn-outline', go(() => document.getElementById('btn-cb-recovery')?.click())]]),
      cancel,
    ]);
  } else if (c.stop === 'rounds') {
    show([`You have ${_plural(c.n, 'unfinished round')} on this phone. Finish or cancel ${c.n === 1 ? 'it' : 'them'} before you log out, so no scores are lost.`],
      [['See unfinished rounds', 'btn-primary', go(() => openActiveGamesModal())], cancel]);
  } else if (c.stop === 'scores') {
    show(['Some tournament scores haven’t been sent yet. Get a signal, then try again.'], [again, cancel]);
  } else if (c.stop === 'conflict') {
    show(['Another device has a newer backup. Choose which data to keep under Backup, then log out.'],
      [['Choose now', 'btn-primary', go(() => {
        _renderBackupCard();
        document.getElementById('cloud-backup-card')?.scrollIntoView({ behavior: 'smooth' });
      })], cancel]);
  } else if (c.stop === 'off') {
    show(['Cloud backup is off, so logging out would lose everything on this phone. Turn it on first by tapping Back up now, under Backup.'],
      [['Back up now', 'btn-primary', go(() => document.getElementById('btn-cb-now')?.click())], cancel]);
  } else if (c.stop === 'recovery') {
    show(['First, add a way to log back in. Without one you couldn’t get your profile back.',
      ...(c.me.emailAvailable ? ['If you add an email, tap the link we send you, then come back here.'] : [])], [
      ...(c.me.emailAvailable ? [['Add a recovery email', 'btn-primary', go(() => openRecoveryEmailSheet())]] : []),
      ['Save a recovery code', c.me.emailAvailable ? 'btn-outline' : 'btn-primary', go(() => document.getElementById('btn-cb-recovery')?.click())],
      cancel,
    ]);
  } else if (c.stop === 'revoked') {
    show(['This phone was already signed out from another device, so it can’t back up any more.',
      'You can log in again to carry on, or clear this phone. Clearing it loses anything added since its last backup.'], [
      ['Log in again', 'btn-primary', go(() => openCloudRestore({ needCode: true }))],
      ['Clear this phone', 'btn-danger', async () => {
        if (!(await _ask('Clear this phone?', 'Your profile, friends, courses and rounds are removed from it. Anything not in your cloud backup is lost for good.', 'Clear this phone', { danger: true }))) return;
        busy = true;
        wipe(msg => { busy = false; resumeCloudBackup(); status.textContent = msg; });
      }],
      cancel,
    ]);
  } else {
    show(['You need to be online to log out, so your latest scores can be backed up first.'], [again, cancel]);
  }
}
document.getElementById('btn-logout')?.addEventListener('click', () => { openLogout(); });

// ================================================================
// TOURNAMENT MODE
// ================================================================

/**
 * Returns the persisted tournament mode state from localStorage.
 */
function _tournState() {
  try {
    return JSON.parse(localStorage.getItem('lb-tourn-state') ?? 'null') ?? {
      active: false,
      rounds: 1,
      currentRound: 1,
      code: null,
    };
  } catch { return { active: false, rounds: 1, currentRound: 1, code: null }; }
}

function _saveTournState(s) {
  try { localStorage.setItem('lb-tourn-state', JSON.stringify(s)); } catch {}
}

/**
 * Refresh all tournament mode UI from current state.
 */
function refreshTournamentUI() {
  const s = _tournState();

  const btnWrap = document.getElementById('btn-tourn-mode-wrap');
  const btnLabel = document.getElementById('btn-tourn-mode');
  const statusLine = document.getElementById('tourn-status-line');
  const roundBadge = document.getElementById('tourn-round-badge');
  const newRoundBtn = document.getElementById('btn-tourn-new-round');
  const heroBlock = document.getElementById('hero-tourn-code-block');
  const heroPill = document.getElementById('hero-code-pill-review');

  if (s.active) {
    // Halo the button
    if (btnWrap) {
      btnWrap.style.border = '1.5px solid var(--gold)';
      btnWrap.style.background = 'rgba(6,122,69,0.1)';
    }
    if (btnLabel) btnLabel.style.color = 'var(--gold)';

    // Status line under label
    if (statusLine) {
      const hasRealCode = s.code && s.code !== '__error__';
      const isError = s.code === '__error__';
      statusLine.style.display = '';
      if (isError) {
        statusLine.textContent = 'Code error — tap to retry';
        statusLine.style.color = 'var(--muted,#607168)';
        if (btnWrap) btnWrap.onclick = () => _tournRetryCode();
      } else if (hasRealCode) {
        statusLine.textContent = `${s.rounds} round${s.rounds !== 1 ? 's' : ''} · ${s.sameClub ? 'Same club' : 'Multi-club'}`;
        statusLine.style.color = 'var(--gold)';
        if (btnWrap) btnWrap.onclick = toggleTournamentMode;
      } else {
        statusLine.textContent = 'Generating code…';
        statusLine.style.color = 'var(--muted,#607168)';
        if (btnWrap) btnWrap.onclick = toggleTournamentMode;
      }
    }

    // Round badge
    if (roundBadge) {
      roundBadge.textContent = `Round ${s.currentRound} of ${s.rounds}`;
      roundBadge.style.display = '';
    }

    // Next round button
    const hasRealCode2 = s.code && s.code !== '__error__';
    if (newRoundBtn) {
      newRoundBtn.style.display = (hasRealCode2 && s.currentRound < s.rounds) ? '' : 'none';
    }

    // Hero code block — large white text in the green banner
    if (hasRealCode2) {
      if (heroPill) heroPill.textContent = s.code;
      if (heroBlock) heroBlock.style.display = '';
    } else {
      if (heroBlock) heroBlock.style.display = 'none';
    }

    // Also push to other hero pills (scoring screens etc.)
    if (hasRealCode2) updateHeroCodePills(s.code);

  } else {
    if (btnWrap) {
      btnWrap.style.border = '';
      btnWrap.style.background = '';
      btnWrap.onclick = toggleTournamentMode;
    }
    if (btnLabel) btnLabel.style.color = '';
    if (statusLine) statusLine.style.display = 'none';
    if (roundBadge) roundBadge.style.display = 'none';
    if (newRoundBtn) newRoundBtn.style.display = 'none';
    if (heroBlock) heroBlock.style.display = 'none';
  }
}

/**
 * Show the Tournament setup popup — choose rounds count and same/multi-club.
 * Called when pressing Tournament Mode button while inactive.
 */
function _showTournamentSetupModal() {
  const s = _tournState();
  let pendingRounds = s.rounds ?? 2;
  let pendingSameClub = s.sameClub !== false; // default same club
  let pendingTtlHours = s.ttlHours ?? 168; // default 1 week

  const overlay = document.createElement('div');
  overlay.style.cssText = `position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.72);
    z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;`;

  const render = () => {
    overlay.innerHTML = `
      <div style="background:var(--surface,#1e2a3a);border:1.5px solid rgba(6,122,69,0.4);
        border-radius:0.85rem;padding:1.5rem;max-width:320px;width:100%;">
        <div style="display:flex;align-items:center;gap:0.6rem;margin-bottom:1rem;">
          <span style="font-size:1.5rem;">🏆</span>
          <span style="font-weight:800;font-size:1.1rem;color:var(--text);">Tournament Mode</span>
        </div>

        <div style="margin-bottom:1rem;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--muted);letter-spacing:0.05em;
            text-transform:uppercase;margin-bottom:0.5rem;">Number of Rounds</div>
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <button id="tp-rounds-dec" style="width:36px;height:36px;border-radius:50%;
              background:var(--surface2,#e5f6eb);border:1px solid var(--border,#374151);
              color:var(--text);font-size:1.2rem;font-weight:700;cursor:pointer;line-height:1;">−</button>
            <button id="tp-rounds-inc" style="width:36px;height:36px;border-radius:50%;
              background:var(--surface2,#e5f6eb);border:1px solid var(--border,#374151);
              color:var(--text);font-size:1.2rem;font-weight:700;cursor:pointer;line-height:1;">+</button>
            <span id="tp-rounds-val" style="font-size:1.6rem;font-weight:900;color:var(--text);
              min-width:2ch;text-align:center;margin-left:0.25rem;">${pendingRounds}</span>
            <span style="font-size:0.85rem;color:var(--muted);align-self:center;">rounds</span>
          </div>
        </div>

        <div style="margin-bottom:1.25rem;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--muted);letter-spacing:0.05em;
            text-transform:uppercase;margin-bottom:0.5rem;">Venue</div>
          <div style="display:flex;flex-direction:column;gap:0.4rem;">
            <label style="display:flex;align-items:center;gap:0.6rem;cursor:pointer;
              padding:0.55rem 0.75rem;border-radius:0.5rem;
              background:${pendingSameClub ? 'rgba(6,122,69,0.12)' : 'var(--surface2,#e5f6eb)'};
              border:1.5px solid ${pendingSameClub ? 'rgba(6,122,69,0.5)' : 'var(--border,#374151)'};
              transition:all 0.15s;">
              <input type="radio" name="tp-venue" id="tp-same" value="same" ${pendingSameClub ? 'checked' : ''}
                style="accent-color:var(--gold);">
              <div>
                <div style="font-weight:700;font-size:0.9rem;color:var(--text);">Same Club</div>
                <div style="font-size:0.75rem;color:var(--muted);">Players carry over automatically</div>
              </div>
            </label>
            <label style="display:flex;align-items:center;gap:0.6rem;cursor:pointer;
              padding:0.55rem 0.75rem;border-radius:0.5rem;
              background:${!pendingSameClub ? 'rgba(6,122,69,0.12)' : 'var(--surface2,#e5f6eb)'};
              border:1.5px solid ${!pendingSameClub ? 'rgba(6,122,69,0.5)' : 'var(--border,#374151)'};
              transition:all 0.15s;">
              <input type="radio" name="tp-venue" id="tp-multi" value="multi" ${!pendingSameClub ? 'checked' : ''}
                style="accent-color:var(--gold);">
              <div>
                <div style="font-weight:700;font-size:0.9rem;color:var(--text);">Multi-Club Tour</div>
                <div style="font-size:0.75rem;color:var(--muted);">Choose a different course each round</div>
              </div>
            </label>
          </div>
        </div>

        <div style="margin-bottom:1.25rem;">
          <div style="font-size:0.72rem;font-weight:700;color:var(--muted);letter-spacing:0.05em;
            text-transform:uppercase;margin-bottom:0.5rem;">Keep scores for</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:0.4rem;">
            ${[
              { label: '1 Week',   hours: 168  },
              { label: '1 Month',  hours: 720  },
              { label: '3 Months', hours: 2160 },
              { label: '6 Months', hours: 4380 },
              { label: '1 Year',   hours: 8760 },
            ].map(opt => `
              <label style="display:flex;align-items:center;justify-content:center;gap:0.4rem;
                cursor:pointer;padding:0.5rem 0.4rem;border-radius:0.5rem;text-align:center;
                background:${pendingTtlHours === opt.hours ? 'rgba(6,122,69,0.15)' : 'var(--surface2,#e5f6eb)'};
                border:1.5px solid ${pendingTtlHours === opt.hours ? 'rgba(6,122,69,0.6)' : 'var(--border,#374151)'};
                transition:all 0.15s;">
                <input type="radio" name="tp-ttl" value="${opt.hours}" ${pendingTtlHours === opt.hours ? 'checked' : ''}
                  style="display:none;">
                <span style="font-weight:${pendingTtlHours === opt.hours ? '800' : '600'};
                  font-size:0.85rem;color:${pendingTtlHours === opt.hours ? 'var(--gold)' : 'var(--text)'};">${opt.label}</span>
              </label>`).join('')}
          </div>
        </div>

        <div style="display:flex;gap:0.5rem;">
          <button id="tp-cancel" class="btn btn-ghost" style="flex:1;">Cancel</button>
          <button id="tp-start" class="btn btn-gold" style="flex:1;">Start Tournament</button>
        </div>
      </div>`;

    overlay.querySelector('#tp-rounds-dec').onclick = () => {
      pendingRounds = Math.max(1, pendingRounds - 1); render();
    };
    overlay.querySelector('#tp-rounds-inc').onclick = () => {
      pendingRounds = Math.min(10, pendingRounds + 1); render();
    };
    overlay.querySelectorAll('input[name="tp-venue"]').forEach(r => {
      r.onchange = () => { pendingSameClub = r.value === 'same'; render(); };
    });
    overlay.querySelectorAll('input[name="tp-ttl"]').forEach(r => {
      r.onchange = () => { pendingTtlHours = Number(r.value); render(); };
    });
    // Allow clicking the label itself (since radio is hidden)
    overlay.querySelectorAll('label[style*="tp-ttl"], label').forEach(lbl => {
      const radio = lbl.querySelector('input[name="tp-ttl"]');
      if (radio) lbl.onclick = () => { pendingTtlHours = Number(radio.value); render(); };
    });
    overlay.querySelector('#tp-cancel').onclick = () => overlay.remove();
    overlay.querySelector('#tp-start').onclick = async () => {
      overlay.remove();
      _saveTournState({ ...s, active: true, rounds: pendingRounds, sameClub: pendingSameClub,
        currentRound: 1, code: null, ttlHours: pendingTtlHours, startedAt: new Date().toISOString() });
      refreshTournamentUI();
      try {
        const code = await _tournGenerateCode(pendingTtlHours);
        const newState = { ..._tournState(), code };
        _saveTournState(newState);
        try { localStorage.setItem('lb-game-code', code); } catch {}
        if (gameState) gameState.gameCode = code;
      } catch (e) {
        console.warn('Tournament code generation failed:', e.message ?? e);
        _saveTournState({ ..._tournState(), code: '__error__' });
      }
      refreshTournamentUI();
    };
  };

  render();
  document.body.appendChild(overlay);
  // Close on backdrop click
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}

/**
 * Toggle tournament mode on/off (called by button click).
 */
async function toggleTournamentMode() {
  const s = _tournState();
  if (s.active) {
    // Turn off — ask for confirmation
    if (!(await _ask('End tournament mode?', 'The code will be cleared.', 'End it'))) return;
    _saveTournState({ active: false, rounds: 1, currentRound: 1, code: null, sameClub: true });
    updateHeroCodePills(null);
    try { localStorage.removeItem('lb-game-code'); } catch {}
    refreshTournamentUI();
  } else {
    _showTournamentSetupModal();
  }
}

/**
 * Adjust number of rounds — kept for any legacy calls.
 */
function tournRoundsAdj(delta) {
  const s = _tournState();
  const newRounds = Math.max(1, Math.min(10, (s.rounds ?? 1) + delta));
  _saveTournState({ ...s, rounds: newRounds });
  refreshTournamentUI();
}

/**
 * Start the next round in the tournament — keeps same code, increments round counter.
 * Prompts organiser to verify/change course before proceeding.
 */
// Carry players (and setup fields) from the just-finished round into setup for the next round.
function _tournCarryPlayers() {
  // Restore scoring/course from the snapshot saved at end-of-round
  try {
    const ts = _tournState();
    if (ts._lastScoring  && !setup.scoring)  setup.scoring  = ts._lastScoring;
    if (ts._lastCourseId && !setup.courseId) setup.courseId = ts._lastCourseId;
    if (ts._lastTeeIdx   != null)            setup.teeIdx   = ts._lastTeeIdx;
    if (ts._lastHoles    != null)            setup.holes    = ts._lastHoles;
  } catch {}

  try {
    const gs = gameState;
    if (gs?.names?.length > 0) {
      // Re-use the player objects from the finished round's setup data if available,
      // otherwise build minimal objects from names alone.
      const existingByName = {};
      (setup.players ?? []).forEach(p => { if (p.name) existingByName[p.name] = p; });

      setup.players = gs.names.map(name => {
        // Try to find the rich player object from the previous setup pass
        const prev = existingByName[name];
        return prev ? { ...prev } : { name };
      });
      return;
    }
  } catch {}
  // gameState gone — prefill from currentProfile just like the course-next button does
  if (!setup.players?.some(p => p.name)) {
    try {
      const myName      = currentProfile ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim() : '';
      const myHcp       = currentProfile?.hcp ?? 0;
      const myCourseHcp = getMyCourseHandicapDefault();
      setup.players = [{
        name: myName, hcpIndex: myHcp,
        courseHandicap: myCourseHcp ?? myHcp,
        groupNumber: 1, profileId: currentUser?.id ?? null,
        mobile: currentProfile?.mobile ?? '', isScorer: true,
        hcpSource: 'course',
        gameHandicap: Math.round(myCourseHcp ?? myHcp ?? 0),
        home_course_id:        currentProfile?.home_course_id        ?? null,
        home_course_handicaps: currentProfile?.home_course_handicaps ?? {},
      }];
    } catch {}
  }
}

function tournNewRound() {
  const s = _tournState();
  if (!s.active || !s.code) return;
  if (s.currentRound >= s.rounds) {
    _tell('All rounds complete for this tournament.');
    return;
  }
  const next = s.currentRound + 1;

  // Show a friendly info notice (not a blocking confirm)
  const notice = document.createElement('div');
  notice.style.cssText = `position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);
    z-index:9999;display:flex;align-items:center;justify-content:center;padding:1rem;`;
  const goesToCourse = !s.sameClub; // multi-club: pick course; same club: skip to players
  notice.innerHTML = `
    <div style="background:var(--surface,#1e2a3a);border:1px solid rgba(6,122,69,0.4);
      border-radius:0.75rem;padding:1.5rem;max-width:320px;text-align:center;">
      <div style="font-size:2rem;margin-bottom:0.5rem;">🏆</div>
      <div style="font-weight:800;font-size:1.1rem;margin-bottom:0.4rem;color:var(--text);">
        Starting Round ${next} of ${s.rounds}
      </div>
      <div style="font-size:0.85rem;color:var(--muted,#607168);margin-bottom:0.25rem;line-height:1.5;">
        Tournament code <strong style="color:var(--gold);letter-spacing:0.1em;">${s.code}</strong> stays the same.
      </div>
      <div style="font-size:0.82rem;color:var(--muted,#607168);margin-bottom:1.1rem;line-height:1.5;">
        ${goesToCourse ? 'Choose the course for this round.' : 'Players carry straight over — check the list on the next screen.'}
      </div>
      <div style="display:flex;gap:0.5rem;">
        <button id="tourn-next-cancel" class="btn btn-ghost" style="flex:1;">Cancel</button>
        <button id="tourn-next-go" class="btn btn-gold" style="flex:1;">Let's Go →</button>
      </div>
    </div>`;
  document.body.appendChild(notice);

  document.getElementById('tourn-next-cancel').onclick = () => notice.remove();
  document.getElementById('tourn-next-go').onclick = async () => {
    notice.remove();
    _saveTournState({ ...s, currentRound: next });
    refreshTournamentUI();
    if (goesToCourse) {
      // Multi-club: let them pick a new course
      await populateCourseSelect();
      showScreen('screen-setup-course');
    } else {
      // Same club: skip straight to players, carrying last round's players forward
      _tournCarryPlayers();
      renderSetupPlayerList();
      showScreen('screen-setup-players');
    }
  };
}

async function _tournGenerateCode(ttlHours = 168) {
  // Try shareGameSetup first (needs course selected); fall back to a minimal worker call
  try {
    const result = await shareGameSetup({ ttlHours });
    if (!result?.code) throw new Error('No code returned');
    return result.code;
  } catch (e1) {
    console.warn('shareGameSetup failed:', e1.message ?? e1);
    // Fallback: post minimal payload directly to worker
    try {
      const result = await _workerFetch('/game', 'POST', {
        course:  { name: 'Tournament', tees: [{ name: 'White', par: 72, si: [] }] },
        format:  { type: setup.scoring ?? 'stableford', groups: setup.numGroups ?? 1, holesCount: setup.holes ?? 18 },
        players: [],
        ttlHours,
      });
      if (!result?.code) throw new Error('No code from fallback');
      return result.code;
    } catch (e2) {
      console.warn('Fallback worker call failed:', e2.message ?? e2);
      throw e2;
    }
  }
}

async function _tournRetryCode() {
  const s = _tournState();
  if (!s.active) return;
  _saveTournState({ ...s, code: null });
  refreshTournamentUI();
  try {
    const code = await _tournGenerateCode();
    _saveTournState({ ..._tournState(), code });
    try { localStorage.setItem('lb-game-code', code); } catch {}
    if (gameState) gameState.gameCode = code;
  } catch (e) {
    console.warn('Tournament code retry failed:', e.message ?? e);
    _saveTournState({ ..._tournState(), code: '__error__' });
  }
  refreshTournamentUI();
}

window.toggleTournamentMode = toggleTournamentMode;
window.tournRoundsAdj = tournRoundsAdj;
window.tournNewRound = tournNewRound;

// ================================================================
// LOCAL-FIRST SYNC — IndexedDB primary, Supabase every 30s
// ================================================================
let _syncTimer     = null;   // setInterval handle
let _syncInFlight  = false;  // prevent overlapping pushes
const SYNC_INTERVAL = 30_000; // 30 seconds

// Build the stateToSave object (same logic as saveRoundState)
function _buildStateToSave() {
  if (!roundId || !gameState) return null;
  const { allGroupStates, ...myGroupState } = gameState;
  if (!allGroupStates || allGroupStates.length <= 1) return myGroupState;

  const myGroupNumber = gameState.groupNumber ?? 1;
  const mergedGroupStates = allGroupStates.map(gs => {
    const { allGroupStates: _, ...stripped } = gs;
    return (gs.groupNumber ?? 1) === myGroupNumber
      ? { ...myGroupState }
      : stripped;
  });
  const topGroup = mergedGroupStates.find(gs => (gs.groupNumber ?? 1) === 1) ?? mergedGroupStates[0];
  return { ...topGroup, allGroupStates: mergedGroupStates };
}

// Push one dirty record to Supabase. Called by sync loop and force-flush.
async function _pushToSupabase(rec) {
  try {
    await roundSaveState(rec.roundId, rec.state, rec.state.names);
    await idbMarkClean(rec.roundId);
    console.log('[sync] pushed to Supabase:', rec.roundId);
    document.getElementById('offline-banner')?.remove();
    return true;
  } catch (err) {
    console.warn('[sync] Supabase push failed:', err.message);
    return false;
  }
}

// The 30-second sync tick
// Ping Supabase with a strict 2-second timeout.
// Only returns true if the server responds fast enough to trust a full sync.
async function _pingSupabase() {
  if (!navigator.onLine) return false;
  try {
    const ctrl  = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000); // 2s hard cutoff
    const t0    = Date.now();
    await fetch('https://fzknjqjnwnfuyfjrgacf.supabase.co/rest/v1/', {
      method: 'HEAD',
      signal: ctrl.signal,
      cache:  'no-store',
    });
    clearTimeout(timer);
    console.log(`[sync] ping OK in ${Date.now() - t0}ms`);
    return true;
  } catch {
    console.log('[sync] ping failed or timed out — skipping sync');
    return false;
  }
}

async function _syncTick() {
  if (_syncInFlight) return;
  const reachable = await _pingSupabase();
  if (!reachable) return; // silent skip — try again next tick
  _syncInFlight = true;
  try {
    const dirty = await idbGetDirty();
    for (const rec of dirty) {
      await _pushToSupabase(rec);
    }
  } catch (err) {
    console.warn('[sync] tick error:', err);
  } finally {
    _syncInFlight = false;
  }
}

// Persist current round state to the active data provider immediately.
// Called at round end, abandon and on dirty-flag detection.
// Previously named flushToSupabase — the underlying call routes to
// local.js (IndexedDB) when MULTI_USER = false.
async function _persistNow() {
  if (!roundId || !gameState) return;
  _tournSaved();
  const state = _buildStateToSave();
  if (!state) return;
  const rec = { roundId, state };
  await _pushToSupabase(rec);
}

// Start the sync loop (called when entering game screen)
function startSyncLoop() {
  if (!MULTI_USER) return; // local mode: no Supabase sync
  stopSyncLoop();
  _syncTimer = setInterval(_syncTick, SYNC_INTERVAL);
  // Also sync immediately when network comes back
  window.addEventListener('online', _onOnline);
}

// Stop the sync loop (called when leaving game)
function stopSyncLoop() {
  if (_syncTimer) { clearInterval(_syncTimer); _syncTimer = null; }
  window.removeEventListener('online', _onOnline);
}

async function _onOnline() {
  console.log('[sync] network restored — syncing now');
  // Show brief "syncing" toast
  const t = document.createElement('div');
  t.textContent = '📶 Back online — syncing scores…';
  t.style.cssText = `position:fixed;bottom:90px;left:50%;transform:translateX(-50%);
    background:var(--green);color:#fff;padding:0.6rem 1.2rem;border-radius:20px;
    font-weight:800;font-size:0.85rem;z-index:9999;pointer-events:none;`;
  document.body.appendChild(t);
  await _syncTick();
  setTimeout(() => t.remove(), 2500);
}
let gameState  = null;
const _sessionId = Math.random().toString(36).slice(2);
let realtimeCh = null;
const cwiz = {
  courseId: null, name: '', location: '', tees: [], holes: [],
  holeIdx: 0, returnTo: null,
};

let fpCallback    = null;
let historyFilter = 'all';

// ================================================================
// UTILITIES
// ================================================================
function show(id)  { document.getElementById(id)?.classList.remove('hidden'); }
function hide(id)  { document.getElementById(id)?.classList.add('hidden'); }
function toggle(id, on) { on ? show(id) : hide(id); }

const SETUP_SCREENS = [
  'screen-setup', 'screen-setup-course', 'screen-setup-players',
  'screen-setup-pairs', 'screen-setup-groups', 'screen-setup-review',
];

// Tournament setup screens: simple persistence — just remember the screen
// so backgrounding the app returns here, but fields/state are reset on return.
const TOURNAMENT_SETUP_SCREENS = [
  'screen-tournament-setup', 'screen-tournament-format', 'screen-tournament-players',
  'screen-tournament-new',   // new 4-step wizard
];

const BOTTOM_NAV_SCREENS = [
  'screen-home', 'screen-games', 'screen-history', 'screen-friends', 'screen-profile',
  'screen-tournament-hub',   // Tournament tab
];

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById(id);
  if (el) { el.classList.add('active'); window.scrollTo(0, 0); }
  updater.screenChanged();
  tourneyFlow.screenChanged();
  // Debug: log every screen transition to console
  console.log('[NAV]', id);
  try {
    const hist = JSON.parse(sessionStorage.getItem('_nav_hist') || '[]');
    hist.push({ t: Date.now(), id });
    if (hist.length > 30) hist.shift();
    sessionStorage.setItem('_nav_hist', JSON.stringify(hist));
  } catch {}

  const bottomNav = document.getElementById('bottom-nav');
  if (bottomNav) bottomNav.style.display = BOTTOM_NAV_SCREENS.includes(id) ? 'flex' : 'none';

  // Update Share QR button visibility on course and players screens
  if (id === 'screen-setup-course' || id === 'screen-setup-players') updateShareQRButtonVisibility();

  // Persist setup-flow screens so backgrounding the app doesn't lose progress
  if (SETUP_SCREENS.includes(id)) {
    saveSetupState(id);
  } else if (TOURNAMENT_SETUP_SCREENS.includes(id)) {
    // Simple persistence: remember the screen only (fields reset on return)
    try { localStorage.setItem('lb-tournament-setup-screen', id); } catch {}
    try { localStorage.removeItem('lb-setup-state'); } catch {}
  } else if (id !== 'screen-game') {
    // Leaving the setup flow for a non-game screen — clear persisted setup
    // BUT preserve lb-setup-state if a saved draft exists (so Active Games can restore it)
    try {
      const hasSavedDraft = !!(readSetupDraft()?.screen);
      if (!hasSavedDraft) localStorage.removeItem('lb-setup-state');
    } catch { try { localStorage.removeItem('lb-setup-state'); } catch {} }
    try { localStorage.removeItem('lb-tournament-setup-screen'); } catch {}
  }
}

function saveSetupDraft() {
  // Always write the full draft including setup object so Active Games can restore it.
  // Get the current screen from lb-setup-state or the active DOM screen.
  try {
    const saved      = restoreSetupState();
    const screenId   = saved?.screen
      ?? document.querySelector('.screen.active')?.id
      ?? null;
    const course     = allCourses.find(c => c.id === setup.courseId);
    localStorage.setItem('lb-setup-draft', JSON.stringify({
      screen:     screenId,
      setup:      setup,
      scoring:    setup.scoring,
      courseName: course?.name ?? null,
      teeName:    course?.tees?.[setup.teeIdx]?.name ?? null,
      players:    (setup.players || []).filter(p => p.name).map(p => p.name),
      savedAt:    Date.now(),
    }));
  } catch {}
}

function clearSetupDraft() {
  try { localStorage.removeItem('lb-setup-draft'); } catch {}
}

function readSetupDraft() {
  try { return JSON.parse(localStorage.getItem('lb-setup-draft') ?? 'null'); } catch { return null; }
}

function saveSetupState(screenId) {
  try {
    localStorage.setItem('lb-setup-state', JSON.stringify({
      screen: screenId,
      setup: setup,
      tournSetupPlayers: typeof tournSetupPlayers !== 'undefined' ? tournSetupPlayers : null,
      tournSetupNumGroups: typeof tournSetupNumGroups !== 'undefined' ? tournSetupNumGroups : null,
    }));
  } catch {}
}

function restoreSetupState() {
  try {
    const raw = localStorage.getItem('lb-setup-state');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function clearSetupState() {
  try { localStorage.removeItem('lb-setup-state'); } catch {}
}

// Safe assign into setup — strips read-only getter keys (e.g. format)
function assignToSetup(src) {
  if (!src) return;
  const { format: _drop, ...rest } = src;
  Object.assign(setup, rest);
}

// Attempt to restore an in-progress round setup after app reload.
// Returns true if a screen was restored, false otherwise.
async function tryRestoreSetupState() {
  const saved = restoreSetupState();
  if (!saved?.screen || !saved?.setup) return false;
  if (saved.screen === 'screen-setup') {
    if (setupFlow.resume(saved.setup)) return true;
    clearSetupState();
    return false;
  }

  // Don't restore if it's a tournament setup we can't easily rebuild,
  // or if the saved state is stale (e.g. courseId no longer exists)
  if (saved.setup.courseId && !allCourses.some(c => c.id === saved.setup.courseId)) {
    clearSetupState();
    return false;
  }

  // Restore the setup object
  assignToSetup(saved.setup);

  try {
    if (saved.screen === 'screen-setup-course') {
      const fmt = setup.scoring;
      document.getElementById('setup-course-format-label').textContent = fmtLabel(fmt);
  updateCourseScreenForFormat(fmt);
      populateCourseSelect();
      populateNumPlayerSelect();
      populateNumGroupSelect();
      if (setup.gameDate) document.getElementById('setup-game-date').value = setup.gameDate;
      // Re-select the saved course/tee
      if (setup.courseId) {
        document.getElementById('setup-course-select').value = setup.courseId;
        onCourseSelectChange();
        const teeSel = document.getElementById('setup-tee-select');
        if (teeSel) { teeSel.value = String(setup.teeIdx ?? 0); paintSelect(teeSel, allCourses.find(c => c.id === setup.courseId)?.tees?.[setup.teeIdx ?? 0]); }
      }
      showScreen('screen-setup-course');
    } else if (saved.screen === 'screen-setup-players') {
      renderSetupPlayerList();
      showScreen('screen-setup-players');
    } else if (saved.screen === 'screen-setup-groups') {
      // Groups screen removed — send straight to review
      renderSetupGroupCards();
      buildSetupReview();
      showScreen('screen-setup-review');
    } else if (saved.screen === 'screen-setup-review') {
      renderSetupGroupCards();
      buildSetupReview();
      showScreen('screen-setup-review');
    } else {
      return false;
    }
    return true;
  } catch (err) {
    console.error('tryRestoreSetupState error', err);
    clearSetupState();
    return false;
  }
}

// Restore setup from the lb-setup-draft object (used when lb-setup-state was cleared by navigation)
async function _restoreSetupFromDraft(draft) {
  if (!draft?.screen || !draft?.setup) return false;
  if (draft.screen === 'screen-setup') return setupFlow.resume(draft.setup);
  try {
    assignToSetup(draft.setup);
    if (draft.screen === 'screen-setup-course') {
      document.getElementById('setup-course-format-label').textContent = FORMAT_LABELS[setup.scoring] ?? setup.scoring;
      populateCourseSelect();
      populateNumPlayerSelect();
      populateNumGroupSelect();
      if (setup.gameDate) document.getElementById('setup-game-date').value = setup.gameDate;
      if (setup.courseId) {
        document.getElementById('setup-course-select').value = setup.courseId;
        onCourseSelectChange();
        const teeSel = document.getElementById('setup-tee-select');
        if (teeSel) { teeSel.value = String(setup.teeIdx ?? 0); paintSelect(teeSel, allCourses.find(c => c.id === setup.courseId)?.tees?.[setup.teeIdx ?? 0]); }
      }
      showScreen('screen-setup-course');
    } else if (draft.screen === 'screen-setup-players') {
      renderSetupPlayerList();
      showScreen('screen-setup-players');
    } else if (draft.screen === 'screen-setup-groups') {
      // Groups screen removed — send straight to review
      renderSetupGroupCards();
      buildSetupReview();
      showScreen('screen-setup-review');
    } else if (draft.screen === 'screen-setup-pairs') {
      renderSetupGroupCards();
      showScreen('screen-setup-pairs');
    } else if (draft.screen === 'screen-setup-review') {
      renderSetupGroupCards();
      buildSetupReview();
      showScreen('screen-setup-review');
    } else {
      return false;
    }
    return true;
  } catch (err) {
    console.error('_restoreSetupFromDraft error', err);
    return false;
  }
}

function tryRestoreTournamentSetupScreen() {
  try {
    const screenId = localStorage.getItem('lb-tournament-setup-screen');
    const draftId  = localStorage.getItem('lb-tourn-setup-id');

    // If there's a draft tournament in progress (players being added), restore to screen 2
    if (draftId && !screenId) {
      // Load draft tournament and players async, then show screen 2
      (async () => {
        try {
          
          activeTournPlayers = await tournamentPlayersLoad(draftId);
          tournSetupPlayers  = activeTournPlayers.filter(p => !p.excluded).map(p => ({
            _tournId: p.id,
            name: p.name,
            hcp: p.current_hcp ?? p.starting_hcp ?? 0,
            profileId: p.profile_id ?? null,
          }));
          renderTournamentPlayerList();
          showScreen('screen-tournament-format');
        } catch {
          localStorage.removeItem('lb-tourn-setup-id');
          showHome();
        }
      })();
      return true;
    }

    if (!screenId || !TOURNAMENT_SETUP_SCREENS.includes(screenId)) return false;
    localStorage.removeItem('lb-tournament-setup-screen');
    showTournamentHub();
    return true;
  } catch { return false; }
}

// Periodically autosave setup state while on a setup screen, so in-progress
// typing (course/player names/HCPs) survives the app being backgrounded.
setInterval(() => {
  const active = document.querySelector('.screen.active');
  if (active && SETUP_SCREENS.includes(active.id)) {
    // Capture current player input values before saving (the older screens hold them in inputs)
    if (active.id !== 'screen-setup') syncSetupPlayersFromDOM();
    saveSetupState(active.id);
  }
}, 3000);

// Read current values from player input fields into setup.players
function syncSetupPlayersFromDOM() {
  setup.players.forEach((p, i) => {
    const nameEl = document.getElementById(`pname-${i}`);
    const hcpEl  = document.getElementById(`phcp-${i}`);
    if (nameEl && nameEl.value !== undefined) p.name = nameEl.value;
    if (hcpEl  && hcpEl.value  !== undefined) p.hcpIndex = parseFloat(hcpEl.value) || 0;
  });
}

function setMsg(id, msg, isError = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
}
function clearMsg(id) { setMsg(id, ''); }

function playerHcpBoxes(p) {
  const idx     = fmtHandicap(p.hcpIndex ?? 0);
  const gameHcp = fmtHandicap(p.gameHandicap ?? p.courseHandicap ?? p.hcpIndex ?? 0);
  const src     = p.hcpSource ?? 'course';
  const srcLabel = src === 'index' ? 'Idx' : src === 'playing' ? 'Ply' : 'Crs';
  return `<div style="display:flex;gap:0.25rem;align-items:center;flex-shrink:0;">
    <div style="display:flex;flex-direction:column;align-items:center;
                border:1px solid var(--border);border-radius:6px;
                padding:0.15rem 0.4rem;min-width:2.2rem;line-height:1.2;">
      <span style="font-size:0.55rem;color:var(--muted);letter-spacing:0.05em;text-transform:uppercase;">Idx</span>
      <span style="font-size:0.9rem;font-weight:600;color:var(--muted2);">${idx}</span>
    </div>
    <div style="display:flex;flex-direction:column;align-items:center;
                border:2px solid var(--gold);border-radius:6px;
                padding:0.15rem 0.4rem;min-width:2.2rem;line-height:1.2;
                background:rgba(184,148,42,0.08);">
      <span style="font-size:0.55rem;color:var(--gold);letter-spacing:0.05em;text-transform:uppercase;font-weight:700;">${srcLabel}</span>
      <span style="font-size:0.9rem;font-weight:800;color:var(--gold);">${gameHcp}</span>
    </div>
  </div>`;
}

function fmtHandicap(h) {
  if (h == null || h === '') return '--';
  return parseFloat(h).toFixed(1);
}


function holeRange(holes) {
  if (holes === 'front9') return { offset: 0,  count: 9  };
  if (holes === 'back9')  return { offset: 9,  count: 9  };
  return                         { offset: 0,  count: 18 };
}

const _LOCAL_FORMAT_LABELS = { groupscramble: 'Group Scramble', daytona: 'Daytona', shamble: 'Shamble', wolf: 'Wolf', rowan: 'Rowan' };
function fmtLabel(fmt) { return FORMAT_LABELS[fmt] ?? _LOCAL_FORMAT_LABELS[fmt] ?? fmt; }

// Small inline cowboy hat icon for Texas Scramble labels (text-height, inline)
const TEXAS_HAT_SMALL = `<svg viewBox="0 0 36 28" width="18" height="14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:inline-block;vertical-align:-0.15em;margin-right:3px;"><ellipse cx="18" cy="22" rx="16" ry="4.5" fill="currentColor" opacity="0.18"/><path d="M4 22c0 0 2-1 14-1s14 1 14 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M10 22V14c0-5 2.5-9 8-9s8 4 8 9v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M10 14H4.5C3 14 2 15.2 2 16.5c0 2 1.5 4 3.5 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M26 14h5.5c1.5 0 2.5 1.2 2.5 2.5c0 2-1.5 4-3.5 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M14 10c0-1 0.5-2.5 4-2.5s4 1.5 4 2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
// Short enough for a column, and never the same for two players in the round
function shortName(fullName, names = gameState?.names) {
  if (!fullName) return '';
  const at = (names ?? []).indexOf(fullName);
  if (at >= 0) return shortNames(names)[at];
  const parts = fullName.trim().split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0];
  return parts[0] + ' ' + parts[parts.length - 1][0].toUpperCase();
}

// Returns initials: "Steve W" → "SW", "Alex" → "A"
function toInitials(fullName) {
  if (!fullName) return '';
  return fullName.trim().split(' ').filter(Boolean).map(w => w[0].toUpperCase()).join('');
}


// App logo mark: the drawing from icon.svg without its background.
// Pass dark=true for use on white surfaces.
function logoSvg(size, dark = false) {
  const pole = dark ? '#07351f' : '#fff', mid = dark ? '#5fae7f' : '#b8f28b', flag = dark ? '#067a45' : '#d9ff62';
  return `<svg width="${size}" height="${size}" viewBox="170 170 670 670" aria-hidden="true">
    <rect x="250" y="660" width="120" height="170" rx="28" fill="${pole}"/><rect x="430" y="560" width="120" height="270" rx="28" fill="${mid}"/>
    <rect x="610" y="440" width="120" height="390" rx="28" fill="${flag}"/><rect x="313" y="180" width="34" height="490" rx="17" fill="${pole}"/>
    <path d="M347 205L760 302 347 405z" fill="${flag}"/></svg>`;
}

function renderLogos() {
  document.querySelectorAll('[data-logo]').forEach(el => {
    if (!el.firstElementChild) el.innerHTML = logoSvg(parseInt(el.dataset.logo, 10) || 48, el.dataset.logoDark != null);
  });
}

// ================================================================
// BOOT
// ================================================================
async function boot() {
  renderLogos();
  // Look for a newer build in the background
  updater.check();
  // Restore game code pill if a code was active from a previous session
  try {
    const ts = _tournState();
    const savedCode = ts.active ? ts.code : localStorage.getItem('lb-game-code');
    if (savedCode) updateHeroCodePills(savedCode);
  } catch {}


  const params      = new URLSearchParams(window.location.search);

  // ?reset-cf=1 — clear stale CF profile so it's recreated on next ensureCFProfile call
  if (params.get('reset-cf') === '1') {
    try { localStorage.removeItem(CF_PROFILE_KEY); } catch {}
    ensureCFProfile._done = false;
    const clean = window.location.pathname + window.location.hash;
    history.replaceState(null, '', clean);
  }

  // /t/CODE or ?t=CODE — a tournament link; kept until a profile exists. The organiser key comes after the #.
  const linkTourn = tournamentFromLocation();
  if (linkTourn) {
    keepPending(linkTourn);
    params.delete('t');
    const qs = params.toString();
    history.replaceState(null, '', '/' + (qs ? '?' + qs : ''));
  }

  const joinToken   = params.get('join');
  const tournViewId = params.get('tournament');
  const troundParam = params.get('tround');
  const groupParam  = params.get('group');
  const fromAlias   = params.get('from');

  // /f/CODE or ?f=CODE — friend invite link; keep it until a profile exists, then confirm
  _linkRecovery = takeRecoveryParams();   // #recover= / #move= / #verify-email=, removed from the URL at once
  _handleLinkRecovery();
  const linkInvite = inviteFromLocation();
  if (linkInvite) {
    if (linkInvite.code) setPendingInvite(linkInvite);
    const p2 = new URLSearchParams(window.location.search);
    p2.delete('f');
    const qs = p2.toString();
    history.replaceState(null, '', '/' + (qs ? '?' + qs : '') + window.location.hash);
  }

  // ?from=ALIAS — someone shared their friend link; store for after sign-in
  if (fromAlias) {
    try { sessionStorage.setItem('lb-from-alias', fromAlias.toUpperCase()); } catch {}
    // Strip the ?from= param from the URL bar without reloading
    const clean = window.location.pathname + window.location.hash;
    history.replaceState(null, '', clean);
  }

  if (tournViewId) { await handleTournamentViewLink(tournViewId); return; }
  if (joinToken) {
    // Competition QR payloads are base64url-encoded JSON with v:1
    // SMS invite tokens are short UUIDs — route them differently
    let isCompPayload = false;
    try {
      const b64 = joinToken.replace(/-/g, '+').replace(/_/g, '/');
      const pad = (4 - (b64.length % 4)) % 4;
      const obj = JSON.parse(atob(b64 + '='.repeat(pad)));
      if (obj && obj.v === 1 && obj.cid) isCompPayload = true;
    } catch {}

    if (!isCompPayload) {
      await handleJoinFlow(joinToken, troundParam, groupParam);
      return;
    }
    // Competition payload is handled by the competition join handler below (line ~2995)
    // — fall through to normal app init so showHome() fires lb-app-ready
  }

  // Register service worker for push notifications (non-blocking)
  registerServiceWorker().catch(() => {});

  // Ask the browser to keep local data (profile, rounds) from being evicted
  try { navigator.storage?.persist?.().catch(() => {}); } catch {}

  authOnStateChange(async (event, user) => {
    if (event === 'PASSWORD_RECOVERY') { showResetPasswordScreen(); return; }
    if (user) await onSignedIn(user);
    else      onSignedOut();
  });
}

// ================================================================
// AUTH
// ================================================================
function onSignedOut() {
  currentUser = null; currentProfile = null; roundId = null; gameState = null;
  if (MULTI_USER) showScreen('screen-home');
  // In local mode: auth state change to SIGNED_OUT does not occur
  // (local authOnStateChange always fires SIGNED_IN with the local owner)
}


let _joiningViaInvite = false;

async function onSignedIn(user) {
  currentUser = user;

  // Subscribe to push notifications (non-blocking — won't delay sign-in)
  if (MULTI_USER) subscribeToPush(user.id).catch(() => {});

  // ── IndexedDB health check ─────────────────────────────────────
  // iOS Safari clears IDB under low-storage conditions — warn early
  // so users know scoring reliability may be affected.
  try {
    const testKey  = '__idb_health__';
    const testDb   = indexedDB.open('_lb_health_test', 1);
    await new Promise((resolve, reject) => {
      testDb.onerror   = () => reject(testDb.error);
      testDb.onsuccess = e => {
        const db  = e.target.result;
        const tx  = db.transaction ? null : null; // just opening is enough
        db.close();
        // Try a quick write to localStorage as secondary check
        try { localStorage.setItem(testKey, '1'); localStorage.removeItem(testKey); } catch {}
        resolve();
      };
      testDb.onupgradeneeded = () => {}; // new DB, that's fine
    });
    console.log('[idb] health check passed');
  } catch (idbErr) {
    console.warn('[idb] health check FAILED:', idbErr);
    // Show a persistent warning banner
    const existing = document.getElementById('idb-warning-banner');
    if (!existing) {
      const banner = document.createElement('div');
      banner.id = 'idb-warning-banner';
      banner.style.cssText = `position:fixed;top:0;left:0;right:0;z-index:99999;
        background:#b45309;color:#fff;padding:0.5rem 1rem;text-align:center;
        font-family:var(--font-ui);font-size:0.85rem;font-weight:700;
        letter-spacing:0.03em;line-height:1.4;`;
      banner.innerHTML = `Local storage unavailable — scores will only save if connected.
        <span onclick="this.parentElement.remove()" 
          style="margin-left:0.75rem;cursor:pointer;opacity:0.7;">✕</span>`;
      document.body.prepend(banner);
    }
  }

  try {
    await coursesEnsureDefaults(user.id);
    currentProfile = await profileLoad(user.id);
    allCourses     = await coursesLoadAll();
    allFriends     = await friendsLoad(user.id);
    _syncCourses({ force: true });

    // ── Repair unnamed CF friends (added before name-fix was deployed) ──
    // Fire-and-forget: re-fetches the CF profile for any friend stored with
    // a blank name, patches the local record silently.
    (async () => {
      try {
        const unnamed = await guestProfilesFindUnnamed();
        if (!unnamed.length) return;
        await Promise.allSettled(unnamed.map(async p => {
          try {
            const cfProf = await _workerFetch(`/player/${p.cfProfileId}`);
            const rawName = (cfProf.name ?? '').trim();
            if (!rawName) return; // still no name on CF — nothing to do
            const parts = rawName.split(/\s+/);
            await guestProfileUpdate(p.id, {
              first_name: parts[0]                    ?? null,
              last_name:  parts.slice(1).join(' ') || null,
              hcp:        cfProf.handicapIndex        ?? p.hcp,
            });
            console.log('[repair] Fixed unnamed friend:', rawName);
          } catch (e) {
            console.warn('[repair] Could not fix friend', p.id, e.message);
          }
        }));
        allFriends = await friendsLoad(user.id);
      } catch (e) {
        console.warn('[repair] unnamed-friend pass failed:', e.message);
      }
    })();

    // ── Handicap index check — fires once per app session ───────────────
    // Show on every fresh app open (not on every navigation). Gated by
    // sessionStorage so it fires once per browser session, not per sign-in event.
    (async () => {
      try {
        const hcpKey = 'lb-hcp-checked';
        const alreadyChecked = (() => { try { return sessionStorage.getItem(hcpKey); } catch { return null; } })();
        if (!alreadyChecked && currentProfile) {
          try { sessionStorage.setItem(hcpKey, '1'); } catch {}
          const currentHcp = currentProfile.hcp;
          const hcpDisplay = (currentHcp !== null && currentHcp !== undefined)
            ? Number(currentHcp).toFixed(1)
            : 'not set';

          // Build modal overlay
          const overlay = document.createElement('div');
          overlay.id = 'hcp-check-overlay';
          overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:10000;display:flex;align-items:center;justify-content:center;padding:1rem;';

          const box = document.createElement('div');
          box.style.cssText = 'background:var(--surface,#fff);border-radius:16px;padding:1.5rem;max-width:360px;width:100%;box-shadow:0 8px 32px rgba(0,0,0,0.25);';

          box.innerHTML = `
            <h3 style="margin:0 0 0.5rem;font-size:1.15rem;">Your Handicap Index</h3>
            <p style="margin:0 0 1rem;font-size:0.95rem;color:var(--text-muted,#666);">
              Current index: <strong>${hcpDisplay}</strong>
            </p>
            <p style="margin:0 0 1.25rem;font-size:0.9rem;">Has your handicap index changed?</p>
            <div style="display:flex;flex-direction:column;gap:0.6rem;">
              <div style="display:flex;gap:0.5rem;align-items:center;">
                <input id="hcp-new-val" type="number" step="0.1" min="0" max="54"
                  placeholder="New index (e.g. 14.2)"
                  style="flex:1;padding:0.6rem 0.75rem;border:1.5px solid var(--border,#ddd);border-radius:10px;font-size:1rem;">
                <button id="hcp-update-btn" class="btn btn-primary"
                  style="padding:0.6rem 1rem;white-space:nowrap;">Update</button>
              </div>
              <button id="hcp-no-change-btn" class="btn btn-secondary"
                style="width:100%;padding:0.65rem;">No change — looks right</button>
            </div>`;

          overlay.appendChild(box);
          document.body.appendChild(overlay);

          const closeModal = () => { try { overlay.remove(); } catch {} };

          document.getElementById('hcp-no-change-btn').addEventListener('click', closeModal);

          document.getElementById('hcp-update-btn').addEventListener('click', async () => {
            const input = document.getElementById('hcp-new-val');
            const newVal = parseFloat(input?.value);
            if (isNaN(newVal) || newVal < 0 || newVal > 54) {
              input.style.border = '1.5px solid red';
              return;
            }
            try {
              await profileSave({ ...currentProfile, hcp: newVal });
              currentProfile = await profileLoad(user.id);
              syncHcpToCF(newVal).catch(() => {});
              _cloudStartup().catch(() => {});
              // ── Refresh header stat immediately ──────────────────
              _renderHomeHead();
              const toast = document.createElement('div');
              toast.textContent = `Handicap index updated to ${newVal.toFixed(1)}`;
              toast.style.cssText = 'position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:var(--green,#22c55e);color:#fff;padding:0.65rem 1.25rem;border-radius:20px;font-weight:800;font-size:0.9rem;z-index:11000;pointer-events:none;white-space:nowrap;';
              document.body.appendChild(toast);
              setTimeout(() => toast.remove(), 2800);
            } catch (e) {
              console.warn('[hcp-check] save failed:', e);
            }
            closeModal();
          });
        }
      } catch (e) {
        console.warn('[hcp-check] error:', e);
      }
    })();
    // ────────────────────────────────────────────────────────────────────

    if (MULTI_USER) subscribeToFriendRequests();
    if (MULTI_USER) subscribeToGameInvites();
    // Ensure this device has a CF player profile (non-blocking)
    ensureCFProfile().catch(() => {});
    // Cloud identity (silent migration), cloud friends, pending invite link (non-blocking)
    _cloudStartup().catch(() => {});

    // Check for pending reverse-friend entries (added by the other person via swap)
    // Fire-and-forget: silently add any pending friends without blocking sign-in.
    (async () => {
      try {
        const myLocal = _cfProfileLoad();
        if (!myLocal?.id) return;
        const { friends } = await _workerFetch(`/pending-friends/${myLocal.id}`);
        if (!friends?.length) return;
        for (const profile of friends) {
          const already = allFriends.some(f => f.cfProfileId === profile.id || f.cfAlias === profile.alias);
          if (!already) await _addFriendFromCFProfile(profile);
        }
        if (friends.length) {
          allFriends = await friendsLoad(user.id);
          const names = friends.map(f => f.name).join(', ');
          const t = document.createElement('div');
          t.textContent = `Friend added: ${names}`;
          t.style.cssText = 'position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:var(--green);color:#fff;padding:0.65rem 1.25rem;border-radius:20px;font-weight:800;font-size:0.9rem;z-index:9999;pointer-events:none;white-space:nowrap;';
          document.body.appendChild(t);
          setTimeout(() => t.remove(), 2800);
        }
      } catch { /* network offline or no pending — silently ignore */ }
    })();

    // Handle ?from=ALIAS friend link — resolve and offer to add as friend
    const fromAlias = (() => { try { return sessionStorage.getItem('lb-from-alias'); } catch { return null; } })();
    if (fromAlias) {
      try { sessionStorage.removeItem('lb-from-alias'); } catch {}
      try {
        const profile = await _workerFetch(`/player/alias/${encodeURIComponent(fromAlias)}`);
        const already = allFriends.some(f => f.cfProfileId === profile.id || f.cfAlias === profile.alias);
        if (!already) {
          const add = await _ask(`Add ${profile.name} to your friends?`, `Their code is ${profile.alias}.`, 'Add friend');
          if (add) {
            await _addFriendFromCFProfile(profile);
            const t = document.createElement('div');
            t.textContent = `Added: ${profile.name}`;
            t.style.cssText = 'position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:var(--green);color:#fff;padding:0.65rem 1.25rem;border-radius:20px;font-weight:800;font-size:0.9rem;z-index:9999;pointer-events:none;white-space:nowrap;';
            document.body.appendChild(t);
            setTimeout(() => t.remove(), 2800);
          }
        }
      } catch (e) {
        console.warn('[from-alias] lookup failed:', e.message);
      }
    }

    const joinToken  = sessionStorage.getItem('lb-join-token');
    const joinTround = sessionStorage.getItem('lb-join-tround');
    const joinGroup  = sessionStorage.getItem('lb-join-group');
    if (joinToken) {
      sessionStorage.removeItem('lb-join-token');
      sessionStorage.removeItem('lb-join-tround');
      sessionStorage.removeItem('lb-join-group');
      if (joinTround && joinGroup) {
        await joinTournamentRoundAsScorer(user, joinTround, parseInt(joinGroup));
        return;
      }
    }

    if (_joiningViaInvite) return;

    // Stage 2: use _collectRecoverableRounds to merge all sources
    const actives = await _collectRecoverableRounds(user.id);

    const back = _takeReturn();   // the app has just updated itself
    if (back && await _returnTo(back)) {
      // the page that was showing is open again
    } else if (actives.length > 0) {
      await resumeRound(actives[0].id);
    } else {
      const restored = await tryRestoreSetupState();
      if (!restored) await showHome();
    }
    await tourneyFlow.start();   // a tournament link that was opened, and scores still to send
  } catch (err) {
    console.error('onSignedIn error', err);
    await showHome();
  } finally {
    _booted = true;
  }
}


// ================================================================
// HOME SCREEN
// ================================================================
// Track whether we've shown the first-launch restore prompt this session
let _firstLaunchRestoreShown = false;

async function showHome() {
  showScreen('screen-home');
  renderLogos();
  setActiveBottomNav('nav-play');
  _paintLastCount(); _seedRecents();
  // Signal that the app is ready (used by the ?join= URL handler)
  window.dispatchEvent(new Event('lb-app-ready'));

  // Show no-profile modal if no profile is loaded yet
  const noProfileModal = document.getElementById('no-profile-modal');
  if (noProfileModal) {
    if (!currentProfile) {
      _setNoProfileHint();
      _setLoggedOutPage();
      noProfileModal.style.display = '';
      // Give a dead invite a moment to be spotted, so the card doesn't show its code
      Promise.race([_renderSignupInvite(), new Promise(r => setTimeout(r, 2500))]).catch(() => {}).then(() => { if (!_loggedOut()) installer.atSignup(); });
    } else {
      noProfileModal.style.display = 'none';
    }
  }

  // First-launch restore prompt — show once per session if no user courses exist
  if (!_firstLaunchRestoreShown) {
    _firstLaunchRestoreShown = true;
    const hasUserCourses = allCourses.some(c => !c.isDefault);
    const hasSeenPrompt  = (() => { try { return !!localStorage.getItem('lb-restore-prompted'); } catch { return false; } })();
    if (!hasUserCourses && !hasSeenPrompt) {
      try { localStorage.setItem('lb-restore-prompted', '1'); } catch {}
      if (currentProfile) _promptRestore();   // the first-visit page has its own Log in button
    }
  }

  // Update invite badges on home buttons
  if (currentUser) updateActiveGamesBadge();

  _renderHomeHead();
  _renderHomeCourse();
  tourneyFlow.atHome().catch(e => console.warn('[tournament] home', e));

  try {
    // Stage 2: use unified collector so IDB-only rounds appear in badge/card
    await _collectRecoverableRounds(currentUser.id);
  } catch {}

  // Populate Best Score / Rounds stats
  loadProfileStats(_myDisplayName());
  installer.atHome();
}

// iOS keeps a Home Screen app's storage separate from Safari's, so a profile
// created in a Safari tab (e.g. from a shared link) is not visible in the
// installed app, and vice versa. Explain this on the no-profile modal.
function _isStandaloneApp() {
  return window.navigator.standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches === true;
}
function _isIOSDevice() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function _setNoProfileHint() {
  const el = document.getElementById('no-profile-hint');
  if (!el) return;
  let html = '';
  const invite = peekPendingInvite();
  document.getElementById('btn-np-invite').hidden = !_isStandaloneApp() || !!invite || !!peekPending();
  if (invite && _isIOSDevice() && !_isStandaloneApp()) {
    // The Home Screen app can't see this tab, so the invite has to be used again there
    html = '<strong>Already have Leaderboard on your Home Screen, or want it there?</strong> Don’t create a player here. '
      + `Open it from its icon, tap <strong>Scan a code</strong> on Home, then scan again or type <strong>${_esc(invite.code)}</strong>. `
      + 'To add it, tap Share, then Add to Home Screen. Then tap <strong>I have an invite</strong> in the app.';
  } else if (_isStandaloneApp()) {
    html = '<strong>Made a profile in Safari or another browser?</strong> It stays there and does not carry over to this app. '
      + (_isIOSDevice() ? 'Open ldrbd.app in that browser, go to Profile, tap <strong>Add Leaderboard to your Home Screen</strong>, then <strong>Get my code</strong>. Tap <strong>Log in</strong> here and enter it. '
        : 'Open ldrbd.app in that browser, go to Profile, Backup and tap <strong>Create</strong> beside Recovery code. Then tap <strong>Log in</strong> here and enter that code. ')
      + 'Or just create a new profile here.';
  } else if (_isIOSDevice()) {
    html = '<strong>Using the Home Screen app?</strong> Add it first (Share, then Add to Home Screen), open it from the icon and create your profile there. '
      + 'A profile made in this browser tab will not appear in the Home Screen app.';
  }
  el.innerHTML = html;
  el.style.display = html ? '' : 'none';
}

// "Afternoon, Steve. Handicap 18.7" and the initials beside it
function _renderHomeHead() {
  const el = document.getElementById('home-greeting');
  if (!el) return;
  const h = new Date().getHours(), first = currentProfile?.first_name?.trim();
  const part = h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
  el.textContent = !currentProfile ? '' : `${part}${first ? `, ${first}` : ''}.${currentProfile.hcp != null && currentProfile.hcp !== '' ? ` Handicap ${_hcpcFmtIndex(currentProfile.hcp)}` : ''}`;
  document.getElementById('home-avatar').textContent = currentProfile ? toInitials(_myDisplayName() ?? '').slice(0, 2) || '–' : '–';
}

async function loadProfileStats(myName) {
  const profRounds = document.getElementById('profile-stat-rounds'), profBest = document.getElementById('profile-stat-best');

  // Best score / rounds played
  try {
    const rounds = await roundsLoadHistory(currentUser.id);
    if (profRounds) profRounds.textContent = String(rounds.length);

    let best = null;
    rounds.forEach(r => {
      const state = r.game_state;
      if (!state || state.format !== 'stableford') return;
      const summary = getResultSummary(state);
      const mine = summary.scores?.find(s => s.nm === myName);
      if (mine && (best === null || mine.score > best)) best = mine.score;
    });
    if (profBest) profBest.textContent = best != null ? `${best} pts` : '--';
  } catch {
    if (profBest) profBest.textContent = '--';
  }
}

// Bottom nav active-state helper
function setActiveBottomNav(activeId) {
  document.querySelectorAll('.bottom-nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.id === activeId);
  });
}

// ── Hold-delay for setup buttons ─────────────────────────────────
// Adds a short press-and-hold requirement to touch events on an element
// so accidental brushes don't trigger navigation.
// Does NOT affect mouse/click events — desktop works unchanged.
// Usage: holdTouch(el)  — wraps existing click handler, 150 ms default
//        holdTouch(el, fn, 200)  — fires fn instead of click
function holdTouch(el, fn, ms = 100) {
  if (!el) return;
  let timer = null;
  let startX = 0, startY = 0;

  const cancel = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    el.classList.remove('is-pressing');
  };

  el.addEventListener('touchstart', (e) => {
    // Only handle single-finger taps
    if (e.touches.length !== 1) return;
    e.preventDefault(); // suppress synthetic click
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    el.classList.add('is-pressing');
    timer = setTimeout(() => {
      timer = null;
      el.classList.remove('is-pressing');
      if (fn) {
        fn(e);
      } else {
        el.click(); // fire existing click handler
      }
    }, ms);
  }, { passive: false });

  el.addEventListener('touchmove', (e) => {
    if (!timer) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) cancel(); // finger moved — scroll intent
  }, { passive: true });

  el.addEventListener('touchend',    cancel, { passive: true });
  el.addEventListener('touchcancel', cancel, { passive: true });

  // Desktop / mouse support — touchstart fires e.preventDefault() which
  // already suppresses the synthetic click on touch devices, so this
  // listener only fires on genuine mouse clicks (no double-fire on touch).
  if (fn) {
    el.addEventListener('click', fn);
  }
}

// Apply hold-delay to all setup-screen action buttons
// Runs after DOM is ready (we're at module top-level, DOM is parsed)
[
  'btn-setup-course-next',
  'btn-setup-players-next',
  'btn-setup-groups-next',
  'btn-setup-pairs-next',
  'btn-setup-add-new-player',
  'btn-setup-add-from-friends',
  'btn-tee-off',
].forEach(id => holdTouch(document.getElementById(id)));

// Static holes-count buttons (18 / Front 9 / Back 9) on the course setup screen
document.querySelectorAll('[data-holes]').forEach(btn => holdTouch(btn));

// ── Home screen ──────────────────────────────────────────────────
document.querySelectorAll('.home-count').forEach(btn => holdTouch(btn, () => setupFlow.choose(Number(btn.dataset.count))));
holdTouch(document.getElementById('btn-home-tournament'), () => showTournamentHub());
holdTouch(document.getElementById('btn-home-scan'), () => openScanner('home'));
holdTouch(document.getElementById('btn-home-share'), () => showShareCode());
holdTouch(document.getElementById('btn-home-calc'), () => showHcpCalc());
document.getElementById('home-avatar')?.addEventListener('click', () => { setActiveBottomNav('nav-profile'); showProfile(); });

// ================================================================
// HANDICAP CALCULATOR
// Course HCP (WHS) = Index × Slope / 113 + (Course Rating − Par), kept
// unrounded; Playing HCP = round(unrounded Course HCP × allowance %).
// ================================================================
const HCPC_PCTS = [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50];
const _hcpc = { courseId: null, teeIdx: 0, pct: 100 };

// Parses an index typed as "12.4", "12,4", "+1.2" (plus handicap → negative)
function _hcpcParseIndex(str) {
  const t = String(str ?? '').trim().replace(',', '.');
  if (!t) return null;
  const plus = t.startsWith('+');
  const n = parseFloat(plus ? t.slice(1) : t);
  if (isNaN(n) || n > 54 || n < -10) return null;
  return plus ? -Math.abs(n) : n;
}

const BAD_INDEX = 'Enter an index up to 54, such as 12.4.';

// Whole-number handicap for display: negative = plus handicap
function _hcpcFmtWhole(n) {
  if (n == null || isNaN(n)) return '--';
  return n < 0 ? `+${Math.abs(n)}` : String(n);
}
function _hcpcFmtIndex(n) {
  if (n == null || isNaN(Number(n))) return '--';
  const v = Number(n);
  return v < 0 ? `+${Math.abs(v).toFixed(1)}` : v.toFixed(1);
}

function _hcpcTee() {
  const course = allCourses.find(c => c.id === _hcpc.courseId) ?? null;
  return { course, tee: course?.tees?.[_hcpc.teeIdx] ?? null };
}
function _hcpcPar(tee) {
  return Array.isArray(tee?.par) ? tee.par.reduce((a, b) => a + (Number(b) || 0), 0) : (Number(tee?.par) || 72);
}

// Course handicap (unrounded) for an index, or for a friend (uses their stored
// home-course handicap for this tee when they have one). Returns { course, source }.
function _hcpcCourseHcp(idx, friend = null) {
  if (idx == null || isNaN(idx)) return null;
  const { course, tee } = _hcpcTee();
  const teeName = tee?.name ?? null;
  if (friend && course && teeName && friend.home_course_id === course.id
      && friend.home_course_handicaps?.[teeName] != null) {
    const td  = friend.home_course_handicaps[teeName];
    const crs = typeof td === 'object' ? td.course : Number(td);
    if (crs != null && !isNaN(crs)) return { course: Number(crs), source: 'home' };
  }
  if (tee?.courseRating && tee?.slopeRating) {
    return { course: idx * tee.slopeRating / 113 + (tee.courseRating - _hcpcPar(tee)), source: 'calc' };
  }
  return { course: idx, source: 'index' };
}
function _hcpcPlaying(res) {
  return res ? Math.round(res.course * _hcpc.pct / 100) : null;
}

function _hcpcRender() {
  const { course, tee } = _hcpcTee();
  const info = document.getElementById('hcpc-tee-info');
  if (info) {
    const bits = [];
    if (tee?.courseRating) bits.push(`CR ${tee.courseRating}`);
    if (tee?.slopeRating)  bits.push(`Slope ${tee.slopeRating}`);
    if (tee)               bits.push(`Par ${_hcpcPar(tee)}`);
    info.textContent = bits.join(' · ');
  }
  document.getElementById('hcpc-pct-label').textContent = `${_hcpc.pct}%`;

  const idx = _hcpcParseIndex(document.getElementById('hcpc-index')?.value);
  const res = _hcpcCourseHcp(idx);
  document.getElementById('hcpc-course-hcp').textContent  = res ? _hcpcFmtWhole(Math.round(res.course)) : '--';
  document.getElementById('hcpc-playing-hcp').textContent = res ? _hcpcFmtWhole(_hcpcPlaying(res)) : '--';
  document.getElementById('hcpc-note').textContent =
    !res ? 'Enter a handicap index and choose a course.'
    : !course ? 'Choose a course to use its slope and rating.'
    : res.source === 'index' ? `This tee has no slope or rating, so the index is used. We then take ${_hcpc.pct}% and round to the nearest whole number.`
    : `Index adjusted for the slope and rating of the tees, then ${_hcpc.pct}% taken and rounded to the nearest whole number.`;

  if (document.getElementById('modal-hcpc-friends')?.classList.contains('open')) _hcpcRenderFriends();
}

function _hcpcRenderTees() {
  const { course } = _hcpcTee();
  const sel  = document.getElementById('hcpc-tee');
  const tees = course?.tees ?? [];
  sel.innerHTML = tees.length
    ? tees.map((t, i) => `<option value="${i}">${escapeHtmlHcpc(t.name ?? `Tee ${i + 1}`)}</option>`).join('')
    : '<option value="">--</option>';
  sel.disabled = !tees.length;
  if (tees.length) sel.value = String(_hcpc.teeIdx);
  paintSelect(sel, tees[_hcpc.teeIdx]);
}
function escapeHtmlHcpc(str) {
  return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function _hcpcSelectCourse(courseId) {
  _hcpc.courseId = courseId || null;
  const { course } = _hcpcTee();
  let ti = 0;
  if (course) {
    const lastTee = localStorage.getItem(`lb-last-tee-${course.id}`);
    const li = lastTee ? (course.tees ?? []).findIndex(t => t.name === lastTee) : -1;
    if (li >= 0) ti = li;
  }
  _hcpc.teeIdx = ti;
  _hcpcRenderTees();
  _hcpcRender();
}

function _hcpcBuildWheel() {
  const wheel = document.getElementById('hcpc-wheel');
  if (!wheel || wheel.dataset.built) return;
  wheel.dataset.built = '1';
  wheel.innerHTML = HCPC_PCTS.map((p, i) =>
    `<div class="hcpc-wheel-item" role="option" data-i="${i}">${p}%</div>`).join('');
  const itemH = () => wheel.querySelector('.hcpc-wheel-item')?.offsetHeight || 42;
  const sync = () => {
    const i = Math.max(0, Math.min(HCPC_PCTS.length - 1, Math.round(wheel.scrollTop / itemH())));
    wheel.querySelectorAll('.hcpc-wheel-item').forEach((el, j) => {
      el.classList.toggle('active', j === i);
      el.setAttribute('aria-selected', String(j === i));
    });
    if (HCPC_PCTS[i] !== _hcpc.pct) { _hcpc.pct = HCPC_PCTS[i]; _hcpcRender(); }
  };
  wheel.addEventListener('scroll', sync, { passive: true });
  wheel.addEventListener('click', e => {
    const item = e.target.closest('.hcpc-wheel-item');
    if (item) wheel.scrollTo({ top: Number(item.dataset.i) * itemH(), behavior: 'smooth' });
  });
  wheel.addEventListener('keydown', e => {
    const i = HCPC_PCTS.indexOf(_hcpc.pct);
    const n = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : null;
    if (n == null || n < 0 || n >= HCPC_PCTS.length) return;
    e.preventDefault();
    wheel.scrollTo({ top: n * itemH(), behavior: 'smooth' });
  });
  wheel._hcpcSync = sync;
}

function _hcpcSetPct(pct) {
  const wheel = document.getElementById('hcpc-wheel');
  const i = Math.max(0, HCPC_PCTS.indexOf(pct));
  _hcpc.pct = HCPC_PCTS[i];
  const h = wheel.querySelector('.hcpc-wheel-item')?.offsetHeight || 42;
  wheel.scrollTop = i * h;
  wheel._hcpcSync?.();
}

function showHcpCalc() {
  const sel = document.getElementById('hcpc-course');
  sel.innerHTML = '<option value="">-- Select course --</option>';
  allCourses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name + (c.location ? ` (${c.location})` : '') + (c.provisional ? ', provisional' : '');
    sel.appendChild(opt);
  });
  // Keep the last chosen course if it still exists, else the home/default course
  const keep = _hcpc.courseId && allCourses.some(c => c.id === _hcpc.courseId) ? _hcpc.courseId : null;
  const home = currentProfile?.home_course_id && allCourses.some(c => c.id === currentProfile.home_course_id)
    ? currentProfile.home_course_id : null;
  const dflt = allCourses.find(c => c.is_default)?.id ?? null;
  const pick = keep ?? home ?? dflt ?? '';
  sel.value = pick;
  const keepTee = keep ? _hcpc.teeIdx : null;
  _hcpcSelectCourse(pick);
  if (keepTee != null) { _hcpc.teeIdx = keepTee; _hcpcRenderTees(); }

  // Start the manual box with my own index
  const idxEl = document.getElementById('hcpc-index');
  if (!idxEl.value && currentProfile?.hcp != null && !isNaN(Number(currentProfile.hcp))) {
    idxEl.value = _hcpcFmtIndex(currentProfile.hcp);
  }

  _hcpcBuildWheel();
  showScreen('screen-hcp-calc');
  _hcpcSetPct(_hcpc.pct);
  _hcpcRender();
}

// Friends list: name, index and playing handicap at the current course/tee/%
function _hcpcRenderFriends() {
  const { course, tee } = _hcpcTee();
  document.getElementById('hcpc-friends-sub').textContent =
    [course?.name ?? 'No course', tee?.name, `${_hcpc.pct}%`].filter(Boolean).join(' · ');
  const list = document.getElementById('hcpc-friends-list');
  const q = document.getElementById('hcpc-friend-search')?.value ?? '';
  const friends = [...allFriends].sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
  if (!friends.length) {
    list.innerHTML = '<div class="hcpc-fl-empty">No friends yet — add some from the Friends tab.</div>';
    return;
  }
  list.innerHTML = friends.map(f => {
    const idx = f.hcp == null || f.hcp === '' ? null : Number(f.hcp);
    const res = _hcpcCourseHcp(idx, f);
    return `<div class="hcpc-fl-row" style="${_friendNameMatches(f.name, q) ? '' : 'display:none;'}">
      <span class="hcpc-fl-name">${escapeHtmlHcpc(f.name ?? '')}</span>
      <span class="hcpc-fl-idx">${_hcpcFmtIndex(idx)}</span>
      <span class="hcpc-fl-play">${res ? _hcpcFmtWhole(_hcpcPlaying(res)) : '--'}</span>
    </div>`;
  }).join('');
}

// ── Choosing a course from a drop-down ───────────────────────────
// The drop-down still holds the answer. Tapping it opens the same list as setup, with its sort and search.
// data-none is the row that picks no course, on the drop-downs where that is an answer.
function _openCoursePick(wrap) {
  const sel = wrap.querySelector('select'), modal = document.getElementById('modal-course-pick');
  if (!sel || sel.disabled) return;
  const none = document.getElementById('course-pick-none');
  const choose = id => {
    modal.classList.remove('open');
    if (sel.value !== id) { sel.value = id; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    wrap.focus();
  };
  none.hidden = !wrap.dataset.none;
  none.textContent = wrap.dataset.none ?? '';
  none.onclick = () => choose('');
  courseList(document.getElementById('course-pick-list'), {
    courses: () => allCourses, pick: c => choose(c.id),
    row: (c, _, miles) => courseRow(c, miles, _isProv(c) ? badgeHtml : ''),
    pins: () => ({ home: currentProfile?.home_course_id, recent: _recents().courses }),
  });
  modal.classList.add('open');
}
document.addEventListener('click', e => { const w = e.target.closest?.('.course-pick'); if (w) _openCoursePick(w); });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('course-pick')) { e.preventDefault(); _openCoursePick(e.target); }
});
document.getElementById('course-pick-close')?.addEventListener('click', () => document.getElementById('modal-course-pick').classList.remove('open'));

document.getElementById('hcpc-back')?.addEventListener('click', () => showHome());
document.getElementById('hcpc-course')?.addEventListener('change', e => _hcpcSelectCourse(e.target.value));
document.getElementById('hcpc-tee')?.addEventListener('change', e => {
  const v = parseInt(e.target.value, 10);
  _hcpc.teeIdx = isNaN(v) ? 0 : v;
  _hcpcRender();
});
document.getElementById('hcpc-index')?.addEventListener('input', () => _hcpcRender());
document.getElementById('hcpc-pick-friend')?.addEventListener('click', () => {
  const si = document.getElementById('hcpc-friend-search');
  if (si) si.value = '';
  _hcpcRenderFriends();
  document.getElementById('modal-hcpc-friends').classList.add('open');
});
document.getElementById('hcpc-friends-close')?.addEventListener('click', () =>
  document.getElementById('modal-hcpc-friends').classList.remove('open'));
document.getElementById('hcpc-friend-search')?.addEventListener('input', () => _hcpcRenderFriends());

// ── Bottom nav ────────────────────────────────────────────────────
document.getElementById('nav-profile')   ?.addEventListener('click', () => { setActiveBottomNav('nav-profile');    showProfile(); });
document.getElementById('nav-friends')   ?.addEventListener('click', () => { setActiveBottomNav('nav-friends');    showFriends(); });
document.getElementById('nav-history')   ?.addEventListener('click', () => { setActiveBottomNav('nav-history');    showHistory(); });
document.getElementById('nav-play')      ?.addEventListener('click', () => { setActiveBottomNav('nav-play');       showHome(); });
// nav-tournament hidden in nav but kept for back-compat; tile on home screen drives navigation now
document.getElementById('nav-tournament')?.addEventListener('click', () => { showTournamentHub(); });

document.getElementById('coming-soon-close')?.addEventListener('click', () => hide('modal-coming-soon'));
document.getElementById('btn-resume')?.addEventListener('click', async () => { if (roundId) await resumeRound(roundId); });

function updateCourseScreenForFormat(fmt) {
  const isScramble = fmt === 'texas' || fmt === 'groupscramble';
  const teamHcpField = document.getElementById('setup-team-hcp-field');
  if (teamHcpField) teamHcpField.classList.toggle('hidden', !isScramble);
}


function renderDrivesGrids() {
  const isGroupScramble = setup.scoring === 'groupscramble';
  const teamSize  = isGroupScramble ? (setup.players?.length || setup.numPlayers || 4) : (setup.texasTeamSize ?? 2);
  const holesVal  = setup.holes ?? 18;
  const numHoles  = (holesVal === 18) ? 18 : 9;

  // Count par-3s from current tee
  const course    = allCourses.find(c => c.id === setup.courseId);
  const tee       = course?.tees?.[setup.teeIdx ?? 0];
  let par3s       = 0;
  if (tee?.par) {
    const { offset, count } = holeRange(holesVal);
    par3s = tee.par.slice(offset, offset + count).filter(p => p === 3).length;
  }

  const maxTotal = Math.floor(numHoles / teamSize);
  const maxPar3  = Math.floor(par3s  / teamSize);

  function buildGrid(containerId, max, currentVal, onSelect) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    grid.innerHTML = '';
    for (let i = 0; i <= max; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'holes-btn' + (i === currentVal ? ' active' : '');
      btn.style.cssText = 'padding:0.45rem 0.3rem;font-size:1rem;';
      btn.textContent = i;
      btn.addEventListener('click', () => { onSelect(i); renderDrivesGrids(); saveSetupState('screen-setup-course'); });
      grid.appendChild(btn);
    }
  }

  buildGrid('texas-drives-total-grid', maxTotal, setup.texasDrivesTotal ?? 0,
    v => { setup.texasDrivesTotal = v || null; });
  buildGrid('texas-drives-par3-grid',  maxPar3,  setup.texasDrivesPar3  ?? 0,
    v => { setup.texasDrivesPar3  = v || null; });

  // Update hints with computed maxes
  const totalHint = document.getElementById('texas-drives-total-hint');
  const par3Hint  = document.getElementById('texas-drives-par3-hint');
  if (totalHint) totalHint.textContent = `Min. tee shots each player must use · max ${maxTotal} (${numHoles} holes ÷ ${teamSize} players)`;
  if (par3Hint)  par3Hint.textContent  = par3s
    ? `Min. tee shots on par 3s · max ${maxPar3} (${par3s} par 3s ÷ ${teamSize} players)`
    : 'Select a course to calculate par 3 max';
}

// ================================================================
// NEW ROUND — js/setup.js runs the screens; this is what it needs from the app
// ================================================================

// Course handicap for a player on a tee, kept unrounded until the allowance is taken.
// A handicap stored for their home course wins, as in playerHcpValues() below.
function exactCourseHandicap(p, teeIdx) {
  const tees = allCourses.find(c => c.id === setup.courseId)?.tees, tee = tees?.[teeIdx], idx = Number(p.hcpIndex) || 0;
  // Everyone is scored to the par of the round's tee, so a player on a tee with another par gets the difference
  const extra = tee && tees[setup.teeIdx] ? _hcpcPar(tee) - _hcpcPar(tees[setup.teeIdx]) : 0;
  const held = p.home_course_id && p.home_course_id === setup.courseId ? p.home_course_handicaps?.[tee?.name] : null;
  const crs  = held == null || held === '' ? NaN : Number(typeof held === 'object' ? held.course ?? NaN : held);
  if (Number.isFinite(crs)) return crs + extra;
  return extra + (tee?.courseRating && tee?.slopeRating ? idx * tee.slopeRating / 113 + (tee.courseRating - _hcpcPar(tee)) : idx);
}

// The tee last played on a course, as its place in the list
function _lastTee(course) {
  let name = null;
  try { name = localStorage.getItem(`lb-last-tee-${course?.id}`); } catch {}
  return Math.max(0, (course?.tees ?? []).findIndex(t => t.name === name));
}
// What was played lately, latest first: { courses: [ids], games: [ids], size }. Put above the lists in setup.
const RECENTS = 'lb-recents';
function _recents() {
  try { const r = JSON.parse(localStorage.getItem(RECENTS)); return { courses: r?.courses ?? [], games: r?.games ?? [], size: r?.size ?? null }; } catch { return { courses: [], games: [], size: null }; }
}
function _played({ course = null, game = null, size = null }) {
  const r = _recents(), first = (a, x) => (x ? [x, ...a.filter(y => y !== x)].slice(0, 6) : a);
  try { localStorage.setItem(RECENTS, JSON.stringify({ courses: first(r.courses, course), games: first(r.games, game), size: size ?? r.size })); } catch {}
}
// Filled in from the rounds in History: games and the number of players only the first time
async function _seedRecents() {
  try {
    if (!currentUser) return;
    const first = !localStorage.getItem(RECENTS), rounds = (await roundsLoadHistory(currentUser.id)).slice(0, 40);
    // Courses in History that are not in the list yet go after the ones that are, so rounds joined on a code or restored count too
    const plain = n => String(n ?? '').toLowerCase().replace(/\b(golf|club|course|the)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const idOf = r => { const n = r.course_name ?? r.game_state?.courseName; return n ? (allCourses.find(c => c.name === n) ?? allCourses.find(c => plain(c.name) === plain(n)))?.id : null; };
    const was = _recents(), courses = [...new Set([...was.courses.filter(id => allCourses.some(c => c.id === id)), ...rounds.map(idOf).filter(Boolean)])].slice(0, 6);
    if (allCourses.length && courses.join() !== was.courses.join()) localStorage.setItem(RECENTS, JSON.stringify({ ...was, courses }));
    if (!first || was.games.length) return;
    rounds.slice(0, 12).reverse().forEach(r => { const gs = r.game_state; _played({ game: gs && gameOfRound(gs)?.id, size: gs && !gs.tourn && gs.names?.length <= 4 ? gs.names?.length : null }); });
    _paintLastCount();
  } catch (e) { console.warn('[setup] no recent rounds', e); }
}
function _paintLastCount() {
  const n = _recents().size;
  document.querySelectorAll('.home-count').forEach(b => {
    const on = Number(b.dataset.count) === n;
    b.classList.toggle('is-last', on);
    b.querySelector('em')?.remove();
    if (on) b.insertAdjacentHTML('beforeend', '<em>Last time</em>');
  });
}
// Keep a guest for next time. The round doesn't wait for this.
async function _keepGuest(name, hcp) {
  if (allFriends.some(f => f.name?.trim().toLowerCase() === name.toLowerCase())) return;
  const [first, ...rest] = name.split(' ');
  try {
    await guestProfileCreate(currentUser?.id ?? null, { first_name: first, last_name: rest.join(' '), hcp, home_course_id: null, home_course_handicaps: {} });
    allFriends = await friendsLoad(currentUser?.id ?? null);
  } catch (e) { console.warn('[setup] guest not kept for next time', e); }
}

const _isProv = c => isProvisional(c, allCourses);
// A provisional course this player asked for is checked before it is used, or used with a tap to check later
function _checkFirst(course, use) {
  if (_isProv(course) && course.mine && !course.checked) openCourseCheck(course, { use }); else use();
}

const setupFlow = createSetup({
  setup,
  courses: () => allCourses, friends: () => allFriends, profile: () => currentProfile, user: () => currentUser,
  exactHandicap: exactCourseHandicap, holeRange,
  fmtIndex: _hcpcFmtIndex, parseIndex: _hcpcParseIndex, nameMatches: _friendNameMatches,
  showScreen, goHome: () => showHome(),
  save:  screen => { saveSetupState(screen); saveSetupDraft(); },
  clear: () => { clearSetupState(); clearSetupDraft(); },
  draft: readSetupDraft,
  lastTee: _lastTee, saveGuest: _keepGuest, recents: _recents,
  codeOk: text => !!normaliseInviteCode(text),
  useCode: (text, statusEl, onAdded) => { _onFriendAdded = onAdded; return openInviteConfirm(normaliseInviteCode(text), { statusEl }); },
  scanFriend: (statusEl, onAdded) => { _onFriendAdded = onAdded; openScanner('friend', { statusEl }); },
  inviteFriend: onAdded => { _onFriendAdded = onAdded; openFriendInviteModal(); },
  addCourse: onSaved => { cwiz.returnTo = 'flow'; cwiz.onSaved = onSaved; openCourseWizard(null); },
  start: plan => teeOff(plan),
  provisional: c => _isProv(c), badge: badgeHtml, checkFirst: _checkFirst, requestCourse: () => openCourseRequest(), courseList,
});

// ================================================================
// TOURNAMENTS — js/tournament.js runs the pages; this is what it needs from the app
// ================================================================
const tourneyFlow = createTournaments({
  courses: () => allCourses, friends: () => allFriends,
  me: () => (currentProfile && _myDisplayName() ? { name: _myDisplayName(), hcp: Number(currentProfile.hcp) || 0 } : null),
  homeCourse: () => allCourses.find(c => c.id === currentProfile?.home_course_id) ?? null,
  lastTee: _lastTee, saveGuest: _keepGuest, recents: _recents,
  fmtIndex: _hcpcFmtIndex, parseIndex: _hcpcParseIndex, nameMatches: _friendNameMatches,
  addCourse: onSaved => { cwiz.returnTo = 'flow'; cwiz.onSaved = onSaved; openCourseWizard(null); },
  provisional: c => _isProv(c), badge: badgeHtml, checkFirst: _checkFirst, requestCourse: () => openCourseRequest(), courseList,
  teeOf: course => teeOfCard(allCourses, course, course.tee.name),
  showScreen: (id, tab) => { showScreen(id); if (tab) setActiveBottomNav(tab); }, goHome: () => showHome(), homeOn: () => document.getElementById('screen-home').classList.contains('active'),
  showNav: on => { document.getElementById('bottom-nav').style.display = on ? 'flex' : 'none'; if (on) setActiveBottomNav(null); },
  sheet: setupFlow.sheet, closeSheet: setupFlow.closeSheet,
  store: idbTournaments, workerUrl: SYNC_WORKER_URL, siteUrl: 'https://ldrbd.app/',
  qr: async url => (await getQRMod()).toSVG(url, { errorCorrectionLevel: 'M', margin: 1, width: 190, color: { dark: '#06281b', light: '#ffffff' } }),
  scan: () => openScanner('tournament'), toast: _toast, showCopy: _showCopy, changed: () => backupSoon(),
  // The key to this player's cloud account, made first if they have none and make is true. null when there is none to be had.
  account: async make => {
    const id = cloudIdentity();
    if (id || !make || _cloudOff() || !_myDisplayName()) return id?.deviceToken ?? null;
    return (await ensureCloudIdentity({ displayName: _myDisplayName(), handicapIndex: currentProfile?.hcp ?? null, legacyAlias: _cfProfileLoad()?.alias ?? null }))?.deviceToken ?? null;
  },
  friendsChanged: () => { _syncCloudFriends().catch(e => console.warn('[cloud] friends sync:', e.code ?? e.message)); },
  round: () => gameState, startRound: _startTournamentRound, openRound: _openTournamentRound, endRound: _endTournamentRound,
  toScoring: () => { showScreen('screen-game'); renderGameTopBar(); renderScoreHeader(); renderHolePanel(); },
  older: {
    open: (code, joinFirst) => {
      if (!joinFirst) { showTournamentDetail(code); return; }
      showTournamentJoin();
      document.getElementById('join-tournament-code').value = code;
      document.getElementById('btn-join-lookup').click();
    },
    find: code => _tournWorkerFetch(`/tournament/${code}`).then(() => true, () => false),
  },
});
// New scores arrived or were sent: refresh whatever this round is showing
tourneyFlow.onPaint(() => {
  if (!gameState?.tourn) return;
  if (document.getElementById('screen-game').classList.contains('active')) renderScoreHeader();
  if (document.getElementById('screen-end-round').classList.contains('active')) _renderTournEnd();
});

// Messages and questions inside the app. The browser's own alert, confirm and prompt boxes are
// closed unseen by some browsers, which reads as the answer no. Each opens over everything else.
function _dialog({ title, text = '', copy = null, buttons }) {
  return new Promise(done => {
    const from = document.activeElement, el = document.createElement('div');
    el.className = 'su-shade app-ask open';
    el.innerHTML = `<div class="sheet su-sheet" role="alertdialog" aria-modal="true" aria-label="${_esc(title)}"><h2>${_esc(title)}</h2>${text ? `<p>${_esc(text)}</p>` : ''}
      ${copy != null ? `<label class="su-field"><input type="text" readonly value="${_esc(copy)}" aria-label="${_esc(title)}"></label>` : ''}
      ${buttons.map(([label, cls], i) => `<button type="button" class="${cls}" data-i="${i}">${_esc(label)}</button>`).join('')}</div>`;
    const close = i => { el.remove(); from?.focus?.({ preventScroll: true }); done(i); };
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (b) close(Number(b.dataset.i)); else if (e.target === el) close(-1);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') close(-1); });
    document.body.appendChild(el);
    (el.querySelector('input') ?? el.querySelector('[data-i]')).focus({ preventScroll: true });
    el.querySelector('input')?.select();
  });
}
function _tell(msg) { return _dialog({ title: String(msg), buttons: [['OK', 'su-next']] }); }
// True only when the yes button is pressed
function _ask(title, text, yes, { danger = false, no = 'Cancel' } = {}) {
  return _dialog({ title, text, buttons: danger ? [[yes, 'btn-text-danger'], [no, 'su-next']] : [[yes, 'su-next'], [no, 'su-quiet']] }).then(i => i === 0);
}
function _showCopy(title, copy) { return _dialog({ title, copy, buttons: [['Done', 'su-next']] }); }

function _toast(text, action = null) {
  document.getElementById('app-toast')?.remove();
  const t = Object.assign(document.createElement('div'), { id: 'app-toast', className: `app-toast${document.getElementById('screen-game')?.classList.contains('active') ? ' is-high' : ''}`, textContent: text });
  t.setAttribute('role', 'status');
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action.label });
    b.addEventListener('click', () => { t.remove(); action.run(); });
    t.append(b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.remove(), action ? 6000 : 2600);
}

// Score one group of a tournament with the ordinary scoring screens. Returns the round's id.
async function _startTournamentRound({ flow, plan, from, players, meId, course, holes, shift, state, tourn }) {
  const was = { ...setup }, scramble = isScramble(plan.game);   // a casual setup in progress is put back afterwards
  const short = shortNames(players.map(p => p.name)), first = i => short[i];
  Object.assign(setup, {
    flow, scoring: plan.game.format, teamScoringMode: flow.mode ?? 'match', category: null,
    texasScoringFmt: scramble ? flow.mode : 'stableford', texasMode: flow.method, texasTeamSize: plan.pairs ? 2 : players.length,
    texasDrivesTotal: scramble ? flow.drives : null, texasDrivesPar3: scramble ? flow.drives3 : null,
    courseId: course.id ?? null, teeIdx: 0, holes, gameDate: null, weather: '', gsHcpMode: null, groupName: null,
    numPlayers: players.length, numGroups: 1, playersPerGroup: null,
    players: players.map((p, i) => ({
      name: p.name, hcpIndex: p.adj ?? p.hcp, courseHandicap: Math.round(from[i]), gameHandicap: Math.round(from[i]), hcpSource: flow.basis,
      profileId: p.id === meId ? currentUser?.id ?? null : null, groupNumber: 1, isScorer: i === 0, isGuest: p.id !== meId,
    })),
    pairs: plan.pairs ? [0, 1].map(s => ({ name: `${first(s * 2)} and ${first(s * 2 + 1)}`, playerIndices: [s * 2, s * 2 + 1], groupNumber: 1 })) : [],
  });
  try {
    const id = await teeOff({ ...plan, tournament: { course: { ...course, tees: [course.tee] }, shift, state, tourn } });
    if (!id) throw new Error('Could not start the round. Try again.');
    tourneyFlow.saved(gameState).catch(e => console.warn('[tournament]', e));
    return id;
  } finally {
    Object.keys(setup).forEach(k => { delete setup[k]; });
    Object.assign(setup, was);
  }
}
// Taking over from another phone: play the holes it sent through the scoring again
function _replayCard(gs, card, ids) {
  let out = gs;
  card.log.forEach(({ g, p, pp }, h) => {
    out = processHole(out, g);
    if (p) out.log[h].pickups = p;
    if (pp) out.log[h].pairPickups = pp;
  });
  const marks = (list, unit) => Object.fromEntries(Object.entries(list).filter(([, m]) => ids.includes(m?.id)).map(([h, m]) => { const i = ids.indexOf(m.id); return [h, { playerIdx: i, playerName: gs.names[i], [unit]: Number(m[unit]) || 0 }]; }));
  return { ...out, ldResults: marks(card.ld, 'yards'), ntpResults: marks(card.ntp, 'cm') };
}
// False when the round is no longer on this phone
async function _openTournamentRound(id, { fix = false } = {}) {
  if (gameState && roundId === id) { enterGameScreen(); return true; }
  const held = await roundLoadById(id).catch(() => null) ?? await idbLoad(id).catch(() => null);
  if (!held) return false;
  if (fix) await roundReactivate(id);
  await resumeRound(id);
  // A match that was won early opens on its result, where any hole can be corrected
  if (fix && gameState?.tourn?.cup && _wonEarly(gameState) && !document.getElementById('screen-end-round').classList.contains('active')) await showEndRound();
  return true;
}
// The organiser closed the round before it was finished here: file it as it stands, so it is not offered as
// a round to continue. False while it is on screen; it is tried again the next time scores are fetched.
function _endTournamentRound(id) {
  if (gameState && roundId === id) return false;
  (async () => {
    const round = await roundLoadById(id), saved = (await idbLoad(id).catch(() => null))?.state;
    if (!round || round.status === 'completed') return;
    const state = (saved?.log?.length ?? 0) > (round.game_state?.log?.length ?? 0) ? saved : round.game_state;
    if (state?.log?.length) await roundComplete(id, state); else await roundDelete(id);
    await idbClear(id).catch(() => {});
    if (localStorage.getItem('lb-active-round') === id) { localStorage.removeItem('lb-active-round'); localStorage.removeItem('lb-game-state-cache'); }
  })().catch(err => console.warn('[tournament] round not filed', err));
  return true;
}
// The end of a tournament round: check the card, then send it
function _renderTournEnd() {
  const el = document.getElementById('er-tourn'), f = gameState?.tourn && tourneyFlow.finishing(gameState);
  el.innerHTML = '';
  if (!f) return;
  const places = gameState.names.map((_, i) => f.place(i)), solo = !['pairs', 'teams'].includes(gameOfRound(gameState)?.tab);
  const rows = solo ? gameState.names.map((_, i) => [_firstName(gameState, i), places[i]]) : isBestTwoTeam(gameState) || _isTeamScramble(gameState) ? [['Your team', places[0]]] : [0, 1].map(s => [_sideName(gameState, s), places[s * 2]]);
  el.innerHTML = `${f.lost ? `<div class="su-note is-red"><b>These scores can’t be sent</b><span>${_esc(f.err)}</span></div>` : ''}
    ${rows.some(r => r[1]) ? `<div class="section-label">In the tournament so far</div><div class="su-card">${rows.map(([n, p]) => `<div class="su-row"><span class="su-id"><b>${_esc(n)}</b></span><b>${p || '–'}</b></div>`).join('')}</div>` : ''}
    ${f.prizes.length ? `<div class="section-label">Prizes marked</div><div class="su-card">${f.prizes.map(p => `<div class="su-row"><span class="su-id"><b>${_esc(p.who)}</b><small>${_esc(p.text)}</small></span></div>`).join('')}</div>` : ''}`;
}

// The rules page for a round, with the choices it was started with
function openRoundRules(gs) {
  const game = gameOfRound(gs);
  if (!game) return;
  if (gs.tourn?.cup) { openRules(RYDER_RULES); return; }
  if (gs.tourn) { openRules(game, settingsLine({ ...gs.tourn.settings, holes: '', game })); return; }
  const holes = (gs.numHoles ?? 18) === 18 ? '18 holes' : gs.holeOffset ? 'Back 9' : 'Front 9';
  const mode  = !game.modes ? null : gs.format === 'groupscramble' ? 'stableford' : _teamModeOf(gs);
  openRules(game, settingsLine({ game, holes, mode, ...(gs.casual ? { pct: gs.allowancePct, basis: gs.hcpBasis, method: gs.texasMode, drives: gs.texasDrivesTotal, drives3: gs.texasDrivesPar3, carry: gs.skinsCarry, last: gs.skinsLast, ...choicesOf(gs) } : {}) }));
}
document.getElementById('btn-game-rules')?.addEventListener('click', () => openRoundRules(gameState));

// ================================================================
// SETUP -- COURSE (tournaments, join by code and older saved setups)
// ================================================================
function populateCourseSelect() {
  const sel = document.getElementById('setup-course-select');
  sel.innerHTML = '<option value="">-- Select course --</option>';
  allCourses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name + (c.location ? ` (${c.location})` : '') + (c.provisional ? ', provisional' : '');
    if (c.is_default) opt.selected = true;
    sel.appendChild(opt);
  });
  onCourseSelectChange();
}

function onCourseSelectChange() {
  const sel      = document.getElementById('setup-course-select');
  const courseId = sel.value;
  setup.courseId = courseId || null;
  const teeSel = document.getElementById('setup-tee-select');
  if (!courseId) {
    teeSel.innerHTML = '<option value="">-- Select a course first --</option>';
    hide('setup-si-preview');
    return;
  }
  const course = allCourses.find(c => c.id === courseId);
  if (!course) return;
  teeSel.innerHTML = '';
  (course.tees ?? []).forEach((t, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = t.name; teeSel.appendChild(opt);
  });

  // Default to last used tee for this course, otherwise first tee
  const lastTee  = localStorage.getItem(`lb-last-tee-${courseId}`);
  const lastIdx  = lastTee ? (course.tees ?? []).findIndex(t => t.name === lastTee) : -1;
  setup.teeIdx   = lastIdx >= 0 ? lastIdx : 0;
  teeSel.value   = String(setup.teeIdx);
  paintSelect(teeSel, course.tees?.[setup.teeIdx]);

  renderSIPreview(course, setup.teeIdx);
}

document.getElementById('setup-course-select')?.addEventListener('change', () => {
  onCourseSelectChange();
  if (setup.scoring === 'texas' || setup.scoring === 'groupscramble') renderDrivesGrids();
});
document.getElementById('setup-tee-select')?.addEventListener('change', e => {
  setup.teeIdx = parseInt(e.target.value, 10);
  const course = allCourses.find(c => c.id === setup.courseId);
  paintSelect(e.target, course?.tees?.[setup.teeIdx]);
  if (course) renderSIPreview(course, setup.teeIdx);
  if (setup.scoring === 'texas' || setup.scoring === 'groupscramble') renderDrivesGrids();
});

function renderSIPreview(course, teeIdx) {
  const tee  = course.tees?.[teeIdx]; if (!tee) return;
  const grid = document.getElementById('setup-si-grid');
  if (!grid) return;
  const { offset, count } = holeRange(setup.holes);
  const siSlice  = tee.si.slice(offset, offset + count);
  const parSlice = tee.par.slice(offset, offset + count);
  grid.innerHTML = siSlice.map((si, i) => `
    <div style="background:var(--surface2);border-radius:3px;padding:4px 2px;text-align:center;">
      <div style="display:flex;justify-content:space-between;font-family:var(--font-ui);font-weight:400;font-size:0.96rem;color:var(--muted2);line-height:1;">
        <span>${offset+i+1}</span><span>SI ${si}</span>
      </div>
      <div style="font-family:var(--font-ui);font-weight:400;font-size:1.4rem;color:var(--white);line-height:1.3;">Par ${parSlice[i]}</div>
    </div>`).join('');
  show('setup-si-preview');
}

document.querySelectorAll('[data-holes]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-holes]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    setup.holes = btn.dataset.holes === '18' ? 18 : btn.dataset.holes;
    const course = allCourses.find(c => c.id === setup.courseId);
    if (course) renderSIPreview(course, setup.teeIdx);
    // Hole numbers and par-3 eligibility shift with front9/back9 — re-render and clear stale selections
    if (setup.scoring === 'texas' || setup.scoring === 'groupscramble') renderDrivesGrids();
  });
});

function populateNumPlayerSelect() {
  const sel     = document.getElementById('setup-num-players');
  const fmt     = setup.scoring;
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(fmt);
  const label   = document.getElementById('setup-num-players-label');
  if (label) label.textContent = isPairs ? 'Number of Pairs' : fmt === 'best2' ? 'Players per Group' : 'Number of Players';

  sel.innerHTML = '';
  let min = 1, max = 12;
  if (fmt === 'split6')                                                { min = 3; max = 3; }
  else if (['betterball','csm','foursomes','greensomes'].includes(fmt)){ min = 2; max = 6; }
  else if (fmt === 'match')                                            { min = 2; max = 2; }
  else if (fmt === 'best2')                                            { min = 3; max = 4; }
  else if (['stableford','stroke'].includes(fmt))                      { min = 1; max = 12; }
  else                                                                 { min = 2; max = 12; }

  for (let n = min; n <= max; n++) {
    const opt = document.createElement('option');
    opt.value = n;
    if (isPairs) opt.textContent = `${n} pair${n !== 1 ? 's' : ''} (${n * 2} players)`;
    else         opt.textContent = `${n}`;
    if (n === (isPairs ? setup.numPlayers / 2 : setup.numPlayers)) opt.selected = true;
    sel.appendChild(opt);
  }
}

function populateNumGroupSelect() {
  const sel = document.getElementById('setup-num-groups');
  sel.innerHTML = '';
  for (let g = 1; g <= 20; g++) {
    const opt = document.createElement('option');
    opt.value = g; opt.textContent = g;
    if (g === setup.numGroups) opt.selected = true;
    sel.appendChild(opt);
  }
}

document.getElementById('setup-num-players')?.addEventListener('change', e => {
  const val     = parseInt(e.target.value, 10);
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);
  setup.numPlayers = isPairs ? val * 2 : val;
  populateNumGroupSelect();
});
document.getElementById('setup-num-groups')?.addEventListener('change', e => {
  setup.numGroups = parseInt(e.target.value, 10);
  if (setup.scoring === 'best2' && setup.playersPerGroup) {
    setup.numPlayers = setup.playersPerGroup * setup.numGroups;
  }
});
document.getElementById('setup-add-course-btn')?.addEventListener('click', () => { cwiz.returnTo = 'setup'; openCourseWizard(null); });
document.getElementById('setup-course-back')?.addEventListener('click', () => {
  clearSetupState(); clearSetupDraft(); showHome();
});
// Save & Close — save current setup position and return home
function saveSetupInPlace(screenId) {
  // Save draft to localStorage — stay on the current screen, just confirm inline.
  // Also write lb-setup-state so tryRestoreSetupState() can restore it from Active Games.
  saveSetupState(screenId);
  try {
    const course = allCourses.find(c => c.id === setup.courseId);
    const draft = {
      screen:     screenId,
      setup:      setup,
      scoring:    setup.scoring,
      courseName: course?.name ?? null,
      teeName:    course?.tees?.[setup.teeIdx]?.name ?? null,
      players:    (setup.players || []).filter(p => p.name).map(p => p.name),
      savedAt:    Date.now(),
    };
    localStorage.setItem('lb-setup-draft', JSON.stringify(draft));
    console.log('[saveSetupInPlace] draft saved for screen:', screenId,
      '| key present:', !!localStorage.getItem('lb-setup-draft'));
  } catch (err) {
    console.error('[saveSetupInPlace] failed:', err);
  }
  updateActiveGamesBadge();
  // Inline confirmation — pulse the save button green briefly, then show a toast
  const btnMap = {
    'screen-setup-course':   'setup-save-1',
    'screen-setup-players':  'setup-save-2',
    'screen-setup-groups':   'setup-save-3',
    'screen-setup-pairs':    'setup-save-pairs',
    'screen-setup-review':   'setup-save-review',
  };
  const btn = document.getElementById(btnMap[screenId]);
  if (btn) {
    const orig = btn.innerHTML;
    btn.innerHTML = 'Saved!';
    btn.style.background = 'var(--green)';
    btn.disabled = true;
    setTimeout(() => {
      btn.innerHTML = orig;
      btn.style.background = '';
      btn.disabled = false;
    }, 1800);
  }
  // Toast (stays on screen, doesn't navigate)
  const toast = document.createElement('div');
  toast.textContent = '💾 Game saved — visible in Active Games on Home';
  toast.style.cssText = `position:fixed;bottom:90px;left:50%;transform:translateX(-50%);
    background:var(--green);color:#fff;padding:0.65rem 1.25rem;border-radius:20px;
    font-weight:800;font-size:0.9rem;z-index:9999;pointer-events:none;
    white-space:nowrap;`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2800);
}

document.getElementById('setup-save-1')     ?.addEventListener('click', () => saveSetupInPlace('screen-setup-course'));
document.getElementById('setup-save-2')     ?.addEventListener('click', () => saveSetupInPlace('screen-setup-players'));
document.getElementById('setup-save-3')     ?.addEventListener('click', () => saveSetupInPlace('screen-setup-groups'));
document.getElementById('setup-save-pairs') ?.addEventListener('click', () => saveSetupInPlace('screen-setup-pairs'));
document.getElementById('setup-save-review')?.addEventListener('click', () => saveSetupInPlace('screen-setup-review'));

// Home buttons on setup screens — autosave current state then go home
function setupHomeAndSave(screenId) {
  saveSetupInPlace(screenId);   // saves draft + state, updates badge, shows toast
  showHome();
}
document.getElementById('setup-home-1')     ?.addEventListener('click', () => setupHomeAndSave('screen-setup-course'));
document.getElementById('setup-home-2')     ?.addEventListener('click', () => setupHomeAndSave('screen-setup-players'));
document.getElementById('setup-home-3')     ?.addEventListener('click', () => setupHomeAndSave('screen-setup-groups'));
document.getElementById('setup-home-pairs') ?.addEventListener('click', () => setupHomeAndSave('screen-setup-pairs'));
document.getElementById('setup-home-review')?.addEventListener('click', () => setupHomeAndSave('screen-setup-review'));

document.getElementById('btn-setup-course-next')?.addEventListener('click', () => {
  if (!setup.courseId) { _tell('Please select a course.'); return; }
  setup.gameDate  = document.getElementById('setup-game-date').value || new Date().toISOString().slice(0, 10);
  setup.numGroups = 1; // will be set on the groups screen

  // Only initialise setup.players if starting fresh (not returning from players screen)
  const hasExistingPlayers = setup.players.some(p => p.name);
  if (!hasExistingPlayers) {
    const myName      = currentProfile ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim() : '';
    const myHcp       = currentProfile?.hcp ?? 0;
    const myCourseHcp = getMyCourseHandicapDefault();
    setup.players = [{
      name: myName, hcpIndex: myHcp,
      courseHandicap: myCourseHcp ?? myHcp,
      groupNumber: 1, profileId: currentUser?.id ?? null,
      mobile: currentProfile?.mobile ?? '', isScorer: true,
      hcpSource: 'course',
      gameHandicap: Math.round(myCourseHcp ?? myHcp ?? 0),
      home_course_id:        currentProfile?.home_course_id        ?? null,
      home_course_handicaps: currentProfile?.home_course_handicaps ?? {},
    }];
  }

  renderSetupPlayerList();
  saveSetupState('screen-setup-players');
  saveSetupDraft();
  showScreen('screen-setup-players');
});

// ================================================================
// SETUP -- STEP 2: PLAYERS (tournament-style list)
// ================================================================

function renderSetupPlayerList() {
  _ensurePlayerCardStyles();
  const listEl  = document.getElementById('setup-player-list');
  const countEl = document.getElementById('setup-player-count-label');
  if (!listEl) return;
  const filled = setup.players.filter(p => p.name);
  const count  = filled.length;
  if (countEl) countEl.textContent = `${count} player${count !== 1 ? 's' : ''} added`;

  // Dynamic "Add N more" hint
  const hintEl = document.getElementById('setup-players-hint');
  if (hintEl) {
    const minNeeded = setup.scoring === 'split6' ? 3
      : ['betterball','csm','foursomes','greensomes'].includes(setup.scoring) ? 4
      : setup.scoring === 'match' ? 2
      : 0;
    const remaining = Math.max(0, minNeeded - count);
    if (remaining > 0) {
      hintEl.textContent = `Add ${remaining} more player${remaining > 1 ? 's' : ''}${remaining === 1 ? '…' : ''}`;
      hintEl.style.display = '';
    } else {
      hintEl.style.display = 'none';
    }
  }

  if (!count) {
    listEl.innerHTML = `<div style="padding:1rem;text-align:center;color:var(--muted);font-size:0.95rem;">No players yet.</div>`;
    return;
  }

  listEl.innerHTML = `<div class="pp-grid">${setup.players.filter(p => p.name).map((p, i) => {
    const pi     = setup.players.indexOf(p);
    const vals   = playerHcpValues(p);
    // Normalise legacy 'playing' source → 'course'
    if (p.hcpSource === 'playing') { p.hcpSource = 'course'; p.gameHandicap = null; }
    const source = p.hcpSource ?? 'course';
    // If no manual nudge is active, always recalculate gameHandicap from the
    // fresh vals so that slope/rating-derived course HCPs are reflected
    // immediately rather than being overridden by a stale stored value.
    if (!p._hcpNudgeOpen) {
      p.gameHandicap = Math.round(vals[source] ?? vals.course);
    }
    const gameHcp = p.gameHandicap ?? Math.round(vals[source] ?? vals.course);

    // Scorer: must choose tee / play-off source — card flashes until confirmed, tap to expand
    const _teesAvail = allCourses?.find(c => c.id === setup.courseId)?.tees ?? [];
    const scorerChosen = !!(p.teeChosen && p.teeCourseId === setup.courseId);
    const scorerNeeds  = !!(p.isScorer && _teesAvail.length > 1 && !scorerChosen);
    if (pi === _cardOpenPi && _teesAvail.length) {
      const dTee = p._draftTee ?? ((p.teeIdx != null && p.teeCourseId === setup.courseId) ? p.teeIdx : (setup.teeIdx ?? 0));
      const dSrc = p._draftSrc ?? (p.hcpSource ?? 'course');
      const dv   = playerHcpValues(p, dTee);
      const pc = (on) => on
        ? 'border:2px solid var(--gold);color:var(--gold);font-weight:800;background:rgba(6,122,69,0.1);'
        : 'border:1px solid var(--border);color:var(--muted);font-weight:600;background:transparent;';
      const tp = _teesAvail.map((t, ti) => teePill(t, { on: dTee === ti, cls: 'sc-tee', attrs: `data-ti="${ti}"` })).join('');
      const sp = (label, key) => `<button class="sc-src" data-key="${key}"
        style="${pc(dSrc === key)}font-family:var(--font-ui);padding:0.35rem 0;border-radius:10px;cursor:pointer;flex:1;display:flex;flex-direction:column;align-items:center;line-height:1.2;">
        <span style="font-size:0.6rem;letter-spacing:0.06em;text-transform:uppercase;">${label}</span>
        <span style="font-size:1.2rem;font-variant-numeric:tabular-nums;">${fmtHandicap(dv[key])}</span></button>`;
      const lbl = 'font-size:0.6rem;letter-spacing:0.06em;text-transform:uppercase;color:var(--muted);margin-bottom:0.3rem;';
      return `<div class="pp-card pp-paired" style="grid-column:1 / -1;position:relative;">
        <div class="pp-name" style="font-size:16px;margin-bottom:0.6rem;">${_esc(p.name)}</div>
        <div style="${lbl}">Tee</div>
        <div style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.7rem;">${tp}</div>
        <div style="${lbl}">Play off</div>
        <div style="display:flex;gap:0.5rem;">${sp('Index','index')}${sp('Course','course')}</div>
        <div style="display:flex;gap:0.5rem;margin-top:0.9rem;">
          <button class="sc-cancel" style="flex:1;padding:0.7rem;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--muted);font-weight:700;font-size:1rem;cursor:pointer;font-family:var(--font-ui);">Cancel</button>
          <button class="sc-confirm" style="flex:1.4;padding:0.7rem;border-radius:10px;border:none;background:var(--green);color:#fff;font-weight:800;font-size:1rem;cursor:pointer;font-family:var(--font-ui);">✓ Confirm</button>
        </div></div>`;
    }

    const pillStyle = (active) => active
      ? `border:2px solid var(--gold);color:var(--gold);font-weight:800;background:rgba(6,122,69,0.08);`
      : `border:1px solid var(--border);color:var(--muted);font-weight:600;background:transparent;`;

    const indexPill  = `<button class="hcp-pill" data-pi="${pi}" data-src="index"
      style="${pillStyle(source==='index')}font-family:var(--font-ui);font-size:0.7rem;
             padding:0.15rem 0.45rem;border-radius:6px;cursor:pointer;
             display:flex;flex-direction:column;align-items:center;min-width:2.8rem;line-height:1.2;">
        <span style="font-size:0.5rem;letter-spacing:0.06em;text-transform:uppercase;">Index</span>
        <span>${fmtHandicap(vals.index)}</span>
      </button>`;

    const coursePill = `<button class="hcp-pill" data-pi="${pi}" data-src="course"
      style="${pillStyle(source==='course')}font-family:var(--font-ui);font-size:0.7rem;
             padding:0.15rem 0.45rem;border-radius:6px;cursor:pointer;
             display:flex;flex-direction:column;align-items:center;min-width:2.8rem;line-height:1.2;">
        <span style="font-size:0.5rem;letter-spacing:0.06em;text-transform:uppercase;">Course</span>
        <span>${fmtHandicap(vals.course)}</span>
      </button>`;

    // Nudge controls — shown when source is course and user taps again
    const showNudge = source === 'course' && p._hcpNudgeOpen;
    const nudgeHtml = showNudge ? `
      <div style="display:flex;align-items:center;gap:0.4rem;margin-top:0.5rem;border-top:1px solid rgba(255,255,255,0.07);padding-top:0.5rem;" class="hcp-nudge" data-pi="${pi}">
        <button class="hcp-nudge-btn" data-pi="${pi}" data-dir="-1"
          style="width:1.8rem;height:1.8rem;border-radius:50%;border:1px solid var(--border);
                 background:var(--surface2);font-size:1rem;cursor:pointer;
                 display:flex;align-items:center;justify-content:center;">−</button>
        <span style="font-family:var(--font-ui);font-size:1.2rem;font-weight:800;
                     color:var(--gold);min-width:2rem;text-align:center;">${gameHcp}</span>
        <button class="hcp-nudge-btn" data-pi="${pi}" data-dir="1"
          style="width:1.8rem;height:1.8rem;border-radius:50%;border:1px solid var(--border);
                 background:var(--surface2);font-size:1rem;cursor:pointer;
                 display:flex;align-items:center;justify-content:center;">+</button>
        <span style="font-size:0.65rem;color:var(--muted);">Game HCP</span>
      </div>` : '';

    return `<div class="pp-card${scorerNeeds ? ' pp-flash' : ''}${_teesAvail.length ? ' pp-scorer-tap' : ''}" data-cpi="${pi}" style="position:relative;${_teesAvail.length ? 'cursor:pointer;' : ''}">
      ${pi > 0 ? `<button class="btn btn-ghost" data-remove="${pi}"
        style="position:absolute;top:4px;right:4px;font-size:0.75rem;color:var(--red);
               padding:0.1rem 0.35rem;line-height:1;z-index:1;">✕</button>` : ''}
      <div class="pp-name" style="padding-right:${pi > 0 ? '1.4rem' : '0'};font-size:14px;">${_esc(p.name)}</div>
      ${_setupTeeLabel(p)}
      <div class="pp-bottom" style="margin-top:auto;">
        <div class="pp-stat">
          <div class="pp-stat-label">Course HCP</div>
          <div class="pp-stat-value">${gameHcp}</div>
        </div>
        <div style="display:flex;gap:0.25rem;align-items:flex-end;">
          ${indexPill}${coursePill}
        </div>
      </div>
      ${nudgeHtml}
    </div>`;
  }).join('')}</div>`;

  // Scorer card: tap to expand; tee / source pills; confirm / cancel
  const _sc = setup.players[_cardOpenPi];
  listEl.querySelectorAll('.pp-scorer-tap').forEach(card => card.addEventListener('click', (e) => {
    if (e.target.closest('.hcp-pill, .hcp-nudge-btn, [data-remove]')) return;
    const q = setup.players[parseInt(card.dataset.cpi)];
    if (q) { q._draftTee = undefined; q._draftSrc = undefined; }
    _cardOpenPi = parseInt(card.dataset.cpi); renderSetupPlayerList();
  }));
  listEl.querySelectorAll('.sc-tee').forEach(b => b.addEventListener('click', () => { _sc._draftTee = parseInt(b.dataset.ti); renderSetupPlayerList(); }));
  listEl.querySelectorAll('.sc-src').forEach(b => b.addEventListener('click', () => { _sc._draftSrc = b.dataset.key; renderSetupPlayerList(); }));
  listEl.querySelector('.sc-cancel')?.addEventListener('click', () => { _cardOpenPi = -1; renderSetupPlayerList(); if (_afterScorer) { const f = _afterScorer; _afterScorer = null; _scorerGateSkip = true; f(); _scorerGateSkip = false; } });
  listEl.querySelector('.sc-confirm')?.addEventListener('click', () => {
    const tees = allCourses?.find(c => c.id === setup.courseId)?.tees ?? [];
    const ti  = _sc._draftTee ?? setup.teeIdx ?? 0;
    _sc.teeIdx = ti; _sc.teeName = tees[ti]?.name ?? null; _sc.teeCourseId = setup.courseId; _sc.teeChosen = true;
    _sc.hcpSource = _sc._draftSrc ?? _sc.hcpSource ?? 'course';
    _sc._hcpNudgeOpen = false;
    _sc.gameHandicap = Math.round(playerHcpValues(_sc)[_sc.hcpSource] ?? 0);
    _sc._draftTee = undefined; _sc._draftSrc = undefined;
    _cardOpenPi = -1;
    saveSetupState('screen-setup-players'); saveSetupDraft();
    renderSetupPlayerList();
    if (_afterScorer) { const f = _afterScorer; _afterScorer = null; f(); }
  });

  // HCP pill click: first tap selects source, second tap on course/playing opens nudge
  listEl.querySelectorAll('.hcp-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const pi  = parseInt(btn.dataset.pi);
      const src = btn.dataset.src;
      const p   = setup.players[pi];
      if (!p) return;

      if (p.hcpSource === src && src !== 'index') {
        // Second tap — toggle nudge open/closed
        p._hcpNudgeOpen = !p._hcpNudgeOpen;
      } else {
        // First tap — select source, close nudge
        p.hcpSource     = src;
        p._hcpNudgeOpen = false;
        // Set gameHandicap to the base value for that source
        const vals = playerHcpValues(p);
        p.gameHandicap  = Math.round(vals[src] ?? vals.course);
        // Auto-propagate to matched-handicap opponents (same as old modal)
      }
      saveSetupState('screen-setup-players');
      saveSetupDraft();
      renderSetupPlayerList();
    });
  });

  // Nudge +/- buttons
  listEl.querySelectorAll('.hcp-nudge-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const pi  = parseInt(btn.dataset.pi);
      const dir = parseInt(btn.dataset.dir);
      const p   = setup.players[pi];
      if (!p) return;
      p.gameHandicap = Math.max(0, Math.min(54, (p.gameHandicap ?? 0) + dir));
      saveSetupState('screen-setup-players');
      saveSetupDraft();
      renderSetupPlayerList();
    });
  });

  listEl.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.remove);
      setup.players[idx] = { name: '', hcpIndex: 0, courseHandicap: null, groupNumber: 1, profileId: null, isScorer: false };
      saveSetupState('screen-setup-players');
      saveSetupDraft();
      renderSetupPlayerList();
    });
  });
}

// ================================================================
// FRIENDS PICKER MODAL (multi-select with HCP pills)
// ================================================================

let _friendsPickerSelected = []; // array of friend objects with _pickerSrc/_pickerVals

// ── Friend search: matches the start of the full name or of any word (first / last name) ──
function _friendNameMatches(name, q) {
  q = (q ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return true;
  const words = String(name ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    if (words.slice(i).join(' ').startsWith(q)) return true;
  }
  return false;
}

let _fpMultiQuery = '';
function _applyFpMultiFilter() {
  document.querySelectorAll('#friends-picker-list .fp-row').forEach(row => {
    const nm = row.querySelector('.pp-name')?.textContent ?? '';
    row.style.display = _friendNameMatches(nm, _fpMultiQuery) ? '' : 'none';
  });
}
function _applyFriendsTabFilter() {
  const q = document.getElementById('friends-search')?.value ?? '';
  document.querySelectorAll('#friends-list .friend-item').forEach(row => {
    const nm = row.querySelector('.friend-name')?.textContent ?? '';
    row.style.display = _friendNameMatches(nm, q) ? '' : 'none';
  });
}
function _applyFpSingleFilter() {
  const q = document.getElementById('fp-search')?.value ?? '';
  document.querySelectorAll('#fp-chips .friend-chip').forEach(chip => {
    chip.style.display = _friendNameMatches(chip.dataset.name ?? '', q) ? '' : 'none';
  });
}
// Keep the friend popups inside the visible area (above the iOS keyboard) so the search box stays at the top
function _fitVisualViewport() {
  const vv = window.visualViewport;
  document.querySelectorAll('.vv-fit').forEach(el => {
    if (!el.classList.contains('open')) return;
    if (vv) { el.style.top = vv.offsetTop + 'px'; el.style.height = vv.height + 'px'; el.style.bottom = 'auto'; }
  });
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', _fitVisualViewport);
  window.visualViewport.addEventListener('scroll', _fitVisualViewport);
}
document.querySelectorAll('.vv-fit').forEach(el => {
  new MutationObserver(_fitVisualViewport).observe(el, { attributes: true, attributeFilter: ['class'] });
});
// Clear (✕) button inside each friend search box; CSS hides it while the box is empty
['friends-search','fp-search','fp-multi-search','hcpc-friend-search'].forEach(id => {
  const inp = document.getElementById(id);
  if (!inp || inp.parentElement.querySelector('.fs-clear')) return;
  inp.parentElement.style.position = inp.parentElement.classList.contains('fs-pin') ? 'sticky' : 'relative';
  inp.classList.add('fs-input');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'fs-clear'; b.setAttribute('aria-label', 'Clear search'); b.textContent = '✕';
  b.addEventListener('click', () => { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); });
  inp.insertAdjacentElement('afterend', b);
});
document.getElementById('friends-search')   ?.addEventListener('input', _applyFriendsTabFilter);
document.getElementById('fp-search')        ?.addEventListener('input', _applyFpSingleFilter);
document.getElementById('fp-multi-search')  ?.addEventListener('input', e => { _fpMultiQuery = e.target.value; _applyFpMultiFilter(); });

// The tee of a saved round, in its colour
const _roundTee = gs => (gs?.teeName ? teeTag(teeOfCard(allCourses ?? [], { name: gs.courseName, ...gs.courseCard }, gs.teeName)) : '');

// Add one friend to the game with their chosen tee / handicap source (used by the friends picker)
async function _addFriendToSetup(f) {
  const fv   = f._pickerVals ?? {};
  const src  = f._pickerSrc ?? 'course';
  const idx  = fv.index  ?? f.hcp ?? 0;
  const chcp = fv.course ?? f.hcp ?? 0;
  const name = f.name || `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim() || 'Friend';
  const course  = allCourses?.find(c => c.id === setup.courseId);
  const teeIdx  = f._pickerTee ?? setup.teeIdx ?? 0;

  addSetupPlayer(name, idx, chcp, f.profileId ?? null);

  const addedP = setup.players.find(p => p.profileId === f.profileId);
  if (addedP) {
    addedP.hcpSource             = src;
    addedP.gameHandicap          = Math.round(fv[src] ?? chcp);
    addedP.home_course_id        = f.home_course_id ?? null;
    addedP.home_course_handicaps = f.home_course_handicaps ?? {};
    addedP.isGuest               = f.isGuestTable ?? f.is_guest ?? false;
    addedP.teeIdx                = teeIdx;
    addedP.teeCourseId           = setup.courseId;
    addedP.teeName               = course?.tees?.[teeIdx]?.name ?? null;
  }

  // Auto-save HCPs if playing on their home course and values have changed
  const isSameCourse = f.home_course_id && setup.courseId && f.home_course_id === setup.courseId;
  const teeName = course?.tees?.[teeIdx]?.name;
  if (isSameCourse && f.profileId && currentUser?.id && teeName) {
    const savedTee = f.home_course_handicaps?.[teeName] ?? {};
    const savedCrs = typeof savedTee === 'object' ? (savedTee.course ?? null) : savedTee;
    const hcpChanged = Math.round(idx) !== Math.round(f.hcp ?? 0);
    const crsChanged = Math.round(chcp) !== Math.round(savedCrs ?? 0);
    if (hcpChanged || crsChanged) {
      try {
        const updatedHcps = { ...(f.home_course_handicaps ?? {}), [teeName]: { course: Math.round(chcp) } };
        await guestProfileUpdate(f.profileId, { hcp: idx, home_course_handicaps: updatedHcps });
        f.hcp = idx; f.home_course_handicaps = updatedHcps;
      } catch(err) { console.warn('[guest] Auto-save failed:', err.message); }
    }
  }
}

function _setupTeeLabel(p) {
  const tees = allCourses?.find(c => c.id === setup.courseId)?.tees ?? [];
  if (tees.length < 2) return '';
  const ti = (p.teeIdx != null && p.teeCourseId === setup.courseId) ? p.teeIdx : (setup.teeIdx ?? 0);
  const nm = tees[ti]?.name; if (!nm) return '';
  return `<div style="font-size:0.7rem;color:var(--muted);font-weight:600;margin-top:1px;">${teeTag(tees[ti])}</div>`;
}

let _fpExpandedId = null; // profileId of the expanded friend card in the Add from Friends picker

function openFriendsPickerModal() {
  _fpExpandedId = null;
  _fpMultiQuery = '';
  { const si = document.getElementById('fp-multi-search'); if (si) si.value = ''; }
  const modal   = document.getElementById('modal-add-from-friends');
  const listEl  = document.getElementById('friends-picker-list');
  const doneBtn = document.getElementById('btn-add-selected-friends');
  if (!modal || !listEl) return;

  const friends = [...allFriends];
  if (!friends.length) {
    listEl.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--muted);">
      No friends to add. Add friends in the Friends tab first.</div>`;
    modal.classList.add('open');
    return;
  }

  const course = () => allCourses?.find(c => c.id === setup.courseId);
  const teeOf  = (f) => f._pickerTee ?? setup.teeIdx ?? 0;
  const calcVals = (f) => { const v = playerHcpValues(f, teeOf(f)); return { index: v.index, course: v.course }; };
  const isAdded = (f) => setup.players.some(p => p.name && p.profileId && p.profileId === f.profileId);

  const render = () => {
    _ensurePlayerCardStyles();
    const prevScroll = listEl.scrollTop;
    const tees = course()?.tees ?? [];

    listEl.innerHTML = `<div class="pp-grid">` + friends.map((f, fi) => {
      const nameStr = f.name || `${f.first_name ?? ''} ${f.last_name ?? ''}`.trim() || f.username || 'Friend';
      const added   = isAdded(f);
      const open    = _fpExpandedId === f.profileId;
      const vals    = f._pickerVals ?? calcVals(f);
      const src     = f._pickerSrc ?? 'course';
      const gameHcp = Math.round(vals[src] ?? vals.course);
      const playBadge = f.playCount > 0
        ? `<span style="font-size:0.55rem;color:var(--muted);margin-left:3px;font-weight:600;">⛳${f.playCount}</span>` : '';
      const dot = `<span class="dot" style="background:${f.cfProfileId ? 'var(--green)' : pHex(fi%8)};flex-shrink:0;margin-top:3px;"></span>`;

      if (added && !open) {
        const ap = setup.players.find(p => p.profileId === f.profileId);
        return `<div class="fp-row fp-edit pp-card" data-fi="${fi}"
          style="cursor:pointer;border:2px solid var(--gold);box-shadow:0 0 0 3px rgba(6,122,69,0.28),0 0 18px rgba(6,122,69,0.55);">
          <div style="display:flex;align-items:flex-start;gap:4px;margin-bottom:2px;">${dot}
            <div class="pp-name" style="font-size:14px;flex:1;min-width:0;">${_esc(nameStr)}</div></div>
          <div style="margin-top:auto;font-size:0.75rem;font-weight:800;color:var(--gold);">✓ In game
            <div style="font-weight:600;color:var(--muted);font-size:0.7rem;">${teeTag(tees.find(t => t.name === ap?.teeName) ?? { name: ap?.teeName })} HCP ${ap?.gameHandicap ?? ''}</div></div>
        </div>`;
      }

      if (!open) {
        return `<div class="fp-row pp-card" data-fi="${fi}" style="cursor:pointer;">
          <div style="display:flex;align-items:flex-start;gap:4px;margin-bottom:2px;">${dot}
            <div class="pp-name" style="font-size:14px;flex:1;min-width:0;">${_esc(nameStr)}${playBadge}</div></div>
          <div class="pp-bottom" style="margin-top:auto;">
            <div class="pp-stat"><div class="pp-stat-label">Course HCP</div>
              <div class="pp-stat-value">${Math.round(vals.course)}</div></div>
          </div></div>`;
      }

      const pillCss = (on) => on
        ? 'border:2px solid var(--gold);color:var(--gold);font-weight:800;background:rgba(6,122,69,0.1);'
        : 'border:1px solid var(--border);color:var(--muted);font-weight:600;background:transparent;';
      const teePills = tees.map((t, ti) => teePill(t, { on: teeOf(f) === ti, cls: 'fp-tee', attrs: `data-fi="${fi}" data-ti="${ti}"` })).join('');
      const srcPill = (label, key) => `<button class="fp-pill" data-fi="${fi}" data-key="${key}"
        style="${pillCss(src === key)}font-family:var(--font-ui);padding:0.35rem 0;border-radius:10px;
               cursor:pointer;flex:1;display:flex;flex-direction:column;align-items:center;line-height:1.2;">
        <span style="font-size:0.6rem;letter-spacing:0.06em;text-transform:uppercase;">${label}</span>
        <span style="font-size:1.2rem;font-variant-numeric:tabular-nums;">${fmtHandicap(vals[key])}</span></button>`;
      const nudge = (f._nudgeOpen && src !== 'index') ? `
        <div style="display:flex;align-items:center;gap:0.5rem;padding:0.6rem 0 0;justify-content:center;">
          <button class="fp-nudge" data-fi="${fi}" data-dir="-1" style="width:2.6rem;height:2.6rem;border-radius:50%;border:1px solid var(--border);background:var(--surface2);font-size:1.5rem;cursor:pointer;">−</button>
          <span style="font-size:1.8rem;font-weight:800;color:var(--gold);min-width:2.5rem;text-align:center;">${gameHcp}</span>
          <button class="fp-nudge" data-fi="${fi}" data-dir="1" style="width:2.6rem;height:2.6rem;border-radius:50%;border:1px solid var(--border);background:var(--surface2);font-size:1.5rem;cursor:pointer;">+</button>
          <span style="font-size:0.8rem;color:var(--muted);">Course HCP</span>
        </div>` : '';

      return `<div class="fp-row fp-open pp-card pp-paired" data-fi="${fi}" style="grid-column:1 / -1;">
        <div style="display:flex;align-items:flex-start;gap:4px;margin-bottom:0.6rem;">${dot}
          <div class="pp-name" style="font-size:16px;flex:1;min-width:0;">${_esc(nameStr)}${playBadge}</div></div>
        ${tees.length ? `<div style="font-size:0.6rem;letter-spacing:0.06em;text-transform:uppercase;color:var(--muted);margin-bottom:0.3rem;">Tee</div>
        <div style="display:flex;flex-wrap:wrap;gap:0.4rem;margin-bottom:0.7rem;">${teePills}</div>` : ''}
        <div style="font-size:0.6rem;letter-spacing:0.06em;text-transform:uppercase;color:var(--muted);margin-bottom:0.3rem;">Play off</div>
        <div style="display:flex;gap:0.5rem;">${srcPill('Index','index')}${srcPill('Course','course')}</div>
        ${nudge}
        <div style="display:flex;gap:0.5rem;margin-top:0.9rem;">
          ${added ? `<button class="fp-remove" data-fi="${fi}" style="flex:1;padding:0.7rem;border-radius:10px;border:1px solid var(--red,#c0392b);background:transparent;color:var(--red,#e0453a);font-weight:700;font-size:1rem;cursor:pointer;font-family:var(--font-ui);">Remove</button>` : ''}
          <button class="fp-cancel" data-fi="${fi}" style="flex:1;padding:0.7rem;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--muted);font-weight:700;font-size:1rem;cursor:pointer;font-family:var(--font-ui);">Cancel</button>
          <button class="fp-add" data-fi="${fi}" style="flex:1.4;padding:0.7rem;border-radius:10px;border:none;background:var(--green);color:#fff;font-weight:800;font-size:1rem;cursor:pointer;font-family:var(--font-ui);">${added ? '✓ Update' : '✓ Add'}</button>
        </div></div>`;
    }).join('') + `</div>`;

    _applyFpMultiFilter();
    listEl.scrollTop = prevScroll;

    // Header button becomes "Done"; hint shows how many more are needed
    const count = setup.players.filter(p => p.name).length;
    if (doneBtn) {
      doneBtn.textContent = count ? `Done (${count} in game)` : 'Done';
      doneBtn.disabled = false; doneBtn.style.opacity = '1';
    }
    const hintEl = document.getElementById('friends-picker-hint');
    if (hintEl) {
      const minNeeded = setup.scoring === 'split6' ? 3
        : ['betterball','csm','foursomes','greensomes'].includes(setup.scoring) ? 4
        : setup.scoring === 'match' ? 2 : 0;
      const remaining = Math.max(0, minNeeded - count);
      if (remaining > 0) { hintEl.textContent = `Add ${remaining} more player${remaining > 1 ? 's' : ''}${remaining === 1 ? '…' : ''}`; hintEl.style.display = ''; }
      else hintEl.style.display = 'none';
    }

    // Expand a card
    listEl.querySelectorAll('.fp-row:not(.fp-open)').forEach(row => {
      const f = friends[parseInt(row.dataset.fi)];
      row.addEventListener('click', () => {
        const ap = isAdded(f) ? setup.players.find(p => p.name && p.profileId === f.profileId) : null;
        if (ap) {
          f._pickerTee = (ap.teeIdx != null && ap.teeCourseId === setup.courseId) ? ap.teeIdx : (setup.teeIdx ?? 0);
          f._pickerSrc = ap.hcpSource ?? 'course';
          f._pickerVals = calcVals(f);
          if (ap.gameHandicap != null) f._pickerVals[f._pickerSrc] = ap.gameHandicap;
        } else {
          if (f._pickerTee == null) f._pickerTee = setup.teeIdx ?? 0;
          f._pickerVals = calcVals(f);
          f._pickerSrc  = f._pickerSrc ?? 'course';
        }
        f._nudgeOpen  = false;
        _fpExpandedId = f.profileId;
        render();
        listEl.querySelector('.fp-open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    });
    // Tee pills — recompute handicaps for that tee
    listEl.querySelectorAll('.fp-tee').forEach(b => b.addEventListener('click', () => {
      const f = friends[parseInt(b.dataset.fi)];
      f._pickerTee = parseInt(b.dataset.ti); f._pickerVals = calcVals(f); f._nudgeOpen = false;
      render();
    }));
    // Index / Course pills — second tap on Course opens the nudge
    listEl.querySelectorAll('.fp-pill').forEach(b => b.addEventListener('click', () => {
      const f = friends[parseInt(b.dataset.fi)]; const key = b.dataset.key;
      if (f._pickerSrc === key && key !== 'index') f._nudgeOpen = !f._nudgeOpen;
      else { f._pickerSrc = key; f._nudgeOpen = false; }
      render();
    }));
    listEl.querySelectorAll('.fp-nudge').forEach(b => b.addEventListener('click', () => {
      const f = friends[parseInt(b.dataset.fi)]; const src = f._pickerSrc ?? 'course';
      f._pickerVals[src] = Math.max(0, Math.min(54, Math.round(f._pickerVals[src] ?? 0) + parseInt(b.dataset.dir)));
      render();
    }));
    listEl.querySelectorAll('.fp-remove').forEach(b => b.addEventListener('click', () => {
      const f = friends[parseInt(b.dataset.fi)];
      const idx = setup.players.findIndex(p => p.name && p.profileId === f.profileId);
      if (idx > 0) setup.players[idx] = { name: '', hcpIndex: 0, courseHandicap: null, groupNumber: 1, profileId: null, isScorer: false };
      saveSetupState('screen-setup-players'); saveSetupDraft(); renderSetupPlayerList();
      _fpExpandedId = null; render();
    }));
    listEl.querySelectorAll('.fp-cancel').forEach(b => b.addEventListener('click', () => {
      _fpExpandedId = null; render();
    }));
    listEl.querySelectorAll('.fp-add').forEach(b => b.addEventListener('click', async () => {
      const f = friends[parseInt(b.dataset.fi)];
      b.disabled = true;
      if (isAdded(f)) {
        const ap = setup.players.find(p => p.name && p.profileId === f.profileId);
        const fv = f._pickerVals ?? {}; const src = f._pickerSrc ?? 'course';
        const tees = course()?.tees ?? []; const ti = teeOf(f);
        Object.assign(ap, { hcpSource: src, gameHandicap: Math.round(fv[src] ?? ap.gameHandicap ?? 0),
          teeIdx: ti, teeName: tees[ti]?.name ?? null, teeCourseId: setup.courseId, teeChosen: true, _hcpNudgeOpen: false });
        saveSetupState('screen-setup-players'); saveSetupDraft(); renderSetupPlayerList();
      } else {
        const capMsg = playerCapAlert(1);
        if (capMsg) { _tell(capMsg); b.disabled = false; return; }
        await _addFriendToSetup(f);
      }
      _fpExpandedId = null;
      render();
    }));
  };

  renderFriendsListPicker = render;
  render();
  modal.classList.add('open');
}
let renderFriendsListPicker = () => {};

// ================================================================
// PLAYER HCP PICKER MODAL
// ================================================================

// Resolves the three base values for a player (before any manual adjustment)
function playerHcpValues(p, teeIdxOverride) {
  const idx = p.hcpIndex ?? p.hcp ?? 0;
  const _ti = teeIdxOverride ?? (p.teeIdx != null && p.teeCourseId === setup.courseId ? p.teeIdx : null) ?? setup.teeIdx ?? 0;

  // Check if player's home course matches current game course
  const gameCourseId  = setup.courseId;
  const tee           = (() => { try { return allCourses?.find(c=>c.id===gameCourseId)?.tees?.[_ti]; } catch{return null;} })();
  const teeName       = tee?.name ?? null;
  const homeHcps      = p.home_course_handicaps ?? {};
  const homeCourseId  = p.home_course_id ?? null;

  // Home course matches — use stored tee handicaps
  if (homeCourseId && gameCourseId && homeCourseId === gameCourseId && teeName && homeHcps[teeName]) {
    const teeData = homeHcps[teeName];
    const crs = typeof teeData === 'object' ? (teeData.course  ?? Math.round(idx)) : Number(teeData);
    return { index: idx, course: crs };
  }

  // Different course — calculate from slope/rating if available, else round index
  if (tee?.courseRating && tee?.slopeRating) {
    const par = tee.par?.reduce((a,b)=>a+b,0) ?? 72;
    const crs = Math.max(0, Math.round(idx * tee.slopeRating / 113 + (tee.courseRating - par)));
    return { index: idx, course: crs };
  }

  // Fallback — use stored courseHandicap or round index
  const crs = p.courseHandicap ?? Math.round(idx);
  return { index: idx, course: crs };
}

let _hcpPickerSource  = 'course'; // currently selected source
let _hcpAdjusted      = {};       // { index, course, playing } — possibly user-nudged

function openPlayerHcpPicker(pi) {
  const p = setup.players[pi];
  if (!p) return;

  document.getElementById('player-hcp-modal-title').textContent = p.name;
  document.getElementById('modal-player-hcp').dataset.pi = pi;

  const vals = playerHcpValues(p);

  // Seed adjusted values: if the player already has a gameHandicap and matching
  // source, start the counter at their previously-adjusted value; otherwise use
  // the profile default so the counter starts at the right place.
  _hcpAdjusted = {
    index:  (p.hcpSource === 'index'  && p.gameHandicap != null) ? p.gameHandicap : Math.round(vals.index),
    course: (p.hcpSource === 'course' && p.gameHandicap != null) ? p.gameHandicap : Math.round(vals.course),
  };

  // Normalise legacy 'playing' → 'course'
  _hcpPickerSource = (p.hcpSource === 'playing' || !p.hcpSource) ? 'course' : p.hcpSource;

  // Fill profile-default labels under each row title
  document.getElementById('hcp-index-profile').textContent   = `Profile: ${fmtHandicap(vals.index)}`;
  document.getElementById('hcp-course-profile').textContent  = `Profile: ${fmtHandicap(vals.course)}`;

  _renderHcpPickerRows();
  document.getElementById('modal-player-hcp').classList.add('open');
}

function _renderHcpPickerRows() {
  ['index','course'].forEach(src => {
    const row       = document.getElementById(`hcp-row-${src}`);
    const counter   = document.getElementById(`hcp-counter-${src}`);
    const preview   = document.getElementById(`hcp-preview-${src}`);
    const valSpan   = document.getElementById(`hcp-val-${src}`);
    const isActive  = src === _hcpPickerSource;
    if (!row) return;

    // Row styling
    row.style.borderColor  = isActive ? 'var(--gold)'               : 'var(--border)';
    row.style.background   = isActive ? 'rgba(6,122,69,0.1)'      : '';
    row.style.color        = isActive ? 'var(--gold)'               : 'var(--white)';

    // Muted labels inside the row
    row.querySelectorAll('[style*="color:var(--muted2)"]').forEach(el => {
      el.style.color = isActive ? 'rgba(6,122,69,0.7)' : 'var(--muted2)';
    });
    row.querySelectorAll('[style*="color:var(--muted)"]').forEach(el => {
      el.style.color = isActive ? 'rgba(6,122,69,0.55)' : 'var(--muted)';
    });

    if (isActive) {
      // Show counter, hide static preview
      counter.style.display = 'flex';
      preview.style.display = 'none';
      if (valSpan) valSpan.textContent = String(_hcpAdjusted[src]);
    } else {
      // Show static preview value, hide counter
      counter.style.display = 'none';
      preview.style.display = '';
      preview.textContent   = String(_hcpAdjusted[src]);
      preview.style.color   = 'var(--muted2)';
    }
  });
}

// Row click → select source
document.querySelectorAll('.hcp-src-row').forEach(row => {
  row.addEventListener('click', (e) => {
    // Ignore clicks that land on the +/- buttons themselves (they have their own handler)
    if (e.target.classList.contains('hcp-adj-btn')) return;
    _hcpPickerSource = row.dataset.src;
    _renderHcpPickerRows();
  });
});

// +/− buttons
document.addEventListener('click', e => {
  const btn = e.target.closest('.hcp-adj-btn');
  if (!btn) return;
  const src = btn.dataset.src;
  const dir = parseInt(btn.dataset.dir, 10);
  _hcpAdjusted[src] = Math.max(0, Math.min(54, (_hcpAdjusted[src] ?? 0) + dir));
  const valSpan = document.getElementById(`hcp-val-${src}`);
  if (valSpan) valSpan.textContent = String(_hcpAdjusted[src]);
});

document.getElementById('modal-player-hcp-close')?.addEventListener('click', () => {
  document.getElementById('modal-player-hcp').classList.remove('open');
});

document.getElementById('btn-player-hcp-confirm')?.addEventListener('click', () => {
  const modal = document.getElementById('modal-player-hcp');
  const pi    = parseInt(modal.dataset.pi);
  const p     = setup.players[pi];
  if (!p) return;

  const source      = _hcpPickerSource;
  const gameHandicap = _hcpAdjusted[source] ?? Math.round(playerHcpValues(p)[source]);

  setup.players[pi].hcpSource    = source;
  setup.players[pi].gameHandicap = gameHandicap;

  // Propagate source (and recalculated defaults) to all other players
  // who haven't been manually configured yet, when first player changes.
  const namedPlayers = setup.players.filter(q => q.name);
  if (namedPlayers[0] === p) {
    setup.players.forEach((q, qi) => {
      if (!q.name || qi === pi) return;
      if (!q.hcpSource || q.hcpSource === 'course') {
        q.hcpSource = source;
        const qv = playerHcpValues(q);
        q.gameHandicap = source === 'index' ? Math.round(qv.index) : Math.round(qv.course);
      }
    });
  }

  modal.classList.remove('open');
  renderSetupPlayerList();
});

// Open add-player modal (for adding a NEW player)
// ── Add Players screen handlers ──────────────────────────────────

// New Player button → open modal
// ── New Player Modal: tee table ─────────────────────────────────
function renderNewPlayerTeeTable() {
  const courseId  = document.getElementById('game-manual-course-select')?.value || null;
  const section   = document.getElementById('game-manual-tee-section');
  const rowsEl    = document.getElementById('game-manual-tee-rows');
  if (!section || !rowsEl) return;

  const course = courseId ? allCourses.find(c => c.id === courseId) : null;
  if (!course || !course.tees?.length) {
    section.classList.add('hidden');
    rowsEl.innerHTML = '';
    return;
  }
  section.classList.remove('hidden');

  rowsEl.innerHTML = (course.tees ?? []).map(t => {
    return `
      <div style="display:grid;grid-template-columns:1fr auto;gap:0.3rem 0.5rem;
                  align-items:center;margin-bottom:0.3rem;">
        <div style="font-family:var(--font-ui);font-weight:700;
                    font-size:1rem;color:var(--white);">${teeTag(t)}</div>
        <input data-tee="${t.name}" data-type="course" class="np-tee-input"
          type="number" step="1" min="0" max="54" placeholder="--"
          style="text-align:center;padding:0.4rem;border-radius:6px;
                 border:1px solid var(--border);background:var(--surface2);
                 color:var(--white);font-size:0.95rem;width:3.5rem;">
      </div>`;
  }).join('');

  // Fields default to empty (--) — user fills them in manually
}

document.getElementById('game-manual-course-select')?.addEventListener('change', () => {
  // Skip tee table render when modal is in edit mode (tee section is hidden)
  const modal = document.getElementById('modal-add-game-player');
  if (modal?.dataset.friendsMode === '1') return;
  renderNewPlayerTeeTable();
});

// Returns an alert string if adding `adding` more players would exceed the format cap, else null.
// `pending` = friends already ticked in the picker but not yet in setup.players
function playerCapAlert(adding = 1, pending = 0) {
  const current = setup.players.filter(p => p.name).length;
  const after   = current + pending + adding;
  if (setup.scoring === 'match'  && after > 2) return 'Match play is 1 vs 1 — only 2 players allowed.';
  if (setup.scoring === 'split6' && after > 3) return 'Split 6 needs exactly 3 players — no more can be added.';
  if (setup.scoring === 'texas') {
    // 2v2 scramble: 2 teams × texasTeamSize players each
    const maxTexas = (setup.texasTeamSize ?? 2) * 2;
    if (after > maxTexas) return `Texas Scramble team size is ${setup.texasTeamSize ?? 2} — max ${maxTexas} players (2 teams).`;
  }
  if (after > 4) return 'Maximum 4 players per game.';
  return null;
}

document.getElementById('btn-setup-add-new-player')?.addEventListener('click', () => {
  if (_gateScorer(() => document.getElementById('btn-setup-add-new-player').click())) return;
  const capMsg = playerCapAlert(1);
  if (capMsg) { _tell(capMsg); return; }
  // Pre-fill course/playing HCP from tee data if available
  const tee = (() => {
    try {
      const course = allCourses?.find(c => c.id === setup.courseId);
      return course?.tees?.[setup.teeIdx ?? 0] ?? null;
    } catch { return null; }
  })();

  document.getElementById('game-manual-first').value  = '';
  document.getElementById('game-manual-last').value   = '';
  document.getElementById('game-manual-hcp').value    = '';
  document.getElementById('game-manual-chcp').value   = '';
  document.getElementById('game-manual-phcp').value   = '';
  document.getElementById('game-manual-email').value  = '';
  document.getElementById('game-manual-name').value   = '';
  const saveGuestEl = document.getElementById('game-manual-save-guest');
  if (saveGuestEl) saveGuestEl.checked = false;

  // Populate course select
  const crsSelect = document.getElementById('game-manual-course-select');
  if (crsSelect) {
    crsSelect.innerHTML = '<option value="">— No home course —</option>' +
      (allCourses ?? []).map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    // Default to current game course if set
    if (setup.courseId) crsSelect.value = setup.courseId;
  }
  renderNewPlayerTeeTable();

  const modal = document.getElementById('modal-add-game-player');
  delete modal.dataset.editIdx;
  modal.classList.add('open');
  document.getElementById('game-manual-first').focus();
});

// Auto-fill course/playing when index is entered
document.getElementById('game-manual-hcp')?.addEventListener('input', function() {
  const idx = parseFloat(this.value);
  if (isNaN(idx)) return;
  const tee    = (() => { try { return allCourses?.find(c=>c.id===setup.courseId)?.tees?.[setup.teeIdx??0]; } catch{return null;} })();
  const cr     = tee?.courseRating ?? 72;
  const sr     = tee?.slopeRating  ?? 113;
  const chcp   = Math.round(idx * sr / 113 + (cr - (tee?.par ?? 72)));
  const phcp   = Math.round(chcp);
  const chcpEl = document.getElementById('game-manual-chcp');
  const phcpEl = document.getElementById('game-manual-phcp');
  if (chcpEl && !chcpEl.value) chcpEl.value = Math.max(0, chcp);
  if (phcpEl && !phcpEl.value) phcpEl.value = Math.max(0, phcp);
});

document.getElementById('modal-add-game-player-close')?.addEventListener('click', () => {
  const modal = document.getElementById('modal-add-game-player');
  delete modal.dataset.editIdx;
  delete modal.dataset.editGuestId;
  delete modal.dataset.editRealFriendId;
  modal.classList.remove('open');
  // Restore title, save-guest checkbox, tee section and email field
  const titleEl = document.querySelector('#modal-add-game-player .modal-header div');
  if (titleEl) titleEl.textContent = 'New Player';
  document.getElementById('btn-game-confirm-player').textContent = '✓ Add Player';
  const sg = document.getElementById('game-manual-save-guest');
  if (sg) {
    sg.disabled = false;
    const row = sg.closest('label') || sg.parentElement;
    if (row) row.style.display = '';
  }
  const teeSectionEl = document.getElementById('game-manual-tee-section');
  if (teeSectionEl) { teeSectionEl.style.display = ''; teeSectionEl.classList.remove('hidden'); }
  const emailFieldEl = document.getElementById('game-manual-email')?.closest('.field');
  if (emailFieldEl) emailFieldEl.style.display = '';
});

// From Friends button → open friends picker
document.getElementById('btn-setup-add-from-friends')?.addEventListener('click', () => {
  if (_gateScorer(() => document.getElementById('btn-setup-add-from-friends').click())) return;
  const capMsg = playerCapAlert(1);
  if (capMsg) { _tell(capMsg); return; }
  openFriendsPickerModal();
});

// Friends picker modal close
document.getElementById('btn-friends-modal-close')?.addEventListener('click', () => {
  document.getElementById('modal-add-from-friends').classList.remove('open');
});

// Add Guest Friend from Friends tab — opens same new player modal, guest mode
document.getElementById('btn-add-guest-friend')?.addEventListener('click', () => {
  // Reset modal fields
  document.getElementById('game-manual-first').value  = '';
  document.getElementById('game-manual-last').value   = '';
  document.getElementById('game-manual-hcp').value    = '';
  document.getElementById('game-manual-chcp').value   = '';
  document.getElementById('game-manual-phcp').value   = '';
  document.getElementById('game-manual-email').value  = '';
  document.getElementById('game-manual-name').value   = '';

  // Pre-tick "save as guest" — that's the whole point here
  const saveGuestEl = document.getElementById('game-manual-save-guest');
  if (saveGuestEl) saveGuestEl.checked = true;

  // Populate course dropdown
  const crsSelect = document.getElementById('game-manual-course-select');
  if (crsSelect) {
    crsSelect.innerHTML = '<option value="">— No home course —</option>' +
      (allCourses ?? []).map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    crsSelect.value = ''; // no default course when adding outside a game
  }
  renderNewPlayerTeeTable();

  // Ensure save row visible and re-enabled
  if (saveGuestEl) {
    const row = saveGuestEl.closest('label') || saveGuestEl.parentElement;
    if (row) row.style.display = '';
    saveGuestEl.disabled = false;
  }

  // Reset modal title and clear any lingering edit-mode flags
  const titleEl = document.querySelector('#modal-add-game-player .modal-header div');
  if (titleEl) titleEl.textContent = 'New Player';
  document.getElementById('btn-game-confirm-player').textContent = '✓ Add Player';
  const modal = document.getElementById('modal-add-game-player');
  delete modal.dataset.editGuestId;
  delete modal.dataset.editRealFriendId;
  modal.dataset.friendsMode = '1';
  modal.classList.add('open');
  document.getElementById('game-manual-first').focus();
});

// The same two cards as Home, so the scanner takes friend and tournament codes here too
// Plain clicks, not holdTouch: this page scrolls, and holdTouch would stop a scroll that starts on a card.
document.getElementById('btn-friends-scan')?.addEventListener('click', () => openScanner('home'));
document.getElementById('btn-friends-share')?.addEventListener('click', () => showShareCode(showFriends));

// Done button in the Add from Friends picker (players are added one at a time inside the picker)
document.getElementById('btn-add-selected-friends')?.addEventListener('click', () => {
  document.getElementById('modal-add-from-friends').classList.remove('open');
  renderSetupPlayerList();
});


document.getElementById('btn-game-confirm-player')?.addEventListener('click', async (e) => {
  const confirmBtn = e.currentTarget;
  if (confirmBtn._busy) return;
  confirmBtn._busy = true;
  confirmBtn.disabled = true;

  const first   = document.getElementById('game-manual-first')?.value.trim() ?? '';
  const last    = document.getElementById('game-manual-last')?.value.trim()  ?? '';
  const email   = document.getElementById('game-manual-email')?.value.trim() ?? '';
  const hcpRaw  = document.getElementById('game-manual-hcp').value.trim();
  const name    = first ? `${first} ${last}`.trim() : document.getElementById('game-manual-name').value.trim();
  if (!name) {
    _tell('Please enter a player name.');
    confirmBtn._busy = false; confirmBtn.disabled = false;
    return;
  }
  const hcp = hcpRaw ? _hcpcParseIndex(hcpRaw) : 0;
  if (hcp == null || document.getElementById('game-manual-hcp').validity.badInput) {
    _tell(BAD_INDEX);
    confirmBtn._busy = false; confirmBtn.disabled = false;
    return;
  }

  // Close modal immediately — before async work
  const modal = document.getElementById('modal-add-game-player');
  modal?.classList.remove('open');
  // Reset button state so next player can be added
  confirmBtn._busy = false;
  confirmBtn.disabled = false;

  // Collect tee table data (home course handicaps)
  const homeCourseId = document.getElementById('game-manual-course-select')?.value || null;
  const homeCourseHcps = {};
  document.querySelectorAll('.np-tee-input').forEach(inp => {
    const tee  = inp.dataset.tee;
    const type = inp.dataset.type;
    const v    = inp.value.trim();
    if (v) {
      if (!homeCourseHcps[tee]) homeCourseHcps[tee] = {};
      homeCourseHcps[tee][type] = parseFloat(v);
    }
  });

  // For playerHcpValues: use the tee matching the current game tee
  const gameTee     = allCourses?.find(c=>c.id===setup.courseId)?.tees?.[setup.teeIdx??0];
  const gameTeeData = gameTee && homeCourseId === setup.courseId
    ? homeCourseHcps[gameTee.name] : null;
  const chcp = gameTeeData?.course ?? null;
  const phcp = gameTeeData?.playing ?? null;
  // Update hidden name field for back-compat
  document.getElementById('game-manual-name').value = name;
  // Save as guest friend if checkbox checked
  // Check if we're editing an existing guest
  const editGuestId = modal?.dataset?.editGuestId;
  if (editGuestId) {
    delete modal.dataset.editGuestId;
    try {
      const homeCourseHcpsFull = {};
      document.querySelectorAll('.np-tee-input').forEach(inp => {
        const tee = inp.dataset.tee, type = inp.dataset.type, v = inp.value.trim();
        if (v) { if (!homeCourseHcpsFull[tee]) homeCourseHcpsFull[tee] = {}; homeCourseHcpsFull[tee][type] = parseFloat(v); }
      });
      await guestProfileUpdate(editGuestId, {
        first_name:            first || name,
        last_name:             last  || '',
        hcp:                   hcp,
        email:                 email || null,
        home_course_id:        homeCourseId || null,
        home_course_handicaps: Object.keys(homeCourseHcpsFull).length ? homeCourseHcpsFull : null,
      });
    } catch(err) {
      console.error('[guest] Update failed:', err.message);
      _tell('Could not update player: ' + err.message);
    }
    // Restore UI
    const saveGuestEl2 = document.getElementById('game-manual-save-guest');
    if (saveGuestEl2) {
      saveGuestEl2.disabled = false;
      const row2 = saveGuestEl2.closest('label') || saveGuestEl2.parentElement;
      if (row2) row2.style.display = '';
    }
    const titleEl2 = document.querySelector('#modal-add-game-player .modal-header div');
    if (titleEl2) titleEl2.textContent = 'New Player';
    confirmBtn.textContent = '✓ Add Player';
    allFriends = await friendsLoad(currentUser.id);
    await showFriends();
    return;
  }

  const saveAsGuest = document.getElementById('game-manual-save-guest')?.checked;
  let guestProfileId = null;
  if (saveAsGuest && currentUser?.id) {
    try {
      console.log('[guest] Creating:', first || name, 'userId:', currentUser.id);
      guestProfileId = await guestProfileCreate(currentUser.id, {
        first_name:            first || name,
        last_name:             last  || '',
        hcp:                   hcp,
        home_course_id:        homeCourseId,
        home_course_handicaps: Object.keys(homeCourseHcps).length ? homeCourseHcps : null,
      });
      console.log('[guest] Created, id:', guestProfileId);
      allFriends = await friendsLoad(currentUser.id);
      console.log('[guest] Friends count:', allFriends.length);
      // If opened from friends tab: refresh and return
      if (modal?.dataset?.friendsMode === '1') {
        delete modal.dataset.friendsMode;
        await showFriends();
        return;
      }
    } catch (err) {
      console.error('[guest] FAILED:', err.message);
      _tell('Could not save guest: ' + err.message);
    }
  }

  // If email provided — send invite in background (multi-user mode only)
  if (email && MULTI_USER) {
    const myName = currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : 'A friend';
    fetch('/api/invite-friend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviterProfileId: currentUser?.id, inviterName: myName, recipientEmail: email }),
    }).catch(() => {});
  }

  const editIdx = modal?.dataset.editIdx != null && modal?.dataset.editIdx !== ''
    ? parseInt(modal.dataset.editIdx) : -1;

  if (editIdx >= 0 && setup.players[editIdx]) {
    // Edit existing player
    setup.players[editIdx] = { ...setup.players[editIdx], name, hcpIndex: hcp, courseHandicap: chcp ?? hcp };
    delete modal.dataset.editIdx;
    saveSetupState('screen-setup-players');
    renderSetupPlayerList();
  } else {
    // Add new player
    delete modal?.dataset?.editIdx;
    const effectivePhcp = phcp ?? chcp ?? hcp;
    addSetupPlayer(name, hcp, chcp ?? hcp, guestProfileId);
    // Store home course handicaps on the player for smart HCP lookup
    const addedP = setup.players.slice().reverse().find(p => p.name === name);
    if (addedP) {
      addedP.home_course_id        = homeCourseId;
      addedP.home_course_handicaps = homeCourseHcps;
      addedP.isGuest               = !!guestProfileId; // guest if we just created one
      if (chcp != null) { addedP.hcpSource = 'course'; addedP.gameHandicap = chcp; }
    }

  }
});

function addSetupPlayer(name, hcpIndex, courseHandicap, profileId) {
  // Inherit the source chosen by the first player (if any), defaulting to 'course'
  const namedPlayers = setup.players.filter(p => p.name);
  const inheritedSource = namedPlayers[0]?.hcpSource ?? 'course';

  const newPlayer = {
    name, hcpIndex, courseHandicap, groupNumber: 1,
    profileId: profileId ?? null, isScorer: false,
    hcpSource: inheritedSource,
    gameHandicap: null, // will be set below
  };

  // Compute gameHandicap based on inherited source
  const vals = { index: Math.round(hcpIndex ?? 0), course: Math.round(courseHandicap ?? hcpIndex ?? 0) };
  newPlayer.gameHandicap = inheritedSource === 'index' ? vals.index : vals.course;

  const emptyIdx = setup.players.findIndex(p => !p.name);
  if (emptyIdx === -1) {
    setup.players.push(newPlayer);
  } else {
    setup.players[emptyIdx] = { ...setup.players[emptyIdx], ...newPlayer };
  }
  saveSetupState('screen-setup-players');
  saveSetupDraft();
  renderSetupPlayerList();
}

document.getElementById('btn-setup-players-next')?.addEventListener('click', () => {
  const filled = setup.players.filter(p => p.name);
  const minPlayers = setup.scoring === 'split6' ? 3
    : ['betterball','csm','foursomes','greensomes'].includes(setup.scoring) ? 4
    : setup.scoring === 'texas' ? (setup.texasTeamSize ?? 2) * 2
    : ['match','best2','skins','itc'].includes(setup.scoring) ? 2
    : 1;
  if (filled.length < minPlayers) { _tell(`Add at least ${minPlayers} player${minPlayers > 1 ? 's' : ''}.`); return; }

  // Formats that need the Arrange Groups / Pair Up screen
  const NEEDS_GROUPS = ['match','betterball','csm','foursomes','greensomes','texas'];
  // Texas match play (2v2) also needs pairing; other texas modes go straight to review
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring)
    || (setup.scoring === 'texas' && setup.texasScoringFmt === 'match');

  if (isPairs) {
    initSetupPairs();
    showScreen('screen-setup-pairs');
  } else {
    // All formats (including match, texas, best2, stableford, stroke, skins, etc.)
    // go straight to review — the groups screen has been removed from the flow
    renderSetupGroupCards(); // ensure group data is initialised
    buildSetupReview();
    showScreen('screen-setup-review');
  }
});

// ================================================================
// SHARE COMPETITION QR — button on Add Players screen
// ================================================================

// Lazy-loaded QR module (avoids importing the 25kB library until needed)
let _qrMod = null;
async function getQRMod() {
  if (!_qrMod) _qrMod = (await import('./qr.js')).default;
  return _qrMod;
}

const APP_BASE_URL = 'https://ldrbd.app/';

// Show / hide the Share QR button — visible whenever a course has been selected
function updateShareQRButtonVisibility() {
  const btn = document.getElementById('btn-share-competition-qr');
  if (!btn) return;
  btn.style.display = setup.courseId ? 'block' : 'none';
  const courseBtn = document.getElementById('btn-share-course-qr');
  if (courseBtn) courseBtn.style.display = setup.courseId && setup.teeIdx != null ? 'block' : 'none';
}

// ── Course Info QR ─────────────────────────────────────────────────────────

// ── Compact SI encoding: store as 18-char base-36 string ──────────
// siArr[i] = SI rank of hole i+1. We invert: rank->hole, encode each hole as base36 char.
// e.g. SI [1,3,5,...] -> inv=[hole with SI1, hole with SI2,...] -> '1a2b...'
// This saves ~26 chars vs comma-separated, shrinking the QR from version 14 to 8.
function _encodeSI(siArr) {
  const holes = siArr.length;
  const inv   = new Array(holes);
  siArr.forEach((rank, holeIdx) => { inv[rank - 1] = holeIdx + 1; });
  return inv.map(h => h.toString(36)).join('');
}
function _decodeSI(s, holes) {
  const inv   = s.split('').map(c => parseInt(c, 36));
  const siArr = new Array(holes);
  inv.forEach((hole, rankIdx) => { if (hole >= 1 && hole <= holes) siArr[hole - 1] = rankIdx + 1; });
  return siArr;
}

function buildCourseQRPayload() {
  const course = allCourses.find(c => c.id === setup.courseId) ?? null;
  const tee    = course?.tees?.[setup.teeIdx] ?? null;
  if (!course || !tee) return null;
  return {
    v:  2,
    cn: course.name,
    t: {
      n: tee.name,
      s: _encodeSI(tee.si  ?? []),   // compact SI
      p: (tee.par ?? []).join(''),    // compact par: '443443354...' no commas
      ...(tee.courseRating != null ? { cr: tee.courseRating } : {}),
      ...(tee.slopeRating  != null ? { sr: tee.slopeRating  } : {}),
    },
    ...(course.provisional ? { sid: course.sharedId, ver: course.version ?? 1, pv: 1 } : {}),
  };
}

function decodeCourseQRPayload(raw) {
  try {
    const trimmed = (raw || '').trim();
    const b64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const pad  = (4 - (b64.length % 4)) % 4;
    const obj  = JSON.parse(atob(b64 + '='.repeat(pad)));
    if (obj.v !== 2 || !obj.cn || !obj.t) return null;
    // Support both compact (t.s / t.p as strings) and legacy (t.si / t.p as comma strings)
    let par, si;
    if (obj.t.s != null) {
      // Compact format: p is digit string '443...', s is base36 SI
      par = (obj.t.p || '').split('').map(Number).filter(n => n >= 3 && n <= 6);
      si  = _decodeSI(obj.t.s, par.length || 18);
    } else {
      // Legacy comma-separated format
      par = (obj.t.p  || '').split(',').map(Number).filter(n => !isNaN(n));
      si  = (obj.t.si || '').split(',').map(Number).filter(n => !isNaN(n));
    }
    return {
      courseName: obj.cn,
      ...(obj.pv && typeof obj.sid === 'string' ? { sharedId: obj.sid, version: Number(obj.ver) || 1, provisional: true } : {}),
      tee: {
        name: obj.t.n ?? '',
        si,
        par,
        ...(obj.t.cr != null ? { courseRating: obj.t.cr } : {}),
        ...(obj.t.sr != null ? { slopeRating:  obj.t.sr } : {}),
      },
    };
  } catch { return null; }
}

async function openCourseQRModal() {
  const modal  = document.getElementById('modal-course-qr');
  if (!modal) return;
  const payload = buildCourseQRPayload();
  if (!payload) return;

  const course = allCourses.find(c => c.id === setup.courseId);
  const tee    = course?.tees?.[setup.teeIdx];
  const nameEl = document.getElementById('modal-course-qr-name');
  const teeEl  = document.getElementById('modal-course-qr-tee');
  const svgEl  = document.getElementById('modal-course-qr-svg');

  if (nameEl) nameEl.textContent = course?.name ?? '';
  if (teeEl)  teeEl.textContent  = tee?.name ? `Tee: ${tee.name}  ·  ${(tee.par ?? []).length} holes` : '';
  if (svgEl)  svgEl.innerHTML = '<span style="opacity:0.5">Generating QR…</span>';
  modal.classList.add('open');

  const json    = JSON.stringify(payload);
  const b64url  = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Encode as a full URL so native iOS camera can scan it directly
  const qrUrl   = APP_BASE_URL + '?qr=' + b64url;

  // Wire copy button — copies the full URL for sharing via iMessage/AirDrop
  const copyBtn = document.getElementById('btn-copy-course-code');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(qrUrl);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy course link'; }, 2000);
      } catch { _showCopy('Copy this course link', qrUrl); }
    };
  }

  try {
    const qr  = await getQRMod();
    const svg = await qr.toSVG(qrUrl, {
      errorCorrectionLevel: 'M',
      width: 280,
      margin: 2,
    });
    if (svgEl) svgEl.innerHTML = svg;
  } catch (err) {
    if (svgEl) svgEl.innerHTML = '<span style="color:var(--error,#e53e3e)">QR generation failed</span>';
  }
}

document.getElementById('btn-share-course-qr')?.addEventListener('click', openCourseQRModal);
document.getElementById('btn-modal-course-qr-close')?.addEventListener('click', () => {
  document.getElementById('modal-course-qr')?.classList.remove('open');
});
document.getElementById('modal-course-qr')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

// Import course toggle
document.getElementById('import-course-toggle')?.addEventListener('click', () => {
  const section  = document.getElementById('import-course-section');
  const chevron  = document.getElementById('import-course-chevron');
  if (!section) return;
  const open = section.style.display !== 'none';
  section.style.display = open ? 'none' : 'block';
  if (chevron) chevron.style.transform = open ? '' : 'rotate(90deg)';
});

function importCourseFromCode(raw) {
  const statusEl = document.getElementById('import-course-status');
  const data = decodeCourseQRPayload(raw);
  if (!data) {
    if (statusEl) { statusEl.textContent = '❌ Could not read that code.'; statusEl.style.color = 'var(--error,#e53e3e)'; }
    return;
  }

  // Check if course already exists (by name, case-insensitive)
  const existing = allCourses.find(c => (data.provisional ? c.sharedId === data.sharedId : c.name.toLowerCase() === data.courseName.toLowerCase()));
  if (existing) {
    // Just select it and pick the matching tee
    const teeIdx = existing.tees?.findIndex(t => t.name.toLowerCase() === data.tee.name.toLowerCase()) ?? -1;
    setup.courseId = existing.id;
    setup.teeIdx   = teeIdx >= 0 ? teeIdx : 0;
    const sel = document.getElementById('setup-course-select');
    if (sel) sel.value = existing.id;
    populateCourseSelect();
    const teeSel = document.getElementById('setup-tee-select');
    if (teeSel) { teeSel.value = String(setup.teeIdx); paintSelect(teeSel, allCourses.find(c => c.id === setup.courseId)?.tees?.[setup.teeIdx]); }
    if (statusEl) { statusEl.textContent = `Selected: ${existing.name}`; statusEl.style.color = 'var(--green,#48bb78)'; }
    const inp = document.getElementById('import-course-input');
    if (inp) inp.value = '';
    updateShareQRButtonVisibility();
    return;
  }

  // Save as new course (async)
  const newCourse = {
    name: data.courseName, sharedId: data.sharedId, version: data.version, provisional: data.provisional,
    tees: [{
      name:         data.tee.name,
      si:           data.tee.si,
      par:          data.tee.par,
      ...(data.tee.courseRating != null ? { courseRating: data.tee.courseRating } : {}),
      ...(data.tee.slopeRating  != null ? { slopeRating:  data.tee.slopeRating  } : {}),
    }],
  };
  return _courseFromOthers(newCourse).then(saved => {
    setup.courseId = saved.id;
    setup.teeIdx   = 0;
    const sel = document.getElementById('setup-course-select');
    if (sel) sel.value = saved.id;
    populateCourseSelect();
    const teeSel = document.getElementById('setup-tee-select');
    if (teeSel) teeSel.value = '0';
    if (statusEl) { statusEl.textContent = `Imported: ${data.courseName}`; statusEl.style.color = 'var(--green,#48bb78)'; }
    const inp = document.getElementById('import-course-input');
    if (inp) inp.value = '';
    updateShareQRButtonVisibility();
  }).catch(err => {
    if (statusEl) { statusEl.textContent = `❌ Save failed: ${err.message}`; statusEl.style.color = 'var(--error,#e53e3e)'; }
  });
}

document.getElementById('btn-import-course')?.addEventListener('click', () => {
  importCourseFromCode(document.getElementById('import-course-input')?.value);
});
document.getElementById('import-course-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') importCourseFromCode(e.target.value);
});

// Build the QR payload object from the current setup.
// Uses short keys and compressed arrays to keep QR as small as possible.
function buildQRPayload(competitionRec) {
  const course = allCourses.find(c => c.id === setup.courseId) ?? null;
  const tee    = course?.tees?.[setup.teeIdx] ?? null;

  // Compress tee data: si and par as comma-joined strings, short keys
  const teePayload = tee ? {
    n:  tee.name,
    si: (tee.si  ?? []).join(','),
    p:  (tee.par ?? []).join(','),
    ...(tee.courseRating != null ? { cr: tee.courseRating } : {}),
    ...(tee.slopeRating  != null ? { sr: tee.slopeRating  } : {}),
  } : null;

  return {
    v:   1,
    cid: competitionRec.competitionId,
    cn:  competitionRec.name,
    c:   course ? { n: course.name, t: teePayload } : null,
  };
}

// Expand a compressed v2-style payload back to the full shape decodeJoinPayload expects
function expandQRPayload(obj) {
  if (obj.course) return obj; // already full format (v1 legacy)
  if (!obj.c) return null;
  const t = obj.c.t;
  return {
    v:      obj.v,
    cid:    obj.cid,
    cn:     obj.cn,
    course: {
      name:  obj.c.n,
      location: null,
      tees: t ? [{
        name:         t.n,
        color:        null,
        si:           (t.si || '').split(',').map(Number),
        par:          (t.p  || '').split(',').map(Number),
        ...(t.cr != null ? { courseRating: t.cr } : {}),
        ...(t.sr != null ? { slopeRating:  t.sr } : {}),
      }] : [],
    },
    ti: 0,
  };
}

// Encode payload as base64url and append to the app URL
function buildQRURL(payload) {
  const json    = JSON.stringify(payload);
  const b64url  = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return APP_BASE_URL + '?join=' + b64url;
}

// Open the QR modal and render the code
async function openQRShareModal(competitionRec) {
  const modal = document.getElementById('modal-qr-share');
  if (!modal) return;

  // Update modal text
  const nameEl   = document.getElementById('modal-qr-comp-name');
  const courseEl = document.getElementById('modal-qr-course-name');
  const svgEl    = document.getElementById('modal-qr-svg');
  if (nameEl)   nameEl.textContent   = competitionRec.name ?? 'Competition';
  if (courseEl) {
    const course = allCourses.find(c => c.id === setup.courseId);
    const tee    = course?.tees?.[setup.teeIdx];
    courseEl.textContent = [course?.name, tee?.name].filter(Boolean).join(' — ');
  }

  // Show spinner while generating
  if (svgEl) svgEl.innerHTML = '<span style="opacity:0.5">Generating QR…</span>';
  modal.classList.add('open');
  // Preserve setup state so closing and re-opening works
  saveSetupState('screen-setup-players');

  try {
    const payload = buildQRPayload(competitionRec);
    const url     = buildQRURL(payload);
    console.log('[QR] URL length:', url.length);

    // Extract the base64url code (everything after ?join=)
    const joinCode = url.split('?join=')[1] ?? '';

    // Share join link button
    const shareBtn = document.getElementById('btn-share-join-link');
    if (shareBtn) {
      shareBtn.onclick = async () => {
        if (navigator.share) {
          try { await navigator.share({ title: 'Join competition', url }); } catch {}
        } else {
          try {
            await navigator.clipboard.writeText(url);
            shareBtn.textContent = 'Copied!';
            setTimeout(() => { shareBtn.textContent = 'Share join link'; }, 2000);
          } catch { _showCopy('Copy this link', url); }
        }
      };
    }

    // Copy competition code button (just the base64url payload — for paste into Join field)
    const codeBtn = document.getElementById('btn-copy-join-code');
    if (codeBtn) {
      codeBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(joinCode);
          codeBtn.textContent = 'Code copied!';
          setTimeout(() => { codeBtn.textContent = 'Copy competition code'; }, 2000);
        } catch {
          _showCopy('Copy this code', joinCode);
        }
      };
    }

    const qr  = await getQRMod();
    const svg = await qr.toSVG(url, {
      errorCorrectionLevel: 'M',
      width: 280,
      margin: 2,
    });
    if (svgEl) svgEl.innerHTML = svg;
  } catch (err) {
    console.error('[QR] generation failed:', err);
    if (svgEl) svgEl.innerHTML = '<span style="color:var(--error,#e53e3e)">QR generation failed</span>';
  }
}

// Button click: get-or-create competition record, then show QR
document.getElementById('btn-share-competition-qr')?.addEventListener('click', async () => {
  if (!setup.courseId) return;

  const btn = document.getElementById('btn-share-competition-qr');
  if (btn) { btn.disabled = true; btn.textContent = 'Generating…'; }

  try {
    // Stable competition UUID for this setup session.
    // We store it in localStorage alongside the setup draft so that
    // re-opening the Add Players screen reuses the same UUID.
    // Key: lb-comp-qr-id (one per device — a new round setup replaces it)
    const COMP_QR_KEY = 'lb-comp-qr-id';
    let sharedId = null;
    try { sharedId = localStorage.getItem(COMP_QR_KEY); } catch {}

    // Get-or-create a competition record for this shared UUID.
    let compRec = null;
    if (sharedId) {
      const existing = await competitionFindBySharedId(sharedId);
      compRec = existing?.[0] ?? null;
    }

    if (!compRec) {
      // First time (or no matching record): generate a new UUID and create.
      sharedId = crypto.randomUUID();
      try { localStorage.setItem(COMP_QR_KEY, sharedId); } catch {}
      const course = allCourses.find(c => c.id === setup.courseId);
      const tee    = course?.tees?.[setup.teeIdx];
      compRec = await competitionCreate({
        competitionId:  sharedId,
        name:           'Competition',
        courseId:       setup.courseId,
        courseName:     course?.name ?? null,
        teeName:        tee?.name ?? null,
        courseSnapshot: tee ?? null,
        isOrganiser:    true,
      });
    }

    await openQRShareModal(compRec);
  } catch (err) {
    console.error('[QR] error:', err);
    _tell('Could not generate QR code. Please try again.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Share Competition QR'; }
  }
});

// Close QR modal
document.getElementById('btn-modal-qr-close')?.addEventListener('click', () => {
  document.getElementById('modal-qr-share')?.classList.remove('open');
});
document.getElementById('modal-qr-share')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) {
    e.currentTarget.classList.remove('open');
  }
});

// ================================================================
// STAGE C — JOIN COMPETITION VIA QR SCAN
// ================================================================

(function () {
  // ── State ──────────────────────────────────────────────────────
  let pendingJoin  = null;   // decoded payload waiting for confirmation

  // ── Helpers ────────────────────────────────────────────────────
  function b64urlDecode(str) {
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    const pad  = (4 - (b64.length % 4)) % 4;
    return atob(b64 + '='.repeat(pad));
  }

  function decodeJoinPayload(raw) {
    try {
      const json = b64urlDecode(raw);
      const obj  = JSON.parse(json);
      if (obj.v !== 1 || !obj.cid || !obj.cn) return null;
      // Expand compressed payload (short keys) to full shape
      const full = expandQRPayload(obj);
      if (!full || !full.course) return null;
      return full;
    } catch { return null; }
  }

  // ── Show join confirmation ──────────────────────────────────────
  function showJoinConfirm(payload) {
    pendingJoin = payload;
    const modal      = document.getElementById('modal-join-confirm');
    const nameEl     = document.getElementById('modal-join-comp-name');
    const courseEl   = document.getElementById('modal-join-course-name');
    const errorEl    = document.getElementById('modal-join-course-error');
    const confirmBtn = document.getElementById('btn-join-confirm');
    if (!modal) return;

    if (nameEl)   nameEl.textContent   = payload.cn;
    if (courseEl) courseEl.textContent = payload.course?.name ?? '';

    // Hard-check: course must already be on this device
    const existing = allCourses.find(c =>
      c.name?.trim().toLowerCase() === payload.course?.name?.trim().toLowerCase()
    );
    if (errorEl && confirmBtn) {
      if (existing) {
        errorEl.style.display = 'none';
        confirmBtn.style.display = 'block';
      } else {
        const courseName = payload.course?.name ?? 'this course';
        errorEl.style.display = 'block';
        errorEl.innerHTML = `Course <strong>"${courseName}"</strong> not found on this device.<br><br>Ask the organiser to share the <em>Course Info QR</em> first, then scan that before joining.`;
        confirmBtn.style.display = 'none';
      }
    }

    modal.classList.add('open');
  }

  // ── Show course QR confirmation ─────────────────────────────────
  let _pendingCourseRaw = null;
  // ── Safari→PWA bridge prompt ───────────────────────────────────
  // Shown after saving a course in Safari (not the installed PWA).
  // Replaces the page content with a clear instruction to open the app.
  function _showOpenAppPrompt() {
    document.body.innerHTML = `
      <div style="
        min-height:100dvh; display:flex; flex-direction:column;
        align-items:center; justify-content:center; gap:1.5rem;
        padding:2rem; text-align:center;
        background:var(--bg,#0f1923); color:var(--text,#f0f4f8);
        font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
      ">
        <div style="font-size:3rem">⛳</div>
        <h2 style="font-size:1.4rem; font-weight:700; margin:0">Course saved!</h2>
        <p style="font-size:1rem; color:var(--text-muted,#607168); margin:0; max-width:280px; line-height:1.5">
          Now open the <strong>Leaderboard</strong> app from your home screen — the course will be there waiting.
        </p>
        <div style="
          background:var(--surface,#f3f7f4); border-radius:1rem;
          padding:1.25rem 1.5rem; max-width:300px; line-height:1.6;
          font-size:0.9rem; color:var(--text-muted,#607168);
        ">
          Look for the Leaderboard icon on your home screen and tap it to continue.
        </div>
      </div>`;
  }

  function showCourseConfirm(raw, courseData) {
    _pendingCourseRaw = raw;
    const modal    = document.getElementById('modal-course-confirm');
    const nameEl   = document.getElementById('modal-course-confirm-name');
    const teeEl    = document.getElementById('modal-course-confirm-tee');
    const holesEl  = document.getElementById('modal-course-confirm-holes');
    const noticeEl = document.getElementById('modal-course-confirm-existing');
    const saveBtn  = document.getElementById('btn-course-confirm-save');
    if (!modal) return;

    if (nameEl)  nameEl.textContent  = courseData.courseName;
    if (teeEl)   teeEl.textContent   = `Tee: ${courseData.tee.name}`;
    if (holesEl) holesEl.textContent = `${courseData.tee.par?.length ?? 18} holes`;

    // Check if course already exists
    const existing = allCourses.find(c =>
      c.name?.trim().toLowerCase() === courseData.courseName?.trim().toLowerCase()
    );
    if (noticeEl) {
      if (existing) {
        noticeEl.style.display = 'block';
        noticeEl.textContent   = 'This course is already saved on your device.';
        if (saveBtn) saveBtn.textContent = 'Already Saved';
      } else {
        noticeEl.style.display = 'none';
        if (saveBtn) saveBtn.textContent = '💾 Save to My Courses';
      }
    }

    modal.classList.add('open');
  }

  // ── Confirm join: pre-fill setup (course must already exist) ────
  async function confirmJoin() {
    if (!pendingJoin) return;
    const payload = pendingJoin;
    pendingJoin   = null;
    document.getElementById('modal-join-confirm')?.classList.remove('open');

    const { cid, cn, course: cp, ti } = payload;

    // Course must already be on device (checked in showJoinConfirm)
    const courseRec = allCourses.find(c =>
      c.name?.trim().toLowerCase() === cp?.name?.trim().toLowerCase()
    );
    if (!courseRec) {
      _tell('Course not found. Please scan the Course Info QR first.');
      return;
    }

    // Pre-fill setup — use stableford as default scoring format
    setup.category   = 'solo';
    setup.scoring    = 'stableford';
    setup.courseId   = courseRec.id;
    setup.teeIdx     = (typeof ti === 'number' && ti >= 0 && ti < (courseRec.tees?.length ?? 0)) ? ti : 0;
    setup.holes      = 18;
    setup.numPlayers = 1;
    setup.players    = [];
    setup.pairs      = [];
    setup.tournamentId = null;

    // Store the competition join info so the round can be linked
    try { localStorage.setItem('lb-comp-qr-id', cid); } catch {}

    // Go to setup-course so user can confirm course/tee, then add players
    showScreen('screen-setup-course');
    populateCourseSelect?.();
    updateShareQRButtonVisibility?.();
  }

  // ── Wire up buttons ────────────────────────────────────────────
  // Paste field — accept either a raw code or a full ?join= URL
  document.getElementById('btn-modal-join-close')?.addEventListener('click', () => {
    pendingJoin = null;
    document.getElementById('modal-join-confirm')?.classList.remove('open');
  });
  document.getElementById('modal-join-confirm')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) {
      pendingJoin = null;
      e.currentTarget.classList.remove('open');
    }
  });
  document.getElementById('btn-join-confirm')?.addEventListener('click', confirmJoin);

  // ── Course confirm modal ────────────────────────────────────────
  function closeCourseConfirmModal() {
    _pendingCourseRaw = null;
    document.getElementById('modal-course-confirm')?.classList.remove('open');
  }
  document.getElementById('btn-modal-course-confirm-close')?.addEventListener('click', closeCourseConfirmModal);
  document.getElementById('modal-course-confirm')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeCourseConfirmModal();
  });
  document.getElementById('btn-course-confirm-dismiss')?.addEventListener('click', closeCourseConfirmModal);
  document.getElementById('btn-course-confirm-save')?.addEventListener('click', async () => {
    const raw = _pendingCourseRaw;
    if (!raw) return;
    closeCourseConfirmModal();
    await importCourseFromCode(raw);

    // If running in Safari (not the installed PWA), show a prompt to open the app.
    // navigator.standalone is true only inside an installed iOS PWA.
    const isStandalone = window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
    const fromQR = new URLSearchParams(window.location.search).has('qr');
    if (!isStandalone && fromQR) {
      _showOpenAppPrompt();
    }
  });

  // ── Handle ?join= in URL on page load ─────────────────────────
  // Allows sharing the URL directly (e.g. via iMessage) as well as QR
  const urlJoin = new URLSearchParams(window.location.search).get('join');
  if (urlJoin) {
    const payload = decodeJoinPayload(urlJoin);
    if (payload) {
      // Wait for app to finish initialising before showing the modal
      window.addEventListener('lb-app-ready', () => showJoinConfirm(payload), { once: true });
    }
  }

  // ── Handle ?qr= in URL on page load ───────────────────────────
  // Course info QR encodes as a full URL with ?qr= so native iOS
  // camera scans it directly. On open, decode and show course modal.
  const urlQR = new URLSearchParams(window.location.search).get('qr');
  if (urlQR) {
    const courseData = decodeCourseQRPayload(urlQR);
    if (courseData) {
      window.addEventListener('lb-app-ready', () => showCourseConfirm(urlQR, courseData), { once: true });
    }
  }
})();

// ================================================================
// SETUP -- PAIRS SCREEN (for betterball/csm/foursomes/greensomes)
// ================================================================

function initSetupPairs() {
  const named = setup.players.filter(p => p.name);
  // Start everyone unpaired — player drags to choose their partner
  setup.pairs = [];
  named.forEach(p => { p.pairIndex = -1; });
  if (setup.scoring === 'texas' && (setup.texasScoringFmt ?? 'stableford') !== 'match') {
    const teamSz = setup.texasTeamSize ?? 2;
    setup.numGroups = Math.ceil(named.length / teamSz);
    named.forEach((p, i) => { p.groupNumber = Math.floor(i / teamSz) + 1; });
  }
  renderSetupPairsScreen();
}

function renderSetupPairsScreen() {
  _ensurePlayerCardStyles();
  const poolCard = document.getElementById('setup-pairs-pool-card');
  const pairsEl  = document.getElementById('setup-pair-cards');
  if (!pairsEl) return;

  // Hide the legacy pool card — PairPicker manages all cards in one grid
  if (poolCard) poolCard.style.display = 'none';

  const named = setup.players.filter(p => p.name);

  // Convert setup.pairs (rich objects) → PairPicker flat format [[piA, piB|null], ...]
  // Players not yet in any pair slot are added as solo entries at the end.
  const inPairs = new Set();
  const ppPairs = setup.pairs.map(pair => {
    const [piA, piB] = [...new Set(pair.playerIndices)].slice(0, 2);
    if (piA != null) inPairs.add(piA);
    if (piB != null) inPairs.add(piB);
    return [piA ?? null, piB ?? null];
  });
  named.forEach(p => {
    const pi = setup.players.indexOf(p);
    if (!inPairs.has(pi)) ppPairs.push([pi, null]);
  });

  // Optional pair HCP function for foursomes/greensomes
  const isHcpFmt = ['foursomes', 'greensomes'].includes(setup.scoring);
  const pairHcpFn = isHcpFmt ? (piA, piB) => {
    const hcp0 = setup.players[piA] ? (playerHcpValues(setup.players[piA]).course ?? setup.players[piA].hcpIndex ?? 0) : 0;
    const hcp1 = setup.players[piB] ? (playerHcpValues(setup.players[piB]).course ?? setup.players[piB].hcpIndex ?? 0) : 0;
    return setup.scoring === 'greensomes'
      ? greensomesPairHandicap(hcp0, hcp1)
      : foursomedPairHandicap(hcp0, hcp1);
  } : null;

  // Build player list for PairPicker — show HCP index on left, course HCP on right.
  // Use playerHcpValues() so slope/rating calculation is applied consistently,
  // matching what the Players screen shows.
  const ppPlayers = setup.players.map(p => {
    const vals = playerHcpValues(p);
    const src  = (p.hcpSource === 'index') ? 'index' : 'course';
    if (!p._hcpNudgeOpen) p.gameHandicap = Math.round(vals[src] ?? vals.course);
    return {
      name:      p.name,
      hcpIndex:  p.hcpIndex ?? 0,
      hcpIndex2: p.gameHandicap ?? Math.round(vals[src] ?? vals.course),
    };
  });

  const _updateSetupPairs = (updatedPairs) => {
    // Write PairPicker result back to setup.pairs
    const newPairs = [];
    updatedPairs.forEach(([piA, piB]) => {
      if (piA == null) return;
      const p = setup.players[piA];
      if (!p) return;
      if (piB != null) {
        // Completed pair — preserve existing rich pair object if present
        const existing = setup.pairs.find(sp =>
          sp.playerIndices.includes(piA) && sp.playerIndices.includes(piB)
        );
        const nameA = setup.players[piA]?.name.split(' ')[0] ?? '';
        const nameB = setup.players[piB]?.name.split(' ')[0] ?? '';
        newPairs.push({
          _uid: existing?._uid ?? `p${Date.now()}_${newPairs.length}_${Math.random().toString(36).slice(2,7)}`,
          name: existing?.name ?? `${nameA} & ${nameB}`,
          teamName: existing?.teamName ?? null,
          playerIndices: [piA, piB],
          groupNumber: existing?.groupNumber ?? 1,
        });
        setup.players[piA].pairIndex = newPairs.length - 1;
        setup.players[piB].pairIndex = newPairs.length - 1;
      } else {
        // Solo — leave pairIndex = -1
        setup.players[piA].pairIndex = -1;
      }
    });
    setup.pairs = newPairs;

    // Validate next button
    const allPaired  = named.every(p => p.pairIndex !== -1);
    const validPairs = setup.pairs.every(pair => pair.playerIndices.length === 2);
    const btn = document.getElementById('btn-setup-pairs-next');
    if (btn) {
      const ok = allPaired && validPairs && setup.pairs.length > 0;
      btn.disabled      = !ok;
      btn.style.opacity = ok ? '' : '0.5';
    }
  };

  new PairPicker(pairsEl, ppPlayers, ppPairs, _updateSetupPairs, { pairHcpFn });
  // Trigger initial validation
  _updateSetupPairs(ppPairs);
}

function dropPlayerIntoPair(pi, pairIdx) {
  const pair = setup.pairs[pairIdx];
  if (!pair || isNaN(pi) || !setup.players[pi]) return;

  // Defensive cleanup: remove this player from EVERY pair's playerIndices,
  // not just whichever pair setup.players[pi].pairIndex currently claims they're
  // in. This is what actually prevents duplicates — if pairIndex was ever stale
  // (e.g. from a fast drag, or a render that hadn't caught up), the player could
  // still be lingering in another pair's array even though their own pairIndex
  // says otherwise. Scrubbing every pair first makes this immune to that.
  let displacedFromTarget = null;
  setup.pairs.forEach((p, idx) => {
    if (p.playerIndices.includes(pi)) {
      p.playerIndices = p.playerIndices.filter(i => i !== pi);
    }
  });

  // If the target pair is already full (2 players) after the scrub above,
  // bump the first remaining member out to make room — they go back to
  // whichever pair the dragged player just vacated, or the pool if none.
  if (pair.playerIndices.length >= 2) {
    displacedFromTarget = pair.playerIndices.shift();
  }

  // Place the dragged player into the target pair (guaranteed not already
  // present, since we just scrubbed every pair above)
  pair.playerIndices.push(pi);
  setup.players[pi].pairIndex = pairIdx;

  // Re-home the displaced player, if any
  if (displacedFromTarget != null && setup.players[displacedFromTarget]) {
    // Try to put them in whatever pair still has room; otherwise pool
    const openPair = setup.pairs.find((p, idx) => idx !== pairIdx && p.playerIndices.length < 2);
    if (openPair) {
      openPair.playerIndices.push(displacedFromTarget);
      setup.players[displacedFromTarget].pairIndex = setup.pairs.indexOf(openPair);
      if (openPair.playerIndices.length === 2) {
        const [a, b] = openPair.playerIndices;
        openPair.name = `${setup.players[a]?.name.split(' ')[0] ?? ''} & ${setup.players[b]?.name.split(' ')[0] ?? ''}`;
      }
    } else {
      setup.players[displacedFromTarget].pairIndex = -1; // pool
    }
  }

  // Final safety net: deduplicate every pair's playerIndices in case anything
  // above still somehow produced a repeat (belt-and-braces — should be a no-op).
  setup.pairs.forEach(p => { p.playerIndices = [...new Set(p.playerIndices)]; });

  // Auto-update the target pair's name once it has both members
  if (pair.playerIndices.length === 2) {
    const [piA, piB] = pair.playerIndices;
    const nameA = setup.players[piA]?.name.split(' ')[0] ?? '';
    const nameB = setup.players[piB]?.name.split(' ')[0] ?? '';
    pair.name = `${nameA} & ${nameB}`;
  }

  renderSetupPairsScreen();
}

function removePlayerFromPair(pi, reRender = true) {
  const p = setup.players[pi];
  if (!p) return;
  // Scrub from every pair, not just whichever one p.pairIndex currently points
  // at — same defensive approach as dropPlayerIntoPair, so a stale pairIndex
  // can't leave a lingering duplicate reference behind.
  setup.pairs.forEach(pair => {
    pair.playerIndices = pair.playerIndices.filter(i => i !== pi);
  });
  p.pairIndex = -1;
  if (reRender) renderSetupPairsScreen();
}

// ================================================================
// SETUP -- GROUPS SCREEN (players for solo, pairs for pair formats)
// ================================================================

function renderSetupGroupCards() {
  const isPairs  = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);
  const isBest2  = setup.scoring === 'best2';
  const namedPlayers = setup.players.filter(p => p.name);
  const numPlayers   = namedPlayers.length;

  // Title
  const titleEl = document.getElementById('setup-groups-title');

  if (isPairs) {
    const numPairs = setup.pairs.length;
    if (titleEl) titleEl.textContent = 'Arrange Groups';
    // Auto-suggest: aim for 2 pairs per group
    const suggestedGrps = Math.max(1, Math.ceil(numPairs / 2));
    if (!setup.numGroups || setup.numGroups < 1) setup.numGroups = suggestedGrps;
    // Clamp any out-of-range group assignments
    setup.pairs.forEach(pair => {
      if ((pair.groupNumber ?? 1) > setup.numGroups) pair.groupNumber = setup.numGroups;
    });
    renderSetupPairGroupCards();
    return;
  }

  // ── Best 2: show grouping option buttons ──
  if (isBest2) {
    if (titleEl) titleEl.textContent = 'Arrange Teams';

    const container = document.getElementById('setup-group-cards');
    if (!container) return;

    // Calculate all valid splits: groups of 3 or 4
    const options = [];
    for (let grpSize = 3; grpSize <= 4; grpSize++) {
      if (numPlayers % grpSize === 0) {
        const numGrps = numPlayers / grpSize;
        options.push({ numGroups: numGrps, perGroup: grpSize });
      }
    }
    if (options.length === 0) {
      [3, 4].forEach(grpSize => {
        const numGrps = Math.round(numPlayers / grpSize);
        if (numGrps >= 1 && !options.find(o => o.numGroups === numGrps)) {
          options.push({ numGroups: numGrps, perGroup: Math.ceil(numPlayers / numGrps) });
        }
      });
    }

    const selectedNumGroups = setup.numGroups || options[0]?.numGroups || 2;
    const selectedPerGroup  = setup.playersPerGroup || options[0]?.perGroup || 4;

    let optionHTML = `
      <div class="home-section-label" style="margin-bottom:0.6rem;">Teams</div>
      <div style="display:grid;gap:0.5rem;margin-bottom:1rem;">`;
    options.forEach(opt => {
      const isActive = opt.numGroups === selectedNumGroups;
      optionHTML += `<button class="btn b2-group-opt ${isActive ? 'holes-btn active' : 'btn-outline'}"
        data-groups="${opt.numGroups}" data-per="${opt.perGroup}"
        style="padding:1rem;font-size:1.1rem;font-weight:800;font-family:var(--font-ui);">
        ${opt.numGroups} group${opt.numGroups > 1 ? 's' : ''} of ${opt.perGroup}
      </button>`;
    });
    optionHTML += `</div>`;

    if (!namedPlayers.some(p => p.groupNumber > 1) || setup.numGroups !== selectedNumGroups) {
      setup.numGroups       = selectedNumGroups;
      setup.playersPerGroup = selectedPerGroup;
      setup.numPlayers      = numPlayers;
      namedPlayers.forEach((p, i) => {
        p.groupNumber = Math.min(Math.floor(i / selectedPerGroup) + 1, selectedNumGroups);
      });
    }

    const groups = Array.from({ length: selectedNumGroups }, (_, g) =>
      namedPlayers.filter(p => (p.groupNumber ?? 1) === g + 1));

    container.innerHTML = optionHTML + renderB2GroupCards(groups, namedPlayers);
    wireB2GroupCards(container, groups, namedPlayers);

    container.querySelectorAll('.b2-group-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        const ng = parseInt(btn.dataset.groups);
        const np = parseInt(btn.dataset.per);
        setup.numGroups       = ng;
        setup.playersPerGroup = np;
        setup.numPlayers      = numPlayers;
        namedPlayers.forEach((p, i) => {
          p.groupNumber = Math.min(Math.floor(i / np) + 1, ng);
        });
        renderSetupGroupCards();
      });
    });

    const nextBtn = document.getElementById('btn-setup-groups-next');
    if (nextBtn) { nextBtn.disabled = false; nextBtn.style.opacity = ''; }
    return;
  }

  // ── Individual / split6 etc: auto-compute groups ──
  const suggested = Math.max(1, Math.ceil(numPlayers / 4));
  if (!setup.numGroups || setup.numGroups < 1) setup.numGroups = suggested;

  const perGroup  = Math.ceil(numPlayers / setup.numGroups);

  const suggestion = document.getElementById('setup-group-suggestion');
  if (suggestion) {
    suggestion.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.75rem;">
        <button id="grp-dec" class="btn btn-ghost"
          style="padding:0.25rem 0.75rem;font-size:1.2rem;font-weight:800;" ${setup.numGroups <= 1 ? 'disabled' : ''}>−</button>
        <span style="flex:1;text-align:center;font-size:1rem;font-weight:800;">
          ${numPlayers} player${numPlayers !== 1 ? 's' : ''} · ${setup.numGroups} group${setup.numGroups > 1 ? 's' : ''} of ~${perGroup}
        </span>
        <button id="grp-inc" class="btn btn-ghost"
          style="padding:0.25rem 0.75rem;font-size:1.2rem;font-weight:800;" ${setup.numGroups >= numPlayers ? 'disabled' : ''}>＋</button>
      </div>`;
    document.getElementById('grp-dec')?.addEventListener('click', () => {
      if (setup.numGroups > 1) { setup.numGroups--; renderSetupGroupCards(); }
    });
    document.getElementById('grp-inc')?.addEventListener('click', () => {
      if (setup.numGroups < numPlayers) { setup.numGroups++; renderSetupGroupCards(); }
    });
  }

  // Assign groupNumber to players if not yet set
  const hasAssignment = namedPlayers.some(p => p.groupNumber > 1);
  if (!hasAssignment || namedPlayers.some(p => (p.groupNumber ?? 1) > setup.numGroups)) {
    namedPlayers.forEach((p, i) => {
      p.groupNumber = Math.min(Math.floor(i / Math.ceil(numPlayers / setup.numGroups)) + 1, setup.numGroups);
    });
  }

  const groups = Array.from({ length: setup.numGroups }, (_, g) =>
    namedPlayers.filter(p => (p.groupNumber ?? 1) === g + 1));

  const container = document.getElementById('setup-group-cards');
  if (!container) return;

  // Balance warning
  const sizes  = groups.map(g => g.length);
  const maxSz  = Math.max(...sizes), minSz = Math.min(...sizes);
  let warning  = '';
  if (setup.numGroups > 1 && maxSz - minSz >= 2) {
    const bigN  = sizes.filter(s => s === maxSz).length;
    const smlN  = sizes.filter(s => s === minSz).length;
    warning = `<div style="background:rgba(6,122,69,0.12);border:1px solid var(--gold-border);
      border-radius:var(--radius-sm);padding:0.65rem 0.85rem;margin-bottom:0.75rem;
      font-size:0.95rem;font-weight:700;color:var(--gold);">
      Groups are uneven — ${bigN} group${bigN>1?'s':''} of ${maxSz} and ${smlN} of ${minSz}.
      Consider ${Math.ceil(numPlayers/setup.numGroups)} or ${Math.floor(numPlayers/setup.numGroups)} per group.
    </div>`;
  }

  container.innerHTML = warning;

  const isTexasFmt = setup.scoring === 'texas';

  groups.forEach((groupPlayers, g) => {
    const overLimit = groupPlayers.length > 4;
    const card      = document.createElement('div');
    card.className  = 'card mb-sm sg-drop-zone';
    card.dataset.group = g + 1;
    if (overLimit) card.style.borderColor = 'var(--red-border)';

    // Texas Scramble: this group IS the scramble team — show their combined
    // team handicap, recalculated live from whoever is currently in the group.
    let texasHcpBadge = '';
    if (isTexasFmt && groupPlayers.length > 0) {
      const idxArr = groupPlayers.map(p => p.courseHandicap ?? p.hcpIndex ?? 0);
      const teamHcp = texasTeamHandicap(idxArr, setup.texasMode ?? 'average', 100);
      texasHcpBadge = `
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-family:var(--font-ui);font-weight:800;
                      font-size:1.3rem;color:var(--gold);">${teamHcp}</div>
          <div style="font-size:0.65rem;color:var(--muted);font-weight:700;
                      text-transform:uppercase;letter-spacing:0.05em;">Team HCP</div>
        </div>`;
    }

    card.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
        <div class="card-title" style="margin:0;">Group ${g + 1}</div>
        <div style="display:flex;align-items:center;gap:0.75rem;">
          <div style="font-size:0.85rem;font-weight:700;color:${overLimit ? 'var(--red)' : 'var(--muted2)'};">
            ${groupPlayers.length} player${groupPlayers.length !== 1 ? 's' : ''}${overLimit ? ' — max 4' : ''}
          </div>
          ${texasHcpBadge}
        </div>
      </div>
      <div class="sg-player-list" data-group="${g + 1}">
        ${groupPlayers.length === 0
          ? `<div style="padding:0.75rem;text-align:center;color:var(--muted);font-size:0.9rem;
              border:1.5px dashed var(--border);border-radius:var(--radius-sm);">Drop a player here</div>`
          : groupPlayers.map(p => {
              const pi = setup.players.indexOf(p);
              return `<div class="sg-player-row" draggable="true" data-name="${p.name}"
                style="display:flex;align-items:center;gap:0.75rem;padding:0.65rem 0.5rem;
                       border-bottom:1px solid var(--border);cursor:grab;user-select:none;
                       border-radius:var(--radius-sm);">
                <span style="font-size:1.1rem;color:var(--muted);">⣿</span>
                <span class="dot" style="background:${pHex(pi % 8)};flex-shrink:0;"></span>
                <span style="flex:1;font-family:var(--font-ui);font-weight:800;font-size:1.1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.name}</span>
                ${playerHcpBoxes(p)}
              </div>`;
            }).join('')}
      </div>`;
    container.appendChild(card);
  });

  // ── Drag & drop: onto player = swap, onto empty = move ──
  const sg = makeSwapDrop(
    setup.players,
    p => p.groupNumber, (p,v) => { p.groupNumber = v; },
    renderSetupGroupCards
  );
  // Add sg-empty-zone attribute to empty cards
  container.querySelectorAll('.sg-drop-zone').forEach(zone => {
    const emptyDiv = zone.querySelector('[data-group]');
    if (emptyDiv && !zone.querySelector('.sg-player-row')) emptyDiv.classList.add('sg-empty-zone');
  });
  sg.wireDrag(container, '.sg-player-row', '.sg-empty-zone');

  // Validate
  const overAny = groups.some(g => g.length > 4);
  const btn     = document.getElementById('btn-setup-groups-next');
  if (btn) { btn.disabled = overAny; btn.style.opacity = overAny ? '0.5' : ''; }
}


  // Drag onto a player = swap groups. Drag onto empty slot = move.
  function makeSwapDrop(players, getGroup, setGroup, rerender) {
    return {
      swapOrMove(fromName, toName, toGroupVal) {
        const fromP = players.find(p => p.name === fromName);
        if (!fromP) return;
        if (toName) {
          const toP = players.find(p => p.name === toName);
          if (!toP || fromName === toName) return;
          if (getGroup(fromP) === getGroup(toP)) {
            // Same group — reorder by swapping their positions in setup.players,
            // since display order is derived from that array's order, and the
            // `players` list passed in here may itself be a filtered/derived copy.
            const fromIdx = setup.players.indexOf(fromP);
            const toIdx   = setup.players.indexOf(toP);
            if (fromIdx === -1 || toIdx === -1) return;
            [setup.players[fromIdx], setup.players[toIdx]] = [setup.players[toIdx], setup.players[fromIdx]];
          } else {
            const tmp = getGroup(fromP); setGroup(fromP, getGroup(toP)); setGroup(toP, tmp);
          }
        } else { setGroup(fromP, toGroupVal); }
        rerender();
      },
      wireDrag(container, rowSel, emptySel) {
        const self = this;
        let ghost = null, srcName = null, srcEl = null;
        container.querySelectorAll(rowSel).forEach(row => {
          row.addEventListener('dragstart', e => {
            row.style.opacity = '0.4';
            e.dataTransfer.setData('text/plain', row.dataset.name);
            e.dataTransfer.effectAllowed = 'move';
          });
          row.addEventListener('dragend', () => { row.style.opacity = '1'; });
          row.addEventListener('dragover', e => { e.preventDefault(); row.style.background='rgba(6,122,69,0.15)'; row.style.borderColor='var(--gold-border)'; });
          row.addEventListener('dragleave', () => { row.style.background=''; row.style.borderColor=''; });
          row.addEventListener('drop', e => {
            e.preventDefault(); e.stopPropagation();
            row.style.background=''; row.style.borderColor='';
            const from = e.dataTransfer.getData('text/plain');
            if (from !== row.dataset.name) self.swapOrMove(from, row.dataset.name, null);
          });
          row.addEventListener('touchstart', e => {
            srcName = row.dataset.name; srcEl = row;
            ghost = row.cloneNode(true);
            ghost.style.cssText = 'position:fixed;z-index:9999;opacity:0.85;pointer-events:none;background:var(--surface2);border-radius:var(--radius-sm);padding:0.5rem;box-shadow:0 4px 20px rgba(0,0,0,.4);width:'+row.offsetWidth+'px;';
            document.body.appendChild(ghost); row.style.opacity = '0.3';
          }, { passive: true });
          row.addEventListener('touchmove', e => {
            if (!ghost) return; e.preventDefault();
            const t = e.touches[0];
            ghost.style.left = (t.clientX - ghost.offsetWidth/2)+'px';
            ghost.style.top  = (t.clientY - 30)+'px';
            container.querySelectorAll(rowSel+','+emptySel).forEach(el => { el.style.background=''; el.style.borderColor=''; });
            const under = document.elementFromPoint(t.clientX, t.clientY);
            const tr = under?.closest(rowSel); const ez = under?.closest(emptySel);
            if (tr && tr !== srcEl) { tr.style.background='rgba(6,122,69,0.15)'; tr.style.borderColor='var(--gold-border)'; }
            if (ez) ez.style.background='rgba(6,122,69,0.08)';
          }, { passive: false });
          row.addEventListener('touchend', e => {
            if (!ghost) return;
            document.body.removeChild(ghost); ghost = null; srcEl && (srcEl.style.opacity='1');
            container.querySelectorAll(rowSel+','+emptySel).forEach(el => { el.style.background=''; el.style.borderColor=''; });
            const t = e.changedTouches[0];
            const under = document.elementFromPoint(t.clientX, t.clientY);
            const tr = under?.closest(rowSel); const ez = under?.closest(emptySel);
            if (tr && tr !== srcEl) self.swapOrMove(srcName, tr.dataset.name, null);
            else if (ez) self.swapOrMove(srcName, null, parseInt(ez.dataset.group));
          });
        });
        container.querySelectorAll(emptySel).forEach(zone => {
          zone.addEventListener('dragover', e => { e.preventDefault(); zone.style.background='rgba(6,122,69,0.08)'; });
          zone.addEventListener('dragleave', () => { zone.style.background=''; });
          zone.addEventListener('drop', e => { e.preventDefault(); zone.style.background=''; self.swapOrMove(e.dataTransfer.getData('text/plain'), null, parseInt(zone.dataset.group)); });
        });
      }
    };
  }

function renderB2GroupCards(groups, namedPlayers) {
  let html = '';
  groups.forEach((groupPlayers, g) => {
    html += `<div class="card mb-sm sg-drop-zone" data-group="${g + 1}">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
        <div class="card-title" style="margin:0;">Group ${g + 1}</div>
        <div style="font-size:0.85rem;font-weight:700;color:var(--muted2);">${groupPlayers.length} players</div>
      </div>
      <div class="sg-player-list" data-group="${g + 1}">
        ${groupPlayers.length === 0
          ? `<div style="padding:0.75rem;text-align:center;color:var(--muted);font-size:0.9rem;
              border:1.5px dashed var(--border);border-radius:var(--radius-sm);">Drop a player here</div>`
          : groupPlayers.map(p => {
              const pi = namedPlayers.indexOf(p);
              return `<div class="sg-player-row" draggable="true" data-name="${p.name}"
                style="display:flex;align-items:center;gap:0.75rem;padding:0.65rem 0.5rem;
                       border-bottom:1px solid var(--border);cursor:grab;user-select:none;
                       border-radius:var(--radius-sm);">
                <span style="font-size:1.1rem;color:var(--muted);">⣿</span>
                <span class="dot" style="background:${pHex(pi % 8)};flex-shrink:0;"></span>
                <span style="flex:1;font-family:var(--font-ui);font-weight:800;font-size:1.1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.name}</span>
                ${playerHcpBoxes(p)}
              </div>`;
            }).join('')}
      </div>
    </div>`;
  });
  return html;
}

function wireB2GroupCards(container, groups, namedPlayers) {
  // Mark empty group divs
  container.querySelectorAll('.sg-drop-zone').forEach(zone => {
    const empty = zone.querySelector('.sg-player-list > div:not(.sg-player-row)');
    if (empty) empty.classList.add('sg-empty-zone');
  });
  const b2 = makeSwapDrop(
    namedPlayers,
    p => p.groupNumber, (p,v) => { p.groupNumber = v; },
    renderSetupGroupCards
  );
  b2.wireDrag(container, '.sg-player-row', '.sg-empty-zone');
}

// Pair-groups mode: drag PAIRS into groups (2 pairs per group)
function renderSetupPairGroupCards() {
  const container  = document.getElementById('setup-group-cards');
  const suggestion = document.getElementById('setup-group-suggestion');
  if (!container) return;

  const numPairs = setup.pairs.length;

  // Auto-assign pairs to groups if not yet set
  const hasAssign = setup.pairs.some(p => (p.groupNumber ?? 1) > 1);
  if (!hasAssign) {
    const pairsPerGroup = Math.ceil(numPairs / setup.numGroups);
    setup.pairs.forEach((p, i) => {
      p.groupNumber = Math.min(Math.floor(i / pairsPerGroup) + 1, setup.numGroups);
    });
  }

  if (suggestion) {
    suggestion.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.75rem;">
        <button id="pgrp-dec" class="btn btn-ghost"
          style="padding:0.25rem 0.75rem;font-size:1.2rem;font-weight:800;" ${setup.numGroups <= 1 ? 'disabled' : ''}>−</button>
        <span style="flex:1;text-align:center;font-size:1rem;font-weight:800;">
          ${numPairs} pairs · ${setup.numGroups} group${setup.numGroups > 1 ? 's' : ''} of 2 · Drag a pair onto another to swap
        </span>
        <button id="pgrp-inc" class="btn btn-ghost"
          style="padding:0.25rem 0.75rem;font-size:1.2rem;font-weight:800;" ${setup.numGroups >= numPairs ? 'disabled' : ''}>＋</button>
      </div>`;
    document.getElementById('pgrp-dec')?.addEventListener('click', () => {
      if (setup.numGroups > 1) {
        setup.numGroups--;
        setup.pairs.forEach(p => { if ((p.groupNumber ?? 1) > setup.numGroups) p.groupNumber = setup.numGroups; });
        renderSetupPairGroupCards();
      }
    });
    document.getElementById('pgrp-inc')?.addEventListener('click', () => {
      if (setup.numGroups < numPairs) { setup.numGroups++; renderSetupPairGroupCards(); }
    });
  }

  const groups = Array.from({ length: setup.numGroups }, (_, g) =>
    setup.pairs.filter(p => (p.groupNumber ?? 1) === g + 1));

  container.innerHTML = '';

  groups.forEach((groupPairs, g) => {
    const card = document.createElement('div');
    card.className = 'card mb-sm spg-group-card';
    card.dataset.group = g + 1;

    card.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
        <div class="card-title" style="margin:0;">Group ${g + 1}</div>
        <div style="font-size:0.85rem;font-weight:700;color:var(--muted2);">
          ${groupPairs.length} pair${groupPairs.length !== 1 ? 's' : ''}
        </div>
      </div>
      <div class="spg-pair-list" data-group="${g + 1}" style="display:grid;gap:0.4rem;min-height:52px;">
        ${groupPairs.length === 0
          ? `<div class="spg-empty" data-group="${g + 1}"
              style="padding:0.75rem;text-align:center;color:var(--muted);font-size:0.9rem;
                     border:1.5px dashed var(--border);border-radius:var(--radius-sm);">
              Drop a pair here</div>`
          : groupPairs.map(pair => {
              const [pi0, pi1] = pair.playerIndices;
              const p0 = setup.players[pi0], p1 = setup.players[pi1];
              const hcp0 = p0?.courseHandicap ?? p0?.hcpIndex ?? 0;
              const hcp1 = p1?.courseHandicap ?? p1?.hcpIndex ?? 0;
              const pairHcp = setup.scoring === 'greensomes'
                ? greensomesPairHandicap(hcp0, hcp1)
                : foursomedPairHandicap(hcp0, hcp1);
              return `<div class="spg-pair-row" draggable="true"
                data-uid="${pair._uid}" data-group="${g + 1}"
                style="display:flex;align-items:center;gap:0.75rem;padding:0.65rem 0.75rem;
                       background:var(--surface2);border:1px solid var(--border);
                       border-radius:var(--radius-sm);cursor:grab;user-select:none;
                       transition:background 0.1s,border-color 0.1s;">
                <span style="font-size:1.1rem;color:var(--muted);">⣿</span>
                <div style="flex:1;">
                  <div style="font-family:var(--font-ui);font-weight:800;
                              font-size:1.1rem;color:var(--gold);">${pair.name}</div>
                  <div style="font-size:0.82rem;color:var(--muted2);">
                    ${p0?.name ?? '?'} · HCP ${fmtHandicap(p0?.hcpIndex ?? 0)} &nbsp;
                    ${p1?.name ?? '?'} · HCP ${fmtHandicap(p1?.hcpIndex ?? 0)}
                  </div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div style="font-family:var(--font-ui);font-weight:800;
                              font-size:1.3rem;color:var(--white);">${pairHcp}</div>
                  <div style="font-size:0.65rem;color:var(--muted);font-weight:700;
                              text-transform:uppercase;letter-spacing:0.05em;">Pair HCP</div>
                </div>
              </div>`;
            }).join('')}
      </div>`;
    container.appendChild(card);
  });

  // ── Swap logic ──────────────────────────────────────────────────
  // Drag a pair ROW onto another pair ROW → swap their groups
  // Drag onto an EMPTY group slot → move there (no swap partner)
  let draggingUid = null;
  let touchGhost = null, touchDragUid = null, touchSrcRow = null;

  function swapOrMove(fromUid, toUid) {
    const pA = setup.pairs.find(p => p._uid === fromUid);
    const pB = setup.pairs.find(p => p._uid === toUid);
    if (!pA || !pB || fromUid === toUid) return;
    const tmp = pA.groupNumber;
    pA.groupNumber = pB.groupNumber;
    pB.groupNumber = tmp;
    renderSetupPairGroupCards();
  }

  function movePairToGroup(uid, groupNum) {
    const pair = setup.pairs.find(p => p._uid === uid);
    if (pair && pair.groupNumber !== groupNum) {
      pair.groupNumber = groupNum;
      renderSetupPairGroupCards();
    }
  }

  // Desktop drag
  container.querySelectorAll('.spg-pair-row').forEach(row => {
    row.addEventListener('dragstart', e => {
      draggingUid = row.dataset.uid;
      row.style.opacity = '0.4';
      e.dataTransfer.setData('text/plain', row.dataset.uid);
      e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('dragend', () => {
      row.style.opacity = '1';
      draggingUid = null;
    });

    // Drop onto another pair row = SWAP
    row.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (row.dataset.uid !== draggingUid) {
        row.style.background = 'rgba(6,122,69,0.15)';
        row.style.borderColor = 'var(--gold-border)';
      }
    });
    row.addEventListener('dragleave', () => {
      row.style.background = '';
      row.style.borderColor = '';
    });
    row.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation();
      row.style.background = ''; row.style.borderColor = '';
      const fromUid = e.dataTransfer.getData('text/plain');
      const toUid   = row.dataset.uid;
      if (fromUid && fromUid !== toUid) swapOrMove(fromUid, toUid);
    });
  });

  // Drop onto empty group slot = MOVE
  container.querySelectorAll('.spg-empty').forEach(slot => {
    slot.addEventListener('dragover', e => {
      e.preventDefault();
      slot.style.background = 'rgba(6,122,69,0.08)';
      slot.style.borderColor = 'var(--gold)';
    });
    slot.addEventListener('dragleave', () => {
      slot.style.background = '';
      slot.style.borderColor = '';
    });
    slot.addEventListener('drop', e => {
      e.preventDefault();
      slot.style.background = ''; slot.style.borderColor = '';
      const fromUid  = e.dataTransfer.getData('text/plain');
      const groupNum = parseInt(slot.dataset.group);
      if (fromUid) movePairToGroup(fromUid, groupNum);
    });
  });

  // Touch drag
  container.querySelectorAll('.spg-pair-row').forEach(row => {
    row.addEventListener('touchstart', e => {
      touchDragUid = row.dataset.uid;
      touchSrcRow = row;
      touchGhost = row.cloneNode(true);
      touchGhost.style.cssText = `position:fixed;z-index:9999;opacity:0.85;pointer-events:none;
        background:var(--surface2);border-radius:var(--radius-sm);padding:0.5rem;
        box-shadow:0 4px 20px rgba(0,0,0,0.4);width:${row.offsetWidth}px;`;
      document.body.appendChild(touchGhost);
      row.style.opacity = '0.3';
    }, { passive: true });

    row.addEventListener('touchmove', e => {
      if (!touchGhost) return;
      e.preventDefault();
      const t = e.touches[0];
      touchGhost.style.left = (t.clientX - touchGhost.offsetWidth / 2) + 'px';
      touchGhost.style.top  = (t.clientY - 30) + 'px';
      // Highlight the row/slot under finger
      container.querySelectorAll('.spg-pair-row,.spg-empty').forEach(el => {
        el.style.background = ''; el.style.borderColor = '';
      });
      const under = document.elementFromPoint(t.clientX, t.clientY);
      const targetRow  = under?.closest('.spg-pair-row');
      const targetSlot = under?.closest('.spg-empty');
      if (targetRow && targetRow !== touchSrcRow) {
        targetRow.style.background   = 'rgba(6,122,69,0.15)';
        targetRow.style.borderColor  = 'var(--gold-border)';
      }
      if (targetSlot) {
        targetSlot.style.background   = 'rgba(6,122,69,0.08)';
        targetSlot.style.borderColor  = 'var(--gold)';
      }
    }, { passive: false });

    row.addEventListener('touchend', e => {
      if (!touchGhost) return;
      document.body.removeChild(touchGhost); touchGhost = null;
      touchSrcRow && (touchSrcRow.style.opacity = '1');
      container.querySelectorAll('.spg-pair-row,.spg-empty').forEach(el => {
        el.style.background = ''; el.style.borderColor = '';
      });
      const t = e.changedTouches[0];
      const under      = document.elementFromPoint(t.clientX, t.clientY);
      const targetRow  = under?.closest('.spg-pair-row');
      const targetSlot = under?.closest('.spg-empty');
      if (targetRow) {
        const toUid = targetRow.dataset.uid;
        if (toUid !== touchDragUid) swapOrMove(touchDragUid, toUid);
      } else if (targetSlot) {
        movePairToGroup(touchDragUid, parseInt(targetSlot.dataset.group));
      }
    });
  });

  // Validate — all groups should have ≤ 2 pairs (no hard max now, swap always keeps counts constant)
  const btn = document.getElementById('btn-setup-groups-next');
  if (btn) { btn.disabled = false; btn.style.opacity = ''; }
}

document.getElementById('setup-groups-back')?.addEventListener('click', () => {
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);
  if (isPairs) showScreen('screen-setup-pairs');
  else showScreen('screen-setup-players');
});
document.getElementById('setup-abandon-3')?.addEventListener('click', () => {
  clearSetupState(); clearSetupDraft(); showHome();
});
document.getElementById('setup-abandon-pairs')?.addEventListener('click', () => {
  clearSetupState(); clearSetupDraft(); showHome();
});
document.getElementById('setup-abandon-review')?.addEventListener('click', () => {
  clearSetupState(); clearSetupDraft(); showHome();
});
document.getElementById('setup-pairs-back')?.addEventListener('click', () => showScreen('screen-setup-players'));

document.getElementById('btn-setup-groups-next')?.addEventListener('click', () => {
  buildSetupReview();
  showScreen('screen-setup-review');
});

document.getElementById('btn-setup-pairs-next')?.addEventListener('click', () => {
  const named      = setup.players.filter(p => p.name);
  const unassigned = named.filter(p => p.pairIndex == null || p.pairIndex === -1);
  if (unassigned.length > 0) {
    _tell(`${unassigned.map(p => p.name).join(', ')} still need${unassigned.length === 1 ? 's' : ''} to be assigned to a pair.`);
    return;
  }
  const incompletePairs = setup.pairs.filter(pair => pair.playerIndices.length < 2);
  if (incompletePairs.length > 0) {
    _tell(`${incompletePairs.map(p => `"${p.name}"`).join(', ')} need${incompletePairs.length === 1 ? 's' : ''} a second player.`);
    return;
  }
  // Skip the groups screen — go straight to review
  renderSetupGroupCards();
  buildSetupReview();
  showScreen('screen-setup-review');
});

// Returns the user's saved Course Handicap for the currently-selected
// course/tee, if their home club + tee matches one with a saved value.
function getMyCourseHandicapDefault() {
  try {
    const course = allCourses.find(c => c.id === setup.courseId);
    const tee    = course?.tees?.[setup.teeIdx];
    const saved  = currentProfile?.home_course_handicaps ?? {};
    if (tee && saved[tee.name] != null) {
      const val = saved[tee.name];
      // home_course_handicaps stores { course, playing } objects — extract the number
      if (typeof val === 'object' && val !== null) return val.course ?? null;
      return val; // legacy: raw number
    }
  } catch {}
  return null;
}


function openFriendPicker(playerIdx, customCallback = null, excludeAlreadyAdded = null) {
  fpCallback = customCallback ?? (({ name, hcp, profileId }) => {
    if (playerIdx < 0 || playerIdx >= setup.players.length) return;
    setup.players[playerIdx].name      = name;
    setup.players[playerIdx].hcpIndex  = hcp;
    setup.players[playerIdx].profileId = profileId;
    const nameEl = document.getElementById(`pname-${playerIdx}`);
    const hcpEl  = document.getElementById(`phcp-${playerIdx}`);
    if (nameEl) { nameEl.value = name; nameEl.dispatchEvent(new Event('input')); }
    if (hcpEl)  hcpEl.value  = hcp;
  });
  // excludeAlreadyAdded:
  //   null/undefined → default behaviour: exclude against setup.players UNLESS a
  //     custom callback was given (co-organiser picker etc. opt out by default)
  //   true            → exclude against setup.players explicitly
  //   Array           → exclude against this list of already-added profileIds directly
  //   false           → no exclusion
  let excludeIds = null;
  if (Array.isArray(excludeAlreadyAdded)) {
    excludeIds = new Set(excludeAlreadyAdded.filter(Boolean));
  } else if (excludeAlreadyAdded === true || (excludeAlreadyAdded === null && !customCallback)) {
    excludeIds = new Set(
      setup.players.filter((p, i) => i !== playerIdx && p.profileId).map(p => p.profileId)
    );
  }

  document.getElementById('fp-title').textContent = `Pick Player ${playerIdx + 1}`;
  hide('fp-confirm'); show('fp-chips');
  { const sw = document.getElementById('fp-search-wrap'); if (sw) sw.style.display = ''; const si = document.getElementById('fp-search'); if (si) si.value = ''; }
  const chips = document.getElementById('fp-chips');
  chips.innerHTML = '';

  const availableFriends = excludeIds
    ? allFriends.filter(f => !excludeIds.has(f.profileId))
    : allFriends;

  if (!availableFriends.length) {
    show('fp-empty');
    const emptyEl = document.getElementById('fp-empty');
    if (emptyEl) emptyEl.textContent = allFriends.length
      ? 'All your friends are already added to this game.'
      : 'No friends yet — add some from the Friends tab.';
    document.getElementById('modal-friend-picker').classList.add('open');
    return;
  }
  hide('fp-empty');
  availableFriends.forEach(f => {
    const chip = document.createElement('div');
    chip.className = 'friend-chip';
    chip.dataset.name = f.name ?? '';
    chip.innerHTML = `<span class="fc-dot"></span><span>${f.name}</span><span class="fc-hcp">${fmtHandicap(f.hcp)}</span>`;
    chip.addEventListener('click', () => {
      const noSurname3 = f.name && !f.name.trim().includes(' ');
      document.getElementById('fp-selected-name').textContent =
        `${f.name}${noSurname3 ? ' ⚠️' : ''} · HCP ${fmtHandicap(f.hcp)}`;
      document.getElementById('fp-hcp').value = f.hcp ?? '';
      show('fp-confirm'); hide('fp-chips');
      { const sw = document.getElementById('fp-search-wrap'); if (sw) sw.style.display = 'none'; }
      document.getElementById('fp-confirm-btn').onclick = () => {
        fpCallback({ name: f.name, hcp: parseFloat(document.getElementById('fp-hcp').value) || 0, profileId: f.profileId });
        document.getElementById('modal-friend-picker').classList.remove('open');
      };
    });
    chips.appendChild(chip);
  });
  document.getElementById('modal-friend-picker').classList.add('open');
}

document.getElementById('fp-close')    ?.addEventListener('click', () => document.getElementById('modal-friend-picker').classList.remove('open'));
document.getElementById('fp-back-btn') ?.addEventListener('click', () => { show('fp-chips'); hide('fp-confirm'); const sw = document.getElementById('fp-search-wrap'); if (sw) sw.style.display = ''; });
document.getElementById('setup-players-back')     ?.addEventListener('click', () => showScreen('screen-setup-course'));
document.getElementById('btn-setup-players-back') ?.addEventListener('click', () => showScreen('screen-setup-course'));
document.getElementById('setup-abandon-2')        ?.addEventListener('click', () => { clearSetupState(); clearSetupDraft(); showHome(); });

// (btn-setup-players-next wired in player list section above)

// ================================================================
// SETUP -- STEP 3: REVIEW
// ================================================================
function _reviewStatsHtml(p, h) {
  const tourn = p.tournamentPlayerId && p.tournAdjustedIndex != null;
  const l2 = tourn ? 'Temp Index' : 'Course HCP';
  const v2 = tourn ? fmtHandicap(p.tournAdjustedIndex) : h.playing;
  return `<div class="pp-stat">
      <div class="pp-stat-label">${tourn ? 'Player Index' : 'Index'}</div>
      <div class="pp-stat-value">${h.index}</div>
    </div>
    <div class="pp-stat pp-stat-right">
      <div class="pp-stat-label">${l2}</div>
      <div class="pp-stat-value">${v2}</div>
    </div>`;
}

function buildSetupReview() {
  _ensurePlayerCardStyles();
  console.log('[review] scoring:', setup.scoring, 'pairs:', setup.pairs?.length, 'pairs:', JSON.stringify(setup.pairs?.slice(0,2)));
  const course   = allCourses.find(c => c.id === setup.courseId);
  const tee      = course?.tees?.[setup.teeIdx];
  const { offset, count } = holeRange(setup.holes);
  const isPairs  = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);
  const isBest2  = setup.scoring === 'best2';
  const isTexas  = setup.scoring === 'texas';
  const isGroupScramble = setup.scoring === 'groupscramble';
  // Tournament players play off the course handicap of their ADJUSTED index for this round
  setup.players.forEach(p => {
    if (p.tournamentPlayerId && p.tournAdjustedIndex != null) {
      p.gameHandicap = Math.round(playerHcpValues({ ...p, hcpIndex: p.tournAdjustedIndex }).course);
    }
  });
  const named    = setup.players.filter(p => p.name);
  // Use gameHandicap (picker-adjusted) if set, otherwise fall back to hcpIndex
  const hcpArr   = named.map(p => p.gameHandicap ?? p.hcpIndex ?? 0);
  const hcpObj   = calcHandicaps(hcpArr, 100);

  // Formats where match handicap (scratch reduction) is meaningful
  const showScratch = ['match','betterball','csm','foursomes','greensomes','split6','skins','itc'].includes(setup.scoring);

  // Build per-player HCP summary: index, playing, match (scratch points)
  const hcpSummary = (p, hi) => {
    const hcp = hcpObj[hi] ?? { playingHandicap: 0, matchHandicap: 0 };
    const index   = fmtHandicap(p.hcpIndex ?? 0);
    const playing = hcp.playingHandicap ?? 0;
    const match   = hcp.matchHandicap   ?? 0;
    const scratchLabel = match === 0 ? 'Scratch' : `SI 1–${match}`;
    return { index, playing, match, scratchLabel };
  };

  // Renders the HCP detail line for a player row
  const hcpDetailHtml = (p, hi) => {
    const h = hcpSummary(p, hi);
    // data-adj-playing lets the async roster fetch patch this value with the
    // tournament-adjusted playing handicap once it arrives (hub tournaments only).
    const adjAttr = `data-adj-playing="${(p.name ?? '').trim().toLowerCase()}"`;
    return `
      <div style="display:grid;grid-template-columns:${showScratch ? '1fr 1fr 1fr' : '1fr 1fr'};
                  gap:0.15rem 0.6rem;text-align:right;font-size:0.8rem;font-weight:600;
                  color:var(--muted2);margin-top:0.15rem;">
        <span>Index <strong style="color:var(--white)">${h.index}</strong></span>
        <span>Playing <strong ${adjAttr} style="color:var(--white)">${h.playing}</strong></span>
        ${showScratch ? `<span>Shots <strong style="color:var(--gold)">${h.scratchLabel}</strong></span>` : ''}
      </div>`;
  };

  // Texas: compute team HCP per group for display
  const texasGroupHcps = isTexas ? (() => {
    const numGroups = Math.max(1, ...named.map(p => p.groupNumber ?? 1));
    const result = {};
    for (let g = 1; g <= numGroups; g++) {
      const gPlayers = named.filter(p => (p.groupNumber ?? 1) === g);
      result[g] = texasTeamHandicap(gPlayers.map(p => p.gameHandicap ?? p.hcpIndex ?? 0), setup.texasMode ?? 'average', 100);
    }
    return result;
  })() : {};

  // Group Scramble: compute single team HCP for the whole group
  const gsTeamHcp = isGroupScramble
    ? texasTeamHandicap(named.map(p => p.gameHandicap ?? p.hcpIndex ?? 0), setup.gsHcpMode ?? setup.texasMode ?? 'average', 100)
    : 0;

  // Scoring mode for team formats
  const isTeamFmt2    = ['foursomes','greensomes','texas'].includes(setup.scoring);
  const teamScoreMode2 = setup.scoring === 'texas'
    ? (setup.texasScoringFmt ?? 'stableford')
    : (setup.teamScoringMode ?? 'stableford');
  const teamScoreLabel2 = teamScoreMode2 === 'stroke' ? 'Strokeplay'
    : teamScoreMode2 === 'match' ? 'Match Play' : 'Stableford';

  const reviewDateStr = (() => {
    const d = setup.gameDate;
    if (!d) return '';
    try { return new Date(d).toLocaleDateString(undefined, { weekday:'short', day:'numeric', month:'short', year:'numeric' }); }
    catch { return d; }
  })();
  const reviewOrganiser = currentProfile
    ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
    : '';

  const ts = _tournState();
  const tournActive = ts.active && ts.code && ts.code !== '__error__';
  const roundOfY = tournActive
    ? `<div style="display:flex;justify-content:space-between;">
         <span style="color:var(--muted2);">Round</span>
         <span style="color:var(--gold);font-weight:800;">${ts.currentRound} of ${ts.rounds}</span>
       </div>` : '';

  // Build course/tee selector HTML for when no course is set (e.g. tournament join)
  const noCourseHtml = !course ? `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;">
      <span style="color:var(--muted2);">Course</span>
      <div class="course-pick" role="button" tabindex="0" aria-label="Choose a course"><select tabindex="-1" id="review-course-picker" style="font-size:0.9rem;padding:0.3rem 0.5rem;border-radius:6px;
        border:1px solid var(--border);background:var(--surface2);color:var(--text);">
        <option value="">— select course —</option>
        ${(allCourses ?? []).map(c => `<option value="${_esc(c.id)}">${_esc(c.name)}</option>`).join('')}
      </select></div>
    </div>` : '';

  let html = `
    <div style="display:grid;gap:0.5rem;font-size:1.05rem;font-weight:700;margin-bottom:1rem;">
      ${course ? `<div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Course</span><span style="text-align:right;max-width:60%;">${course.name}</span></div>` : noCourseHtml}
      ${tee    ? `<div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Tees</span><span>${teeTag(tee)}</span></div>` : ''}
      ${reviewDateStr ? `<div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Date</span><span>${reviewDateStr}</span></div>` : ''}
      ${reviewOrganiser ? `<div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Organiser</span><span>${reviewOrganiser}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Format</span><span>${fmtLabel(setup.scoring)}</span></div>
      ${roundOfY}
      ${isTeamFmt2 ? `
      <div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Scoring</span><span>${teamScoreLabel2}</span></div>
      ${isTexas ? `
      <div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">HCP Mode</span><span>${setup.texasMode === 'weighted' ? 'Weighted' : 'Average'}</span></div>
      ` : ''}
      ` : ''}
      ${isGroupScramble ? `
      <div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">HCP Mode</span><span>${(setup.gsHcpMode ?? setup.texasMode ?? 'average') === 'weighted' ? 'Weighted' : 'Average'}</span></div>
      ` : ''}
      <div style="display:flex;justify-content:space-between;"><span style="color:var(--muted2);">Holes</span><span>${count === 18 ? '18' : count === 9 && offset === 0 ? 'Front 9' : 'Back 9'}</span></div>
    </div>
    <div style="border-top:1px solid var(--border);padding-top:0.75rem;">`;

  if (isTexas && setup.texasScoringFmt === 'match' && setup.pairs?.length >= 2) {
    // 2v2 Scramble Match Play — show two teams from setup.pairs with combined HCP + shots difference
    const rawTeamHcps = setup.pairs.map(pair => {
      const [pi0, pi1] = pair.playerIndices;
      const p0 = setup.players[pi0], p1 = setup.players[pi1];
      // Same priority the game engine uses when it builds the match allowances
      const hcp0 = p0?.gameHandicap ?? p0?.courseHandicap ?? p0?.hcpIndex ?? 0;
      const hcp1 = p1?.gameHandicap ?? p1?.courseHandicap ?? p1?.hcpIndex ?? 0;
      return Math.round((hcp0 + hcp1) / 2); // foursomes-style average
    });
    const minTeamHcp  = Math.min(...rawTeamHcps);
    const shotsArr    = rawTeamHcps.map(h => h - minTeamHcp);
    setup.pairs.forEach((pair, ti) => {
      const [pi0, pi1] = pair.playerIndices;
      const p0 = setup.players[pi0], p1 = setup.players[pi1];
      const hi0 = named.indexOf(p0), hi1 = named.indexOf(p1);
      const teamHcp  = rawTeamHcps[ti];
      const shots    = shotsArr[ti];
      const shotsLbl = shots === 0 ? 'Scratch' : `+${shots} shots`;
      html += `<div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                            padding:0.65rem 0.85rem;margin-bottom:0.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.35rem;">
          <span style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;color:var(--gold);">
            ${TEXAS_HAT_SMALL} Team ${ti + 1}
          </span>
          <span style="font-size:0.9rem;font-weight:700;color:var(--muted2);">
            Team HCP ${teamHcp}
            <span style="color:${shots === 0 ? 'var(--muted2)' : 'var(--gold)'};margin-left:0.5rem;">${shotsLbl}</span>
          </span>
        </div>
        ${[p0, p1].map((p, si) => {
          const hi_tx = si === 0 ? hi0 : hi1;
          return `<div style="padding:0.25rem 0;border-bottom:0.5px solid rgba(255,255,255,0.04);">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.95rem;font-weight:700;">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="dot" style="background:${pHex(hi_tx % 8)};"></span>${_esc(p?.name ?? '')}
              </span>
            </div>
            ${hcpDetailHtml(p, hi_tx)}
          </div>`;
        }).join('')}
      </div>`;
    });
  } else if (isTexas) {
    // Multi-team scramble (3 or 4 players per team) — show groups with team HCP
    const numGroups = Math.max(1, ...named.map(p => p.groupNumber ?? 1));
    for (let g = 1; g <= numGroups; g++) {
      const gPlayers = named.filter(p => (p.groupNumber ?? 1) === g);
      const teamHcp  = texasGroupHcps[g] ?? 0;
      html += `<div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                            padding:0.65rem 0.85rem;margin-bottom:0.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.35rem;">
          <span style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;color:var(--gold);">
            ${TEXAS_HAT_SMALL} Team ${g}
          </span>
          <span style="font-size:0.9rem;font-weight:700;color:var(--muted2);">Team HCP ${teamHcp}</span>
        </div>
        ${gPlayers.map((p, si) => {
          const hi_tx = named.indexOf(p);
          return `<div style="padding:0.25rem 0;border-bottom:0.5px solid rgba(255,255,255,0.04);">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.95rem;font-weight:700;">
              <span style="display:flex;align-items:center;gap:6px;">
                <span class="dot" style="background:${pHex(hi_tx % 8)};"></span>${p.name}
              </span>
            </div>
            ${hcpDetailHtml(p, hi_tx)}
          </div>`;
        }).join('')}
      </div>`;
    }
  } else if (isPairs && setup.pairs?.length > 0) {
    const isSharedBall  = ['foursomes','greensomes'].includes(setup.scoring);
    const numGroups = Math.max(...setup.pairs.map(p => p.groupNumber ?? 1));

    // For shared ball formats: pre-calculate all team HCPs
    const reviewTeamMode = setup.teamScoringMode ?? 'stableford';
    const isMatchReview  = reviewTeamMode === 'match';
    let teamHcpMap = {}; // pairIdx -> shots value
    if (isSharedBall) {
      const rawMap = {};
      setup.pairs.forEach((pair, pairIdx) => {
        const [pi0, pi1] = pair.playerIndices;
        const p0 = setup.players[pi0], p1 = setup.players[pi1];
        const h0 = named.indexOf(p0), h1 = named.indexOf(p1);
        const hcp0 = hcpObj[h0]?.playingHandicap ?? 0;
        const hcp1 = hcpObj[h1]?.playingHandicap ?? 0;
        rawMap[pairIdx] = setup.scoring === 'greensomes'
          ? greensomesPairHandicap(hcp0, hcp1)
          : Math.round((hcp0 + hcp1) / 2);
      });
      if (isMatchReview) {
        // Match play: subtract lowest (lower team plays off scratch)
        const minTeamHcp = Math.min(...Object.values(rawMap));
        Object.keys(rawMap).forEach(k => { teamHcpMap[k] = rawMap[k] - minTeamHcp; });
      } else {
        // Stableford/Stroke: use raw team HCP directly
        teamHcpMap = { ...rawMap };
      }
    }
    for (let g = 1; g <= numGroups; g++) {
      const groupPairs = setup.pairs.filter(p => (p.groupNumber ?? 1) === g);
      if (numGroups > 1) {
        html += `<div style="font-size:0.8rem;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;
          color:var(--muted);margin:0.75rem 0 0.35rem;">Group ${g}</div>`;
      }
      groupPairs.forEach(pair => {
        const [pi0, pi1] = pair.playerIndices;
        const p0 = setup.players[pi0], p1 = setup.players[pi1];
        const h0 = named.indexOf(p0), h1 = named.indexOf(p1);
        const hcp0 = hcpObj[h0]?.playingHandicap ?? 0;
        const hcp1 = hcpObj[h1]?.playingHandicap ?? 0;

        // Shots label from teamHcpMap (already adjusted for match vs stableford/stroke)
        const pairIdx2   = setup.pairs.indexOf(pair);
        const teamShots  = isSharedBall ? (teamHcpMap[pairIdx2] ?? 0) : 0;
        const shotsLabel = teamShots === 0 ? 'Plays off Scratch' : `Shots SI 1–${teamShots}`;


        // Team header line: pair name + team HCP + shots
        html += `
          <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                      padding:0.65rem 0.85rem;margin-bottom:0.5rem;">
            <!-- Header row: pair name | shots -->
            <div style="display:flex;align-items:baseline;justify-content:space-between;
                        margin-bottom:0.5rem;flex-wrap:wrap;gap:0.25rem;">
              <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;
                          color:var(--gold);">${pair.name}</div>
              ${isSharedBall ? `
                <span style="font-size:0.9rem;font-weight:800;color:var(--gold);">
                  ${shotsLabel}
                </span>` : ''}
            </div>
            <!-- Player rows: name + playing HCP only -->
            ${[p0, p1].map((p, si) => {
              const pi  = si === 0 ? pi0 : pi1;
              const hi  = si === 0 ? h0  : h1;
              const plyHcp = hcpObj[hi]?.playingHandicap ?? 0;
              return `<div style="display:flex;align-items:center;justify-content:space-between;
                                  padding:0.25rem 0;border-bottom:0.5px solid rgba(255,255,255,0.06);">
                <div style="display:flex;align-items:center;gap:6px;font-size:0.95rem;font-weight:700;">
                  <span class="dot" style="background:${pHex(pi % 8)};"></span>${p?.name ?? '?'}
                </div>
                <div style="font-size:0.85rem;font-weight:700;color:var(--muted2);">
                  ${isSharedBall
                    ? `Playing <strong style="color:var(--white)">${plyHcp}</strong>`
                    : hcpSummary(p, hi).scratchLabel
                      ? `Playing <strong style="color:var(--white)">${plyHcp}</strong>
                         &nbsp;<span style="color:var(--gold);">Shots ${hcpSummary(p,hi).scratchLabel}</span>`
                      : ''
                  }
                </div>
              </div>`;
            }).join('')}
          </div>`;
      });
    }
  } else if (isGroupScramble) {
    // Group Scramble: all players shown as a single joined team
    const gsHcpMode = setup.gsHcpMode ?? setup.texasMode ?? 'average';
    html += `<div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                          padding:0.65rem 0.85rem;margin-bottom:0.5rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.35rem;">
        <span style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;color:var(--gold);">
          Group Scramble Team
        </span>
        <span style="font-size:0.9rem;font-weight:700;color:var(--muted2);">Team HCP ${gsTeamHcp}</span>
      </div>`;
    html += `<div class="pp-grid" style="margin-top:0.35rem;">`;
    named.forEach(p => {
      const hi  = named.indexOf(p);
      const pi  = setup.players.indexOf(p);
      const h   = hcpSummary(p, hi);
      html += `
        <div class="pp-card pp-paired">
          <div class="pp-name" style="font-size:13px;">${_esc(p.name)}</div>
          <div class="pp-bottom">
            ${_reviewStatsHtml(p, h)}
          </div>
        </div>`;
    });
    html += `</div></div>`;
  } else {
    const isTeamFmt   = ['best2'].includes(setup.scoring);
    const isSharedBall2 = ['foursomes','greensomes'].includes(setup.scoring);
    const numGroups = Math.max(1, ...named.map(p => p.groupNumber ?? 1));

    // For foursomes/greensomes with no pairs data, build pairs from player order
    if (isSharedBall2 && named.length >= 2) {
      const syntheticPairs = [];
      for (let i = 0; i + 1 < named.length; i += 2) {
        const p0 = named[i], p1 = named[i+1];
        const h0 = i, h1 = i+1;
        const hcp0 = hcpObj[h0]?.playingHandicap ?? 0;
        const hcp1 = hcpObj[h1]?.playingHandicap ?? 0;
        const rawTeamHcp = setup.scoring === 'greensomes'
          ? greensomesPairHandicap(hcp0, hcp1)
          : Math.round((hcp0 + hcp1) / 2);
        const pairName = `${p0.name.split(' ')[0]} & ${p1.name.split(' ')[0]}`;
        syntheticPairs.push({ p0, p1, h0, h1, hcp0, hcp1, rawTeamHcp, pairName, pi0: setup.players.indexOf(p0), pi1: setup.players.indexOf(p1) });
      }
      // Shots label: match = subtract lowest; stableford/stroke = raw team HCP
      const minSynHcp = isMatchReview ? Math.min(...syntheticPairs.map(p => p.rawTeamHcp)) : 0;
      syntheticPairs.forEach(pair => {
        const teamShots2  = isMatchReview ? pair.rawTeamHcp - minSynHcp : pair.rawTeamHcp;
        const shotsLabel2 = teamShots2 === 0 ? 'Plays off Scratch' : `Shots SI 1–${teamShots2}`;
        html += `
          <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                      padding:0.65rem 0.85rem;margin-bottom:0.5rem;">
            <div style="display:flex;align-items:baseline;justify-content:space-between;
                        margin-bottom:0.5rem;flex-wrap:wrap;gap:0.25rem;">
              <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;
                          color:var(--gold);">${pair.pairName}</div>
              <span style="font-size:0.9rem;font-weight:800;color:var(--gold);">${shotsLabel2}</span>
            </div>
            ${[[pair.p0, pair.h0, pair.pi0, pair.hcp0], [pair.p1, pair.h1, pair.pi1, pair.hcp1]].map(([p, hi, pi, plyHcp]) => `
              <div style="display:flex;align-items:center;justify-content:space-between;
                          padding:0.25rem 0;border-bottom:0.5px solid rgba(255,255,255,0.06);">
                <div style="display:flex;align-items:center;gap:6px;font-size:0.95rem;font-weight:700;">
                  <span class="dot" style="background:${pHex(pi % 8)};"></span>${p?.name ?? '?'}
                </div>
                <div style="font-size:0.85rem;font-weight:700;color:var(--muted2);">
                  Playing <strong style="color:var(--white)">${plyHcp}</strong>
                </div>
              </div>`).join('')}
          </div>`;
      });
    } else {
      for (let g = 1; g <= numGroups; g++) {
        const groupPlayers = named.filter(p => (p.groupNumber ?? 1) === g);
        if (numGroups > 1) {
          html += `<div style="font-size:0.8rem;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;
            color:var(--muted);margin:0.75rem 0 0.35rem;">${isTeamFmt ? `Team ${g}` : `Group ${g}`}</div>`;
        }
        html += `<div class="pp-grid" style="margin-bottom:0.35rem;">`;
        groupPlayers.forEach(p => {
          const hi  = named.indexOf(p);
          const pi  = setup.players.indexOf(p);
          const h   = hcpSummary(p, hi);
          html += `
            <div class="pp-card">
              <div class="pp-name" style="font-size:13px;">${_esc(p.name)}</div>
              <div class="pp-bottom">
                ${_reviewStatsHtml(p, h)}
              </div>
              ${showScratch && h.match > 0 ? `<div style="font-size:0.65rem;font-weight:700;color:var(--gold);margin-top:3px;text-align:right;">${h.scratchLabel}</div>` : ''}
            </div>`;
        });
        html += `</div>`;
      }
    }
  }

  html += '</div>';

  // ── Hub tournament: full-roster section placeholder ────────────
  // Detect hub tournament context: non-UUID tournamentId means hub code
  const _hubTournCode = (setup.tournamentId && !/^[0-9a-f-]{36}$/.test(setup.tournamentId))
    ? setup.tournamentId : null;
  if (_hubTournCode) {
    html += `
      <div id="review-full-roster" style="margin-top:1rem;">
        <div style="font-size:0.8rem;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;
          color:var(--muted);margin-bottom:0.5rem;">All Tournament Players</div>
        <div id="review-full-roster-body" style="color:var(--muted2);font-size:0.85rem;text-align:center;
          padding:0.5rem 0;">Loading roster…</div>
      </div>`;
  }

  document.getElementById('review-content').innerHTML = html;

  // ── Tee shot config card — shown for scramble formats once player count is known ──
  const teeShotsCard = document.getElementById('tee-shots-card');
  if (teeShotsCard) {
    const showTeeShots = isTexas || isGroupScramble;
    teeShotsCard.classList.toggle('hidden', !showTeeShots);
    if (showTeeShots) renderDrivesGrids();
  }

  // ── Hub tournament: async full-roster load ─────────────────────
  if (_hubTournCode) {
    (async () => {
      const bodyEl = document.getElementById('review-full-roster-body');
      if (!bodyEl) return;
      try {
        const data = await _tournWorkerFetch(`/roster/${_hubTournCode}`);
        const allPlayers = Array.isArray(data) ? data
          : Array.isArray(data?.players) ? data.players : [];
        if (!allPlayers.length) {
          bodyEl.textContent = 'No players found.';
          return;
        }

        // Build a lookup: normalised name → adjustedHcp from the roster
        const adjByName = {};
        for (const p of allPlayers) {
          if (p.name) adjByName[p.name.trim().toLowerCase()] = p.adjustedHcp ?? p.originalHcp ?? p.hcpIndex ?? 0;
        }

        // Patch the group-player "Playing" values using the roster's adjustedHcp.
        // Each group player card has a data-player-name attribute we stamp below
        // (handled in the group-player HTML generated above).
        // We update by finding elements with data-adj-playing attribute.
        // (group cards keep their own computed course handicap)

        // Names in the current group (this phone's scorers)
        const groupNames = new Set(setup.players.map(p => (p.name ?? '').trim().toLowerCase()).filter(Boolean));
        // Sort: group players first (starred), then others alphabetically
        const sorted = [...allPlayers].sort((a, b) => {
          const aIn = groupNames.has((a.name ?? '').trim().toLowerCase());
          const bIn = groupNames.has((b.name ?? '').trim().toLowerCase());
          if (aIn !== bIn) return aIn ? -1 : 1;
          return (a.name ?? '').localeCompare(b.name ?? '');
        });
        bodyEl.innerHTML = sorted.map(p => {
          const nm     = p.name ?? '?';
          const inGrp  = groupNames.has(nm.trim().toLowerCase());
          const idx    = p.hcpIndex ?? p.originalHcp ?? 0;
          const origIdx = p.originalHcp ?? idx;
          const adjIdx  = p.adjustedHcp ?? origIdx;
          const sp      = setup.players.find(q => (q.name ?? '').trim().toLowerCase() === nm.trim().toLowerCase()) ?? {};
          const playRnd = Math.round(playerHcpValues({ ...sp, hcpIndex: adjIdx  }).course);
          const adjDiff = Math.round((adjIdx - origIdx) * 10) / 10;
          const adjTxt  = adjDiff === 0 ? '0.0' : (adjDiff > 0 ? '+' : '−') + Math.abs(adjDiff).toFixed(1);
          const adjCol  = adjDiff < 0 ? '#2e9e5b' : adjDiff > 0 ? '#d64545' : 'var(--muted2)';
          return `<div style="display:grid;grid-template-columns:1fr 2.7rem 2.9rem 2.7rem 3.2rem;gap:0 .3rem;align-items:center;
                    padding:0.45rem 0;border-bottom:1px solid rgba(255,255,255,0.04);">
            <div style="display:flex;align-items:center;gap:6px;font-size:0.9rem;font-weight:${inGrp ? '800' : '600'};
              color:${inGrp ? 'var(--white)' : 'var(--muted2)'};min-width:0;">
              ${inGrp ? '<span style="color:var(--gold);">★</span>' : '<span style="display:inline-block;width:1em;"></span>'}
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${_esc(nm)}</span>
            </div>
            <div style="text-align:right;font-weight:700;color:var(--white);">${fmtHandicap(origIdx)}</div>
            <div style="text-align:right;font-weight:800;color:${adjCol};">${adjTxt}</div>
            <div style="text-align:right;font-weight:700;color:var(--white);">${fmtHandicap(adjIdx)}</div>
            <div style="text-align:right;font-weight:800;color:var(--gold);">${playRnd}</div>
          </div>`;
        }).join('');
        const hdrS = 'line-height:1.2;font-size:0.56rem;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:var(--muted);text-align:right;';
        const anyAdj = allPlayers.some(p => (p.adjustedHcp ?? p.originalHcp) !== (p.originalHcp ?? p.adjustedHcp));
        bodyEl.innerHTML = `<div style="display:grid;grid-template-columns:1fr 2.7rem 2.9rem 2.7rem 3.2rem;gap:0 .3rem;padding-bottom:.3rem;border-bottom:2px solid var(--border2);">
            <div></div><div style="${hdrS}">Player<br>Index</div><div style="${hdrS}">Cut<br>Adjust</div><div style="${hdrS}">Temp<br>Index</div><div style="${hdrS}">Round ${setup.tournRoundNumber ?? ''}<br>Playing</div></div>`
          + bodyEl.innerHTML
          + (!anyAdj && (setup.tournRoundNumber ?? 1) > 1 ? `<div style="font-size:.75rem;color:var(--muted);margin-top:.5rem;">No adjustments yet — the previous round may not have been finalised by the organiser.</div>` : '');
      } catch (err) {
        const bodyEl2 = document.getElementById('review-full-roster-body');
        if (bodyEl2) bodyEl2.textContent = 'Could not load roster.';
        console.warn('[review] roster fetch failed:', err);
      }
    })();
  }

  // Wire up team name inputs — store onto setup.players / setup.pairs as user types
  document.querySelectorAll('.review-team-name').forEach(inp => {
    inp.addEventListener('input', () => {
      const pairIdx = parseInt(inp.dataset.pair);
      if (setup.pairs[pairIdx]) setup.pairs[pairIdx].teamName = inp.value.trim();
    });
  });
  document.querySelectorAll('.review-group-team-name').forEach(inp => {
    inp.addEventListener('input', () => {
      const g = parseInt(inp.dataset.group);
      named.filter(p => (p.groupNumber ?? 1) === g).forEach(p => { p.teamName = inp.value.trim(); });
    });
  });

  refreshTournamentUI();
}

function reviewBackScreen() {
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);
  if (isPairs) return 'screen-setup-pairs';
  return 'screen-setup-players';
}
document.getElementById('setup-review-back') ?.addEventListener('click', () => showScreen(reviewBackScreen()));
document.getElementById('btn-review-back')   ?.addEventListener('click', () => showScreen(reviewBackScreen()));
document.getElementById('btn-tee-off')       ?.addEventListener('click', () => teeOff());
document.getElementById('review-weather')    ?.addEventListener('input', function() { setup.weather = this.value; });

// plan: from the new setup (js/setup.js). Without one, the older screens' choices are used.
async function teeOff(plan = null) {
  // ── Hub tournament: stash context then fall straight through to the
  //    normal game-start path below. Hub tournament codes are non-UUID strings.
  if (plan) {
    // A new casual round: nothing may carry over from an earlier tournament or shared code
    ['tournamentId', 'tournRoundNumber', '_hubTournamentCode', '_hubTournRound'].forEach(k => { setup[k] = null; });
    try { localStorage.removeItem('lb-game-code'); } catch {}
  }
  if (setup.tournamentId && !/^[0-9a-f-]{36}$/.test(setup.tournamentId)) {
    setup._hubTournamentCode = setup.tournamentId;
    setup._hubTournRound     = setup.tournRoundNumber ?? 1;
    setup.tournamentId       = null;
    setup.tournRoundNumber   = null;
    // fall through to normal game-start code ↓
  }

  // ── Legacy UUID tournament mode ──────────────────────────────────
  if (setup.tournamentId) {
    const btn = document.getElementById('btn-tee-off');
    try {
      const course = allCourses.find(c => c.id === setup.courseId);
      const tee    = course?.tees?.[setup.teeIdx];
      if (!course || !tee) { _tell('Please select a course and tee.'); return; }

      if (!activeTournPlayers?.length) {
        activeTournPlayers = await tournamentPlayersLoad(setup.tournamentId).catch(() => []);
      }

      const namedPlayers = setup.players.filter(p => p.name);
      const maxGroup     = Math.max(1, ...namedPlayers.map(p => p.groupNumber ?? 1));
      const isPairsFmt   = ['betterball','csm','foursomes','greensomes'].includes(setup.scoring);

      const localTournGroups = Array.from({ length: maxGroup }, (_, g) => {
        const groupNum = g + 1;
        let teamName = null;
        if (isPairsFmt && setup.pairs?.length) {
          const pair = setup.pairs.find(pr => (pr.groupNumber ?? 1) === groupNum);
          teamName = pair?.teamName ?? pair?.name ?? null;
        } else {
          const gp = namedPlayers.find(p => (p.groupNumber ?? 1) === groupNum);
          teamName = gp?.teamName ?? null;
        }
        return {
          groupNumber: groupNum,
          teamName,
          players: namedPlayers
            .filter(p => (p.groupNumber ?? 1) === groupNum)
            .map(p => {
              const tp = activeTournPlayers.find(tp =>
                (p.tournamentPlayerId && tp.id === p.tournamentPlayerId) ||
                (p.profileId && tp.profile_id === p.profileId) ||
                tp.name === p.name
              );
              return tp?.id ?? null;
            })
            .filter(Boolean),
        };
      });

      if (!localTournGroups.some(g => g.players.length > 0)) {
        _tell('Could not match players to tournament roster. Please go back and check the player list.');
        return;
      }

      // Save group state for next round
      localStorage.setItem(`lb-tround-${setup.tournamentId}`, JSON.stringify({
        courseId: setup.courseId, teeName: tee.name,
        date: new Date().toISOString().split('T')[0],
        numGroups: maxGroup, groups: localTournGroups,
      }));

      // Legacy path complete — legacy _teeOffRound is no longer available;
      // fall through to normal game-start below for now.
      // TODO: restore legacy tournament round-start via API call if needed.
    } catch (err) {
      console.error('[teeOff] tournament branch failed:', err);
      _tell('Could not start the round: ' + (err.message || 'Unknown error. Please try again.'));
      if (btn) { btn.disabled = false; btn.textContent = 'TEE OFF →'; }
      return;
    }
    // fall through to normal game-start code ↓
  }

  // Pick up inline course selector from review screen if no course set
  const reviewCoursePicker = document.getElementById('review-course-picker');
  if (!plan && reviewCoursePicker?.value) setup.courseId = reviewCoursePicker.value;

  // A tournament round is scored from the card saved with the tournament, the same on every phone
  const course = plan?.tournament?.course ?? allCourses.find(c => c.id === setup.courseId);
  if (!course) {
    _tell('Please select a course before teeing off.');
    return;
  }
  if (!course.tees?.[setup.teeIdx ?? 0]) setup.teeIdx = 0;
  const tee = course.tees?.[setup.teeIdx ?? 0];
  if (!tee) {
    _tell('No tee data found for this course. Please go back and select a course.');
    return;
  }
  const { offset, count } = holeRange(setup.holes);
  const shift    = plan?.tournament?.shift ?? 0;   // a group can start on any hole
  const siSlice  = fromHole(tee.si.slice(offset, offset + count), shift);
  const parSlice = fromHole(tee.par.slice(offset, offset + count), shift);
  const fmt      = setup.scoring;
  const isPairs  = ['betterball','csm','foursomes','greensomes'].includes(fmt)
    || (fmt === 'texas' && (setup.texasScoringFmt ?? 'stableford') === 'match');

  // Derive numPlayers and numGroups from actual setup data
  const namedPlayers = setup.players.filter(p => p.name);
  setup.numPlayers   = namedPlayers.length;
  if (isPairs && setup.pairs?.length > 0) {
    // Each group has 2 pairs = 4 players; groups determined by pair.groupNumber
    setup.numGroups = Math.max(...setup.pairs.map(p => p.groupNumber ?? 1));
  } else {
    setup.numGroups = Math.max(...namedPlayers.map(p => p.groupNumber ?? 1));
  }

  // Remember last used tee for this course
  if (!plan?.tournament) { try { localStorage.setItem(`lb-last-tee-${setup.courseId}`, tee.name); } catch {} }
  _played(plan?.tournament ? { course: allCourses.find(c => c.id === course.id || (course.sharedId && c.sharedId === course.sharedId))?.id } : { course: setup.courseId, game: setup.flow?.game, size: setup.flow?.size });

  // Use gameHandicap (set by HCP picker) if available, then Course HCP, then Index
  const hcpArr = setup.players.map(p =>
    p.gameHandicap != null ? p.gameHandicap
    : p.courseHandicap != null ? p.courseHandicap
    : p.hcpIndex ?? 0
  );
  const hcpObj = calcHandicaps(hcpArr, 100);

  // For foursomes/greensomes override pair handicaps using official rules
  // We still store individual handicaps but the processHole function handles the pair calculation
  const playingHcps = hcpObj.map(h => h.playingHandicap);
  const matchHcps   = hcpObj.map(h => h.matchHandicap);

  const playersPerGroup = Math.ceil(setup.numPlayers / setup.numGroups);

  // Build one game state per group
  const groupStates = [];
  for (let g = 0; g < setup.numGroups; g++) {
    const groupNum = g + 1;
    let groupPlayers;

    if (isPairs && setup.pairs?.length > 0) {
      // For pair formats: order players so Pair A = [0,1], Pair B = [2,3]
      const groupPairs = setup.pairs.filter(p => (p.groupNumber ?? 1) === groupNum);
      groupPlayers = groupPairs.flatMap(pair =>
        pair.playerIndices.map(pi => setup.players[pi]).filter(Boolean)
      );
    } else if (setup.players.some(p => p.groupNumber > 1)) {
      groupPlayers = setup.players.filter(p => (p.groupNumber ?? 1) === groupNum);
    } else {
      groupPlayers = setup.players.slice(g * playersPerGroup, Math.min((g + 1) * playersPerGroup, setup.numPlayers));
    }

    const gNames  = groupPlayers.map((p, j) => p.name || `Player ${j + 1}`);
    const gHcpArr = groupPlayers.map(p =>
      p.gameHandicap != null ? p.gameHandicap
      : p.courseHandicap != null ? p.courseHandicap
      : p.hcpIndex ?? 0
    );
    const gHcpObj = calcHandicaps(gHcpArr, 100);
    // For foursomes/greensomes: pass playing HCPs so engine computes raw pair HCPs
    const isFoursomeFmt = ['foursomes','greensomes'].includes(fmt);
    const gMatchHcps    = isFoursomeFmt
      ? gHcpObj.map(h => h.playingHandicap)
      : gHcpObj.map(h => h.matchHandicap);


    let gs = buildInitialState({
      format:          fmt,
      names:           gNames,
      handicapIndexes: gHcpArr,
      playingHandicaps: gHcpObj.map(h => h.playingHandicap),
      matchHandicaps:   gMatchHcps,
      allowancePct:    100,
      si:              siSlice,
      par:             parSlice,
      numHoles:        count,
      holeOffset:      offset,
      courseName:      course.name,
      teeName:         tee.name,
      groupNumber:     g + 1,
      totalGroups:     setup.numGroups,
      longestDriveHoles: [],
      nearestPinHoles:   [],
      teamScoringMode:   setup.teamScoringMode ?? 'match',
      texasScoringFmt:   setup.texasScoringFmt ?? 'stableford',
      ...plan?.options, ...plan?.state,
    });

    // handicapIndexes above holds each player's game handicap; keep the true WHS index too
    gs.playerIndexes = groupPlayers.map(p => p.hcpIndex ?? null);
    gs.tournAdjIndexes = groupPlayers.map(p => p.tournAdjustedIndex ?? null);
    gs.tournRoundNumber = setup.tournRoundNumber ?? setup._hubTournRound ?? null;
    // The card this round is played on, kept with it: later corrections to the course never change it
    gs.courseCard = cardOf(course, [...new Set([tee, ...groupPlayers.map(p => (p.teeIdx != null && p.teeCourseId === setup.courseId ? course.tees[p.teeIdx] : null)).filter(Boolean)])]);

    if (['foursomes','greensomes'].includes(fmt)) {
      gs.teamScoringMode = setup.teamScoringMode ?? 'match';
      const grpPairs = (setup.pairs ?? []).filter(p => (p.groupNumber ?? 1) === g + 1);
      if (grpPairs.length > 0) gs.pairName = grpPairs[0].name;
    }
    // Texas / tournament Scramble: compute and store team handicap and options
    if (fmt === 'texas' || fmt === 'scramble') {
      gs.texasMode       = setup.texasMode ?? 'average';
      gs.texasScoringFmt = setup.texasScoringFmt ?? 'stableford';
      gs.teamName        = `Team ${g + 1}`;

      // Driver quota + team size apply to all texas variants (match and stableford)
      gs.driverUsage      = { par3: [], par4: [], par5: [] };
      gs.texasDrivesTotal = setup.texasDrivesTotal ?? null;
      gs.texasDrivesPar3  = setup.texasDrivesPar3  ?? null;
      gs.texasTeamSize    = setup.texasTeamSize ?? 2;

      if (setup.texasScoringFmt === 'match') {
        // Texas matchplay: compute pair match handicaps like foursomes
        // Team A = players 0,1; Team B = players 2,3
        const rawA = Math.round((gHcpArr[0] + gHcpArr[1]) * 0.5);
        const rawB = Math.round((gHcpArr[2] + gHcpArr[3]) * 0.5);
        const minH = Math.min(rawA, rawB);
        gs.matchHandicaps = [rawA - minH, rawB - minH];
        gs.matchScore     = 0;
      } else {
        gs.teamHcp    = texasTeamHandicap(gHcpArr, setup.texasMode ?? 'average', 100);
        gs.grossTotal = 0;
        gs.texasPts   = 0;
      }
    }

    if (fmt === 'groupscramble') {
      gs.gsHcpMode        = setup.gsHcpMode ?? 'average';
      gs.teamName         = setup.groupName ?? `Group ${g + 1}`;
      gs.teamHcp          = texasTeamHandicap(gHcpArr, setup.gsHcpMode ?? 'average', 100);
      gs.grossTotal       = 0;
      gs.gsPts            = 0;
      gs.driverUsage      = { par3: [], par4: [], par5: [] };
      gs.texasDrivesTotal = setup.texasDrivesTotal ?? null;
      gs.texasDrivesPar3  = setup.texasDrivesPar3  ?? null;
      gs.texasTeamSize    = gHcpArr.length; // whole group plays together
    }

    // What Review showed is what is scored
    if (plan) {
      Object.assign(gs, plan.state, { casual: true, hcpBasis: setup.flow.basis });
      if (fmt === 'texas') delete gs.teamName;
      if (plan.pairs) delete gs.teamHcp;
    }
    if (plan?.tournament) {
      const T = plan.tournament;
      Object.assign(gs, { tourn: T.tourn, longestDriveHoles: T.tourn.settings.ld, nearestPinHoles: T.tourn.settings.ntp, ...(shift ? { holeShift: shift } : {}) });
      if (T.state) gs = _replayCard(gs, T.state, T.tourn.ids);
    }
    groupStates.push(gs);
  }

  // Active state is always group 0 (the scorer's group)
  gameState = groupStates[0];
  gameState.allGroupStates = groupStates;

  // Carry tournament code into gameState so end-round screen can show push/live buttons
  try {
    const ts = _tournState();
    if (!plan && ts.active && ts.code && ts.code !== '__error__') {
      gameState.gameCode = ts.code;
      localStorage.setItem('lb-game-code', ts.code);
    }
  } catch {}

  // Carry hub tournament context into gameState for end-round handling
  if (setup._hubTournamentCode) {
    gameState._hubTournamentCode = setup._hubTournamentCode;
    gameState._hubTournRound     = setup._hubTournRound ?? 1;
    // Also use the hub code as the game code for score pushing
    if (!gameState.gameCode) {
      gameState.gameCode = setup._hubTournamentCode;
      try { localStorage.setItem('lb-game-code', setup._hubTournamentCode); } catch {}
    }
  }

  // Store profileIds per group. scorerProfileId starts as '__unclaimed__' —
  // first person to tap Score in the invite banner claims it.
  for (let g = 0; g < setup.numGroups; g++) {
    const groupNum     = g + 1;
    const groupPlayers = setup.players.filter(p => p.groupNumber === groupNum);
    groupStates[g].playerProfileIds = groupPlayers
      .map(p => p.profileId ?? null)
      .filter(id => id !== null);
    groupStates[g].playerIsGuest = groupPlayers.map(p => p.isGuest ?? false);
    groupStates[g].scorerProfileId = '__unclaimed__';
    groupStates[g].groupNumber     = groupNum;
    groupStates[g].organiserId     = currentUser.id;
  }

  gameState.organiserId      = currentUser.id;
  // Organiser is scorer for group 1 (their own group)
  gameState.scorerProfileId  = currentUser.id;
  gameState.playerProfileIds = setup.players
    .filter(p => p.groupNumber === 1)
    .map(p => p.profileId ?? null)
    .filter(Boolean);
  gameState.playerIsGuest = setup.players.filter(p => p.groupNumber === 1).map(p => p.isGuest ?? false);

  const btn = document.getElementById('btn-tee-off');
  btn.disabled = true; btn.textContent = 'Starting…';
  let newId = null, saved = false;
  try {
    const { allGroupStates, ...stateToSave } = gameState;
    // Include group states so resumeRound can identify each user's group
    if (allGroupStates?.length > 1) {
      stateToSave.allGroupStates = allGroupStates.map(gs => {
        const { allGroupStates: _, ...stripped } = gs;
        return stripped;
      });
    }
    newId = await roundCreate({
      organiserId:  currentUser.id,
      courseName:   course.name,
      teeName:      tee.name,
      gameFormat:   fmt,
      scoringMethod: setup.scoring,
      hcpAllowance: plan?.options.allowancePct ?? 100,
      gameDate:     setup.gameDate ?? new Date().toISOString().slice(0, 10),
      si:           siSlice,
      par:          parSlice,
      numHoles:     count,
      holeOffset:   offset,
      numGroups:    setup.numGroups,
      playerNames:  setup.players.map(p => p.name || 'Player'),
      weather:      setup.weather ?? null,
      gameState:    stateToSave,
    });
    await roundPlayersSave(newId, setup.players.map((p, i) => ({
      profileId:       p.isGuest ? null : (p.profileId ?? null),
      name:            p.name || `Player ${i+1}`,
      handicapIndex:   p.hcpIndex || 0,
      playingHandicap: plan?.state.playingHandicaps[i] ?? hcpObj[i].playingHandicap,
      groupNumber:     p.groupNumber,
      isScorer:        p.isScorer ?? false,
      mobile:          p.mobile ?? null,
      isGuest:         p.isGuest ?? false,
    })));
    saved = true;
    roundId = newId;
    subscribeToRound(roundId);

    const myName = currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : 'Your organiser';

    if (setup.numGroups > 1) {
      // Multi-group: auto-send invites to all players with a profile in other groups.
      // Use each player's actual groupNumber (set on the groups screen) rather than
      // recalculating even slices — group sizes aren't always equal (e.g. Best 2).
      const myGroupNum = setup.players.find(p => p.profileId === currentUser.id)?.groupNumber ?? 1;
      const otherGroupPlayers = setup.players.filter(p =>
        p.profileId && p.profileId !== currentUser.id && (p.groupNumber ?? 1) !== myGroupNum
      );
      for (const p of otherGroupPlayers) {
        try {
          await smsInviteCreate({
            roundId, inviterId: currentUser.id, name: myName,
            mobile: null, recipientProfileId: p.profileId,
            tournamentRoundId: null, groupNumber: p.groupNumber ?? 1,
          });
          // Push notification — fire and forget
          sendPushToUser(p.profileId, {
            title: 'Game Invite',
            body:  `${myName} invited you to play`,
            tag:   `invite-${roundId}`,
            data:  { url: '/' },
          }).catch(() => {});
        } catch (e) { console.error('[invite] multi-group invite failed for', p.name, e); }
      }
    } else {
      // Single group: notify all players who have the app (profileId set) except the organiser
      const playersToNotify = setup.players.filter(
        p => p.profileId && p.profileId !== currentUser.id
      );
      for (const p of playersToNotify) {
        try {
          await smsInviteCreate({
            roundId, inviterId: currentUser.id, name: myName,
            mobile: null, recipientProfileId: p.profileId,
            tournamentRoundId: null, groupNumber: 1,
          });
          // Push notification — fire and forget
          sendPushToUser(p.profileId, {
            title: 'Game Invite',
            body:  `${myName} invited you to play`,
            tag:   `invite-${roundId}`,
            data:  { url: '/' },
          }).catch(() => {});
        } catch (e) { console.error('[invite] notify failed for', p.name, e); }
      }
    }

    enterGameScreen();
    return roundId;
  } catch (err) {
    // Half saved: don't leave an extra round behind when they try again
    if (newId && !saved) roundDelete(newId).catch(() => {});
    if (plan?.tournament) throw err;   // shown on the tournament's own page
    _tell('Could not start round: ' + (err.message ?? err));
  } finally {
    btn.disabled = false; btn.textContent = 'TEE OFF →';
  }
}

// ================================================================
// RECOVERY — Stage 2
// ================================================================

// Merge all recoverable rounds from every source into one deduplicated list.
// Sources consulted independently:
//   A. rounds store (active + paused)          — via roundsLoadActive()
//   B. active_rounds IDB                        — via idbGetDirty()
//   C. lb-active-round localStorage pointer     — cross-checked against A & B
//
// Each returned item has the shape the rest of the UI expects:
//   { id, status, game_state, course_name?, tee_name?, _source }
//
// Malformed records are skipped without hiding valid ones.
// A round in active_rounds that has no rounds-store record is surfaced
// as a recoverable item with status='active' and _source='idb-only'.
async function _collectRecoverableRounds(userId) {
  // ── Source A: rounds store ──────────────────────────────────────
  let fromRoundsStore = [];
  try {
    fromRoundsStore = await roundsLoadActive(userId);
    if (!Array.isArray(fromRoundsStore)) fromRoundsStore = [];
  } catch (e) {
    console.warn('[recovery] roundsLoadActive failed:', e);
  }

  // ── Source B: active_rounds IDB ────────────────────────────────
  let fromIdb = [];
  try {
    const dirty = await idbGetDirty();
    fromIdb = (dirty ?? []).filter(rec => rec?.roundId && rec?.state);
  } catch (e) {
    console.warn('[recovery] idbGetDirty failed:', e);
  }

  // ── Source C: localStorage pointer ────────────────────────────
  let storedRoundId = null;
  try { storedRoundId = localStorage.getItem('lb-active-round'); } catch {}

  // ── Merge ───────────────────────────────────────────────────────
  // Build a map keyed by roundId; prefer rounds-store records as the base,
  // augmented with active_rounds state when IDB is newer (more holes OR
  // same holes but higher savedAt — captures edits to earlier holes).
  const map = new Map();

  for (const r of fromRoundsStore) {
    if (!r?.id) continue;
    try {
      map.set(r.id, { ...r, _source: 'rounds' });
    } catch {}
  }

  for (const rec of fromIdb) {
    const id = rec.roundId;
    const existing = map.get(id);
    if (!existing) {
      // Orphan: exists in active_rounds but not in rounds store
      map.set(id, {
        id,
        status:     'active',
        game_state: rec.state,
        course_name: rec.state?.courseName ?? null,
        tee_name:    rec.state?.teeName ?? null,
        _source:     'idb-only',
        _savedAt:    rec.savedAt ?? 0,
      });
    } else {
      // Both sources have the round — pick the more up-to-date game_state
      const idbHoles    = rec.state?.log?.length ?? 0;
      const storeHoles  = existing.game_state?.log?.length ?? 0;
      const idbSavedAt  = rec.savedAt ?? 0;
      // Use IDB state if it has strictly more holes, OR same holes but
      // was saved more recently (edit to an earlier hole without advancing log)
      if (idbHoles > storeHoles ||
          (idbHoles === storeHoles && idbSavedAt > (existing._savedAt ?? 0))) {
        map.set(id, { ...existing, game_state: rec.state, _source: 'idb-wins', _savedAt: idbSavedAt });
      }
    }
  }

  // ── Honour localStorage pointer ────────────────────────────────
  // If the pointer references a round not yet in the map, try to load it
  // from the rounds store (it may be paused/active but not returned above
  // because roundsLoadActive is user-scoped in MULTI_USER mode).
  if (storedRoundId && !map.has(storedRoundId)) {
    try {
      const stored = await roundLoadById(storedRoundId);
      if (stored?.id && ['active','paused'].includes(stored.status)) {
        map.set(stored.id, { ...stored, _source: 'localStorage-ptr' });
      } else if (!stored) {
        // localStorage pointer is stale — clean it up
        try { localStorage.removeItem('lb-active-round'); } catch {}
      }
    } catch (e) {
      // rounds store unavailable; try localStorage cache as last resort
      try {
        const cached = JSON.parse(localStorage.getItem('lb-game-state-cache') ?? 'null');
        if (cached?.roundId === storedRoundId && cached?.state) {
          map.set(storedRoundId, {
            id:         storedRoundId,
            status:     'active',
            game_state: cached.state,
            course_name: cached.state?.courseName ?? null,
            _source:    'ls-cache',
          });
        }
      } catch {}
    }
  }

  // ── Return sorted list ────────────────────────────────────────
  // Pointer round first, then by most-recently-updated
  const list = [...map.values()];
  list.sort((a, b) => {
    if (a.id === storedRoundId) return -1;
    if (b.id === storedRoundId) return 1;
    return (b._savedAt ?? 0) - (a._savedAt ?? 0);
  });
  return list;
}

// ================================================================
// RESUME
// ================================================================
async function resumeRound(id) {
  try {
    let round    = null;
    let fromIdb  = false;

    // 1. Check IndexedDB first — instant, works offline
    try {
      const local = await idbLoad(id);
      if (local?.state) {
        round   = { id, status: 'active', game_state: local.state };
        fromIdb = true;
        console.log('[idb] loaded round from IndexedDB', id);
      }
    } catch (idbErr) {
      console.warn('[idb] load failed, falling back to Supabase', idbErr);
    }

    // 2. Try rounds store (local.js) — compare carefully with IDB state
    // Use whichever source has MORE holes played OR the same holes with a
    // more recent savedAt (to preserve edits to earlier holes, not just new holes).
    try {
      const remote = await roundLoadById(id);
      if (remote?.game_state) {
        const remoteHoles = remote.game_state?.log?.length ?? 0;
        const localHoles  = round?.game_state?.log?.length ?? 0;
        const idbSavedAt  = (await idbLoad(id))?.savedAt ?? 0;
        // Prefer rounds store if: no IDB state, more holes, or same holes
        // but rounds store was saved after IDB (rounds store is the write-through)
        // Prefer IDB if it has more holes OR same holes + newer savedAt
        if (!fromIdb) {
          round   = remote;
        } else if (remoteHoles > localHoles) {
          round   = remote;
          fromIdb = false;
        } else if (remoteHoles === localHoles && idbSavedAt === 0) {
          // IDB has nothing; use rounds store
          round   = remote;
          fromIdb = false;
        }
        // else: IDB has same or more holes and was saved more recently — keep IDB state
      }
    } catch (roundsErr) {
      console.warn('resumeRound: rounds store read failed, using active_rounds state', roundsErr);
    }

    // 3. Fall back to old localStorage cache if IDB and Supabase both failed
    if (!round) {
      try {
        const cached = JSON.parse(localStorage.getItem('lb-game-state-cache') ?? 'null');
        if (cached?.roundId === id && cached?.state) {
          round = { id, status: 'active', game_state: cached.state };
        }
      } catch {}
    }

    if (!round) return;

    // Offline banner removed — app is local-only (IndexedDB), no sync needed
    roundId = id;
    let gs = round.game_state;
    if (gs?.allGroupStates) {
      gs.allGroupStates.forEach((s, i) => {
      });
    }

    if (gs?.allGroupStates?.length > 1 && currentUser) {
      const myGroup = gs.allGroupStates.find(s =>
        s.playerProfileIds?.some(pid => pid && pid === currentUser.id)
      );
      if (myGroup) {
        gs = { ...myGroup, allGroupStates: gs.allGroupStates };
      }
    }
    gameState = gs;

    // Recompute matchScore from log entries to correct any stored corruption
    if (['betterball','csm','foursomes','greensomes','match'].includes(gs?.format) && gs?.log?.length > 0) {
      const recomputed = gs.log.reduce((acc, entry) => acc + (entry.result ?? 0), 0);
      if (recomputed !== gs.matchScore) {
        console.warn(`resumeRound: correcting matchScore from ${gs.matchScore} to ${recomputed}`);
        gameState.matchScore = recomputed;
      }
    }

    // If this round was paused (saved via Abandon & Save Progress), mark it
    // active again now that someone's actually resumed play.
    if (round.status === 'paused') {
      await roundReactivate(id).catch(err => console.error('resumeRound: failed to reactivate', err));
    }

    // If this is a tournament round, reload tournament globals so
    // saveTournamentScores has activeTournPlayers when the round ends.
    if (gameState?.tournamentId) {
      try {
        const tId = gameState.tournamentId;
        activeTournament     = null;
        activeTournPlayers   = await tournamentPlayersLoad(tId);
        activeTournRounds    = await tournamentRoundsLoad(tId);
        activeTournAllScores = await tournamentAllScoresLoad(tId);
        activeTournRound     = activeTournRounds.find(r => r.id === gameState.tournamentRoundId) ?? null;
      } catch (e) { console.error('resumeRound: failed to reload tournament globals', e); }
    }
    subscribeToRound(id);
    enterGameScreen();
  } catch (err) { console.error('resumeRound error', err); }
}

// ================================================================
// GAME SCREEN
// ================================================================
function enterGameScreen() {
  clearSetupState();
  clearSetupDraft();
  try { localStorage.removeItem('lb-game-state-cache'); } catch {}
  showScreen('screen-game');
  renderGameTopBar();
  renderScoreHeader();
  renderHolePanel();
  document.getElementById('scorecard-overlay')?.classList.remove('open');
  subscribeChallenges();
  if (MULTI_USER) startSyncLoop();
  updateAmendBtn();
}

// ----------------------------------------------------------------
// SCORING SCREEN HELPERS
// ----------------------------------------------------------------
const _PAIR_MATCH_FMTS = ['betterball', 'csm', 'foursomes', 'greensomes'];

function _is2v2Scramble(gs) { return gs.format === 'texas' && (gs.texasScoringFmt === 'match' || isScramblePairTotals(gs)); }
function _isTeamScramble(gs) { return gs.format === 'groupscramble' || (gs.format === 'texas' && !_is2v2Scramble(gs)); }
function _isPairScored(gs)   { return ['foursomes', 'greensomes'].includes(gs.format) || _is2v2Scramble(gs); }
function _teamMode(gs)       { return _is2v2Scramble(gs) ? gs.texasScoringFmt : (gs.teamScoringMode ?? 'match'); }
// Two pairs adding up points or strokes, rather than playing a match
// How a pairs or scramble round is scored, whatever the format
function _teamModeOf(gs)     { return gs.format === 'texas' ? gs.texasScoringFmt ?? 'stableford' : _isMatchFormat(gs) ? 'match' : _teamMode(gs); }
function _pairsOnTotals(gs)  { return !!pairTotalsMode(gs) || (_isPairScored(gs) && _teamMode(gs) !== 'match'); }

// One side's standing for a column header: "2 Up", "All Sq", "31 pts" or "68 net".
function _sideState(gs, side) {
  const paint = (level, ahead) => (level ? 'var(--muted)' : ahead ? 'var(--gold)' : 'var(--blue)');
  if (_pairsOnTotals(gs)) {
    const stroke = _teamMode(gs) === 'stroke';
    const sc = (stroke ? gs.teamNets : gs.teamPts) ?? [0, 0];
    const gap = (sc[side] - sc[1 - side]) * (stroke ? -1 : 1);
    return { txt: `${sc[side]} ${stroke ? 'net' : 'pts'}`, col: paint(gap === 0, gap > 0) };
  }
  const ms = (gs.matchScore ?? 0) * (side ? -1 : 1), up = Math.abs(ms);
  return { txt: !ms ? 'All Sq' : ms > 0 ? `${up} Up` : `${up} Dn`, col: paint(!ms, ms > 0) };
}

// Shortest name that is still unique in the group: "Steve", "Steve W", or the whole name if that still clashes.
function _firstName(gs, i) {
  return shortNames(gs.names ?? [])[i] ?? `Player ${i + 1}`;
}
function _sideName(gs, side) {
  const custom = _isPairScored(gs) && gs.names === gameState?.names ? setup.pairs?.[side]?.teamName?.trim() : '';
  return custom || `${_firstName(gs, side * 2)} & ${_firstName(gs, side * 2 + 1)}`;
}
function _listNames(list) {
  return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
const _pl = (n, w) => `${n} ${w}${Math.abs(n) === 1 ? '' : 's'}`;

// Where a match was won: the first hole where the lead was bigger than the holes left.
// { side, txt: '3&2' }, or null when it went to the last hole or is still going.
function _wonEarly(gs) {
  const total = gs.numHoles ?? 18, log = gs.log ?? [];
  for (let i = 0, run = 0; i < log.length; i++) {
    run += Math.sign(log[i].result ?? 0);
    const left = total - i - 1;
    if (Math.abs(run) > left && left > 0) return { side: run > 0 ? 0 : 1, txt: `${Math.abs(run)}&${left}` };
  }
  return null;
}

// Where the round stands: { title, sub, side } from any round state.
function _standing(gs) {
  const fmt    = gs.format;
  const played = gs.log?.length ?? 0;
  const left   = (gs.numHoles ?? 18) - played;
  const toPlay = left > 0 ? `${_pl(left, 'hole')} to play` : 'All holes played';
  const done   = played > 0 && left <= 0;
  const thru   = done ? 'All holes played' : played ? `Through ${_pl(played, 'hole')}` : 'No holes played yet';

  if (_isMatchFormat(gs)) {
    const early = _wonEarly(gs), ms = gs.matchScore ?? 0, up = Math.abs(ms), side = early ? early.side : ms > 0 ? 0 : 1;
    if (!ms && !early) return { title: 'All square', sub: toPlay };
    const who  = fmt === 'match' ? _firstName(gs, side) : _sideName(gs, side);
    const verb = fmt === 'match' ? ' is' : ' are';
    if (early || up > left) return { title: `${who} won ${early ? early.txt : `${up} up`}`, sub: toPlay, side };
    return { title: `${who}${verb} ${up} up`, sub: up === left ? `Dormie, ${toPlay}` : toPlay, side };
  }
  if (_pairsOnTotals(gs)) {
    const stroke = _teamMode(gs) === 'stroke';
    const [a, b] = (stroke ? gs.teamNets : gs.teamPts) ?? [0, 0];
    const unit   = stroke ? 'shot' : 'pt';
    if (a === b) return { title: played ? `Level on ${a}${stroke ? ' net' : a === 1 ? ' pt' : ' pts'}` : 'All level', sub: thru };
    const side = (stroke ? a < b : a > b) ? 0 : 1;
    return { title: `${_sideName(gs, side)} ${done ? 'won' : 'lead'} by ${_pl(Math.abs(a - b), unit)}`, sub: thru, side };
  }
  if (isBestTwoTeam(gs))      return { title: `Team total ${_pl(gs.groupTotal ?? 0, 'pt')}`, sub: `${thru}, ${gs.names.length > 2 ? 'best 2' : 'both'} scores count` };
  if (_isTeamScramble(gs)) {
    const gross = fmt === 'texas' && (gs.texasScoringFmt ?? 'stableford') === 'stroke';
    if (!gross) return { title: `Team total ${_pl(gs.texasPts ?? 0, 'pt')}`, sub: thru };
    const net = (gs.log ?? []).reduce((t, e) => t + (e.net ?? 0), 0);
    return { title: `Team total ${gs.grossTotal ?? 0} gross`, sub: played ? `${net} net. ${thru}` : thru };
  }

  if (fmt === 'rowan') return _rowanStanding(gs, left, toPlay, thru);

  const low    = fmt === 'stroke';
  const scores = _playerTotals(gs);
  const unit   = fmt === 'skins' ? 'skin' : low ? 'shot' : 'pt';
  if (scores.length < 2) return { title: low ? `${scores[0] ?? 0} net` : _pl(scores[0] ?? 0, 'pt'), sub: thru };
  if (!played) return { title: 'All level', sub: thru };
  const best    = low ? Math.min(...scores) : Math.max(...scores);
  const leaders = scores.map((s, i) => (s === best ? i : -1)).filter(i => i >= 0);
  const bestTxt = low ? `${best} net` : _pl(best, unit);
  if (fmt === 'skins' && !best) return { title: done ? 'No skins won' : 'No skins won yet', sub: thru };
  if (leaders.length === scores.length) return { title: `All level on ${bestTxt}`, sub: thru };
  if (leaders.length > 1) return { title: `${_listNames(leaders.map(i => _firstName(gs, i)))} ${done ? 'tie' : 'lead'} on ${bestTxt}`, sub: thru };
  const rest = scores.filter((_, i) => i !== leaders[0]);
  const gap  = Math.abs(best - (low ? Math.min(...rest) : Math.max(...rest)));
  return { title: `${_firstName(gs, leaders[0])} ${done ? 'won' : 'leads'} by ${_pl(gap, unit)}`, sub: thru };
}

// Running total per player, in the unit the format is won by.
function _playerTotals(gs) {
  const n = gs.names?.length ?? 0;
  const src = gs.format === 'skins' ? gs.skins : gs.format === 'itc' ? gs.pts : gs.format === 'split6' ? split6Totals(gs) : gs.format === 'rowan' ? rowanScores(gs) : gs.totals;
  return Array.from({ length: n }, (_, i) => src?.[i] ?? 0);
}

// The last hole tied with skins carried: how many nobody wins
function _skinsLost(gs, entry) {
  let n = 0;
  for (let i = gs.log.length - 1; i >= 0; i--) {
    if (gs.log[i].h1 > entry.h1) continue;
    if (gs.log[i].winner != null && gs.log[i].winner >= 0) break;
    n++;
  }
  return `Last hole tied, ${_pl(Math.max(1, n), 'skin')} forfeited`;
}

// What one hole did: "Hole halved", "Steve wins the hole", "Alex wins 3 skins"…
function _holeOutcome(gs, entry) {
  if (!entry) return '';
  const fmt = gs.format;
  if (fmt === 'skins' && entry.sharedBy) return `Last hole tied, ${_listNames(entry.sharedBy.map(i => _firstName(gs, i)))} share ${_pl(entry.potWon, 'skin')}`;
  if (fmt === 'skins') return entry.winner == null || entry.winner < 0 ? (gs.skinsCarry === false ? 'Hole tied, no skin won' : (entry.h1 ?? 0) - (gs.holeOffset ?? 0) >= (gs.numHoles ?? 18) ? _skinsLost(gs, entry) : 'Hole tied, skin carries over') : `${_firstName(gs, entry.winner)} wins ${_pl(entry.potWon, 'skin')}`;
  if (fmt === 'itc') {
    if (entry.pointScoredBy != null) return `${_firstName(gs, entry.pointScoredBy)} scores a point`;
    if (entry.newChair != null)      return `${_firstName(gs, entry.newChair)} takes the chair`;
    return 'Tied, so the chair is empty';
  }
  if (fmt === 'wolf') {
    if (entry.open) return `${_firstName(gs, entry.wolf)} is now the Wolf, choose again`;
    if (!entry.result) return 'Hole tied, no points';
    if (entry.lone && entry.result > 0) return entry.blind ? 'Blind Wolf wins, 3 pts' : 'Lone Wolf wins, 2 pts';
    const won = entry.sides[entry.result > 0 ? 0 : 1];
    return `${_sideNames(gs, won)} ${won.length > 1 ? `win, ${_pl(entry.blind ? 2 : 1, 'pt')} each` : 'wins, 1 pt'}`;
  }
  if (fmt === 'rowan') {
    if (!entry.result) return 'Hole halved';
    if (entry.solo != null) return entry.result > 0 ? `${_firstName(gs, entry.solo)} wins the hole` : `${_sideNames(gs, entry.pair)} win the hole`;
    return `${_firstName(gs, entry.winners[0])} wins ${entry.starts ? `and goes ${entry.after.lead} up` : 'the hole, 1 pt'}`;
  }
  if (fmt === 'best2') return `${entry.holeB2 ?? 0} team pts on this hole`;
  if (isBestTwoTeam(gs)) return `Team scores ${entry.holeB2}, total ${entry.groupTotalAfter}`;
  if (fmt === 'daytona') return entry.result ? `${_sideName(gs, entry.result > 0 ? 0 : 1)} win ${_pl(entry.holePtsA + entry.holePtsB, 'pt')}` : `Level on ${entry.sideScores[0]}, no points`;
  if (_isTeamScramble(gs)) {
    return fmt === 'texas' && (gs.texasScoringFmt ?? 'stableford') === 'stroke' ? `Net ${entry.net} on this hole` : `${_pl(entry.pts ?? 0, 'pt')} on this hole`;
  }
  if (_pairsOnTotals(gs) && _teamMode(gs) === 'stableford') {
    const a = entry.holePtsA ?? 0, b = entry.holePtsB ?? 0;
    return a === b ? `Level, ${a} pt${a === 1 ? '' : 's'} each` : `${_sideName(gs, a > b ? 0 : 1)} win ${Math.max(a, b)}–${Math.min(a, b)}`;
  }
  if (_pairsOnTotals(gs)) {
    const [a, b] = entry.sideScores ?? entry.nets ?? [];
    return a === b ? `Level, net ${a} each` : `${_sideName(gs, a < b ? 0 : 1)} gain ${_pl(Math.abs(a - b), 'shot')}`;
  }
  if (entry.conceded != null) return `${_sideName(gs, entry.conceded)} concede the hole`;
  if (entry.result != null) {
    if (!entry.result) return 'Hole halved';
    const side = entry.result > 0 ? 0 : 1;
    return fmt === 'match' ? `${_firstName(gs, side)} wins the hole` : `${_sideName(gs, side)} win the hole`;
  }
  return '';
}

// ----------------------------------------------------------------
// ROUND RESULT — one description of a finished round, shared by the
// round summary, history list and history detail.
// Returns { label, name, value, unit, rows: [{ name, sub, score, unit, pos, first }] }
// ----------------------------------------------------------------
function _roundResult(gs, groups = []) {
  const fmt = gs.format, log = gs.log ?? [];
  const isMatch = _isMatchFormat(gs);
  if (groups.length > 1 && (isMatch || _isPairScored(gs) || _isTeamScramble(gs) || isBestTwoTeam(gs))) {
    return { label: 'Result', name: `${groups.length} groups`, value: '', unit: '', rows: [] };
  }

  if (isMatch) {
    const names = fmt === 'match' ? [gs.names[0], gs.names[1]] : [_sideName(gs, 0), _sideName(gs, 1)];
    const won = [log.filter(e => e.result > 0).length, log.filter(e => e.result < 0).length];
    const ms = gs.matchScore ?? 0, total = gs.numHoles ?? 18;
    const early = _wonEarly(gs), margin = early?.txt ?? '';
    const winSide = early ? early.side : ms > 0 ? 0 : ms < 0 ? 1 : -1;
    const finished = margin || log.length >= total;
    const value = margin || (ms ? `${Math.abs(ms)} up` : '');
    const rows = [0, 1].map(s => ({ name: names[s], sub: `${_pl(won[s], 'hole')} won`, score: s === winSide ? value : '', unit: '', pos: winSide < 0 ? '=' : s === winSide ? 1 : 2, first: s === winSide, side: s }));
    if (winSide === 1) rows.reverse();
    return { label: winSide < 0 ? 'Result' : finished ? 'Winner' : 'Leading', name: winSide < 0 ? 'All square' : names[winSide], value, unit: '', rows, winSide };
  }

  if (_pairsOnTotals(gs)) {
    const stroke = _teamMode(gs) === 'stroke';
    const sc = (stroke ? gs.teamNets : gs.teamPts) ?? [0, 0];
    return _rankResult([0, 1].map(s => ({ name: _sideName(gs, s), score: sc[s] ?? 0, side: s, sub: `${_pl(log.length, 'hole')} played` })), stroke, stroke ? 'net' : 'pts');
  }

  if (isBestTwoTeam(gs) || _isTeamScramble(gs)) {
    const stroke = fmt === 'texas' && (gs.texasScoringFmt ?? 'stableford') === 'stroke';
    const score  = isBestTwoTeam(gs) ? gs.groupTotal ?? 0 : stroke ? gs.grossTotal ?? 0 : gs.texasPts ?? 0;
    const name   = gs.teamName || _listNames((gs.names ?? []).map((_, i) => _firstName(gs, i)));
    const unit   = stroke ? 'gross' : 'pts';
    return { label: 'Team total', name, value: score, unit, rows: [{ name, sub: _listNames((gs.names ?? []).map((_, i) => _firstName(gs, i))), score, unit, pos: 1, first: true }] };
  }

  if (fmt === 'rowan') return _rowanResult(gs);

  const low    = fmt === 'stroke';
  const totals = _playerTotals(gs), wolves = fmt === 'wolf' ? wolfRecord(gs) : null;
  const res = _rankResult((gs.names ?? []).map((name, i) => {
    let gross = 0, shots = 0, picked = false;
    log.forEach(e => { gross += e.grosses?.[i] ?? 0; shots += e.extras?.[i] ?? 0; if (e.pickups?.[i]) picked = true; });
    return { name, score: totals[i], pi: i, sub: wolves ? _wolfRecordTxt(wolves[i]) : picked ? 'Picked up on a hole' : low ? `Gross ${gross}` : `Gross ${gross} · Net ${gross - shots}` };
  }), low, fmt === 'skins' ? 'skins' : low ? 'net' : 'pts');
  if (fmt !== 'skins') return res;
  // Nobody wins a round of ties, and skins still in the pot at the end go to no one
  const left = log.length >= (gs.numHoles ?? 18) && gs.skinsCarry !== false ? (gs.pot ?? 1) - 1 : 0;
  if (!totals.some(Boolean)) {
    Object.assign(res, { label: 'Result', name: 'No skins won', value: '' });
    res.rows.forEach(r => { r.first = false; r.pos = '='; });
  }
  return left ? { ...res, note: `The last ${left === 1 ? 'hole was' : `${left} holes were`} tied, so ${_pl(left, 'skin')} ${left === 1 ? 'is' : 'are'} forfeited. Nobody wins ${left === 1 ? 'it' : 'them'}.` } : res;
}

function _isMatchFormat(gs) {
  return gs.format === 'match' || (['betterball', 'csm'].includes(gs.format) && !pairTotalsMode(gs)) || (_isPairScored(gs) && _teamMode(gs) === 'match');
}

// How far ahead the leader is in a game that can be won before the last hole, or null
const _matchLead = gs => (gs.format === 'rowan' ? rowanBefore(gs).lead : _isMatchFormat(gs) ? gs.matchScore ?? 0 : null);

function _rankResult(rows, lowWins, unit) {
  rows.sort((a, b) => lowWins ? a.score - b.score : b.score - a.score);
  rows.forEach(r => {
    r.pos   = rows.filter(o => lowWins ? o.score < r.score : o.score > r.score).length + 1;
    r.first = r.pos === 1;
    r.unit  = unit;
  });
  const top = rows.filter(r => r.first), short = shortNames(rows.map(r => r.name));
  return { label: rows.length < 2 ? 'Result' : top.length > 1 ? 'Tied' : 'Winner', name: _listNames(top.map(r => top.length > 1 ? short[rows.indexOf(r)] : r.name)), value: rows[0]?.score ?? '', unit, rows };
}

function _resultRowsHtml(res) {
  return res.rows.map(r => `
    <div class="res-row${r.first ? ' first' : ''}">
      <div class="res-pos">${r.pos}</div>
      <div class="res-id"><b>${_esc(r.name)}</b><small>${_esc(r.sub)}</small></div>
      <div class="res-score"><b>${r.score}</b><small>${r.unit}</small></div>
    </div>`).join('');
}

// The signed-in player's own result: "38 pts", "Won", "7 skins"… or '' if they did not play.
function _myResult(state) {
  const me = _myDisplayName()?.trim().toLowerCase();
  if (!me) return '';
  const g  = (state.allGroupStates?.length ? state.allGroupStates : [state]).find(s => s?.names?.some(n => n?.trim().toLowerCase() === me));
  if (!g) return '';
  const pi   = g.names.findIndex(n => n?.trim().toLowerCase() === me);
  const side = g.format === 'match' ? pi : pi < 2 ? 0 : 1;
  const res  = _roundResult(g);
  if (_isMatchFormat(g)) return res.winSide < 0 ? 'Halved' : res.winSide === side ? 'Won' : 'Lost';
  const row = res.rows.find(r => r.pi === pi || r.side === side) ?? res.rows[0];
  if (g.format === 'rowan') return !row.first ? 'Lost' : res.label === 'Draw' ? 'Drew' : 'Won';
  return _scoreTxt(row.score, res.unit);
}
const _scoreTxt = (score, unit) => (unit === 'pts' || unit === 'skins' ? _pl(score, unit.slice(0, -1)) : `${score} ${unit ?? ''}`.trim());
// Whether the signed-in player is the winner, or in the winning pair
function _iWon(state, res) {
  const me = _myDisplayName()?.trim().toLowerCase(), names = state.names ?? [], pi = names.findIndex(n => n?.trim().toLowerCase() === me);
  const top = res.rows.find(r => r.first);
  return !!top && (top.pi != null ? names[top.pi]?.trim().toLowerCase() === me : top.side === (state.format === 'match' ? pi : pi < 2 ? 0 : 1));
}

function _courseInitials(name) {
  return (name ?? '').split(/\s+/).filter(w => /^[a-z]/i.test(w)).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '–';
}
const _shortDate = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '';

// Score the hole as currently entered, without saving it.
// Commit a change to a recorded hole. The engine rebuilds the log from the scores alone,
// so carry over what it drops: pick-ups that still stand, and which holes were edited.
function _applyEdit(state, h, grosses) {
  const out = editHole(state, h, grosses);
  (state.log ?? []).forEach((was, i) => {
    const now = out.log?.[i];
    if (!was || !now) return;
    const same = k => was.grosses?.[k] === now.grosses?.[k];
    ['pickups', 'pairPickups'].forEach(key => {
      if (!was[key]) return;
      const keep = was[key].map((p, k) => p && same(k));
      if (keep.some(Boolean)) now[key] = keep; else delete now[key];
    });
    if (was.edited || (i === h && !(was.grosses ?? []).every((_, k) => same(k)))) now.edited = true;
  });
  return out;
}

// Shamble: whose drive is chosen for each team on the hole being scored, -1 when not recorded
const _shambleTeams = gs => (gs.format !== 'shamble' ? [] : isShamblePairs(gs) ? [[0, 1], [2, 3]] : [gs.names.map((_, i) => i)]);
function _chosenDrives(gs) {
  return _shambleTeams(gs).map((_, t) => parseInt(document.querySelector(`.shamble-drive-btn.active[data-pair-driver="${t}"]`)?.dataset.pi ?? '-1', 10));
}


// Daytona and Shamble: repaint what the entered scores make. state and entry are the hole
// as previewed; ahead = the running totals already include it.
function _paintOwnGames(gs, { state, entry: e }, ahead) {
  const shamble = gs.format === 'shamble';
  const el = (sel, fn) => { const n = document.querySelector(sel); if (n) fn(n); };
  gs.names.forEach((_, i) => {
    const counts = shamble && e.counted.includes(i), birdie = !shamble && gs.daytonaFlip !== false && e.birdies[i];
    el(`[data-counts="${i}"]`, t => { t.hidden = !(counts || birdie); t.textContent = birdie ? underPar(e.grosses[i], e.par) : `${_pl(e.holePts?.[i] ?? 0, 'pt')}, counts`; });
    el(`[data-sub="${i}"]`, t => {
      t.hidden = !shamble || counts;
      t.textContent = shamble ? _pl(e.holePts[i], 'pt') : '';
    });
    if (isBestTwoTeam(gs)) el(`.gi-card[data-pi="${i}"]`, c => c.classList.toggle('is-winning', counts));
  });
  if (!isOwnBallPairs(gs)) return;
  [0, 1].forEach(s => el(`.pair-card[data-side="${s}"]`, card => {
    card.classList.toggle('is-winning', (s ? -1 : 1) * e.result > 0);
    card.querySelector('.pair-total').textContent = `Total ${_pl((ahead ? state : gs).teamPts[s], 'pt')}`;
    const foot = card.querySelector('.pair-number');
    if (!foot) return;
    const two = [s * 2, s * 2 + 1], [a, b] = two.map(i => e.counts[i]).sort((x, y) => (Math.max(x, y) >= 10 && Math.min(x, y) < 10 ? y - x : x - y));
    const by  = [0, 1, 2, 3].filter(i => !two.includes(i)).sort((x, y) => e.grosses[x] - e.grosses[y])[0];
    const why = e.flipped === s ? `, flipped by ${_esc(_firstName(gs, by))}’s ${underPar(e.grosses[by], e.par).toLowerCase()}`
      : a >= 10 && b < 10 ? '<br>Double figures go first'
      : two.some(i => e.counts[i] !== e.nets[i]) ? `<br>No score counts over ${gs.daytonaCap}` : '';
    const show = n => String(n).padStart(2, '0');
    foot.innerHTML = `<span>${gs.daytonaGross ? 'Gross' : 'Net'} ${a} and ${b}${why}</span>${e.flipped === s ? `<s>${show(e.numbersBefore[s])}</s>` : ''}<b>${show(e.sideScores[s])}</b>`;
  }));
}

// ── Wolf ─────────────────────────────────────────────────────────
// The Wolf's choice for the hole being scored is saved with the round (wolfPick), so it
// survives the phone locking on the way down the fairway. On a played hole it is only
// kept here until the change is saved.
let _wolfEdit = null;   // { round, h, partner }
let _wolfHeld = null;   // { round, h, scores } entered before Change choice was tapped
const _sideNames = (gs, side) => _listNames(side.map(i => _firstName(gs, i)));
const _wolfRecordTxt = r => [`Wolf on ${_pl(r.holes, 'hole')}`, r.alone ? `won ${r.aloneWon} of ${r.alone} alone` : '', r.pack ? `${r.alone ? '' : 'won '}${r.packWon} of ${r.pack} with a partner` : ''].filter(Boolean).join(', ');

// The partner chosen on the hole on screen: a player, LONE_WOLF, BLIND_WOLF, or null when still to choose
function _wolfPartner(gs) {
  const h = gs.hole, was = gs.log?.[h], pick = gs.wolfPick;
  if (was) return _wolfEdit?.h === h && _wolfEdit.round === roundId ? _wolfEdit.partner : was.partner;
  return pick?.h === h && pick.wolf === wolfOnHole(gs, h)?.wolf ? pick.partner : null;
}
const _wolfChoosing = () => gameState?.format === 'wolf' && gameState.hole < (gameState.numHoles ?? 18) && _wolfPartner(gameState) == null;

// What a Wolf hole's scores are followed by: the partner, and the Wolf who chose them
const _wolfChoice = gs => (gs.format === 'wolf' ? [_wolfPartner(gs), wolfOnHole(gs, gs.hole).wolf] : []);

function _pickWolf(partner) {
  const gs = gameState, h = gs.hole;
  if (partner == null && _giTouched) {
    _wolfHeld = { round: roundId, h, scores: gs.names.map((_, i) => { const el = document.getElementById(`cv${i}`); return [Number(el.dataset.value), el.dataset.pickup === '1']; }) };
  }
  if (gs.log?.[h]) _wolfEdit = { round: roundId, h, partner };
  else {
    gs.wolfPick = partner == null ? null : { h, wolf: wolfOnHole(gs, h).wolf, partner };
    const snap = _buildStateToSave();
    if (snap) idbSaveSeq(roundId, snap, _nextSeq()).catch(e => console.warn('[wolf] choice not saved yet', e));
  }
  renderHolePanel();
}

// Everyone in tee order with the Wolf last: first the choice, then the scores.
function _renderWolfHole(el, h, par) {
  const gs = gameState, on = wolfOnHole(gs, h), choosing = _wolfChoosing(), partner = _wolfPartner(gs);
  const n = h + 1 + (gs.holeOffset ?? 0), name = i => _esc(_firstName(gs, i)), ord = ['1st', '2nd', '3rd'];
  if (choosing && on.by !== 'rotation') {
    const [title, text] = on.by === 'tied' ? [`${name(on.wolf)} is the catch-up Wolf`, `${on.tied.length === gs.names.length ? 'Everyone is level' : `${_esc(_sideNames(gs, on.tied))} tie for fewest points`} going into hole ${n}. ${on.tied.includes(on.wolf) ? `${name(on.wolf)} is next in the order.` : 'The usual order stands.'}`]
      : [`${name(on.wolf)} is the catch-up Wolf`, `Fewest points going into hole ${n}. ${on.next === on.wolf ? `The order has ${name(on.wolf)} as Wolf here too.` : `The order would have been ${name(on.next)}.`}`];
    el.insertAdjacentHTML('beforeend', `<div class="wolf-note is-amber"><b>${title}</b><span>${text}</span></div>`);
  }
  if (!choosing || on.by === 'rotation') el.insertAdjacentHTML('beforeend', `<div class="wolf-top"><span>${!choosing && on.by === 'catch-up' ? 'Catch-up Wolf, tees off last' : 'Order on the tee'}</span>${choosing ? '<span>Wolf goes last</span>' : '<button type="button" id="wolf-change">Change choice</button>'}</div>`);
  on.order.forEach((pi, k) => {
    if (!choosing) { el.appendChild(makePlayerInputRow(pi, h, par)); return; }
    const isWolf = pi === on.wolf;
    el.insertAdjacentHTML('beforeend', `<div class="gi-card${isWolf ? ' is-wolf' : ''}">
      <div class="gi-main"><div class="gi-id">${_wolfNameHtml(pi, on.wolf, null)}
        <div class="gi-line">${_runningScore(_playerTotals(gs)[pi], 'pts')}${_shotBadge(_shotsOnHole(pi, h))}<span class="gi-hcp">Tees ${isWolf ? 'last' : ord[k]}</span></div></div>
        ${isWolf ? '' : `<button type="button" class="wolf-pick" data-wolf-pick="${pi}" aria-label="Wolf Pack with ${name(pi)}">Wolf Pack</button>`}</div>
      ${isWolf ? `<div class="wolf-solo"><button type="button" class="wolf-alone" data-wolf-pick="${LONE_WOLF}">${WOLF_LOGO}Lone Wolf</button>${gs.wolfBlind ? `<button type="button" class="wolf-alone is-blind" data-wolf-pick="${BLIND_WOLF}">Blind Wolf</button></div><p class="wolf-hint">Blind Wolf: choose before anyone tees off. Win 3 points, or the others get 2 each.</p>` : '</div>'}` : ''}</div>`);
  });
  if (!choosing) el.insertAdjacentHTML('beforeend', `<div class="wolf-note${partner < 0 ? ' is-amber' : ''}" id="wolf-sides"></div>`);
  el.querySelectorAll('[data-wolf-pick]').forEach(b => b.addEventListener('click', () => _pickWolf(Number(b.dataset.wolfPick))));
  el.querySelector('#wolf-change')?.addEventListener('click', () => _pickWolf(null));
}

function _wolfNameHtml(pi, wolf, partner) {
  return `<div class="wolf-name">${pi === wolf ? `<span class="wolf-badge">${WOLF_LOGO}</span>` : ''}<span class="gi-name">${_esc(_firstName(gameState, pi))}</span>${pi === wolf ? '<em>Wolf</em>' : partner === pi ? '<span class="wolf-tag">Wolf Pack</span>' : ''}</div>`;
}

function _paintWolf(gs, { state, entry: e }, ahead) {
  gs.names.forEach((_, i) => {
    const b = document.querySelector(`.gi-card[data-pi="${i}"] .gi-score b`);
    if (b) b.textContent = _playerTotals(ahead ? state : gs)[i];
  });
  const el = document.getElementById('wolf-sides');
  if (!el || e.open) return;
  const rest = e.sides[1].length, words = { 2: 'two', 3: 'three' };
  el.innerHTML = e.lone
    ? `<b>${_esc(_sideNames(gs, e.sides[0]))} ${e.best[0]}, best of the other ${words[rest]} ${e.best[1]}</b><span>${e.blind ? 'Blind Wolf' : 'Lone Wolf'} against the other ${words[rest]}</span>`
    : `<b>${_esc(_sideNames(gs, e.sides[0]))} ${e.best[0]}, ${_esc(_sideNames(gs, e.sides[1]))} ${e.best[1]}</b><span>Best ${gs.wolfGross ? 'gross' : 'net'} score on each side counts</span>`;
}

// Say what an edit changes beyond the scores: the sides on the hole, and who is Wolf later on.
function _confirmWolfEdit(h, grosses) {
  const gs = gameState, out = _applyEdit(gs, h, grosses), was = gs.log[h], now = out.log[h], num = k => k + 1 + (gs.holeOffset ?? 0);
  const say = e => (e.lone ? `${_firstName(gs, e.wolf)} ${e.blind ? 'as Blind Wolf' : 'alone'}` : _sideNames(gs, e.sides[0]));
  const lines = [];
  if (!was.open && was.partner !== now.partner) lines.push(`Hole ${num(h)} changes from ${say(was)} to ${say(now)}.`);
  for (let k = h + 1; k <= gs.log.length; k++) {
    const a = wolfOnHole(gs, k)?.wolf, b = wolfOnHole(out, k)?.wolf;
    if (a == null || b == null || a === b) continue;
    lines.push(`${_firstName(gs, b)} becomes the Wolf on hole ${num(k)} instead of ${_firstName(gs, a)}${out.log[k]?.open ? ', so you will choose again there' : ''}.`);
  }
  if (!lines.length) return Promise.resolve(true);
  return new Promise(done => setupFlow.sheet({
    title: `Change hole ${num(h)}?`, text: `${lines.join(' ')} The points are worked out again.`,
    buttons: [{ label: 'Save change', main: true, run: () => done(true) }, { label: 'Go back', quiet: true, run: () => done(false) }],
    cancel: () => done(false),
  }));
}

// ── Rowan ────────────────────────────────────────────────────────
const _others = solo => [0, 1, 2].filter(i => i !== solo);
const _versus = (gs, solo) => `${_firstName(gs, solo)} vs ${_sideNames(gs, _others(solo))}`;

function _rowanStanding(gs, left, toPlay, thru) {
  const { solo, lead, points } = rowanBefore(gs), done = left <= 0;
  if (solo != null) {
    const who = _firstName(gs, solo);
    return { title: lead > left ? `${who} won ${left ? `${lead}&${left}` : `${lead} up`}` : `${who} is ${lead} up`, sub: done ? toPlay : `${toPlay}, ${_versus(gs, solo)}` };
  }
  if (done) {
    const res = _rowanResult(gs);
    if (res.how) return { title: `${_firstName(gs, res.rows[0].pi)} won the play-off`, sub: thru };
    return { title: res.label === 'Winner' ? `${_firstName(gs, res.rows[0].pi)} won by ${_pl(res.rows[0].score - res.rows[1].score, 'pt')}` : res.name === 'All square' ? 'All square, a draw' : `${res.name} drew`, sub: thru };
  }
  const best = Math.max(...points), ahead = points.flatMap((p, i) => (p === best ? [i] : []));
  if (!gs.rowanTwoUp || !best || ahead.length > 1) return { title: gs.rowanTwoUp && best ? `Individual play, ${points.join('–')}` : 'All square', sub: `${toPlay}, individual play` };
  return { title: `${_firstName(gs, ahead[0])} leads ${[...points].sort((a, b) => b - a).join('–')}`, sub: `${toPlay}, individual play` };
}

// A solo player wins by their lead. In Two-up with nobody solo the points decide it. Level is a draw.
function _rowanResult(gs) {
  const { solo, lead } = rowanBefore(gs), scores = rowanScores(gs), record = rowanRecord(gs);
  const played = gs.log?.length ?? 0, left = (gs.numHoles ?? 18) - played, finished = left <= 0 || lead > left;
  const last = gs.log?.[played - 1], inPts = solo == null && gs.rowanTwoUp && scores.some(Boolean);
  const rows = _rankResult(gs.names.map((name, i) => {
    const r = record[i];
    const sub = [_pl(r.won, 'individual hole') + ' won', r.holes ? `won ${r.soloWon} of ${r.holes} on their own` : '', left <= 0 && last?.starts && i === solo ? 'went ahead on the last hole' : ''];
    return { name, score: scores[i], pi: i, sub: sub.filter(Boolean).join(', ') };
  }), false, inPts ? 'pts' : '').rows;
  const po = rowanPlayoff(gs), num = h => h + 1 + (gs.holeOffset ?? 0);
  if (po.holes.length) {
    rows.forEach(r => {
      const mine = po.holes.filter(p => p.players.includes(r.pi)), lost = mine.length && !po.players.includes(r.pi);
      if (!mine.length) return;
      if (lost) { r.first = false; r.pos = 2; }
      const at = num(mine[mine.length - 1].h);
      r.sub += lost ? `, out on play-off hole ${at}` : po.winner === r.pi ? `, won the play-off on hole ${at}` : '';
    });
    rows.sort((a, b) => a.pos - b.pos);
  }
  const top = rows.filter(r => r.first), level = top.length > 1;
  const value = level ? '' : solo != null ? (left > 0 && finished ? `${lead}&${left}` : `${lead} up`) : top[0].score;
  if (!inPts) rows.forEach(r => { r.score = r.pi === solo ? value : ''; });
  if (level) top.forEach(r => { r.pos = '='; });
  return {
    label: level ? (finished ? 'Draw' : 'Result') : finished ? 'Winner' : 'Leading',
    name: top.length === rows.length ? 'All square' : level ? _listNames(top.map(r => _firstName(gs, r.pi))) : top[0].name,
    value: po.winner != null ? '' : value, unit: inPts && !level ? 'pts' : '', rows, ...(po.winner != null ? { how: 'in a play-off' } : {}),
  };
}

// ── Rowan play-off, on the round summary ─────────────────────────
// Kept in gameState.playoff and saved at each step, so it survives the phone locking on the
// way to the hole. rowanDraw = the scorer chose a draw, so the question is not asked again.
async function _savePlayoff(change) {
  Object.assign(gameState, change);
  const snap = _buildStateToSave();
  try { if (snap) await idbSaveSeq(roundId, snap, _nextSeq()); } catch (e) { console.warn('[play-off] not saved yet', e); }
  await showEndRound();
}
const _playoffHole = h => h + 1 + (gameState.holeOffset ?? 0);
const _finishDrawn = () => _savePlayoff({ playoff: rowanPlayoff(gameState).holes.map(({ h, players, grosses }) => ({ h, players, grosses })), rowanDraw: true });

function _renderPlayoffCard() {
  const el = document.getElementById('er-playoff'), gs = gameState;
  el.innerHTML = '';
  if (gs.format !== 'rowan' || !rowanLevel(gs).length) return;
  const po = rowanPlayoff(gs), who = _listNames(po.players.map(i => _firstName(gs, i)));
  const lines = po.holes.map(p => `Hole ${_playoffHole(p.h)}: ${p.players.map((i, k) => `${_firstName(gs, i)} ${p.nets[k]}`).join(', ')}`);
  const [title, buttons] = po.winner != null ? [`${who} won the play-off`, [['undo', 'Change play-off scores']]]
    : po.pending != null ? [`Play-off on hole ${_playoffHole(po.pending)}`, [['score', 'Enter play-off scores'], ['hole', 'Choose another hole'], ['draw', 'Finish as a draw']]]
    : [po.holes.length ? `${who} are still level` : 'It finished level', [['hole', po.holes.length ? 'Play another hole' : 'Go to a play-off'], ...(po.holes.length ? [['undo', 'Change play-off scores']] : [])]];
  el.innerHTML = `<div class="tint-card"><b>${_esc(title)}</b>${lines.map(l => `<p>${_esc(l)}${gs.rowanGross ? '' : ' net'}</p>`).join('')}
    ${po.winner == null && po.pending == null ? '<p>Save and finish records a draw.</p>' : po.pending != null ? `<p>${_esc(who)} play this hole. The lowest ${gs.rowanGross ? '' : 'net '}score wins.</p>` : ''}
    <div class="stack">${buttons.map(([k, t]) => `<button type="button" class="btn ${k === 'score' ? 'btn-primary' : 'btn-outline'} btn-full" data-po="${k}">${t}</button>`).join('')}</div></div>`;
  const run = { score: () => _askPlayoffScores(), hole: _askPlayoffHole, draw: _finishDrawn, undo: _undoPlayoffHole };
  el.querySelectorAll('[data-po]').forEach(b => b.addEventListener('click', () => run[b.dataset.po]()));
}

function _askPlayoff() {
  const po = rowanPlayoff(gameState), who = _listNames(po.players.map(i => _firstName(gameState, i)));
  setupFlow.sheet({
    title: po.holes.length ? `${who} are still level` : po.players.length === 3 ? 'It finished all square' : `${who} finished level`,
    text: `Finish as a draw, or ${po.holes.length ? 'play another hole' : 'go to a play-off and choose the hole'}.`,
    buttons: [{ label: 'Finish as a draw', main: true, run: _finishDrawn }, { label: po.holes.length ? 'Play another hole' : 'Go to a play-off', run: _askPlayoffHole }],
  });
}

function _askPlayoffHole() {
  const gs = gameState, po = rowanPlayoff(gs);
  setupFlow.sheet({
    title: 'Which hole for the play-off?', text: 'Shots are the same as they were in the round.',
    html: `<div class="po-holes">${gs.log.map((e, h) => `<button type="button" data-h="${h}"><b>${_playoffHole(h)}</b><small>Par ${e.par}</small></button>`).join('')}</div>`,
    buttons: [{ label: 'Cancel', quiet: true }],
    wire: el => el.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', async () => {
      setupFlow.closeSheet();
      const played = po.holes.map(({ h, players, grosses }) => ({ h, players, grosses }));
      await _savePlayoff({ playoff: [...played, { h: Number(b.dataset.h), players: po.players }], rowanDraw: false });
      _askPlayoffScores();
    })),
  });
}

// was = the scores to start from when changing a play-off hole
function _askPlayoffScores(was) {
  const gs = gameState, po = rowanPlayoff(gs), h = po.pending, par = gs.par[h];
  const extras = po.players.map(i => _shotsOnHole(i, h));
  setupFlow.sheet({
    title: `Play-off, hole ${_playoffHole(h)}`, text: `Par ${par}. The lowest ${gs.rowanGross ? '' : 'net '}score wins.`,
    html: po.players.map((i, k) => `<div class="gi-card" data-k="${k}"><div class="gi-main"><div class="gi-id"><div class="gi-name">${_esc(_firstName(gs, i))}</div><div class="gi-line">${_shotBadge(extras[k])}</div></div>
      ${_stepperHtml(`po${k}`, was?.[k] ?? par, _netCaption(was?.[k] ?? par, par, extras[k], false, false))}</div></div>`).join(''),
    buttons: [{ label: 'Save play-off scores', main: true, run: async () => {
      const grosses = po.players.map((_, k) => Number(document.getElementById(`po${k}`).dataset.value));
      await _savePlayoff({ playoff: [...gs.playoff.slice(0, po.holes.length), { h, players: po.players, grosses }] });
      if (rowanPlayoff(gameState).winner == null) _askPlayoff();
    } }, { label: 'Not played yet', quiet: true }],
    wire: el => po.players.forEach((i, k) => {
      const set = v => {
        const n = document.getElementById(`po${k}`);
        n.dataset.value = String(v);
        n.innerHTML = `<b>${v}</b><span>${_netCaption(v, par, extras[k], false, false)}</span>`;
      };
      _wireStepper(el.querySelector(`[data-k="${k}"]`), `po${k}`, 1, _maxScore(par, extras[k]), set,
        () => _openPicker({ name: gs.names[i], h, par, extra: extras[k], current: Number(document.getElementById(`po${k}`).dataset.value), pickupLabel: '', onPick: set }));
    }),
  });
}

// Reopen the last play-off hole with its scores
async function _undoPlayoffHole() {
  const { holes } = rowanPlayoff(gameState), last = holes[holes.length - 1];
  await _savePlayoff({ playoff: [...gameState.playoff.slice(0, holes.length - 1), { h: last.h, players: last.players }], rowanDraw: false });
  _askPlayoffScores(last.grosses);
}

// The hole's players: three separate cards, or the solo player against the other two.
function _renderRowanHole(el, h, par) {
  const gs = gameState, { solo } = rowanBefore(gs, h);
  el.insertAdjacentHTML('beforeend', `<div class="rowan-note${solo == null ? '' : ' is-solo'}" id="rowan-note"></div>`);
  if (solo == null) { gs.names.forEach((_, pi) => el.appendChild(makePlayerInputRow(pi, h, par))); return; }
  const card = (head, players, cls) => {
    const box = document.createElement('div');
    box.className = `pair-card ${cls}`;
    box.innerHTML = `<div class="pair-head"><b>${_esc(head)}</b></div>`;
    players.forEach(pi => box.appendChild(makePlayerInputRow(pi, h, par)));
    el.appendChild(box);
  };
  card('On their own', [solo], 'rowan-solo');
  el.insertAdjacentHTML('beforeend', '<div class="rowan-vs">against the better of</div>');
  card(_sideNames(gs, _others(solo)), _others(solo), 'rowan-pair');
}

// Bring the cards up to date with the scores entered. on = something has been entered.
function _paintRowan(gs, { entry: e }, on) {
  const was = rowanBefore(gs, gs.hole), now = on ? e.after : was, name = i => _firstName(gs, i);
  const points = on && e.solo == null ? e.after.points : was.points;
  const [title, sub] = was.solo == null
    ? [gs.rowanTwoUp ? `Individual play, ${points.join('–')}` : 'Individual play', gs.rowanTwoUp ? 'A two-point lead over the nearest rival starts 1 vs 2.' : 'The first outright win starts 1 vs 2.']
    : now.solo == null ? ['All square', `${name(was.solo)} was ${was.lead} up before this hole`]
    : [`${name(was.solo)} is ${now.lead} up`, _versus(gs, was.solo)];
  document.getElementById('rowan-note').innerHTML = `<b>${_esc(title)}</b><span>${_esc(sub)}</span>`;
  gs.names.forEach((_, i) => {
    const row = document.querySelector(`.gi-card[data-pi="${i}"]`), score = row.querySelector('.gi-score');
    if (score) score.outerHTML = was.solo == null ? _runningScore(points[i], points[i] === 1 ? 'pt' : 'pts') : now.lead ? _runningScore(now.lead, 'up') : '<span class="gi-score">All square</span>';
    if (was.solo == null) row.classList.toggle('is-winning', on && e.winners.includes(i));
    row.querySelector(`[data-counts="${i}"]`).hidden = !(on && e.counted?.includes(i));
  });
  document.querySelector('.rowan-solo')?.classList.toggle('is-winning', on && e.result > 0);
  document.querySelector('.rowan-pair')?.classList.toggle('is-winning', on && e.result < 0);
}

// What the next hole will be: "Hole 10: Steve still 2 up"
function _rowanNext(state, e) {
  const { solo, lead } = e.after;
  if (state.log.length >= (state.numHoles ?? 18)) return _standing(state).title;
  const what = solo == null ? (e.solo == null ? 'still individual play' : 'back to individual play')
    : e.solo == null ? _versus(state, solo) : `${_firstName(state, solo)} ${e.result ? '' : 'still '}${lead} up`;
  return `Hole ${state.log.length + 1 + (state.holeOffset ?? 0)}: ${what}`;
}

let _giTouched = false;
let _concede = null;   // Scramble Match Play: the pair conceding the hole on screen, 0 or 1
function _previewHole() {
  const gs = gameState, h = gs.hole;
  const val = id => parseInt(document.getElementById(id)?.dataset?.value, 10);
  let grosses;
  if (_concede != null)         grosses = concededHole(_concede);
  else if (_isPairScored(gs))   grosses = [val('cv-pair-A'), val('cv-pair-B')];
  else if (_isTeamScramble(gs)) grosses = [val('cv-team'), 0];
  else                          grosses = [...gs.names.map((_, i) => val(`cv${i}`)), ..._chosenDrives(gs), ..._wolfChoice(gs)];
  if (_concede == null && grosses.some(g => !Number.isFinite(g))) return null;
  try {
    const swap = gs.format === 'groupscramble';
    const base = swap ? { ...gs, format: 'texas', texasScoringFmt: 'stableford' } : gs;
    const out  = h < (gs.log?.length ?? 0) ? editHole(base, h, grosses) : processHole(base, grosses);
    if (swap) out.format = 'groupscramble';
    return { state: out, entry: out.log[h] };
  } catch (e) { console.warn('[preview]', e); return null; }
}

// Refresh everything that depends on the scores being entered: pair totals,
// which ball counts, and the summary bar.
function _refreshHoleSummary() {
  const titleEl = document.getElementById('hole-summary-title');
  const subEl   = document.getElementById('hole-summary-sub');
  if (!titleEl || !gameState) return;
  if (_wolfChoosing()) {
    titleEl.textContent = `${_firstName(gameState, wolfOnHole(gameState, gameState.hole).wolf)}, who is in your pack?`;
    subEl.textContent   = 'Pick one player, or go alone';
    return;
  }
  const now = _standing(gameState);
  const pv  = _previewHole();

  if (pv) {
    const e = pv.entry, fmt = gameState.format;
    if (fmt === 'rowan') {
      _paintRowan(gameState, pv, _giTouched || gameState.hole < (gameState.log?.length ?? 0));
    } else if (fmt === 'wolf') {
      _paintWolf(gameState, pv, _giTouched || gameState.hole < (gameState.log?.length ?? 0));
    } else if (fmt === 'daytona' || fmt === 'shamble') {
      _paintOwnGames(gameState, pv, _giTouched || gameState.hole < (gameState.log?.length ?? 0));
    } else if (fmt === 'betterball' || fmt === 'csm') {
      const nets = e.nets ?? [];
      const totals = pairTotalsMode(gameState);
      const useNet = totals ? totals === 'stroke' : fmt === 'betterball' || combinedScoreUsesNet(gameState);
      const tot = e.sideScores ?? (fmt === 'betterball' ? [e.bbA?.net, e.bbB?.net] : [e.totalA, e.totalB]);
      const each = totals === 'stableford' ? e.sbPts : nets, counting = betterBallCounting(each, totals !== 'stableford');
      [0, 1].forEach(side => {
        const card = document.querySelector(`.pair-card[data-side="${side}"]`);
        if (!card) return;
        card.classList.toggle('is-winning', side === 0 ? e.result > 0 : e.result < 0);
        const now = useNet ? `Net ${tot[side]}` : _pl(tot[side], 'pt'), sum = totals && (totals === 'stroke' ? gameState.teamNets : gameState.teamPts)?.[side];
        // On totals, the big figure is the one the banner is worked out from, and this hole's score is under it
        card.querySelector('.pair-total').innerHTML = !totals ? `${now} this hole` : `Total ${totals === 'stroke' ? `${sum ?? 0} net` : _pl(sum ?? 0, 'pt')}<small>${now} this hole</small>`;
        [side * 2, side * 2 + 1].forEach(pi => {
          const c = card.querySelector(`[data-counts="${pi}"]`);
          if (c) c.hidden = fmt !== 'betterball' || counting[side] !== pi;
        });
      });
    } else if (_isPairScored(gameState)) {
      ['A', 'B'].forEach((l, side) => document.querySelector(`.gi-card[data-pair="${l}"]`)
        ?.classList.toggle('is-winning', side === 0 ? e.result > 0 : e.result < 0));
    } else if (fmt === 'best2') {
      gameState.names.forEach((_, pi) => {
        const c = document.querySelector(`[data-counts="${pi}"]`);
        if (c) c.hidden = !best2Counting(e.holePts).includes(pi);
      });
    }
  }

  const editing = gameState.hole < (gameState.log?.length ?? 0);
  if (pv && (_giTouched || editing)) {
    const after   = _standing(pv.state);
    const outcome = _holeOutcome(pv.state, pv.entry);
    titleEl.textContent = outcome || after.title;
    subEl.textContent   = editing ? (gameState.format === 'rowan' ? `With this change: ${after.title}` : 'Editing a played hole') : _ownGameSub(pv) ?? (outcome ? after.title : `After this hole`);
  } else {
    titleEl.textContent = now.title;
    subEl.textContent   = now.sub;
  }
}

// The line under the hole's outcome where the game has something better to say than the standing
function _ownGameSub({ state, entry: e }) {
  if (state.format === 'wolf') {
    const next = wolfOnHole(state, state.log.length);
    return next ? `Hole ${state.log.length + 1 + (state.holeOffset ?? 0)}: ${_firstName(state, next.wolf)} is the Wolf` : _standing(state).title;
  }
  if (state.format === 'rowan') return _rowanNext(state, e);
  if (state.format === 'daytona') return e.result ? [...e.sideScores].sort((a, b) => b - a).map(n => String(n).padStart(2, '0')).join(' minus ') : null;
  if (!isBestTwoTeam(state) || state.format !== 'shamble') return null;
  const owed = state.minDrives ? drivesUsed(state).map((n, i) => [i, state.minDrives - n]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]) : [];
  return owed.length ? `Drives to find: ${owed.map(([i, n]) => `${_firstName(state, i)} ${n}`).join(', ')}` : _standing(state).sub;
}

function renderGameTopBar() {
  const T = gameState.tourn;
  document.getElementById('game-course-name').textContent = T ? T.name : _gameTitle(gameState);
  document.getElementById('game-sub').innerHTML = `${_roundTee(gameState)} ${_esc((T ? [T.rounds > 1 ? `Round ${T.round}` : '', `${T.cup ? 'Match' : 'Group'} ${T.group.slice(1)}`, T.cup?.game ?? _gameTitle(gameState), _gameNote(gameState)] : [_gameNote(gameState), gameState.courseName]).filter(Boolean).join(' · '))}`;

  document.getElementById('game-sub').classList.toggle('is-long', (gameState.teeName ?? '').length > 14);   // a long tee name gets a line of its own
  const prov = document.getElementById('game-prov');
  prov.hidden = !_isProv(gameState.courseCard);
  prov.textContent = BADGE;

  // Show game code pill if we have one
  const codePill = document.getElementById('game-code-pill');
  if (codePill) {
    let code = null;
    try { code = localStorage.getItem('lb-game-code'); } catch {}
    codePill.textContent   = code || '';
    codePill.style.display = code ? '' : 'none';
  }
}

// The setup choice that matters most while scoring
function _gameNote(gs) {
  if (gs.format === 'daytona') return `Birdie flip ${gs.daytonaFlip === false ? 'off' : 'on'}`;
  if (gs.format === 'wolf') return gs.wolfGross ? 'Gross scores' : '';
  if (gs.format === 'rowan') return `${gs.rowanTwoUp ? 'Two-up' : 'Standard'}${gs.rowanGross ? ', gross' : ''}`;
  if (gs.format !== 'shamble') return '';
  return isShamblePairs(gs) ? (gs.shambleCount === 2 ? 'Both count' : 'Best 1 counts') : gs.names.length > 2 ? 'Best 2 count' : 'Both count';
}

function _gameTitle(gs) {
  if (gs.format === 'wolf') return `Wolf, ${gs.names?.length} players`;
  if (gs.format === 'shamble') return isShamblePairs(gs) ? 'Shamble 2 vs 2' : 'Shamble';
  const mode = { match: 'Match Play', stableford: 'Stableford', stroke: 'Stroke Play' };
  if (gs.format === 'texas') return `Scramble${_is2v2Scramble(gs) ? ' 2 vs 2' : ''} · ${mode[gs.texasScoringFmt ?? 'stableford']}`;
  if (['foursomes', 'greensomes'].includes(gs.format) || gs.pairTotals) return `${fmtLabel(gs.format).replace(/^(Pairs|Team)\s*—\s*/, '')} · ${mode[_teamMode(gs)]}`;
  return fmtLabel(gs.format).replace(/^(Pairs|Team)\s*—\s*/, '');
}

// ----------------------------------------------------------------
// STATUS CARD — match state, skins at stake, chair, team total
// ----------------------------------------------------------------
function renderScoreHeader() {
  const el = document.getElementById('game-status');
  if (!el || !gameState) return;
  const gs = gameState, fmt = gs.format;
  const last = gs.log?.[gs.log.length - 1];
  const lastTxt = last ? `Hole ${last.h1 ?? gs.log.length}: ${_holeOutcome(gs, last)}` : '';
  let title = '', sub = '';

  if (fmt === 'daytona' || fmt === 'shamble') {
    // The pair cards and the summary bar already carry the running totals
  } else if (['match', 'betterball', 'csm'].includes(fmt) || _isPairScored(gs)) {
    const st = _standing(gs);
    title = st.title; sub = st.sub;
  } else if (fmt === 'skins') {
    const pot = gs.pot ?? 1;
    const done = (gs.log?.length ?? 0) >= (gs.numHoles ?? 18);
    title = done ? _standing(gs).title : pot > 1 ? `${pot} skins on this hole` : '1 skin on this hole';
    sub   = !done && pot > 1 ? `${_pl(pot - 1, 'skin')} carried over` : lastTxt;
  } else if (fmt === 'itc') {
    title = gs.chair != null ? `${_firstName(gs, gs.chair)} is in the chair` : 'The chair is empty';
    sub   = lastTxt || 'Win a hole outright to take it';
  } else if (fmt === 'best2' || _isTeamScramble(gs)) {
    const st = _standing(gs);
    title = st.title; sub = st.sub;
  }
  const overall = tourneyFlow.forRound(gs), ahead = _pairColours(gs) && title ? _standing(gs).side : null;
  ['a', 'b'].forEach((k, i) => el.classList.toggle(`is-${k}`, !overall && ahead === i));
  el.classList.toggle('is-tourn', !!overall);
  ['blue', 'red'].forEach(k => el.classList.toggle(`is-${k}`, overall?.side === k));
  document.getElementById('screen-game').classList.toggle('is-cup', !!gs.tourn?.cup);
  if (overall) {
    el.innerHTML = `<button type="button" id="game-overall"><span><b>${_esc(overall.title)}</b><small>${_esc(overall.sub)}</small></span><em class="${overall.bad ? 'is-bad' : overall.wait ? 'is-wait' : ''}">${_esc(overall.sent)}</em></button>`;
    el.style.display = '';
    document.getElementById('game-overall').addEventListener('click', () => tourneyFlow.boardFor(gs.tourn.code));
    return;
  }
  el.innerHTML = title ? `<b>${_esc(title)}</b><small>${_esc(sub)}</small>` : '';
  el.style.display = title ? '' : 'none';
}
// Two pairs, each with its own colour. A Ryder Cup match has the teams' colours instead.
const _pairColours = gs => !gs.tourn?.cup && isPairsGame(gameOfRound(gs)) && gs.names?.length === 4;

// ----------------------------------------------------------------
// HOLE PANEL
// ----------------------------------------------------------------
function renderHolePanel() {
  _holeTouched = false;
  const h     = gameState.hole;
  const total = gameState.numHoles ?? 18;

  if (h >= total) { showEndRound(); return; }

  const si     = gameState.si[h];
  const par    = gameState.par[h];
  const dispH  = holeNo(gameState, h);
  const fmt    = gameState.format;

  document.getElementById('game-hole-num').textContent = dispH;

  const isLdHole  = (gameState.longestDriveHoles ?? []).includes(dispH);
  const isNtpHole = (gameState.nearestPinHoles   ?? []).includes(dispH);
  const played    = gameState.log?.length ?? 0;
  const editing   = h < played;

  document.getElementById('game-hole-si').innerHTML = `<b>Par ${par}</b><span>SI ${si}</span>`;
  document.getElementById('btn-hole-nav').innerHTML = Array.from({ length: total }, (_, i) =>
    `<i class="${i === h ? 'is-now' : i < played ? 'is-done' : ''}"></i>`).join('');
  const holeSubEl = document.getElementById('game-hole-sub');
  if (holeSubEl) {
    holeSubEl.textContent = editing && !_amendMode ? `Editing hole ${dispH}. Save to recalculate the round.`
      : isLdHole ? 'Longest Drive hole' : isNtpHole ? 'Nearest the Pin hole' : '';
    holeSubEl.classList.toggle('is-editing', editing);
  }

  const backBtn = document.getElementById('btn-amend-scores');
  if (backBtn) backBtn.disabled = h === 0;

  // scorerProfileId === undefined  → legacy round, fall back to organiser check
  // scorerProfileId === null        → guest scorer, no logged-in user gets scorer UI  
  // scorerProfileId === '__unclaimed__' → nobody claimed yet, show "Become Scorer" button
  // scorerProfileId === string      → only that profile gets scorer UI
  const scorerPid    = gameState?.scorerProfileId;
  const userIsScorer = scorerPid === undefined
    ? (!gameState?.organiserId || gameState.organiserId === currentUser?.id)
    : (scorerPid !== '__unclaimed__' && scorerPid !== null && scorerPid === currentUser?.id);

  // Resend Invites — only the round organiser (who sent the original invites) sees this,
  // and only when there's more than one group (otherwise nobody to invite).
  const isOrganiser    = gameState?.organiserId && gameState.organiserId === currentUser?.id;
  const hasOtherGroups = (gameState?.allGroupStates?.length ?? 1) > 1;
  toggle('btn-resend-invites', !!(isOrganiser && hasOtherGroups));

  const inputsEl = document.getElementById('game-inputs');
  inputsEl.innerHTML = '';
  // 1–2 players: big cards. 3+: compact one-row cards so the hole fits on one screen.
  const roomy = (gameState.names?.length ?? 0) <= 2 && !_isTeamScramble(gameState);
  document.getElementById('btn-record-hole').style.display = '';

  const recordBtn  = document.getElementById('btn-record-hole');
  const backHoleBtn = document.getElementById('btn-amend-scores');

  if (recordBtn) {
    const isPast = h < (gameState.log?.length ?? 0);
    recordBtn.textContent = isPast ? 'Save change' : (h === total - 1 ? 'Finish round' : 'Next hole →');
    recordBtn.disabled = _wolfChoosing();
    if (recordBtn.disabled) recordBtn.textContent = 'Scores';
  }

  if (!userIsScorer) {
    const isUnclaimed = scorerPid === '__unclaimed__' || !scorerPid;
    const iClaimed    = false; // current user is watcher

    inputsEl.innerHTML = `
      <div class="empty-card">
        <b>You are watching this round</b>
        <p>${isUnclaimed ? 'Nobody is scoring yet. Take over if you are keeping the card.' : 'Someone else is keeping the card.'}</p>
        <div id="btn-scorer-claim-wrap">
          <button id="btn-claim-scorer" class="btn btn-primary" style="width:100%;" ${isUnclaimed ? '' : 'disabled'}>${isUnclaimed ? 'I am the scorer' : 'Scorer already chosen'}</button>
        </div>
      </div>`;

    document.getElementById('btn-claim-scorer')?.addEventListener('click', async () => {
      gameState.scorerProfileId = currentUser.id;
      if (gameState.allGroupStates?.length > 1) {
        const idx = gameState.allGroupStates.findIndex(s => s.groupNumber === gameState.groupNumber);
        if (idx >= 0) gameState.allGroupStates[idx].scorerProfileId = currentUser.id;
      }
      // Update round_players so RLS lets this scorer write game_state to the DB.
      // Fire-and-forget — if it fails the save will still work if organiser is
      // the RLS subject, or will surface its own error on next record attempt.
      roundPlayerClaimScorer(roundId, currentUser.id).catch(err =>
        console.warn('[claim-scorer] round_players update failed:', err)
      );
      await saveRoundState();
      renderHolePanel(); // re-render into scorer mode
    });

    if (recordBtn)   recordBtn.style.display   = 'none';
    if (backHoleBtn) backHoleBtn.style.display  = 'none';
    const _ar = document.getElementById('game-action-row');
    if (_ar) { _ar.style.display = 'none'; _ar.classList.add('hidden'); }
    return;
  }

  // ── Scorer mode — show Pass scoring button ───────────────────────
  // Restore buttons
  if (recordBtn)   recordBtn.style.display   = '';
  if (backHoleBtn) backHoleBtn.style.display  = '';

  const isFoursome      = fmt === 'foursomes' || fmt === 'greensomes'
    || _is2v2Scramble(gameState);
  const isTexas         = fmt === 'texas';
  const isGroupScramble = fmt === 'groupscramble';

  if (!editing) inputsEl.insertAdjacentHTML('beforeend', _driveWarning(gameState));
  const shambleDrive = t => _drivePickerHtml('shamble-drive-btn', _shambleTeams(gameState)[t], gameState.log?.[h]?.drives?.[t] ?? -1, par, String(t));

  if (isGroupScramble || (isTexas && !isFoursome)) {
    // One ball per team: one score, then whose drive was used
    const teamHcp    = gameState.teamHcp ?? 0;
    const existEntry = gameState.log[h];
    const existGross = existEntry?.gross ?? null;
    const teamExtra  = strokesOnHole(teamHcp, si);
    const asPts      = isGroupScramble || (gameState.texasScoringFmt ?? 'stableford') !== 'stroke';
    const start      = existGross ?? par;

    const row = document.createElement('div');
    row.className = 'gi-row gi-card gi-team';
    row.innerHTML = `
      <div class="gi-main">
        <div class="gi-id">
          <div class="gi-name">${_esc(_listNames(gameState.names.map((_, i) => _firstName(gameState, i))))}</div>
          <div class="gi-hcp">Team handicap ${teamHcp}</div>
          <div class="gi-line">${asPts ? _runningScore(gameState.texasPts ?? 0, 'pts') : _runningScore(gameState.grossTotal ?? 0, 'gross')}${_shotBadge(teamExtra)}</div>
        </div>
        ${_stepperHtml('cv-team', start, _netCaption(start, par, teamExtra, false, asPts))}
      </div>
      ${_drivePickerHtml('texas-driver-btn', gameState.names.map((_, i) => i), existEntry?.driverIdx ?? -1, par)}`;
    inputsEl.appendChild(row);

    const setTeam = (val) => {
      const el = row.querySelector('#cv-team');
      el.dataset.value = String(val);
      el.querySelector('b').textContent    = String(val);
      el.querySelector('span').textContent = _netCaption(val, par, teamExtra, false, asPts);
      _giTouched = true;
      _refreshHoleSummary();
    };
    _wireStepper(row, 'cv-team', 1, _maxScore(par, teamExtra), setTeam, () => openTeamScorePicker(h, par, teamExtra, setTeam));

    row.querySelectorAll('.texas-driver-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        row.querySelectorAll('.texas-driver-btn').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

  } else if (isFoursome) {
    const fmtGs   = gameState.format;
    const tsMode  = _teamMode(gameState);
    const isMatch = tsMode === 'match';
    const isTeamSb = tsMode === 'stableford';

    // Pair handicaps. Scramble match play stores the two team allowances directly in
    // matchHandicaps[0..1]; foursomes and greensomes store four individual handicaps.
    const mh  = gameState.matchHandicaps ?? [];
    const raw = fmtGs === 'texas'
      ? [mh[0] ?? 0, mh[1] ?? 0]
      : [[0, 1], [2, 3]].map(([a, b]) => fmtGs === 'greensomes'
          ? greensomesPairHandicap(mh[a] ?? 0, mh[b] ?? 0, gameState.rulesVersion ?? 0)
          : foursomedPairHandicap(mh[a] ?? 0, mh[b] ?? 0));
    const low       = isMatch && fmtGs !== 'texas' ? Math.min(...raw) : 0;
    const allowance = raw.map(v => v - low);
    const scrMatch  = isScrambleMatch(gameState), pairHcps = gameState.pairHcps;
    _concede = gameState.log?.[h]?.conceded ?? null;

    ['A', 'B'].forEach((label, side) => {
      const p0 = side * 2, p1 = p0 + 1;
      const existingEntry = gameState.log?.[h];
      const existGross    = existingEntry?.grosses?.[side];
      const isPickup      = existingEntry?.pairPickups?.[side] ?? false;
      const start = existGross ?? par;
      const extra = scrMatch ? pairShotsOnHole(gameState, side, h) : strokesOnHole(allowance[side], si);

      const running = isTeamSb ? _runningScore(gameState.teamPts?.[side] ?? 0, 'pts')
        : isMatch ? '' : _runningScore(gameState.teamNets?.[side] ?? 0, 'net');
      const hcpTxt = scrMatch && pairHcps
        ? `Pair handicap ${pairHcps[side]}${allowance[side] ? `, gets ${_pl(allowance[side], 'shot')}` : ''}`
        : scrMatch ? (allowance[side] ? `Receives ${_pl(allowance[side], 'shot')}` : 'Plays off scratch')
        : `Pair handicap ${raw[side]}`;

      const driver = existingEntry?.grosses?.[2 + side] ?? -1;
      const row = document.createElement('div');
      row.className = 'gi-row gi-card gi-team';
      row.dataset.extra = String(extra);
      row.dataset.par   = String(par);
      row.dataset.pair  = label;
      row.innerHTML = `
        <div class="gi-main">
          <div class="gi-id">
            <div class="gi-name">${_esc(_sideName(gameState, side))}</div>
            <div class="gi-hcp">${hcpTxt}</div>
            <div class="gi-line">${running}${scrMatch && !extra ? '' : _shotBadge(extra)}</div>
          </div>
          ${_stepperHtml(`cv-pair-${label}`, start, _netCaption(start, par, extra, isPickup, isTeamSb), isPickup)}
        </div>
        ${_drivePickerHtml('pair-driver-btn', [p0, p1], driver, par, label)}
        ${fmtGs === 'greensomes' ? `<div class="gi-next-shot" data-next="${label}"></div>` : ''}`;
      inputsEl.appendChild(row);

      _wireStepper(row, `cv-pair-${label}`, 1, _maxScore(par, extra),
        v => setPairScoreValue(label, h, par, v, false),
        () => openPairScorePicker(label, h, par, extra));

      const showNext = () => {
        const el = row.querySelector('.gi-next-shot');
        if (!el) return;
        const d = row.querySelector('.pair-driver-btn.active');
        const other = d && (parseInt(d.dataset.pi, 10) === p0 ? p1 : p0);
        el.innerHTML = d ? `<b>${_esc(_firstName(gameState, other))} plays the 2nd shot</b>, then take turns.` : '';
        el.hidden = !d;
      };
      row.querySelectorAll('.pair-driver-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const was = btn.classList.contains('active');
          row.querySelectorAll('.pair-driver-btn').forEach(b => b.classList.remove('active'));
          if (!was) btn.classList.add('active');
          showNext();
        });
      });
      showNext();
    });
    if (scrMatch) {
      inputsEl.insertAdjacentHTML('beforeend', '<div class="gi-warn gi-concede" id="concede-note" hidden></div><button type="button" class="gi-pickup-btn" id="btn-concede">Concede hole…</button>');
      document.getElementById('btn-concede').addEventListener('click', _askConcede);
      _paintConcede();
    }

  } else if (isOwnBallPairs(gameState)) {
    // Two pairs: one card per pair, both players inside
    [0, 1].forEach(side => {
      const card = document.createElement('div');
      card.className = `pair-card${fmt === 'shamble' ? ' has-drive' : ''}`;
      card.dataset.side = String(side);
      card.innerHTML = `<div class="pair-head"><b>${_esc(_sideName(gameState, side))}</b><span class="pair-total"></span></div>${fmt === 'shamble' ? `<div class="pair-drive">${shambleDrive(side)}</div>` : ''}`;
      [side * 2, side * 2 + 1].forEach(pi => {
        if (gameState.names[pi]) card.appendChild(makePlayerInputRow(pi, h, par));
      });
      if (fmt === 'daytona') card.insertAdjacentHTML('beforeend', '<div class="pair-number"></div>');
      inputsEl.appendChild(card);
    });
  } else if (fmt === 'wolf') {
    _renderWolfHole(inputsEl, h, par);
  } else if (fmt === 'rowan') {
    _renderRowanHole(inputsEl, h, par);
  } else {
    if (fmt === 'shamble') inputsEl.insertAdjacentHTML('beforeend', `<div class="team-drive">${shambleDrive(0)}</div>`);
    gameState.names.forEach((_, pi) => {
      inputsEl.appendChild(makePlayerInputRow(pi, h, par));
    });
  }
  inputsEl.querySelectorAll('.shamble-drive-btn').forEach(btn => btn.addEventListener('click', () => {
    btn.closest('.drive-row').querySelectorAll('.shamble-drive-btn').forEach(b => b.classList.toggle('active', b === btn));
    _giTouched = true;
    _refreshHoleSummary();
  }));

  if (gameState.tourn?.cup) {   // Blue's card first, then Red's
    const cards = [...inputsEl.children].filter(el => el.querySelector('.gi-name'));
    cards.forEach((el, i) => el.classList.add(i < cards.length / 2 ? 'is-side-blue' : 'is-side-red'));
  } else if (_pairColours(gameState)) {   // the colours the pairs were given in setup
    inputsEl.querySelectorAll('.pair-card[data-side], .gi-team[data-pair]').forEach(el => el.classList.add(el.dataset.side === '0' || el.dataset.pair === 'A' ? 'is-side-a' : 'is-side-b'));
  }
  if (!roomy && !_wolfChoosing()) {
    const hint = document.createElement('div');
    hint.className = 'gi-hint';
    hint.textContent = _isTeamScramble(gameState) ? 'Tap the score to pick a number.' : isScrambleMatch(gameState) ? 'Tap a score to pick a number.' : 'Tap a score to pick a number or pick up.';
    inputsEl.appendChild(hint);
  }
  _giTouched = false;
  if (_wolfHeld && !_wolfChoosing()) {   // put back what was entered before the choice was changed
    if (_wolfHeld.round === roundId && _wolfHeld.h === h) _wolfHeld.scores.forEach(([v, up], i) => setScoreValue(i, h, par, v, up));
    _wolfHeld = null;
  }
  _refreshHoleSummary();

  // ── Longest Drive / Nearest the Pin marking card ──────────────────
  if ((isLdHole || isNtpHole) && userIsScorer) {
    inputsEl.appendChild(buildLdNtpCard(dispH, isLdHole ? 'ld' : 'ntp'));
  }

  // Wire permanent Change Scorer button
  const passBtn = document.getElementById('btn-pass-scorer');
  if (passBtn) {
    passBtn.onclick = async () => {
      gameState.scorerProfileId = '__unclaimed__';
      if (gameState.allGroupStates?.length > 1) {
        const idx = gameState.allGroupStates.findIndex(s => s.groupNumber === gameState.groupNumber);
        if (idx >= 0) gameState.allGroupStates[idx].scorerProfileId = '__unclaimed__';
      }
      await saveRoundState();
      renderHolePanel();
    };
  }
}

// ────────────────────────────────────────────────────────────────
// LONGEST DRIVE / NEAREST THE PIN — marking UI
// ────────────────────────────────────────────────────────────────

function buildLdNtpCard(holeNum, kind) {
  const resultsKey = kind === 'ld' ? 'ldResults' : 'ntpResults';
  const existing   = gameState[resultsKey]?.[holeNum];
  const card = document.createElement('div');
  card.style.cssText = `margin-top:0.85rem;padding:0.85rem;border-radius:var(--radius-sm);
    background:${kind === 'ld' ? 'rgba(6,122,69,0.08)' : 'rgba(91,163,217,0.08)'};
    border:1.5px solid ${kind === 'ld' ? 'var(--gold-border)' : 'var(--blue-border)'};`;

  // ── NTP: unchanged single-button flow ──────────────────────────────
  if (kind === 'ntp') {
    const title = 'Nearest the Pin';
    if (existing) {
      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <div>
            <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;">${title}</div>
            <div style="font-size:0.9rem;font-weight:700;color:var(--muted2);margin-top:2px;">
              ${existing.playerName} — <span style="color:var(--blue);font-weight:800;">${existing.cm} cm</span>
            </div>
          </div>
          <button class="btn btn-outline ld-ntp-remark" style="padding:0.5rem 0.9rem;font-size:0.85rem;">Re-mark</button>
        </div>`;
      card.querySelector('.ld-ntp-remark')?.addEventListener('click', () => openLdNtpMarkModal(holeNum, 'ntp'));
    } else {
      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;">${title}</div>
          <button class="btn btn-green ld-ntp-mark" style="padding:0.55rem 1rem;font-size:0.9rem;font-weight:800;">Mark</button>
        </div>`;
      card.querySelector('.ld-ntp-mark')?.addEventListener('click', () => openLdNtpMarkModal(holeNum, 'ntp'));
    }
    return card;
  }

  // ── LD: two-button inline flow ─────────────────────────────────────
  // Tee position persists in gameState.ldTeePos[holeNum] across re-renders.
  const teePos    = gameState.ldTeePos?.[holeNum] ?? null;
  const teeMarked = !!teePos;
  const titleEl   = `<div style="font-family:var(--font-ui);font-weight:800;font-size:1.05rem;margin-bottom:0.65rem;">Longest Drive</div>`;

  if (existing) {
    // Fully recorded — show result + re-mark
    card.innerHTML = `
      ${titleEl}
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <div style="font-size:0.9rem;font-weight:700;color:var(--muted2);">
          ${existing.playerName} — <span style="color:var(--gold);font-weight:800;">${existing.yards} yds</span>
        </div>
        <button class="btn btn-outline ld-remark" style="padding:0.4rem 0.75rem;font-size:0.82rem;">Re-mark</button>
      </div>`;
    card.querySelector('.ld-remark')?.addEventListener('click', () => {
      gameState.ldResults = gameState.ldResults ?? {};
      delete gameState.ldResults[holeNum];
      gameState.ldTeePos  = gameState.ldTeePos  ?? {};
      delete gameState.ldTeePos[holeNum];
      renderHolePanel();
    });
    return card;
  }

  // Two side-by-side buttons
  const teeStyle = teeMarked
    ? 'background:transparent;border:2.5px solid var(--green);color:var(--green);box-shadow:0 0 0 4px rgba(76,175,118,0.2);'
    : 'background:var(--green);border:2px solid var(--green);color:#fff;';
  const ballStyle = teeMarked
    ? 'background:var(--lime);border:2px solid var(--gold);color:#000;cursor:pointer;'
    : 'background:var(--surface2);border:2px solid var(--border);color:var(--muted);opacity:0.45;cursor:not-allowed;';
  const statusTxt = teeMarked
    ? `<div style="font-size:0.72rem;color:var(--green);font-weight:700;margin-top:0.5rem;text-align:center;">Tee position locked ✓ — walk to the ball, then tap "At Long Drive Ball"</div>`
    : `<div style="font-size:0.72rem;color:var(--muted);margin-top:0.5rem;text-align:center;">Stand at the tee box and tap "Mark Tee Position"</div>`;

  card.innerHTML = `
    ${titleEl}
    <div style="display:flex;gap:0.5rem;">
      <button id="ld-btn-tee" style="flex:1;padding:0.75rem 0.4rem;border-radius:var(--radius-sm);
        font-family:var(--font-ui);font-weight:800;font-size:0.9rem;
        text-align:center;transition:all 0.2s;${teeStyle}">
        ${teeMarked ? '✓ Tee Marked' : 'Mark Tee Position'}
      </button>
      <button id="ld-btn-ball" ${!teeMarked ? 'disabled' : ''} style="flex:1;padding:0.75rem 0.4rem;border-radius:var(--radius-sm);
        font-family:var(--font-ui);font-weight:800;font-size:0.9rem;
        text-align:center;transition:all 0.2s;${ballStyle}">
        At Long Drive Ball
      </button>
    </div>
    ${statusTxt}`;

  // Mark Tee Position
  card.querySelector('#ld-btn-tee')?.addEventListener('click', () => {
    if (teeMarked) {
      // Tap again to reset tee
      gameState.ldTeePos = gameState.ldTeePos ?? {};
      delete gameState.ldTeePos[holeNum];
      renderHolePanel();
      return;
    }
    const btn = card.querySelector('#ld-btn-tee');
    btn.textContent = 'Locating…';
    btn.disabled    = true;
    if (_ldWatchId != null) { navigator.geolocation?.clearWatch(_ldWatchId); _ldWatchId = null; }
    _ldWatchId = captureGpsPosition((pos) => {
      _ldWatchId = null;
      gameState.ldTeePos = gameState.ldTeePos ?? {};
      gameState.ldTeePos[holeNum] = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy };
      renderHolePanel();
    }, null);
  });

  // At Long Drive Ball — open player picker then GPS-capture ball position
  card.querySelector('#ld-btn-ball')?.addEventListener('click', () => {
    if (!teeMarked) return;
    openLdBallModal(holeNum, teePos);
  });

  return card;
}

// LD ball modal — pick the player whose ball it is, then GPS-capture position
function openLdBallModal(holeNum, teePos) {
  const modal = document.getElementById('modal-ld-ntp-mark');
  if (!modal) return;
  modal.dataset.holeNum = holeNum;
  modal.dataset.kind    = 'ld';

  document.getElementById('ld-ntp-modal-title').textContent = 'Longest Drive — Whose ball?';
  document.getElementById('ld-ntp-value-section').classList.add('hidden');
  document.getElementById('ld-ntp-gps-section').classList.add('hidden');
  document.getElementById('ld-ntp-gps-status').textContent = '';
  modal.dataset.selectedPi = '';

  const playerWrap = document.getElementById('ld-ntp-player-list');
  playerWrap.innerHTML = gameState.names.map((name, pi) => `
    <button class="ld-ntp-player-btn" data-pi="${pi}"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:0.65rem 0.85rem;
             background:var(--surface2);border:1.5px solid var(--border);border-radius:var(--radius-sm);
             margin-bottom:0.4rem;font-family:var(--font-ui);font-weight:700;
             font-size:1.05rem;text-align:left;cursor:pointer;">
      <span class="dot" style="background:${pHex(pi)};"></span>${name}
    </button>`).join('');

  // Remove any leftover confirm button from a previous open
  document.getElementById('ld-ball-confirm-btn')?.remove();
  const confirmBtn = document.createElement('button');
  confirmBtn.id          = 'ld-ball-confirm-btn';
  confirmBtn.className   = 'btn btn-green';
  confirmBtn.style.cssText = 'width:100%;padding:0.85rem;font-weight:800;font-size:1.05rem;margin-top:0.5rem;display:none;';
  confirmBtn.textContent = 'Confirm & Mark Ball Position';
  playerWrap.after(confirmBtn);

  playerWrap.querySelectorAll('.ld-ntp-player-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playerWrap.querySelectorAll('.ld-ntp-player-btn').forEach(b => {
        b.style.borderColor = 'var(--border)'; b.style.background = 'var(--surface2)';
      });
      btn.style.borderColor = 'var(--gold-border)';
      btn.style.background  = 'rgba(6,122,69,0.1)';
      modal.dataset.selectedPi = btn.dataset.pi;
      confirmBtn.style.display = '';
    });
  });

  confirmBtn.addEventListener('click', () => {
    const pi = parseInt(modal.dataset.selectedPi, 10);
    if (isNaN(pi)) { _tell('Please select a player first.'); return; }
    confirmBtn.textContent = 'Locating ball…';
    confirmBtn.disabled    = true;

    // Show GPS status below
    document.getElementById('ld-ntp-gps-section').classList.remove('hidden');
    document.getElementById('ld-ntp-gps-step1').classList.add('hidden');
    document.getElementById('ld-ntp-gps-step2').classList.add('hidden');
    document.getElementById('ld-ntp-gps-result').classList.add('hidden');
    const statusEl = document.getElementById('ld-ntp-gps-status');
    if (statusEl) statusEl.textContent = 'Locating… hold still';

    if (_ldWatchId != null) { navigator.geolocation?.clearWatch(_ldWatchId); _ldWatchId = null; }
    _ldWatchId = captureGpsPosition(async (pos) => {
      _ldWatchId = null;
      const yards = gpsDistanceYards(teePos.lat, teePos.lng, pos.lat, pos.lng);

      gameState.ldResults = gameState.ldResults ?? {};
      gameState.ldResults[holeNum] = {
        playerIdx:  pi, playerName: gameState.names[pi], yards,
        lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy,
        markedBy: currentUser?.id ?? null, ts: new Date().toISOString(),
      };
      // Clear tee pos now consumed
      if (gameState.ldTeePos) delete gameState.ldTeePos[holeNum];

      if (gameState.allGroupStates?.length > 1) {
        const idx = gameState.allGroupStates.findIndex(s => s.groupNumber === gameState.groupNumber);
        if (idx >= 0) {
          gameState.allGroupStates[idx].ldResults = gameState.ldResults;
          gameState.allGroupStates[idx].ldTeePos  = gameState.ldTeePos;
        }
      }
      await saveRoundState();
      modal.classList.remove('open');
      renderHolePanel();
    }, 'ld-ntp-gps-status');
  });

  modal.classList.add('open');
}

// NTP player + cm entry modal (LD now uses openLdBallModal instead)
function openLdNtpMarkModal(holeNum, kind) {
  const modal = document.getElementById('modal-ld-ntp-mark');
  if (!modal) return;
  modal.dataset.holeNum = holeNum;
  modal.dataset.kind    = kind;

  document.getElementById('ld-ntp-modal-title').textContent = 'Mark Nearest the Pin';

  const playerWrap = document.getElementById('ld-ntp-player-list');
  playerWrap.innerHTML = gameState.names.map((name, pi) => `
    <button class="ld-ntp-player-btn" data-pi="${pi}"
      style="display:flex;align-items:center;gap:8px;width:100%;padding:0.65rem 0.85rem;
             background:var(--surface2);border:1.5px solid var(--border);border-radius:var(--radius-sm);
             margin-bottom:0.4rem;font-family:var(--font-ui);font-weight:700;font-size:1.05rem;
             text-align:left;">
      <span class="dot" style="background:${pHex(pi)};"></span>${name}
    </button>`).join('');

  document.getElementById('ld-ntp-value-section').classList.add('hidden');
  document.getElementById('ld-ntp-gps-section').classList.add('hidden');
  modal.dataset.selectedPi = '';

  playerWrap.querySelectorAll('.ld-ntp-player-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      playerWrap.querySelectorAll('.ld-ntp-player-btn').forEach(b => {
        b.style.borderColor = 'var(--border)'; b.style.background = 'var(--surface2)';
      });
      btn.style.borderColor = 'var(--gold-border)'; btn.style.background = 'rgba(6,122,69,0.1)';
      modal.dataset.selectedPi = btn.dataset.pi;
      document.getElementById('ld-ntp-value-section').classList.remove('hidden');
      document.getElementById('ld-ntp-cm-input').value = '';
      document.getElementById('ld-ntp-cm-input').focus();
    });
  });

  modal.classList.add('open');
}

document.getElementById('ld-ntp-modal-close')?.addEventListener('click', () => {
  if (_ldWatchId != null) { navigator.geolocation?.clearWatch(_ldWatchId); _ldWatchId = null; }
  document.getElementById('modal-ld-ntp-mark')?.classList.remove('open');
});

// ── NTP: manual cm entry ───────────────────────────────────────────
document.getElementById('ld-ntp-cm-save')?.addEventListener('click', async () => {
  const modal = document.getElementById('modal-ld-ntp-mark');
  const pi    = parseInt(modal.dataset.selectedPi, 10);
  const cm    = parseInt(document.getElementById('ld-ntp-cm-input').value, 10);
  if (isNaN(pi)) { _tell('Select a player first.'); return; }
  if (isNaN(cm) || cm < 0) { _tell('Enter a valid distance in cm.'); return; }

  const holeNum = parseInt(modal.dataset.holeNum, 10);
  gameState.ntpResults = gameState.ntpResults ?? {};
  gameState.ntpResults[holeNum] = {
    playerIdx: pi, playerName: gameState.names[pi], cm,
    markedBy: currentUser?.id ?? null, ts: new Date().toISOString(),
  };
  if (gameState.allGroupStates?.length > 1) {
    const idx = gameState.allGroupStates.findIndex(s => s.groupNumber === gameState.groupNumber);
    if (idx >= 0) gameState.allGroupStates[idx].ntpResults = gameState.ntpResults;
  }
  await saveRoundState();
  modal.classList.remove('open');
  renderHolePanel();
});

// _ldWatchId tracks the active geolocation watcher so it can be cancelled
// if the user closes the modal or navigates away mid-capture.
let _ldWatchId = null;

function captureGpsPosition(onAccurate, statusElId) {
  const statusEl = statusElId ? document.getElementById(statusElId) : null;
  if (!navigator.geolocation) {
    if (statusEl) statusEl.textContent = 'GPS not available on this device.';
    return null;
  }
  if (statusEl) statusEl.textContent = 'Locating… hold still';
  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const acc = pos.coords.accuracy;
      if (statusEl) statusEl.textContent = `Accuracy: ${Math.round(acc)}m${acc <= 10 ? ' ✓' : ' — waiting for better signal…'}`;
      if (acc <= 10) {
        navigator.geolocation.clearWatch(watchId);
        onAccurate({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: acc });
      }
    },
    (err) => { if (statusEl) statusEl.textContent = 'Could not get GPS position: ' + err.message; },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
  );
  return watchId;
}


// ── Scoring card helpers ─────────────────────────────────────────
// Shots received on this hole: a solid badge, or plain text when there are none.
function _shotBadge(n) {
  if (!n) return '<span class="gi-shots is-none">No shot</span>';
  if (n < 0) return `<span class="gi-shots is-gives">Gives ${-n}</span>`;
  return `<span class="gi-shots">${_pl(n, 'shot')}</span>`;
}

// A running score with its unit: "12 pts"
const _runningScore = (n, unit) => `<span class="gi-score"><b>${n}</b> ${unit}</span>`;

// Line under the big number: net score, or points in Stableford games.
function _netCaption(gross, par, extra, isPickup, asPts) {
  if (isPickup) return asPts ? 'Picked up · 0 pts' : 'Picked up';
  const net = gross - (extra || 0);
  return asPts ? _pl(Math.max(0, 2 + par - net), 'pt') : `Net ${net}`;
}

const _MINUS_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const _PLUS_SVG  = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';

// minus | number | plus. The number element (#id) holds the score in dataset.value and
// the pick-up flag in dataset.pickup; recordHole() reads both.
function _stepperHtml(id, value, caption, isPickup = false) {
  return `<div class="gi-stepper">
    <button type="button" class="gi-arr gi-arr-dn" aria-label="One less">${_MINUS_SVG}</button>
    <button type="button" id="${id}" class="gi-num${isPickup ? ' is-pickup' : ''}" data-value="${value}" data-pickup="${isPickup ? '1' : '0'}"
      aria-label="Pick a score"><b>${value}</b><span>${caption}</span></button>
    <button type="button" class="gi-arr gi-arr-up" aria-label="One more">${_PLUS_SVG}</button>
  </div>`;
}

// The most either the + button or the list of numbers will go to
const _maxScore = (par, extra) => Math.max(par <= 3 ? 9 : par === 4 ? 10 : 11, par + Math.max(0, extra) + 5);

// touchstart acts at once and suppresses the follow-up click, so quick taps never
// double-fire; _pageScrolling stops a scroll that starts on a button from scoring.
function _wireStepper(row, id, min, max, setVal, openPicker) {
  const cur = () => parseInt(document.getElementById(id)?.dataset?.value, 10);
  const step = d => { const n = cur() + d; if (n >= min && n <= max) setVal(n); };
  [['.gi-arr-dn', -1], ['.gi-arr-up', 1]].forEach(([sel, d]) => {
    const btn = row.querySelector(sel);
    btn.addEventListener('touchstart', e => {
      if (_pageScrolling) return;
      e.preventDefault();
      step(d);
    }, { passive: false });
    btn.addEventListener('click', e => {
      if (e.sourceCapabilities?.firesTouchEvents) return;
      step(d);
    });
  });
  row.querySelector('.gi-num').addEventListener('click', () => { if (!_pickerJustClosed) openPicker(); });
}

// "Whose drive?" buttons with each player's running count, and the quota if one is set.
function _driveCounts(gs) {
  const total = {}, par3 = {};
  const add = (pi, isPar3) => {
    if (pi == null || pi < 0) return;
    total[pi] = (total[pi] ?? 0) + 1;
    if (isPar3) par3[pi] = (par3[pi] ?? 0) + 1;
  };
  (gs.log ?? []).forEach((e, i) => {
    if (!e) return;
    const isPar3 = (e.par ?? gs.par?.[i]) === 3;
    if (e.drives) e.drives.forEach(d => add(d, isPar3));
    else if (_isPairScored(gs)) { add(e.grosses?.[2], isPar3); add(e.grosses?.[3], isPar3); }
    else add(e.driverIdx, isPar3);
  });
  return { total, par3 };
}

// The fewest drives each player must have used, if the round sets one
const _minDrives = gs => (gs.format === 'shamble' ? gs.minDrives : _isTeamScramble(gs) || _is2v2Scramble(gs) ? gs.texasDrivesTotal : null) ?? null;

// Who is short of the minimum, in words: "Steve has 1 of 2". last = a hole about to be recorded
function _drivesOwed(gs, last = null) {
  const { total, par3 } = _driveCounts(last ? { ...gs, log: [...gs.log, last] } : gs), min = _minDrives(gs), min3 = gs.texasDrivesPar3;
  return gs.names.flatMap((_, i) => [
    ...(min != null && (total[i] ?? 0) < min ? [`${_firstName(gs, i)} has ${total[i] ?? 0} of ${min}`] : []),
    ...(min3 != null && (par3[i] ?? 0) < min3 ? [`${_firstName(gs, i)} has ${par3[i] ?? 0} of ${min3} on par 3s`] : []),
  ]);
}

function _drivePickerHtml(cls, players, chosen, par, pairLabel) {
  const gs = gameState;
  const scramble = _isTeamScramble(gs) || _is2v2Scramble(gs);
  const counts = _driveCounts(gs);
  const minAll = _minDrives(gs);
  const min3   = scramble && par === 3 ? gs.texasDrivesPar3 ?? null : null;
  const rule   = min3 != null ? `At least ${min3} each on par 3s` : minAll != null ? `At least ${minAll} each` : '';
  const btns = players.map(pi => {
    const n = min3 != null ? counts.par3[pi] ?? 0 : counts.total[pi] ?? 0;
    const need = min3 ?? minAll;
    const sub  = need != null && n < need ? `${n} of ${need}` : `${n} used`;
    return `<button type="button" class="drive-btn ${cls}${chosen === pi ? ' active' : ''}" data-pi="${pi}"
      ${pairLabel ? `data-pair-driver="${pairLabel}"` : ''}>${_esc(_firstName(gs, pi))}<small>${sub}</small></button>`;
  }).join('');
  // With no minimum a Shamble drive can be left out, but the scorer sees that it was
  const skip = gs.format === 'shamble' && minAll == null
    ? `<button type="button" class="drive-btn ${cls}${chosen < 0 ? ' active' : ''}" data-pi="-1" data-pair-driver="${pairLabel}">Not recorded</button>` : '';
  if (skip) return `<div class="drive-head"><span>Whose drive?</span></div><div class="drive-row" style="grid-template-columns:repeat(${players.length + 1},minmax(0,1fr))">${btns}${skip}</div>`;
  return `<div class="drive-head"><span>Whose drive?</span><span>${rule}</span></div><div class="drive-row">${btns}</div>`;
}

// Warn when the drives still owed use up every hole that is left.
function _driveWarning(gs) {
  const min = _minDrives(gs);
  if (min == null) return '';
  const left  = (gs.numHoles ?? 18) - (gs.log?.length ?? 0);
  const { total } = _driveCounts(gs);
  const teams = gs.format === 'shamble' ? _shambleTeams(gs) : _is2v2Scramble(gs) ? [[0, 1], [2, 3]] : [gs.names.map((_, i) => i)];
  for (const t of teams) {
    const owed = t.map(pi => [pi, Math.max(0, min - (total[pi] ?? 0))]).filter(([, n]) => n > 0);
    const sum  = owed.reduce((s, [, n]) => s + n, 0);
    if (!sum || sum < left) continue;
    const who = owed.map(([pi, n]) => `${_firstName(gs, pi)} needs ${n}`);
    return `<div class="gi-warn"><b>${_esc(_listNames(owed.map(([pi]) => _firstName(gs, pi))))} must drive from here</b>
      <span>${_esc(who.join(', '))} more, with ${_pl(left, 'hole')} left.</span></div>`;
  }
  return '';
}

function _giCaptionIsPts() {
  if (['daytona', 'shamble'].includes(gameState?.format)) return false; // net under the number, points beside the name
  return ['stableford', 'best2'].includes(gameState?.format) || pairTotalsMode(gameState) === 'stableford';
}

function _shotsOnHole(pi, h) {
  return usesFullHandicap(gameState.format)
    ? indivStrokesOnHole(gameState.playingHandicaps[pi], gameState.si[h])
    : strokesOnHole(gameState.matchHandicaps[pi], gameState.si[h]);
}

function makePlayerInputRow(pi, h, par) {
  const fmt     = gameState.format;
  const isIndiv = usesFullHandicap(fmt);
  const isPair  = isOwnBallPairs(gameState);
  const extra   = _shotsOnHole(pi, h);
  const inChair = fmt === 'itc' && gameState.chair === pi;
  const entry   = gameState.log?.[h];
  const start   = entry?.grosses?.[pi] ?? par;       // new holes start on par
  const isPickup = entry?.pickups?.[pi] ?? false;
  const roomy   = gameState.names.length <= 2;

  const total = _playerTotals(gameState)[pi];
  const unit  = fmt === 'skins' ? (total === 1 ? 'skin' : 'skins') : fmt === 'stroke' ? 'net' : 'pts';
  const hcp   = isIndiv ? gameState.playingHandicaps[pi] : gameState.matchHandicaps[pi];
  const rowanSolo = fmt === 'rowan' ? rowanBefore(gameState, h).solo : null;
  const hasTotal = !isPair && fmt !== 'match' && (fmt !== 'shamble' || roomy)
    && (fmt !== 'rowan' || (rowanSolo == null ? gameState.rowanTwoUp : rowanSolo === pi)); // _paintRowan fills it in
  const wolf = fmt === 'wolf' ? wolfOnHole(gameState, h).wolf : null;
  const live = fmt === 'shamble'; // the points beside the shots follow the score

  const row = document.createElement('div');
  row.className = `gi-row gi-card${inChair ? ' in-chair' : ''}${roomy ? ' gi-big' : ''}${wolf === pi ? ' is-wolf' : ''}`;
  row.dataset.pi    = String(pi);
  row.dataset.extra = String(extra);
  row.dataset.par   = String(par);

  const stepper = _stepperHtml(`cv${pi}`, start, _netCaption(start, par, extra, isPickup, _giCaptionIsPts()), isPickup);
  const tags = `${inChair ? '<span class="gi-tag">In the chair</span>' : ''}<span class="gi-tag" data-counts="${pi}" hidden>Counts</span>`;

  row.innerHTML = roomy ? `
    <div class="gi-top">
      <div class="gi-avatar">${_esc(toInitials(gameState.names[pi]).slice(0, 2))}</div>
      <div class="gi-id">
        <div class="gi-name">${_esc(gameState.names[pi])}</div>
        <div class="gi-hcp">${isIndiv ? 'Playing' : 'Match'} HCP ${hcp}${(gameState.numHoles ?? 18) < 18 && hcp > 0 ? `, ${_pl(gameState.si.reduce((t, _, k) => t + _shotsOnHole(pi, k), 0), 'shot')} on these ${gameState.numHoles}` : ''}</div>
        <div class="gi-line">${_shotBadge(extra)}${tags}</div>
      </div>
      ${hasTotal ? `<div class="gi-total"><b>${total}</b><span>Total ${unit}</span></div>` : ''}
    </div>
    ${stepper}
    <button type="button" class="gi-pickup-btn${isPickup ? ' is-on' : ''}">${isPickup ? 'Undo pick up' : 'Pick up'}</button>` : `
    <div class="gi-main">
      <div class="gi-id">
        ${wolf != null ? _wolfNameHtml(pi, wolf, _wolfPartner(gameState)) : `<div class="gi-name">${_esc(_firstName(gameState, pi))}</div>`}
        <div class="gi-line">${hasTotal ? _runningScore(total, unit) : ''}${_shotBadge(extra)}${live ? `<span class="gi-hcp" data-sub="${pi}" hidden></span>` : ''}${tags}</div>
      </div>
      ${stepper}
    </div>`;

  _wireStepper(row, `cv${pi}`, 1, _maxScore(par, extra),
    v => setScoreValue(pi, h, par, v, false),
    () => openScorePicker(pi, h, par));

  row.querySelector('.gi-pickup-btn')?.addEventListener('click', () => {
    const on = document.getElementById(`cv${pi}`)?.dataset.pickup === '1';
    // A pick-up scores net double bogey; undoing it goes back to par
    setScoreValue(pi, h, par, on ? par : par + extra + 2, !on);
  });
  return row;
}

// ── Score Picker Modal ────────────────────────────────────────────
// Rows show net | gross | points. onPick(value, isPickup).
function _openPicker({ name, h, par, extra, current, pickupLabel, onPick }) {
  _spScrolling = false; // always reset before opening picker
  document.getElementById('sp-player-name').textContent = name;
  document.getElementById('sp-context').textContent =
    `Hole ${holeNo(gameState, h)} · Par ${par} · ${extra > 0 ? _pl(extra, 'shot') : 'No shot'}`;

  const min = par >= 5 ? 2 : 1, max = Math.max(_maxScore(par, extra), current || 0);
  const gridEl = document.getElementById('sp-grid');
  gridEl.innerHTML = Array.from({ length: max - min + 1 }, (_, i) => {
    const v = min + i;
    return `<button class="sp-num-btn${v === current ? ' is-current' : ''}${v === par ? ' is-par' : ''}" data-val="${v}">
      <span>${v - extra}</span><b>${v}</b><span>${stablefordPoints(v, extra, par) || '–'}</span></button>`;
  }).join('');

  const pickBtn = document.getElementById('sp-pickup');
  pickBtn.style.display = pickupLabel ? '' : 'none';
  pickBtn.textContent   = pickupLabel ?? '';

  attachScrollGuard(gridEl);
  const choose = (v, pickup) => {
    if (_spScrolling) { _spScrolling = false; return; }
    onPick(v, pickup);
    closeScorePicker();
  };
  gridEl.querySelectorAll('.sp-num-btn').forEach(btn => {
    const v = parseInt(btn.dataset.val, 10);
    btn.addEventListener('click', e => { e.stopPropagation(); choose(v, false); });
    // preventDefault first: it stops the late iOS click from scoring a second time
    btn.addEventListener('touchend', e => { e.preventDefault(); e.stopPropagation(); choose(v, false); }, { passive: false });
  });
  pickBtn.onclick = e => { e.stopPropagation(); _spScrolling = false; choose(par + extra + 2, true); };
  document.getElementById('sp-cancel').onclick = closeScorePicker;

  // Open first: positions are all zero while the modal is hidden
  document.getElementById('modal-score-picker').classList.add('open');
  const target = gridEl.querySelector(`.sp-num-btn[data-val="${Math.max(min, Math.min(current, par) - 1)}"]`);
  requestAnimationFrame(() => {
    if (target) gridEl.scrollTop += target.getBoundingClientRect().top - gridEl.getBoundingClientRect().top;
  });
}

function openTeamScorePicker(h, par, extra, setTeam) {
  const current = parseInt(document.getElementById('cv-team')?.dataset.value, 10);
  _openPicker({ name: gameState.teamName ?? 'Team', h, par, extra, current, onPick: v => setTeam(v) });
}

// ── Score picker scroll guard ──────────────────────────────────
// Tracks whether a scroll happened during a touch sequence.
// If yes, suppress the button action on touchend.
let _spScrolling = false;
let _spTouchStartY = 0;
const SCROLL_THRESHOLD = 10; // px — rapid tap is <10px; deliberate scroll is ≥10px

// Page-level scroll tracker — prevents picker opening mid-scroll
let _pageScrolling = false;
let _pageScrollTimer = null;
let _pageTouchStartY = 0;
document.addEventListener('touchstart', (e) => {
  _pageTouchStartY = e.touches[0]?.clientY ?? 0;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (Math.abs((e.touches[0]?.clientY ?? 0) - _pageTouchStartY) > 8) {
    _pageScrolling = true;
    clearTimeout(_pageScrollTimer);
    _pageScrollTimer = setTimeout(() => { _pageScrolling = false; }, 300);
  }
}, { passive: true });
document.addEventListener('touchend', () => {
  clearTimeout(_pageScrollTimer);
  _pageScrollTimer = setTimeout(() => { _pageScrolling = false; }, 150);
}, { passive: true });

function attachScrollGuard(gridEl) {
  // Guard: only attach once per gridEl — prevents listener accumulation
  // across repeated picker opens (each open calls this function).
  if (gridEl._scrollGuardAttached) return;
  gridEl._scrollGuardAttached = true;

  gridEl.addEventListener('touchstart', (e) => {
    _spScrolling   = false;
    _spTouchStartY = e.touches[0]?.clientY ?? 0;
  }, { passive: true });

  gridEl.addEventListener('touchmove', (e) => {
    const dy = Math.abs((e.touches[0]?.clientY ?? 0) - _spTouchStartY);
    if (dy > SCROLL_THRESHOLD) _spScrolling = true;
  }, { passive: true });
}

function openScorePicker(pi, h, par) {
  const current = parseInt(document.getElementById(`cv${pi}`)?.dataset.value, 10);
  _openPicker({
    name: gameState.names[pi], h, par, extra: _shotsOnHole(pi, h), current,
    pickupLabel: 'Pick up', onPick: (v, pickup) => setScoreValue(pi, h, par, v, pickup),
  });
}

// ── Score picker ghost-click guard ───────────────────────────────
// iOS fires a synthetic click ~300ms after touchend. We block it
// with a flag that is set on touchend and cleared after the click
// has been fully consumed — no timing dependency.
let _pickerJustClosed = false;

function closeScorePicker() {
  _amendPickerMode = false; // cancel amend pick if user dismisses without selecting
  document.getElementById('modal-score-picker').classList.remove('open');
  _pickerJustClosed = true;
  setTimeout(() => { _pickerJustClosed = false; }, 400);
}

// One shared score per pair (one ball), stored on cv-pair-A/B.
function openPairScorePicker(label, h, par, extra) {
  const current = parseInt(document.getElementById(`cv-pair-${label}`)?.dataset.value, 10);
  _openPicker({
    name: _sideName(gameState, label === 'A' ? 0 : 1), h, par, extra, current,
    pickupLabel: isScrambleMatch(gameState) ? 'Concede hole' : 'Pick up',
    onPick: (v, pickup) => (pickup && isScrambleMatch(gameState) ? _setConcede(label === 'A' ? 0 : 1) : setPairScoreValue(label, h, par, v, pickup)),
  });
}

// ── Conceding a hole, Scramble Match Play ────────────────────────
// Nothing is saved until Next hole, so it can be undone or a drive picked first.
function _askConcede() {
  setupFlow.sheet({
    title: 'Which pair concedes the hole?', text: 'The other pair wins it. No score is kept for this hole.',
    buttons: [...[0, 1].map(s => ({ label: _sideName(gameState, s), run: () => _setConcede(s) })), { label: 'Cancel', quiet: true }],
  });
}
function _setConcede(side) {
  _concede = side; _giTouched = true;
  _paintConcede();
  _refreshHoleSummary();
}
function _paintConcede() {
  const note = document.getElementById('concede-note'), on = _concede != null;
  if (!note) return;
  note.hidden = !on;
  document.getElementById('btn-concede').hidden = on;
  if (on) {
    note.innerHTML = `<b>${_esc(_sideName(gameState, _concede))} concede this hole</b><span>${_esc(_sideName(gameState, 1 - _concede))} win it. No score is kept.</span><button type="button" class="su-link" id="btn-unconcede">Enter scores instead</button>`;
    document.getElementById('btn-unconcede').addEventListener('click', () => { _setConcede(null); });
  }
  ['A', 'B'].forEach((l, s) => {
    const el = document.getElementById(`cv-pair-${l}`), row = el.closest('.gi-card'), v = Number(el.dataset.value);
    el.querySelector('b').textContent = on ? '–' : String(v);
    el.querySelector('span').textContent = on ? (s === _concede ? 'Conceded' : 'Wins hole') : _netCaption(v, Number(row.dataset.par), Number(row.dataset.extra), false, false);
  });
}

function _paintScore(el, value, isPickup, asPts) {
  const row = el.closest('.gi-card');
  const extra = parseInt(row?.dataset.extra, 10) || 0, par = parseInt(row?.dataset.par, 10);
  el.dataset.value  = String(value);
  el.dataset.pickup = isPickup ? '1' : '0';
  el.classList.toggle('is-pickup', !!isPickup);
  el.querySelector('b').textContent    = String(value);
  el.querySelector('span').textContent = _netCaption(value, par, extra, isPickup, asPts);
  const pick = row?.querySelector('.gi-pickup-btn');
  if (pick) { pick.classList.toggle('is-on', !!isPickup); pick.textContent = isPickup ? 'Undo pick up' : 'Pick up'; }
  _giTouched = true;
  _refreshHoleSummary();
}

function setPairScoreValue(label, h, par, value, isPickup) {
  const el = document.getElementById(`cv-pair-${label}`);
  if (_concede != null) { _concede = null; _paintConcede(); }   // entering a score takes the concession back
  if (el) _paintScore(el, value, isPickup, _teamMode(gameState) === 'stableford');
}

// Shared colour logic for a recorded gross score relative to par
// Matches the score picker: gold = hole-in-one, par = green, under par = red, 1-2 over = blue, 3+ over = black/dark
function scoreColorForRelToPar(relToPar, value) {
  if (value === 1)        return 'var(--gold)';
  if (relToPar === 0)     return 'var(--green)';
  if (relToPar < 0)       return '#d64545';
  if (relToPar <= 2)      return '#3a7bd5';
  return '#2a2a2a';
}

function setScoreValue(pi, h, par, value, isPickup) {
  // Amend-scorecard mode: apply edit immediately via editHole() and re-render
  if (_amendPickerMode && _amendPickerHIdx === h && _amendPickerPi === pi) {
    _amendPickerMode = false;
    const newGrosses = [...(gameState.log[h]?.grosses ?? [])];
    newGrosses[pi]   = value;
    const rebuilt    = _applyEdit(gameState, h, newGrosses);
    if (isPickup || rebuilt.log[h].pickups) {
      rebuilt.log[h].pickups = rebuilt.names.map((_, i) => (i === pi ? !!isPickup : !!rebuilt.log[h].pickups?.[i]));
    }
    rebuilt.allGroupStates = gameState.allGroupStates;
    rebuilt.organiserId    = gameState.organiserId;
    gameState = rebuilt;
      // Persist the change — awaited so save status is shown
    _setSaveStatus('saving');
    saveRoundState().then(() => _setSaveStatus('saved')).catch(() => {
      _setSaveStatus('failed', () => saveRoundState().then(() => _setSaveStatus('saved')).catch(() => {}));
    });
    // Refresh BOTH the score header AND the hole panel in the game screen.
    // renderHolePanel() is needed so the live match score / pair status
    // behind the overlay matches the updated gameState immediately.
    renderScoreHeader();
    renderHolePanel();
    // Re-render the amend scorecard synchronously — same gameState as main screen.
    _renderAmendScorecard();
    return;
  }

  const el = document.getElementById(`cv${pi}`);
  if (el) _paintScore(el, value, isPickup, _giCaptionIsPts());
}

// ----------------------------------------------------------------
// RECORD HOLE
// ----------------------------------------------------------------
// ================================================================
// AMEND SCORECARD
// ================================================================
let _amendMode         = false;
let _amendFromHole     = null;
let _amendOriginalHole = null;

function openAmendOverlay() {
  if (!gameState?.log?.length) return;
  const overlay = document.getElementById('amend-overlay');
  if (!overlay) return;

  const sub = document.getElementById('amend-overlay-sub');
  if (sub) sub.textContent = `${gameState.courseName ?? ''} · ${fmtLabel(gameState.format)} · ${gameState.log.length} holes played`;

  _renderAmendScorecard();
  overlay.style.display = 'block';
}

// Build and render the edit scorecard table + live totals footer.
// Called on open and re-called after every score change.
function _renderAmendScorecard() {
  const listEl   = document.getElementById('amend-hole-list');
  const totalsEl = document.getElementById('amend-totals-inner');
  if (!listEl) return;

  const fmt    = gameState.format;
  const log    = gameState.log ?? [];
  const par    = gameState.par  ?? [];
  const si     = gameState.si   ?? [];
  const names  = gameState.names ?? [];
  const numHoles = gameState.numHoles ?? 18;
  const byHole   = {};
  log.forEach(e => { byHole[e.hIdx] = e; });

  // ── ITC: build chair-entering map (who holds chair at start of each hole) ──
  // entry.newChair = player who won chair ON that hole → they hold it entering the NEXT hole.
  // itcChairEntering[h] = player index (held), or null (empty/up for grabs), or undefined (before game started)
  const itcChairEntering = {};  // h → player index | null | undefined
  let itcNextUnplayedHole = -1; // first hole with no log entry
  if (fmt === 'itc') {
    let currentChair = undefined; // undefined = game hasn't started yet (no chair concept)
    for (let h = 0; h < numHoles; h++) {
      itcChairEntering[h] = currentChair;
      const e = byHole[h];
      if (e) {
        if (e.pointScoredBy != null) { /* chair holder defended — currentChair stays */ }
        else if (e.newChair != null) currentChair = e.newChair;  // new player takes chair
        else currentChair = null;  // halved — chair becomes empty
      } else {
        // first unplayed hole
        if (itcNextUnplayedHole === -1) itcNextUnplayedHole = h;
      }
    }
  }

  // ── Determine columns ──────────────────────────────────────────
  // For pair formats the columns show pair nets; for individual formats one col per player.
  const isTexas   = fmt === 'texas';
  const isPairFmt = isOwnBallPairs(gameState) || ['foursomes','greensomes'].includes(fmt);
  const isMatch   = fmt === 'match';

  // Player columns: array of { label, color, getValue(entry) → { gross, shots, net, pts } }
  // For pair formats we use a richer pairCols structure instead.
  const isFoursomeFmt = fmt === 'foursomes' || fmt === 'greensomes';
  const pairTotals = pairTotalsMode(gameState), pairPts = _pairsOnTotals(gameState) && _teamMode(gameState) === 'stableford';
  let cols;
  let pairCols = null; // used instead of cols for pair formats

  if (isPairFmt) {
    // pairCols: array of 2 pair objects, each describing both players + result disc
    pairCols = [
      {
        p: [0, 1],
        colors: [_sideHex(gameState, 0, 4), gameState?.tourn?.cup ? '#1b4fa3' : pHex(1)],
        labels: [shortName(names[0]??'P1'), shortName(names[1]??'P2')],
        getPlayers: (e) => {
          if (!e) return null;
          if (isFoursomeFmt) {
            // One gross per pair — grosses[0] = pair A score
            const gross = e.grosses?.[0];
            const net   = e.nets?.[0] ?? gross;
            const shots = gross != null ? gross - (net ?? gross) : 0;
            return { single: true, gross, shots, net };
          }
          return {
            p0: { gross: e.grosses?.[0], shots: e.extras?.[0] ?? 0,
                  net: e.nets?.[0], counted: e.bbA?.pi === 0 || e.counted?.includes(0) },
            p1: { gross: e.grosses?.[1], shots: e.extras?.[1] ?? 0,
                  net: e.nets?.[1], counted: e.bbA?.pi === 1 || e.counted?.includes(1) },
          };
        },
        getResult: (e) => {
          if (!e) return null;
          const result = e.result ?? 0; // +1 = pair A won, -1 = pair B won
          const won = result > 0;
          const halved = result === 0;
          if (pairTotals) return { score: e.sideScores?.[0], label: fmt === 'daytona' ? (e.flipped === 0 ? 'flipped' : '') : pairPts ? 'pts' : 'net', won, halved };
          if (fmt === 'betterball') return { score: e.bbA?.net, label: 'net', won, halved };
          if (fmt === 'csm')        return { score: e.totalA,  label: combinedScoreUsesNet(gameState) ? 'net' : 'pts', won, halved };
          // foursomes/greensomes
          const net = e.nets?.[0] ?? e.grosses?.[0];
          return { score: net, label: 'net', won, halved };
        },
      },
      {
        p: [2, 3],
        colors: [_sideHex(gameState, 2, 4), _sideHex(gameState, 3, 4)],
        labels: [shortName(names[2]??'P3'), shortName(names[3]??'P4')],
        getPlayers: (e) => {
          if (!e) return null;
          if (isFoursomeFmt) {
            const gross = e.grosses?.[1];
            const net   = e.nets?.[1] ?? gross;
            const shots = gross != null ? gross - (net ?? gross) : 0;
            return { single: true, gross, shots, net };
          }
          return {
            p0: { gross: e.grosses?.[2], shots: e.extras?.[2] ?? 0,
                  net: e.nets?.[2], counted: e.bbA?.pi === 2 || e.bbB?.pi === 2 || e.counted?.includes(2) },
            p1: { gross: e.grosses?.[3], shots: e.extras?.[3] ?? 0,
                  net: e.nets?.[3], counted: e.bbA?.pi === 3 || e.bbB?.pi === 3 || e.counted?.includes(3) },
          };
        },
        getResult: (e) => {
          if (!e) return null;
          const result = e.result ?? 0;
          const won = result < 0; // pair B wins when result < 0
          const halved = result === 0;
          if (pairTotals) return { score: e.sideScores?.[1], label: fmt === 'daytona' ? (e.flipped === 1 ? 'flipped' : '') : pairPts ? 'pts' : 'net', won, halved };
          if (fmt === 'betterball') return { score: e.bbB?.net, label: 'net', won, halved };
          if (fmt === 'csm')        return { score: e.totalB,  label: combinedScoreUsesNet(gameState) ? 'net' : 'pts', won, halved };
          const net = e.nets?.[1] ?? e.grosses?.[1];
          return { score: net, label: 'net', won, halved };
        },
      },
    ];
    cols = pairCols; // keep for iteration count; actual rendering uses pairCols branch
  } else if (_is2v2Scramble(gameState)) {
    // 2v2 scramble: one column per pair, one score per pair per hole
    const first = i => shortNames(names)[i] ?? `P${i + 1}`;
    cols = [0, 1].map(ti => ({
      label: setup.pairs?.[ti]?.teamName?.trim() || `${first(ti * 2)} & ${first(ti * 2 + 1)}`,
      color: pHex(ti * 2),
      getValue: (e) => {
        const gross = e?.grosses?.[ti];
        if (gross == null) return null;
        const shots = e.extras?.[ti] ?? 0;
        return { gross, shots, net: e.nets?.[ti] ?? gross - shots, pts: pairPts ? (ti ? e.holePtsB : e.holePtsA) : null };
      },
    }));
  } else if (isTexas) {
    cols = [{ label: gameState.teamName ?? 'Team', color: pHex(0),
      getValue: (e) => e ? { gross: e.gross, shots: e.teamExtra ?? 0, net: e.net, pts: e.pts } : null }];
  } else {
    cols = names.map((nm, pi) => ({
      label: nm, color: pHex(pi),
      getValue: (e) => {
        if (!e) return null;
        const gross = e.grosses?.[pi];
        if (gross == null) return null;
        const shots = e.extras?.[pi] ?? indivStrokesOnHole(gameState.playingHandicaps?.[pi] ?? 0, e.si);
        const net   = gross - shots;
        const pts   = e.holePts?.[pi] ?? e.sbPts?.[pi] ?? null;
        return { gross, shots, net, pts };
      },
    }));
  }

  // ── Build table ────────────────────────────────────────────────
  // Pair formats: 2 wide cols (each showing 2 players + result disc)
  // Individual formats: 1 col per player
  const numDataCols = pairCols ? 2 : cols.length;
  const colW    = Math.max(100, Math.floor(Math.min(window.innerWidth - 72, 520) / numDataCols));
  const holeColW = 60;

  const grossDisc = (gross, parH, size = 36, extraStyle = '') => {
    if (gross == null) return '';
    const r = gross - parH;
    const bg = gross === 1 ? 'var(--gold)' : r < 0 ? '#d64545' : r === 0 ? 'var(--green)' : r <= 2 ? '#3a7bd5' : '#555';
    return `<div style="display:inline-flex;align-items:center;justify-content:center;
      width:${size}px;height:${size}px;border-radius:50%;background:${bg};
      font-family:var(--font-ui);font-weight:800;font-size:${Math.round(size*0.44)}px;
      color:${gross===1?'#000':'#fff'};flex-shrink:0;${extraStyle}">${gross}</div>`;
  };

  // Header row
  let headerCells = `<th style="min-width:${holeColW}px;position:sticky;left:0;background:var(--surface);z-index:3;text-align:left;padding:0.4rem 0.5rem;font-size:0.8rem;color:var(--muted);font-weight:700;">HOLE</th>`;

  if (pairCols) {
    pairCols.forEach(pc => {
      if (isFoursomeFmt) {
        // Foursomes/greensomes: show "P1 & P2" as one header + match score
        const pairColIdx = pairCols.indexOf(pc);
        const { txt: msTxt, col: msCol } = _sideState(gameState, pairColIdx);
        headerCells += `<th style="min-width:${colW}px;padding:0.3rem 0.4rem;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap;">
            <span style="width:7px;height:7px;border-radius:50%;background:${pc.colors[0]};display:inline-block;flex-shrink:0;"></span>
            <span style="font-size:1.2rem;font-weight:800;color:${pc.colors[0]};">${pc.labels[0]}</span>
            <span style="font-size:0.9rem;color:var(--muted);">&</span>
            <span style="width:7px;height:7px;border-radius:50%;background:${pc.colors[1]};display:inline-block;flex-shrink:0;"></span>
            <span style="font-size:1.2rem;font-weight:800;color:${pc.colors[1]};">${pc.labels[1]}</span>
          </div>
          <div style="font-size:1.2rem;font-weight:800;color:${msCol};line-height:1.2;">${msTxt}</div>
        </th>`;
      } else {
        // BB/CSM: initials only, no dots, wider gap to align above discs
        const ini0 = toInitials(pc.labels[0]);
        const ini1 = toInitials(pc.labels[1]);
        // Match score from this pair's perspective (pairColIdx 0 → positive ms = winning)
        const pairColIdx = pairCols.indexOf(pc);
        const { txt: msTxt, col: msCol } = _sideState(gameState, pairColIdx);
        headerCells += `<th style="min-width:${colW}px;padding:0.3rem 0.4rem;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:center;gap:20px;">
            <span style="font-size:1.5rem;font-weight:800;color:${pc.colors[0]};white-space:nowrap;line-height:1;">${ini0}</span>
            <span style="font-size:1.5rem;font-weight:800;color:${pc.colors[1]};white-space:nowrap;line-height:1;">${ini1}</span>
          </div>
          <div style="font-size:1.2rem;font-weight:800;color:${msCol};line-height:1.2;">${msTxt}</div>
        </th>`;
      }
    });
  } else {
    cols.forEach((c, ci) => {
      const sn = shortName(c.label);
      const snParts = sn.split(' ');
      const snHtml = snParts.length >= 2
        ? `<div style="line-height:1.1;">${snParts[0]}</div><div style="line-height:1.1;">${snParts.slice(1).join(' ')}</div>`
        : `<div>${sn}</div>`;
      headerCells += `<th style="min-width:${colW}px;width:${colW}px;padding:0.3rem 0.2rem;font-size:1.3rem;font-weight:800;color:${c.color};text-align:center;" data-hdr-ci="${ci}">${snHtml}</th>`;
    });
  }

  // Data rows
  let bodyRows = '';
  for (let h = 0; h < numHoles; h++) {
    const entry   = byHole[h];
    const holeNum = holeNo(gameState, h);
    const parH    = par[h] ?? 4;
    const siH     = si[h]  ?? h + 1;
    const played  = !!entry;
    const isCurrent = h === gameState.hole && !played;

    const rowBg = isCurrent ? 'background:rgba(6,122,69,0.07);'
      : played ? '' : 'opacity:0.38;';

    let cells = `<td class="asc-hole-cell" style="${rowBg}">
      <span style="font-family:var(--font-ui);font-weight:800;font-size:2rem;color:var(--white);line-height:1;">${holeNum}</span>
      <div style="font-size:1.1rem;color:var(--muted);font-weight:600;white-space:nowrap;line-height:1.2;">P${parH} S${siH}</div>
    </td>`;

    if (pairCols) {
      pairCols.forEach((pc, ci) => {
        if (!entry) {
          cells += `<td class="asc-score-cell" data-h="${h}" data-ci="${ci}" style="${rowBg}padding:0.4rem 0.3rem;"></td>`;
          return;
        }
        const players = pc.getPlayers(entry);
        const result  = pc.getResult(entry);

        // Result disc colour
        const discBg    = result?.won ? 'var(--lime)' : result?.halved ? 'var(--surface3)' : 'var(--surface3)';
        const discBorder = result?.won ? 'var(--gold)' : 'var(--border)';
        const discTextCol = result?.won ? '#000' : 'var(--muted2)';
        const scoreStr  = result?.score != null ? String(result.score) : '–';
        const labelStr  = result?.label ?? '';

        let innerHtml;
        if (isFoursomeFmt && players?.single) {
          // One gross circle for the pair + net below + result disc
          const { gross, shots, net } = players;
          const shotDots = shots > 0 ? `<span style="color:var(--gold);font-size:0.65rem;margin-right:2px;">${'•'.repeat(Math.min(shots,2))}</span>` : '';
          innerHtml = `
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
              ${grossDisc(gross, parH, 38)}
              <div style="font-size:0.8rem;font-weight:700;color:var(--muted2);">${shotDots}${net ?? ''}</div>
            </div>`;
        } else if (players) {
          // Two individual gross circles + a result disc
          const { p0, p1 } = players;
          const disc0 = grossDisc(p0?.gross, parH, 34, p0?.counted ? 'box-shadow:0 0 0 2.5px var(--gold);' : 'opacity:0.7;');
          const disc1 = grossDisc(p1?.gross, parH, 34, p1?.counted ? 'box-shadow:0 0 0 2.5px var(--gold);' : 'opacity:0.7;');

          innerHtml = `
            <div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:0.1rem 0;">
              <div style="display:flex;gap:14px;align-items:center;">
                ${disc0}${disc1}
              </div>
              <div style="display:flex;align-items:baseline;justify-content:center;gap:4px;
                          background:${discBg};border:1.5px solid ${discBorder};border-radius:20px;
                          padding:4px 14px;min-width:52px;">
                <span style="font-family:var(--font-ui);font-weight:800;font-size:1.2rem;color:${discTextCol};">${scoreStr}</span>
                <span style="font-size:0.74rem;font-weight:700;color:${discTextCol};opacity:0.85;">${labelStr}</span>
              </div>
            </div>`;
        } else {
          innerHtml = '';
        }

        cells += `<td class="asc-score-cell" data-h="${h}" data-ci="${ci}"
          style="${rowBg}cursor:pointer;-webkit-tap-highlight-color:rgba(0,0,0,0);padding:0.3rem 0.2rem;vertical-align:middle;text-align:center;">
          ${innerHtml}
        </td>`;
      });
    } else {
      cols.forEach((c, ci) => {
        const val = c.getValue(entry);
        if (!val) {
          // ITC: on the next unplayed hole, show empty chair in the first column
          const emptyChairHtml = (fmt === 'itc' && h === itcNextUnplayedHole && ci === 0 && itcChairEntering[h] === null)
            ? `<div style="font-size:1.2rem;opacity:0.45;line-height:1;padding:0.3rem 0;">🪑</div>` : '';
          cells += `<td class="asc-score-cell" data-h="${h}" data-ci="${ci}" style="${rowBg}">${emptyChairHtml}</td>`;
          return;
        }
        const relToPar = val.gross - parH;
        const grossCol = val.gross === 1 ? 'var(--gold)'
          : relToPar < 0 ? '#d64545'
          : relToPar === 0 ? 'var(--green)'
          : relToPar <= 2 ? '#3a7bd5' : 'var(--muted)';

        const netHtml  = val.net != null ? `<div style="font-size:1.4rem;font-weight:800;color:var(--muted2);margin-top:2px;">Net ${val.net}</div>` : '';
        const ptsHtml  = val.pts != null ? `<div style="font-size:0.7rem;font-weight:800;color:var(--gold);margin-top:1px;">${val.pts}pt</div>` : '';

        // ITC: show chair symbol if this player holds the chair entering this hole
        const chairHtml = (fmt === 'itc' && itcChairEntering[h] === ci)
          ? `<div style="font-size:0.8rem;line-height:1;margin-top:1px;">🪑</div>` : '';

        cells += `<td class="asc-score-cell" data-h="${h}" data-ci="${ci}" style="${rowBg}cursor:pointer;-webkit-tap-highlight-color:rgba(0,0,0,0);">
          <div style="display:inline-flex;align-items:center;justify-content:center;
                      width:36px;height:36px;border-radius:50%;background:${grossCol};
                      font-family:var(--font-ui);font-weight:800;font-size:1.2rem;
                      color:${val.gross===1?'#000':'#fff'};">${val.gross}</div>
          ${netHtml}${ptsHtml}${chairHtml}
        </td>`;
      });
    }

    bodyRows += `<tr>${cells}</tr>`;
  }

  // ── Totals row ─────────────────────────────────────────────────
  let totalCells = `<td class="asc-hole-cell" style="border-top:2px solid var(--border);font-weight:800;font-size:0.85rem;color:var(--gold);">TOTAL</td>`;
  const grandGross = new Array(numDataCols).fill(0);
  const grandNet   = new Array(numDataCols).fill(0);
  const grandPts   = new Array(numDataCols).fill(0);
  const hasNet     = new Array(numDataCols).fill(false);
  const hasPts     = new Array(numDataCols).fill(false);

  if (!pairCols) {
    for (let h = 0; h < numHoles; h++) {
      const entry = byHole[h];
      if (!entry) continue;
      cols.forEach((c, ci) => {
        const val = c.getValue(entry);
        if (!val) return;
        grandGross[ci] += val.gross ?? 0;
        if (val.net  != null) { grandNet[ci] += val.net;  hasNet[ci] = true; }
        if (val.pts  != null) { grandPts[ci] += val.pts;  hasPts[ci] = true; }
      });
    }
  }

  if (pairCols) {
    // Pair formats total row: where each pair stands + individual gross totals
    // Compute individual gross totals from log
    const pGross = names.map(() => 0);
    const pNet   = names.map(() => 0);
    log.forEach(e => {
      names.forEach((_, pi) => {
        if (e.grosses?.[pi] != null) {
          pGross[pi] += e.grosses[pi];
          pNet[pi]   += (e.nets?.[pi] ?? (e.grosses[pi] - (e.extras?.[pi] ?? 0)));
        }
      });
    });

    pairCols.forEach((pc, ci) => {
      const { txt, col } = _sideState(gameState, ci);
      const [p0i, p1i] = pc.p;
      const ini0 = toInitials(names[p0i] ?? '');
      const ini1 = toInitials(names[p1i] ?? '');
      totalCells += `<td class="asc-score-cell" style="border-top:2px solid var(--border);text-align:center;padding:0.4rem 0.2rem;">
        <div style="font-family:var(--font-ui);font-weight:800;font-size:1.2rem;color:${col};margin-bottom:4px;">${txt}</div>
        <div style="display:flex;justify-content:center;gap:10px;">
          <div style="display:flex;flex-direction:column;align-items:center;">
            <span style="font-size:0.65rem;font-weight:800;color:${pc.colors[0]};">${ini0}</span>
            <span style="font-family:var(--font-ui);font-size:0.95rem;font-weight:800;color:var(--white);">${pGross[p0i] || '–'}</span>
            <span style="font-size:0.62rem;color:var(--muted2);">${pNet[p0i] || ''} net</span>
          </div>
          <div style="display:flex;flex-direction:column;align-items:center;">
            <span style="font-size:0.65rem;font-weight:800;color:${pc.colors[1]};">${ini1}</span>
            <span style="font-family:var(--font-ui);font-size:0.95rem;font-weight:800;color:var(--white);">${pGross[p1i] || '–'}</span>
            <span style="font-size:0.62rem;color:var(--muted2);">${pNet[p1i] || ''} net</span>
          </div>
        </div>
      </td>`;
    });
  } else {
    cols.forEach((c, ci) => {
      if (!grandGross[ci] && !hasNet[ci] && !hasPts[ci]) {
        totalCells += `<td class="asc-score-cell" style="border-top:2px solid var(--border);"></td>`;
        return;
      }
      const netLine = hasNet[ci] ? `<div style="font-size:0.72rem;font-weight:700;color:var(--muted2);">Net ${grandNet[ci]}</div>` : '';
      const ptsLine = hasPts[ci] ? `<div style="font-size:0.72rem;font-weight:800;color:var(--gold);">${grandPts[ci]}pt</div>` : '';
      totalCells += `<td class="asc-score-cell" style="border-top:2px solid var(--border);">
        <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;color:var(--white);">${grandGross[ci]}</div>
        ${netLine}${ptsLine}
      </td>`;
    });
  }

  listEl.innerHTML = `<table class="asc-table">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}<tr>${totalCells}</tr></tbody>
  </table>`;

  // ── Inject score sub-line into individual column headers ───────
  if (!pairCols) {
    // Determine display mode based on format
    const texSubFmt = gameState.texasScoringFmt ?? 'stableford';
    const twoTeams  = _is2v2Scramble(gameState);
    const isMatchHdr  = fmt === 'match' || fmt === 'itc'
      || (fmt === 'texas' && texSubFmt === 'match');
    const isStrokeHdr = fmt === 'stroke'
      || (fmt === 'texas' && texSubFmt === 'stroke');
    const isPtsHdr = !isMatchHdr && !isStrokeHdr; // stableford, skins, split6, best2, texas-stableford

    // For match/ITC: compute match score per player column
    const ms = gameState.matchScore ?? 0;
    const msAbs = Math.abs(ms);

    cols.forEach((c, ci) => {
      const th = listEl.querySelector(`th[data-hdr-ci="${ci}"]`);
      if (!th) return;
      let scoreHtml = '';
      let scoreColor = 'var(--white)';

      if (twoTeams) {
        ({ txt: scoreHtml, col: scoreColor } = _sideState(gameState, ci));
      } else if (isMatchHdr) {
        if (fmt === 'match') {
          // 2-player: ci=0 leads if ms>0, ci=1 leads if ms<0
          const leading = ci === 0 ? ms > 0 : ms < 0;
          const halved  = ms === 0;
          const txt = halved ? 'All Sq' : leading ? `${msAbs} Up` : `${msAbs} Dn`;
          scoreColor = halved ? 'var(--muted)' : leading ? 'var(--gold)' : 'var(--blue)';
          scoreHtml = txt;
        } else {
          // ITC: read authoritative pts from gameState.pts (not per-hole sum which may be incomplete)
          const pts = (gameState.pts ?? [])[ci] ?? 0;
          scoreHtml = `${pts}<span style="font-size:0.8rem;font-weight:600;color:var(--muted);margin-left:2px;">pts</span>`;
        }
      } else if (isStrokeHdr) {
        const strokes = hasNet[ci] ? grandNet[ci] : grandGross[ci];
        if (strokes) {
          scoreHtml = `${strokes}<span style="font-size:0.8rem;font-weight:600;color:var(--muted);margin-left:2px;">str</span>`;
        }
      } else {
        // Pts-based (stableford, skins, split6, best2)
        const pts = grandPts[ci] || 0;
        if (pts) {
          scoreHtml = `${pts}<span style="font-size:0.8rem;font-weight:600;color:var(--muted);margin-left:2px;">pts</span>`;
        }
      }

      if (scoreHtml) {
        th.innerHTML = `<div style="font-size:1.5rem;font-weight:800;color:${c.color};line-height:1;">${shortName(c.label)}</div>
          <div style="font-size:1.2rem;font-weight:800;color:${scoreColor};line-height:1.1;">${scoreHtml}</div>`;
      }
    });
  }

  // ── Live totals footer bar ─────────────────────────────────────
  // Always derive from the cell totals (grandGross/grandNet/grandPts)
  // so the footer is guaranteed consistent with the table.
  // For formats with a running total that isn't a simple sum (split6, match,
  // skins, itc) we also read from gameState which is authoritative post-rebuild.
  if (totalsEl) {
    const fmt2  = gameState.format;
    const isS6  = fmt2 === 'split6';
    const isSk  = fmt2 === 'skins';
    const isItc = fmt2 === 'itc';
    const isMatchFmt = fmt2 === 'match' || isPairFmt || _is2v2Scramble(gameState);

    // Use pairCols labels/colors for pair formats
    const totCols = pairCols
      ? pairCols.map(pc => ({ label: `${pc.labels[0]} & ${pc.labels[1]}`, color: pc.colors[0] }))
      : cols;
    totalsEl.innerHTML = totCols.map((c, ci) => {
      let scoreHtml = '';
      if (isMatchFmt) {
        // Match/pairs: show running match score from gameState (authoritative)
        // For pair formats ci maps to pairCols index (0=pair A, 1=pair B)
        const { txt, col } = _sideState(gameState, ci);
        scoreHtml = `<div class="asc-tot-score" style="color:${col};">${txt}</div>`;
      } else if (isS6) {
        // Split 6: every point won so far
        const rp = split6Totals(gameState)[ci] ?? 0;
        scoreHtml = `<div class="asc-tot-score">${rp}</div><div class="asc-tot-label">pts</div>`;
      } else if (isSk) {
        scoreHtml = `<div class="asc-tot-score">${gameState.skins?.[ci] ?? 0}</div><div class="asc-tot-label">skins</div>`;
      } else if (isItc) {
        scoreHtml = `<div class="asc-tot-score">${gameState.pts?.[ci] ?? 0}</div><div class="asc-tot-label">pts</div>`;
      } else if (isTexas) {
        const isSbFmt = (gameState.texasScoringFmt ?? 'stableford') === 'stableford';
        const score   = isSbFmt ? (grandPts[ci] || 0) : (grandGross[ci] || 0);
        scoreHtml = `<div class="asc-tot-score">${score}</div><div class="asc-tot-label">${isSbFmt ? 'pts' : 'gross'}</div>`;
      } else if (hasPts[ci]) {
        // Stableford / best2 / csm / split6 individual — sum pts from cells
        scoreHtml = `<div class="asc-tot-score">${grandPts[ci]}</div><div class="asc-tot-label">pts</div>`;
      } else if (hasNet[ci]) {
        // Stroke play — sum nets from cells
        scoreHtml = `<div class="asc-tot-score">${grandNet[ci]}</div><div class="asc-tot-label">net</div>`;
      } else {
        // Fallback: show gross total
        scoreHtml = `<div class="asc-tot-score">${grandGross[ci] || '–'}</div><div class="asc-tot-label">gross</div>`;
      }
      return `<div class="asc-tot-cell" style="border-left-color:${c.color};">
        <div class="asc-tot-name" style="color:${c.color};">${shortName(c.label)}</div>
        ${scoreHtml}
      </div>`;
    }).join('');
  }

  // ── Names bar in header — no longer used; names+scores now live in column headers ──
  const namesBar = document.getElementById('amend-names-bar');
  if (namesBar) { namesBar.innerHTML = ''; }
  if (false && namesBar) {
    const fmt2  = gameState.format;
    const isS6  = fmt2 === 'split6';
    const isSk  = fmt2 === 'skins';
    const isItc = fmt2 === 'itc';
    const isMatchFmt2 = fmt2 === 'match' || isPairFmt || _is2v2Scramble(gameState);

    // Build one chip per player/pair
    const barCols = pairCols
      ? pairCols.map((pc, ci) => {
          const { txt, col } = _sideState(gameState, ci);
          return { name: `${pc.labels[0]} & ${pc.labels[1]}`, color: pc.colors[0], scoreHtml: `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:${col};">${txt}</span>` };
        })
      : cols.map((c, ci) => {
          let scoreHtml = '';
          if (isMatchFmt2) {
            const { txt, col } = _sideState(gameState, ci);
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:${col};">${txt}</span>`;
          } else if (isS6) {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${split6Totals(gameState)[ci] ?? 0}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">pts</span>`;
          } else if (isSk) {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${gameState.skins?.[ci] ?? 0}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">skins</span>`;
          } else if (isItc) {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${gameState.pts?.[ci] ?? 0}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">pts</span>`;
          } else if (isTexas) {
            const isSbFmt = (gameState.texasScoringFmt ?? 'stableford') === 'stableford';
            const score   = isSbFmt ? (grandPts[ci] || 0) : (grandGross[ci] || 0);
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${score}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">${isSbFmt ? 'pts' : 'gross'}</span>`;
          } else if (hasPts[ci]) {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${grandPts[ci]}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">pts</span>`;
          } else if (hasNet[ci]) {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${grandNet[ci]}</span><span style="font-size:0.8rem;color:var(--muted);margin-left:3px;">net</span>`;
          } else {
            scoreHtml = `<span style="font-family:var(--font-ui);font-weight:800;font-size:1.4rem;color:var(--white);">${grandGross[ci] || '–'}</span>`;
          }
          return { name: shortName(c.label), color: c.color, scoreHtml };
        });

    namesBar.innerHTML = barCols.map(bc => `
      <div style="display:flex;flex-direction:column;gap:1px;">
        <span style="font-family:var(--font-ui);font-weight:800;font-size:1.6rem;color:${bc.color};line-height:1;">${bc.name}</span>
        <div style="display:flex;align-items:baseline;gap:3px;">${bc.scoreHtml}</div>
      </div>`).join('');
  }

  // ── Wire cell taps ─────────────────────────────────────────────

  listEl.querySelectorAll('td.asc-score-cell[data-h]').forEach(td => {
    const h   = parseInt(td.dataset.h);
    const ci  = parseInt(td.dataset.ci);
    const entry = byHole[h];
    if (!entry) return; // unplayed hole — not editable

    td.addEventListener('click', (e) => {
          if (_pickerJustClosed) return;
      _openAmendScorePicker(h, ci);
    });
    td.addEventListener('touchend', (e) => {
          if (_pickerJustClosed) return;
      e.preventDefault();
      _openAmendScorePicker(h, ci);
    }, { passive: false });
  });
}

// Open the score picker for a specific hole+column in the amend scorecard.
// After score is confirmed, editHole() rebuilds state and the scorecard re-renders live.
function _openAmendScorePicker(hIdx, colIdx) {
  const fmt      = gameState.format;
  const entry    = gameState.log[hIdx];
  if (!entry) return;

  const par = gameState.par[hIdx];
  const isPairFmt = isOwnBallPairs(gameState) || ['foursomes','greensomes'].includes(fmt);
  const isTexas   = fmt === 'texas';

  if (isPairFmt || isTexas) {
    // For pair/texas formats, fall through to the existing openHoleEdit modal
    // (these need to enter both players' scores or the team score+driver)
    _holeEditFromScorecard = true;  // tell btn-hole-edit-confirm to skip diff modal
    openHoleEdit(holeNo(gameState, hIdx));
    return;
  }

  // Individual player: work out which player index this column maps to
  const pi = colIdx; // for individual formats cols are 1-to-1 with players

  // Use the existing score picker — but wire its completion to editHole() + re-render
  _amendPickerHIdx = hIdx;
  _amendPickerPi   = pi;
  _amendPickerPar  = par;
  _amendPickerMode = true;

  // Set the cv element to the existing score so the picker shows it selected
  const cvEl = document.getElementById(`cv${pi}`);
  if (cvEl) {
    cvEl.dataset.value = String(entry.grosses?.[pi] ?? '');
  }

  openScorePicker(pi, hIdx, par);
}

let _amendPickerHIdx = null;
let _amendPickerPi   = null;
let _amendPickerPar  = null;
let _amendPickerMode = false;
// Flag: true when openHoleEdit was opened from Scorecard Edit overlay.
// Used in btn-hole-edit-confirm to skip the diff modal for that path.
let _holeEditFromScorecard = false;
function closeAmendOverlay() {
  const overlay = document.getElementById('amend-overlay');
  if (overlay) overlay.style.display = 'none';
}

window.startAmendFromHole = startAmendFromHole; // expose for inline onclick in dynamic HTML
function startAmendFromHole(holeIdx) {
  closeAmendOverlay();
  _amendOriginalHole = gameState.log.length;
  _amendFromHole     = holeIdx;
  _amendMode         = true;
  gameState.hole     = holeIdx;

  // Amber record button
  const recBtn = document.getElementById('btn-record-hole');
  if (recBtn) { recBtn.textContent = 'CONFIRM HOLE →'; recBtn.style.background = '#b45309'; }

  // Banner
  document.getElementById('amend-banner')?.remove();
  const banner = document.createElement('div');
  banner.id = 'amend-banner';
  Object.assign(banner.style, {background:'#b45309',color:'#fff',padding:'0.5rem 1rem',fontFamily:'Inter,sans-serif',fontSize:'0.9rem',fontWeight:'800',letterSpacing:'0.04em',textAlign:'center'});
  banner.textContent = `AMEND MODE — Hole ${holeNo(gameState, holeIdx)} of ${gameState.log.length} · Confirm each hole to recalculate`;
  document.getElementById('screen-game')?.prepend(banner);

  renderScoreHeader();
  renderHolePanel();
}

function exitAmendMode() {
  _amendMode = false; _amendFromHole = null; _amendOriginalHole = null;
  const recBtn = document.getElementById('btn-record-hole');
  if (recBtn) { recBtn.textContent = 'Next hole →'; recBtn.style.background = ''; }
  document.getElementById('amend-banner')?.remove();
  updateAmendBtn();
  renderScoreHeader();
  renderHolePanel();
}

document.getElementById('btn-amend-scores')?.addEventListener('click', openAmendOverlay);
document.getElementById('btn-amend-cancel')?.addEventListener('click', closeAmendOverlay);

document.getElementById('btn-record-hole')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-record-hole');
  if (btn?.disabled) return; // prevent double-tap
  if (btn) btn.disabled = true;
  try {
    // Instant — writes to IndexedDB first, Supabase syncs in background every 30s
    await recordHole();
  } finally {
    if (btn) btn.disabled = _wolfChoosing();
  }
});

async function recordHole() {
  if (_wolfChoosing()) return;
  const fmt = gameState.format;
  const h   = gameState.hole;
  const par = gameState.par[h];
  let grosses = [];

  const isFoursome      = fmt === 'foursomes' || fmt === 'greensomes'
    || _is2v2Scramble(gameState);
  const isTexas         = fmt === 'texas';
  const isGroupScramble = fmt === 'groupscramble';

  if (isFoursome) {
    // texas 2v2 match play AND foursomes/greensomes — two pair scores
    const vA = parseInt(document.getElementById('cv-pair-A')?.dataset?.value, 10);
    const vB = parseInt(document.getElementById('cv-pair-B')?.dataset?.value, 10);
    if (!vA || !vB) { _tell('Please enter scores for both pairs.'); return; }
    // For texas 2v2 match: also capture per-pair drivers if selected
    const driverA = parseInt(document.querySelector('[data-pair-driver="A"].active')?.dataset?.pi ?? '-1', 10);
    const driverB = parseInt(document.querySelector('[data-pair-driver="B"].active')?.dataset?.pi ?? '-1', 10);
    const mustDrive = h >= gameState.log.length && (fmt === 'greensomes' || (isTexas && (gameState.texasDrivesTotal != null || gameState.texasDrivesPar3 != null)));
    if (mustDrive && _concede == null && (driverA < 0 || driverB < 0)) { _tell(`Choose whose drive ${_sideName(gameState, driverA < 0 ? 0 : 1)} used.`); return; }
    if (isScrambleMatch(gameState) && h === gameState.log.length && h === (gameState.numHoles ?? 18) - 1) {
      const owed = _drivesOwed(gameState, { par, grosses: [vA, vB, driverA, driverB] });
      if (owed.length && !(await _ask('Minimum drives not met', `${_listNames(owed)}. This doesn’t change the result.`, 'Finish round', { no: 'Go back' }))) return;
    }
    grosses = [vA, vB];
    // Always store both so one pair's choice is never read as the other's (-1 = not chosen)
    if (driverA >= 0 || driverB >= 0) grosses.push(driverA, driverB);
    if (_concede != null) grosses = concededHole(_concede, [driverA, driverB]);
  } else if (isGroupScramble) {
    const scoreEl  = document.getElementById('cv-team');
    const gross    = parseInt(scoreEl?.dataset?.value, 10);
    const driverEl = document.querySelector('.texas-driver-btn.active');
    const driver   = driverEl ? parseInt(driverEl.dataset.pi, 10) : -1;
    if (!gross || gross < 1) { _tell('Please enter a score for the team.'); return; }
    grosses = [gross, driver === -1 ? 0 : driver];
  } else if (isTexas) {
    const scoreEl  = document.getElementById('cv-team');
    const gross    = parseInt(scoreEl?.dataset?.value, 10);
    const driverEl = document.querySelector('.texas-driver-btn.active');
    const driver   = driverEl ? parseInt(driverEl.dataset.pi, 10) : -1;
    if (!gross || gross < 1) { _tell('Please enter a score for the team.'); return; }
    // If drive quotas are set, require a driver to be selected
    const hasQuota = (gameState.texasDrivesTotal != null) || (gameState.texasDrivesPar3 != null);
    if (hasQuota && driver === -1) {
      _tell('Please select whose drive was used for this hole.');
      return;
    }
    grosses = [gross, driver === -1 ? 0 : driver];
  } else {
    for (let i = 0; i < gameState.names.length; i++) {
      const el = document.getElementById(`cv${i}`);
      const v  = parseInt(el?.dataset?.value, 10);
      if (!v || v < 1) { _tell(`Please enter a score for ${gameState.names[i]}.`); return; }
      grosses.push(v);
    }
    const drives = _chosenDrives(gameState);
    if (gameState.minDrives && drives.some(d => d < 0)) {
      _tell('Please select whose drive was used for this hole.');
      return;
    }
    grosses.push(...drives, ..._wolfChoice(gameState));
    if (fmt === 'wolf' && h < gameState.log.length && !(await _confirmWolfEdit(h, grosses))) return;
  }

  // Collect pickup flags from DOM before processHole overwrites the panel
  const isPickedUp  = id => document.getElementById(id)?.dataset?.pickup === '1';
  const pickupFlags = isFoursome ? ['A', 'B'].map(l => isPickedUp(`cv-pair-${l}`))
    : gameState.names.map((_, i) => isPickedUp(`cv${i}`));
  const pickupKey   = isFoursome ? 'pairPickups' : 'pickups';

  const prevGroupStates  = gameState.allGroupStates;
  const totalPlayedHoles = gameState.log?.length ?? 0;
  const isEditingPast    = h < totalPlayedHoles;
  const untouched        = !isEditingPast && !_giTouched;

  // groupscramble uses the same game.js logic as texas (single team, gross+driverIdx)
  // Temporarily map format so processHole/editHole handle it correctly
  const _gsFormatSwap = isGroupScramble;
  if (_gsFormatSwap) { gameState = { ...gameState, format: 'texas', texasScoringFmt: 'stableford' }; }

  if (isEditingPast) {
    gameState = _applyEdit(gameState, h, grosses);
      gameState.hole = h + 1;
  } else {
    gameState = processHole(gameState, grosses);
  }

  if (_gsFormatSwap) { gameState = { ...gameState, format: 'groupscramble', texasScoringFmt: undefined }; }

  // Stamp pickup flags onto the log entry so scorecard can display P.Up correctly.
  const savedEntry = gameState.log[isEditingPast ? h : gameState.log.length - 1];
  if (savedEntry) {
    if (pickupFlags.some(Boolean)) savedEntry[pickupKey] = pickupFlags;
    else delete savedEntry[pickupKey];
  }

  if (prevGroupStates) {
    gameState.allGroupStates = prevGroupStates;
    gameState.allGroupStates[0] = gameState;
  }

  _wolfEdit = null;
  if (!isEditingPast) delete gameState.wolfPick;
  const openHole = openWolfHole(gameState); // an edit gave this hole a new Wolf: choose there next

  // ── Edit via the Holes button (not amend mode) ──
  // editHole() has already rebuilt every total from the log, so the match score / holes won
  // are current. Put the scorer back on the next unplayed hole (or the last hole if all are played).
  if (isEditingPast && !_amendMode) {
    gameState.hole = Math.min(gameState.log.length, (gameState.numHoles ?? 18) - 1);
    if (gameState.matchDecided && _matchLead(gameState) != null
        && !matchPlayIsOver(_matchLead(gameState), gameState.log.length, gameState.numHoles ?? 18)) {
      gameState.matchDecided = false; // the edit reopened a match that had been called
    }
    if (prevGroupStates) { gameState.allGroupStates = prevGroupStates; gameState.allGroupStates[0] = gameState; }
    // Round already complete: save the edit and go straight back to the summary
    if (openHole < 0 && gameState.log.length >= (gameState.numHoles ?? 18)) {
      await _persistNow();
      showEndRound();
      return;
    }
  }

  if (openHole >= 0) gameState.hole = openHole;

  // ── AMEND MODE: advance through remaining played holes or exit ──
  if (_amendMode) {
    const nextHole   = h + 1;
    const lastPlayed = (gameState.log?.length ?? 0) - 1;
    if (nextHole <= lastPlayed) {
      gameState.hole = nextHole;
      const banner = document.getElementById('amend-banner');
      if (banner) banner.textContent =
        `AMEND MODE — Hole ${holeNo(gameState, nextHole)} of ${gameState.log.length} · Confirm each hole to recalculate`;
      const snap = _buildStateToSave();
      if (snap) idbSaveSeq(roundId, snap, _nextSeq()).catch(() => {});
      renderScoreHeader(); renderHolePanel();
      return;
    } else {
      gameState.hole = _amendOriginalHole ?? gameState.log.length;
      exitAmendMode();
      updateAmendBtn();
    }
  }

  // ── LOCAL-FIRST: await durable IndexedDB write before advancing UI ──
  // Stage 1: sequence-guarded, awaited save with visible status.
  const stateSnap = _buildStateToSave();
  if (stateSnap) {
    const seq = _nextSeq();
    _setSaveStatus('saving');
    try {
      await idbSaveSeq(roundId, stateSnap, seq);
      _setSaveStatus('saved');
    } catch (saveErr) {
      console.warn('[idb] hole save failed', saveErr);
      _setSaveStatus('failed', async () => {
        _setSaveStatus('saving');
        try {
          await idbSaveSeq(roundId, _buildStateToSave(), _nextSeq());
          _setSaveStatus('saved');
        } catch (retryErr) {
          console.error('[idb] retry save failed', retryErr);
          _setSaveStatus('failed', null);
        }
      });
    }
  }

  // Fire-and-forget cloud push after each hole — sends current totals only,
  // not a delta. Safe to fail: next hole's push self-corrects.
  if (_lbGetCode()) {
    pushScoresToCloud({ textContent: '', style: {}, disabled: false }).catch(() => {});
  }
  _tournSaved();

  if (_matchLead(gameState) != null) {
    const played = gameState.log.length;
    const total  = gameState.numHoles ?? 18;
    // On the last hole the round summary says who won
    if (played < total && matchPlayIsOver(_matchLead(gameState), played, total) && !gameState.matchDecided) {
      gameState.matchDecided = true;
      showMatchWonModal();
      // Persist state at match end
      _persistNow().catch(e => console.warn('[sync] flush at match end failed', e));
      return;
    }
  }

  // Advance UI immediately — no waiting for network
  if (gameState.hole >= (gameState.numHoles ?? 18)) {
    await _persistNow(); // persist state before showing end screen
    showEndRound();
    return;
  }
  renderScoreHeader();
  renderHolePanel();
  updater.moment();
  // Next was pressed with nothing entered. That is right when everyone made par, so say what was saved.
  if (untouched) _toast(`Hole ${holeNo(gameState, h)} saved as par${gameState.names.length > 1 && !isFoursome && !_isTeamScramble(gameState) ? ' for everyone' : ''}`, { label: 'Change', run: () => { if (gameState?.log?.[h]) jumpToHole(h); } });
}

// Amend button — enabled once at least one hole is played
function updateAmendBtn() {
  const btn = document.getElementById('btn-amend-scores');
  if (!btn) return;
  btn.disabled = !(gameState?.log?.length > 0);
}

document.getElementById('btn-finish-early')?.addEventListener('click', () => showEndRound());
document.getElementById('btn-game-abandon')?.addEventListener('click', async () => {
  // "Home" — save the round as paused so it appears in Active Games, then go home
  await doAbandon(false);
});

document.getElementById('btn-game-leaderboard')?.addEventListener('click', () => (gameState?.tourn ? tourneyFlow.boardFor(gameState.tourn.code) : showLeaderboard()));
document.getElementById('leaderboard-back')   ?.addEventListener('click', () => showScreen('screen-game'));
document.getElementById('btn-lb-score')       ?.addEventListener('click', () => showScreen('screen-game'));
document.getElementById('btn-lb-card')        ?.addEventListener('click', () => { showScreen('screen-game'); document.getElementById('btn-game-scorecard')?.click(); });
document.getElementById('btn-lb-details')     ?.addEventListener('click', () => { showScreen('screen-game'); openGameSummary(); });
document.getElementById('btn-lb-share')       ?.addEventListener('click', shareStandings);
document.getElementById('hole-detail-close')  ?.addEventListener('click', closeHoleDetail);
document.getElementById('hole-detail-backdrop')?.addEventListener('click', closeHoleDetail);
['online', 'offline'].forEach(ev => window.addEventListener(ev, () => {
  if (gameState && document.getElementById('screen-leaderboard')?.classList.contains('active')) _renderLbHead();
}));

let leaderboardChannel = null;
let _lbViewMode    = 'total';    // 'total' | 'byround'
let _lastSharedAt = null;        // when scores last reached the shared leaderboard
let _lbCloudScores = null;       // last fetched cloud scores payload

// Wire leaderboard action buttons (once)
(function _wireLbActions() {
  document.getElementById('btn-lb-update')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-lb-update');
    if (btn) { btn.textContent = 'Updating…'; btn.disabled = true; }
    try {
      // Push local scores first, then pull all cloud scores
      const pushBtn = { textContent: '', style: {}, disabled: false };
      await pushScoresToCloud(pushBtn).catch(err => console.warn('[LB] Update push failed:', err));
      // Pull cloud scores (works for both hub and regular games)
      const code = _lbGetCode();
      if (code) {
        const data = await _workerFetch(`/scores/${code.toUpperCase()}`);
        _lbCloudScores = data;
      }
      renderLeaderboard();
      if (btn) { btn.textContent = '✓ Updated'; setTimeout(() => { if (btn) btn.textContent = '⟳ Update'; }, 2000); }
    } catch (e) {
      if (btn) { btn.textContent = '✗ Failed'; setTimeout(() => { if (btn) btn.textContent = '⟳ Update'; }, 2000); }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btn-lb-view-toggle')?.addEventListener('click', async () => {
    _lbViewMode = _lbViewMode === 'total' ? 'byround' : 'total';
    const btn = document.getElementById('btn-lb-view-toggle');
    // 'total' = per-round columns view (default); 'byround' = flat total only
    if (btn) btn.textContent = _lbViewMode === 'total' ? 'Total Only' : 'By Round';
    // If switching to per-round view and we have no cloud scores yet, fetch them now
    if (_lbViewMode === 'total' && !_lbCloudScores) {
      if (btn) { btn.textContent = '⏳…'; btn.disabled = true; }
      try {
        const code = _lbGetCode();
        if (code) {
          const data = await _workerFetch(`/scores/${code.toUpperCase()}`);
          _lbCloudScores = data;
        }
      } catch {}
      if (btn) { btn.textContent = 'Total'; btn.disabled = false; }
    }
    renderLeaderboard();
  });

  document.getElementById('btn-lb-copy-url')?.addEventListener('click', async () => {
    const code = _lbGetCode();
    if (!code) return;
    const url = `${APP_BASE_URL}live?code=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      const btn = document.getElementById('btn-lb-copy-url');
      if (btn) { btn.textContent = '✓ Copied!'; setTimeout(() => { if (btn) btn.textContent = 'Copy URL'; }, 2000); }
    } catch {}
  });
})();

function _lbGetCode() {
  try {
    if (gameState?.gameCode) return gameState.gameCode;
    if (gameState?.casual) return null; // never push a casual round to a tournament
    const stored = localStorage.getItem('lb-game-code');
    if (stored) return stored;
    const ts = _tournState();
    if (ts.active && ts.code && ts.code !== '__error__') return ts.code;
  } catch {}
  return null;
}

function showLeaderboard() {
  showScreen('screen-leaderboard');
  // Show/hide action bar buttons based on whether a code exists
  const code = _lbGetCode();
  const updateBtn = document.getElementById('btn-lb-update');
  const copyBtn   = document.getElementById('btn-lb-copy-url');
  const toggleBtn = document.getElementById('btn-lb-view-toggle');
  // Update button only relevant when scores are being shared (game has a code)
  if (updateBtn) updateBtn.style.display = code ? '' : 'none';
  if (copyBtn)   copyBtn.style.display   = code ? '' : 'none';
  // Show toggle in any active tournament — local tournament state OR hub game
  const ts = (() => { try { return _tournState(); } catch { return {}; } })();
  const isTournActive = ts.active || !!gameState.tournamentId || !!gameState._hubTournamentCode;
  console.log('[LB] showLeaderboard: code=', code, 'isTournActive=', isTournActive,
    'gameCode=', gameState?.gameCode, 'hubCode=', gameState?._hubTournamentCode,
    'tournamentId=', gameState?.tournamentId, 'ts.active=', ts?.active);
  // In tournament mode replace the toggle button with a static title above the table
  if (toggleBtn) toggleBtn.style.display = 'none';
  // Default to per-round columns view in tournaments
  _lbViewMode = isTournActive ? 'total' : 'byround';
  // On every leaderboard open: push local scores then fetch all cloud scores.
  // This ensures all devices see up-to-date scores without needing the Update button.
  if (isTournActive && code) {
    _lbCloudScores = null;  // clear stale data
    const tableEl = document.getElementById('leaderboard-table');
    if (tableEl) tableEl.innerHTML = '<div style="padding:2rem;text-align:center;color:var(--muted);">Syncing scores…</div>';
    // Push local scores first (non-fatal if it fails — we still fetch and render)
    const pushPromise = pushScoresToCloud({ textContent: '', style: {}, disabled: false }).catch(err => {
      console.warn('[LB] Auto-push failed (non-fatal):', err);
    });
    // After push, fetch all cloud scores and render
    pushPromise.then(() => {
      console.log('[LB] Fetching /scores/' + code.toUpperCase());
      return _workerFetch(`/scores/${code.toUpperCase()}`);
    }).then(data => {
      console.log('[LB] Cloud scores fetched OK:', JSON.stringify(data)?.slice(0, 200));
      _lbCloudScores = data;
      renderLeaderboard();
    }).catch(err => {
      console.error('[LB] Cloud scores fetch FAILED:', err);
      renderLeaderboard(); // fall back to local-only on network error
    });
  } else {
    console.log('[LB] No tournament or no code — rendering local only');
    renderLeaderboard();
  }
  // Subscribe to all group states for live updates
  if (leaderboardChannel) realtimeUnsubscribe(leaderboardChannel);
  leaderboardChannel = realtimeSubscribeRound(roundId, remote => {
    if (remote?.game_state) {
      // Merge updated group state
      const gi = (remote.game_state.groupNumber ?? 1) - 1;
      if (gameState.allGroupStates) {
        gameState.allGroupStates[gi] = remote.game_state;
      }
      renderLeaderboard();
    }
  });
}

function renderLdNtpLeaderboardCard() {
  const container = document.getElementById('leaderboard-ld-ntp');
  if (!container) return;

  const states = gameState.allGroupStates?.length ? gameState.allGroupStates : [gameState];
  const ldData  = buildSideCompResults(states, 'ld');
  const ntpData = buildSideCompResults(states, 'ntp');

  if (!ldData.holes.length && !ntpData.holes.length) { container.innerHTML = ''; return; }

  const rowsFor = (data, kind) => data.holes.map(holeNum => {
    const r = data.byHole[holeNum];
    const label = kind === 'ld' ? '🏌️' : '🎯';
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;
                  padding:0.55rem 0.85rem;border-bottom:1px solid var(--border);">
        <div style="display:flex;align-items:center;gap:8px;">
          <span style="font-size:1.1rem;">${label}</span>
          <span style="font-family:var(--font-ui);font-weight:700;font-size:0.95rem;color:var(--muted2);">
            Hole ${holeNum}
          </span>
        </div>
        ${r
          ? `<div style="text-align:right;">
              <span style="font-family:var(--font-ui);font-weight:800;font-size:1.05rem;">${r.playerName}</span>
              <span style="color:${kind === 'ld' ? 'var(--gold)' : 'var(--blue)'};font-weight:800;margin-left:6px;">
                ${kind === 'ld' ? `${r.yards} yds` : `${r.cm} cm`}
              </span>
            </div>`
          : `<span style="color:var(--muted);font-size:0.85rem;">Not yet marked</span>`}
      </div>`;
  }).join('');

  container.innerHTML = `
    <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);
                margin-bottom:1rem;overflow:hidden;">
      ${ldData.holes.length ? `
        <div style="padding:0.5rem 0.85rem;background:rgba(6,122,69,0.08);
                    font-size:0.75rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--gold);">
          Longest Drive
        </div>${rowsFor(ldData, 'ld')}` : ''}
      ${ntpData.holes.length ? `
        <div style="padding:0.5rem 0.85rem;background:rgba(91,163,217,0.08);
                    font-size:0.75rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--blue);">
          Nearest the Pin
        </div>${rowsFor(ntpData, 'ntp')}` : ''}
    </div>`;
}

// ── Hole-by-hole board (js/board.js does the drawing) ────────────
const _boardNames = gs => ({ first: i => _firstName(gs, i), side: s => _sideName(gs, s) });

// Draw the board into el and wire its rows. Returns false when the game has no board view.
function _renderBoard(el, gs, { live = false } = {}) {
  const model = boardModel(gs, _boardNames(gs));
  if (!model) return false;
  el.innerHTML = boardHtml(model);
  el.querySelectorAll('[data-hole]').forEach(b => b.addEventListener('click', () => openHoleDetail(gs, +b.dataset.hole, live)));
  el.querySelectorAll('[data-col]').forEach(b => {
    const key = model.cols[+b.dataset.col].key;
    if (live && key) b.addEventListener('click', () => openPlayerHoles(null, null, { ...key }));
    else b.disabled = true;
  });
  return true;
}

// Title, course line and LIVE / FINAL / OFFLINE on the round's leaderboard.
function _renderLbHead() {
  const gs = gameState, off = !navigator.onLine;
  const final = (gs.log?.length ?? 0) >= (gs.numHoles ?? 18);
  const pct = gs.allowancePct != null ? `${gs.allowancePct}%` : '';
  const pill = document.getElementById('leaderboard-pill');
  document.getElementById('leaderboard-title').textContent = _gameTitle(gs);
  document.getElementById('leaderboard-meta').innerHTML = off
    ? `Saved on this phone${_lastSharedAt ? `, last shared ${_lastSharedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}`
    : `${_esc([gs.courseName, pct].filter(Boolean).join(' · '))} ${_roundTee(gs)}`;
  pill.textContent = off ? 'OFFLINE' : final ? 'FINAL' : 'LIVE';
  pill.classList.toggle('is-quiet', off || final);
}

function closeHoleDetail() {
  ['hole-detail', 'hole-detail-backdrop'].forEach(id => { document.getElementById(id).style.display = 'none'; });
}

function openHoleDetail(gs, h, live) {
  const e = gs.log?.[h], n = holeNo(gs, h);
  document.getElementById('hole-detail-title').textContent = `Hole ${n}`;
  document.getElementById('hole-detail-sub').textContent = [`Par ${gs.par[h]}, stroke index ${gs.si[h]}`, e?.edited ? 'edited after it was scored' : ''].filter(Boolean).join(', ');
  const rows = holeDetail(gs, h, _boardNames(gs));
  const side = [['ldResults', 'Longest drive'], ['ntpResults', 'Nearest the pin']]
    .filter(([k]) => gs[k]?.[n]?.playerName).map(([k, label]) => `${label}: ${_esc(gs[k][n].playerName)}`);
  const said = [e ? _esc(_holeOutcome(gs, e)) : 'Not played yet', ...side].filter(Boolean);
  document.getElementById('hole-detail-body').innerHTML = `
    ${said.length ? `<div class="hd-said">${said.join('<br>')}</div>` : ''}
    ${rows.map(r => `<div class="hd-line${r.on ? ' is-on' : ''}"><div><b>${_esc(r.name)}</b><small>${_esc(r.sub)}</small></div><strong>${_esc(r.value)}</strong></div>`).join('')}
    ${live && e ? `<button type="button" class="btn btn-primary" id="hole-detail-edit">Edit hole ${n}</button>` : ''}`;
  document.getElementById('hole-detail-edit')?.addEventListener('click', () => {
    closeHoleDetail();
    showScreen('screen-game');
    jumpToHole(h);
  });
  document.getElementById('hole-detail').style.display = 'block';
  document.getElementById('hole-detail-backdrop').style.display = 'block';
}

// Send the current standings as a short message, with the live link if this round has one.
async function shareStandings() {
  const gs = gameState, model = boardModel(gs, _boardNames(gs));
  if (!model) return;
  const now = _standing(gs);
  const scores = model.cols[0].key ? model.cols.map(c => `${c.label} ${c.total}`).join(', ') : '';
  const text = [`${_gameTitle(gs)}${gs.courseName ? ` at ${gs.courseName}` : ''}`, `${now.title}. ${now.sub}.`, scores].filter(Boolean).join('\n');
  const url  = gs.gameCode ? `${APP_BASE_URL}live?code=${gs.gameCode}` : undefined;
  const btn  = document.getElementById('btn-lb-share');
  try {
    if (navigator.share) { await navigator.share(url ? { text, url } : { text }); return; }
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    btn.textContent = 'Copied';
  } catch (e) {
    if (e?.name === 'AbortError') return;
    btn.textContent = 'Couldn’t share';
  }
  setTimeout(() => { btn.textContent = 'Share'; }, 2000);
}

function renderLeaderboard() {
  const fmt       = gameState.format;
  // Use offline-first tournament state; fall back to Supabase tournamentId or hub code
  const _ts       = (() => { try { return _tournState(); } catch { return {}; } })();
  const isTourney = (_ts.active && !gameState.casual) || !!gameState.tournamentId || !!gameState._hubTournamentCode;
  const tableEl   = document.getElementById('leaderboard-table');
  const metaEl    = document.getElementById('leaderboard-meta');
  if (!tableEl) return;

  const TEAM_PAIR_FORMATS = ['betterball','csm','foursomes','greensomes','best2','texas'];
  const isTeamPairFmt = TEAM_PAIR_FORMATS.includes(fmt);
  const tournGameType = isTourney ? ((typeof activeTournament !== 'undefined' ? activeTournament : null)?.scoring_mode_team ?? 'individual') : null;
  const isTeamScored  = isTourney && isTeamPairFmt && tournGameType !== 'individual';

  // Determine score label from format
  const isStroke   = fmt === 'stroke';
  const isTexas    = fmt === 'texas';
  const isMatch    = ['match','betterball','csm','foursomes','greensomes'].includes(fmt);
  const isSkins    = fmt === 'skins';
  const isItc      = fmt === 'itc';
  const isPoints   = ['stableford','split6','itc'].includes(fmt);
  const texasSbFmt = isTexas && (gameState.texasScoringFmt ?? 'stableford') === 'stableford';
  const scoreLabel = isTexas   ? (texasSbFmt ? 'Pts' : 'Gross')
    : isStroke  ? 'Net'
    : isMatch && !isTeamScored ? 'Holes'
    : isMatch && isTeamScored  ? 'Pts'  // match results converted to pts for tournament accumulation
    : isSkins   ? 'Skins'
    : isItc     ? 'Pts'
    : 'Pts'; // stableford, split6, best2

  // Update hero title and meta
  const titleEl = document.getElementById('leaderboard-title');
  if (titleEl) titleEl.textContent = 'Leaderboard';
  metaEl.textContent = [_gameTitle(gameState), `Through ${_pl(gameState.log?.length ?? 0, 'hole')}`].join(' · ');

  // Hide names row by default — shown inside buildMatchLeaderboard for match formats
  const namesRow = document.getElementById('leaderboard-names-row');
  if (namesRow && !isMatch) namesRow.style.display = 'none';

  renderLdNtpLeaderboardCard();

  // One group in a normal round: the hole-by-hole board. Tournaments and rounds shared
  // between groups keep the ranked tables below.
  const lbScreen = document.getElementById('screen-leaderboard');
  const oneGroup = !isTourney && (gameState.allGroupStates ?? [gameState]).filter(s => s?.names).length <= 1;
  const onBoard  = oneGroup && _renderBoard(tableEl, gameState, { live: true });
  lbScreen.classList.toggle('is-board', onBoard);
  if (onBoard) {
    if (namesRow) namesRow.style.display = 'none';
    const now = _standing(gameState);
    document.getElementById('lb-now-title').textContent = now.title;
    document.getElementById('lb-now-sub').textContent   = now.sub.split(',')[0];
    _renderLbHead();
    return;
  }

  // ── ROUND LEADERBOARD: team rows for team/pairs formats ───────────
  // Applies whether or not this is a tournament — a team/pairs format always
  // shows team-level rows in the round view (one row per group).
  if (isTeamPairFmt) {
    const states = gameState.allGroupStates ?? [gameState];
    const rows = states.filter(s => s && s.names).map((s, i) => {
      const teamName = s.teamName ?? `Team ${s.groupNumber ?? i + 1}`;
      const members  = s.names.join(', ');
      const holesPlayed = s.log?.length ?? 0;
      let score;
      if (isTexas) {
        score = texasSbFmt ? (s.texasPts ?? 0) : (s.grossTotal ?? 0);
      } else if (fmt === 'best2') {
        score = s.groupTotal ?? 0;
      } else {
        // betterball/csm/foursomes/greensomes — show match status for THIS round
        const ms = s.matchScore ?? 0;
        const up = Math.abs(ms);
        score = ms === 0 ? 'All Sq' : (ms > 0 ? `${up} Up` : `${up} Down`);
      }
      return { teamName, members, score, holesPlayed };
    });

    // Foursomes/greensomes team stableford/stroke leaderboard
    const teamMode = gameState.teamScoringMode ?? 'match';
    if (['foursomes','greensomes'].includes(fmt) && teamMode !== 'match') {
      const isTeamSb = teamMode === 'stableford';
      const pairRows = [];
      states.filter(s=>s?.names).forEach((s,i) => {
        const n0=s.names[0],n1=s.names[1],n2=s.names[2],n3=s.names[3];
        const namesA = [n0,n1].filter(Boolean).map(n=>shortName(n)).join(' & ');
        const namesB = [n2,n3].filter(Boolean).map(n=>shortName(n)).join(' & ');
        const scoreA = isTeamSb ? (s.teamPts?.[0]??0) : (s.teamNets?.[0]??0);
        const scoreB = isTeamSb ? (s.teamPts?.[1]??0) : (s.teamNets?.[1]??0);
        const thru   = s.log?.length ?? 0;
        pairRows.push({ label: s.pairName??namesA, sub: namesA, score: scoreA, thru });
        if (namesB) pairRows.push({ label: namesB, sub: '', score: scoreB, thru });
      });
      pairRows.sort((a,b) => isTeamSb ? b.score-a.score : a.score-b.score);
      tableEl.innerHTML = buildLeaderboardTable(pairRows.map((r,i)=>({rank:i+1,...r,isLead:i===0})), isTeamSb?'Pts':'Net', 'Shots');
      return;
    }

    // Match formats: use hole-by-hole leaderboard for single group
    if (isMatch) {
      const gs = states[0] ?? gameState;
      tableEl.innerHTML = buildMatchLeaderboard(gs);
      return;
    }

    // Texas matchplay — same hole-by-hole view as foursomes match
    if (isTexas && (gameState.texasScoringFmt ?? 'stableford') === 'match') {
      tableEl.innerHTML = buildMatchLeaderboard(states[0] ?? gameState);
      return;
    }

    // Non-match pairs (best2, texas): standard table
    const numericRows = rows.filter(r => typeof r.score === 'number');
    const nonNumericRows = rows.filter(r => typeof r.score !== 'number');
    numericRows.sort((a, b) => (isTexas && !texasSbFmt) ? a.score - b.score : b.score - a.score);
    const sortedRows = [...numericRows, ...nonNumericRows];

    tableEl.innerHTML = buildLeaderboardTable(
      sortedRows.map((r, rank) => ({
        rank:   rank + 1,
        label:  r.teamName,
        sub:    r.members,
        score:  r.score,
        thru:   r.holesPlayed,
        isLead: rank === 0,
      })),
      scoreLabel,
      typeof sortedRows[0]?.score === 'number' ? 'Shots' : undefined
    );

    // In tournament team mode, also show a hint that the full tournament
    // standings (cumulative) are available via the tournament detail screen.
    return;
  }

  // ── Non-tournament, non-team format: live group scores ────────────
  if (!isTourney) {
    const states = gameState.allGroupStates ?? [gameState];

    // Match (1v1): use hole-by-hole leaderboard
    if (isMatch) {
      const gs = (gameState.allGroupStates ?? [gameState])[0] ?? gameState;
      tableEl.innerHTML = buildMatchLeaderboard(gs);
      return;
    }

    // ITC: read pts directly from authoritative gameState.pts (not totals, which may lag after edits)
    if (isItc) {
      const gs = states[0] ?? gameState;
      const names = gs.names ?? [];
      const pts   = gs.pts ?? [];
      const holesPlayed = gs.log?.length ?? 0;
      const itcRows = names.map((nm, i) => {
        const gross = (gs.log ?? []).reduce((s, e) => s + (e.grosses?.[i] ?? 0), 0);
        return {
          rank:       0,
          label:      nm,
          sub:        null,
          score:      pts[i] ?? 0,
          extraScore: gross || undefined,
          thru:       holesPlayed,
          isLead:     false,
        };
      });
      itcRows.sort((a, b) => b.score - a.score);
      itcRows.forEach((r, i) => { r.rank = i + 1; r.isLead = i === 0; });
      tableEl.innerHTML = buildLeaderboardTable(itcRows, 'Pts', 'Shots');
      return;
    }

    const rows = buildMultiGroupLeaderboard(states);

    if (!rows.length) {
      tableEl.innerHTML = '<div style="padding:2rem;text-align:center;color:var(--muted);">No scores yet.</div>';
      return;
    }

    // All individual formats show Shots as a secondary column alongside their primary score
    const showShotsCol = !isMatch; // match already shows shots inside buildMatchLeaderboard

    tableEl.innerHTML = buildLeaderboardTable(
      rows.map((r, rank) => {
        let score;
        if (isStroke) score = r.net ?? '--';
        else          score = r.pts ?? '--';
        return {
          rank:       rank + 1,
          label:      r.name,
          sub:        null,
          score,
          extraScore: showShotsCol && r.gross != null ? r.gross : undefined,
          thru:       r.holesPlayed,
          isLead:     rank === 0,
        };
      }),
      scoreLabel,
      showShotsCol ? 'Shots' : undefined
    );
    return;
  }

  // ── Tournament mode, individual format ──────────────────────────
  const numHolesPerRound = gameState.numHoles ?? 18;
  const liveHoles        = gameState.log?.length ?? 0;
  const liveStates       = gameState.allGroupStates ?? [gameState];
  const ts               = (() => { try { return _tournState(); } catch { return {}; } })();

  // Build live scores from current round (all groups)
  const liveScoreByName = {};
  liveStates.forEach(gs => {
    (gs.names ?? []).forEach((name, pi) => {
      liveScoreByName[name] = {
        pts:  isPoints ? (gs.totals?.[pi] ?? 0) : null,
        net:  isStroke ? (gs.totals?.[pi] ?? 0) : null,
        holes: gs.log?.length ?? 0,
        group: String(gs.groupNumber ?? 1),
      };
    });
  });

  // Merge cloud scores + live scores for tournament total view
  // _lbCloudScores format: { rounds: [ { round, group, players: [{name,pts,net,gross,holesPlayed}] } ] }
  const byName   = {};  // name -> { pts, net, roundScores: {r: pts} }
  const cloudRounds = new Set();

  if (_lbCloudScores?.rounds) {
    for (const grp of _lbCloudScores.rounds) {
      const rn = grp.round ?? 1;
      cloudRounds.add(rn);
      for (const p of (grp.players ?? [])) {
        if (!p.name) continue;
        if (!byName[p.name]) byName[p.name] = { pts: 0, net: 0, thru: 0, roundScores: {} };
        // Cloud stores netTotal/grossTotal (from pushScoresToCloud); also accept net/gross as fallback
        const pNet   = p.netTotal   ?? p.net   ?? 0;
        const pGross = p.grossTotal ?? p.gross  ?? 0;
        const pPts   = p.pts ?? 0;
        const pHoles = p.holesPlayed ?? 0;
        byName[p.name].pts += pPts;
        byName[p.name].net += pNet;
        byName[p.name].thru = (byName[p.name].thru ?? 0) + pHoles;
        byName[p.name].roundScores[rn] = { pts: pPts, net: pNet, gross: pGross, holes: pHoles };
      }
    }
  }

  // Add live round scores on top (current round)
  // Hub games store round number on gameState._hubTournRound; local tournaments use ts.currentRound
  const liveRound = gameState._hubTournRound ?? ts.currentRound ?? 1;
  for (const [name, live] of Object.entries(liveScoreByName)) {
    if (!byName[name]) byName[name] = { pts: 0, net: 0, thru: 0, roundScores: {} };
    const liveHolesThisPlayer = live.holes ?? 0;
    // Only add live if not already covered by cloud for this round
    if (!byName[name].roundScores[liveRound]) {
      byName[name].pts += isStroke ? (live.net ?? 0) : (live.pts ?? 0);
      byName[name].net += live.net ?? 0;
    }
    // Live data always wins for the current round's hole count (most up to date)
    const prevRoundHoles = (liveRound - 1) * numHolesPerRound;
    byName[name].thru = prevRoundHoles + liveHolesThisPlayer;
    byName[name].roundScores[liveRound] = {
      pts:   live.pts ?? 0,
      net:   live.net ?? 0,
      holes: liveHolesThisPlayer,
    };
  }

  // If no cloud or live data, fall back to live-only
  if (!Object.keys(byName).length) {
    const rows2 = buildMultiGroupLeaderboard(liveStates);
    tableEl.innerHTML = rows2.length
      ? buildLeaderboardTable(rows2.map((r,rank) => ({
          rank: rank+1, label: r.name, sub: null,
          score: isStroke ? (r.net ?? '--') : (r.pts ?? '--'),
          extraScore: r.gross ?? undefined, thru: r.holesPlayed, isLead: rank===0,
        })), scoreLabel, 'Shots')
      : '<div style="padding:2rem;text-align:center;color:var(--muted);">No scores yet. Press ⟳ Update to load.</div>';
    return;
  }

  // Sort
  const sortedPlayers = Object.entries(byName)
    .map(([name, d]) => ({ name, ...d }))
    .sort((a, b) => isStroke ? a.net - b.net : b.pts - a.pts);

  // ── Tournament title above the table ──
  const tournTitleEl = document.getElementById('lb-tourn-title');
  if (tournTitleEl) {
    if (isTourney) {
      tournTitleEl.style.display = '';
      tournTitleEl.textContent = _lbViewMode === 'total'
        ? 'Round by Round'
        : 'Total Tournament Points';
    } else {
      tournTitleEl.style.display = 'none';
    }
  }

  // ── Tournament view: per-round columns + cumulative total ──
  // Default view shows per-round columns; flat total via toggle.
  if (_lbViewMode === 'total') {
    const allRounds = Array.from(new Set([...cloudRounds, liveRound])).sort((a,b)=>a-b);
    const colW      = '2.6rem';
    const accent    = 'var(--accent,#3b82f6)';

    let html = `<div style="font-family:var(--font-ui);">`;
    // Header row — added Thru column
    html += `<div style="display:grid;grid-template-columns:1fr ${allRounds.map(()=>colW).join(' ')} 3rem 3.5rem;
      gap:0;padding:0.35rem 0.75rem;border-bottom:1.5px solid var(--border2);
      font-size:0.6rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--muted);">
      <div>Player</div>${allRounds.map(r => {
        const isLive = r === liveRound;
        return `<div style="text-align:center;${isLive ? `color:${accent};` : ''}">R${r}</div>`;
      }).join('')}
      <div style="text-align:center">Thru</div>
      <div style="text-align:center">${scoreLabel}</div></div>`;

    sortedPlayers.forEach((p, i) => {
      const isLd  = i === 0;
      const total = isStroke ? p.net : p.pts;
      const thruVal = p.thru ?? 0;
      const thruTxt = thruVal >= numHolesPerRound * allRounds.length ? 'F' : String(thruVal || '–');
      html += `<div style="display:grid;grid-template-columns:1fr ${allRounds.map(()=>colW).join(' ')} 3rem 3.5rem;
        gap:0;padding:0.6rem 0.75rem;border-bottom:1px solid var(--border2);
        background:${isLd ? 'rgba(6,122,69,0.07)' : 'transparent'};">
        <div style="font-size:0.85rem;font-weight:${isLd?'800':'600'};
          color:${isLd?'var(--gold)':'var(--text)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.name}</div>
        ${allRounds.map(r => {
          const rs    = p.roundScores[r];
          const s     = rs ? (isStroke ? rs.net : rs.pts) : '–';
          const isLive = r === liveRound;
          return `<div style="text-align:center;font-size:0.8rem;
            color:${isLive ? accent : 'var(--muted)'};">${s}</div>`;
        }).join('')}
        <div style="text-align:center;font-size:0.75rem;color:var(--muted);">${thruTxt}</div>
        <div style="text-align:center;font-size:0.85rem;font-weight:800;
          color:${isLd?'var(--gold)':'var(--text)'};">${total}</div>
      </div>`;
    });

    html += `<div style="padding:0.5rem 0.75rem;font-size:0.7rem;color:${accent};opacity:0.85;">
      R${liveRound} in progress</div>`;
    html += '</div>';
    tableEl.innerHTML = html;
  } else {
    // ── Flat total view (toggle or non-tournament) ──
    // Use per-player thru so players in different groups show their own hole count
    tableEl.innerHTML = buildLeaderboardTable(
      sortedPlayers.map((p, i) => ({
        rank:   i + 1,
        label:  p.name,
        sub:    null,
        score:  isStroke ? p.net : p.pts,
        thru:   p.thru ?? 0,
        isLead: i === 0,
      })),
      scoreLabel
    );
  }
}


// ================================================================
// MATCH LEADERBOARD — hole-by-hole view for match/betterball/pairs formats
// ================================================================
function buildMatchLeaderboard(state) {
  const fmt     = state.format;
  const isPairs = ['betterball','csm','foursomes','greensomes'].includes(fmt)
    || (fmt === 'texas' && (state.texasScoringFmt ?? 'stableford') === 'match');
  const isBB    = fmt === 'betterball';
  const isCSM   = fmt === 'csm';
  const isFG    = ['foursomes','greensomes'].includes(fmt);
  const log     = state.log ?? [];
  const si      = state.si  ?? [];
  const par     = state.par ?? [];
  const offset  = state.holeOffset ?? 0;
  const total   = state.numHoles ?? 18;

  // Name labels — pairs show both names
  const nameA = isPairs
    ? `${shortName(state.names[0]??'', state.names)} & ${shortName(state.names[1]??'', state.names)}`
    : (state.names[0] ?? 'Player 1');
  const nameB = isPairs
    ? `${shortName(state.names[2]??'', state.names)} & ${shortName(state.names[3]??'', state.names)}`
    : (state.names[1] ?? 'Player 2');

  // Score column label per format
  const scoreLabel = isCSM && !combinedScoreUsesNet(state) ? 'Pts' : 'Net';

  // Show names row in the HTML shell
  const namesRow = document.getElementById('leaderboard-names-row');
  const nameAEl  = document.getElementById('lb-name-a');
  const nameBEl  = document.getElementById('lb-name-b');
  if (namesRow) namesRow.style.display = '';
  // For pairs with no team name, stack the two player names vertically
  // so they don't overflow on a single line (e.g. "STEVE W & MARK C" wraps badly)
  if (nameAEl) {
    if (isPairs) {
      const partsA = nameA.split(' & ');
      nameAEl.innerHTML = partsA.map(n => `<div>${n}</div>`).join('');
    } else {
      nameAEl.textContent = nameA;
    }
  }
  if (nameBEl) {
    if (isPairs) {
      const partsB = nameB.split(' & ');
      nameBEl.innerHTML = partsB.map(n => `<div>${n}</div>`).join('');
    } else {
      nameBEl.textContent = nameB;
    }
  }

  if (nameAEl) { nameAEl.style.cursor = 'pointer'; nameAEl.onclick = () => openPlayerHoles(null, null, { side: 0 }); }
  if (nameBEl) { nameBEl.style.cursor = 'pointer'; nameBEl.onclick = () => openPlayerHoles(null, null, { side: 1 }); }
  // Grid: [net-A 2.8rem] [status-A flex] [hole-chip 3rem] [status-B flex] [net-B 2.8rem]
  const GRID = '2.8rem 1fr 3rem 1fr 2.8rem';

  // Header: team name (small) above NET/PTS label
  const teamAShort = isPairs
    ? `${shortName(state.names[0]??'', state.names)} & ${shortName(state.names[1]??'', state.names)}`
    : shortName(state.names[0]??'', state.names);
  const teamBShort = isPairs
    ? `${shortName(state.names[2]??'', state.names)} & ${shortName(state.names[3]??'', state.names)}`
    : shortName(state.names[1]??'', state.names);

  let html = `
    <div style="display:grid;grid-template-columns:${GRID};
                align-items:center;padding:0.5rem 0.25rem 0.4rem;
                border-bottom:1.5px solid var(--border2);font-family:var(--font-ui);
                gap:0 0.25rem;">
      <div style="text-align:center;line-height:1.1;">
        ${teamAShort.split(' & ').map(n => `<div style="font-size:0.5rem;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;
                    color:var(--gold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
                    max-width:2.8rem;">${n}</div>`).join('')}
        <div style="font-size:0.65rem;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;
                    color:var(--muted);margin-top:1px;">${scoreLabel}</div>
      </div>
      <div></div>
      <div style="font-size:0.7rem;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;
                  color:var(--muted);text-align:center;">H</div>
      <div></div>
      <div style="text-align:center;line-height:1.1;">
        ${teamBShort.split(' & ').map(n => `<div style="font-size:0.5rem;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;
                    color:var(--blue);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
                    max-width:2.8rem;">${n}</div>`).join('')}
        <div style="font-size:0.65rem;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;
                    color:var(--muted);margin-top:1px;">${scoreLabel}</div>
      </div>
    </div>`;

  for (let h = 0; h < total; h++) {
    const entry   = log[h] ?? null;
    const holeNum = offset + h + 1;
    const played  = !!entry;

    let netA = '', netB = '';
    let result = 0, ms = 0, up = 0;
    let changed = false; // hole was won by someone (not halved)

    if (played) {
      if (isBB) {
        netA = entry.bbA?.net ?? '';
        netB = entry.bbB?.net ?? '';
      } else if (isCSM) {
        netA = entry.totalA ?? '';
        netB = entry.totalB ?? '';
      } else {
        netA = entry.nets?.[0] ?? '';
        netB = entry.nets?.[1] ?? '';
      }

      ms      = entry.matchAfter ?? 0;
      result  = entry.result ?? 0;
      up      = Math.abs(ms);
      changed = result !== 0;
    }

    const opacity    = played ? '1' : '0.28';
    const arrowColA  = result > 0 ? 'var(--gold)' : 'var(--blue)';
    const arrowColB  = result > 0 ? 'var(--blue)'     : 'var(--gold)';

    // Hole chip
    const holeChip = `
      <div style="background:var(--surface2);border:1px solid var(--border);border-radius:6px;
                  text-align:center;padding:0.2rem 0;min-width:2.6rem;">
        <span style="font-family:var(--font-ui);font-size:1.3rem;font-weight:800;
                     color:var(--white);line-height:1;">${holeNum}</span>
      </div>`;

    // Status column content:
    // - Changed hole: arrow + UP/DN in team colour, bold
    // - Halved hole: small muted "halved" note
    // - Unplayed: empty
    let statusHtmlA = '', statusHtmlB = '';

    if (played && changed) {
      // A leading after this hole
      const standingTxt = up === 0 ? 'A/S' : `${up} ${ms > 0 ? 'UP' : 'DN'}`;
      const standingTxtB = up === 0 ? 'A/S' : `${up} ${ms < 0 ? 'UP' : 'DN'}`;
      statusHtmlA = `
        <span style="font-size:0.85rem;color:${arrowColA};font-weight:800;margin-right:2px;">
          ${result > 0 ? '↑' : '↓'}
        </span>
        <span style="font-size:0.95rem;font-weight:800;color:${arrowColA};
                     letter-spacing:0.02em;white-space:nowrap;">${standingTxt}</span>`;
      statusHtmlB = `
        <span style="font-size:0.95rem;font-weight:800;color:${arrowColB};
                     letter-spacing:0.02em;white-space:nowrap;text-align:right;">${standingTxtB}</span>
        <span style="font-size:0.85rem;color:${arrowColB};font-weight:800;margin-left:2px;">
          ${result > 0 ? '↓' : '↑'}
        </span>`;
    } else if (played && !changed) {
      // Halved — just say "Halved", quiet and muted
      statusHtmlA = `<span style="font-size:0.8rem;font-weight:400;color:var(--muted);
                                  letter-spacing:0.01em;">Halved</span>`;
      statusHtmlB = `<span style="font-size:0.8rem;font-weight:400;color:var(--muted);
                                  letter-spacing:0.01em;text-align:right;">Halved</span>`;
    }

    html += `
      <div style="display:grid;grid-template-columns:${GRID};
                  align-items:center;padding:0.5rem 0.25rem;
                  border-bottom:0.5px solid var(--border);opacity:${opacity};
                  font-family:var(--font-ui);gap:0 0.25rem;">
        <div style="font-size:1.6rem;font-weight:700;color:var(--white);
                    text-align:center;line-height:1;">${netA}</div>
        <div style="display:flex;align-items:center;justify-content:flex-start;gap:2px;
                    padding-left:0.3rem;">${statusHtmlA}</div>
        ${holeChip}
        <div style="display:flex;align-items:center;justify-content:flex-end;gap:2px;
                    padding-right:0.3rem;">${statusHtmlB}</div>
        <div style="font-size:1.6rem;font-weight:700;color:var(--white);
                    text-align:center;line-height:1;">${netB}</div>
      </div>`;
  }

  // Footer: final match status
  const ms      = state.matchScore ?? 0;
  const up      = Math.abs(ms);
  const left    = total - log.length;
  // Determine if match is concluded: won if margin > holes remaining, or dormie, or no holes left
  const matchWon    = up > 0 && up > left;
  const matchDormie = up > 0 && up === left && left > 0;
  const matchDone   = left === 0;

  let footerHtml;
  if (matchWon) {
    // e.g. "4&3" — winner leads by `up` with `left` holes remaining
    const scoreStr = `${up}&${left}`;
    const winnerName = ms > 0 ? nameA : nameB;
    const winCol  = ms > 0 ? 'var(--gold)' : 'var(--blue)';
    const loseCol = 'var(--muted)';
    footerHtml = `
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;
                  padding:0.85rem 0.25rem 0.5rem;border-top:2px solid var(--border2);
                  margin-top:0.15rem;font-family:var(--font-ui);">
        <div style="font-size:1.6rem;font-weight:800;color:${ms > 0 ? winCol : loseCol};
                    letter-spacing:0.04em;text-align:left;">${ms > 0 ? 'WON' : ''}</div>
        <div style="font-size:2rem;font-weight:900;color:var(--white);
                    letter-spacing:0.04em;text-align:center;padding:0 0.5rem;">${scoreStr}</div>
        <div style="font-size:1.6rem;font-weight:800;color:${ms < 0 ? winCol : loseCol};
                    text-align:right;letter-spacing:0.02em;">${ms < 0 ? 'WON' : ''}</div>
      </div>`;
  } else if (matchDormie) {
    const dormieCol = ms > 0 ? 'var(--gold)' : 'var(--blue)';
    const dormieStr = `${up} UP (Dormie ${left})`;
    const dormieStrB = `${up} UP (Dormie ${left})`;
    footerHtml = `
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;
                  padding:0.85rem 0.25rem 0.5rem;border-top:2px solid var(--border2);
                  margin-top:0.15rem;font-family:var(--font-ui);">
        <div style="font-size:1.1rem;font-weight:800;color:${ms > 0 ? dormieCol : 'var(--muted)'};
                    letter-spacing:0.02em;text-align:left;">${ms > 0 ? dormieStr : ''}</div>
        <div style="font-size:0.8rem;font-weight:700;color:var(--muted);
                    letter-spacing:0.08em;text-align:center;text-transform:uppercase;
                    padding:0 0.5rem;">${left} to play</div>
        <div style="font-size:1.1rem;font-weight:800;color:${ms < 0 ? dormieCol : 'var(--muted)'};
                    text-align:right;letter-spacing:0.02em;">${ms < 0 ? dormieStrB : ''}</div>
      </div>`;
  } else {
    const statusA = ms > 0 ? `${up} UP` : ms < 0 ? `${Math.abs(ms)} DOWN` : 'ALL SQ';
    const statusB = ms < 0 ? `${up} UP` : ms > 0 ? `${Math.abs(ms)} DOWN` : 'ALL SQ';
    const colA    = ms > 0 ? 'var(--gold)' : ms < 0 ? 'var(--muted)' : 'var(--muted)';
    const colB    = ms < 0 ? 'var(--blue)'     : ms > 0 ? 'var(--muted)' : 'var(--muted)';
    const midTxt  = matchDone ? 'FINAL' : `${left} to play`;
    footerHtml = `
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;
                  padding:0.85rem 0.25rem 0.5rem;border-top:2px solid var(--border2);
                  margin-top:0.15rem;font-family:var(--font-ui);">
        <div style="font-size:1.6rem;font-weight:800;color:${colA};
                    letter-spacing:0.04em;text-align:left;">${statusA}</div>
        <div style="font-size:0.8rem;font-weight:700;color:var(--muted);
                    letter-spacing:0.08em;text-align:center;text-transform:uppercase;
                    padding:0 0.5rem;">${midTxt}</div>
        <div style="font-size:1.6rem;font-weight:800;color:${colB};
                    text-align:right;letter-spacing:0.02em;">${statusB}</div>
      </div>`;
  }

  html += footerHtml;

  // Final score banner at top for concluded matches
  let topBanner = '';
  if (matchWon) {
    const scoreStr = `${up}&${left}`;
    const winnerName = ms > 0 ? nameA : nameB;
    topBanner = `
      <div style="background:var(--surface2);border:1.5px solid var(--border2);border-radius:var(--radius-sm);
                  padding:0.6rem 0.85rem;margin-bottom:0.5rem;text-align:center;
                  font-family:var(--font-ui);">
        <div style="font-size:0.6rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;
                    color:var(--muted);margin-bottom:2px;">FINAL RESULT</div>
        <div style="font-size:1.8rem;font-weight:900;color:var(--gold);letter-spacing:0.04em;">${scoreStr}</div>
        <div style="font-size:0.85rem;font-weight:700;color:var(--white);">${winnerName} wins</div>
      </div>`;
  } else if (matchDone && ms === 0) {
    topBanner = `
      <div style="background:var(--surface2);border:1.5px solid var(--border2);border-radius:var(--radius-sm);
                  padding:0.6rem 0.85rem;margin-bottom:0.5rem;text-align:center;
                  font-family:var(--font-ui);">
        <div style="font-size:0.6rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;
                    color:var(--muted);margin-bottom:2px;">FINAL RESULT</div>
        <div style="font-size:1.6rem;font-weight:900;color:var(--white);">All Square</div>
      </div>`;
  }

  return topBanner + html;
}

// scoreLabel: primary score column header (e.g. 'Pts', 'Net')
// extraLabel: optional secondary column header (e.g. 'Shots') — shown before the primary col
// rows may include r.extraScore for the secondary column value
function buildLeaderboardTable(rows, scoreLabel, extraLabel) {
  if (!rows.length) return '<div class="empty-card"><b>No scores yet</b><p>Standings appear after the first hole.</p></div>';
  return rows.map(r => {
    const players = r.playerScores?.length
      ? `<small>${r.playerScores.map(ps => `${_esc(ps.initials)}${ps.score != null ? ` ${ps.score}` : ''}`).join(' · ')}</small>` : '';
    const thru = r.thru != null && r.thru !== '' ? `Thru ${r.thru}` : '';
    return `
      <div class="res-row${r.isLead ? ' first' : ''}" role="button" tabindex="0" data-lb-label="${_esc(String(r.label ?? ''))}" data-lb-sub="${_esc(String(r.sub ?? ''))}"
           onclick="openPlayerHoles(this.dataset.lbLabel, this.dataset.lbSub)">
        <div class="res-pos">${r.rank}</div>
        <div class="res-id"><b>${_esc(String(r.label ?? ''))}</b><small>${[r.sub ? _esc(String(r.sub)) : '', thru].filter(Boolean).join(' · ')}</small>${players}</div>
        ${extraLabel ? `<div class="res-score res-extra"><b>${r.extraScore ?? '–'}</b><small>${_esc(extraLabel)}</small></div>` : ''}
        <div class="res-score"><b>${r.score ?? '--'}</b><small>${_esc(scoreLabel)}</small></div>
      </div>`;
  }).join('');
}

document.getElementById('btn-game-scorecard')?.addEventListener('click', () => {
  renderScorecardOverlay();
  document.getElementById('scorecard-overlay')?.classList.add('open');
  if (MULTI_USER) _syncTick();
});

// ── Hole Navigation ────────────────────────────────────────────
window.closeHoleNav = function() {
  document.getElementById('hole-nav-panel')?.style.setProperty('display','none');
  document.getElementById('hole-nav-backdrop')?.style.setProperty('display','none');
};

function openHoleNav() {
  const panel    = document.getElementById('hole-nav-panel');
  const grid     = document.getElementById('hole-nav-grid');
  const backdrop = document.getElementById('hole-nav-backdrop');
  if (!panel || !grid || !gameState) return;

  const total   = gameState.numHoles ?? 18;
  const played  = gameState.log?.length ?? 0;
  const current = gameState.hole;
  const par     = gameState.par ?? [];

  grid.innerHTML = Array.from({ length: total }, (_, i) => {
    const hNum   = holeNo(gameState, i);
    const isDone = i < played;
    const isCur  = i === current;
    const parH   = par[i] ?? '–';

    return `<button type="button" onclick="jumpToHole(${i})" class="hn-cell${isCur ? ' is-now' : isDone ? ' is-done' : ''}">
      <b>${hNum}</b><span>Par ${parH}</span></button>`;
  }).join('');

  document.getElementById('hole-nav-hint').textContent = played ? 'Tap a played hole to change its score.' : 'Played holes will be tinted green.';
  panel.style.display = 'block';
  backdrop.style.display = 'block';
}

window.jumpToHole = function(holeIdx) {
  closeHoleNav();
  if (!gameState) return;
  const played = gameState.log?.length ?? 0;
  // Can only jump to played holes or the current next hole
  if (holeIdx > played) _toast(`Score hole ${holeNo(gameState, played)} first. Hole ${holeNo(gameState, holeIdx)} opens when you get there.`);
  const to = Math.min(holeIdx, played);
  if (to === gameState.hole) return;   // already there: drawing it again would lose the scores being entered
  gameState.hole = to;
  renderScoreHeader();
  renderHolePanel();
};


// ── Game Summary (in-game) ─────────────────────────────────────
// Rebuilds the pre-game summary from the live gameState, so it works for every format
// and on resumed rounds (where the setup wizard state no longer exists).
function _shotsLabel(n) {
  n = Math.max(0, Math.round(n ?? 0));
  if (n === 0) return 'Scratch';
  if (n <= 18) return n === 1 ? 'SI 1' : `SI 1–${n}`;
  const extra = n - 18;
  return `All holes + SI ${extra === 1 ? '1' : '1–' + extra}`;
}

function openGameSummary() {
  const overlay = document.getElementById('game-summary-overlay');
  const body    = document.getElementById('game-summary-body');
  if (!overlay || !body || !gameState) return;
  body.innerHTML = _buildGameSummaryHtml(gameState);
  overlay.style.display = 'block';
}
// ── Player hole-by-hole overview (opened from leaderboard rows) ──
window.closePlayerHoles = function() {
  const o = document.getElementById('player-holes-overlay');
  if (o) o.style.display = 'none';
};

window.openPlayerHoles = function(label, sub, forced) {
  const states = (gameState.allGroupStates?.length ? gameState.allGroupStates : [gameState]).filter(s => s?.names);
  const norm = s => String(s ?? '').trim().toLowerCase();
  const lab = norm(label), sb = norm(sub);
  let gs = null, ent = forced ?? null;
  if (!ent) {
    for (const s of states) {
      const i = s.names.findIndex(n => n && (norm(n) === lab || norm(shortName(n)) === lab));
      if (i >= 0) { gs = s; ent = { player: i }; break; }
    }
  }
  if (!gs) gs = states.find(s => s.names.some(n => n && (lab.includes(norm(shortName(n))) || sb.includes(norm(shortName(n)))))) ?? states[0] ?? gameState;
  if (!ent && isBestTwoTeam(gs)) {
    const bodyP = document.getElementById('player-holes-body');
    document.getElementById('player-holes-title').textContent = 'Choose a player';
    bodyP.innerHTML = gs.names.map((n, i) => n ? `<button class="btn btn-ghost" style="width:100%;margin-bottom:.5rem;font-size:1.1rem;" onclick="openPlayerHoles(${JSON.stringify(n).replace(/"/g,'&quot;')}, '')">${_esc(n)}</button>` : '').join('');
    document.getElementById('player-holes-overlay').style.display = 'block';
    return;
  }
  if (!ent) {
    const n2 = norm(shortName(gs.names[2] ?? '@@'));
    ent = { side: (lab.includes(n2) || sb.includes(n2)) ? 1 : 0 };
  }
  if (ent.side != null && gs.format === 'match') ent = { player: ent.side };
  if (isOwnBallPairs(gs)) {
    const s = ent.side ?? (ent.player != null ? (ent.player < 2 ? 0 : 1) : 0);
    const r2 = _buildPairPlayersHtml(gs, s);
    document.getElementById('player-holes-title').textContent = r2.title;
    document.getElementById('player-holes-body').innerHTML = r2.html;
    document.getElementById('player-holes-overlay').style.display = 'block';
    return;
  }
  // pair / team formats: a tapped player means "their side"
  const fm = gs.format;
  if (ent.player != null && _isPairScored(gs)) ent = { side: ent.player < 2 ? 0 : 1 };
  if (ent.player != null && fm === 'texas') ent = { side: 0 };
  const body = document.getElementById('player-holes-body');
  const title = document.getElementById('player-holes-title');
  if (!body) return;
  try {
    const r = _buildPlayerHolesHtml(gs, ent);
    if (title) title.textContent = r.title;
    body.innerHTML = r.html;
  } catch (e) {
    console.error('[PH]', e);
    body.innerHTML = '<div style="padding:2rem;text-align:center;color:var(--muted);">No hole data yet.</div>';
  }
  document.getElementById('player-holes-overlay').style.display = 'block';
};

function _buildPlayerHolesHtml(gs, ent) {
  const fmt   = gs.format;
  const log   = gs.log ?? [];
  const names = gs.names ?? [];
  const total = gs.numHoles ?? 18;
  const isTexasTeam = fmt === 'texas' && !_is2v2Scramble(gs);
  const onTotals = _pairsOnTotals(gs);
  const isSide = ent.side != null;
  const pi = ent.player;
  const mySide = isSide ? ent.side : (['betterball','csm'].includes(fmt) ? (pi < 2 ? 0 : 1) : (pi === 0 ? 0 : 1));

  let title, extraHdr = null, showPts = false;
  if (isTexasTeam) { title = gs.teamName ?? 'Team'; showPts = true; extraHdr = 'Driver'; }
  else if (isSide) {
    const m = ent.side === 0 ? [names[0], names[1]] : [names[2], names[3]];
    title = m.filter(Boolean).map(n => shortName(n)).join(' & ');
    showPts = _teamMode(gs) === 'stableford';
    extraHdr = 'Hole';
  } else {
    title = names[pi] ?? 'Player';
    showPts = ['stableford','best2','split6','csm','shamble','wolf'].includes(fmt);
    extraHdr = { rowan:'Result', wolf:'Side', itc:'Chair', skins:'Skin', match:'Hole', betterball:'Hole', csm:'Hole', best2:'Counts', shamble:'Counts' }[fmt] ?? null;
  }

  const sgn = mySide === 0 ? 1 : -1;
  const resTxt = (res) => res === 0 ? ['Halved','var(--muted2)'] : (res * sgn > 0 ? ['Won','var(--green)'] : ['Lost','#d64545']);
  const fmtMatch = v => { const x = v * sgn; return x === 0 ? 'All square' : (x > 0 ? `${x} up` : `${-x} down`); };

  let tG = 0, tN = 0, tP = 0, chairHoles = 0, won = 0, lost = 0, halved = 0, skinsWon = 0;
  let rows = '';
  for (let h = 0; h < total; h++) {
    const e = log[h];
    const hn = holeNo(gs, h);
    const par = gs.par?.[h] ?? e?.par, si = gs.si?.[h] ?? e?.si;
    if (!e) {
      rows += `<tr style="opacity:.35"><td class="ph-h">${hn}</td><td>${par ?? ''}</td><td>${si ?? ''}</td><td>–</td><td>–</td>${showPts?'<td>–</td>':''}${extraHdr?'<td></td>':''}</tr>`;
      continue;
    }
    let gross, extra = 0, net, pts = null, extra_ = '';
    if (isTexasTeam) {
      gross = e.gross ?? e.grosses?.[0]; extra = e.teamExtra ?? 0; net = e.net ?? gross - extra; pts = e.pts;
      const d = names[e.driverIdx ?? e.grosses?.[1]];
      extra_ = d ? shortName(d) : '';
    } else if (isSide) {
      const s = ent.side;
      gross = e.grosses?.[s]; extra = e.extras?.[s] ?? 0; net = e.conceded != null ? null : e.nets?.[s] ?? gross - extra;
      if (showPts) pts = (s === 0 ? e.holePtsA : e.holePtsB) ?? Math.max(0, 2 + par - net);
      const r = e.result ?? 0; const [t, c] = resTxt(r);
      extra_ = `<span style="color:${c};font-weight:800;">${t}</span>`;
      if (r * sgn > 0) won++; else if (r * sgn < 0) lost++; else halved++;
    } else {
      gross = e.grosses?.[pi];
      extra = e.extras?.[pi] ?? (gs.playingHandicaps ? indivStrokesOnHole(gs.playingHandicaps[pi] ?? 0, si) : 0);
      net = e.nets?.[pi] ?? (gross - extra);
      if (showPts) pts = e.holePts?.[pi] ?? e.sbPts?.[pi] ?? Math.max(0, 2 + par - net);
      if (fmt === 'itc') {
        const inChair = e.newChair === pi;
        if (inChair) chairHoles++;
        extra_ = (inChair ? '🪑' : '') + (e.pointScoredBy === pi ? ' <b style="color:var(--gold);">+1</b>' : '');
      } else if (fmt === 'skins') {
        if (e.sharedBy?.includes(pi)) { const n = Math.round(e.potWon / e.sharedBy.length * 100) / 100; skinsWon += n; extra_ = `<b style="color:var(--gold);">${n}</b>`; }
        else if (e.winner === pi) { skinsWon += (e.potWon ?? 1); extra_ = `<b style="color:var(--gold);">${e.potWon ?? 1}</b>`; }
      } else if (['match','betterball','csm'].includes(fmt)) {
        const r = e.result ?? 0; const [t, c] = resTxt(r);
        extra_ = `<span style="color:${c};font-weight:800;">${t}</span>`;
        if (r * sgn > 0) won++; else if (r * sgn < 0) lost++; else halved++;
      } else if (fmt === 'best2') {
        extra_ = best2Counting(e.holePts).includes(pi) ? '✓' : '';
      } else if (fmt === 'rowan') {
        const lead = e.after.solo == null ? 'level' : `${e.after.lead} up`;
        extra_ = e.solo === pi ? `Solo, ${lead}` : e.starts && e.after.solo === pi ? `Won, ${lead}` : e.solo != null ? (e.result < 0 ? 'Pair won' : 'Pair') : e.winners.includes(pi) ? 'Won' : '';
      } else if (fmt === 'wolf') {
        extra_ = e.wolf === pi ? (e.blind ? 'Blind Wolf' : e.lone ? 'Lone Wolf' : 'Wolf') : e.partner === pi ? 'Pack' : '';
      } else if (fmt === 'shamble') {
        extra_ = [e.counted.includes(pi) ? '✓' : '', e.drives.includes(pi) ? 'Drive' : ''].filter(Boolean).join(' ');
      }
    }
    const col = scoreColorForRelToPar((net ?? 0) - par, 99);
    tG += gross ?? 0; tN += net ?? 0; tP += pts ?? 0;
    const sh = extra > 0 ? `<sup style="color:var(--gold);font-weight:800;">${'•'.repeat(Math.min(extra,3))}</sup>` : '';
    rows += `<tr><td class="ph-h">${hn}</td><td>${par}</td><td>${si}</td><td><b>${gross ?? '–'}</b>${sh}</td>`
      + `<td><span style="display:inline-block;min-width:1.8rem;padding:.1rem .35rem;border-radius:7px;background:${col};color:#fff;font-weight:800;">${net ?? '–'}</span></td>`
      + (showPts ? `<td><b>${pts ?? '–'}</b></td>` : '')
      + (extraHdr ? `<td>${extra_}</td>` : '') + '</tr>';
  }

  const th = t => `<th>${t}</th>`;
  const summary = [];
  if (fmt === 'itc' && !isSide) summary.push(`<b>${chairHoles}</b> holes in the chair`, `<b>${gs.pts?.[pi] ?? 0}</b> pts`);
  if (fmt === 'rowan') summary.push(_rowanResult(gs).rows.find(r => r.pi === pi).sub);
  if (fmt === 'wolf') summary.push(_wolfRecordTxt(wolfRecord(gs)[pi]));
  if (fmt === 'skins' && !isSide) summary.push(`<b>${skinsWon}</b> skins won`);
  if (['match','betterball','csm'].includes(fmt) || (isSide && !isTexasTeam)) {
    summary.push(`Won <b>${won}</b> · Halved <b>${halved}</b> · Lost <b>${lost}</b>`);
    const last = log[log.length - 1];
    if (last?.matchAfter != null && !onTotals) summary.push(`Match: <b>${fmtMatch(last.matchAfter)}</b>`);
  }
  const tot = `<tr style="border-top:2px solid var(--border2);font-weight:800;"><td class="ph-h">Tot</td><td></td><td></td><td>${tG}</td><td>${tN}</td>${showPts?`<td>${tP}</td>`:''}${extraHdr?'<td></td>':''}</tr>`;
  const html = `
    <style>
      .ph-tbl{width:100%;border-collapse:collapse;text-align:center;font-size:1rem;color:var(--white);}
      .ph-tbl th{font-size:.62rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:.4rem .2rem;border-bottom:2px solid var(--border2);}
      .ph-tbl td{padding:.5rem .2rem;border-bottom:1px solid var(--border);}
      .ph-tbl .ph-h{font-weight:800;color:var(--muted2);}
    </style>
    <table class="ph-tbl"><thead><tr>${th('Hole')}${th('Par')}${th('SI')}${th('Gross')}${th('Net')}${showPts?th('Pts'):''}${extraHdr?th(extraHdr):''}</tr></thead>
    <tbody>${rows}${tot}</tbody></table>
    ${summary.length ? `<div style="margin-top:.9rem;padding:.7rem .9rem;border:1px solid var(--border);border-radius:10px;color:var(--muted2);display:flex;flex-direction:column;gap:.25rem;">${summary.map(s=>`<div>${s}</div>`).join('')}</div>` : ''}`;
  return { title, html };
}


// Pair view for betterball / combined score: both players' gross + net per hole
function _buildPairPlayersHtml(gs, s) {
  const log = gs.log ?? [], names = gs.names ?? [], total = gs.numHoles ?? 18;
  const isCsm = gs.format === 'csm', totals = pairTotalsMode(gs), daytona = gs.format === 'daytona';
  const i0 = s * 2, i1 = s * 2 + 1;
  const title = [names[i0], names[i1]].filter(Boolean).map(n => shortName(n)).join(' & ');
  const sgn = s === 0 ? 1 : -1;
  let won = 0, lost = 0, halved = 0, tP = 0, tB = 0, rows = '';
  const chip = (net, par) => `<span style="display:inline-block;min-width:1.5rem;padding:.1rem .3rem;border-radius:7px;background:${scoreColorForRelToPar(net - par, 99)};color:#fff;font-weight:800;">${net}</span>`;
  for (let h = 0; h < total; h++) {
    const e = log[h], hn = holeNo(gs, h), par = gs.par?.[h] ?? e?.par, si = gs.si?.[h] ?? e?.si;
    if (!e) { rows += `<tr style="opacity:.35"><td class="ph-h">${hn}</td><td>${par ?? ''}</td><td>${si ?? ''}</td><td>–</td><td>–</td><td>–</td><td></td></tr>`; continue; }
    const g = [e.grosses?.[i0], e.grosses?.[i1]];
    const x = [e.extras?.[i0] ?? 0, e.extras?.[i1] ?? 0];
    const n = [e.nets?.[i0] ?? g[0] - x[0], e.nets?.[i1] ?? g[1] - x[1]];
    const dot = k => x[k] > 0 ? `<sup style="color:var(--gold);font-weight:800;">•</sup>` : '';
    let pair;
    if (daytona) { pair = `${e.sideScores[s]}${e.flipped === s ? '<sup>F</sup>' : ''}`; tP += s ? e.holePtsB : e.holePtsA; }
    else if (totals) { const p = e.sideScores[s]; pair = p; tP += p; }
    else if (isCsm) { const p = s === 0 ? e.totalA : e.totalB; pair = p ?? '–'; tP += p ?? 0; }
    else { const b = (s === 0 ? e.bbA : e.bbB)?.net ?? Math.min(n[0], n[1]); pair = chip(b, par); tB += b; }
    const r = e.result ?? 0;
    const [t, c] = r === 0 ? [daytona ? '0' : 'Halved', 'var(--muted2)'] : (r * sgn > 0 ? [daytona ? `+${e.holePtsA + e.holePtsB}` : 'Won', 'var(--green)'] : [daytona ? '0' : 'Lost', daytona ? 'var(--muted2)' : '#d64545']);
    if (r * sgn > 0) won++; else if (r * sgn < 0) lost++; else halved++;
    rows += `<tr><td class="ph-h">${hn}</td><td>${par}</td><td>${si}</td>`
      + `<td><b>${g[0] ?? '–'}</b>${dot(0)} <span style="color:var(--muted)">|</span> <b>${g[1] ?? '–'}</b>${dot(1)}</td>`
      + `<td>${chip(n[0], par)} ${chip(n[1], par)}</td><td><b>${pair}</b></td><td><span style="color:${c};font-weight:800;">${t}</span></td></tr>`;
  }
  const last = log[log.length - 1];
  const m = last?.matchAfter != null ? last.matchAfter * sgn : null;
  const html = `
    <style>
      .ph-tbl{width:100%;border-collapse:collapse;text-align:center;font-size:.95rem;color:var(--white);}
      .ph-tbl th{font-size:.62rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:.4rem .2rem;border-bottom:2px solid var(--border2);}
      .ph-tbl td{padding:.5rem .15rem;border-bottom:1px solid var(--border);}
      .ph-tbl .ph-h{font-weight:800;color:var(--muted2);}
    </style>
    <table class="ph-tbl"><thead><tr><th>Hole</th><th>Par</th><th>SI</th><th>Gross<br>${_esc(shortName(names[i0] ?? ''))} | ${_esc(shortName(names[i1] ?? ''))}</th><th>Net</th><th>${daytona ? 'Number' : totals === 'stableford' ? 'Pts' : !isCsm ? 'Best' : totals || combinedScoreUsesNet(gs) ? 'Pair' : 'Pts'}</th><th>${daytona ? 'Pts' : 'Hole'}</th></tr></thead>
    <tbody>${rows}<tr style="border-top:2px solid var(--border2);font-weight:800;"><td class="ph-h">Tot</td><td></td><td></td><td></td><td></td><td>${daytona ? '' : isCsm || totals ? tP : tB}</td><td>${daytona ? tP : ''}</td></tr></tbody></table>
    <div style="margin-top:.9rem;padding:.7rem .9rem;border:1px solid var(--border);border-radius:10px;color:var(--muted2);display:flex;flex-direction:column;gap:.25rem;">
      <div>Won <b>${won}</b> · Halved <b>${halved}</b> · Lost <b>${lost}</b></div>
      ${m != null && !totals ? `<div>Match: <b>${m === 0 ? 'All square' : (m > 0 ? m + ' up' : -m + ' down')}</b></div>` : ''}
    </div>`;
  return { title, html };
}

window.closeGameSummary = function() {
  const o = document.getElementById('game-summary-overlay');
  if (o) o.style.display = 'none';
};

function _buildGameSummaryHtml(gs) {
  const fmt     = gs.format;
  const names   = gs.names ?? [];
  // True index: stored at game start; for rounds started before that, match the name against
  // the player's own profile / saved friends. Never fall back to the game handicap.
  const _norm = n => (n ?? '').trim().toLowerCase();
  const _myName = _norm(`${currentProfile?.first_name ?? ''} ${currentProfile?.last_name ?? ''}`);
  const idxFor = i => {
    const stored = gs.playerIndexes?.[i];
    if (stored != null) return stored;
    const nm = _norm(gs.names?.[i]);
    if (nm && nm === _myName && currentProfile?.hcp != null) return currentProfile.hcp;
    const f = (allFriends ?? []).find(fr => _norm(fr.name) === nm);
    return f?.hcp ?? null;
  };
  const idx = (gs.names ?? []).map((_, i) => idxFor(i));
  const play    = gs.playingHandicaps ?? [];
  const mh      = gs.matchHandicaps ?? [];
  const si      = gs.si ?? [];
  const par     = gs.par ?? [];
  const nHoles  = gs.numHoles ?? 18;
  const offset  = gs.holeOffset ?? 0;
  const texasFmt = gs.texasScoringFmt ?? 'stableford';
  const first   = i => shortNames(names)[i] ?? `P${i + 1}`;
  const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:1rem;"><span style="color:var(--muted2);">${k}</span><span style="text-align:right;">${v}</span></div>`;
  const dot = i => `<span class="dot" style="background:${pHex(i % 8)};"></span>`;
  const pill = t => `<span style="color:var(--gold);font-weight:800;">${t}</span>`;
  const card = inner => `<div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.65rem 0.85rem;margin-bottom:0.5rem;">${inner}</div>`;
  const playerLine = (i, shotsHtml) => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:0.3rem 0;font-size:0.98rem;font-weight:700;">
      <span style="display:flex;align-items:center;gap:6px;">${dot(i)}${_esc(names[i] ?? '')}</span>
      <span style="font-size:0.82rem;font-weight:600;color:var(--muted2);text-align:right;">
        Index <strong style="color:var(--white)">${idx[i] != null ? fmtHandicap(idx[i]) : '–'}</strong>
        · Playing <strong style="color:var(--white)">${play[i] ?? 0}</strong>${shotsHtml ? ' · ' + shotsHtml : ''}
      </span>
    </div>`;

  // Which scoring label applies
  const isTeamScoreFmt = fmt === 'foursomes' || fmt === 'greensomes';
  const scoreMode = fmt === 'texas' ? texasFmt : (isTeamScoreFmt || ['betterball', 'csm'].includes(fmt) ? (pairTotalsMode(gs) ?? (isTeamScoreFmt ? _teamMode(gs) : 'match')) : null);
  const modeLabel = scoreMode === 'stroke' ? 'Stroke Play' : scoreMode === 'match' ? 'Match Play' : scoreMode === 'stableford' ? 'Stableford' : null;
  const holesTxt  = nHoles === 18 ? '18' : (offset === 0 ? 'Front 9' : 'Back 9');

  const choices = gameChoices(gameOfRound(gs), choicesOf(gs)).join(', ');
  let html = `<div style="display:grid;gap:0.45rem;font-size:1.02rem;font-weight:700;margin-bottom:1rem;">
    ${gs.courseName ? row('Course', _esc(gs.courseName) + (_isProv(gs.courseCard) ? `<br>${badgeHtml}` : '')) : ''}
    ${gs.teeName ? row('Tees', _roundTee(gs)) : ''}
    ${row('Format', _gameTitle(gs) === 'Shamble 2 vs 2' ? 'Shamble 2 vs 2' : fmtLabel(fmt))}
    ${choices ? row('Options', _esc(choices[0].toUpperCase() + choices.slice(1))) : ''}
    ${modeLabel ? row('Scoring', modeLabel) : ''}
    ${row('Holes', holesTxt)}
  </div>
  <div style="border-top:1px solid var(--border);padding-top:0.75rem;">`;

  // Entities that can receive shots: { label, colour index, shots(si) }
  const ents = [];

  if (_is2v2Scramble(gs)) {
    // 2v2 scramble: matchHandicaps = [team A allowance, team B allowance]
    [0, 1].forEach(ti => {
      const a = mh[ti] ?? 0, match = isScrambleMatch(gs), own = match && gs.pairHcps ? `Pair handicap ${gs.pairHcps[ti]}, ` : '';
      html += card(`
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.3rem;">
          <span style="font-weight:800;font-size:1.1rem;color:var(--gold);">Team ${ti + 1}</span>
          <span style="font-weight:700;font-size:0.9rem;">${own}${own && !a ? 'no shots' : a === 0 ? 'Plays off scratch' : `${own ? 'gets' : 'Receives'} ${a} shot${a === 1 ? '' : 's'}${gs.nineHoleShots ? '' : ` · ${_shotsLabel(a)}`}`}</span>
        </div>
        ${[ti * 2, ti * 2 + 1].map(i => playerLine(i, '')).join('')}`);
      ents.push({ label: `${first(ti * 2)} & ${first(ti * 2 + 1)}`, ci: ti * 2, shots: (s, i) => (match ? pairShotsOnHole(gs, ti, i) : strokesOnHole(a, s)) });
    });
  } else if (fmt === 'texas' || fmt === 'groupscramble') {
    const th = gs.teamHcp ?? 0;
    html += card(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.3rem;">
        <span style="font-weight:800;font-size:1.1rem;color:var(--gold);">${_esc(gs.teamName ?? 'Team')}</span>
        <span style="font-weight:700;font-size:0.9rem;">Team HCP ${th} · ${_shotsLabel(th)}</span>
      </div>
      ${names.map((_, i) => playerLine(i, '')).join('')}`);
    ents.push({ label: gs.teamName ?? 'Team', ci: 0, shots: s => strokesOnHole(th, s) });
  } else if (isTeamScoreFmt) {
    // matchHandicaps = four individual playing handicaps (pairs: 0+1 vs 2+3)
    const pairHcp = (a, b) => fmt === 'greensomes' ? greensomesPairHandicap(a, b, gs.rulesVersion ?? 0) : foursomedPairHandicap(a, b);
    const raw = [pairHcp(mh[0] ?? 0, mh[1] ?? 0), pairHcp(mh[2] ?? 0, mh[3] ?? 0)];
    const lo  = Math.min(...raw);
    [0, 1].forEach(ti => {
      const a = scoreMode === 'match' ? raw[ti] - lo : raw[ti];
      html += card(`
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.3rem;">
          <span style="font-weight:800;font-size:1.1rem;color:var(--gold);">Pair ${ti + 1}</span>
          <span style="font-weight:700;font-size:0.9rem;">Pair HCP ${raw[ti]} · ${a === 0 ? 'Scratch' : `${a} shot${a === 1 ? '' : 's'} (${_shotsLabel(a)})`}</span>
        </div>
        ${[ti * 2, ti * 2 + 1].map(i => playerLine(i, '')).join('')}`);
      ents.push({ label: `${first(ti * 2)} & ${first(ti * 2 + 1)}`, ci: ti * 2, shots: s => strokesOnHole(a, s) });
    });
  } else {
    // Individual-handicap formats. Stableford/stroke/best2 use full playing HCP;
    // match-style formats use the scratch-reduced match handicap.
    const useIndiv = usesFullHandicap(fmt);
    const isPairBB = isOwnBallPairs(gs);
    const groups = isPairBB ? [[0, 1], [2, 3]] : [names.map((_, i) => i)];
    groups.forEach((g, gi) => {
      const inner = g.map(i => {
        const n = useIndiv ? (play[i] ?? 0) : (mh[i] ?? 0);
        ents.push({ label: first(i), ci: i, shots: s => useIndiv ? indivStrokesOnHole(play[i] ?? 0, s) : strokesOnHole(mh[i] ?? 0, s) });
        return playerLine(i, pill(_shotsLabel(n)));
      }).join('');
      html += isPairBB ? card(`<div style="font-weight:800;font-size:1.05rem;color:var(--gold);margin-bottom:0.2rem;">Pair ${gi + 1}</div>${inner}`) : `<div>${inner}</div>`;
    });
  }

  // Shots-by-hole grid
  if (ents.length) {
    const head = ents.map(e => `<th style="padding:0.3rem 0.35rem;font-size:0.8rem;color:${pHex(e.ci % 8)};text-align:center;">${_esc(e.label)}</th>`).join('');
    const body = Array.from({ length: nHoles }, (_, i) => {
      const cells = ents.map(e => {
        const n = e.shots(si[i] ?? 99, i);
        return `<td style="text-align:center;padding:0.25rem 0.35rem;">${n > 0
          ? `<span style="display:inline-block;min-width:1.5rem;padding:0.05rem 0.35rem;border-radius:6px;background:rgba(6,122,69,0.3);border:1.5px solid var(--gold);color:var(--gold);font-weight:900;">${n}</span>`
          : '<span style="color:var(--muted);">·</span>'}</td>`;
      }).join('');
      const played = i < (gs.log?.length ?? 0);
      return `<tr style="border-top:1px solid var(--border);${played ? 'opacity:0.6;' : ''}">
        <td style="padding:0.25rem 0.35rem;font-weight:800;">${holeNo(gs, i)}</td>
        <td style="text-align:center;color:var(--muted2);">${par[i] ?? ''}</td>
        <td style="text-align:center;color:var(--muted2);">${si[i] ?? ''}</td>${cells}</tr>`;
    }).join('');
    html += `<div style="margin-top:1rem;font-weight:800;font-size:1.05rem;margin-bottom:0.4rem;">Shots by hole</div>
      <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:0.9rem;">
        <thead><tr><th style="text-align:left;padding:0.3rem 0.35rem;font-size:0.8rem;color:var(--muted);">Hole</th>
          <th style="font-size:0.8rem;color:var(--muted);">Par</th><th style="font-size:0.8rem;color:var(--muted);">SI</th>${head}</tr></thead>
        <tbody>${body}</tbody></table></div>`;
  }
  return html + '</div>';
}
document.getElementById('btn-game-summary')?.addEventListener('click', openGameSummary);

document.getElementById('btn-hole-nav')       ?.addEventListener('click', openHoleNav);
document.getElementById('btn-hole-pager')     ?.addEventListener('click', openHoleNav);
document.getElementById('btn-hole-nav-close') ?.addEventListener('click', closeHoleNav);
document.getElementById('btn-close-scorecard')?.addEventListener('click', () => {
  document.getElementById('scorecard-overlay')?.classList.remove('open');
});

// ================================================================
// NEW VERTICAL SCORECARD (full-screen, swipeable per group)
// ================================================================

// Which score modes a format supports
function scorecardModesFor(fmt, gs = null) {
  // betterball, csm, best2: own-ball formats — add Players tab for individual scores
  if (['daytona','shamble'].includes(fmt)) return ['points','players'];
  if (['betterball','csm','best2'].includes(fmt)) return ['points','strokes','detail','players'];
  if (fmt === 'texas' && gs && _is2v2Scramble(gs)) return ['strokes','detail'];
  if (['stableford','split6','texas','wolf'].includes(fmt)) return ['points','strokes','detail'];
  // match, foursomes, greensomes: add players tab to see individual shots
  if (['match','foursomes','greensomes'].includes(fmt)) return ['strokes','detail','players'];
  return ['strokes','detail'];
}

// Build the column definitions for a given group's state.
// Each column: { label, dotColor, getCell(rowEntry, mode) -> {text, sub, highlight} }
function scorecardColumns(state) {
  const fmt   = state.format;
  const names = state.names ?? [];

  const indivCol = (pi) => ({
    label: _firstName(state, pi),
    dotColor: pHex(pi),
    getCell: (entry, mode) => {
      if (!entry) return { text: '' };
      const gross = entry.grosses?.[pi];
      if (gross == null) return { text: '' };
      if (mode === 'points') {
        const pts = entry.holePts?.[pi] ?? entry.sbPts?.[pi];
        return { text: pts != null ? String(pts) : '-' };
      }
      // Strokes mode: show P.Up (N) for pickups, gross otherwise
      const isPickup = entry.pickups?.[pi] ?? false;
      if (isPickup) return { text: `P.Up (${gross})`, relToPar: 99, pickup: true };
      const relToPar = gross - entry.par;
      if (mode === 'detail') {
        // Show gross / shots-dot + net / pts stacked
        const hcp    = state.playingHandicaps?.[pi] ?? state.matchHandicaps?.[pi] ?? 0;
        const shots  = entry.extras?.[pi] ?? indivStrokesOnHole(hcp, entry.si);
        const net    = gross - shots;
        const pts    = entry.holePts?.[pi] ?? entry.sbPts?.[pi];
        const fmt2   = state.format;
        const hasPts = ['stableford','split6','best2','wolf'].includes(fmt2) && pts != null;
        return { text: String(gross), relToPar, detail: { shots, net, pts: hasPts ? pts : null } };
      }
      return { text: String(gross), relToPar };
    },
  });

  if (isShamblePairs(state) || fmt === 'daytona') {
    return [0, 1].map(s => ({
      label: _sideName(state, s), dotColor: pHex(s * 2),
      getCell: entry => (!entry ? { text: '' } : { text: String(s ? entry.holePtsB : entry.holePtsA), sub: fmt === 'daytona' ? `Number ${entry.sideScores[s]}` : null }),
    }));
  }

  switch (_is2v2Scramble(state) ? 'foursomes' : isBestTwoTeam(state) ? 'best2' : fmt) {
    case 'stableford':
    case 'split6':
    case 'stroke':
      return names.map((_, pi) => indivCol(pi));

    case 'skins':
    case 'itc':
      return names.map((_, pi) => indivCol(pi));

    case 'match':
      return [0, 1].map(pi => indivCol(pi));

    case 'betterball':
      return [
        {
          label: _sideName(state, 0), dotColor: pHex(0),
          getCell: (entry, mode) => {
            if (!entry?.bbA) return { text: '' };
            if (mode === 'points' && entry.sideScores) return { text: String(entry.sideScores[0]) };
            return { text: String(entry.bbA.net) };
          },
        },
        {
          label: _sideName(state, 1), dotColor: pHex(2),
          getCell: (entry, mode) => {
            if (!entry?.bbB) return { text: '' };
            if (mode === 'points' && entry.sideScores) return { text: String(entry.sideScores[1]) };
            return { text: String(entry.bbB.net) };
          },
        },
      ];

    case 'csm':
      return [
        {
          label: _sideName(state, 0), dotColor: pHex(0),
          getCell: (entry, mode) => {
            if (!entry) return { text: '' };
            if (mode === 'points') {
              const pts = (entry.sbPts?.[0] ?? 0) + (entry.sbPts?.[1] ?? 0);
              return { text: String(pts) };
            }
            return { text: entry.totalA != null ? String(entry.totalA) : '' };
          },
        },
        {
          label: _sideName(state, 1), dotColor: pHex(2),
          getCell: (entry, mode) => {
            if (!entry) return { text: '' };
            if (mode === 'points') {
              const pts = (entry.sbPts?.[2] ?? 0) + (entry.sbPts?.[3] ?? 0);
              return { text: String(pts) };
            }
            return { text: entry.totalB != null ? String(entry.totalB) : '' };
          },
        },
      ];

    case 'foursomes':
    case 'greensomes':
      return [0, 1].map(pi => ({
        label: pi === 0 ? _sideName(state, 0) : _sideName(state, 1),
        dotColor: pHex(pi === 0 ? 0 : 2),
        getCell: (entry, mode) => {
          if (!entry) return { text: '' };
          const gross = entry.grosses?.[pi];
          const net   = entry.nets?.[pi] ?? gross;
          if (gross == null) return { text: entry.conceded === pi ? 'C' : '' };
          if (mode === 'detail') {
            const shots = gross - (entry.nets?.[pi] ?? gross);
            return { text: String(gross), relToPar: gross - entry.par,
                     detail: { shots, net, pts: null } };
          }
          return { text: String(net), sub: gross !== net ? `Gross ${gross}` : null };
        },
      }));

    case 'best2':
      return [{
        label: 'Team',
        dotColor: pHex(0),
        getCell: (entry, mode) => {
          if (!entry) return { text: '' };
          if (mode === 'points') return { text: entry.holeB2 != null ? String(entry.holeB2) : '-' };
          const counted = best2Counting(entry.holePts);
          if (!counted.length) return { text: '-' };
          let sum = 0;
          counted.forEach(pi => {
            const gross  = entry.grosses?.[pi];
            const extras = entry.extras?.[pi] ?? indivStrokesOnHole(state.playingHandicaps?.[pi] ?? 0, entry.si);
            sum += (gross ?? 0) - extras;
          });
          return { text: String(sum) };
        },
      }];

    case 'texas':
      return [{
        label: state.teamName ?? 'Team',
        dotColor: pHex(0),
        getCell: (entry, mode) => {
          if (!entry) return { text: '' };
          if (mode === 'points') return { text: entry.pts != null ? String(entry.pts) : '-' };
          if (entry.gross == null) return { text: '' };
          if (mode === 'detail') {
            const shots = entry.teamExtra ?? 0;
            const net   = entry.net ?? (entry.gross - shots);
            const pts   = entry.pts;
            return { text: String(entry.gross), relToPar: entry.gross - entry.par,
                     detail: { shots, net, pts: pts != null ? pts : null } };
          }
          // Strokes mode: show gross with par-relative colouring
          return { text: String(entry.gross), relToPar: entry.gross - entry.par };
        },
      }];

    default:
      return names.map((_, pi) => indivCol(pi));
  }
}

// Build the full 18-hole vertical scorecard table for one group's state
function buildVerticalScorecard(state, mode) {
  const par = state.par ?? [];
  const si  = state.si  ?? [];
  const numHoles = state.numHoles ?? 18;
  const log = state.log ?? [];
  const byHole = {};
  log.forEach(e => { byHole[e.hIdx] = e; });

  // Players mode: show every player's individual gross score regardless of format
  const INDIV_FORMATS = ['betterball','csm','best2','daytona','shamble','match','foursomes','greensomes'];
  const useIndivCols = mode === 'players' && INDIV_FORMATS.includes(state.format);

  let columns;
  if (useIndivCols) {
    const names = state.names ?? [];
    columns = names.map((_, pi) => ({
      label:    toInitials(names[pi] ?? `P${pi+1}`),
      dotColor: pHex(pi),
      getCell: (entry, mode) => {
        if (!entry) return { text: '' };
        const gross = entry.grosses?.[pi];
        if (gross == null) return { text: '' };
        const shots = entry.extras?.[pi] ?? indivStrokesOnHole(state.playingHandicaps?.[pi] ?? 0, entry.si);
        const net   = gross - shots;
        if (mode === 'detail') {
          const pts = entry.holePts?.[pi];
          return { text: String(gross), relToPar: gross - entry.par,
                   detail: { shots, net, pts: pts != null ? pts : null } };
        }
        return { text: String(gross), sub: shots > 0 ? `Net ${net}` : null, relToPar: gross - entry.par };
      },
    }));
  } else {
    columns = scorecardColumns(state);
  }
  const totalHoles = par.length || 18;

  const headCells = columns.map(c => `
    <th>
      <div class="sc-player-header">
        <span class="dot" style="background:${c.dotColor};"></span>
        <span>${c.label}</span>
      </div>
    </th>`).join('');

  let bodyRows = '';
  let frontTotals = columns.map(() => 0);
  let backTotals  = columns.map(() => 0);
  let frontHas = columns.map(() => false);
  let backHas  = columns.map(() => false);

  for (let h = 0; h < totalHoles; h++) {
    const entry = byHole[h];
    const isCurrent = h === state.hole && !entry;
    const cells = columns.map((c, ci) => {
      const cell = c.getCell(entry, mode);
      // Extract numeric value — pickup shows as "P.Up (N)" so parse the bracketed number
      let numRaw = cell.text;
      const pickupMatch = cell.pickup ? cell.text.match(/\((\d+)\)/) : null;
      const num = pickupMatch
        ? parseInt(pickupMatch[1], 10)
        : (cell.text !== '' && cell.text !== '-' ? parseFloat(cell.text) : null);
      if (num != null && !isNaN(num)) {
        if (h < 9) { frontTotals[ci] += num; frontHas[ci] = true; }
        else       { backTotals[ci]  += num; backHas[ci]  = true; }
      }

      // Colour-coded border for strokes mode based on gross vs par
      // Pickup: show gold background, no par-relative border
      let inner = cell.text;
      if (cell.pickup && mode === 'strokes') {
        inner = `<span style="display:inline-block;background:var(--lime);color:#fff;
                   border-radius:4px;padding:1px 4px;font-size:0.75em;font-weight:800;
                   line-height:1.3;white-space:nowrap;">${cell.text}</span>`;
      } else if ((mode === 'strokes' || mode === 'detail') && cell.relToPar != null && cell.text !== '') {
        const r = cell.relToPar;
        const red  = '#d64545';
        const blue = '#3a7bd5';
        const single = (color, t) =>
          `<span style="display:inline-block;border:2px solid ${color};border-radius:2px;padding:1px 5px;line-height:1.2;">${t}</span>`;
        const double = (color, t) =>
          `<span style="display:inline-block;border:2px solid ${color};border-radius:4px;padding:3px 7px;line-height:1.2;">
             <span style="display:inline-block;border:2px solid ${color};border-radius:2px;padding:0 3px;line-height:1.2;">${t}</span>
           </span>`;
        if (r <= -2)       inner = double(red, cell.text);
        else if (r === -1) inner = single(red, cell.text);
        else if (r === 1)  inner = single(blue, cell.text);
        else if (r === 2)  inner = double(blue, cell.text);
      }

      // Detail mode: stacked gross / shots+net / pts
      let detailHtml = '';
      if (mode === 'detail' && cell.detail) {
        const d = cell.detail;
        const shotsDot = d.shots > 0
          ? `<span class="sc-shot-dot">${'•'.repeat(Math.min(d.shots, 2))}</span>`
          : '';
        const netCol = d.net < (entry?.par ?? 4) ? '#d64545' : d.net > (entry?.par ?? 4) ? '#3a7bd5' : 'var(--muted2)';
        detailHtml += `<div class="sc-detail-net">${shotsDot}<span style="color:${netCol};">${d.net}</span></div>`;
        if (d.pts != null) {
          const ptsCol = d.pts >= 3 ? '#d64545' : d.pts <= 1 ? '#3a7bd5' : 'var(--muted2)';
          detailHtml += `<div class="sc-detail-pts" style="color:${ptsCol};">${d.pts}pt</div>`;
        }
      }

      const sub = cell.sub ? `<div style="font-size:0.7em;color:var(--muted2);font-weight:500;margin-top:1px;">${cell.sub}</div>` : '';
      return `<td class="sc-score-cell${mode === 'detail' ? ' sc-detail-cell' : ''}">${inner}${detailHtml}${sub}</td>`;
    }).join('');

    const holeDisp1 = holeNo(state, h);
    const isLdRow  = (state.longestDriveHoles ?? []).includes(holeDisp1);
    const isNtpRow = (state.nearestPinHoles   ?? []).includes(holeDisp1);
    const ldNtpIcon = isLdRow ? ' 🏌️' : isNtpRow ? ' 🎯' : '';

    bodyRows += `
      <tr class="${isCurrent ? 'sc-row-current' : ''}">
        <td><span class="sc-hole-cell">${holeDisp1}</span>${ldNtpIcon}<span class="sc-meta-cell">Par ${par[h] ?? '-'} · SI ${si[h] ?? '-'}</span></td>
        ${cells}
      </tr>`;

    if (h === 8 && totalHoles > 9) {
      bodyRows += `
        <tr class="sc-subtotal-row">
          <td>Front 9</td>
          ${columns.map((c, ci) => `<td>${frontHas[ci] ? frontTotals[ci] : ''}</td>`).join('')}
        </tr>`;
    }
  }

  if (totalHoles > 9) {
    bodyRows += `
      <tr class="sc-subtotal-row">
        <td>Back 9</td>
        ${columns.map((c, ci) => `<td>${backHas[ci] ? backTotals[ci] : ''}</td>`).join('')}
      </tr>`;
  }

  const grandTotals = columns.map((c, ci) => {
    if (!frontHas[ci] && !backHas[ci]) return '';
    return (frontHas[ci] ? frontTotals[ci] : 0) + (backHas[ci] ? backTotals[ci] : 0);
  });

  // In detail mode: show net total + pts total derived from hole cells
  const detailTotals = mode === 'detail' ? columns.map((c, ci) => {
    const entries = log.filter(e => e != null);
    let netSum = 0; let ptsSum = 0; let hasNet = false; let hasPts = false;
    for (let h = 0; h < totalHoles; h++) {
      const entry = byHole[h];
      if (!entry) continue;
      const cell = c.getCell(entry, 'detail');
      if (cell.detail) {
        netSum += cell.detail.net ?? 0; hasNet = true;
        if (cell.detail.pts != null) { ptsSum += cell.detail.pts; hasPts = true; }
      }
    }
    return { gross: grandTotals[ci], net: hasNet ? netSum : null, pts: hasPts ? ptsSum : null };
  }) : null;

  bodyRows += `
    <tr class="sc-total-row">
      <td>Total</td>
      ${columns.map((c, ci) => {
        if (mode === 'detail' && detailTotals?.[ci]) {
          const dt = detailTotals[ci];
          const netHtml = dt.net != null ? `<div class="sc-detail-net" style="color:var(--muted2);">Net ${dt.net}</div>` : '';
          const ptsHtml = dt.pts != null ? `<div class="sc-detail-pts" style="color:var(--gold);">${dt.pts}pt</div>` : '';
          return `<td class="sc-detail-cell">${dt.gross}${netHtml}${ptsHtml}</td>`;
        }
        return `<td>${grandTotals[ci]}</td>`;
      }).join('')}
    </tr>`;

  // Texas Scramble: add team HCP footer and net total for stroke mode
  if (state.format === 'texas' && !_is2v2Scramble(state) && state.teamHcp != null) {
    const net    = mode !== 'points' && log.length ? log.reduce((t, e) => t + (e?.net ?? 0), 0) : '';
    bodyRows += `
      <tr style="background:var(--surface2);">
        <td style="font-size:0.85rem;font-weight:700;color:var(--muted2);">Team HCP</td>
        <td style="font-size:0.85rem;font-weight:700;color:var(--muted2);">${state.teamHcp}</td>
      </tr>
      ${typeof net === 'number' ? `<tr class="sc-total-row">
        <td>Net</td>
        <td>${net}</td>
      </tr>` : ''}`;
  }

  return `
    <table class="sc-table">
      <thead><tr><th>Hole</th>${headCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>`;
}

let scState = { mode: 'points', groupIdx: 0, groups: [] };

function renderScorecardOverlay() {
  document.getElementById('sc-overlay-title').textContent = 'Scorecard';
  document.getElementById('sc-overlay-sub').innerHTML =
    `${_esc([_gameTitle(gameState), gameState.courseName].filter(Boolean).join(' · '))} ${_roundTee(gameState)}`;

  // Build per-group state list (own group's slot replaced with live gameState)
  const allStates = gameState.allGroupStates ?? [gameState];
  const groups = allStates
    .map(s => s.groupNumber === gameState.groupNumber ? gameState : s)
    .slice()
    .sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0));

  const modes = scorecardModesFor(gameState.format, gameState);
  scState.mode  = modes.includes(scState.mode) ? scState.mode : modes[0];
  scState.groups = groups;
  if (scState.groupIdx >= groups.length) scState.groupIdx = 0;

  // Mode toggle visibility
  const modeRow = document.getElementById('sc-mode-row');
  if (modes.length > 1) {
    modeRow.classList.remove('hidden');
    modeRow.querySelectorAll('.sc-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === scState.mode);
      btn.style.display = modes.includes(btn.dataset.mode) ? '' : 'none';
    });
  } else {
    modeRow.classList.add('hidden');
  }

  // Group pager dots
  const dotsEl = document.getElementById('sc-group-dots');
  if (groups.length > 1) {
    dotsEl.classList.remove('hidden');
    dotsEl.innerHTML = groups.map((g, i) => `
      <button class="sc-group-btn${i === scState.groupIdx ? ' active' : ''}" data-idx="${i}">
        Group ${g.groupNumber ?? i + 1}
      </button>`).join('');
    dotsEl.querySelectorAll('.sc-group-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        scState.groupIdx = parseInt(btn.dataset.idx, 10);
        scrollToScorecardPage();
        renderScorecardOverlay();
      });
    });
  } else {
    dotsEl.classList.add('hidden');
  }

  // Build pages
  const bodyEl = document.getElementById('sc-overlay-body');
  bodyEl.innerHTML = `
    <div class="sc-pages" id="sc-pages">
      ${groups.map((g, i) => `
        <div class="sc-page" data-idx="${i}">
          ${groups.length > 1 ? `<div style="text-align:center;padding:0.5rem 0;font-family:var(--font-ui);font-weight:800;font-size:1rem;color:var(--muted2);">Group ${g.groupNumber ?? i+1}</div>` : ''}
          ${buildVerticalScorecard(g, scState.mode)}
        </div>`).join('')}
    </div>`;

  setupScorecardSwipe();
  scrollToScorecardPage();
}

function scrollToScorecardPage() {
  const pagesEl = document.getElementById('sc-pages');
  if (!pagesEl) return;
  pagesEl.scrollTo({ left: pagesEl.clientWidth * scState.groupIdx, behavior: 'auto' });
}

function setupScorecardSwipe() {
  const pagesEl = document.getElementById('sc-pages');
  if (!pagesEl) return;
  let scrollTimeout = null;
  pagesEl.addEventListener('scroll', () => {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(() => {
      const idx = Math.round(pagesEl.scrollLeft / pagesEl.clientWidth);
      if (idx !== scState.groupIdx && idx >= 0 && idx < scState.groups.length) {
        scState.groupIdx = idx;
        const dotsEl = document.getElementById('sc-group-dots');
        dotsEl?.querySelectorAll('.sc-group-btn').forEach((btn, i) => {
          btn.classList.toggle('active', i === idx);
        });
      }
    }, 100);
  });
}

document.querySelectorAll('.sc-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    scState.mode = btn.dataset.mode;
    renderScorecardOverlay();
  });
});

// ----------------------------------------------------------------
// MATCH WON MODAL
// ----------------------------------------------------------------
function showMatchWonModal() {
  const ms   = _matchLead(gameState);
  const up   = Math.abs(ms);
  const left = (gameState.numHoles ?? 18) - gameState.log.length;
  const fmt  = gameState.format;
  const isPairs = fmt !== 'match';
  const winner = fmt === 'rowan' ? gameState.names[rowanBefore(gameState).solo] : ms > 0
    ? (isPairs ? `${gameState.names[0]} & ${gameState.names[1]}` : gameState.names[0])
    : (isPairs ? `${gameState.names[2]} & ${gameState.names[3]}` : gameState.names[1]);
  document.getElementById('mw-winner').textContent = winner;
  document.getElementById('mw-score').textContent  = left ? `${up}&${left}` : `${up} up`;
  document.getElementById('modal-match-won').classList.add('open');
}

document.getElementById('mw-keep-playing')?.addEventListener('click', () => {
  document.getElementById('modal-match-won').classList.remove('open'); renderScoreHeader(); renderHolePanel();
});
document.getElementById('mw-end-match')?.addEventListener('click', () => {
  document.getElementById('modal-match-won').classList.remove('open'); showEndRound();
});

// ----------------------------------------------------------------
// SAVE / REALTIME
// ----------------------------------------------------------------
// A tournament round goes to the leaderboard every time it is saved here
function _tournSaved() {
  if (gameState?.tourn) tourneyFlow.saved(gameState).catch(e => console.warn('[tournament] send', e));
}

async function saveRoundState() {
  if (!roundId || !gameState) return;
  _tournSaved();
  const badge = document.getElementById('game-sync-badge');
  badge?.classList.remove('hidden');

  // Strip circular allGroupStates reference from the state we're about to save
  const { allGroupStates, ...myGroupState } = gameState;

  let stateToSave;

  if (allGroupStates?.length > 1) {
    // Multi-group round: fetch the current DB state first so we can merge our
    // group's updated scores into it without clobbering what the other scorer
    // has written.  This is the fix for the "group 2 scores never show up"
    // bug — previously every save overwrote the entire row, so whichever
    // scorer saved last would erase the other's scores from allGroupStates.
    let latestDbState = null;
    try {
      const fresh = await roundLoadById(roundId);
      latestDbState = fresh?.game_state ?? null;
    } catch {}

    // Build the merged allGroupStates: start from what's in the DB (so other
    // groups' data is preserved), then stamp in our own group's latest state.
    const myGroupNumber = gameState.groupNumber ?? 1;
    let mergedGroupStates;

    if (latestDbState?.allGroupStates?.length > 1) {
      mergedGroupStates = latestDbState.allGroupStates.map(gs => {
        if ((gs.groupNumber ?? 1) === myGroupNumber) {
          // Replace with our freshly-scored group state
          const { allGroupStates: _, ...stripped } = myGroupState;
          return stripped;
        }
        return gs;
      });
    } else {
      // DB doesn't have allGroupStates yet (first save) — build from memory
      mergedGroupStates = allGroupStates.map(gs => {
        const { allGroupStates: _, ...stripped } = gs;
        return stripped;
      });
      // Stamp our own group in at the right slot
      const myIdx = mergedGroupStates.findIndex(gs => (gs.groupNumber ?? 1) === myGroupNumber);
      if (myIdx >= 0) {
        const { allGroupStates: _, ...stripped } = myGroupState;
        mergedGroupStates[myIdx] = stripped;
      }
    }

    // The top-level state in the DB is always the organiser's group (group 1),
    // so that resumeRound and renderLeaderboard get consistent top-level data.
    const topGroup = mergedGroupStates.find(gs => (gs.groupNumber ?? 1) === 1) ?? mergedGroupStates[0];
    stateToSave = { ...topGroup, allGroupStates: mergedGroupStates };

    // Keep our in-memory allGroupStates in sync too
    gameState.allGroupStates = mergedGroupStates;

  } else {
    // Single group — save directly
    stateToSave = myGroupState;
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await roundSaveState(roundId, stateToSave, stateToSave.names);
      await realtimeBroadcastRound(realtimeCh, { ...myGroupState, groupNumber: gameState.groupNumber }, _sessionId).catch(() => {});
      // Keep IDB in sync for admin actions (scorer transfer, LD/NTP, edit hole)
      idbSave(roundId, stateToSave, false).catch(() => {}); // dirty=false — already synced
      try { localStorage.setItem('lb-game-state-cache', JSON.stringify({ roundId, state: stateToSave })); } catch {}
      badge?.classList.add('hidden');
      return;
    } catch (err) {
      lastErr = err;
      console.error(`saveRoundState error (attempt ${attempt})`, err);
      if (attempt === 1) await new Promise(r => setTimeout(r, 600));
    }
  }

  badge?.classList.remove('hidden');  // keep badge visible — score is NOT saved
  badge?.setAttribute('title', 'Score not saved — tap Confirm again');
  // Non-blocking error toast — alert() blocks the UI which feels broken on mobile
  const errToast = document.createElement('div');
  errToast.textContent = 'Score not saved — poor signal. Tap Confirm to retry.';
  errToast.style.cssText = `position:fixed;bottom:90px;left:50%;transform:translateX(-50%);
    background:var(--red,#c0392b);color:#fff;padding:0.75rem 1.25rem;border-radius:20px;
    font-weight:800;font-size:0.85rem;z-index:9999;cursor:pointer;white-space:nowrap;
    box-shadow:0 4px 12px rgba(0,0,0,0.3);`;
  errToast.onclick = () => errToast.remove();
  document.body.appendChild(errToast);
  setTimeout(() => errToast.remove(), 6000);
}

function subscribeToRound(id) {
  try { localStorage.setItem('lb-active-round', id); } catch {}
  realtimeUnsubscribe(realtimeCh);
  realtimeCh = realtimeSubscribeRound(id, remote => {
    if (!remote?.game_state) return;

    // Ignore our own broadcasts (tagged with our session ID)
    if (remote._senderSession === _sessionId) return;

    const incoming = remote.game_state;

    const scorerPid = gameState?.scorerProfileId;
    const iAmScorer = scorerPid === undefined
      ? (!gameState?.organiserId || gameState.organiserId === currentUser?.id)
      : (scorerPid !== '__unclaimed__' && scorerPid !== null && scorerPid === currentUser?.id);


    // Always update other groups in allGroupStates (scorers need this for the scorecard)
    const isOtherGroup = gameState?.allGroupStates?.length > 1 &&
      incoming.groupNumber && incoming.groupNumber !== gameState.groupNumber;

    if (isOtherGroup) {
      let idx = gameState.allGroupStates.findIndex(s => s.groupNumber === incoming.groupNumber);
      if (idx < 0) idx = incoming.groupNumber - 1;
      if (idx >= 0 && idx < gameState.allGroupStates.length) {
        gameState.allGroupStates[idx] = { ...incoming, allGroupStates: undefined };
      }
    }

    // Scorers don't replace their own gameState, but DO need to re-render
    // the leaderboard when another group's scores arrive.
    if (iAmScorer) {
      if (isOtherGroup) {
        // Re-render the leaderboard if it's currently visible
        const lbScreen = document.getElementById('screen-leaderboard');
        if (lbScreen?.classList.contains('active')) renderLeaderboard();
      }
      return;
    }

    // Watchers/other-group scorers update gameState for their own group updates
    if (gameState?.allGroupStates?.length > 1) {
      if (incoming.groupNumber === gameState.groupNumber) {
        // Update to latest version of our group, preserving allGroupStates
        gameState = { ...incoming, allGroupStates: gameState.allGroupStates };
      }
      // Other group updates already handled above — just re-render
    } else {
      // Single group — replace entirely, preserving allGroupStates if we have it
      const saved = gameState?.allGroupStates;
      gameState = incoming;
          if (saved?.length > 1 && !gameState.allGroupStates) gameState.allGroupStates = saved;
    }

    renderScoreHeader();
    renderHolePanel();
  });
}


function subscribeToFriendRequests() {
  realtimeSubscribeFriendRequests(currentUser.id, async () => {
    const pending = await friendRequestsLoadPending(currentUser.id);
    const badge   = document.getElementById('friend-req-badge');
    if (badge) {
      badge.textContent = pending.length;
      toggle('friend-req-badge', pending.length > 0);
    }
  });
}

let _pendingGameInvite = null;

let _gameInviteChannel = null;
let _gameInvitePollTimer = null;
let _lastInviteCheck = null;

function subscribeToGameInvites() {
  if (_gameInviteChannel) {
    try { _gameInviteChannel.unsubscribe(); } catch {}
  }

  // Immediately check for any pending invites (catches invites sent before app was opened)
  checkPendingInvitesNow();

  _gameInviteChannel = realtimeSubscribeGameInvites(currentUser.id, async (row) => {
    try {
      const invite = await gameInviteLoad(row.id);
      if (!invite || invite.status === 'accepted') return;
      showGameInviteBanner(invite);
    } catch (e) { console.error('[invite] load error', e); }
  });

  // Always start polling as a belt-and-braces fallback — realtime can drop
  // silently on mobile (backgrounding the app, network switches, etc.).
  // startInvitePoll() is a no-op if already running.
  setTimeout(() => startInvitePoll(), 3000);
}

async function checkPendingInvitesNow() {
  // Poll with no timestamp — catches any pending invite regardless of when it was sent
  try {
    const rows = await gameInvitesPollPending(currentUser.id, null);
    for (const row of rows) {
      const invite = await gameInviteLoad(row.id ?? row);
      if (invite && invite.status !== 'accepted') showGameInviteBanner(invite);
    }
    _lastInviteCheck = new Date().toISOString();
  } catch {}
}

async function startInvitePoll() {
  if (_gameInvitePollTimer) return;
  // Don't pre-set _lastInviteCheck here — leave it null so the first poll
  // has no time filter and catches anything pending (same as checkPendingInvitesNow).
  _gameInvitePollTimer = setInterval(async () => {
    try {
      const rows = await gameInvitesPollPending(currentUser.id, _lastInviteCheck);
      if (rows.length) {
        for (const row of rows) showGameInviteBanner(row);
      }
      // Only advance the timestamp after a successful check
      _lastInviteCheck = new Date().toISOString();
    } catch {}
  }, 5000);
}

function showGameInviteBanner(invite) {
  _pendingGameInvite = invite;
  const banner  = document.getElementById('game-invite-banner');
  const titleEl = document.getElementById('game-invite-banner-title');
  const subEl   = document.getElementById('game-invite-banner-sub');
  titleEl.textContent = `${invite.name ?? 'Someone'} started a round`;
  subEl.textContent   = invite.group_number
    ? `Group ${invite.group_number} · Tap Join or find it in Active Games`
    : 'Tap Join or find it in Active Games';
  banner.style.display = '';
  // Also update badges on the home buttons
  updateActiveGamesBadge();
}

function hideGameInviteBanner() {
  _pendingGameInvite = null;
  document.getElementById('game-invite-banner').style.display = 'none';
}

async function updateActiveGamesBadge() {
  try {
    const [inviteRows, activeRounds] = await Promise.all([
      gameInvitesPollPending(currentUser.id, null).catch(() => []),
      _collectRecoverableRounds(currentUser.id).catch(() => []),
    ]);

    const draft = readSetupDraft();
    _renderHomeContinue(activeRounds, draft?.screen ? draft : null, inviteRows.filter(r => r.round_id));
  } catch {}
}

// ── Home "Continue round" card ───────────────────────────────────
// One thing waiting: say what it is and open it. More than one: open the list.
let _homeContinue = null, _homeCancel = null;
function _renderHomeContinue(rounds, draft, invites) {
  const card = document.getElementById('btn-home-continue');
  if (!card) return;
  const n = rounds.length + (draft ? 1 : 0) + invites.length, latest = rounds[0];
  let title = '', sub = '';
  _homeContinue = null; _homeCancel = null;
  if (latest) {
    const gs = latest.game_state ?? {}, total = gs.numHoles ?? 18;
    const hole = holeNo(gs, Math.min(gs.hole ?? gs.log?.length ?? 0, total - 1));
    title = 'Continue round';
    sub = [gs.tourn?.name ?? (gameOfRound(gs)?.title ?? fmtLabel(gs.format)), latest.course_name ?? gs.courseName, `hole ${hole}`].filter(Boolean).join(', ');
    if (n === 1) {
      _homeContinue = () => resumeRound(latest.id);
      _homeCancel   = () => _askCancelRound(latest);
    }
  } else if (draft) {
    const f = draft.setup?.flow;
    title = 'Continue setup';
    sub = [(gameById(f?.game)?.title ?? fmtLabel(draft.scoring)), draft.courseName].filter(Boolean).join(', ');
    if (n === 1 && f) _homeContinue = () => setupFlow.resume(draft.setup) || showHome();
    if (n === 1) _homeCancel = _askCancelSetup;
  } else if (invites.length) {
    title = 'Game invite'; sub = 'Someone has invited you to a round';
  }
  if (n > 1) sub += `, and ${n - 1} more`;
  card.hidden = !n;
  document.getElementById('home-continue').hidden = !n;
  document.getElementById('home-continue').classList.toggle('has-cancel', !!_homeCancel);
  document.getElementById('home-continue-title').textContent = title;
  document.getElementById('home-continue-sub').textContent = sub;
}

// ── Active Games modal ───────────────────────────────────────────
// ── Resend Invites (in-game, organiser only) ───────────────────────
document.getElementById('btn-resend-invites')?.addEventListener('click', async () => {
  if (!gameState?.allGroupStates?.length) return;
  await openResendInvitesModal({
    roundId,
    isTournament: false,
    organiserId: gameState.organiserId,
    organiserName: currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : 'Your organiser',
    groups: gameState.allGroupStates.map(gs => ({
      groupNumber: gs.groupNumber,
      players: (gs.names ?? []).map((name, i) => ({
        name,
        profileId: gs.playerProfileIds?.[i] ?? null,
        isGuest:   gs.playerIsGuest?.[i] ?? false,
      })),
    })),
  });
});

// ── Resend Invites (tournament detail, organiser/co-organiser) ─────
document.getElementById('btn-td-resend-invites')?.addEventListener('click', async () => {
  const liveRound = activeTournRounds.find(r => r.status === 'active');
  if (!liveRound?.round_id) {
    _tell('No active round to resend invites for. Start a round first.');
    return;
  }
  const groups = {};
  activeTournPlayers.forEach(p => {
    // We don't have per-round group numbers readily on activeTournPlayers,
    // so just present everyone with a profile as one list — still lets the
    // organiser see status and resend per player.
    if (!groups[1]) groups[1] = [];
    groups[1].push({ name: p.name, profileId: p.profile_id ?? null });
  });
  await openResendInvitesModal({
    roundId: liveRound.round_id,
    isTournament: true,
    tournamentRoundId: liveRound.id,
    
    organiserName: currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
      : 'Your organiser',
    groups: Object.entries(groups).map(([g, players]) => ({ groupNumber: parseInt(g), players })),
  });
});

async function openResendInvitesModal({ roundId, isTournament, tournamentRoundId, organiserId, organiserName, groups }) {
  const listEl = document.getElementById('resend-invites-list');
  listEl.innerHTML = '<div style="padding:1rem;text-align:center;color:var(--muted);">Loading…</div>';
  document.getElementById('modal-resend-invites').classList.add('open');

  try {
    const existingInvites = isTournament
      ? await invitesForTournamentRoundLoad(tournamentRoundId)
      : await invitesForRoundLoad(roundId);

    // Flatten all players with a profile, excluding the organiser themself
    const allPlayers = [];
    groups.forEach(g => {
      g.players.forEach(p => {
        if (p.profileId && p.profileId !== organiserId) {
          allPlayers.push({ ...p, groupNumber: g.groupNumber });
        }
      });
    });

    if (!allPlayers.length) {
      listEl.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--muted);font-size:0.95rem;">No other players with a Leaderboard account in this round.</div>';
      return;
    }

    const statusFor = (profileId) => {
      const invs = existingInvites.filter(i => i.recipient_profile_id === profileId);
      if (!invs.length) return { text: 'Not sent', color: 'var(--muted)' };
      if (invs.some(i => i.status === 'accepted')) return { text: 'Accepted', color: 'var(--green)' };
      return { text: 'Pending', color: 'var(--gold)' };
    };

    listEl.innerHTML = allPlayers.map((p, i) => {
      const st = statusFor(p.profileId);
      return `
        <button class="resend-invite-row" data-idx="${i}"
          style="display:flex;align-items:center;gap:0.75rem;width:100%;text-align:left;
                 padding:0.7rem 1rem;border-bottom:1px solid var(--border);background:none;border-left:none;border-right:none;border-top:none;">
          <span class="dot" style="background:${pHex(i % 8)};flex-shrink:0;"></span>
          <div style="flex:1;min-width:0;">
            <div style="font-family:var(--font-ui);font-weight:800;font-size:1.1rem;">${p.name}</div>
            <div style="font-size:0.8rem;color:var(--muted2);font-weight:700;">Group ${p.groupNumber}</div>
          </div>
          <div style="font-size:0.8rem;font-weight:800;color:${st.color};flex-shrink:0;">${st.text}</div>
          <span style="font-size:1.1rem;color:var(--muted);flex-shrink:0;">↻</span>
        </button>`;
    }).join('');

    listEl.querySelectorAll('.resend-invite-row').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = allPlayers[parseInt(btn.dataset.idx, 10)];
        btn.style.opacity = '0.5';
        try {
          await smsInviteCreate({
            roundId,
            inviterId: organiserId,
            name: organiserName,
            mobile: null,
            recipientProfileId: p.profileId,
            tournamentRoundId: isTournament ? tournamentRoundId : null,
            groupNumber: p.groupNumber,
          });
          btn.querySelector('div:nth-child(3)')?.remove();
          const statusSpan = btn.children[2];
          if (statusSpan) { statusSpan.textContent = 'Sent ✓'; statusSpan.style.color = 'var(--gold)'; }
        } catch (err) {
          _tell('Could not resend invite: ' + (err.message || 'unknown error'));
        } finally {
          btn.style.opacity = '1';
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div style="padding:1rem;color:var(--red);">Error loading invite status: ${err.message}</div>`;
  }
}
document.getElementById('modal-resend-invites-close')?.addEventListener('click', () => {
  document.getElementById('modal-resend-invites').classList.remove('open');
});

document.getElementById('btn-home-continue')?.addEventListener('click', async () => {
  if (_homeContinue) { _homeContinue(); return; }
  await openActiveGamesModal();
});

async function openActiveGamesModal() {
  const listEl = document.getElementById('active-games-list');
  listEl.innerHTML = '<div style="padding:1rem;text-align:center;color:var(--muted);">Loading…</div>';
  document.getElementById('modal-active-games').classList.add('open');
  _agSelectMode = false; _agSelectedIds.clear();
  document.getElementById('active-games-bulk-bar')?.classList.add('hidden');
  document.getElementById('active-games-select-toggle').textContent = 'Select';
  await renderActiveGamesList();
}

document.getElementById('btn-home-cancel')?.addEventListener('click', () => _homeCancel?.());

// "Are you sure?" before a saved round or an unfinished setup is thrown away.
let _onCancelConfirmed = null;
function _askCancel({ title, text, yes, onYes }) {
  document.getElementById('confirm-delete-round-title').textContent = title;
  document.getElementById('confirm-delete-round-text').textContent = text;
  document.getElementById('confirm-delete-round-confirm').textContent = yes;
  _onCancelConfirmed = onYes;
  document.getElementById('modal-confirm-delete-round').classList.add('open');
}

function _askCancelRound(r) {
  const gs = r.game_state ?? {}, played = gs.log?.length ?? 0;
  const what = [(gameOfRound(gs)?.title ?? fmtLabel(gs.format)), r.course_name ?? gs.courseName].filter(Boolean).join(' at ');
  _askCancel({
    title: 'Cancel this round?',
    text: `${what}, ${played ? `${_pl(played, 'hole')} played` : 'no holes played'}. The round and its scores will be deleted${gs.tourn && !tourneyFlow.forRound(gs)?.bad ? `, and taken off the ${gs.tourn.name} leaderboard` : ''}. This can’t be undone.`,
    yes: 'Cancel round',
    onYes: () => _deleteSavedRound(r.id),
  });
}

function _askCancelSetup() {
  _askCancel({ title: 'Cancel this setup?', text: 'The game you were setting up will be cleared.', yes: 'Cancel setup', onYes: () => { clearSetupState(); clearSetupDraft(); } });
}

// Delete a saved round and its recovery copy, so it can't come back as a recovered round.
async function _deleteSavedRound(id) {
  const held = (await roundLoadById(id).catch(() => null))?.game_state ?? (await idbLoad(id).catch(() => null))?.state;
  if (held?.tourn) await tourneyFlow.dropped(held);
  await roundDelete(id);
  await idbClear(id).catch(() => {});
  try {
    if (localStorage.getItem('lb-active-round') === id) {
      localStorage.removeItem('lb-active-round');
      localStorage.removeItem('lb-game-state-cache');
    }
  } catch {}
}

let _agSelectMode = false;
const _agSelectedIds = new Set(); // round IDs only — invites aren't selectable for delete here

document.getElementById('active-games-select-toggle')?.addEventListener('click', () => {
  _agSelectMode = !_agSelectMode;
  _agSelectedIds.clear();
  document.getElementById('active-games-select-toggle').textContent = _agSelectMode ? 'Cancel' : 'Select';
  document.getElementById('active-games-bulk-bar')?.classList.toggle('hidden', !_agSelectMode);
  renderActiveGamesList();
});

document.getElementById('active-games-select-all')?.addEventListener('click', () => {
  const checkboxes = document.querySelectorAll('.active-games-checkbox');
  const allChecked = [...checkboxes].every(cb => _agSelectedIds.has(cb.dataset.roundId));
  checkboxes.forEach(cb => {
    if (allChecked) _agSelectedIds.delete(cb.dataset.roundId);
    else _agSelectedIds.add(cb.dataset.roundId);
  });
  renderActiveGamesList();
});

document.getElementById('active-games-delete-selected')?.addEventListener('click', () => {
  if (!_agSelectedIds.size) return;
  const ids = [..._agSelectedIds], many = ids.length > 1;
  _askCancel({
    title: many ? `Cancel ${ids.length} rounds?` : 'Cancel this round?',
    text: `${many ? 'These rounds and their scores' : 'The round and its scores'} will be deleted. This can’t be undone.`,
    yes: many ? 'Cancel rounds' : 'Cancel round',
    onYes: async () => {
      const failures = [];
      for (const id of ids) {
        try { await _deleteSavedRound(id); }
        catch (err) { console.error('[bulk delete] failed for', id, err); failures.push(err.message || 'unknown error'); }
      }
      _agSelectedIds.clear();
      _agSelectMode = false;
      document.getElementById('active-games-select-toggle').textContent = 'Select';
      document.getElementById('active-games-bulk-bar')?.classList.add('hidden');
      if (failures.length) _tell(`${failures.length} of ${ids.length} game(s) could not be deleted: ${failures[0]}`);
    },
  });
});

async function renderActiveGamesList() {
  const listEl = document.getElementById('active-games-list');
  // Read draft FIRST — before any async calls — so a network failure can never hide it
  const savedDraft = readSetupDraft();
  try {
    // Stage 2: Load active rounds from all sources + pending game invites
    const [rounds, inviteRows] = await Promise.all([
      _collectRecoverableRounds(currentUser?.id).catch(() => []),
      gameInvitesPollPending(currentUser?.id, null).catch(() => []),
    ]);
    const invites = (await Promise.all(
      inviteRows
        .filter(r => r.round_id && !r.tournament_round_id)
        .map(r => gameInviteLoad(r.id ?? r).catch(() => null))
    )).filter(inv => inv && inv.status !== 'accepted');

    const items = [];

    // Saved setup draft — shown first so user can complete setup
    try {
      if (savedDraft?.screen) {
        const su         = savedDraft.setup ?? {};
        const course     = su.courseId ? allCourses.find(c => c.id === su.courseId) : null;
        const courseName = course?.name ?? savedDraft.courseName ?? 'Course not set';
        const fmt        = su.scoring ?? savedDraft.scoring ?? null;
        const players    = savedDraft.players
          ?? (su.players ?? []).filter(p => p?.name).map(p => p.name);
        const screenLabels = {
          'screen-setup-course':  'Step 1 — Choose course',
          'screen-setup-players': 'Step 2 — Add players',
          'screen-setup-groups':  'Step 3 — Arrange groups',
          'screen-setup-pairs':   'Step 3 — Pair up players',
          'screen-setup-review':  'Step 4 — Review & tee off',
        };
        const step = su.flow ? setupFlow.stepLabel(su.flow.step) : screenLabels[savedDraft.screen] ?? 'Setup in progress';
        items.push({
          kind:        'draft',
          icon:        '✏️',
          title:       fmt ? `${gameById(su.flow?.game)?.title ?? FORMAT_LABELS[fmt] ?? fmt} · ${courseName}` : 'Setup in progress',
          sub:         `${step}${players.length ? ` · ${players.slice(0,3).join(', ')}${players.length > 3 ? '…' : ''}` : ''}`,
          actionLabel: 'Complete Setup',
          action: async () => {
            if (su && Object.keys(su).length) assignToSetup(su);
            const ok = await tryRestoreSetupState() || await _restoreSetupFromDraft(savedDraft);
            if (!ok) {
              if (su && Object.keys(su).length) {
                assignToSetup(su);
                saveSetupState(savedDraft.screen);
                const ok2 = await tryRestoreSetupState();
                if (!ok2) { clearSetupState(); clearSetupDraft(); showHome(); }
              } else {
                clearSetupState(); clearSetupDraft(); showHome();
              }
            }
          },
          discard: _askCancelSetup,
        });
      }
    } catch (draftErr) {
      console.error('[renderActiveGamesList] draft section error:', draftErr);
    }

    // Active rounds this user is scoring — Resume + Delete
    rounds.forEach(r => {
      const isPaused  = r.status === 'paused';
      const isOrphan  = r._source === 'idb-only';
      const holesInfo = r.game_state?.log?.length
        ? ` · ${r.game_state.log.length} hole${r.game_state.log.length !== 1 ? 's' : ''} played`
        : '';
      const orphanNote = isOrphan ? ' · Recovered from local cache' : '';
      items.push({
        kind: 'round',
        roundId: r.id,
        icon: isOrphan ? '🔄' : isPaused ? '⏸️' : '⛳',
        title: r.course_name ?? r.game_state?.courseName ?? 'Round',
        sub: `${fmtLabel(r.game_state?.format ?? '')} · Group ${r.game_state?.groupNumber ?? 1}${isPaused ? ' · Saved' : ''}${holesInfo}${orphanNote}`,
        action: () => resumeRound(r.id),
        actionLabel: 'Resume',
        // Orphan rounds can't be deleted via normal path (no rounds store record)
        noDelete: isOrphan,
      });
    });

    // Pending game invites — Join only, no delete
    invites.forEach(inv => {
      items.push({
        kind: 'invite',
        icon: '📩',
        title: inv.name ?? 'Game invite',
        sub: `Group ${inv.group_number ?? 1} · Tap to join`,
        action: async () => {
          document.getElementById('modal-active-games').classList.remove('open');
          await acceptAndJoinInvite(inv);
        },
        actionLabel: 'Join',
      });
    });

    const selectedCountEl = document.getElementById('active-games-selected-count');
    const deleteSelBtn    = document.getElementById('active-games-delete-selected');
    if (selectedCountEl) selectedCountEl.textContent = _agSelectedIds.size ? `${_agSelectedIds.size} selected` : '';
    if (deleteSelBtn) deleteSelBtn.disabled = _agSelectedIds.size === 0;

    listEl.innerHTML = items.length === 0
      ? '<div style="padding:1.5rem;text-align:center;color:var(--muted);font-size:0.95rem;">No active games or pending invites.</div>'
      : items.map((item, i) => `
          <div style="display:flex;align-items:center;gap:0.75rem;
               padding:0.85rem 1rem;border-bottom:1px solid var(--border);">
            ${_agSelectMode && item.kind === 'round'
              ? `<input type="checkbox" class="active-games-checkbox" data-round-id="${item.roundId}"
                  ${_agSelectedIds.has(item.roundId) ? 'checked' : ''}
                  style="width:20px;height:20px;flex-shrink:0;accent-color:var(--red);">`
              : _agSelectMode ? `<div style="width:20px;flex-shrink:0;"></div>` : ''}
            <div style="font-size:1.5rem;flex-shrink:0;">${item.icon}</div>
            <div style="flex:1;min-width:0;">
              <div style="font-family:var(--font-ui);font-weight:800;font-size:1.15rem;
                          white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.title}</div>
              <div style="font-size:0.82rem;color:var(--muted2);font-weight:700;">${item.sub}</div>
            </div>
            ${!_agSelectMode ? `
              <div class="ag-btns">
                <button class="btn btn-green active-games-action" data-item="${i}"
                  style="padding:0.45rem 0.9rem;font-size:0.85rem;font-weight:800;white-space:nowrap;">
                  ${item.actionLabel}
                </button>
                ${item.kind === 'round' ? `
                  <button class="btn btn-outline active-games-delete" data-round-id="${item.roundId}">Cancel</button>
                ` : ''}
                ${item.kind === 'draft' ? `
                  <button class="btn btn-outline active-games-discard" data-item="${i}">Cancel</button>
                ` : ''}
              </div>
            ` : ''}
          </div>`).join('');

    listEl.querySelectorAll('.active-games-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) _agSelectedIds.add(cb.dataset.roundId);
        else _agSelectedIds.delete(cb.dataset.roundId);
        const cnt = document.getElementById('active-games-selected-count');
        const btn = document.getElementById('active-games-delete-selected');
        if (cnt) cnt.textContent = _agSelectedIds.size ? `${_agSelectedIds.size} selected` : '';
        if (btn) btn.disabled = _agSelectedIds.size === 0;
      });
    });

    listEl.querySelectorAll('.active-games-action').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.item);
        document.getElementById('modal-active-games').classList.remove('open');
        items[idx]?.action();
      });
    });

    listEl.querySelectorAll('.active-games-discard').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.item);
        items[idx]?.discard?.();
      });
    });

    listEl.querySelectorAll('.active-games-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.roundId;
        _askCancelRound(rounds.find(r => r.id === rid) ?? { id: rid });
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div style="padding:1rem;color:var(--red);">Error loading games: ${err.message}</div>`;
  }
}

document.getElementById('confirm-delete-round-cancel')?.addEventListener('click', () => {
  document.getElementById('modal-confirm-delete-round').classList.remove('open');
});
document.getElementById('confirm-delete-round-confirm')?.addEventListener('click', async () => {
  const run = _onCancelConfirmed;
  _onCancelConfirmed = null;
  document.getElementById('modal-confirm-delete-round').classList.remove('open');
  try { await run?.(); } catch (err) { _tell('Could not cancel it: ' + (err.message || 'unknown error')); }
  if (document.getElementById('modal-active-games').classList.contains('open')) await renderActiveGamesList();
  updateActiveGamesBadge();
});
document.getElementById('modal-active-games-close')?.addEventListener('click', () => {
  document.getElementById('modal-active-games').classList.remove('open');
});

// ── Game invites modal ───────────────────────────────────────────
let _giSelectMode = false;
const _giSelectedIds = new Set();

document.getElementById('game-invites-select-toggle')?.addEventListener('click', () => {
  _giSelectMode = !_giSelectMode;
  _giSelectedIds.clear();
  document.getElementById('game-invites-select-toggle').textContent = _giSelectMode ? 'Cancel' : 'Select';
  document.getElementById('game-invites-bulk-bar')?.classList.toggle('hidden', !_giSelectMode);
  renderGameInvitesList();
});

document.getElementById('game-invites-select-all')?.addEventListener('click', () => {
  const checkboxes = document.querySelectorAll('.game-invites-checkbox');
  const allChecked = [...checkboxes].every(cb => _giSelectedIds.has(cb.dataset.inviteId));
  checkboxes.forEach(cb => {
    if (allChecked) _giSelectedIds.delete(cb.dataset.inviteId);
    else _giSelectedIds.add(cb.dataset.inviteId);
  });
  renderGameInvitesList();
});

document.getElementById('game-invites-delete-selected')?.addEventListener('click', async () => {
  if (!_giSelectedIds.size) return;
  const count = _giSelectedIds.size;
  if (!(await _ask(`Delete ${count} invite${count > 1 ? 's' : ''} from your history?`, 'This won’t affect anyone who already joined.', 'Delete', { danger: true }))) return;
  const btn = document.getElementById('game-invites-delete-selected');
  if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
  try {
    await smsInvitesDeleteMany([..._giSelectedIds]);
    _giSelectedIds.clear();
  } catch (err) {
    _tell('Could not delete invites: ' + (err.message || 'unknown error'));
  } finally {
    if (btn) btn.textContent = 'Delete Selected';
  }
  await renderGameInvitesList();
});

async function renderGameInvitesList() {
  const listEl = document.getElementById('game-invites-list');
  try {
    const invites = await gameInvitesLoadHistory(currentUser.id, 30);

    const selectedCountEl = document.getElementById('game-invites-selected-count');
    const deleteSelBtn    = document.getElementById('game-invites-delete-selected');
    if (selectedCountEl) selectedCountEl.textContent = _giSelectedIds.size ? `${_giSelectedIds.size} selected` : '';
    if (deleteSelBtn) deleteSelBtn.disabled = _giSelectedIds.size === 0;

    if (!invites.length) {
      listEl.innerHTML = '<div style="padding:1.5rem;text-align:center;color:var(--muted);font-size:0.95rem;">No invites yet.</div>';
      return;
    }

    const statusLabel = (s) => ({
      pending:  { text: 'Pending',  color: 'var(--gold)' },
      accepted: { text: 'Accepted', color: 'var(--green)' },
      declined: { text: 'Declined', color: 'var(--muted)' },
    }[s] ?? { text: s, color: 'var(--muted)' });

    listEl.innerHTML = invites.map((inv, i) => {
      const isSent     = inv.inviter_id === currentUser.id;
      const isPending   = inv.status === 'pending';
      const canJoin     = !isSent && isPending && (inv.round_id || inv.tournament_round_id);
      const dir         = isSent ? 'Sent to' : 'Invited by';
      const who         = isSent ? (inv.recipient_profile_id ? 'a player' : inv.mobile ?? 'a player') : inv.name;
      const st          = statusLabel(inv.status);
      const dateStr     = inv.created_at
        ? new Date(inv.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : '';
      return `
        <div style="display:flex;align-items:center;gap:0.75rem;padding:0.7rem 1rem;border-bottom:1px solid var(--border);">
          ${_giSelectMode
            ? `<input type="checkbox" class="game-invites-checkbox" data-invite-id="${inv.id}"
                ${_giSelectedIds.has(inv.id) ? 'checked' : ''}
                style="width:20px;height:20px;flex-shrink:0;accent-color:var(--red);">`
            : ''}
          <div style="font-size:1.3rem;flex-shrink:0;">${isSent ? '↗️' : '↘️'}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-family:var(--font-ui);font-weight:800;font-size:1.05rem;">
              ${dir} ${who}
            </div>
            <div style="font-size:0.8rem;color:var(--muted2);font-weight:700;">
              ${inv.tournament_round_id ? 'Tournament round' : 'Game'}${inv.group_number ? ` · Group ${inv.group_number}` : ''} · ${dateStr}
            </div>
          </div>
          ${!_giSelectMode
            ? (canJoin
                ? `<button class="btn btn-green game-invite-join-btn" data-idx="${i}"
                    style="padding:0.4rem 0.85rem;font-size:0.85rem;font-weight:800;flex-shrink:0;">Join</button>`
                : `<div style="font-size:0.8rem;font-weight:800;color:${st.color};flex-shrink:0;">${st.text}</div>`)
            : ''}
        </div>`;
    }).join('');

    listEl.querySelectorAll('.game-invites-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) _giSelectedIds.add(cb.dataset.inviteId);
        else _giSelectedIds.delete(cb.dataset.inviteId);
        const cnt = document.getElementById('game-invites-selected-count');
        const btn = document.getElementById('game-invites-delete-selected');
        if (cnt) cnt.textContent = _giSelectedIds.size ? `${_giSelectedIds.size} selected` : '';
        if (btn) btn.disabled = _giSelectedIds.size === 0;
      });
    });

    listEl.querySelectorAll('.game-invite-join-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const inv = invites[parseInt(btn.dataset.idx, 10)];
        document.getElementById('modal-game-invites').classList.remove('open');
        await acceptAndJoinInvite(inv);
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div style="padding:1rem;color:var(--red);">Error loading invites: ${err.message}</div>`;
  }
}
document.getElementById('modal-game-invites-close')?.addEventListener('click', () => {
  document.getElementById('modal-game-invites').classList.remove('open');
});

// ── Shared invite accept helper ──────────────────────────────────
async function acceptAndJoinInvite(invite) {
  _joiningViaInvite = true;
  try {
    await smsInviteAccept(invite.id);
    if (invite.tournament_round_id && invite.group_number) {
      await joinTournamentRoundAsScorer(currentUser, invite.tournament_round_id, invite.group_number);
    } else if (invite.round_id) {
      await _joinRoundWithRole(invite.round_id, invite.group_number ?? 1, false);
    }
  } catch (err) {
    _tell('Could not join: ' + err.message);
  } finally {
    _joiningViaInvite = false;
  }
}

document.getElementById('btn-game-invite-join')?.addEventListener('click', async () => {
  const invite = _pendingGameInvite;
  if (!invite) return;
  hideGameInviteBanner();
  if (_gameInvitePollTimer) { clearInterval(_gameInvitePollTimer); _gameInvitePollTimer = null; }
  await acceptAndJoinInvite(invite);
});

async function _joinRoundWithRole(roundId, groupNumber, asScorer) {
  const round = await roundLoadById(roundId);
  if (!round) return;

  let gs = round.game_state;

  // Find this user's group state
  let myGroupState = null;
  if (gs?.allGroupStates?.length > 1) {
    myGroupState = gs.allGroupStates.find(s => s.groupNumber === groupNumber)
      ?? gs.allGroupStates[groupNumber - 1];
  } else {
    myGroupState = gs;
  }

  if (!myGroupState) return;

  // Check if scorer already claimed for this group
  const scorerAlreadyClaimed = myGroupState.scorerProfileId &&
    myGroupState.scorerProfileId !== '__unclaimed__';

  if (asScorer && scorerAlreadyClaimed && myGroupState.scorerProfileId !== currentUser.id) {
    // Someone else already claimed scorer — demote to watcher silently
    asScorer = false;
  }

  // Set scorerProfileId on this group's state and save to DB
  if (asScorer) {
    if (gs?.allGroupStates?.length > 1) {
      const idx = gs.allGroupStates.findIndex(s => s.groupNumber === groupNumber);
      if (idx >= 0) gs.allGroupStates[idx].scorerProfileId = currentUser.id;
    } else {
      gs.scorerProfileId = currentUser.id;
    }
    // Update round_players so RLS lets this scorer write to the rounds table
    roundPlayerClaimScorer(roundId, currentUser.id).catch(err =>
      console.warn('[join-scorer] round_players update failed:', err)
    );
    // Save the updated top-level state back to DB
    const { allGroupStates, ...topState } = gs;
    topState.allGroupStates = (allGroupStates ?? []).map(s => {
      const { allGroupStates: _, ...stripped } = s;
      return stripped;
    });
    await roundSaveState(roundId, topState, topState.names);
  }

  // Now resume into the correct group state
  window._roundId = roundId;
  await resumeRound(roundId);
}

// ----------------------------------------------------------------
// ABANDON
// ----------------------------------------------------------------
async function doAbandon(shouldDelete) {
  const tid = setup.tournamentId;
  // Fall back to the locally-stored round id if the in-memory one is missing
  // (e.g. abandon triggered from a stale screen state)
  let targetRoundId = roundId;
  if (!targetRoundId) {
    try { targetRoundId = localStorage.getItem('lb-active-round'); } catch {}
  }

  if (targetRoundId) {
    try {
      if (shouldDelete) await roundDelete(targetRoundId);
      else await roundAbandon(targetRoundId);
    } catch (err) {
      console.error('doAbandon: failed to update round', err);
      _tell('Could not abandon the round — please try again. (' + (err.message || 'unknown error') + ')');
      return; // don't navigate away if the DB update failed — let the user retry
    }
  }

  stopSyncLoop();
  if (targetRoundId) {
    if (shouldDelete) {
      // Explicit delete — clear all recovery data for this round
      idbClear(targetRoundId).catch(() => {});
      try { localStorage.removeItem('lb-active-round'); } catch {}
      try { localStorage.removeItem('lb-game-state-cache'); } catch {}
    } else {
      // Pause/abandon — keep IDB recovery data so the round can be resumed.
      // Only flush any unsynced dirty state to rounds store before leaving.
      try {
        const local = await idbLoad(targetRoundId);
        if (local?.dirty) await _persistNow();
      } catch {}
      // Keep lb-active-round pointer for recovery on next open.
      // Do NOT clear active_rounds IDB entry — it is the recovery record.
    }
  }
  realtimeUnsubscribe(realtimeCh); realtimeCh = null;
  roundId = null; gameState = null;
  if (shouldDelete) {
    try { localStorage.removeItem('lb-active-round'); } catch {}
  }
  try { localStorage.removeItem('lb-game-code'); } catch {}
  clearSetupState();
  clearSetupDraft();
  setup.tournamentId     = null;
  setup.tournRoundNumber = null;

  await showHome();
}

// Drives used by each player, against the minimum if there was one
function _renderDrivesCard(gs) {
  const el = document.getElementById('er-drives'), { total, par3 } = _driveCounts(gs), min = _minDrives(gs), min3 = gs.texasDrivesPar3 ?? null;
  el.innerHTML = '';
  if (!isScrambleMatch(gs) || (min == null && min3 == null && !Object.keys(total).length)) return;
  const owed = _drivesOwed(gs);
  el.innerHTML = `<div class="section-label">Drives used</div><div class="su-card">${gs.names.map((_, i) => {
    const n = total[i] ?? 0, n3 = par3[i] ?? 0, short = (min != null && n < min) || (min3 != null && n3 < min3);
    const sub = [min != null ? `Minimum ${min}` : '', min3 != null ? `${n3} of ${min3} on par 3s` : ''].filter(Boolean).join(', ');
    return `<div class="su-row"><span class="su-id"><b>${_esc(_firstName(gs, i))}</b>${sub ? `<small>${sub}${short ? ', not met' : ' ✓'}</small>` : ''}</span><b>${n}</b></div>`;
  }).join('')}</div>${owed.length ? '<div class="gi-warn"><b>Minimum drives not met</b><span>This is for information. It doesn’t change the result.</span></div>' : ''}`;
}

// ================================================================
// END ROUND SCREEN
// ================================================================
async function showEndRound() {
  const openHole = openWolfHole(gameState);
  if (openHole >= 0) { // the result isn't known until the Wolf there has chosen
    gameState.hole = openHole;
    showScreen('screen-game'); renderScoreHeader(); renderHolePanel();
    return;
  }
  // Snapshot setup fields into tournament state so next round can restore them
  try {
    const ts = _tournState();
    if (ts.active) {
      _saveTournState({
        ...ts,
        _lastScoring:  setup.scoring  ?? gameState?.format ?? ts._lastScoring ?? null,
        _lastCourseId: setup.courseId ?? gameState?.courseId ?? ts._lastCourseId ?? null,
        _lastTeeIdx:   setup.teeIdx   ?? ts._lastTeeIdx   ?? 0,
        _lastHoles:    setup.holes    ?? gameState?.holesCount ?? ts._lastHoles ?? 18,
      });
    }
  } catch {}

  // Fetch latest state from DB to ensure we have all groups' data
  if (roundId && gameState?.allGroupStates?.length > 1) {
    try {
      const latest = await roundLoadById(roundId);
      if (latest?.game_state?.allGroupStates?.length > 1) {
        gameState.allGroupStates = latest.game_state.allGroupStates;
      }
    } catch {}
  }

  showScreen('screen-end-round');
  // The last round saved in this sitting leaves the button switched off
  Object.assign(document.getElementById('btn-confirm-end'), { disabled: false, textContent: 'Save and finish' });

  // Merge all group states for full-round results
  const allStates   = gameState.allGroupStates?.length > 1
    ? gameState.allGroupStates : [gameState];
  const merged      = toCardOrder(mergeGroupStates(allStates, gameState));
  const fmt         = merged.format, T = gameState.tourn;
  document.getElementById('er-title').textContent = T ? 'Check the card' : 'Round summary';
  if (T) document.getElementById('btn-confirm-end').textContent = T.cup ? `Send match ${T.group.slice(1)} result` : `Send group ${T.group.slice(1)} scores`;
  _renderTournEnd();
  const res         = _roundResult(merged, allStates);

  document.getElementById('er-sub').textContent    = [T?.name ?? merged.courseName, _gameTitle(merged), _shortDate(gameState.gameDate ?? setup.gameDate)].filter(Boolean).join(' · ');
  document.getElementById('er-result').innerHTML = `
      <div class="res-lbl"><small>${T && !T.cup ? (res.label === 'Tied' ? 'Level in the group' : gameOfRound(merged)?.tab === 'teams' ? 'Team total' : 'Best in the group') : res.label}${res.how ? ` ${res.how}` : ''}</small><b>${_esc(res.name)}</b></div>
      ${res.value !== '' ? `<div class="res-val"><b>${res.value}</b><small>${res.unit}</small></div>` : ''}`;
  document.getElementById('er-podium').innerHTML = _resultRowsHtml(res) + (res.note ? `<div class="tint-card"><p>${_esc(res.note)}</p></div>` : '');
  _renderDrivesCard(merged);
  _renderPlayoffCard();
  if (merged.format === 'rowan' && rowanLevel(merged).length && !merged.playoff?.length && !merged.rowanDraw) _askPlayoff();

  // ── Player handicap panel ─────────────────────────────────────
  const playersEl = document.getElementById('er-players');
  if (playersEl) {
    const names   = merged.names ?? [];
    const phcps   = merged.playingHandicaps ?? [];
    const hidxs   = merged.handicapIndexes  ?? [];
    const pIdxs   = merged.playerIndexes  ?? gameState?.playerIndexes  ?? [];
    const aIdxs   = merged.tournAdjIndexes ?? gameState?.tournAdjIndexes ?? [];
    const rndNum  = merged.tournRoundNumber ?? gameState?.tournRoundNumber ?? merged._hubTournRound ?? gameState?._hubTournRound ?? null;
    const showTemp = !!rndNum && rndNum > 1;
    const COLS = showTemp ? '1fr 3rem 3rem 3.4rem' : '1fr 3.4rem 3.8rem';
    const head = `<div class="hcp-row hcp-head" style="grid-template-columns:${COLS};">
      <span>Player</span><span>Index</span>${showTemp ? '<span>Temp</span>' : ''}<span>Playing</span></div>`;
    const fmt1 = v => v != null && !isNaN(Number(v)) ? Number(v).toFixed(1) : '–';

    const rows = head + names.map((name, i) => {
      const idx    = fmt1(pIdxs[i] ?? hidxs[i]);
      const temp   = fmt1(aIdxs[i] ?? pIdxs[i] ?? hidxs[i]);
      const crsHcp = phcps[i] != null ? phcps[i] : '–';
      return `<div class="hcp-row" style="grid-template-columns:${COLS};">
        <b>${_esc(name)}</b><span>${idx}</span>${showTemp ? `<span>${temp}</span>` : ''}<strong>${crsHcp}</strong></div>`;
    }).join('');

    playersEl.innerHTML = names.length
      ? `<div class="section-label">Handicaps${rndNum ? ` · Round ${rndNum}` : ''}</div><div class="card card-flush">${rows}</div>` : '';
  }

  // Wire push-scores button on end-round screen
  const pushEndBtn = document.getElementById('btn-push-scores-end');
  const code = (() => {
    try {
      if (gameState?.gameCode) return gameState.gameCode;
      const stored = localStorage.getItem('lb-game-code');
      if (stored) return stored;
      // Tournament fallback — code lives in tournament state even after round save
      const ts = _tournState();
      if (ts.active && ts.code && ts.code !== '__error__') return ts.code;
      return null;
    } catch { return null; }
  })();
  if (pushEndBtn) {
    pushEndBtn.onclick = () => pushScoresToCloud(pushEndBtn);
    pushEndBtn.style.display = code ? '' : 'none';
  }
  // Wire edit-scorecard button
  const editScEnd = document.getElementById('btn-edit-sc-end');
  if (editScEnd && !editScEnd._wired) {
    editScEnd._wired = true;
    editScEnd.addEventListener('click', () => {
      renderScorecardOverlay();
      document.getElementById('scorecard-overlay')?.classList.add('open');
    });
  }

  document.getElementById('er-scorecard').innerHTML = buildEndRoundScorecard(merged);

  const shareBtn = document.getElementById('er-share-btn');
  if (shareBtn) {
    shareBtn.onclick = () => shareScorecardImage(merged, `${merged.courseName ?? 'Golf'} · ${fmtLabel(merged.format)}`);
  }
}

document.getElementById('btn-back-to-game')?.addEventListener('click', () => {
  // Every hole played: go back to the last one, ready to edit
  gameState.hole = Math.min(gameState.log?.length ?? 0, (gameState.numHoles ?? 18) - 1);
  showScreen('screen-game'); renderGameTopBar(); renderScoreHeader(); renderHolePanel();
});

// ================================================================
// GROUP RESULT EXPORT / COMBINE
// ================================================================

function buildGroupExportCode(state) {
  // Strip to essentials needed for leaderboard rendering
  const { allGroupStates: _, ...s } = state;
  const payload = {
    v: 1,
    format:           s.format,
    courseName:       s.courseName    ?? '',
    teeName:          s.teeName       ?? '',
    names:            s.names         ?? [],
    playingHandicaps: s.playingHandicaps ?? [],
    matchHandicaps:   s.matchHandicaps   ?? [],
    totals:           s.totals           ?? [],
    par:              s.par              ?? [],
    si:               s.si               ?? [],
    holeOffset:       s.holeOffset       ?? 0,
    numHoles:         s.numHoles         ?? 18,
    groupNumber:      s.groupNumber      ?? 1,
    log: (s.log ?? []).map(e => ({
      grosses:  e.grosses  ?? [],
      extras:   e.extras   ?? [],
      holePts:  e.holePts  ?? [],
      result:   e.result   ?? null,
    })),
  };
  const json   = JSON.stringify(payload);
  const b64url = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return b64url;
}

function decodeGroupExportCode(raw) {
  try {
    const trimmed = (raw || '').trim();
    const b64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const pad  = (4 - (b64.length % 4)) % 4;
    const obj  = JSON.parse(atob(b64 + '='.repeat(pad)));
    if (obj.v !== 1 || !obj.format || !obj.names?.length) return null;
    return obj;
  } catch { return null; }
}

// Export button on end-round screen
document.getElementById('btn-export-group-result')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-export-group-result');
  try {
    const code = buildGroupExportCode(gameState);
    await navigator.clipboard.writeText(code);
    btn.textContent = 'Code copied! Paste it on the organiser\'s device.';
    setTimeout(() => { btn.textContent = 'Export group result'; }, 3000);
  } catch {
    const code = buildGroupExportCode(gameState);
    _showCopy('Copy this result code', code);
  }
});

// Combine results modal
// openCombineModal(organiserState, roundId, rounds) pre-loads the organiser's group
// and lets them paste in other groups' export codes.
let _combineRoundId  = null;
let _combineRounds   = null;
const _combineGroups = []; // mutable list of decoded group states

function _combineRenderGroups() {
  const listEl  = document.getElementById('combine-groups-list');
  const showBtn = document.getElementById('btn-combine-show');
  if (!listEl) return;
  if (!_combineGroups.length) {
    listEl.innerHTML = '<p style="font-size:0.8rem;opacity:0.5;margin:0;">No groups added yet.</p>';
    if (showBtn) showBtn.style.display = 'none';
    return;
  }
  listEl.innerHTML = _combineGroups.map((g, i) => {
    const isOrganiser = i === 0; // first entry is always the organiser's own group
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;
                  padding:0.5rem 0.6rem;border-radius:8px;background:rgba(255,255,255,0.06);
                  margin-bottom:0.35rem;font-size:0.85rem;">
        <span>${isOrganiser ? '📱 ' : ''}Group ${g.groupNumber} — ${(g.names ?? []).join(', ')}</span>
        ${isOrganiser ? '' : `<button onclick="_combineRemoveGroup(${i})"
          style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:1rem;padding:0 0.25rem;">✕</button>`}
      </div>`;
  }).join('');
  if (showBtn) showBtn.style.display = _combineGroups.length > 1 ? 'block' : 'none';
}

window._combineRemoveGroup = (i) => {
  _combineGroups.splice(i, 1);
  _combineRenderGroups();
  document.getElementById('combine-leaderboard').innerHTML = '';
};

function _combineAddCode(raw) {
  const group = decodeGroupExportCode(raw);
  if (!group) { _tell('Could not read that code. Please copy it again from the other device.'); return; }
  const idx = _combineGroups.findIndex(g => g.groupNumber === group.groupNumber);
  if (idx >= 0) _combineGroups[idx] = group; else _combineGroups.push(group);
  _combineGroups.sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0));
  const inp = document.getElementById('combine-paste-input');
  if (inp) inp.value = '';
  document.getElementById('combine-leaderboard').innerHTML = '';
  _combineRenderGroups();
}

function openCombineModal(organiserState, roundId, rounds) {
  // Reset
  _combineGroups.length = 0;
  _combineRoundId = roundId;
  _combineRounds  = rounds;
  document.getElementById('combine-leaderboard').innerHTML = '';

  // Pre-load organiser's own group(s)
  const ownGroups = organiserState.allGroupStates?.length > 1
    ? organiserState.allGroupStates
    : [{ ...organiserState, groupNumber: organiserState.groupNumber ?? 1 }];
  ownGroups.forEach(g => _combineGroups.push({ ...g, groupNumber: g.groupNumber ?? 1 }));
  _combineGroups.sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0));

  _combineRenderGroups();
  document.getElementById('modal-combine-results')?.classList.add('open');
}

document.getElementById('btn-combine-add')?.addEventListener('click', () => {
  _combineAddCode(document.getElementById('combine-paste-input')?.value);
});
document.getElementById('combine-paste-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') _combineAddCode(e.target.value);
});

document.getElementById('btn-combine-show')?.addEventListener('click', async () => {
  const lbEl = document.getElementById('combine-leaderboard');
  if (!lbEl || _combineGroups.length < 2) return;

  // Ensure each group has totals — recompute from log if missing or all-zero
  const groupsWithTotals = _combineGroups.map(g => {
    const hasTotals = g.totals?.some(t => t != null && t !== 0);
    if (hasTotals) return g;
    // Recompute: sum holePts per player across all holes
    const n = (g.names ?? []).length;
    const totals = new Array(n).fill(0);
    (g.log ?? []).forEach(entry => {
      for (let pi = 0; pi < n; pi++) {
        const pts = entry.holePts?.[pi];
        if (pts != null) totals[pi] += pts;
      }
    });
    return { ...g, totals };
  });

  const merged  = mergeGroupStates(groupsWithTotals);
  const summary = getResultSummary(merged);
  const fmt     = merged.format;
  const scoreLabel = fmt === 'stroke' ? 'Net' : 'Pts';

  let html = `<div style="font-size:0.65rem;letter-spacing:0.12em;text-transform:uppercase;
                           color:var(--muted);font-weight:700;margin-bottom:0.75rem;">
                Combined — ${merged.courseName}
              </div>`;

  if (summary.scores?.length) {
    html += summary.scores.map((s, rank) => {
      const medals = ['🥇','🥈','🥉'];
      return `<div style="display:flex;align-items:center;justify-content:space-between;
                          padding:0.6rem 0.75rem;border-radius:10px;margin-bottom:0.35rem;
                          background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.08);">
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <span style="font-size:1.1rem;">${medals[rank] ?? `${rank+1}.`}</span>
          <span style="font-weight:700;">${s.nm}</span>
        </div>
        <span style="font-weight:800;color:var(--accent,#067a45);">${s.score} ${scoreLabel}</span>
      </div>`;
    }).join('');
  } else if (summary.winner) {
    html += `<div style="text-align:center;font-weight:800;color:var(--gold);font-size:1.1rem;padding:0.75rem 0;">
               ${summary.winner}
             </div>`;
  }

  // Save + Share buttons
  html += `
    <button id="btn-save-combined"
      style="width:100%;margin-top:0.75rem;padding:0.65rem;background:var(--accent,#067a45);
             color:#fff;border:none;border-radius:10px;font-family:var(--font-ui);
             font-size:0.9rem;font-weight:800;cursor:pointer;">
      💾 Save combined result
    </button>
    <button id="btn-share-combined"
      style="width:100%;margin-top:0.4rem;padding:0.65rem;background:var(--green,#48bb78);
             color:#fff;border:none;border-radius:10px;font-family:var(--font-ui);
             font-size:0.9rem;font-weight:800;cursor:pointer;">
      Share combined result
    </button>`;

  lbEl.innerHTML = html;

  // Save: write allGroupStates back to the round in IndexedDB
  document.getElementById('btn-save-combined')?.addEventListener('click', async () => {
    const saveBtn = document.getElementById('btn-save-combined');
    saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
    try {
      const round = _combineRounds?.find(x => x.id === _combineRoundId);
      if (!round) throw new Error('Round not found');
      let state = round.game_state;
      if (typeof state === 'string') state = JSON.parse(state);
      // Embed combined groups into state
      const updatedState = {
        ...state,
        allGroupStates: _combineGroups.map(g => { const {allGroupStates:_, ...s} = g; return s; }),
        combinedGroups: _combineGroups.length,
      };
      await idbSave(_combineRoundId, updatedState, false);
      // Update in-memory rounds list so history refreshes correctly
      round.game_state = updatedState;
      saveBtn.textContent = 'Saved!';
      setTimeout(() => { saveBtn.disabled = false; saveBtn.textContent = '💾 Save combined result'; }, 2000);
    } catch (err) {
      saveBtn.disabled = false;
      _tell('Could not save: ' + err.message);
    }
  });

  // Share as text
  document.getElementById('btn-share-combined')?.addEventListener('click', async () => {
    const text = summary.scores
      ? summary.scores.map((s, i) => `${i+1}. ${s.nm} — ${s.score} ${scoreLabel}`).join('\n')
      : summary.winner ?? 'Result';
    const shareText = `${fmtLabel(fmt)} · ${merged.courseName}\n\n${text}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Combined Leaderboard', text: shareText }); } catch {}
    } else {
      await navigator.clipboard.writeText(shareText);
      document.getElementById('btn-share-combined').textContent = 'Copied!';
    }
  });
});

document.getElementById('btn-modal-combine-close')?.addEventListener('click', () => {
  document.getElementById('modal-combine-results')?.classList.remove('open');
});
document.getElementById('modal-combine-results')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

document.getElementById('btn-confirm-end')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-confirm-end');

  if (gameState?.format === 'rowan' && rowanPlayoff(gameState).pending != null) {
    setupFlow.sheet({
      title: 'The play-off has no scores', text: 'Enter the scores, or finish as a draw.',
      buttons: [{ label: 'Enter play-off scores', main: true, run: () => _askPlayoffScores() }, { label: 'Finish as a draw', run: async () => { await _finishDrawn(); btn.click(); } }],
    });
    return;
  }

  // Stage 3: If there is a pending save failure, warn before completing.
  // The golfer may have unconfirmed scores not yet safely stored.
  const statusEl = document.getElementById('game-save-status');
  if (statusEl && statusEl.dataset.state === 'error') {
    const proceed = await _ask('The last save failed',
      'Some scores may not be safely stored. Finishing now may lose the most recent hole.',
      'Finish anyway', { danger: true, no: 'Go back and try again' });
    if (!proceed) return;
  }

  btn.disabled = true; btn.textContent = 'Saving…';
  // Stop the background sync loop immediately so its in-flight IDB transaction
  // doesn't compete with roundComplete's write and cause a hang on iOS.
  // Safety: re-enable button after 20s so the user is never permanently stuck
  const saveTimeout = setTimeout(() => {
    btn.disabled = false; btn.textContent = '✓ Save & Finish';
    _tell('Save is taking longer than expected — please check your connection and try again.');
  }, 20000);
  try {
    try { stopSyncLoop(); } catch (e) { console.warn('[save] stopSyncLoop failed', e); }
    if (!roundId) throw new Error('No active round ID — cannot save.');
    const tourn = gameState.tourn ?? null;
    if (tourn) gameState = toCardOrder(gameState);   // from here on it reads like any other card
    // Build allGroupStates with clean individual group states
    const rawGroups = gameState.allGroupStates?.length > 1
      ? gameState.allGroupStates.map(s => {
          const { allGroupStates: _, ...stripped } = s;
          // Replace current group's slot with live gameState (has latest scores)
          if (stripped.groupNumber === gameState.groupNumber) {
            const { allGroupStates: __, ...liveStripped } = gameState;
            return liveStripped;
          }
          return stripped;
        })
      : null;

    // Build merged state for top-level (so history shows all players)
    const allStates = rawGroups ?? [gameState];
    const merged = mergeGroupStates(allStates);
    if (rawGroups) merged.allGroupStates = rawGroups;

    // Save with a timeout + one retry so a stale iOS IndexedDB connection can't hang the button
    const _withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('save timed out')), ms))]);
    try {
      btn.textContent = 'Saving round…';
      await _withTimeout(roundComplete(roundId, merged), 6000);
    } catch (firstErr) {
      console.warn('[save] first attempt failed, retrying:', firstErr);
      await _withTimeout(roundComplete(roundId, merged), 6000);
    }
    idbClear(roundId).catch(() => {});
    realtimeUnsubscribe(realtimeCh); realtimeCh = null;
    // Stage 1: clear lb-active-round now the round is durably completed
    try { localStorage.removeItem('lb-active-round'); } catch {}
    try { localStorage.removeItem('lb-game-state-cache'); } catch {}
    roundId = null;
    if (tourn) {
      btn.textContent = 'Sending scores…';
      await tourneyFlow.send(gameState);
    }
    // Capture hub tournament context before clearing gameState
    const _hubCode  = gameState?._hubTournamentCode ?? setup?._hubTournamentCode ?? null;
    const _hubRound = gameState?._hubTournRound     ?? setup?._hubTournRound     ?? 1;
    console.log('[hub-end] _hubCode=', _hubCode, '_hubRound=', _hubRound,
      'gs._hubTournamentCode=', gameState?._hubTournamentCode,
      'setup._hubTournamentCode=', setup?._hubTournamentCode,
      'lb-game-code=', localStorage.getItem('lb-game-code'));
    // Auto-push scores for hub tournaments while gameState is still live.
    // Fire-and-forget — don't await; score push must not block the save flow.
    if (_hubCode) {
      const silentBtn = { textContent: '', style: {}, disabled: false };
      btn.textContent = 'Sending scores…';
      // Wait (up to 8s) for the push so the organiser's finalise on the leaderboard
      // sees this group's scores and can apply the handicap adjustments.
      await Promise.race([
        pushScoresToCloud(silentBtn)
          .then(() => console.log('[hub-end] pushScoresToCloud completed'))
          .catch(e  => console.error('[hub-end] pushScoresToCloud failed:', e)),
        new Promise(res => setTimeout(res, 8000)),
      ]);
    } else {
      console.warn('[hub-end] no _hubCode — will go to home instead of leaderboard');
    }
    const wasTournament = !!gameState.tournamentId;
    const tournId = gameState.tournamentId;
    gameState = null;
    // Clear game code so a new game never pushes scores to this completed game
    try { localStorage.removeItem('lb-game-code'); } catch {}
    // Clear the safety timeout BEFORE navigating away — showHome() can trigger
    // screen transitions that re-render DOM, and clearing afterwards risks the
    // timeout firing mid-navigation and showing a spurious alert.
    clearTimeout(saveTimeout);
    btn.textContent = 'Opening leaderboard…';
    if (tourn) {
      tourneyFlow.open(tourn.code).catch(e => console.warn('[tournament] open', e));
      await tourneyFlow.tell(tourn);
      backupSoon();
    } else if (_hubCode) {
      // Hub tournament: go to tournament leaderboard instead of home
      try {
        showTournamentHubLeaderboard(_hubCode, _hubRound).catch(e => console.error('[hub-end] leaderboard failed:', e));
      } catch (navErr) { console.error('[hub-end] nav failed:', navErr); }
      // Failsafe: if the end screen is somehow still showing, force the leaderboard screen
      setTimeout(() => {
        if (document.getElementById('screen-end-round')?.classList.contains('active')) {
          console.warn('[hub-end] still on end screen — forcing leaderboard');
          btn.disabled = false; btn.textContent = '✓ Save & Finish';
          try { showTournamentHubLeaderboard(_hubCode, _hubRound); } catch { showHome(); }
        }
      }, 2500);
    } else {
      await showHome();
      // Back up to Leaderboard cloud automatically after every completed round
      backupSoon();
    }
  } catch (err) {
    clearTimeout(saveTimeout);
    console.error('[save] failed:', err);
    _tell('Could not save round: ' + (err?.message ?? err));
    btn.disabled = false; btn.textContent = '✓ Save & Finish';
  }
});

// ================================================================
// SCORECARD TABLE BUILDER
// ================================================================
// ----------------------------------------------------------------
// TEAM SCORECARD — groups players by team, shows team pts per hole
// Used for Best 2 of 3/4 formats
// ----------------------------------------------------------------
function buildTeamScorecard(state, { isFull18, log, par, si, holeOffset, numHoles }) {
  const names = state.names, short = shortNames(names);

  // Per player data
  const playerData = names.map((name, pi) => {
    const grosses = log.map(e => e.grosses?.[pi] ?? null);
    const nets    = log.map((e, hi) => {
      const g = e.grosses?.[pi];
      if (g == null) return null;
      let extra = e.extras?.[pi];
      if (extra == null) {
        const hcp    = state.playingHandicaps?.[pi] ?? 0;
        const holeSI = state.si?.[hi] ?? 18;
        extra = hcp >= holeSI ? 1 : 0;
        if (hcp >= holeSI + 18) extra = 2;
      }
      return g - extra;
    });
    const pts = log.map(e => e.holePts?.[pi] ?? null);
    return { pi, name, grosses, nets, pts };
  });

  // Team points per hole (best 2 combined)
  const teamPtsPerHole = log.map(e => e.holeB2 ?? null);
  const teamTotal      = state.groupTotal ?? 0;
  const front9Team     = teamPtsPerHole.slice(0, 9).reduce((s, v) => s + (v ?? 0), 0);
  const back9Team      = teamPtsPerHole.slice(9).reduce((s, v)  => s + (v ?? 0), 0);

  const front9Par = par.slice(0, 9).reduce((s, v) => s + v, 0);
  const back9Par  = par.slice(9).reduce((s, v)   => s + v, 0);
  const totalPar  = par.reduce((s, v) => s + v, 0);

  // Build one section
  function buildTeamSection(holeStart, holeEnd, label) {
    const holes      = Array.from({ length: holeEnd - holeStart }, (_, i) => holeStart + i);
    const sectionPar = holes.reduce((s, i) => s + (par[i] ?? 0), 0);

    let t = `<table style="border-collapse:collapse;width:100%;font-size:0.75rem;">`;

    // Header row
    t += `<thead><tr>
      <td style="padding:0.35rem 0.5rem;font-size:0.68rem;color:var(--muted);font-weight:600;min-width:100px;">${label}</td>`;
    holes.forEach(i => {
      t += `<td style="text-align:center;padding:0.3rem 0.2rem;color:var(--muted);font-weight:700;font-size:0.68rem;min-width:26px;">${holeNo(state, i)}</td>`;
    });
    t += `<td style="text-align:center;padding:0.3rem 0.4rem;color:var(--muted);font-weight:700;font-size:0.68rem;background:var(--surface);">Tot</td>
    </tr>`;

    // Par row
    t += `<tr style="border-bottom:1px solid var(--border);">
      <td style="padding:0.25rem 0.5rem;font-size:0.68rem;color:var(--muted);">Par</td>`;
    holes.forEach(i => {
      t += `<td style="text-align:center;padding:0.25rem 0.2rem;color:var(--muted);font-size:0.72rem;">${par[i] ?? ''}</td>`;
    });
    t += `<td style="text-align:center;padding:0.25rem 0.4rem;color:var(--muted);font-weight:600;background:var(--surface);">${sectionPar}</td>
    </tr></thead><tbody>`;

    // Team total row
    const sectionTeam = holes.reduce((s, i) => s + (teamPtsPerHole[i] ?? 0), 0);
    t += `<tr style="background:rgba(6,122,69,0.08);border-top:2px solid var(--gold);">
      <td style="padding:0.4rem 0.5rem;font-weight:700;color:var(--gold);font-size:0.78rem;">TEAM</td>`;
    holes.forEach(i => {
      const v = teamPtsPerHole[i];
      t += `<td style="text-align:center;padding:0.35rem 0.2rem;font-weight:700;color:var(--gold);font-size:0.82rem;">${v ?? ''}</td>`;
    });
    t += `<td style="text-align:center;padding:0.35rem 0.4rem;font-weight:700;color:var(--gold);font-size:0.88rem;background:var(--surface);">${sectionTeam || ''}</td>
    </tr>`;

    // Player rows
    const teamBgs = ['rgba(144,196,255,0.07)', 'rgba(144,255,144,0.07)', 'rgba(255,200,100,0.07)', 'rgba(200,144,255,0.07)'];
    playerData.forEach((p, idx) => {
      const bg = teamBgs[idx % teamBgs.length];

      // Shots row
      t += `<tr style="background:${bg};border-top:1px solid var(--border);">
        <td style="padding:0.3rem 0.5rem 0.1rem 0.5rem;font-weight:600;color:${pHex(p.pi)};font-size:0.78rem;white-space:nowrap;">
          ${_esc(short[p.pi])}
        </td>`;
      holes.forEach(i => {
        const g = p.grosses[i] ?? null;
        const pv = par[i] ?? 0;
        const d  = g != null ? g - pv : null;
        const col = d == null ? '' : d < 0 ? 'var(--green)' : d > 1 ? 'var(--red)' : '';
        t += `<td style="text-align:center;padding:0.3rem 0.2rem;font-size:0.78rem;color:${col};font-weight:600;">${g ?? ''}</td>`;
      });
      const sectionGross = holes.reduce((s, i) => s + (p.grosses[i] ?? 0), 0);
      t += `<td style="text-align:center;padding:0.3rem 0.4rem;font-weight:700;background:var(--surface);font-size:0.75rem;">${sectionGross || ''}</td>
      </tr>`;

      // Points row
      t += `<tr style="background:${bg};">
        <td style="padding:0.1rem 0.5rem 0.3rem 1rem;font-size:0.62rem;color:var(--muted);">pts</td>`;
      holes.forEach(i => {
        const counted = state.format === 'best2' && log[i] ? best2Counting(log[i].holePts) : log[i]?.counted ?? [];
        const isCountedPlayer = counted.includes(p.pi);
        const v = p.pts[i];
        t += `<td style="text-align:center;padding:0.1rem 0.2rem;font-size:0.72rem;
          color:${isCountedPlayer ? 'var(--gold)' : 'var(--muted)'};
          font-weight:${isCountedPlayer ? '700' : '400'};">${v ?? ''}</td>`;
      });
      const sectionPts = holes.reduce((s, i) => s + (p.pts[i] ?? 0), 0);
      t += `<td style="text-align:center;padding:0.1rem 0.4rem;font-size:0.72rem;color:var(--gold);font-weight:600;background:var(--surface);">${sectionPts || ''}</td>
      </tr>`;
    });

    t += '</tbody></table>';
    return t;
  }

  // Build summary
  function buildTeamSummary() {
    let t = `<table style="border-collapse:collapse;width:100%;font-size:0.82rem;margin-top:0.5rem;">
      <thead><tr>
        <td style="padding:0.4rem 0.5rem;font-size:0.7rem;color:var(--muted);font-weight:600;">Summary</td>
        ${isFull18 ? '<td style="text-align:center;color:var(--muted);font-size:0.7rem;padding:0.35rem 0.3rem;">Out</td><td style="text-align:center;color:var(--muted);font-size:0.7rem;padding:0.35rem 0.3rem;">In</td>' : ''}
        <td style="text-align:center;color:var(--gold);font-size:0.7rem;font-weight:700;padding:0.35rem 0.5rem;">Total</td>
      </tr></thead><tbody>`;

    // Team total row
    t += `<tr style="background:rgba(6,122,69,0.08);border-top:2px solid var(--gold);">
      <td style="padding:0.45rem 0.5rem;font-weight:700;color:var(--gold);">TEAM</td>
      ${isFull18 ? `<td style="text-align:center;font-weight:600;padding:0.4rem 0.3rem;">${front9Team}</td><td style="text-align:center;font-weight:600;padding:0.4rem 0.3rem;">${back9Team}</td>` : ''}
      <td style="text-align:center;font-weight:700;color:var(--gold);font-size:1rem;padding:0.4rem 0.5rem;">${teamTotal}</td>
    </tr>`;

    // Individual players
    playerData.forEach(p => {
      const ptsTotal = p.pts.reduce((s, v) => s + (v ?? 0), 0);
      const f9pts    = p.pts.slice(0, 9).reduce((s, v) => s + (v ?? 0), 0);
      const b9pts    = p.pts.slice(9).reduce((s, v) => s + (v ?? 0), 0);
      t += `<tr style="border-top:1px solid var(--border);">
        <td style="padding:0.4rem 0.5rem;font-weight:600;color:${pHex(p.pi)};font-size:0.78rem;">${_esc(short[p.pi])}</td>
        ${isFull18 ? `<td style="text-align:center;color:var(--muted);padding:0.35rem 0.3rem;">${f9pts || ''}</td><td style="text-align:center;color:var(--muted);padding:0.35rem 0.3rem;">${b9pts || ''}</td>` : ''}
        <td style="text-align:center;color:var(--muted);padding:0.35rem 0.5rem;">${ptsTotal || ''}</td>
      </tr>`;
    });

    t += '</tbody></table>';
    return t;
  }

  const sections = isFull18
    ? [
        { id: 'sc-f9',  label: 'Front 9', html: buildTeamSection(0, 9,  'Front 9') },
        { id: 'sc-b9',  label: 'Back 9',  html: buildTeamSection(9, 18, 'Back 9')  },
        { id: 'sc-tot', label: 'Total',   html: buildTeamSummary() },
      ]
    : [
        { id: 'sc-all', label: '9 Holes', html: buildTeamSection(0, numHoles, '9 Holes') },
        { id: 'sc-tot', label: 'Total',   html: buildTeamSummary() },
      ];

  const tabs = sections.map((s, i) =>
    `<button class="sc-tab-btn ${i === 0 ? 'active' : ''}" data-target="${s.id}"
      style="flex:1;padding:0.6rem 0.4rem;font-size:0.82rem;font-weight:600;
             background:${i === 0 ? 'var(--surface)' : 'transparent'};
             border:none;border-bottom:2px solid ${i === 0 ? 'var(--gold)' : 'transparent'};
             color:${i === 0 ? 'var(--gold)' : 'var(--muted)'};cursor:pointer;">
      ${s.label}
    </button>`
  ).join('');

  const panels = sections.map((s, i) =>
    `<div id="${s.id}" class="sc-panel" style="display:${i === 0 ? 'block' : 'none'};
      overflow-x:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y pinch-zoom;">
      ${s.html}
    </div>`
  ).join('');

  return `
    <div style="position:sticky;top:0;z-index:10;background:var(--bg);
                display:flex;border-bottom:1px solid var(--border);margin-bottom:0.5rem;">
      ${tabs}
    </div>
    ${panels}`;
}

// ----------------------------------------------------------------
// STANDARD SCORECARD — players as rows, holes as columns
// ----------------------------------------------------------------
// Merge multiple group states into one combined state for full-round scorecard display
function mergeGroupStates(states, currentState) {
  if (!states?.length) return currentState ?? null;
  let merged = states;
  if (currentState?.groupNumber) {
    merged = states.map(s =>
      s.groupNumber === currentState.groupNumber ? { ...currentState, allGroupStates: undefined } : s
    );
  }
  if (merged.length === 1) {
    const { allGroupStates: _, ...stripped } = merged[0];
    return stripped;
  }
  const sorted = [...merged].sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0));
  const base = sorted[0];
  return {
    ...base,
    names:           sorted.flatMap(s => s.names ?? []),
    playingHandicaps:sorted.flatMap(s => s.playingHandicaps ?? []),
    playerIndexes:   sorted.flatMap(s => s.playerIndexes ?? (s.names ?? []).map(() => null)),
    tournAdjIndexes: sorted.flatMap(s => s.tournAdjIndexes ?? (s.names ?? []).map(() => null)),
    matchHandicaps:  sorted.flatMap(s => s.matchHandicaps ?? []),
    totals:          sorted.flatMap(s => s.totals ?? []),
    log: base.log?.map((_, hi) => {
      const merged = { grosses: [], extras: [], holePts: [], pars: [] };
      sorted.forEach(s => {
        const entry = s.log?.[hi] ?? {};
        const n = (s.names ?? []).length;
        for (let pi = 0; pi < n; pi++) {
          merged.grosses.push(entry.grosses?.[pi] ?? null);
          merged.extras.push(entry.extras?.[pi] ?? null);
          merged.holePts.push(entry.holePts?.[pi] ?? null);
        }
      });
      return { ...base.log[hi], ...merged };
    }) ?? [],
  };
}

function buildLandscapeScorecard(state, opts = {}) {
  state = toCardOrder(state);
  const fmt        = state.format;
  // One ball per pair: a row for each pair, not each player
  const onePair    = _isPairScored(state) && state.names.length === 4;
  const names      = onePair ? [_sideName(state, 0), _sideName(state, 1)] : state.names, short = onePair ? names : shortNames(names);
  const log        = state.log ?? [];
  const par        = state.par ?? [];
  const si         = state.si  ?? [];
  const holeOffset = state.holeOffset ?? 0;
  const numHoles   = state.numHoles ?? 18;
  const isFull18   = numHoles === 18;

  const isStableford = fmt === 'stableford';
  const isStroke     = fmt === 'stroke';
  const isBest2      = isBestTwoTeam(state);
  const ranked       = isStroke || isStableford; // other games are not won on a player's gross total
  const showPts      = isStableford || isBest2;

  // For Best2 — use team layout
  if (isBest2) return buildTeamScorecard(state, { isFull18, log, par, si, holeOffset, numHoles });

  // Build per-player data
  const playerRows = names.map((name, pi) => {
    const grosses = log.map(e => e.grosses?.[pi] ?? null);
    const nets    = log.map((e, hi) => {
      const g = e.grosses?.[pi];
      if (g == null) return null;
      // Use stored extras if available, otherwise calculate from playing handicap + SI
      let extra = e.extras?.[pi];
      if (extra == null) {
        // Fallback: calculate strokes received using playing handicap and hole SI
        const hcp = state.playingHandicaps?.[pi] ?? 0;
        const holeSI = state.si?.[hi] ?? 18;
        extra = hcp >= holeSI ? 1 : 0;
        if (hcp >= holeSI + 18) extra = 2; // double shots
      }
      return g - extra;
    });
    const pts = log.map(e => e.holePts?.[pi] ?? null);

    const grossTotal  = grosses.reduce((s, v) => s + (v ?? 0), 0);
    const netTotal    = nets.reduce((s, v) => s + (v ?? 0), 0);
    const ptsTotal    = isStableford ? (state.totals?.[pi] ?? 0) : null;
    const front9Gross = grosses.slice(0, 9).reduce((s, v) => s + (v ?? 0), 0);
    const back9Gross  = grosses.slice(9).reduce((s, v)   => s + (v ?? 0), 0);
    const front9Net   = nets.slice(0, 9).reduce((s, v)   => s + (v ?? 0), 0);
    const back9Net    = nets.slice(9).reduce((s, v)      => s + (v ?? 0), 0);
    const front9Pts   = isStableford ? pts.slice(0, 9).reduce((s, v) => s + (v ?? 0), 0) : null;
    const back9Pts    = isStableford ? pts.slice(9).reduce((s, v)   => s + (v ?? 0), 0) : null;

    return {
      pi, name, grosses, nets, pts,
      grossTotal, netTotal, ptsTotal,
      front9Gross, back9Gross, front9Net, back9Net, front9Pts, back9Pts,
      score: isStroke ? netTotal : (isStableford ? ptsTotal : grossTotal),
    };
  });

  const sorted = !ranked ? playerRows : [...playerRows].sort((a, b) =>
    isStroke ? a.netTotal - b.netTotal : b.score - a.score
  );

  // Level players share a place, as they do in the result above the card
  const place = row => sorted.filter(o => (isStroke ? o.score < row.score : o.score > row.score)).length + 1;

  // Build one table per section (F9, B9, Total)
  function buildSection(holeStart, holeEnd, label) {
    const holes = Array.from({ length: holeEnd - holeStart }, (_, i) => holeStart + i);
    const sectionPar = holes.reduce((s, i) => s + (par[i] ?? 0), 0);

    let t = `<table style="border-collapse:collapse;width:100%;font-size:0.82rem;">`;

    // Hole numbers header
    t += `<thead><tr>
      <td style="padding:0.4rem 0.5rem;font-size:0.7rem;color:var(--muted);min-width:58px;font-weight:600;">${label}</td>`;
    holes.forEach(i => {
      t += `<td style="text-align:center;padding:0.35rem 0.2rem;font-weight:700;color:var(--muted);font-size:0.7rem;min-width:24px;">${holeNo(state, i)}</td>`;
    });
    t += `<td style="text-align:center;padding:0.35rem 0.35rem;font-weight:700;color:var(--muted);font-size:0.7rem;background:var(--surface);">Tot</td>`;
    t += '</tr>';

    // Par row
    t += `<tr style="border-bottom:1px solid var(--border);">
      <td style="padding:0.3rem 0.5rem;font-size:0.7rem;color:var(--muted);">Par</td>`;
    holes.forEach(i => {
      t += `<td style="text-align:center;padding:0.3rem 0.2rem;color:var(--muted);font-size:0.78rem;">${par[i] ?? ''}</td>`;
    });
    t += `<td style="text-align:center;padding:0.3rem 0.5rem;color:var(--muted);font-weight:600;background:var(--surface);">${sectionPar}</td>`;
    t += '</tr></thead><tbody>';

    // Player rows
    sorted.forEach(row => {
      const isLead = ranked && place(row) === 1 && log.length > 0;
      const bg = isLead ? 'rgba(6,122,69,0.07)' : '';
      const nameCol = _sideHex(state, row.pi, sorted.length);

      // Gross row
      t += `<tr style="background:${bg};border-top:1px solid var(--border);">
        <td style="padding:0.45rem 0.5rem;font-weight:700;color:${nameCol};font-size:0.82rem;white-space:nowrap;">
          ${ranked ? `${place(row)}. ` : ''}${_esc(short[row.pi])}
        </td>`;
      holes.forEach(i => {
        const g = row.grosses[i] ?? null;
        const p = par[i] ?? 0;
        const d = g != null ? g - p : null;
        const col = d == null ? '' : d < 0 ? 'var(--green)' : d > 1 ? 'var(--red)' : '';
        t += `<td style="text-align:center;padding:0.4rem 0.2rem;font-weight:600;color:${col};font-size:0.88rem;">${g ?? (onePair && log[i]?.conceded === row.pi ? 'C' : '')}</td>`;
      });
      // Section subtotal (gross)
      const sectionGross = holes.reduce((s, i) => s + (row.grosses[i] ?? 0), 0);
      t += `<td style="text-align:center;padding:0.4rem 0.5rem;font-weight:700;color:${nameCol};background:var(--surface);">${sectionGross || ''}</td>`;
      t += '</tr>';

      // Net row
      const hasNets = holes.some(i => row.nets[i] != null);
      if (hasNets) {
        t += `<tr style="background:${bg};">
          <td style="padding:0.2rem 0.5rem;font-size:0.65rem;color:var(--muted);padding-left:1.2rem;">net</td>`;
        holes.forEach(i => {
          t += `<td style="text-align:center;padding:0.2rem;font-size:0.72rem;color:var(--muted);">${row.nets[i] ?? ''}</td>`;
        });
        const sectionNet = holes.reduce((s, i) => s + (row.nets[i] ?? 0), 0);
        t += `<td style="text-align:center;padding:0.2rem 0.5rem;font-size:0.72rem;color:var(--green);font-weight:600;background:var(--surface);">${sectionNet || ''}</td>`;
        t += '</tr>';
      }

      // Points row (stableford)
      if (showPts) {
        const hasPts = holes.some(i => row.pts[i] != null);
        if (hasPts) {
          t += `<tr style="background:${bg};">
            <td style="padding:0.2rem 0.5rem;font-size:0.65rem;color:var(--muted);padding-left:1.2rem;">pts</td>`;
          holes.forEach(i => {
            t += `<td style="text-align:center;padding:0.2rem;font-size:0.72rem;color:var(--gold);font-weight:600;">${row.pts[i] ?? ''}</td>`;
          });
          const sectionPts = holes.reduce((s, i) => s + (row.pts[i] ?? 0), 0);
          t += `<td style="text-align:center;padding:0.2rem 0.5rem;font-size:0.72rem;color:var(--gold);font-weight:700;background:var(--surface);">${sectionPts || ''}</td>`;
          t += '</tr>';
        }
      }
    });

    t += '</tbody></table>';
    return t;
  }

  // Build total summary table
  function buildTotals() {
    let t = `<table style="border-collapse:collapse;width:100%;font-size:0.82rem;margin-top:0.5rem;">
      <thead><tr>
        <td style="padding:0.4rem 0.5rem;font-size:0.7rem;color:var(--muted);font-weight:600;min-width:90px;">Summary</td>
        ${isFull18 ? '<td style="text-align:center;padding:0.35rem 0.3rem;color:var(--muted);font-size:0.7rem;">Out</td><td style="text-align:center;padding:0.35rem 0.3rem;color:var(--muted);font-size:0.7rem;">In</td>' : ''}
        <td style="text-align:center;padding:0.35rem 0.5rem;color:var(--gold);font-size:0.7rem;font-weight:700;">Total</td>
        ${isStroke ? '<td style="text-align:center;padding:0.35rem 0.3rem;color:var(--green);font-size:0.7rem;">Net</td>' : ''}
        ${showPts  ? '<td style="text-align:center;padding:0.35rem 0.3rem;color:var(--gold);font-size:0.7rem;">Pts</td>' : ''}
      </tr></thead><tbody>`;

    sorted.forEach(row => {
      const isLead = ranked && place(row) === 1 && log.length > 0;
      const bg = isLead ? 'rgba(6,122,69,0.07)' : '';
      const nameCol = _sideHex(state, row.pi, sorted.length);
      t += `<tr style="background:${bg};border-top:1px solid var(--border);">
        <td style="padding:0.45rem 0.5rem;font-weight:700;color:${nameCol};font-size:0.82rem;">
          ${ranked ? `${place(row)}. ` : ''}${_esc(short[row.pi])}
        </td>
        ${isFull18 ? `<td style="text-align:center;padding:0.4rem 0.3rem;font-weight:600;">${row.front9Gross||''}</td><td style="text-align:center;padding:0.4rem 0.3rem;font-weight:600;">${row.back9Gross||''}</td>` : ''}
        <td style="text-align:center;padding:0.4rem 0.5rem;font-weight:700;color:${nameCol};">${row.grossTotal||''}</td>
        ${isStroke ? `<td style="text-align:center;padding:0.4rem 0.3rem;font-weight:700;color:var(--green);">${row.netTotal||''}</td>` : ''}
        ${showPts  ? `<td style="text-align:center;padding:0.4rem 0.3rem;font-weight:700;color:var(--gold);">${row.ptsTotal??''}</td>` : ''}
      </tr>`;
    });

    // For best2 add a team total row after all players
    if (isBest2) {
      const teamTotal = state.groupTotal ?? 0;
      t += `<tr style="background:rgba(6,122,69,0.1);border-top:2px solid var(--gold);">
        <td style="padding:0.45rem 0.5rem;font-weight:700;color:var(--gold);font-size:0.82rem;" colspan="${isFull18 ? 3 : 1}">TEAM TOTAL</td>
        ${isFull18 ? '<td></td><td></td>' : ''}
        <td style="text-align:center;padding:0.4rem 0.5rem;font-weight:700;color:var(--gold);font-size:1rem;">${teamTotal}</td>
        ${isStroke ? '<td></td>' : ''}
        ${showPts  ? '<td></td>' : ''}
      </tr>`;
    }

    t += '</tbody></table>';
    return t;
  }

  // Paginated sections with tab buttons
  const sections = isFull18
    ? [
        { id: 'sc-f9',  label: 'Front 9', html: buildSection(0, 9,  'Front 9') },
        { id: 'sc-b9',  label: 'Back 9',  html: buildSection(9, 18, 'Back 9')  },
        { id: 'sc-tot', label: 'Total',   html: buildTotals() },
      ]
    : [
        { id: 'sc-all', label: '9 Holes', html: buildSection(0, numHoles, '9 Holes') },
        { id: 'sc-tot', label: 'Total',   html: buildTotals() },
      ];

  const tabs = sections.map((s, i) =>
    `<button class="sc-tab-btn ${i === 0 ? 'active' : ''}" data-target="${s.id}"
      style="flex:1;padding:0.6rem 0.4rem;font-size:0.82rem;font-weight:600;
             background:${i === 0 ? 'var(--surface)' : 'transparent'};
             border:none;border-bottom:2px solid ${i === 0 ? 'var(--gold)' : 'transparent'};
             color:${i === 0 ? 'var(--gold)' : 'var(--muted)'};cursor:pointer;">
      ${s.label}
    </button>`
  ).join('');

  const panels = sections.map((s, i) =>
    `<div id="${s.id}" class="sc-panel" style="display:${i === 0 ? 'block' : 'none'};
      overflow-x:auto;-webkit-overflow-scrolling:touch;
      touch-action:pan-x pan-y pinch-zoom;">
      ${s.html}
    </div>`
  ).join('');

  return `
    <div style="position:sticky;top:0;z-index:10;background:var(--bg);
                display:flex;border-bottom:1px solid var(--border);margin-bottom:0.5rem;">
      ${tabs}
    </div>
    ${panels}`;
}

function buildEndRoundScorecard(state) {
  return buildLandscapeScorecard(state);
}

// ================================================================
// SHARE OPTIONS MODAL
// ================================================================

function showShareOptions({ link = true } = {}) {
  return new Promise(resolve => {
    // Remove any existing
    document.getElementById('_share-options-modal')?.remove();

    const modal = document.createElement('div');
    modal.id = '_share-options-modal';
    modal.style.cssText = `
      position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.55);
      display:flex;align-items:flex-end;justify-content:center;padding:0 0 env(safe-area-inset-bottom,0px);`;

    modal.innerHTML = `
      <div style="background:var(--bg);border-radius:16px 16px 0 0;width:100%;max-width:480px;
                  padding:1.25rem 1.25rem 1.5rem;">
        <div style="font-family:var(--font-ui);font-size:1.1rem;font-weight:800;
                    color:var(--white);margin-bottom:1rem;letter-spacing:0.03em;">Share Scorecard</div>
        <button id="_share-img-btn" style="width:100%;padding:0.85rem;margin-bottom:0.5rem;
          font-family:var(--font-ui);font-size:1rem;font-weight:800;
          background:var(--green);color:#fff;border:none;border-radius:10px;cursor:pointer;">
          Share as Image (WhatsApp, Messages…)
        </button>
        ${link ? `<button id="_share-link-btn" style="width:100%;padding:0.85rem;margin-bottom:0.5rem;
          font-family:var(--font-ui);font-size:1rem;font-weight:800;
          background:var(--surface2);color:var(--white);border:1px solid var(--border);
          border-radius:10px;cursor:pointer;">
          Share as Link
        </button>` : ''}
        <button id="_share-cancel-btn" style="width:100%;padding:0.65rem;
          font-family:var(--font-ui);font-size:0.9rem;font-weight:700;
          background:none;color:var(--muted);border:none;cursor:pointer;">
          Cancel
        </button>
      </div>`;

    document.body.appendChild(modal);

    const cleanup = (val) => { modal.remove(); resolve(val); };
    modal.addEventListener('click', e => { if (e.target === modal) cleanup(null); });
    document.getElementById('_share-img-btn')   .onclick = () => cleanup('image');
    document.getElementById('_share-link-btn')?.addEventListener('click', () => cleanup('link'));
    document.getElementById('_share-cancel-btn').onclick = () => cleanup(null);
  });
}

// ================================================================
// SCORECARD IMAGE EXPORT
// ================================================================

async function shareScorecardImage(state, title) {
  try {
    const canvas = document.createElement('canvas');
    drawScorecardToCanvas(canvas, state, title);

    // Convert to blob
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    const file = new File([blob], 'scorecard.png', { type: 'image/png' });

    // Try native share (iOS/Android) first
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: title ?? 'Scorecard',
        text:  'Golf scorecard from Leaderboard',
      });
      return;
    }

    // Fallback: download the image
    const url = URL.createObjectURL(blob);
    const a   = document.createElement('a');
    a.href     = url;
    a.download = 'scorecard.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);

  } catch (err) {
    if (err.name !== 'AbortError') {
      _tell('Could not share scorecard: ' + (err.message ?? err));
    }
  }
}

function drawScorecardToCanvas(canvas, state, title) {
  state = toCardOrder(state);
  const rows    = buildScorecardRows(state);
  const fmt     = state.format;
  const names   = state.names ?? [];
  const par     = state.par   ?? [];
  const offset  = state.holeOffset ?? 0;
  const isPairs = _isPairScored(state);
  const isMatch = _isMatchFormat(state);
  const isStableford = fmt === 'stableford' || fmt === 'wolf'; // a points column for each player
  const isStroke     = fmt === 'stroke';

  const dispNames = isPairs
    ? [`${names[0]} & ${names[1]}`, `${names[2]??''} & ${names[3]??''}`]
    : names;
  const short = isPairs ? [_sideName(state, 0), _sideName(state, 1)] : shortNames(names);

  // ── Layout constants ────────────────────────────────────────────
  const SCALE  = 2;   // retina
  const PAD    = 28;
  const ROW_H  = 36;
  const HERO_H = 90;
  const COL_HOLE  = 36;
  const COL_PAR   = 30;
  const COL_SI    = 30;
  const COL_SCORE = Math.min(96, Math.max(48, ...short.map(n => String(n).length * 9))); // room for "Test User1"
  const COL_PTS   = 38;
  const COL_MATCH = 60;
  const numPlayers = dispNames.length;

  // Calculate total width
  let colWidths = [COL_HOLE, COL_PAR, COL_SI];
  dispNames.forEach(() => {
    colWidths.push(COL_SCORE);
    if (isStableford) colWidths.push(COL_PTS);
    if (isStroke)     colWidths.push(COL_PTS);
  });
  // Last column: the match score, or what each pair or team made of the hole
  const lastCol = isMatch ? 'Match' : fmt === 'daytona' ? 'Numbers' : fmt === 'shamble' ? 'Team pts' : fmt === 'wolf' ? 'Wolf' : fmt === 'rowan' ? 'State' : '';
  const teamHole = i => { const e = state.log[i]; if (fmt === 'rowan') return rowanState(e, shortInitials(names), state.rowanTwoUp); if (fmt === 'wolf') return `${shortInitials(names)[e.wolf]}${e.blind ? ' blind' : e.lone ? ' alone' : ''}`; return e.sideScores?.join('–') ?? String(e.holeB2 ?? ''); };
  if (lastCol) colWidths.push(COL_MATCH);

  const totalW = colWidths.reduce((a, b) => a + b, 0) + PAD * 2;
  const numHoles = rows.length;
  // Add subtotal rows for front/back
  const hasFrontBack = numHoles > 9;
  const extraRows    = hasFrontBack ? 2 : 0;
  const totalH = HERO_H + (numHoles + extraRows + 1) * ROW_H + PAD * 2;

  canvas.width  = totalW  * SCALE;
  canvas.height = totalH  * SCALE;
  canvas.style.width  = totalW  + 'px';
  canvas.style.height = totalH  + 'px';

  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  // ── Colours ──────────────────────────────────────────────────────
  const C = {
    bg:      '#eef3ef',
    surface: '#fff',
    green:   '#07351f',
    gold:    '#067a45',
    blue:    '#2563a8',
    muted:   '#52665a',
    dark:    '#1a1a1a',
    border:  '#cbd8cf',
    red:     '#c0392b',
    white:   '#fff',
  };
  const playerColors = P_HEX;

  ctx.fillStyle = C.surface;
  ctx.fillRect(0, 0, totalW, totalH);

  // ── Hero background ───────────────────────────────────────────────
  ctx.fillStyle = C.green;
  ctx.fillRect(0, 0, totalW, HERO_H);

  // Course + format title
  ctx.fillStyle = C.white;
  ctx.font      = 'bold 18px Inter, Arial';
  ctx.fillText(title ?? (state.courseName ?? 'Scorecard'), PAD, 32);

  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font      = '12px Inter, Arial';
  const metaStr = [
    state.teeName ? state.teeName + ' Tees' : '',
    fmtLabel(fmt),
    (state.log?.length ?? 0) + ' holes',
    state.weather ?? '',
  ].filter(Boolean).join(' · ').toUpperCase();
  ctx.fillText(metaStr, PAD, 52);

  // Player names in hero
  dispNames.forEach((nm, i) => {
    ctx.fillStyle = playerColors[i] ?? C.gold;
    ctx.font      = 'bold 14px Inter, Arial';
    ctx.fillText(short[i], PAD + i * Math.min(160, (totalW - PAD * 2) / dispNames.length), 76, Math.min(152, (totalW - PAD * 2) / dispNames.length - 8));
  });

  // ── Build column x positions ──────────────────────────────────────
  const colX = [];
  let cx = PAD;
  colWidths.forEach(w => { colX.push(cx); cx += w; });

  // ── Header row ────────────────────────────────────────────────────
  let y = HERO_H + PAD * 0.5;

  const drawRow = (rowData, isHeader, isSubtotal) => {
    // Row background
    if (isHeader) {
      ctx.fillStyle = C.surface;
      ctx.fillRect(0, y, totalW, ROW_H);
    } else if (isSubtotal) {
      ctx.fillStyle = '#e5f6eb';
      ctx.fillRect(0, y, totalW, ROW_H);
    }

    // Row border
    ctx.strokeStyle = C.border;
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y + ROW_H); ctx.lineTo(totalW, y + ROW_H);
    ctx.stroke();

    rowData.forEach((cell, ci) => {
      const x   = colX[ci];
      const w   = colWidths[ci];
      const txt = String(cell.text ?? '');
      ctx.fillStyle = cell.color ?? C.dark;
      ctx.font      = `${cell.bold ? 'bold' : 'normal'} ${cell.size ?? 13}px Inter, Arial`;
      ctx.textAlign = cell.align ?? 'center';
      const tx = cell.align === 'left' ? x + 4 : cell.align === 'right' ? x + w - 4 : x + w / 2;
      ctx.fillText(txt, tx, y + ROW_H * 0.68, w - 4);

      // Score decorations (birdie circle, bogey square etc)
      if (cell.relToPar != null && !isHeader && !isSubtotal && txt && txt !== '--') {
        const cx2 = x + w / 2, cy2 = y + ROW_H / 2, r = 12;
        ctx.strokeStyle = cell.relToPar <= -2 ? C.gold
          : cell.relToPar === -1 ? C.red
          : cell.relToPar === 1  ? C.blue
          : cell.relToPar >= 2   ? C.blue : 'transparent';
        ctx.lineWidth = cell.relToPar <= -2 ? 2 : 1.5;
        if (cell.relToPar <= -1) {
          ctx.beginPath(); ctx.arc(cx2, cy2, r, 0, Math.PI*2); ctx.stroke();
          if (cell.relToPar <= -2) {
            ctx.beginPath(); ctx.arc(cx2, cy2, r+3, 0, Math.PI*2); ctx.stroke();
          }
        } else if (cell.relToPar >= 1) {
          ctx.strokeRect(cx2-r, cy2-r, r*2, r*2);
          if (cell.relToPar >= 2) ctx.strokeRect(cx2-r-3, cy2-r-3, (r+3)*2, (r+3)*2);
        }
      }
    });

    ctx.textAlign = 'left'; // reset
    y += ROW_H;
  };

  // Header
  const headerCells = [
    { text: 'H',   color: C.muted, size: 11 },
    { text: 'Par', color: C.muted, size: 11 },
    { text: 'SI',  color: C.muted, size: 11 },
  ];
  dispNames.forEach((nm, i) => {
    headerCells.push({ text: short[i].toUpperCase(), color: playerColors[i], bold: true, size: 12 });
    if (isStableford) headerCells.push({ text: 'Pts', color: playerColors[i], size: 11 });
    if (isStroke)     headerCells.push({ text: 'Net', color: playerColors[i], size: 11 });
  });
  if (lastCol) headerCells.push({ text: lastCol, color: C.muted, size: 11 });
  drawRow(headerCells, true, false);

  // Data rows
  let frontPts = new Array(numPlayers).fill(0);
  let backPts  = new Array(numPlayers).fill(0);
  let frontHas = false, backHas = false;
  let frontMatchStr = '', backMatchStr = '';

  rows.forEach((row, ri) => {
    const hNum = offset + ri + 1;

    // Front 9 subtotal
    if (hasFrontBack && ri === 9) {
      const subCells = [
        { text: 'Out', color: C.muted, bold: true, size: 12 },
        { text: par.slice(0, 9).reduce((a, b) => a + b, 0), color: C.muted, size: 11 },
        { text: '', color: C.muted, size: 11 },
      ];
      dispNames.forEach((_, i) => {
        subCells.push({ text: frontHas ? frontPts[i] : '', color: playerColors[i], bold: true, size: 13 });
        if (isStableford || isStroke) subCells.push({ text: '', size: 11 });
      });
      if (lastCol) subCells.push({ text: frontMatchStr, color: C.muted, size: 11 });
      drawRow(subCells, false, true);
    }

    const cells = [
      { text: hNum, color: C.muted, size: 12 },
      { text: row.par, color: C.muted, size: 12 },
      { text: row.si,  color: C.muted, size: 11 },
    ];

    row.players.forEach((p, pi) => {
      const gross  = p.gross ?? '';
      const relToPar = gross && row.par ? parseInt(gross) - row.par : null;
      cells.push({
        text: p.pickup ? `P.Up` : String(gross || '--'),
        color: p.won || p.isBest ? playerColors[pi] : C.dark,
        bold:  !!(p.won || p.isBest),
        size:  14,
        relToPar: p.pickup ? null : relToPar,
      });
      if (isStableford) cells.push({ text: p.pts ?? '', color: C.muted, size: 12 });
      if (isStroke)     cells.push({ text: p.net ?? '', color: C.muted, size: 12 });

      // Track totals
      const val = p.pts ?? p.gross ?? 0;
      if (ri < 9) { frontPts[pi] += (typeof val === 'number' ? val : 0); frontHas = true; }
      else        { backPts[pi]  += (typeof val === 'number' ? val : 0); backHas  = true; }
    });

    if (lastCol && !isMatch) cells.push({ text: teamHole(ri), color: C.dark, bold: true, size: 12 });
    if (row.matchStr) {
      cells.push({ text: row.matchStr, color: C.muted, size: 12 });
      if (ri === 8) frontMatchStr = row.matchStr;
    }

    drawRow(cells, false, false);
  });

  // Back 9 subtotal + total
  if (hasFrontBack) {
    const backCells = [
      { text: 'In', color: C.muted, bold: true, size: 12 },
      { text: '', size: 11 }, { text: '', size: 11 },
    ];
    dispNames.forEach((_, i) => {
      backCells.push({ text: backHas ? backPts[i] : '', color: playerColors[i], bold: true, size: 13 });
      if (isStableford || isStroke) backCells.push({ text: '', size: 11 });
    });
    if (lastCol) backCells.push({ text: backMatchStr, color: C.muted, size: 11 });
    drawRow(backCells, false, true);
  }

  // Total row
  const totalCells = [
    { text: 'Total', color: C.dark, bold: true, size: 13 },
    { text: '', size: 11 }, { text: '', size: 11 },
  ];
  dispNames.forEach((_, i) => {
    const tot = frontPts[i] + backPts[i];
    totalCells.push({ text: tot || '', color: playerColors[i], bold: true, size: 15 });
    if (isStableford || isStroke) totalCells.push({ text: '', size: 11 });
  });
  if (isMatch) {
    const ms  = state.matchScore ?? 0;
    const up  = Math.abs(ms);
    const txt = ms === 0 ? 'A/S' : ms > 0
      ? `${short[0]} ${up}up`
      : `${short[1]} ${up}up`;
    totalCells.push({ text: txt, color: ms === 0 ? C.green : ms > 0 ? C.gold : C.blue, bold: true, size: 12 });
  }
  if (lastCol && !isMatch) totalCells.push({ text: state.teamPts?.join('–') ?? String(state.groupTotal ?? ''), color: C.dark, bold: true, size: 12 });
  drawRow(totalCells, false, true);

  // ── Footer ────────────────────────────────────────────────────────
  ctx.fillStyle = 'rgba(45,92,58,0.08)';
  ctx.fillRect(0, y, totalW, PAD);
  ctx.fillStyle = C.muted;
  ctx.font = '10px Inter, Arial';
  ctx.fillText('Generated by Leaderboard · ldrbd.app', PAD, y + 16);
}

function buildScorecardHTML(state, opts = {}) {
  const rows = buildScorecardRows(state);
  if (!rows.length) return '<p style="padding:0.5rem;color:var(--muted);">No holes recorded yet.</p>';

  const fmt        = state.format;
  const names      = state.names;
  const isPairs    = _isPairScored(state);
  const dispNames  = isPairs
    ? [`${names[0]} & ${names[1]}`, `${names[2] ?? ''} & ${names[3] ?? ''}`]
    : names;
  const short = isPairs ? [_sideName(state, 0), _sideName(state, 1)] : shortNames(names);
  const showEdit   = opts.showEdit ?? false;   // scorer can edit
  const showChallenge = opts.showChallenge ?? false; // observer can challenge

  let html = '<table class="sc-table"><thead><tr>';
  html += '<th style="font-size:0.62rem;">H</th><th style="font-size:0.62rem;">Par</th><th style="font-size:0.62rem;">SI</th>';
  dispNames.forEach((nm, i) => {
    html += `<th style="color:${pHex(i)};font-size:0.7rem;">${_esc(short[i])}</th>`;
    if (fmt === 'stableford') html += `<th class="sc-pts" style="color:${pHex(i)};font-size:0.7rem;">Pts</th>`;
    if (fmt === 'stroke')     html += `<th class="sc-net" style="color:${pHex(i)};font-size:0.7rem;">Net</th>`;
  });
  if (_isMatchFormat(state)) html += '<th style="font-size:0.62rem;">Match</th>';
  if (['skins','itc','split6'].includes(fmt)) html += '<th style="font-size:0.62rem;">Result</th>';
  if (showEdit || showChallenge) html += '<th style="font-size:0.62rem;width:28px;"></th>';
  html += '</tr></thead><tbody>';

  let runMatch = 0;
  rows.forEach((row, ri) => {
    const holeNum = holeNo(state, ri);
    html += `<tr><td style="color:var(--muted);font-size:0.72rem;">${row.holeDisplay}</td><td style="font-size:0.72rem;">${row.par}</td><td style="font-size:0.72rem;color:var(--muted);">${row.si}</td>`;
    row.players.forEach((p, pi) => {
      const won = p.won || p.isBest;
      html += `<td style="font-size:0.85rem;font-weight:${won ? '700' : '500'};color:${won ? pHex(pi) : ''};">${p.gross ?? '--'}</td>`;
      if (fmt === 'stableford') html += `<td class="sc-pts" style="font-size:0.85rem;font-weight:600;">${p.pts ?? '--'}</td>`;
      if (fmt === 'stroke')     html += `<td class="sc-net" style="font-size:0.85rem;font-weight:600;">${p.net ?? '--'}</td>`;
    });
    if (row.matchStr && _isMatchFormat(state)) { runMatch += (row.result ?? 0); html += `<td class="sc-match">${row.matchStr}</td>`; }
    if (row.extra)    html += `<td style="color:var(--gold);font-size:0.7rem;">${row.extra}</td>`;
    if (showEdit) {
      html += `<td><button class="sc-edit-btn btn btn-ghost" data-hole="${holeNum}"
        style="padding:0.1rem 0.3rem;font-size:0.7rem;" title="Edit hole ${holeNum}">✏️</button></td>`;
    } else if (showChallenge) {
      html += `<td><button class="challenge-hole-btn btn btn-ghost" data-hole="${holeNum}"
        style="padding:0.1rem 0.3rem;font-size:0.65rem;color:var(--muted);" title="Challenge hole ${holeNum}">⚠️</button></td>`;
    }
    html += '</tr>';
  });

  // Totals footer
  html += '<tr style="border-top:2px solid var(--border);font-weight:700;color:var(--gold);"><td colspan="3">Total</td>';
  if (fmt === 'stableford') {
    state.totals?.forEach(t => { html += `<td></td><td class="sc-pts">${t}</td>`; });
  } else if (fmt === 'stroke') {
    state.totals?.forEach(t => { html += `<td></td><td class="sc-net">${t}</td>`; });
  } else if (fmt === 'split6') {
    split6Totals(state).forEach(p => { html += `<td>${p}</td>`; });
  } else if (fmt === 'skins') {
    state.skins?.forEach(s => { html += `<td>${s}</td>`; });
    html += '<td></td>';
  } else if (fmt === 'itc') {
    state.pts?.forEach(p => { html += `<td>${p}</td>`; });
    html += '<td></td><td></td>';
  } else {
    dispNames.forEach(() => { html += '<td></td>'; });
    if (_isMatchFormat(state)) html += '<td></td>';
  }
  if (showEdit || showChallenge) html += '<td></td>';
  html += '</tr></tbody></table>';
  return html;
}

// ================================================================
// PROFILE SCREEN
// ================================================================
function showProfile() {
  installer.entry();
  setActiveBottomNav('nav-profile');
  _refreshCloudProfileInfo().catch(() => {});
  const p = currentProfile ?? {};
  document.getElementById('prof-username').value  = p.username      ?? '';
  document.getElementById('prof-fname').value     = p.first_name    ?? '';
  document.getElementById('prof-lname').value     = p.last_name     ?? '';
  document.getElementById('prof-email').value     = currentUser?.email ?? '';
  document.getElementById('prof-mobile').value    = p.mobile        ?? '';
  document.getElementById('prof-hcp').value       = p.hcp == null || p.hcp === '' ? '' : Number(p.hcp).toFixed(1);
  document.getElementById('prof-whs').value       = p.whs           ?? '';

  // Privacy toggle buttons
  const privacyDefaults = {
    'prof-share-name-search':    p.share_name           ?? true,
    'prof-share-name-friends':   p.friends_see_name     ?? true,
    'prof-share-hcp-search':     p.share_hcp            ?? true,
    'prof-share-hcp-friends':    p.friends_see_hcp      ?? true,
    'prof-share-mobile-search':  p.share_mobile         ?? false,
    'prof-share-mobile-friends': p.friends_see_mobile   ?? false,
    'prof-share-email-search':   p.share_email          ?? false,
    'prof-share-email-friends':  p.friends_see_email    ?? false,
  };
  Object.entries(privacyDefaults).forEach(([id, val]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.dataset.checked = val ? 'true' : 'false';
    btn.classList.toggle('active', val);
    btn.onclick = () => {
      const isNowActive = btn.dataset.checked !== 'true';
      btn.dataset.checked = isNowActive ? 'true' : 'false';
      btn.classList.toggle('active', isNowActive);
    };
  });

  _renderProfileHead();

  _profileTeeRows = []; // seed fresh from saved data
  populateProfileCourseSelect();
  renderCourseHandicapSection();
  renderLogos();
  showScreen('screen-profile');
}

// The card at the top of the Profile page
function _renderProfileHead() {
  const p = currentProfile ?? {};
  document.getElementById('profile-avatar').textContent = `${(p.first_name ?? '?')[0] ?? '?'}${(p.last_name ?? '')[0] ?? ''}`.toUpperCase();
  document.getElementById('profile-name').textContent   = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Welcome';
  const hcpEl = document.getElementById('profile-hcp');
  if (hcpEl) hcpEl.textContent = p.hcp != null ? fmtHandicap(p.hcp) : '--';
  document.getElementById('profile-meta').textContent = 'Your details, courses and backup';
  document.getElementById('profile-home-course').textContent =
    allCourses.find(c => c.id === p.home_course_id)?.name ?? 'No home course yet';
}

function populateProfileCourseSelect() {
  const sel = document.getElementById('prof-course-select');
  sel.innerHTML = '<option value="">-- None --</option>';
  allCourses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id; opt.textContent = c.name + (c.provisional ? ', provisional' : '');
    if (c.id === currentProfile?.home_course_id) opt.selected = true;
    sel.appendChild(opt);
  });
}

// Show / build the per-tee course handicap inputs for the selected home course
// Tee rows are user-chosen (not derived from course.tees). Persisted in _profileTeeRows session state.
let _profileTeeRows = []; // array of tee names currently shown in the profile editor

function renderCourseHandicapSection() {
  const section  = document.getElementById('prof-course-hcp-section');
  const teesWrap = document.getElementById('prof-course-hcp-tees');
  if (!section || !teesWrap) return;

  const courseId = document.getElementById('prof-course-select')?.value || null;
  const course   = courseId ? allCourses.find(c => c.id === courseId) : null;

  if (!course) {
    section.classList.add('hidden');
    teesWrap.innerHTML = '';
    _profileTeeRows = [];
    return;
  }

  section.classList.remove('hidden');

  const saved = currentProfile?.home_course_handicaps ?? {};

  // Seed _profileTeeRows on first load from saved data (only if empty / course changed)
  if (_profileTeeRows.length === 0) {
    const savedTees = Object.keys(saved);
    if (savedTees.length) {
      _profileTeeRows = savedTees;
    }
  }

  rebuildTeeRows(teesWrap, saved);
}

function rebuildTeeRows(teesWrap, saved) {
  if (!teesWrap) return;
  if (!saved) saved = currentProfile?.home_course_handicaps ?? {};

  if (_profileTeeRows.length === 0) {
    teesWrap.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;padding:0.25rem 0;">
      Tap ＋ to add a tee colour</div>`;
    return;
  }

  teesWrap.innerHTML = _profileTeeRows.map((teeName, idx) => {
    const savedObj = saved[teeName];
    const savedVal = (typeof savedObj === 'object' && savedObj !== null)
      ? (savedObj.course ?? '')
      : (savedObj ?? '');
    const crsId = `prof-course-hcp-crs-${teeName.replace(/\s+/g,'-').toLowerCase()}`;
    return `
      <div style="display:grid;grid-template-columns:1fr auto auto;gap:0.4rem 0.5rem;align-items:center;">
        <input class="prof-course-hcp-tee-name" data-idx="${idx}"
               type="text" placeholder="Tee colour (e.g. Yellow)"
               value="${teeName}"
               style="padding:0.4rem 0.5rem;border-radius:6px;border:1px solid var(--border);
                      background:var(--surface2);color:var(--white);font-size:0.95rem;">
        <input id="${crsId}" data-tee="${teeName}" data-type="course" data-idx="${idx}"
               class="prof-course-hcp-input"
               type="number" step="1" min="0" max="54"
               placeholder="--"
               value="${savedVal}"
               style="text-align:center;padding:0.4rem;border-radius:6px;width:3.5rem;
                      border:1px solid var(--border);background:var(--surface2);
                      color:var(--white);font-size:0.95rem;">
        <button class="prof-tee-remove" data-idx="${idx}"
          style="width:2rem;height:2rem;border-radius:50%;border:none;cursor:pointer;
                 background:var(--surface2);color:var(--red);font-size:1rem;flex-shrink:0;">✕</button>
      </div>`;
  }).join('');

  // Sync tee name changes back to _profileTeeRows
  teesWrap.querySelectorAll('.prof-course-hcp-tee-name').forEach(inp => {
    inp.addEventListener('input', () => {
      const idx = parseInt(inp.dataset.idx);
      _profileTeeRows[idx] = inp.value;
      // also update data-tee on sibling input so save picks it up
      const row = inp.closest('div');
      const hcpInp = row?.querySelector('.prof-course-hcp-input');
      if (hcpInp) hcpInp.dataset.tee = inp.value;
    });
  });

  // Remove row buttons
  teesWrap.querySelectorAll('.prof-tee-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      _profileTeeRows.splice(idx, 1);
      const saved2 = currentProfile?.home_course_handicaps ?? {};
      rebuildTeeRows(teesWrap, saved2);
    });
  });
}

document.getElementById('prof-course-select')?.addEventListener('change', () => {
  _profileTeeRows = []; // reset when course changes so we seed from saved data
  renderCourseHandicapSection();
});

// Add tee row
document.getElementById('prof-add-tee-btn')?.addEventListener('click', () => {
  _profileTeeRows.push('');
  const teesWrap = document.getElementById('prof-course-hcp-tees');
  const saved = currentProfile?.home_course_handicaps ?? {};
  rebuildTeeRows(teesWrap, saved);
  // Focus the newly added name input
  const inputs = teesWrap?.querySelectorAll('.prof-course-hcp-tee-name');
  if (inputs?.length) inputs[inputs.length - 1].focus();
});

// All Courses button
document.getElementById('prof-all-courses-btn')?.addEventListener('click', () => _openMyCourses());
function _openMyCourses() {
  _renderMyCourses({ fresh: true });
  document.getElementById('modal-all-courses')?.classList.add('open');
  _syncCourses({ force: true });   // someone waiting for a requested course looks here
}
let _myCourses = null;
function _renderMyCourses({ fresh = false } = {}) {
  const el = document.getElementById('all-courses-list');
  if (!el) return;
  if (_myCourses && !fresh) return _myCourses.draw();
  const btn = (cls, c, label, extra = '') => `<button type="button" class="btn btn-ghost ${cls}" data-id="${_esc(c.id)}" style="font-size:0.8rem;padding:0.3rem 0.7rem;flex:1;${extra}">${label}</button>`;
  _myCourses = courseList(el, { courses: () => allCourses, card: 'cl-cards', wire: _wireMyCourses, row: (c, name) => `
      <div style="padding:0.65rem 0.75rem;background:var(--surface);
                  border:1px solid var(--border);border-radius:10px;">
        <div style="font-family:var(--font-ui);font-weight:700;font-size:1rem;overflow-wrap:anywhere;">${name}</div>
        ${c.provisional ? badgeHtml : ''}
        <div class="tee-tags">${(c.tees ?? []).map(t => teeTag(t)).join('')}</div>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.5rem;">
          ${c.provisional && c.mine ? btn('ac-check', c, c.checked ? 'See the card' : 'Check the card', 'background:var(--lime);color:#111;') : ''}
          ${btn('ac-edit', c, c.catalogue || c.provisional ? 'Make my own version' : 'Edit')}
          ${c.catalogue || (c.provisional && c.mine) ? '' : btn('ac-delete', c, 'Delete', 'color:var(--red);')}
        </div>
      </div>` });
}
function _wireMyCourses(listEl) {
  const modal = document.getElementById('modal-all-courses');
  listEl.querySelectorAll('.ac-check').forEach(btn => btn.addEventListener('click', () => openCourseCheck(allCourses.find(c => c.id === btn.dataset.id))));

  listEl.querySelectorAll('.ac-edit').forEach(btn => {
    btn.addEventListener('click', () => {
      modal.classList.remove('open');
      openCourseWizard(btn.dataset.id);
    });
  });

  listEl.querySelectorAll('.ac-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!(await _ask(`Delete ${allCourses.find(c => c.id === btn.dataset.id)?.name}?`, 'This can’t be undone.', 'Delete course', { danger: true }))) return;
      try {
        await courseDelete(btn.dataset.id);
        allCourses = allCourses.filter(c => c.id !== btn.dataset.id);
        populateProfileCourseSelect();
        // Remove from home course if it was selected
        const sel = document.getElementById('prof-course-select');
        if (sel?.value === btn.dataset.id) {
          sel.value = '';
          renderCourseHandicapSection();
        }
        // Re-render the modal list
        _renderMyCourses();
      } catch(err) {
        _tell('Could not delete course: ' + err.message);
      }
    });
  });
}

document.getElementById('all-courses-close')?.addEventListener('click', () => {
  document.getElementById('modal-all-courses')?.classList.remove('open');
});

document.getElementById('btn-save-profile')?.addEventListener('click', async () => {
  const profile = {
    id: currentUser.id,
    username:           document.getElementById('prof-username').value.trim().toLowerCase().replace(/\s+/g,'') || null,
    first_name:         document.getElementById('prof-fname').value.trim(),
    last_name:          document.getElementById('prof-lname').value.trim(),
    mobile:             document.getElementById('prof-mobile').value.trim(),
    hcp:                _hcpcParseIndex(document.getElementById('prof-hcp').value),
    whs:                document.getElementById('prof-whs').value.trim(),
    share_name:         document.getElementById('prof-share-name-search')?.dataset.checked   === 'true',
    friends_see_name:   document.getElementById('prof-share-name-friends')?.dataset.checked  === 'true',
    share_hcp:          document.getElementById('prof-share-hcp-search')?.dataset.checked    === 'true',
    friends_see_hcp:    document.getElementById('prof-share-hcp-friends')?.dataset.checked   === 'true',
    share_mobile:       document.getElementById('prof-share-mobile-search')?.dataset.checked === 'true',
    friends_see_mobile: document.getElementById('prof-share-mobile-friends')?.dataset.checked=== 'true',
    share_email:        document.getElementById('prof-share-email-search')?.dataset.checked  === 'true',
    friends_see_email:  document.getElementById('prof-share-email-friends')?.dataset.checked === 'true',
    home_course_id: document.getElementById('prof-course-select').value || null,
    email:          currentUser?.email ?? null,
    home_course_handicaps: (() => {
      // Only persist the tee rows currently shown (user-chosen tees, course HCP only)
      const result = {};
      document.querySelectorAll('.prof-course-hcp-input').forEach(input => {
        if (input.dataset.type !== 'course') return;
        // tee name comes from the sibling text input if available, else data-tee
        const row = input.closest('div');
        const nameInp = row?.querySelector('.prof-course-hcp-tee-name');
        const tee = (nameInp?.value.trim()) || input.dataset.tee;
        if (!tee) return;
        const v = parseFloat(input.value);
        if (!isNaN(v)) result[tee] = { course: v };
      });
      return result;
    })(),
  };
  // Require both first and last name
  if (!profile.first_name) {
    document.getElementById('prof-fname').focus();
    document.getElementById('prof-fname').style.borderColor = 'var(--red)';
    _tell('Please enter your first name.');
    return;
  }
  if (!profile.last_name) {
    document.getElementById('prof-lname').focus();
    document.getElementById('prof-lname').style.borderColor = 'var(--red)';
    _tell('Please enter your surname — this helps friends with the same first name be identified correctly in games.');
    return;
  }
  document.getElementById('prof-fname').style.borderColor = '';
  document.getElementById('prof-lname').style.borderColor = '';
  const indexEl = document.getElementById('prof-hcp');
  if (profile.hcp == null && (indexEl.value !== '' || indexEl.validity.badInput)) {
    indexEl.focus();
    indexEl.style.borderColor = 'var(--red)';
    _tell(BAD_INDEX);
    return;
  }
  indexEl.style.borderColor = '';

  const btn = document.getElementById('btn-save-profile');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await profileSave(profile);
    currentProfile = { ...currentProfile, ...profile };
    _cloudStartup().catch(() => {});
    backupSoon();
    // ── Refresh header stat immediately ──────────────────────────
    _renderHomeHead();
    _renderProfileHead();
    const syncEl = document.getElementById('profile-sync-text');
    if (syncEl) syncEl.textContent = 'Saved ✓';
    setTimeout(() => { if (syncEl) syncEl.textContent = 'Synced'; }, 2000);
    btn.disabled = false;
    btn.textContent = '✓ PROFILE SAVED';
    btn.style.background = '#067a45';
    setTimeout(() => {
      btn.textContent = 'SAVE PROFILE';
      btn.style.background = '';
    }, 2500);
  } catch (err) {
    _tell('Could not save profile: ' + err.message);
    btn.disabled = false;
    btn.textContent = 'SAVE PROFILE';
    btn.style.background = '';
  }
});

document.getElementById('btn-profile-home')?.addEventListener('click', () => showHome());

// ================================================================
// BACKUP / RESTORE
// ================================================================

// ── Shared backup helper — uses Web Share API (iCloud/GDrive sheet on iOS),
// or shows a desktop save dialog. Call from any user-gesture context.
async function shareBackupFile() {
  const json    = await exportBackup();
  const fname   = `leaderboard-backup.json`;
  const blob    = new Blob([json], { type: 'application/json' });
  const file    = new File([blob], fname, { type: 'application/json' });

  // ── iOS / Android: Web Share API with file — shows the native share sheet ──
  // Only use share API on touch/mobile devices (canShare is true on desktop Chrome but share does nothing useful)
  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    await new Promise(resolve => {
      const tip = document.createElement('div');
      tip.style.cssText = `
        position:fixed;top:0;left:0;right:0;bottom:0;z-index:10000;
        background:rgba(0,0,0,0.72);display:flex;align-items:flex-end;
        justify-content:center;padding-bottom:2rem;`;
      tip.innerHTML = `
        <div style="background:#fff;border-radius:1rem;padding:1.25rem 1.5rem;
                    max-width:320px;width:90%;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,0.4);">
          <div style="font-size:1.5rem;margin-bottom:0.5rem;">📁</div>
          <div style="font-weight:700;margin-bottom:0.4rem;color:#111;">Save to iCloud Drive</div>
          <div style="font-size:0.85rem;color:#444;line-height:1.5;margin-bottom:1rem;">
            In the sheet that appears, scroll down and tap<br>
            <strong style="color:#000;">"Save to Files"</strong> → choose
            <strong style="color:#000;">iCloud Drive</strong> or
            <strong style="color:#000;">Google Drive</strong>
          </div>
          <button id="_backup-tip-ok" style="background:var(--lime);color:var(--ink);font-weight:700;
            border:none;border-radius:0.5rem;padding:0.65rem 2rem;font-size:0.95rem;cursor:pointer;width:100%;">
            OK, Got It →
          </button>
        </div>`;
      document.body.appendChild(tip);
      document.getElementById('_backup-tip-ok').addEventListener('click', () => {
        tip.remove();
        resolve();
      });
    });
    await navigator.share({ files: [file], title: 'Leaderboard Backup', text: 'Leaderboard backup' });
    return;
  }

  // ── Desktop: show a simple modal with download + optional save-picker ──
  await new Promise(resolve => {
    const modal = document.createElement('div');
    modal.style.cssText = `
      position:fixed;top:0;left:0;right:0;bottom:0;z-index:10000;
      background:rgba(0,0,0,0.72);display:flex;align-items:center;
      justify-content:center;padding:1rem;`;
    modal.innerHTML = `
      <div style="background:#fff;border-radius:1rem;padding:1.5rem;
                  max-width:340px;width:100%;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,0.4);">
        <div style="font-size:1.5rem;margin-bottom:0.5rem;">💾</div>
        <div style="font-weight:700;font-size:1.05rem;margin-bottom:0.35rem;color:#111;">Save Backup</div>
        <div style="font-size:0.85rem;color:#555;margin-bottom:1.25rem;line-height:1.5;">
          Download <strong style="color:#111;">leaderboard-backup.json</strong> to your computer.
          Keep it somewhere safe — you can restore it at any time from this screen.
        </div>
        <button id="_bk-dl" style="background:var(--lime);color:var(--ink);font-weight:700;
          border:none;border-radius:0.5rem;padding:0.7rem 1.5rem;font-size:0.95rem;
          cursor:pointer;width:100%;margin-bottom:0.6rem;">
          ⬇ Download to Desktop
        </button>
        <button id="_bk-cancel" style="background:none;border:none;color:#888;
          font-size:0.85rem;cursor:pointer;padding:0.3rem;">
          Cancel
        </button>
      </div>`;
    document.body.appendChild(modal);

    document.getElementById('_bk-dl').addEventListener('click', () => {
      const url = URL.createObjectURL(blob);
      const a   = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
      modal.remove();
      resolve();
    });

    document.getElementById('_bk-cancel').addEventListener('click', () => {
      modal.remove();
      resolve();
    });

    modal.addEventListener('click', e => { if (e.target === modal) { modal.remove(); resolve(); } });
  });
}

// ── First-launch restore prompt ────────────────────────────────────
function _promptRestore() {
  if (document.getElementById('modal-restore-prompt')) return;
  const modal = document.createElement('div');
  modal.id = 'modal-restore-prompt';
  modal.style.cssText = `
    position:fixed;bottom:0;left:0;right:0;z-index:9999;
    background:var(--surface,#f3f7f4);border-top:1px solid var(--gold-border,rgba(6,122,69,0.35));
    padding:1rem 1.25rem 1.5rem;display:flex;flex-direction:column;gap:0.6rem;
    animation:slideUp 0.25s ease;
  `;
  modal.innerHTML = `
    <div style="font-size:0.9rem;color:var(--text,#f0f4f8);line-height:1.4;">
      ☁️ <strong>Bring back your data?</strong><br>
      <span style="font-size:0.82rem;color:var(--muted,#607168);">If you used Leaderboard on another phone, restore your profile, friends, courses and rounds from Leaderboard cloud.</span>
    </div>
    <div style="display:flex;gap:0.5rem;">
      <button id="rstr-prompt-yes" class="btn btn-green" style="flex:1;">Restore from cloud</button>
      <button id="rstr-prompt-no"  class="btn btn-ghost" style="flex:0 0 auto;padding:0.5rem 1rem;">Start Fresh</button>
    </div>`;
  document.body.appendChild(modal);

  const dismiss = () => modal.remove();
  document.getElementById('rstr-prompt-no').addEventListener('click', dismiss);
  document.getElementById('rstr-prompt-yes').addEventListener('click', () => {
    dismiss();
    openCloudRestore({ needCode: !cloudIdentity() || !!cloudIdentity()?.rejectedAt });
  });
}

document.getElementById('btn-backup-export')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-backup-export');
  if (btn) { btn.disabled = true; btn.textContent = 'Preparing…'; }
  try {
    await shareBackupFile();
  } catch (err) {
    // AbortError = user cancelled share sheet; NotAllowedError = browser blocked picker
    // In both cases just reset the button silently — no error dialog needed.
    if (err.name !== 'AbortError' && err.name !== 'NotAllowedError' && err.name !== 'SecurityError') {
      _tell('Export failed: ' + (err.message ?? err));
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Download backup file'; }
  }
});

document.getElementById('btn-backup-import')?.addEventListener('click', () => {
  document.getElementById('backup-import-file')?.click();
});

// ── No-profile modal wiring ──────────────────────────────────────────
(function _wireNoProfileModal() {
  const modal      = document.getElementById('no-profile-modal');
  const choices    = document.getElementById('no-profile-choices');
  const createForm = document.getElementById('no-profile-create-form');
  if (!modal) return;

  // "Log in" — emailed code, recovery code or move code
  document.getElementById('btn-no-profile-login')?.addEventListener('click', () => {
    openCloudRestore({ needCode: !cloudIdentity() || !!cloudIdentity()?.rejectedAt });
    // Modal stays visible until the import actually succeeds (handled by importBackup flow)
  });

  // "Create New Profile" — show inline create form
  document.getElementById('btn-no-profile-create')?.addEventListener('click', () => {
    if (choices)    choices.style.display    = 'none';
    if (createForm) createForm.style.display = '';
    document.getElementById('noprof-fname')?.focus();
  });

  // Back arrow in create form
  document.getElementById('btn-noprof-back')?.addEventListener('click', () => {
    if (choices)    choices.style.display    = '';
    if (createForm) createForm.style.display = 'none';
  });

  // Save new profile
  document.getElementById('btn-noprof-save')?.addEventListener('click', async () => {
    const fname = document.getElementById('noprof-fname')?.value.trim() ?? '';
    const lname = document.getElementById('noprof-lname')?.value.trim() ?? '';
    const hcpRaw = document.getElementById('noprof-hcp')?.value ?? '';
    const hcp   = _hcpcParseIndex(hcpRaw);

    const fnameEl = document.getElementById('noprof-fname');
    const lnameEl = document.getElementById('noprof-lname');
    const inputEl = document.getElementById('noprof-hcp');
    const errEl   = document.getElementById('noprof-err');
    [fnameEl, lnameEl, inputEl].forEach(el => { if (el) el.style.borderColor = ''; });
    if (errEl) errEl.textContent = '';
    const refuse = (el, text) => {
      if (el) { el.style.borderColor = 'var(--red)'; el.focus(); }
      if (errEl) errEl.textContent = text;
    };
    if (!fname) { refuse(fnameEl, 'Enter your first name.'); return; }
    if (!lname) { refuse(lnameEl, 'Enter your last name.'); return; }
    if (hcp == null && (hcpRaw !== '' || inputEl?.validity?.badInput)) { refuse(inputEl, BAD_INDEX); return; }

    const btn = document.getElementById('btn-noprof-save');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }

    try {
      const profile = {
        id:         currentUser?.id,
        first_name: fname,
        last_name:  lname,
        hcp,
        email:      currentUser?.email ?? null,
      };
      await profileSave(profile);
      const invite = peekPendingInvite();
      if (invite) setPendingInvite({ ...invite, auto: true });   // the page said they would be connected
      const tourn = peekPending();
      if (tourn) keepPending({ ...tourn, auto: true });
      _setLoggedOut(false);
      installer.signedUp();
      currentProfile = { ...(currentProfile ?? {}), ...profile };
      // Dismiss modal and refresh home
      modal.style.display = 'none';
      // Reset form for next time
      if (fnameEl) fnameEl.value = '';
      if (lnameEl) lnameEl.value = '';
      if (inputEl) inputEl.value = '';
      if (choices)    choices.style.display    = '';
      if (createForm) createForm.style.display = 'none';
      // Refresh home hero with the new name
      await showHome();
      tourneyFlow.start().catch(() => {});
      // Create the cloud identity and show any invite link that brought them here
      _cloudStartup().catch(() => {});
    } catch (err) {
      _tell('Could not save profile: ' + (err.message ?? err));
      if (btn) { btn.disabled = false; btn.textContent = 'Save Profile'; }
    }
  });
})();

document.getElementById('backup-import-file')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = ''; // reset so same file can be re-selected

  let json;
  try { json = await file.text(); }
  catch { _tell('Could not read file.'); return; }

  // Parse and show summary before confirming
  let backup;
  try { backup = JSON.parse(json); }
  catch { _tell('The selected file is not a valid backup (not valid JSON).'); return; }

  const exportDate = backup.exportedAt
    ? new Date(backup.exportedAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' })
    : 'unknown date';
  const playerCount = backup.players?.length ?? 0;
  const courseCount = backup.courses?.length ?? 0;
  const roundCount  = backup.rounds?.length  ?? 0;

  // Stage 3: Check for any recoverable active rounds before allowing restore.
  // importBackup() itself guards the rounds store, but we also check active_rounds IDB
  // so an IDB-only orphan doesn't silently survive (or confuse recovery after restore).
  let activeWarning = '';
  try {
    const recoverableRounds = currentUser?.id
      ? await _collectRecoverableRounds(currentUser.id).catch(() => [])
      : [];
    if (recoverableRounds.length > 0) {
      const names = recoverableRounds
        .map(r => r.course_name ?? r.game_state?.courseName ?? r.id)
        .join(', ');
      activeWarning = `\n\n⛔ WARNING: ${recoverableRounds.length} unfinished round(s) detected (${names}).\nRestoring will permanently delete this recovery data.`;
    }
  } catch {}

  const confirmed = await _ask('Restore this backup?',
    `Backup date: ${exportDate}
` +
    `Players: ${playerCount}  |  Courses: ${courseCount}  |  Rounds: ${roundCount}

` +
    `Your current players, courses, rounds and settings will be REPLACED by the contents of this backup.

` +
    `This can’t be undone.` + activeWarning,
    'Replace my data', { danger: true });
  if (!confirmed) return;

  // If there are active rounds, importBackup() will throw — surface a clear message.
  const btn = document.getElementById('btn-backup-import');
  if (btn) { btn.disabled = true; btn.textContent = 'Restoring…'; }
  try {
    await importBackup(json);
    // Stage 3: Clear IDB recovery entries for any rounds that were just overwritten.
    // The rounds store was cleared by importBackup — remove any orphan active_rounds entries.
    try {
      const dirtyEntries = await idbGetDirty();
      await Promise.all((dirtyEntries ?? []).map(e => idbClear(e.roundId).catch(() => {})));
    } catch {}
    // Clear localStorage pointers that now point to non-existent rounds.
    try { localStorage.removeItem('lb-active-round'); } catch {}
    try { localStorage.removeItem('lb-game-state-cache'); } catch {}
    await _tell('Backup restored. The app will now reload.');
    window.location.reload();
  } catch (err) {
    _tell('Restore failed: ' + (err.message ?? err));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Import a backup file'; }
  }
});

document.getElementById('prof-add-course-btn')?.addEventListener('click', () => { cwiz.returnTo = 'profile'; openCourseWizard(null); });

// ================================================================
// FRIENDS
// ================================================================
async function showFriends() {
  showScreen('screen-friends');
  setActiveBottomNav('nav-friends');
  // Always re-fetch so new guests appear immediately
  try { allFriends = await friendsLoad(currentUser.id); } catch {}
  await loadFriendRequests();
  await renderFriendsList();
}

async function loadFriendRequests() {
  try {
    const pending  = await friendRequestsLoadPending(currentUser.id);
    const badge    = document.getElementById('friend-req-badge');
    if (pending.length) {
      show('friend-requests-section');
      if (badge) { badge.textContent = pending.length; badge.classList.remove('hidden'); }
      const list = document.getElementById('friend-requests-list');
      list.innerHTML = pending.map(r => `
        <div class="fr-card">
          <b>${_esc(r.name)}</b>
          <small>Wants to connect · HCP ${fmtHandicap(r.hcp)}</small>
          <div style="display:flex;gap:0.4rem;">
            <button class="btn btn-primary" style="flex:1;padding:0.4rem;" data-accept="${r.friendshipId}">✓ Accept</button>
            <button class="btn btn-outline" style="flex:1;padding:0.4rem;" data-decline="${r.friendshipId}">✕ Decline</button>
          </div>
        </div>`).join('');
      list.querySelectorAll('[data-accept]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await friendRequestAccept(btn.dataset.accept);
          allFriends = await friendsLoad(currentUser.id);
          await showFriends();
        });
      });
      list.querySelectorAll('[data-decline]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await friendRequestDecline(btn.dataset.decline);
          await loadFriendRequests();
        });
      });
    } else {
      hide('friend-requests-section');
      if (badge) badge.classList.add('hidden');
    }
  } catch {}
}

async function renderFriendsList() {
  const listEl = document.getElementById('friends-list');
  if (!allFriends.length) {
    listEl.innerHTML = '<div class="empty-card"><b>No players yet</b><p>Connect with a friend or add a player above.</p></div>';
    return;
  }
  listEl.innerHTML = allFriends.map(f => {
    const displayName = f.name || f.username || 'Unknown';
    const init = displayName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
    const details = [];
    if (f.hcp != null) details.push(`HCP ${fmtHandicap(f.hcp)}`);
    if (f.playCount > 0) details.push(`${f.playCount} round${f.playCount === 1 ? '' : 's'}`);
    if (f.email && (f.friends_see_email !== false)) details.push(f.email);
    if (f.username) details.unshift(`@${f.username}`);
    const linked    = f.cfProfileId || f.cloudPlayerId;
    const relinkBtn = (!f.cfProfileId && f.is_guest) ? '<button class="friend-relink-btn" type="button">Link by code</button>' : '';
    return `
      <div class="friend-item" data-fid="${f.friendshipId}" data-gid="${f.is_guest ? (f.profileId || '') : ''}" data-is-guest="${f.is_guest ? '1' : '0'}">
        <button class="friend-main" type="button" aria-expanded="false">
          <span class="gi-avatar">${_esc(init)}</span>
          <span class="friend-info">
            <b class="friend-name">${_esc(displayName)}</b>
            <small class="friend-sub">${_esc(details.join(' · ') || 'No handicap yet')}${linked ? ' · Connected' : ''}</small>
          </span>
          <span class="history-card-chevron">›</span>
        </button>
        <div class="friend-actions">
          <button class="friend-edit-btn" type="button">Edit</button>
          <button class="friend-share-btn" type="button">Copy link</button>
          ${relinkBtn}
          <button class="friend-del-btn" type="button">Remove</button>
        </div>
      </div>`;
  }).join('');

  _applyFriendsTabFilter();

  // Tap a player to show or hide their actions
  listEl.querySelectorAll('.friend-main').forEach(btn => {
    btn.addEventListener('click', () => {
      const open = btn.parentElement.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', String(open));
    });
  });

  listEl.querySelectorAll('.friend-share-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const row = btn.closest('[data-fid]');
      const gid = row.dataset.gid;
      const isGuest = row.dataset.isGuest === '1';
      const f = isGuest
        ? allFriends.find(x => x.profileId === gid)
        : allFriends.find(x => x.friendshipId === row.dataset.fid);
      if (!f) return;

      btn.textContent = 'Copying…';
      btn.disabled = true;
      try {
        // Ensure this friend has a CF profile
        let alias = f.cfAlias;
        if (!alias) {
          const name = f.name || 'Player';
          const hcp  = f.hcp ?? null;
          const created = await _workerFetch('/player', 'POST', { name, handicapIndex: hcp });
          alias = created.alias;
          // Persist alias back to local friend record
          if (isGuest && gid) {
            await guestProfileUpdate(gid, { cfProfileId: created.id, cfAlias: alias });
            allFriends = await friendsLoad(currentUser?.id ?? null);
          }
        }
        const link = `https://ldrbd.app?from=${encodeURIComponent(alias)}`;
        await navigator.clipboard.writeText(link);
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = 'Copy link'; btn.disabled = false; }, 2000);
      } catch (err) {
        console.warn('[share-friend]', err.message);
        btn.textContent = 'Not copied';
        setTimeout(() => { btn.textContent = 'Copy link'; btn.disabled = false; }, 2000);
      }
    });
  });

  listEl.querySelectorAll('.friend-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const row = btn.closest('[data-fid]');
      const gid = row.dataset.gid;
      const isGuest = row.dataset.isGuest === '1';
      const f = isGuest
        ? allFriends.find(x => x.profileId === gid)
        : allFriends.find(x => x.friendshipId === row.dataset.fid);
      if (!f) return;
      openEditGuestModal(f);
    });
  });

  listEl.querySelectorAll('.friend-del-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!(await _ask(`Remove ${btn.closest('[data-fid]')?.querySelector('.friend-name')?.textContent?.trim() || 'this player'}?`, 'They are taken off your friends list. Rounds you have played together stay in History.', 'Remove player', { danger: true }))) return;
      const row = btn.closest('[data-fid]');
      const gid = row.dataset.gid;
      const fid = row.dataset.fid;
      // A cloud-connected friend: end the cloud friendship too, so the next sync doesn't re-add them.
      const cloudId = allFriends.find(x => x.profileId === gid)?.cloudPlayerId;
      if (cloudId) removeCloudFriend(cloudId).catch(e => console.warn('[cloud] remove friend:', e.code));
      backupSoon();
      if (gid) {
        await guestProfileDelete(currentUser.id, gid, fid);
      } else {
        await friendRemove(fid);
      }
      allFriends = await friendsLoad(currentUser.id);
      await renderFriendsList();
    });
  });

  // ── Re-link: enter friend's code to attach their CF profile ──────
  listEl.querySelectorAll('.friend-relink-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const row  = btn.closest('[data-fid]');
      const gid  = row.dataset.gid;
      if (!gid) return;

      // Inline prompt: replace the button row with a small code input
      const actionsDiv = btn.parentElement;
      actionsDiv.innerHTML = `
        <input id="relink-input-${gid}" maxlength="5" placeholder="THEIR CODE"
          style="width:6rem;font-family:var(--font-ui);font-size:0.85rem;
                 text-transform:uppercase;letter-spacing:0.1em;text-align:center;
                 border:1px solid var(--border);border-radius:8px;padding:0.3rem 0.4rem;
                 background:var(--surface2);color:var(--text);">
        <button id="relink-go-${gid}" class="btn btn-ghost"
          style="font-size:0.8rem;padding:0.3rem 0.6rem;">Link</button>
        <button id="relink-cancel-${gid}" class="btn btn-ghost"
          style="font-size:0.8rem;padding:0.3rem 0.5rem;color:var(--muted);">✕</button>`;

      const input    = document.getElementById(`relink-input-${gid}`);
      const goBtn    = document.getElementById(`relink-go-${gid}`);
      const cancelBtn = document.getElementById(`relink-cancel-${gid}`);

      cancelBtn.addEventListener('click', () => renderFriendsList());
      input.addEventListener('input', () => {
        input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      });

      const doRelink = async () => {
        const code = input.value.trim();
        if (code.length !== 5) return;
        goBtn.disabled = true;
        goBtn.textContent = '⏳';
        try {
          const myLocal = _cfProfileLoad() ?? await ensureCFProfile();
          if (!myLocal?.id) throw new Error('Set up your own profile first');
          const result = await _workerFetch('/friend-swap', 'POST', { myId: myLocal.id, theirCode: code });
          const cfProf = result?.them;
          if (!cfProf?.id) throw new Error('Code not found or expired');
          const rawName = (cfProf.name ?? '').trim();
          const parts   = rawName ? rawName.split(/\s+/) : [];
          await guestProfileUpdate(gid, {
            first_name:  parts[0]                   || null,
            last_name:   parts.slice(1).join(' ')   || null,
            hcp:         cfProf.handicapIndex        ?? null,
            cfProfileId: cfProf.id,
            cfAlias:     cfProf.alias,
          });
          allFriends = await friendsLoad(currentUser.id);
          await renderFriendsList();
        } catch (e) {
          goBtn.disabled = false;
          goBtn.textContent = '❌ ' + (e.message || 'Not found');
          setTimeout(() => { goBtn.textContent = 'Link'; }, 2000);
        }
      };

      input.addEventListener('keydown', e => { if (e.key === 'Enter') doRelink(); });
      goBtn.addEventListener('click', doRelink);
      input.focus();
    });
  });
}

function openEditGuestModal(f) {
  // Re-use the New Player modal in edit mode — works for both guests and real friends
  const nameParts = (f.name || '').split(' ');
  document.getElementById('game-manual-first').value  = nameParts[0] ?? '';
  document.getElementById('game-manual-last').value   = nameParts.slice(1).join(' ') ?? '';
  document.getElementById('game-manual-hcp').value    = f.hcp != null ? f.hcp : '';
  document.getElementById('game-manual-email').value  = f.email ?? '';
  document.getElementById('game-manual-chcp').value   = '';
  document.getElementById('game-manual-phcp').value   = '';
  document.getElementById('game-manual-name').value   = f.name ?? '';

  // Save-to-favourites checkbox — hidden/locked in edit mode
  const saveGuestEl = document.getElementById('game-manual-save-guest');
  if (saveGuestEl) {
    const row = saveGuestEl.closest('label') || saveGuestEl.parentElement;
    row.style.display = 'none';
    saveGuestEl.checked = true;
    saveGuestEl.disabled = true;
  }

  // Populate course select
  const crsSelect = document.getElementById('game-manual-course-select');
  if (crsSelect) {
    crsSelect.innerHTML = '<option value="">— No home course —</option>' +
      (allCourses ?? []).map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    crsSelect.value = f.home_course_id ?? '';
  }
  // Do NOT call renderNewPlayerTeeTable() here — tee section is hidden in edit mode

  // Update modal title to "Edit Player"
  const titleEl = document.querySelector('#modal-add-game-player .modal-header div');
  if (titleEl) titleEl.textContent = 'Edit Player';
  document.getElementById('btn-game-confirm-player').textContent = '✓ Save changes';

  // Hide tee section and email field — not relevant when editing a saved player
  const teeSectionEl = document.getElementById('game-manual-tee-section');
  if (teeSectionEl) { teeSectionEl.style.display = 'none'; teeSectionEl.classList.add('hidden'); }
  const emailFieldEl = document.getElementById('game-manual-email')?.closest('.field');
  if (emailFieldEl) emailFieldEl.style.display = 'none';

  // Mark modal as edit mode — guest vs real friend
  const modal = document.getElementById('modal-add-game-player');
  if (f.is_guest && f.profileId) {
    modal.dataset.editGuestId = f.profileId;
    delete modal.dataset.editRealFriendId;
  } else {
    modal.dataset.editRealFriendId = f.friendshipId || f.userId || '';
    delete modal.dataset.editGuestId;
  }
  modal.dataset.friendsMode = '1';
  delete modal.dataset.editIdx;
  modal.classList.add('open');
  document.getElementById('game-manual-first').focus();
}

document.getElementById('btn-search-friend')?.addEventListener('click', async () => {
  const query    = document.getElementById('friend-search-email').value.trim();
  const emptyEl  = document.getElementById('friend-search-empty');
  const resultEl = document.getElementById('friend-search-result');
  if (!query) return;
  hide('friend-search-result'); hide('friend-search-empty');
  // Friend search requires multi-user/Supabase — not available in local mode
  if (!MULTI_USER) {
    if (emptyEl) { emptyEl.textContent = 'Friend search is not available in local mode. Add players manually using the + button.'; emptyEl.style.display = 'block'; }
    return;
  }

  try {
    let user = null;
    if (query.startsWith('@') || !query.includes('@')) {
      user = await profileFindByUsername(query.replace(/^@/, '').toLowerCase());
    }
    if (!user && query.includes('@')) user = await profileFindByEmail(query);

    if (user && user.id !== currentUser.id) {
      // ── Existing user — send friend request ────────────────────
      const nameStr = user.share_name !== false
        ? `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim()
        : user.username ? `@${user.username}` : 'Player';
      const hcpStr = user.share_hcp !== false && user.hcp != null
        ? ` · HCP ${fmtHandicap(user.hcp)}` : '';
      document.getElementById('friend-found-name').textContent = nameStr + hcpStr;
      show('friend-search-result');
      const sendBtn = document.getElementById('btn-send-request');
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send Request';
      sendBtn.style.background = '';
      sendBtn.style.color = '';
      sendBtn.onclick = async () => {
        sendBtn.disabled = true; sendBtn.textContent = 'Sending…';
        try {
          await friendRequestSend(currentUser.id, user.id);
          hide('friend-search-result');
          document.getElementById('friend-search-email').value = '';
          document.getElementById('friend-search-empty').textContent = '✓ Friend request sent!';
          show('friend-search-empty');
        } catch (err) {
          const isDupe = err?.code === '23505' || err?.message?.includes('duplicate') || err?.message?.includes('unique');
          document.getElementById('friend-search-empty').textContent = isDupe
            ? 'Already friends or request already sent.'
            : (err.message ?? 'Could not send request.');
          show('friend-search-empty');
          sendBtn.disabled = false; sendBtn.textContent = 'Send Request';
        }
      };

    } else if (query.includes('@')) {
      // ── Not found — offer to invite ────────────────────────────
      document.getElementById('friend-found-name').textContent =
        `${query} is not on Leaderboard yet`;
      show('friend-search-result');
      const sendBtn = document.getElementById('btn-send-request');
      sendBtn.disabled = false;
      sendBtn.textContent = '📧 Send Invite Email';
      sendBtn.style.background = 'var(--green)';
      sendBtn.style.color = '#fff';
      sendBtn.onclick = async () => {
        sendBtn.disabled = true; sendBtn.textContent = 'Sending…';
        try {
          const myName = currentProfile
            ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
            : 'A friend';
          const res = await fetch('/api/invite-friend', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              inviterProfileId: currentUser.id,
              inviterName:      myName,
              recipientEmail:   query,
            }),
          });
          const json = await res.json();
          hide('friend-search-result');
          sendBtn.style.background = ''; sendBtn.style.color = '';
          document.getElementById('friend-search-email').value = '';
          document.getElementById('friend-search-empty').textContent = res.ok
            ? (json.status === 'existing_user'
                ? '✓ Friend request sent!'
                : `✓ Invite sent to ${query} — they'll get an email to join.`)
            : (json.error ?? 'Invite failed — please try again.');
          show('friend-search-empty');
        } catch (err) {
          document.getElementById('friend-search-empty').textContent = err.message ?? 'Invite failed.';
          show('friend-search-empty');
          sendBtn.disabled = false; sendBtn.textContent = '📧 Send Invite Email';
        }
      };

    } else {
      document.getElementById('friend-search-empty').textContent = 'No user found with that username.';
      show('friend-search-empty');
    }
  } catch (err) {
    document.getElementById('friend-search-empty').textContent = err.message ?? 'Search failed.';
    show('friend-search-empty');
  }
});

document.getElementById('friends-back')?.addEventListener('click', () => showHome());

// ----------------------------------------------------------------
// INVITE MODAL
// ----------------------------------------------------------------
const APP_URL = 'https://ldrbd.app';

function buildInviteMessage() {
  const myName = currentProfile?.username
    ? `@${currentProfile.username}`
    : currentProfile
      ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim() || 'A friend'
      : 'A friend';
  return `You have been invited to the Leaderboard Golf Score App by ${myName}.\n\n` +
    `Download it here: ${APP_URL}\n\n` +
    `📱 To install as an app:\n` +
    `iPhone: Open in Safari → tap Share → Add to Home Screen\n` +
    `Android: Open in Chrome → tap ⋮ → Add to Home Screen`;
}

document.getElementById('btn-open-invite')?.addEventListener('click', () => {
  const msg = buildInviteMessage();
  const btn = document.getElementById('btn-open-invite');
  navigator.clipboard.writeText(msg).then(() => {
    const orig = btn.innerHTML;
    btn.innerHTML = 'Copied!';
    btn.disabled = true;
    setTimeout(() => { btn.innerHTML = orig; btn.disabled = false; }, 2000);
  }).catch(() => {
    // Fallback: open modal so they can copy manually
    const textBox = document.getElementById('invite-text-box');
    if (textBox) textBox.value = msg;
    document.getElementById('modal-invite').classList.add('open');
  });
});

document.getElementById('invite-copy-btn')?.addEventListener('click', () => {
  const msg = buildInviteMessage();
  navigator.clipboard.writeText(msg).then(() => {
    const btn = document.getElementById('invite-copy-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy Message'; }, 2000);
  }).catch(() => {
    // Fallback: select the textarea
    const tb = document.getElementById('invite-text-box');
    if (tb) { tb.select(); document.execCommand('copy'); }
  });
});

document.getElementById('invite-sms-btn')?.addEventListener('click', () => {
  const mobile = document.getElementById('invite-mobile').value.trim();
  if (!mobile) { _tell('Please enter a mobile number.'); return; }
  const msg = buildInviteMessage();
  window.open(`sms:${mobile}?body=${encodeURIComponent(msg)}`);
  document.getElementById('modal-invite').classList.remove('open');
});

document.getElementById('invite-email-btn')?.addEventListener('click', () => {
  const email = document.getElementById('invite-email').value.trim();
  if (!email) { _tell('Please enter an email address.'); return; }
  const msg     = buildInviteMessage();
  const subject = encodeURIComponent('You\'ve been invited to Leaderboard ⛳');
  window.open(`mailto:${email}?subject=${subject}&body=${encodeURIComponent(msg)}`);
  document.getElementById('modal-invite').classList.remove('open');
});

document.getElementById('invite-whatsapp-btn')?.addEventListener('click', () => {
  const mobile = document.getElementById('invite-mobile').value.trim();
  const msg    = buildInviteMessage();
  const enc    = encodeURIComponent(msg);
  const url    = mobile
    ? `https://wa.me/${mobile.replace(/\D/g,'')}?text=${enc}`
    : `https://wa.me/?text=${enc}`;
  window.open(url, '_blank');
  document.getElementById('modal-invite').classList.remove('open');
});

document.getElementById('invite-close')?.addEventListener('click', () => {
  document.getElementById('modal-invite').classList.remove('open');
});

// ================================================================
// HISTORY
// ================================================================
async function showHistory() {
  showScreen('screen-history');
  setActiveBottomNav('nav-history');
  historyFilter = 'all';
  const sel = document.getElementById('history-format-select');
  if (sel) sel.value = 'all';
  await loadHistory();
}

async function _renderHistoryTournaments() {
  const el = document.getElementById('history-tournaments'), list = historyFilter === 'all' ? await tourneyFlow.finished() : [];
  el.innerHTML = !list.length ? '' : `<div class="section-label">Tournaments</div>${list.sort((a, b) => b.at - a.at).map(t => `
    <button type="button" class="history-card" data-code="${_esc(t.code)}"><span class="history-card-icon">${_esc(toInitials(t.name).slice(0, 2))}</span>
      <span class="history-card-body"><b>${_esc(t.name)}</b><small>${_esc(t.meta)}</small><small>${t.won ? `${_esc(t.won)} won` : 'No result'}</small></span>
      <span class="history-card-mine">${t.mine}</span><span class="history-card-chevron">›</span></button>`).join('')}`;
  el.querySelectorAll('[data-code]').forEach(b => b.addEventListener('click', () => tourneyFlow.open(b.dataset.code)));
}

async function loadHistory() {
  const listEl  = document.getElementById('history-list');
  const countEl = document.getElementById('history-count');
  listEl.innerHTML = '<div class="history-empty">Loading…</div>';
  _renderHistoryTournaments().catch(e => console.warn('[history] tournaments', e));
  try {
    const rounds   = await roundsLoadHistory(currentUser.id);
    // Every game in the app, and any older ones you have rounds of, with the ones that share a name together
    const historyGame = r => { const f = r.game_format; return f === 'groupscramble' ? 'texas' : f; };
    const sel = document.getElementById('history-format-select');
    const names = new Map([...GAMES.map(g => g.format), ...rounds.map(historyGame)].map(f => [f, f === 'texas' ? 'Scramble' : fmtLabel(f).replace(/^(Pairs|Team)\s*—\s*/, '')]));
    sel.innerHTML = `<option value="all">All games</option>${[...names].sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => `<option value="${_esc(v)}">${_esc(t)}</option>`).join('')}`;
    if (!names.has(historyFilter)) historyFilter = 'all';
    sel.value = historyFilter;
    const filtered = historyFilter === 'all' ? rounds : rounds.filter(r => historyGame(r) === historyFilter);
    countEl.textContent = `${filtered.length} round${filtered.length !== 1 ? 's' : ''}`;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-card">${logoSvg(56, true)}<b>${rounds.length ? 'No rounds of this game' : 'No rounds yet'}</b>
        <p>${rounds.length ? 'Choose another game above to see your other rounds.' : 'Completed rounds will appear here.'}</p>
        ${rounds.length ? '' : '<button class="btn btn-primary btn-full" type="button" id="history-start">Start a round</button>'}</div>`;
      document.getElementById('history-start')?.addEventListener('click', () => showHome());
      return;
    }
    listEl.innerHTML = filtered.map(r => {
      let state = r.game_state;
      if (typeof state === 'string') { try { state = JSON.parse(state); } catch { state = null; } }
      const groups = state?.allGroupStates?.length ? state.allGroupStates : state ? [state] : [];
      let outcome = '', head = '', headLabel = '';   // the winner's score is the headline; yours goes underneath
      try {
        if (state) {
          const res = _roundResult(mergeGroupStates(groups, state), groups);
          outcome = res.label === 'Winner' ? `${res.name} won${res.how ? ` ${res.how}` : ''}` : res.label === 'Tied' ? `${res.name} tied` : res.label === 'Draw' && res.name !== 'All square' ? `${res.name} drew` : res.name;
          const mine = _myResult(state), won = res.label === 'Winner', team = isBestTwoTeam(state) || _isTeamScramble(state);
          const score = res.value === '' ? '' : _scoreTxt(res.value, res.unit);
          if (state.tourn)                          [head, headLabel] = [mine, mine && 'You'];
          else if (won || res.label === 'Tied')     [head, headLabel] = [score, res.label];
          else if (team)                            [head, headLabel] = [score, 'Team'];
          else if (res.rows.length === 1)           [head, headLabel] = [score, mine ? 'You' : ''];
          else                                      head = score;
          if (mine && won && !state.tourn && !team && !_iWon(state, res)) outcome += _isMatchFormat(state) || state.format === 'rowan' ? `, you ${mine.toLowerCase()}` : `, you had ${mine}`;
          if (state.tourn) outcome = `${state.tourn.name}, round ${state.tourn.round}, ${state.tourn.cup ? 'match' : 'group'} ${state.tourn.group.slice(1)}`;
        }
      } catch (e) { console.warn('[history] result', e); }
      const code = state?.gameCode ? ` · ${_esc(state.gameCode)}` : '';
      return `
        <div class="history-card" data-rid="${r.id}">
          <div class="history-card-icon">${_courseInitials(r.course_name)}</div>
          <div class="history-card-body">
            <b>${_esc(r.course_name ?? '--')}</b>
            <small>${_shortDate(state?.gameDate ?? r.played_at ?? r.completed_at ?? r.started_at)} · ${_esc(state ? _gameTitle(state) : fmtLabel(r.game_format))}${code}</small>
            <small>${_esc(outcome)}</small>
          </div>
          <div class="history-card-mine">${head !== '' ? `<small>${headLabel}</small>${head}` : ''}</div>
          <div class="history-card-chevron">›</div>
        </div>`;
    }).join('');
    listEl.querySelectorAll('.history-card').forEach(item => {
      const openRound = () => {
        try {
          showHistoryDetail(item.dataset.rid, filtered);
        } catch(err) {
          console.error('[history] showHistoryDetail failed:', err);
          _tell('Could not open round: ' + (err.message ?? err));
        }
      };
      // touchstart for instant response on iOS
      item.addEventListener('touchstart', (e) => {
        e.currentTarget._touchMoved = false;
      }, { passive: true });
      item.addEventListener('touchmove', (e) => {
        e.currentTarget._touchMoved = true;
      }, { passive: true });
      item.addEventListener('touchend', (e) => {
        if (!e.currentTarget._touchMoved) {
          e.preventDefault();
          openRound();
        }
      }, { passive: false });
      item.addEventListener('click', (e) => {
        if (e.sourceCapabilities?.firesTouchEvents) return;
        openRound();
      });
    });
  } catch (err) { listEl.innerHTML = `<div class="history-empty">${err.message}</div>`; }
}

document.getElementById('history-format-select')?.addEventListener('change', e => {
  historyFilter = e.target.value;
  loadHistory();
});
document.getElementById('history-back')?.addEventListener('click', () => showHome());

function showHistoryDetail(rid, rounds) {
  const r = rounds.find(x => x.id === rid);
  if (!r) { console.error('[history] round not found for id:', rid); return; }

  let state = r.game_state;
  if (typeof state === 'string') {
    try { state = JSON.parse(state); } catch(e) { console.error('[history] parse failed:', e); state = null; }
  }
  document.getElementById('hd-title').textContent = r.course_name ?? '--';
  document.getElementById('hd-meta').textContent  = [state ? _gameTitle(state) : fmtLabel(r.game_format), r.tee_name ? `${r.tee_name} tees` : '',
    _shortDate(state?.gameDate ?? r.played_at ?? r.completed_at ?? r.started_at), state?.gameCode].filter(Boolean).join(' · ');

  // Clear tabs back to default (leaderboard visible)
  document.getElementById('hd-tab-leaderboard').style.display = '';
  document.getElementById('hd-tab-scorecard').style.display   = 'none';
  document.querySelectorAll('.hd-tab-btn').forEach((btn, i) => {
    const isFirst = i === 0;
    btn.classList.toggle('active', isFirst);
  });

  if (!state) {
    document.getElementById('hd-result').innerHTML      = '';
    document.getElementById('hd-leaderboard').innerHTML = '<div style="color:var(--muted);padding:1rem;">No data saved for this round.</div>';
    document.getElementById('hd-scorecard').innerHTML   = '';
    document.getElementById('hd-side-comps').innerHTML  = '';
    document.getElementById('hd-sc-mode-row').classList.add('hidden');
    document.getElementById('hd-sc-groups').classList.add('hidden');
  } else {
    const allStates = state.allGroupStates?.length ? state.allGroupStates : [state];
    const merged    = mergeGroupStates(allStates, state);
    const fmt       = merged.format;
    const res       = _roundResult(merged, allStates);
    document.getElementById('hd-result').innerHTML = `
      <div class="res-lbl"><small>${res.label}${res.how ? ` ${res.how}` : ''}</small><b>${_esc(res.name)}</b></div>
      ${res.value !== '' ? `<div class="res-val"><b>${res.value}</b><small>${res.unit}</small></div>` : ''}`;

    // ── LD/NTP side competition results ─────────────────────────────
    const ldData  = buildSideCompResults(allStates, 'ld');
    const ntpData = buildSideCompResults(allStates, 'ntp');
    const sideEl  = document.getElementById('hd-side-comps');
    if (ldData.holes.length || ntpData.holes.length) {
      const rowsFor = (data, kind) => data.holes.map(holeNum => {
        const res = data.byHole[holeNum];
        const icon = kind === 'ld' ? '🏌️' : '🎯';
        return `<div style="display:flex;align-items:center;justify-content:space-between;
                            padding:0.55rem 0.85rem;border-bottom:1px solid var(--border);">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:1.1rem;">${icon}</span>
            <span style="font-family:var(--font-ui);font-weight:700;
                         font-size:0.95rem;color:var(--muted2);">Hole ${holeNum}</span>
          </div>
          ${res
            ? `<div style="text-align:right;">
                <span style="font-family:var(--font-ui);font-weight:800;font-size:1.05rem;">${res.playerName}</span>
                <span style="color:${kind === 'ld' ? 'var(--gold)' : 'var(--blue)'};font-weight:800;margin-left:6px;">
                  ${kind === 'ld' ? `${res.yards} yds` : `${res.cm} cm`}
                </span>
              </div>`
            : `<span style="color:var(--muted);font-size:0.85rem;">Not marked</span>`}
        </div>`;
      }).join('');

      sideEl.innerHTML = `
        <div style="background:var(--surface2);border:1px solid var(--border);
                    border-radius:var(--radius-sm);overflow:hidden;margin-bottom:0.5rem;">
          ${ldData.holes.length ? `
            <div style="padding:0.5rem 0.85rem;background:rgba(6,122,69,0.08);
                        font-size:0.75rem;font-weight:800;letter-spacing:0.08em;
                        text-transform:uppercase;color:var(--gold);">Longest Drive</div>
            ${rowsFor(ldData, 'ld')}` : ''}
          ${ntpData.holes.length ? `
            <div style="padding:0.5rem 0.85rem;background:rgba(91,163,217,0.08);
                        font-size:0.75rem;font-weight:800;letter-spacing:0.08em;
                        text-transform:uppercase;color:var(--blue);">Nearest the Pin</div>
            ${rowsFor(ntpData, 'ntp')}` : ''}
        </div>`;
    } else {
      sideEl.innerHTML = '';
    }

    // ── Leaderboard ──────────────────────────────────────────────────
    const lbEl    = document.getElementById('hd-leaderboard');
    const isStroke  = fmt === 'stroke';
    const isTexas   = fmt === 'texas';
    const isMatch   = ['match','betterball','csm','foursomes','greensomes'].includes(fmt);
    const isSkins   = fmt === 'skins';
    const isItc     = fmt === 'itc';
    const isBest2   = fmt === 'best2';
    const texasSbFmt = isTexas && (state.texasScoringFmt ?? 'stableford') === 'stableford';
    const scoreLabel = isTexas  ? (texasSbFmt ? 'Pts'   : 'Gross')
                     : isStroke ? 'Net'
                     : isSkins  ? 'Skins'
                     : 'Pts';

    const TEAM_PAIR_FORMATS = ['betterball','csm','foursomes','greensomes','best2','texas'];
    if (allStates.length === 1 && !r.tournament_id && !state.tournamentId && !state._hubTournamentCode && _renderBoard(lbEl, allStates[0])) {
      // One group: same hole-by-hole board as during the round
    } else if (TEAM_PAIR_FORMATS.includes(fmt)) {
      // Match-type pairs formats → hole-by-hole view (same as live leaderboard)
      if (isMatch) {
        const gs = allStates[0] ?? merged;
        lbEl.innerHTML = buildMatchLeaderboard(gs);
      } else {
        // Non-match pairs (best2, texas) — summary table
        const rows = allStates.filter(s => s?.names).map((s, i) => {
          const teamName  = s.teamName ?? `Team ${s.groupNumber ?? i + 1}`;
          const holesPlayed = s.log?.length ?? 0;
          let score;
          if (isTexas)      score = texasSbFmt ? (s.texasPts ?? 0) : (s.grossTotal ?? 0);
          else if (isBest2) score = s.groupTotal ?? 0;
          // Build per-player score breakdown for display
          const playerScores = (s.names ?? []).map((nm, pi) => {
            let playerScore;
            if (isTexas) {
              // Texas: no per-player score — show names only
              playerScore = null;
            } else if (isBest2) {
              // best2: sum of net scores per player across played holes
              let netSum = 0;
              (s.log ?? []).forEach(entry => {
                const gross = entry.grosses?.[pi];
                if (gross != null) {
                  const hcp   = s.playingHandicaps?.[pi] ?? 0;
                  const shots = indivStrokesOnHole(hcp, entry.si);
                  netSum += gross - shots;
                }
              });
              playerScore = holesPlayed > 0 ? netSum : null;
            }
            return { initials: toInitials(nm), score: playerScore };
          });
          return { rank: i + 1, label: teamName, sub: null, score, thru: holesPlayed, isLead: i === 0, playerScores };
        });
        const numRows = rows.filter(r => typeof r.score === 'number');
        const strRows = rows.filter(r => typeof r.score !== 'number');
        numRows.sort((a, b) => (isTexas && !texasSbFmt) ? a.score - b.score : b.score - a.score);
        const sorted = [...numRows, ...strRows].map((r, i) => ({ ...r, rank: i + 1, isLead: i === 0 }));
        lbEl.innerHTML = buildLeaderboardTable(sorted, scoreLabel);
      }
    } else {
      // Individual formats — per-player rows from merged state
      const rows = buildMultiGroupLeaderboard(allStates);
      if (!rows.length) {
        lbEl.innerHTML = '<div style="padding:1rem;color:var(--muted);">No scores recorded.</div>';
      } else {
        lbEl.innerHTML = buildLeaderboardTable(
          rows.map((row, i) => {
            let score;
            if (isStroke)    score = row.net ?? '--';
            else if (isMatch) score = row.pts != null ? (row.pts > 0 ? `${row.pts} Up` : row.pts < 0 ? `${Math.abs(row.pts)} Down` : 'All Sq') : 'All Sq';
            else              score = row.pts ?? '--';
            return { rank: i + 1, label: row.name, sub: null, score, thru: row.holesPlayed, isLead: i === 0 };
          }),
          scoreLabel
        );
      }
    }

    // ── Scorecard (vertical, swipeable groups) ───────────────────────
    const modes    = scorecardModesFor(fmt, state);
    const modeRow  = document.getElementById('hd-sc-mode-row');
    const groupsEl = document.getElementById('hd-sc-groups');

    let hdScMode  = modes[0];
    let hdScGroup = 0;

    const groups = [...allStates].sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0));

    const renderHdScorecard = () => {
      const g     = groups[hdScGroup] ?? groups[0];
      const sc    = buildVerticalScorecard(g, hdScMode);
      document.getElementById('hd-scorecard').innerHTML = sc;
    };

    if (modes.length > 1) {
      modeRow.classList.remove('hidden');
      modeRow.querySelectorAll('.hd-sc-mode-btn').forEach(btn => {
        const inModes = modes.includes(btn.dataset.mode);
        btn.style.display = inModes ? '' : 'none';
        if (!inModes) return;
        btn.onclick = () => {
          hdScMode = btn.dataset.mode;
          modeRow.querySelectorAll('.hd-sc-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === hdScMode));
          renderHdScorecard();
        };
        btn.classList.toggle('active', btn.dataset.mode === hdScMode);
      });
    } else {
      modeRow.classList.add('hidden');
    }

    if (groups.length > 1) {
      groupsEl.classList.remove('hidden');
      groupsEl.style.display = 'flex';
      groupsEl.innerHTML = groups.map((g, i) => `
        <button type="button" class="hd-grp-btn${i === 0 ? ' active' : ''}" data-idx="${i}">
          Group ${g.groupNumber ?? i + 1}
        </button>`).join('');
      groupsEl.querySelectorAll('.hd-grp-btn').forEach(btn => {
        btn.onclick = () => {
          hdScGroup = parseInt(btn.dataset.idx);
          groupsEl.querySelectorAll('.hd-grp-btn').forEach(b => b.classList.toggle('active', parseInt(b.dataset.idx) === hdScGroup));
          renderHdScorecard();
        };
      });
    } else {
      groupsEl.classList.add('hidden');
      groupsEl.style.display = 'none';
    }

    renderHdScorecard();
  }

  // ── Tab switching ─────────────────────────────────────────────────
  document.querySelectorAll('.hd-tab-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.hd-tab-btn').forEach(b => {
        const active = b === btn;
        b.classList.toggle('active', active);
      });
      const targetId = btn.dataset.tab;
      ['hd-tab-leaderboard','hd-tab-scorecard'].forEach(id => {
        document.getElementById(id).style.display = id === targetId ? '' : 'none';
      });
    };
  });

  // ── Delete button ─────────────────────────────────────────────────
  const delBtn = document.getElementById('btn-delete-round');
  if (delBtn) {
    delBtn.disabled = false; delBtn.textContent = 'Delete round';
    delBtn.onclick = async () => {
      if (!(await _ask('Delete this round?', 'It is removed from History for good. This can’t be undone.', 'Delete round', { danger: true }))) return;
      await showHistory();
      try {
        await roundDelete(r.id);
        await loadHistory();
      } catch (err) {
        _tell('Could not delete round: ' + err.message);
      }
    };
  }

  // ── Add group results button ───────────────────────────────────────
  const addGroupBtn = document.getElementById('btn-add-group-results');
  if (addGroupBtn && state) {
    addGroupBtn.onclick = () => openCombineModal(state, r.id, rounds);
  }

  // Live leaderboard button removed — live URL only available in Organiser Admin

  // ── Import All Group Scores button ────────────────────────────────
  const importBtn = document.getElementById('btn-import-group-scores');
  if (importBtn) {
    const importCode = state?.gameCode ?? null;
    if (importCode) {
      importBtn.style.display = '';
      importBtn.textContent = `Import all group scores · ${importCode}`;
      importBtn.onclick = async () => {
        importBtn.disabled = true;
        importBtn.textContent = 'Importing…';
        try {
          const WORKER = 'https://leaderboardsync.sw-77d.workers.dev';
          const resp = await fetch(`${WORKER}/scores/${importCode}`);
          if (!resp.ok) {
            const body = await resp.json().catch(() => ({}));
            throw new Error(body.error ?? `HTTP ${resp.status}`);
          }
          const data = await resp.json();
          const fetchedRounds = data.rounds ?? [];
          if (!fetchedRounds.length) {
            _tell('No scores found online for this game code.');
            importBtn.disabled = false;
            importBtn.textContent = `Import all group scores · ${importCode}`;
            return;
          }

          // Convert each worker round into a minimal game-state compatible object
          // worker round: { round, group, players: [{name, hcp, scores, nets, grossTotal, netTotal, pts, total}] }
          const isStroke = (state?.format ?? state?.scoring ?? '') === 'stroke';
          const newAllGroupStates = fetchedRounds.map((wr, gi) => {
            const players = wr.players ?? [];
            const names  = players.map(p => p.name);
            const hdcps  = players.map(p => p.hcp ?? 0);
            // Rebuild a minimal log from per-hole scores
            const holeCount = players[0]?.scores?.length ?? 0;
            const log = [];
            for (let h = 0; h < holeCount; h++) {
              const grosses = players.map(p => p.scores?.[h] ?? 0);
              const nets    = players.map((p, pi) => p.nets?.[h] ?? grosses[pi] ?? 0);
              log.push({ grosses, nets, holePts: players.map(() => 0) });
            }
            return {
              names,
              hdcps,
              log,
              groupNumber: gi + 1,
              format:  state?.format  ?? state?.scoring ?? '',
              scoring: state?.scoring ?? state?.format  ?? '',
              gameCode: importCode,
              _imported: true,
              _groupId: wr.group,
            };
          });

          // Merge into current state: update allGroupStates
          const updatedState = {
            ...(state ?? {}),
            allGroupStates: newAllGroupStates,
            gameCode: importCode,
          };

          // Save back via roundSaveState — preserves status, just updates game_state
          await roundSaveState(r.id, updatedState);

          // Re-fetch rounds and re-render detail
          const freshRounds = await roundsLoadHistory(currentUser?.id ?? null);
          importBtn.disabled = false;
          showHistoryDetail(r.id, freshRounds);
          _tell(`Imported ${newAllGroupStates.length} group(s) from online leaderboard.`);
        } catch (e) {
          console.error('[import-scores]', e);
          _tell('Import failed: ' + (e.message ?? e));
          importBtn.disabled = false;
          importBtn.textContent = `Import all group scores · ${importCode}`;
        }
      };
    } else {
      importBtn.style.display = 'none';
    }
  }

  const hShareBtn = document.getElementById('hd-share-btn');
  if (hShareBtn) {
    const titleStr2 = `${r.course_name ?? 'Golf'} · ${fmtLabel(r.game_format)}`;
    const groups    = state?.allGroupStates?.length ? state.allGroupStates : [state];
    // The page behind a link shows one group's board
    const canLink   = !!state && groups.length === 1 && !r.tournament_id && !state.tournamentId && !state._hubTournamentCode && !!boardModel(groups[0], _boardNames(groups[0]));
    hShareBtn.style.display = state ? '' : 'none';
    hShareBtn.onclick = async () => {
      const choice = await showShareOptions({ link: canLink });
      if (choice === 'image') {
        await shareScorecardImage(mergeGroupStates(groups, state), titleStr2);
      } else if (choice === 'link') {
        const url = await _roundLink(r, groups[0]);
        if (navigator.share) {
          try { await navigator.share({ title: titleStr2, url }); } catch {}
        } else {
          try {
            await navigator.clipboard.writeText(url);
            hShareBtn.textContent = 'Copied';
            setTimeout(() => { hShareBtn.textContent = 'Share'; }, 2000);
          } catch { _tell('The link couldn’t be copied. Try sharing the round as an image.'); }
        }
      }
    };
  }

  showScreen('screen-history-detail');
}

// A link that carries the finished round itself, so it opens for people without the app
async function _roundLink(r, gs) {
  const { label, how, name, value, unit } = _roundResult(gs, [gs]);
  return `${location.origin}/view#${await packRound({
    v: 1, course: r.course_name ?? '', title: _gameTitle(gs), tee: r.tee_name ?? '',
    date: _shortDate(gs.gameDate ?? r.played_at ?? r.completed_at ?? r.started_at),
    result: { label, how, name, value, unit },
    sides: gs.names?.length === 4 ? [_sideName(gs, 0), _sideName(gs, 1)] : [], state: slimState(gs),
  })}`;
}

document.getElementById('history-detail-back')?.addEventListener('click', () => showHistory());

// ================================================================
// COURSE WIZARD
// ================================================================
function openCourseWizard(courseId) {
  const theirs = allCourses.find(c => c.id === courseId && (c.catalogue || c.provisional));   // changed by making a copy
  cwiz.courseId = theirs ? null : courseId;
  cwiz.tees     = [];
  cwiz.holes    = Array.from({ length: 18 }, () => ({ par: 4, si: {} }));
  cwiz.holeIdx  = 0;

  if (courseId) {
    const course = allCourses.find(c => c.id === courseId);
    if (course) {
      document.getElementById('cwiz-name').value     = course.name;
      document.getElementById('cwiz-location').value = course.location ?? '';
      if (theirs) document.getElementById('cwiz-name').value = `${course.name} (my version)`;
      cwiz.name = document.getElementById('cwiz-name').value; cwiz.location = course.location ?? '';
      cwiz.tees = (course.tees ?? []).map(t => ({
        name: t.name, color: t.color,
        courseRating: t.courseRating ?? null,
        slopeRating:  t.slopeRating  ?? null,
        yards:        t.yards        ?? Array(18).fill(null),
        par:          t.par,
      }));
      cwiz.holes = Array.from({ length: 18 }, (_, i) => {
        const si = {}; course.tees?.forEach(t => { si[t.name] = t.si[i]; });
        return { par: course.tees?.[0]?.par?.[i] ?? 4, si, was: course.tees?.[0]?.par?.[i] ?? 4 };
      });
      document.getElementById('cwiz-title').textContent = theirs ? 'Make your own version' : 'Edit Course';
    }
  } else {
    document.getElementById('cwiz-name').value     = '';
    document.getElementById('cwiz-location').value = '';
    document.getElementById('cwiz-title').textContent = 'Add Course';
    cwiz.name = ''; cwiz.location = '';
  }

  // Ensure save button shows normal label (may have been changed by library-edit flow)
  const saveBtnNormal = document.getElementById('cwiz-save-btn');
  if (saveBtnNormal) saveBtnNormal.textContent = 'SAVE COURSE';
  cwiz.libraryEdit = false; cwiz.libraryId = null;

  renderCwizTeesList();
  document.getElementById('modal-course-wizard').classList.add('open');
  show('cwiz-phase-name'); hide('cwiz-phase-holes'); hide('cwiz-phase-review');
  updateCwizStartBtn();
}

// ── Open course wizard pre-populated from a Course Library entry (suggest-edit flow) ──
function _openCourseWizardFromLibrary(course, libraryId) {
  // Mark this as a library-edit so the save handler submits rather than stores locally
  cwiz.courseId    = null;          // no local ID yet
  cwiz.libraryEdit = true;
  cwiz.libraryId   = libraryId;
  cwiz.returnTo    = 'profile';     // return to profile after submit
  cwiz.name        = course.name ?? '';
  cwiz.location    = course.location ?? '';

  document.getElementById('cwiz-name').value     = cwiz.name;
  document.getElementById('cwiz-location').value = cwiz.location;
  document.getElementById('cwiz-title').textContent = 'Suggest Edit';

  // Pre-populate tees from library course object
  cwiz.tees = (course.tees ?? []).map(t => ({
    name:         t.name  ?? '',
    color:        t.color ?? null,
    courseRating: t.courseRating ?? null,
    slopeRating:  t.slopeRating  ?? null,
    yards:        t.yards        ?? Array(18).fill(null),
    par:          t.par,
  }));

  // Pre-populate holes (par + SI per tee) from first tee's par array
  cwiz.holes = Array.from({ length: 18 }, (_, i) => {
    const si = {};
    (course.tees ?? []).forEach(t => { si[t.name] = (t.si ?? [])[i] ?? 1; });
    return { par: (course.tees?.[0]?.par ?? [])[i] ?? 4, si, was: (course.tees?.[0]?.par ?? [])[i] ?? 4 };
  });

  // Relabel save button for the suggest-edit context
  const saveBtn = document.getElementById('cwiz-save-btn');
  if (saveBtn) saveBtn.textContent = 'SUBMIT EDIT';

  renderCwizTeesList();
  document.getElementById('modal-course-wizard').classList.add('open');
  show('cwiz-phase-name'); hide('cwiz-phase-holes'); hide('cwiz-phase-review');
  updateCwizStartBtn();
}

function renderCwizTeesList() {
  const TEE_PALETTE = Object.entries(TEE_COLOURS).map(([k, hex]) => ({ name: k[0].toUpperCase() + k.slice(1), color: k, hex }));

  const on = (t, p) => readColour(t.color, t.name).names.includes(p.color);
  const listEl = document.getElementById('cwiz-tees-list');
  if (!cwiz.tees.length) {
    listEl.innerHTML = '<div style="font-size:0.72rem;color:var(--muted);">Add at least one tee box</div>'; return;
  }
  listEl.innerHTML = cwiz.tees.map((t, i) => `
    <div class="tee-block" style="margin-bottom:0.85rem;background:var(--surface2,#f3f7f4);border:1px solid var(--border,rgba(255,255,255,0.12));border-radius:0.6rem;padding:0.6rem 0.7rem;">
      <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem;">
        <div style="width:16px;height:16px;border-radius:50%;background:${readColour(t.color, t.name).hexes[0] ?? 'transparent'};flex-shrink:0;border:1.5px solid #5f7267;"></div>
        <input type="text" value="${t.name}" data-name="${i}" placeholder="Tee name (e.g. Yellow, Red…)"
          style="flex:1;background:#fff;border:1px solid #ccc;border-radius:0.4rem;
                 padding:0.35rem 0.6rem;color:#111;font-size:0.9rem;">
        <button class="btn btn-ghost" style="font-size:0.72rem;padding:2px 8px;flex-shrink:0;" data-del="${i}">✕</button>
      </div>
      <div style="display:flex;gap:0.5rem;margin-bottom:0.5rem;">
        <label style="flex:1;font-size:0.65rem;color:var(--muted);">Course Rating
          <input type="number" step="0.1" min="50" max="85" value="${t.courseRating ?? ''}" data-rating="${i}"
            placeholder="e.g. 71.2"
            style="display:block;width:100%;margin-top:2px;background:#fff;border:1px solid #ccc;border-radius:0.4rem;padding:0.3rem 0.5rem;color:#111;font-size:0.88rem;">
        </label>
        <label style="flex:1;font-size:0.65rem;color:var(--muted);">Slope Rating
          <input type="number" step="1" min="55" max="155" value="${t.slopeRating ?? ''}" data-slope="${i}"
            placeholder="e.g. 124"
            style="display:block;width:100%;margin-top:2px;background:#fff;border:1px solid #ccc;border-radius:0.4rem;padding:0.3rem 0.5rem;color:#111;font-size:0.88rem;">
        </label>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;" data-palette="${i}">
        ${TEE_PALETTE.map(p => `
          <button data-swatch="${i}" data-swcolor="${p.color}" data-swname="${p.name}" title="${p.name}" aria-label="${p.name}" aria-pressed="${on(t, p)}"
            style="width:28px;height:28px;border-radius:50%;background:${p.hex};border:1.5px solid #5f7267;${on(t, p) ? 'box-shadow:0 0 0 2px #fff,0 0 0 5px var(--ink);' : ''}cursor:pointer;flex-shrink:0;"></button>
        `).join('')}
      </div>
    </div>`).join('');

  listEl.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', () => { cwiz.tees.splice(parseInt(btn.dataset.del), 1); renderCwizTeesList(); updateCwizStartBtn(); });
  });
  listEl.querySelectorAll('[data-name]').forEach(inp => {
    inp.addEventListener('input', e => { cwiz.tees[parseInt(e.target.dataset.name)].name = e.target.value; updateCwizStartBtn(); });
  });
  listEl.querySelectorAll('[data-rating]').forEach(inp => {
    inp.addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      cwiz.tees[parseInt(e.target.dataset.rating)].courseRating = isNaN(v) ? null : v;
    });
  });
  listEl.querySelectorAll('[data-slope]').forEach(inp => {
    inp.addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      cwiz.tees[parseInt(e.target.dataset.slope)].slopeRating = isNaN(v) ? null : v;
    });
  });
  listEl.querySelectorAll('[data-swatch]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = parseInt(btn.dataset.swatch);
      cwiz.tees[i].color = btn.dataset.swcolor;
      // Auto-fill name if still empty
      if (!cwiz.tees[i].name) cwiz.tees[i].name = btn.dataset.swname;
      renderCwizTeesList(); updateCwizStartBtn();
    });
  });
}

function updateCwizStartBtn() {
  const btn       = document.getElementById('cwiz-start-holes-btn');
  const name      = document.getElementById('cwiz-name')?.value.trim();
  const teesOk    = cwiz.tees.length > 0 && cwiz.tees.every(t => t.name.trim().length > 0);
  const disabled  = !name || !teesOk;
  if (btn) { btn.disabled = disabled; btn.style.opacity = disabled ? '0.4' : '1'; }
}

document.getElementById('cwiz-name')?.addEventListener('input', e => { cwiz.name = e.target.value.trim(); updateCwizStartBtn(); });
document.getElementById('cwiz-location')?.addEventListener('input', e => { cwiz.location = e.target.value.trim(); });

document.getElementById('cwiz-add-tee-btn')?.addEventListener('click', () => {
  // Pick a default colour that hasn't been used yet
  const defaultColors = ['yellow', 'white', 'red', 'blue', 'black', 'gold', 'green', 'silver'];
  const usedColors    = new Set(cwiz.tees.flatMap(t => readColour(t.color, t.name).names));
  const color         = defaultColors.find(c => !usedColors.has(c)) ?? null;
  cwiz.tees.push({ name: '', color });
  renderCwizTeesList(); updateCwizStartBtn();
  // Focus the new name input
  const inputs = document.querySelectorAll('#cwiz-tees-list [data-name]');
  inputs[inputs.length - 1]?.focus();
});

document.getElementById('cwiz-start-holes-btn')?.addEventListener('click', () => {
  cwiz.holeIdx = 0;
  hide('cwiz-phase-name'); show('cwiz-phase-holes');
  renderCwizHole();
});

function renderCwizHole() {
  const h = cwiz.holeIdx;
  document.getElementById('cwiz-hole-num').textContent = h + 1;
  const dots = document.getElementById('cwiz-prog-dots');
  dots.innerHTML = Array.from({ length: 18 }, (_, i) => {
    const bg   = i < h ? 'var(--green)' : i === h ? 'var(--gold)' : 'rgba(255,255,255,0.1)';
    const size = i === h ? '10px' : '7px';
    return `<div style="width:${size};height:${size};border-radius:50%;background:${bg};flex-shrink:0;cursor:pointer;" data-jump="${i}"></div>`;
  }).join('');
  dots.querySelectorAll('[data-jump]').forEach(d => {
    d.addEventListener('click', () => { saveCwizHole(); cwiz.holeIdx = parseInt(d.dataset.jump); renderCwizHole(); });
  });

  const parBtns = document.getElementById('cwiz-par-btns');
  parBtns.innerHTML = [3,4,5].map(p =>
    `<button class="si-btn${cwiz.holes[h].par === p ? ' selected' : ''}" data-par="${p}">Par ${p}</button>`
  ).join('');
  parBtns.querySelectorAll('[data-par]').forEach(btn => {
    btn.addEventListener('click', () => {
      cwiz.holes[h].par = parseInt(btn.dataset.par);
      parBtns.querySelectorAll('.si-btn').forEach(b => b.classList.toggle('selected', parseInt(b.dataset.par) === cwiz.holes[h].par));
    });
  });

  const siSec = document.getElementById('cwiz-si-sections');
  siSec.innerHTML = cwiz.tees.map(t => `
    <div style="margin-bottom:0.85rem;">
      <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.4rem;">
        <div style="width:12px;height:12px;border-radius:50%;background:${readColour(t.color, t.name).hexes[0] ?? 'transparent'};border:1px solid #5f7267;flex-shrink:0;"></div>
        <div style="font-size:0.6rem;letter-spacing:0.2em;text-transform:uppercase;color:var(--muted);">
          ${t.name} Tee -- SI <span style="color:var(--gold);">${cwiz.holes[h].si[t.name] ?? '?'}</span>
        </div>
      </div>
      <div class="si-picker">
        ${Array.from({ length: 18 }, (_, i) => {
          const n = i + 1;
          const isCur  = cwiz.holes[h].si[t.name] === n;
          const isUsed = Object.entries(cwiz.holes).some(([k, v]) => parseInt(k) !== h && v.si[t.name] === n);
          return `<button class="si-btn${isCur ? ' selected' : isUsed ? ' used' : ''}" data-tee="${t.name}" data-si="${n}">${n}</button>`;
        }).join('')}
      </div>
    </div>`).join('');

  siSec.querySelectorAll('[data-si]').forEach(btn => {
    btn.addEventListener('click', () => {
      cwiz.holes[h].si[btn.dataset.tee] = parseInt(btn.dataset.si);
      renderCwizHole();
    });
  });

  const backBtn = document.getElementById('cwiz-hole-back-btn');
  if (backBtn) backBtn.disabled = h === 0;
  const nextBtn = document.getElementById('cwiz-hole-next-btn');
  if (nextBtn) nextBtn.textContent = h < 17 ? 'Next →' : 'Review →';
}

function saveCwizHole() {
  // SI values are saved live via click handlers
}

document.getElementById('cwiz-hole-next-btn')?.addEventListener('click', () => {
  const h = cwiz.holeIdx;
  const allSet = cwiz.tees.every(t => cwiz.holes[h].si[t.name] > 0);
  if (!allSet) { _tell('Please set the SI for all tees before continuing.'); return; }
  if (h < 17) { cwiz.holeIdx++; renderCwizHole(); }
  else { hide('cwiz-phase-holes'); show('cwiz-phase-review'); renderCwizReview(); }
});

document.getElementById('cwiz-hole-back-btn')?.addEventListener('click', () => {
  if (cwiz.holeIdx > 0) { cwiz.holeIdx--; renderCwizHole(); }
});

function renderCwizReview() {
  const total = cwiz.holes.reduce((s, h) => s + h.par, 0);
  document.getElementById('cwiz-review-par').textContent = total;
  document.getElementById('cwiz-review-grid').innerHTML = cwiz.holes.map((h, i) => `
    <div style="background:var(--surface2);border:1px solid var(--border);border-radius:5px;padding:3px 2px;text-align:center;cursor:pointer;"
      data-jump="${i}">
      <div style="font-size:0.42rem;color:var(--muted);">H${i+1}</div>
      <div style="font-family:var(--font-ui);font-size:0.92rem;font-weight:700;">${cwiz.tees[0]?.name ? (cwiz.holes[i].si[cwiz.tees[0].name] ?? '?') : '?'}</div>
      <div style="font-size:0.48rem;color:var(--muted);">P${h.par}</div>
    </div>`).join('');
  document.getElementById('cwiz-review-grid').querySelectorAll('[data-jump]').forEach(el => {
    el.addEventListener('click', () => {
      cwiz.holeIdx = parseInt(el.dataset.jump);
      hide('cwiz-phase-review'); show('cwiz-phase-holes');
      renderCwizHole();
    });
  });
}

document.getElementById('cwiz-redo-btn')?.addEventListener('click', () => {
  cwiz.holeIdx = 0; hide('cwiz-phase-review'); show('cwiz-phase-holes'); renderCwizHole();
});

document.getElementById('cwiz-save-btn')?.addEventListener('click', async () => {
  const btn = document.getElementById('cwiz-save-btn');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const tees = cwiz.tees.map(t => ({
      name:         t.name,
      color:        t.color,
      courseRating: t.courseRating ?? null,
      slopeRating:  t.slopeRating  ?? null,
      yards:        t.yards        ?? Array(18).fill(null),
      si:           cwiz.holes.map(h => h.si[t.name] ?? 1),
      par:          cwiz.holes.map((h, i) => (h.par === h.was ? t.par?.[i] ?? h.par : h.par)), // a tee keeps its own par on a hole that wasn't changed
    }));
    if (cwiz.libraryEdit && cwiz.libraryId) {
      // Suggest-edit flow: save temporarily, submit as pending, then delete local copy
      const tmpId = await courseSave({
        id: undefined, name: cwiz.name, location: cwiz.location,
        tees, isDefault: false, createdBy: currentUser.id,
      });
      try {
        await courseSubmitToLibrary(tmpId, cwiz.libraryId);
      } finally {
        // Remove the temporary local copy regardless of submission outcome
        try { await courseDelete(tmpId); } catch (_) {}
        allCourses = await coursesLoadAll();
      }
      document.getElementById('modal-course-wizard').classList.remove('open');
      cwiz.libraryEdit = false; cwiz.libraryId = null;
      const toast = document.createElement('div');
      toast.textContent = 'Edit submitted for review — thanks!';
      toast.style.cssText = 'position:fixed;bottom:2rem;left:50%;transform:translateX(-50%);background:var(--green,#38a169);color:#fff;padding:0.7rem 1.3rem;border-radius:0.6rem;font-size:0.85rem;z-index:9999;pointer-events:none;';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3500);
      return;
    }
    const savedId = await courseSave({
      id: cwiz.courseId ?? undefined, name: cwiz.name, location: cwiz.location,
      tees, isDefault: false, createdBy: currentUser.id,
    });
    allCourses = await coursesLoadAll();
    document.getElementById('modal-course-wizard').classList.remove('open');
    if (cwiz.returnTo === 'setup') {
      populateCourseSelect();
      const sel = document.getElementById('setup-course-select');
      if (sel) { sel.value = savedId; onCourseSelectChange(); }
    } else if (cwiz.returnTo === 'flow') {
      cwiz.onSaved?.(savedId);
    } else if (cwiz.returnTo === 'profile') {
      populateProfileCourseSelect();
    }
    // Back up to Leaderboard cloud automatically after adding a course
    backupSoon();
    // Offer to share to the library
    _promptShareToLibrary(savedId);
  } catch (err) { _tell('Could not save course: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = 'SAVE COURSE'; }
});

document.getElementById('cwiz-cancel')?.addEventListener('click', () => {
  document.getElementById('modal-course-wizard').classList.remove('open');
  // Reset any library-edit state so the button is clean for next open
  cwiz.libraryEdit = false; cwiz.libraryId = null;
  const saveBtn = document.getElementById('cwiz-save-btn');
  if (saveBtn) saveBtn.textContent = 'SAVE COURSE';
});

// ── Share-to-library prompt (shown after saving a user-created course) ──
function _promptShareToLibrary(courseId) {
  // Only show if navigator.onLine — gracefully skip offline
  if (!navigator.onLine) return;
  const course = allCourses.find(c => c.id === courseId);
  if (!course) return;
  if (course.sharedId || course.name.endsWith('(my version)')) return; // already shared, or a change to a library course

  const el = document.getElementById('modal-share-library');
  if (!el) return;
  el.querySelector('#share-library-course-name').textContent = course.name;
  el.classList.add('open');

  const yesBtn = el.querySelector('#share-library-yes');
  const noBtn  = el.querySelector('#share-library-no');

  function cleanup() {
    yesBtn?.removeEventListener('click', onYes);
    noBtn?.removeEventListener('click', onNo);
  }
  async function onYes() {
    cleanup();
    yesBtn.disabled = true; yesBtn.textContent = 'Sharing…';
    try {
      await courseSubmitToLibrary(courseId);
      allCourses = await coursesLoadAll();
      el.classList.remove('open');
      const toast = document.createElement('div');
      toast.textContent = 'Course submitted for review — thanks!';
      toast.style.cssText = 'position:fixed;bottom:2rem;left:50%;transform:translateX(-50%);background:var(--green,#38a169);color:#fff;padding:0.7rem 1.3rem;border-radius:0.6rem;font-size:0.85rem;z-index:9999;pointer-events:none;';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3500);
    } catch (e) {
      _tell('Could not submit course: ' + e.message);
    } finally {
      yesBtn.disabled = false; yesBtn.textContent = 'Yes, share it';
    }
  }
  function onNo() { cleanup(); el.classList.remove('open'); }

  yesBtn?.addEventListener('click', onYes);
  noBtn?.addEventListener('click', onNo);
}

// ── Courses in step with the course library (Course Admin) ───────
const COURSE_REV_KEY = 'lb-course-rev-2';   // renamed when positions were added, so every phone fetches the library once more
try { localStorage.removeItem('lb-course-rev'); } catch {}
const _catalogueMark = () => allCourses.filter(c => c.catalogue).map(c => `${c.sharedId}.${c.version}`).sort().join();
let _coursesAt = 0, _coursesBusy = null;
// While a requested course is on its way (three hours at most), look for it every minute instead of every ten
const COURSE_ASKED_KEY = 'lb-course-asked';
const _awaitingCourse = () => { try { return Date.now() - Number(localStorage.getItem(COURSE_ASKED_KEY) ?? 0) < 3 * 3600000; } catch { return false; } };
setInterval(() => { if (!document.hidden && _awaitingCourse()) _syncCourses(); }, 60000);

// The whole library, or null when nothing has changed. Throws when it can't be fetched.
async function _fetchLibrary() {
  const held = (() => { try { return JSON.parse(localStorage.getItem(COURSE_REV_KEY)); } catch { return null; } })();
  const rev = held?.mark === _catalogueMark() ? held.rev : '';
  const get = async path => {
    const res = await fetch(SYNC_WORKER_URL + path, { cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
    if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
    return res.json();
  };
  try {
    const d = await get('/courses/catalogue' + (rev ? '?rev=' + encodeURIComponent(rev) : ''));
    return d.unchanged ? { courses: null } : { courses: d.courses, rev: d.rev };
  } catch (e) {
    if (e.status !== 404) throw e;
    const courses = [];   // a server without the catalogue yet: read the list page by page
    let cursor = null;
    do {
      const d = await get('/courses?limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      courses.push(...d.courses); cursor = d.cursor;
    } while (cursor);
    return { courses };
  }
}

/** Fetch what has changed, at most every ten minutes unless forced. Never blocks or interrupts anything. */
function _syncCourses({ force = false } = {}) {
  if (_coursesBusy) return force ? _coursesBusy.then(() => _syncCourses({ force })) : _coursesBusy;
  if (!currentUser || !navigator.onLine || (!force && Date.now() - _coursesAt < (_awaitingCourse() ? 45000 : 600000))) return Promise.resolve();
  _coursesBusy = (async () => {
    const [lib, mine] = await Promise.all([
      _fetchLibrary().catch(e => { console.warn('[courses]', e.message); return null; }),
      cloudIdentity() ? myCourses().then(d => d.courses, () => null) : null,
    ]);
    if (lib) _coursesAt = Date.now();
    if (!lib?.courses && !mine) return;
    const done = await coursesSync({ library: lib?.courses ?? null, mine });
    if (done.changed) {
      const had = new Set(allCourses.map(c => c.sharedId));
      allCourses = await coursesLoadAll();
      _followCourses(done);
      _renderHomeCourse();
      const ready = allCourses.find(c => c.provisional && c.mine && !c.checked && !had.has(c.sharedId));
      if (ready && _awaitingCourse()) {
        try { localStorage.removeItem(COURSE_ASKED_KEY); } catch {}
        _toast(`${ready.name} is ready to play.`, { label: 'Check the card', run: () => openCourseCheck(allCourses.find(c => c.id === ready.id) ?? ready) });
      }
      if (done.corrected.length) _toast(`${done.corrected.join(' and ')} ${done.corrected.length > 1 ? 'have' : 'has'} been corrected. Rounds you’ve started keep the card they had.`, { label: 'OK', run() {} });
    }
    if (lib?.rev) try { localStorage.setItem(COURSE_REV_KEY, JSON.stringify({ rev: lib.rev, mark: _catalogueMark() })); } catch {}
  })().catch(e => console.warn('[courses]', e)).finally(() => { _coursesBusy = null; });
  return _coursesBusy;
}

// Anything that points at a course by id, or at a tee by position, follows the change
function _followCourses(done) {
  for (const [from, to] of Object.entries(done.moved)) {
    if (currentProfile?.home_course_id === from) currentProfile = { ...currentProfile, home_course_id: to };
    try { const t = localStorage.getItem('lb-last-tee-' + from); if (t) localStorage.setItem('lb-last-tee-' + to, t); localStorage.removeItem('lb-last-tee-' + from); const old = localStorage.getItem(RECENTS); if (old?.includes(`"${from}"`)) localStorage.setItem(RECENTS, old.replaceAll(`"${from}"`, `"${to}"`)); } catch {}
  }
  const calcTee = _hcpc.courseId in done.was ? done.was[_hcpc.courseId][_hcpc.teeIdx] : null;
  if (calcTee) {
    _hcpc.courseId = done.moved[_hcpc.courseId] ?? _hcpc.courseId;
    _hcpc.teeIdx = Math.max(0, allCourses.find(c => c.id === _hcpc.courseId)?.tees.findIndex(t => t.name === calcTee) ?? 0);
  }
  const live = followSetup(setup, done, allCourses);
  for (const key of ['lb-setup-draft', 'lb-setup-state']) {
    try { const d = JSON.parse(localStorage.getItem(key)); if (followSetup(d?.setup, done, allCourses)) localStorage.setItem(key, JSON.stringify(d)); } catch {}
  }
  setupFlow.coursesChanged(live);
  if (document.getElementById('modal-all-courses')?.classList.contains('open')) _renderMyCourses();
  if (document.getElementById('screen-game')?.classList.contains('active')) renderGameTopBar();
}

// A requested course that is ready stays on Home until its card is checked or put off. The pop-up is easy to miss.
const COURSE_LATER_KEY = 'lb-course-later';
const _coursesLater = () => { try { return JSON.parse(localStorage.getItem(COURSE_LATER_KEY)) ?? []; } catch { return []; } };
const _courseToCheck = () => allCourses.find(c => c.provisional && c.mine && !c.checked && !_coursesLater().includes(c.sharedId));
function _renderHomeCourse() {
  const c = _courseToCheck();
  document.getElementById('home-course').hidden = !c;
  if (c) document.getElementById('home-course-sub').textContent = c.name;
}
document.getElementById('btn-home-course')?.addEventListener('click', () => { const c = _courseToCheck(); if (c) openCourseCheck(c); });
document.getElementById('btn-home-course-later')?.addEventListener('click', () => {
  const c = _courseToCheck();
  if (c) try { localStorage.setItem(COURSE_LATER_KEY, JSON.stringify([..._coursesLater(), c.sharedId].slice(-20))); } catch {}
  _renderHomeCourse();
  _toast('You can check it any time in Profile, My courses.');
});

const openCourseCheck = createCourseCheck({
  api: { check: checkCourse, report: reportCourse }, toast: _toast, refresh: () => _syncCourses({ force: true }),
  latest: id => allCourses.find(c => c.provisional && c.sharedId === id),
});

// ── Request a course ─────────────────────────────────────────────
function openCourseRequest(name = '') {
  const modal = document.getElementById('modal-course-request');
  if (!modal) return;
  const el = id => document.getElementById(id);
  const form = el('crq-form'), done = el('crq-done'), status = el('crq-status'), send = el('btn-crq-send');
  const close = () => modal.classList.remove('open');
  const showForm = () => { form.style.display = ''; done.style.display = 'none'; el('crq-title').textContent = 'Request a course'; };

  // The outcome, with one or two buttons: [label, class, action]
  const showDone = (title, text, buttons) => {
    form.style.display = 'none'; done.style.display = '';
    el('crq-title').textContent = title;
    el('crq-done-text').textContent = text;
    el('crq-done-btns').replaceChildren(...buttons.map(([label, cls, run]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn ${cls} btn-full`, textContent: label });
      b.addEventListener('click', run);
      return b;
    }));
    el('crq-done-btns').firstElementChild?.focus();
  };

  const submit = async (different = false) => {
    const v = id => el(id).value.trim();
    const fail = (id, text) => { showForm(); status.textContent = text; el(id).focus(); };
    if (v('crq-name').length < 2) return fail('crq-name', 'Please enter the course name.');
    if (v('crq-location').length < 2) return fail('crq-location', 'Please enter the town, county or postcode.');
    if (v('crq-email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('crq-email'))) return fail('crq-email', 'Please check the email address, or leave it blank.');
    if (send.disabled) return;
    send.disabled = true; status.textContent = 'Sending…';
    try {
      const d = await requestCourse({
        courseName: v('crq-name'), location: v('crq-location'), notes: v('crq-notes'),
        tees: v('crq-tees'), requesterName: v('crq-who'), email: v('crq-email'), leaveBlank: v('crq-blank'), different,
      });
      status.textContent = '';
      if (_isMyEmail(v('crq-email'))) _rememberMyEmail(v('crq-email'));
      if (d.result === 'available') {
        showDone('We already have it', `${d.course.name}${d.course.location ? `, ${d.course.location}` : ''} is in the course library.`, [
          ['Show it in the library', 'btn-primary', () => { close(); _syncCourses({ force: true }); openExploreLibrary(d.course.name); }],
          ['Mine is a different course', 'btn-ghost', () => submit(true)],
        ]);
        return;
      }
      if (cloudIdentity() && !d.ready) try { localStorage.setItem(COURSE_ASKED_KEY, String(Date.now())); } catch {}
      const signedIn = !!cloudIdentity(), mail = d.willEmail ? ' We’ll email you too.' : '';
      if (d.ready) {
        await _syncCourses({ force: true });
        showDone('It’s ready to check', 'Someone has asked for this course before and we have a card for it. It’s now in your courses, for you to check and play.', [['Open my courses', 'btn-primary', () => { close(); _openMyCourses(); }], ['Done', 'btn-ghost', close]]);
        return;
      }
      const next = signedIn ? `When we have a card, it will appear in My courses for you to check, and you can play it straight away.${mail}` : `It will appear in your course list once we have validated it.${mail}`;
      showDone(...(d.result === 'requested' ? ['Already on the list', `Someone has asked for this course and we’re working on it. ${next}`] : ['Thanks', `We’ll look for its card. Course setup should take 5 to 15 minutes. ${next}`]), [['Done', 'btn-primary', close]]);
    } catch (e) {
      showForm();
      status.textContent = e.code === 'not_found' || e.code === 'unauthorised' || e.status >= 500
        ? 'Course requests aren’t available right now. Please try again later.' : e.message || 'Couldn’t connect. Try again.';
    } finally { send.disabled = false; }
  };

  showForm();
  status.textContent = '';
  for (const id of ['crq-location', 'crq-tees', 'crq-notes', 'crq-email', 'crq-blank']) el(id).value = '';
  el('crq-name').value = name;
  el('crq-who').value = _myDisplayName() ?? '';
  // Starts as the recovery email. The player can change or clear it, and then it is left alone.
  const email = el('crq-email'), emailNote = el('crq-email-note');
  let touched = false;
  const fillEmail = () => {
    if (touched) return;
    const mine = _myRecoveryEmail(), hint = _cloudMeInfo().email?.hint;
    email.value = mine;
    emailNote.textContent = mine ? 'This is your recovery email. You can change it or clear it.'
      : hint ? `To use your recovery email (${hint}), type it once and this phone will remember it.` : '';
  };
  email.oninput = () => { touched = true; };
  fillEmail();
  _refreshCloudProfileInfo().then(me => { if (me) fillEmail(); });
  el('btn-crq-close').onclick = close;
  form.onsubmit = e => { e.preventDefault(); submit(); };
  modal.classList.add('open');
  setTimeout(() => el(name ? 'crq-location' : 'crq-name').focus(), 50);
}
document.getElementById('request-course-btn')?.addEventListener('click', () => openCourseRequest());
document.getElementById('explore-request-btn')?.addEventListener('click', () => {
  const typed = document.getElementById('explore-search-input').value.trim();
  document.getElementById('modal-explore-library')?.classList.remove('open');
  openCourseRequest(typed);
});

// ── Explore course library ────────────────────────────────────────────────
async function openExploreLibrary(q = '') {
  const modal = document.getElementById('modal-explore-library');
  if (!modal) return;
  modal.classList.add('open');
  _renderExploreResults([]);
  document.getElementById('explore-search-input').value = q;
  document.getElementById('explore-status').textContent = 'Loading…';
  await _searchLibrary(q);
}

async function _searchLibrary(q) {
  const statusEl = document.getElementById('explore-status');
  const url      = SYNC_WORKER_URL + '/courses?limit=200' + (q ? '&q=' + encodeURIComponent(q) : '');
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data    = await resp.json();
    const courses = data.courses ?? [];
    statusEl.textContent = courses.length ? '' : 'No courses found.';
    _renderExploreResults(courses);
  } catch (e) {
    statusEl.textContent = 'Could not load library — check your connection.';
    _renderExploreResults([]);
  }
}

function _renderExploreResults(courses) {
  const list = document.getElementById('explore-results-list');
  if (!list) return;

  courseList(list, { courses: () => courses, search: false, none: '', card: 'cl-cards', wire: el => _wireExplore(el, courses), row: (c, name) => {
    const added    = allCourses.some(x => x.sharedId === c.id);
    const location = [c.location, c.town, c.country].filter(Boolean).join(', ');
    return `<div style="padding:0.65rem 0.75rem;background:var(--surface);
                        border:1px solid var(--border);border-radius:10px;">
      <div style="font-family:var(--font-ui);font-weight:700;font-size:1rem;
                  overflow-wrap:anywhere;">${name}</div>
      ${location ? `<div style="font-size:0.75rem;color:var(--muted);margin-top:2px;">${_esc(location)}</div>` : ''}
      ${c.tees?.length ? `<div class="tee-tags">${c.tees.map(t => teeTag(t)).join('')}</div>` : ''}
      <div style="display:flex;gap:0.5rem;margin-top:0.5rem;">
        <button class="btn btn-ghost explore-add-btn" data-sid="${c.id}"
          style="font-size:0.8rem;padding:0.3rem 0.7rem;flex:1;
                 ${added ? 'opacity:0.5;' : 'background:var(--lime);color:#111;border-color:var(--gold);'}"
          ${added ? 'disabled' : ''}>
          ${added ? '✓ My Courses' : '＋ My Courses'}
        </button>
        <button class="btn btn-ghost explore-edit-btn" data-sid="${c.id}"
          style="font-size:0.8rem;padding:0.3rem 0.7rem;flex:1;">
          Suggest Edit
        </button>
      </div>
    </div>`;
  } });
}

function _wireExplore(list, courses) {
  list.querySelectorAll('.explore-add-btn:not([disabled])').forEach(btn => {
    btn.addEventListener('click', async () => {
      const sid    = btn.dataset.sid;
      const course = courses.find(x => x.id === sid);
      if (!course) return;
      btn.disabled = true; btn.textContent = 'Adding…';
      try {
        await courseSave({
          name: course.name, location: course.location,
          town: course.town ?? null, country: course.country ?? null,
          latitude: course.latitude, longitude: course.longitude,
          tees: course.tees, isDefault: false,
          createdBy: currentUser?.id,
          sharedId: course.id, version: course.version ?? 1,
        });
        allCourses = await coursesLoadAll();
        btn.textContent = '✓ My Courses';
        btn.style.opacity = '0.5';
      } catch (e) {
        btn.disabled = false; btn.textContent = '＋ My Courses';
        _tell('Could not add course: ' + e.message);
      }
    });
  });

  list.querySelectorAll('.explore-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const sid    = btn.dataset.sid;
      const course = courses.find(x => x.id === sid);
      if (!course) return;
      // Pre-populate the course wizard from the library course, flag for pending submission
      document.getElementById('modal-explore-library')?.classList.remove('open');
      _openCourseWizardFromLibrary(course, sid);
    });
  });
}

let _exploreSearchTimer = null;
document.getElementById('explore-search-input')?.addEventListener('input', e => {
  clearTimeout(_exploreSearchTimer);
  _exploreSearchTimer = setTimeout(() => _searchLibrary(e.target.value.trim()), 400);
});
document.getElementById('explore-library-btn')?.addEventListener('click', () => openExploreLibrary());
document.getElementById('explore-close-btn')?.addEventListener('click', () => {
  document.getElementById('modal-explore-library')?.classList.remove('open');
});

// ================================================================
// JOIN FLOW
// ================================================================
async function handleJoinFlow(token, troundId = null, groupNumber = null) {
  showScreen('screen-join');
  try {
    const invite = await smsInviteLookup(token);
    if (!invite) {
      document.getElementById('join-invite-info').innerHTML =
        '<div style="color:var(--muted);">This invite link is invalid or has expired.</div>';
      return;
    }
    document.getElementById('join-invite-info').innerHTML = `
      <div style="font-family:var(--font-ui);font-size:1.2rem;font-weight:700;color:var(--gold);margin-bottom:0.3rem;">${invite.inviter_name ?? 'Someone'} invited you</div>
      <div style="font-size:0.72rem;color:var(--muted);">${invite.course_name ?? ''} · ${fmtLabel(invite.game_format ?? '')}</div>
      ${troundId ? `<div style="font-size:0.72rem;color:var(--muted);margin-top:0.25rem;">Group ${groupNumber} scorer</div>` : ''}`;
    const user = await authGetUser();
    if (!user) {
      show('join-auth-prompt');
      document.getElementById('btn-join-auth').addEventListener('click', () => {
        sessionStorage.setItem('lb-join-token', token);
        if (troundId) sessionStorage.setItem('lb-join-tround', troundId);
        if (groupNumber) sessionStorage.setItem('lb-join-group', groupNumber);
        showScreen('screen-home');
      });
    } else {
      show('join-confirm-prompt');
      document.getElementById('btn-join-confirm').onclick = async () => {
        await smsInviteAccept(invite.id);
        window.history.replaceState({}, '', '/');
        if (troundId && groupNumber) {
          await joinTournamentRoundAsScorer(user, troundId, parseInt(groupNumber));
        } else {
          await onSignedIn(user);
        }
      };
    }
  } catch (err) {
    document.getElementById('join-invite-info').innerHTML =
      `<div style="color:var(--muted);">Error loading invite: ${err.message}</div>`;
  }
}

// Called when a group scorer opens a tournament round invite link
async function joinTournamentRoundAsScorer(user, troundId, groupNumber) {
  try {
    currentUser    = user;
    currentProfile = await profileLoad(user.id);
    allCourses     = await coursesLoadAll();
    allFriends     = await friendsLoad(user.id);

    // Load the tournament round and its tournament
    const tround = await tournamentRoundLoadById(troundId);
    if (!tround) { await onSignedIn(user); return; }

    
    activeTournPlayers   = await tournamentPlayersLoad(tround.tournament_id);
    activeTournRounds    = await tournamentRoundsLoad(tround.tournament_id);
    activeTournAllScores = await tournamentAllScoresLoad(tround.tournament_id);
    activeTournRound     = tround;

    // The organiser already created the shared round with every group's state
    // embedded in allGroupStates. Join that SAME round rather than creating a new one.
    if (!tround.round_id) { await onSignedIn(user); return; }

    const existingRound = await roundLoadById(tround.round_id);
    if (!existingRound) { await onSignedIn(user); return; }

    roundId   = existingRound.id;
    gameState = existingRound.game_state;

    if (!gameState?.allGroupStates?.length) {
      // Fallback: single-group round, no group switching needed
      gameState.allGroupStates = [gameState];
    }

    // Find my group within allGroupStates
    const myGroupIdx = gameState.allGroupStates.findIndex(gs => gs.groupNumber === groupNumber);
    if (myGroupIdx === -1) { await onSignedIn(user); return; }

    // Switch active gameState to my group, but keep allGroupStates intact
    const myGroupState = gameState.allGroupStates[myGroupIdx];
    gameState = { ...myGroupState, allGroupStates: gameState.allGroupStates };

    // Claim scorer for my group if unclaimed
    if (gameState.scorerProfileId === '__unclaimed__' || !gameState.scorerProfileId) {
      gameState.scorerProfileId = user.id;
      gameState.allGroupStates[myGroupIdx].scorerProfileId = user.id;
      await saveRoundState();
    }

    setup.scoring        = gameState.format;
    setup.courseId       = allCourses.find(c => c.name === gameState.courseName)?.id ?? null;
    setup.tournamentId   = activeTournament.id;
    setup.tournRoundNumber = tround.round_number;

    subscribeToRound(roundId);
    enterGameScreen();
  } catch (err) {
    console.error('joinTournamentRoundAsScorer error', err);
    await onSignedIn(user);
  }
}

// ================================================================
// MOBILE PWA LIFECYCLE PROTECTION (Stage 1)
// ================================================================
// Primary persistence is the awaited idbSaveSeq() on each hole
// confirmation.  These handlers are a secondary safeguard only —
// iOS may kill the PWA before async operations complete, so they
// are not the primary mechanism.  We do a synchronous best-effort
// idbSaveSeq when the page is hidden / unloaded.

function _flushOnHide() {
  if (!roundId || !gameState) return;
  const snap = _buildStateToSave();
  if (!snap) return;
  const seq = _nextSeq();
  // idbSaveSeq returns a Promise; we cannot await it here but we still
  // start it — on most mobile browsers the IDB transaction will commit
  // even if the page is killed shortly after.
  idbSaveSeq(roundId, snap, seq).catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) _flushOnHide(); else _syncCourses();
});
window.addEventListener('online', () => _syncCourses());

window.addEventListener('pagehide', () => {
  _flushOnHide();
});

// ================================================================
// UPDATES — js/update.js finds, fetches and applies a new build. This part
// says when the app can be left, and puts the same page back afterwards.
// ================================================================
const APP_BUILD = '20261230b';
const RETURN_KEY = 'lb-update-return';
let _booted = false;        // sign-in has finished, so there is a page to come back to
let _holeTouched = false;   // something on the hole's scoring panel has been tapped

document.getElementById('game-inputs')?.addEventListener('click', () => { _holeTouched = true; }, true);

const updater = createUpdater({
  build: APP_BUILD, canLeave: _canLeave, leave: _leaveForUpdate,
  kept: el => !!el.closest('#screen-hcp-calc'),
  barHere: () => _booted && ['screen-home', 'screen-history', 'screen-friends', 'screen-profile'].includes(document.querySelector('.screen.active')?.id),
});
document.getElementById('profile-build').textContent = `Build ${APP_BUILD}`;

// ── Add to Home Screen — js/install.js ───────────────────────────
const installer = createInstall({
  logo: logoSvg, esc: _esc,
  me: () => !!currentProfile,
  invite: () => {
    const t = peekPending(), f = peekPendingInvite();
    if (t) return { code: t.code, link: `${APP_URL}/t/${t.code}${t.secret ? `#org=${t.secret}` : t.captain ? `#cap=${t.captain}` : ''}` };
    return f ? { code: f.code, link: `${APP_URL}/f/${f.code}` } : null;
  },
  busy: () => { try { return !!peekPending() || !!peekPendingInvite() || !!localStorage.getItem('lb-active-round'); } catch { return false; } },
  copy: async text => { try { await navigator.clipboard.writeText(text); return true; } catch { _showCopy('Copy this', text); return false; } },
  // The one-time code carries nothing itself: it lets the installed app fetch this player's backup, so back up first
  moveCode: async () => {
    if (!cloudIdentity()) await _cloudStartup();
    if (!cloudIdentity()) throw new Error(_cloudOff() ? 'Cloud backup is off. Tap Back up now in Profile, then try again.' : 'Couldn’t connect. Check your signal and try again.');
    await backupNow().catch(() => {});   // let an upload already under way finish first
    if ((await backupNow({ manual: true })).status !== 'ok') throw new Error('Your backup didn’t finish. Check your signal and try again.');
    return createTransferCode();
  },
  useInvite: _useInvite,
});

// An invite typed or pasted on the first-visit page. It waits for the player to be made, like one opened by link.
async function _useInvite(text) {
  let url = null;
  try { url = new URL(text.trim()); } catch {}
  const t = url && tournamentFromLocation(url), kept = leaderboardCode(text);
  if (!kept) return 'That isn’t a Leaderboard invite. Paste the whole link, or type the 6-character code.';
  const { type, code } = kept;
  if (type === 'tournament') keepPending(t);
  else {
    let friend = false;
    try { if (normaliseInviteCode(code)) { await resolveInvite(code); friend = true; } }
    catch (e) { if (type === 'friend' || e.code !== 'invite_not_found') return e.message || 'Couldn’t connect. Try again.'; }
    if (friend) setPendingInvite({ type: 'friend', code });
    else if (type !== 'friend' && await tourneyFlow.exists(code)) keepPending({ code });
    else return 'We couldn’t find that code. Check it and try again.';
  }
  _setNoProfileHint();
  await _renderSignupInvite();
  return '';
}

// Between holes: the last one is saved, and nothing has been entered for the next
function _betweenHoles() {
  const gs = gameState, h = gs?.hole;
  if (!roundId || !gs || h !== (gs.log?.length ?? 0) || h >= (gs.numHoles ?? 18)) return false;
  if (_amendMode || _holeTouched || _giTouched || _concede != null || _wolfHeld || _wolfEdit || gs.wolfPick?.h === h) return false;
  return !['saving', 'error'].includes(document.getElementById('game-save-status')?.dataset.state);
}

// Only pages that _returnTo() can bring back. Any other page waits until it is left.
function _canLeave() {
  if (!_booted || !currentUser) return false;
  switch (document.querySelector('.screen.active')?.id) {
    case 'screen-home': case 'screen-profile': case 'screen-friends': case 'screen-history': case 'screen-hcp-calc': case 'screen-games': return true;
    case 'screen-setup': return setupFlow.settled();
    case 'screen-game': case 'screen-leaderboard': return _betweenHoles();
    case 'screen-tourn': { const at = tourneyFlow.place(); return !!at && (!at.round || _betweenHoles()); }
    default: return false;
  }
}

async function _leaveForUpdate() {
  const screen = document.querySelector('.screen.active').id, body = document.querySelector('.screen.active .su-body');
  const note = { at: Date.now(), screen, top: body ? body.scrollTop : window.scrollY };
  if (screen === 'screen-tourn') note.tourn = tourneyFlow.place();
  if (['screen-game', 'screen-leaderboard'].includes(screen) || note.tourn?.round) {
    note.roundId = roundId;
    await idbSaveSeq(roundId, _buildStateToSave(), _nextSeq());   // throws if it can't be saved, and the update waits
  }
  if (['screen-setup', 'screen-games'].includes(screen)) note.setup = setup;
  if (screen === 'screen-hcp-calc') note.calc = { ..._hcpc, index: document.getElementById('hcpc-index').value };
  try { sessionStorage.setItem(RETURN_KEY, JSON.stringify(note)); } catch { return false; }
  return true;
}

function _takeReturn() {
  try {
    const note = JSON.parse(sessionStorage.getItem(RETURN_KEY));
    sessionStorage.removeItem(RETURN_KEY);
    return note && Date.now() - note.at < 5 * 60000 ? note : null;
  } catch { return null; }
}

// Put back the page that was showing before the update. False if it can't be.
async function _returnTo(note) {
  try {
    if (note.roundId) {
      await resumeRound(note.roundId);
      if (roundId !== note.roundId) return false;
      if (_lbGetCode()) pushScoresToCloud({ textContent: '', style: {}, disabled: false }).catch(() => {});   // the reload may have cut the last send short
    }
    switch (note.screen) {
      case 'screen-home':        await showHome(); break;
      case 'screen-profile':     showProfile(); break;
      case 'screen-friends':     await showFriends(); break;
      case 'screen-history':     await showHistory(); break;
      case 'screen-hcp-calc':
        Object.assign(_hcpc, { courseId: note.calc.courseId, teeIdx: note.calc.teeIdx, pct: note.calc.pct });
        document.getElementById('hcpc-index').value = note.calc.index;
        showHcpCalc();
        document.getElementById('hcpc-index').value = note.calc.index;   // also when it was left empty
        _hcpcRender();
        break;
      case 'screen-games':       if (!setupFlow.resumeGames(note.setup)) return false; break;
      case 'screen-setup':       if (!setupFlow.resume(note.setup)) return false; break;
      case 'screen-game':        break;
      case 'screen-leaderboard': showLeaderboard(); break;
      case 'screen-tourn':       if (!await tourneyFlow.back(note.tourn)) return false; break;
      default: return false;
    }
    _scrollBack(note.top);
    return true;
  } catch (err) { console.error('[update] could not reopen', note.screen, err); return false; }
}
// Lists can still be filling, so try for a moment, unless the page is being used
function _scrollBack(top, left = 8) {
  if (!top) return;
  const body = document.querySelector('.screen.active .su-body'), stop = () => { left = 0; };
  document.addEventListener('pointerdown', stop, { once: true, capture: true });
  const go = () => {
    if (left-- <= 0) return;
    body ? (body.scrollTop = top) : window.scrollTo(0, top);
    if (Math.abs((body ? body.scrollTop : window.scrollY) - top) > 2) setTimeout(go, 150);
  };
  go();
}

// ================================================================
// KICK OFF
// ================================================================
document.addEventListener('DOMContentLoaded', boot);

// ================================================================
// SCORE CHALLENGE SYSTEM
// ================================================================

let challengeRealtimeCh = null;
let pendingChallengeId  = null; // challenge being reviewed by scorer

// ── Subscribe to incoming challenges (scorer side) ───────────────
function subscribeChallenges() {
  if (!roundId || !currentUser) return;
  if (challengeRealtimeCh) realtimeUnsubscribe(challengeRealtimeCh);
  challengeRealtimeCh = realtimeSubscribeChallenges(roundId, onChallengeReceived);
}

function onChallengeReceived(challenge) {
  // Only show to scorer (organiser)
  if (!gameState || !roundId) return;
  showChallengeBanner(challenge);
}

function showChallengeBanner(challenge) {
  const banner = document.getElementById('challenge-banner');
  if (!banner) return;
  pendingChallengeId = challenge.id;
  banner.innerHTML = `
    <div style="display:flex;align-items:center;gap:0.75rem;flex:1;">
            <span><strong>${challenge.challenger_name}</strong> is challenging Hole ${challenge.hole_number} score</span>
    </div>
    <div style="display:flex;gap:0.4rem;flex-shrink:0;">
      <button class="btn btn-primary" id="btn-challenge-review"
        style="padding:0.3rem 0.75rem;font-size:0.78rem;"
        data-hole="${challenge.hole_number}" data-cid="${challenge.id}">
        Review
      </button>
      <button class="btn btn-ghost" id="btn-challenge-dismiss"
        style="padding:0.3rem 0.75rem;font-size:0.78rem;"
        data-cid="${challenge.id}">
        Dismiss
      </button>
    </div>`;
  banner.classList.remove('hidden');

  document.getElementById('btn-challenge-review')?.addEventListener('click', async () => {
    banner.classList.add('hidden');
    const hole = parseInt(document.getElementById('btn-challenge-review').dataset.hole);
    await challengeUpdate(challenge.id, 'accepted');
    openHoleEdit(hole);
  });

  document.getElementById('btn-challenge-dismiss')?.addEventListener('click', async () => {
    banner.classList.add('hidden');
    await challengeUpdate(challenge.id, 'dismissed');
  });
}

// ── Observer challenge button (in scorecard overlay) ─────────────

// ── Hole edit mode (scorer opens specific hole to edit) ───────────
// Which score inputs the hole-edit modal shows for the current format.
function _holeEditMode() {
  const fmt = gameState.format;
  if (fmt === 'groupscramble') return 'team';
  if (fmt === 'texas') return _is2v2Scramble(gameState) ? 'pairs' : 'team';
  if (fmt === 'foursomes' || fmt === 'greensomes') return 'pairs';
  return 'players';
}

function _holeEditRows(entry, par) {
  const names = gameState.names ?? [];
  const mode  = _holeEditMode();
  if (mode === 'team') {
    return [{ label: `${gameState.teamName ?? 'Team'} score`, color: pHex(0), value: entry.gross ?? entry.grosses?.[0] ?? par }];
  }
  if (mode === 'pairs') {
    const first = i => shortNames(names)[i] ?? `P${i + 1}`;
    return [0, 1].map(ti => ({
      label: setup.pairs?.[ti]?.teamName?.trim() || `${first(ti * 2)} & ${first(ti * 2 + 1)}`,
      color: pHex(ti * 2),
      value: entry.grosses?.[ti] ?? par,
    }));
  }
  return names.map((name, pi) => ({ label: name, color: pHex(pi), value: entry.grosses?.[pi] ?? par }));
}

// Build the grosses array editHole() expects from the modal counters.
function _holeEditReadGrosses(entry) {
  const mode = _holeEditMode();
  const val  = i => parseInt(document.getElementById(`edit-cv-${i}`)?.textContent ?? '0');
  if (mode === 'team')  return [val(0), entry.driverIdx ?? entry.grosses?.[1] ?? 0];
  if (mode === 'pairs') return [val(0), val(1), ...(entry.grosses ?? []).slice(2, 4)]; // keep recorded drivers
  return [...gameState.names.map((_, pi) => val(pi)), ...(entry.grosses ?? []).slice(gameState.names.length)]; // keep Shamble's chosen drives
}

function openHoleEdit(holeNumber) {
  const holeIdx    = holeIndex(gameState, holeNumber); // 0-based index in log
  const log        = gameState.log ?? [];

  if (holeIdx < 0 || holeIdx >= log.length) {
    _tell(`Hole ${holeNumber} has not been played yet.`);
    return;
  }

  // Show edit modal
  const modal = document.getElementById('modal-hole-edit');
  if (!modal) return;

  const entry = log[holeIdx];
  const par   = gameState.par[holeIdx];
  const si    = gameState.si[holeIdx];

  document.getElementById('hole-edit-title').textContent =
    `Edit Hole ${holeNumber} (Par ${par}, SI ${si})`;

  // Build score inputs: one per team (scramble) or per pair (foursomes / greensomes /
  // scramble match play); one per player for every other format.
  const inputsEl = document.getElementById('hole-edit-inputs');
  const rows = _holeEditRows(entry, par);
  inputsEl.innerHTML = rows.map((r, pi) => `
    <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.5rem;">
      <span style="flex:1;font-size:0.88rem;color:${r.color};">${r.label}</span>
      <div class="counter" style="gap:0.3rem;">
        <button class="c-btn" data-pi="${pi}" data-dir="-1"
          style="width:32px;height:32px;font-size:1rem;">-</button>
        <div class="c-val" id="edit-cv-${pi}"
          style="width:40px;text-align:center;font-size:1.1rem;font-weight:700;">
          ${r.value}
        </div>
        <button class="c-btn" data-pi="${pi}" data-dir="1"
          style="width:32px;height:32px;font-size:1rem;">+</button>
      </div>
    </div>`).join('');

  // Wire counter buttons
  inputsEl.querySelectorAll('.c-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const pi    = parseInt(btn.dataset.pi);
      const valEl = document.getElementById(`edit-cv-${pi}`);
      let v = parseInt(valEl.textContent) + parseInt(btn.dataset.dir);
      valEl.textContent = Math.max(1, Math.min(15, v));
    });
  });

  // Store which hole we're editing
  modal.dataset.holeIdx = holeIdx;
  modal.dataset.holeNumber = holeNumber;
  modal.classList.add('open');
}

document.getElementById('btn-hole-edit-confirm')?.addEventListener('click', async () => {
  const modal    = document.getElementById('modal-hole-edit');
  const holeIdx  = parseInt(modal.dataset.holeIdx);
  const holeNum  = parseInt(modal.dataset.holeNumber);
  const log0     = gameState.log ?? [];

  // Read new scores
  const newGrosses = _holeEditReadGrosses(log0[holeIdx] ?? {});

  modal.classList.remove('hidden');
  modal.classList.remove('open');

  // ── CASCADE RECALCULATION ──────────────────────────────────────
  // Snapshot CURRENT (pre-edit) totals for diff display
  const log           = gameState.log ?? [];
  const beforeTotals  = [...(gameState.totals    ?? [])];
  const beforeMatch   = gameState.matchScore     ?? 0;
  const beforeSkins   = [...(gameState.skins     ?? [])];
  const beforeRunning = split6Totals(gameState);

  // Single authoritative edit path: editHole() → recalcState() → full rebuild from log
  const _gsEdit = gameState.format === 'groupscramble';
  let rebuiltState = _gsEdit
    ? _applyEdit({ ...gameState, format: 'texas', texasScoringFmt: 'stableford' }, holeIdx, newGrosses)
    : _applyEdit(gameState, holeIdx, newGrosses);
  if (_gsEdit) rebuiltState = { ...rebuiltState, format: 'groupscramble', texasScoringFmt: undefined };

  // Preserve allGroupStates reference
  rebuiltState.allGroupStates = gameState.allGroupStates;
  rebuiltState.organiserId    = gameState.organiserId;

  // ── SCORECARD EDIT FAST PATH ──────────────────────────────────
  // When the edit originated from the Scorecard Edit overlay, apply immediately
  // without showing the diff modal. The user has already confirmed by adjusting
  // the spinners and pressing Confirm.
  if (_holeEditFromScorecard) {
    _holeEditFromScorecard = false; // reset for next use
    gameState = rebuiltState;
      await saveRoundState();
    renderGameTopBar();
    renderScoreHeader();
    renderHolePanel();
    // Re-render the Scorecard Edit overlay synchronously (no rAF)
    const amendEl = document.getElementById('amend-overlay');
    if (amendEl && amendEl.style.display !== 'none') {
      _renderAmendScorecard();
    }
    return;
  }

  // ── DIFF SUMMARY (normal live amend path) ──────────────────────
  const fmt      = gameState.format;
  const isStroke = fmt === 'stroke';
  const isSkins  = fmt === 'skins';
  const isITC    = fmt === 'itc';
  const isMatch  = _isMatchFormat(gameState);
  const isS6     = fmt === 'split6';

  let diffLines = [`<div style="font-weight:700;margin-bottom:0.5rem;">Changes after editing Hole ${holeNum}:</div>`];

  gameState.names.forEach((name, pi) => {
    const newTotal = rebuiltState.totals?.[pi] ?? 0;
    const oldTotal = beforeTotals[pi] ?? 0;
    const delta    = newTotal - oldTotal;
    if (delta !== 0) {
      const label = isStroke ? 'shots' : 'pts';
      const sign  = delta > 0 ? '+' : '';
      const col   = isStroke
        ? (delta < 0 ? 'var(--green)' : 'var(--red)')
        : (delta > 0 ? 'var(--green)' : 'var(--red)');
      diffLines.push(`<div style="color:${col};">${name}: ${oldTotal} -> ${newTotal} (${sign}${delta} ${label})</div>`);
    }
  });

  // Team totals (scramble formats, Foursomes / Greensomes Stableford and Stroke Play)
  const teamDiff = (label, oldV, newV, unit) => {
    if (oldV !== newV) diffLines.push(`<div>${label}: ${oldV} -> ${newV} ${unit}</div>`);
  };
  if (_isTeamScramble(gameState)) {
    const strokeTeam = fmt === 'texas' && gameState.texasScoringFmt === 'stroke';
    const key = strokeTeam ? 'grossTotal' : 'texasPts';
    teamDiff(_esc(gameState.teamName ?? 'Team'), gameState[key] ?? 0, rebuiltState[key] ?? 0, strokeTeam ? 'shots' : 'pts');
  } else if (_pairsOnTotals(gameState)) {
    const strokeTeam = _teamMode(gameState) === 'stroke';
    const key = strokeTeam ? 'teamNets' : 'teamPts';
    [0, 1].forEach(ti => teamDiff(
      _esc(`${shortName(gameState.names[ti * 2] ?? '')} & ${shortName(gameState.names[ti * 2 + 1] ?? '')}`),
      gameState[key]?.[ti] ?? 0, rebuiltState[key]?.[ti] ?? 0, strokeTeam ? 'net' : 'pts'));
  }

  if (isMatch) {
    const oldM = beforeMatch;
    const newM = rebuiltState.matchScore ?? 0;
    if (oldM !== newM) {
      diffLines.push(`<div>Match score: ${oldM > 0 ? '+' : ''}${oldM} -> ${newM > 0 ? '+' : ''}${newM}</div>`);
    }
  }

  if (isITC) {
    gameState.names.forEach((name, pi) => {
      const oldP = gameState.pts?.[pi] ?? 0;
      const newP = rebuiltState.pts?.[pi] ?? 0;
      if (oldP !== newP) diffLines.push(`<div>${name}: ${oldP} -> ${newP} pts</div>`);
    });
    const chairName = s => (s.chair != null ? s.names[s.chair] : 'Empty');
    if (chairName(gameState) !== chairName(rebuiltState)) {
      diffLines.push(`<div>Chair: ${chairName(gameState)} -> ${chairName(rebuiltState)}</div>`);
    }
  }

  if (isSkins) {
    gameState.names.forEach((name, pi) => {
      const oldS = beforeSkins[pi] ?? 0;
      const newS = rebuiltState.skins?.[pi] ?? 0;
      if (oldS !== newS) {
        diffLines.push(`<div>${name} skins: ${oldS} -> ${newS}</div>`);
      }
    });
  }

  if (isS6) {
    gameState.names.forEach((name, pi) => {
      const oldR = beforeRunning[pi] ?? 0;
      const newR = split6Totals(rebuiltState)[pi] ?? 0;
      if (oldR !== newR) {
        const sign = (newR - oldR) > 0 ? '+' : '';
        diffLines.push(`<div>${name} running pts: ${oldR} -> ${newR} (${sign}${newR-oldR})</div>`);
      }
    });
  }

  if (diffLines.length === 1) {
    diffLines.push('<div style="color:var(--muted);">No change to running totals.</div>');
  }

  // Show diff modal
  const diffModal = document.getElementById('modal-hole-edit-diff');
  document.getElementById('hole-edit-diff-content').innerHTML =
    diffLines.join('');
  diffModal.dataset.rebuiltState = JSON.stringify({
    // Store the rebuilt state temporarily
    _pendingRebuild: true,
  });
  // Store in closure
  diffModal._rebuiltState = rebuiltState;
  diffModal.classList.add('open');
});

document.getElementById('btn-hole-edit-cancel')?.addEventListener('click', () => {
  document.getElementById('modal-hole-edit').classList.remove('open');
});

document.getElementById('btn-hole-edit-diff-confirm')?.addEventListener('click', async () => {
  const diffModal   = document.getElementById('modal-hole-edit-diff');
  const rebuiltState = diffModal._rebuiltState;
  diffModal.classList.remove('open');

  if (!rebuiltState) return;

  // Apply the rebuilt state
  gameState = rebuiltState;

  // Save
  await saveRoundState();

  // Re-render game screen (header + hole panel so live scoring matches)
  renderGameTopBar();
  renderScoreHeader();
  renderHolePanel();

  // If the amend scorecard overlay is open, re-render it synchronously
  const amendOverlay = document.getElementById('amend-overlay');
  if (amendOverlay && amendOverlay.style.display !== 'none') {
    _renderAmendScorecard();
  }
});

document.getElementById('btn-hole-edit-diff-cancel')?.addEventListener('click', () => {
  document.getElementById('modal-hole-edit-diff').classList.remove('open');
});

// ── Scorer self-edit: edit pencil on scorecard ────────────────────
document.getElementById('scorecard-overlay')?.addEventListener('click', e => {
  const editBtn = e.target.closest('.sc-edit-btn');
  if (!editBtn) return;
  const hole = parseInt(editBtn.dataset.hole);
  document.getElementById('scorecard-overlay').classList.remove('open');
  openHoleEdit(hole);
});

// Challenge subscription is now called directly in enterGameScreen above

// ================================================================
// PRIVACY SETTINGS SCREEN
// ================================================================

function getPrivacyLevel(searchable, friendsOnly) {
  if (searchable) return 'public';
  if (friendsOnly) return 'friends';
  return 'private';
}

function setPrivacyRadio(groupId, level) {
  const sel = document.getElementById(groupId);
  if (sel) sel.value = level;
}

function getPrivacyRadio(groupId) {
  const sel = document.getElementById(groupId);
  return sel?.value ?? 'private';
}

// Scorecard tab navigation — event delegation
document.addEventListener('click', e => {
  const btn = e.target.closest('.sc-tab-btn');
  if (!btn) return;
  // Deactivate all tabs
  document.querySelectorAll('.sc-tab-btn').forEach(b => {
    b.style.background = 'transparent';
    b.style.borderBottomColor = 'transparent';
    b.style.color = 'var(--muted)';
  });
  // Activate clicked tab
  btn.style.background = 'var(--surface)';
  btn.style.borderBottomColor = 'var(--gold)';
  btn.style.color = 'var(--gold)';
  // Show target panel, hide others
  document.querySelectorAll('.sc-panel').forEach(p => p.style.display = 'none');
  const target = document.getElementById(btn.dataset.target);
  if (target) target.style.display = 'block';
});
document.addEventListener('click', e => {
  const btn = e.target.closest('.priv-btn');
  if (!btn) return;
  const group = btn.closest('.priv-btn-group');
  if (!group) return;
  group.querySelectorAll('.priv-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
});

function showPrivacySettings() {
  const p = currentProfile ?? {};

  // Populate current values
  document.getElementById('pv-username').textContent = p.username ? `@${p.username}` : '(not set)';
  document.getElementById('pv-name').textContent     =
    [p.first_name, p.last_name].filter(Boolean).join(' ') || '(not set)';
  document.getElementById('pv-hcp').textContent      = p.hcp != null ? `${p.hcp}` : '(not set)';
  document.getElementById('pv-mobile').textContent   = p.mobile || '(not set)';
  document.getElementById('pv-email').textContent    = currentUser?.email || '(not set)';

  // Set radio buttons from stored preferences
  setPrivacyRadio('pv-name-radio',   getPrivacyLevel(p.share_name,   p.friends_see_name));
  setPrivacyRadio('pv-hcp-radio',    getPrivacyLevel(p.share_hcp,    p.friends_see_hcp));
  setPrivacyRadio('pv-mobile-radio', getPrivacyLevel(p.share_mobile, p.friends_see_mobile));
  setPrivacyRadio('pv-email-radio',  getPrivacyLevel(p.share_email,  p.friends_see_email));

  showScreen('screen-privacy');
}

document.getElementById('btn-open-privacy')?.addEventListener('click', () => showPrivacySettings());
document.getElementById('privacy-back')?.addEventListener('click', () => showProfile());

document.getElementById('btn-save-privacy')?.addEventListener('click', async () => {
  const nameLevel   = getPrivacyRadio('pv-name-radio');
  const hcpLevel    = getPrivacyRadio('pv-hcp-radio');
  const mobileLevel = getPrivacyRadio('pv-mobile-radio');
  const emailLevel  = getPrivacyRadio('pv-email-radio');

  const updates = {
    share_name:           nameLevel   === 'public',
    friends_see_name:     nameLevel   === 'public' || nameLevel   === 'friends',
    share_hcp:            hcpLevel    === 'public',
    friends_see_hcp:      hcpLevel    === 'public' || hcpLevel    === 'friends',
    share_mobile:         mobileLevel === 'public',
    friends_see_mobile:   mobileLevel === 'public' || mobileLevel === 'friends',
    share_email:          emailLevel  === 'public',
    friends_see_email:    emailLevel  === 'public' || emailLevel  === 'friends',
  };

  const btn = document.getElementById('btn-save-privacy');
  btn.disabled = true; btn.textContent = 'Saving...';
  try {
    await profileSave({ id: currentUser.id, ...updates });
    // Update local profile cache
    Object.assign(currentProfile, updates);
    btn.textContent = 'Saved!';
    setTimeout(() => {
      btn.textContent = 'SAVE PREFERENCES';
      btn.disabled = false;
    }, 1500);
  } catch (err) {
    _tell('Could not save: ' + err.message);
    btn.disabled = false;
    btn.textContent = 'SAVE PREFERENCES';
  }
});

// ================================================================
// TOURNAMENT HUB  (Phase 4)
// ================================================================
// LocalStorage keys used here:
//   lb-tournaments          JSON array of { code, name, status, ... } — minimal hub-list cache
//   lb-organiser-secret-<CODE>  organiser secret for a tournament this device created
//   lb-round-state-<CODE>-<N>-<GID>  per-round-per-group state (used by start-round flow)
// IndexedDB: idbTournaments (tournaments store, v5)
// ================================================================

// ── Helpers ──────────────────────────────────────────────────────

/** SHA-256 hex of a string */
async function _sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Generate a 16-char random organiser secret */
function _genOrganiserSecret() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => chars[b % chars.length]).join('');
}

/** Worker fetch with optional organiser secret header */
async function _tournWorkerFetch(path, method = 'GET', body = null, organiserSecret = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (organiserSecret) headers['X-Organiser-Secret'] = organiserSecret;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(SYNC_WORKER_URL + path, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

/** Load organiser secret for a code from localStorage */
function _getOrganiserSecret(code) {
  try { return localStorage.getItem(`lb-organiser-secret-${code}`) ?? null; } catch { return null; }
}

/** Persist all tournaments from IDB into the lightweight hub cache */
async function _flushTournamentCache() {
  try {
    const all = (await idbTournaments.getAll()).filter(t => t.v !== 2);
    const slim = all.map(t => ({
      code: t.code, name: t.name, status: t.status,
      format: t.format, totalRounds: t.totalRounds, currentRound: t.currentRound,
      isOrganiser: t.isOrganiser, expiresAt: t.expiresAt,
    }));
    localStorage.setItem('lb-tournaments', JSON.stringify(slim));
  } catch {}
}

/** Read the hub-list cache, never throws */
function _readTournamentCache() {
  try { return JSON.parse(localStorage.getItem('lb-tournaments') ?? '[]'); } catch { return []; }
}

// Format label map for display
const TOURN_FORMAT_LABELS = {
  stableford: 'Stableford', strokeplay: 'Strokeplay',
  betterball: 'Better Ball', combined: 'Combined', best2: 'Best 2',
};
const TOURN_HCP_LABELS = {
  none: 'No Adjustment', manual: 'Manual', auto: 'Auto Adjust',
};

// ── Hub screen ───────────────────────────────────────────────────

// Tournaments made before build 20261224d still open on the screens below. New ones are in js/tournament.js.
async function showTournamentHub() {
  await tourneyFlow.hub();
}

async function renderTournamentHub() {
  const listEl      = document.getElementById('hub-active-list');
  const emptyEl     = document.getElementById('hub-empty-state');
  const pastSection = document.getElementById('hub-past-section');
  if (!listEl) return;

  listEl.innerHTML = '<div style="padding:1rem;color:var(--text-muted);text-align:center;font-size:0.9rem;">Loading…</div>';

  try {
    // Merge IDB + cache: IDB is authoritative, cache fills gaps if IDB hasn't loaded yet
    let tourneys = (await idbTournaments.getAll().catch(() => [])).filter(t => t.v !== 2);
    if (!tourneys.length) tourneys = _readTournamentCache();

    const now = Date.now();
    const active = tourneys.filter(t => t.status !== 'completed' && t.status !== 'expired' && (t.expiresAt ?? Infinity) > now);
    const past   = tourneys.filter(t => t.status === 'completed' || t.status === 'expired' || (t.expiresAt ?? Infinity) <= now);

    if (!active.length) {
      listEl.innerHTML = '';
      if (emptyEl) emptyEl.style.display = '';
    } else {
      if (emptyEl) emptyEl.style.display = 'none';
      listEl.innerHTML = active.map(t => _renderHubCard(t)).join('');
      listEl.querySelectorAll('[data-tourn-code]').forEach(card => {
        card.addEventListener('click', () => showTournamentDetail(card.dataset.tournCode));
      });
    }

    if (pastSection) {
      if (past.length) {
        pastSection.style.display = '';
        const pastList = document.getElementById('hub-past-list');
        if (pastList) {
          pastList.innerHTML = past.map(t => _renderHubCard(t, true)).join('');
          pastList.querySelectorAll('[data-tourn-code]').forEach(card => {
            card.addEventListener('click', () => showTournamentDetail(card.dataset.tournCode));
          });
        }
      } else {
        pastSection.style.display = 'none';
      }
    }
  } catch (err) {
    listEl.innerHTML = `<div style="padding:1rem;color:var(--danger);font-size:0.85rem;">Could not load tournaments: ${err.message}</div>`;
  }
}

function _renderHubCard(t, past = false) {
  const fmt   = TOURN_FORMAT_LABELS[t.format] ?? t.format ?? '—';
  const round = t.currentRound ?? 1;
  const total = t.totalRounds ?? '?';
  const badge = t.isOrganiser ? '<span style="font-size:0.7rem;font-weight:800;background:rgba(6,122,69,0.18);color:var(--gold);border:1px solid var(--gold-border);border-radius:4px;padding:0.1em 0.4em;vertical-align:middle;margin-left:0.4rem;">ORG</span>' : '';
  const statusLabel = past
    ? `<span style="color:var(--text-muted);font-size:0.78rem;">Completed</span>`
    : `<span style="color:var(--gold);font-size:0.78rem;font-weight:700;">Round ${round} of ${total}</span>`;
  return `
    <div class="card" data-tourn-code="${t.code}" style="cursor:pointer;margin-bottom:0.5rem;
         padding:0.85rem 1rem;border:1px solid var(--border);">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;">
        <div style="flex:1;min-width:0;">
          <div style="font-weight:800;font-size:1rem;margin-bottom:0.2rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${_esc(t.name ?? 'Tournament')}${badge}
          </div>
          <div style="font-size:0.82rem;color:var(--text-muted);">${fmt} · ${statusLabel}</div>
        </div>
        <div style="font-family:monospace;font-size:0.82rem;font-weight:800;letter-spacing:0.1em;
                    color:var(--gold);flex-shrink:0;margin-top:0.2rem;">${t.code}</div>
      </div>
    </div>`;
}

function _esc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Hub action buttons
document.getElementById('btn-new-tournament')?.addEventListener('click', () => showTournamentNew());
document.getElementById('btn-join-tournament')?.addEventListener('click', () => showTournamentJoin());
document.getElementById('btn-tournament-history')?.addEventListener('click', () => {
  // For now shows the past section; later can have a dedicated screen
  const pastEl = document.getElementById('hub-past-section');
  if (pastEl) pastEl.scrollIntoView({ behavior: 'smooth' });
});

// ── New Tournament Wizard ────────────────────────────────────────

// State held for the duration of the wizard
let _wiz = {};

function showTournamentNew() {
  // Auto-add the organiser (currentProfile) as first player
  const orgName = currentProfile
    ? `${currentProfile.first_name ?? ''} ${currentProfile.last_name ?? ''}`.trim()
    : '';
  const orgHcp  = currentProfile?.hcp ?? 0;
  const initialPlayers = orgName
    ? [{ friendId: currentProfile?.id ?? 'organiser', name: orgName, hcpIndex: orgHcp, isOrganiser: true }]
    : [];

  _wiz = {
    step: 1,
    name: '',
    duration: '3m',
    totalRounds: 3,
    format: 'stableford',
    hcpMode: 'none',
    hcpStrength: 3,
    pairHcpMode: 'shared',      // for betterball/csm: 'shared' | 'individual'
    pairs: null,                // for team formats: [[playerIdx, playerIdx|null], ...]
    courseMode: 'same', teeName: null,
    courseId: null,             // for same-course
    courseIds: [],              // per-round [{ roundNum, courseId }]
    players: initialPlayers,   // [{ friendId, name, hcpIndex }]
  };

  // Reset rounds stepper display
  const dispEl = document.getElementById('tourn-rounds-display');
  const hidEl  = document.getElementById('tourn-num-rounds');
  if (dispEl) dispEl.textContent = '3';
  if (hidEl)  hidEl.value = '3';

  _wizGoStep(1);
  showScreen('screen-tournament-new');
}

// Rounds +/- stepper
document.getElementById('btn-rounds-dec')?.addEventListener('click', () => {
  const hidEl  = document.getElementById('tourn-num-rounds');
  const dispEl = document.getElementById('tourn-rounds-display');
  const cur = parseInt(hidEl?.value ?? '3');
  const next = Math.max(1, cur - 1);
  if (hidEl)  hidEl.value = next;
  if (dispEl) dispEl.textContent = next;
});
document.getElementById('btn-rounds-inc')?.addEventListener('click', () => {
  const hidEl  = document.getElementById('tourn-num-rounds');
  const dispEl = document.getElementById('tourn-rounds-display');
  const cur = parseInt(hidEl?.value ?? '3');
  const next = Math.min(52, cur + 1);
  if (hidEl)  hidEl.value = next;
  if (dispEl) dispEl.textContent = next;
});

function _wizGoStep(step) {
  _wiz.step = step;
  _wizUpdateHeroFormat();
  document.querySelectorAll('.wizard-panel').forEach(p => p.style.display = 'none');
  const panel = document.getElementById(`wizard-step-${step}`);
  if (panel) panel.style.display = '';
  document.querySelectorAll('.wizard-step').forEach(el => {
    const n = parseInt(el.dataset.step);
    el.classList.toggle('active', n === step);
    el.classList.toggle('done', n < step);
  });
  // When entering step 2 refresh panel visibility
  if (step === 2) {
    _wizUpdatePairHcpPanel();
    // Update the selected format indicator to match current state
    const indEl = document.getElementById('wiz-fmt-selected');
    if (indEl && _wiz.format) {
      const _TOURN_FMT_LABELS_LOCAL = {
        stableford:'⭐ Stableford', strokeplay:'Stroke Play',
        betterball:'Better Ball', csm:'Combined',
        foursomes:'Foursomes', greensomes:'🌿 Greensomes',
        scramble:'Scramble (Pair)', best2:'🏅 Best 2', groupscramble:'Group Scramble',
      };
      indEl.textContent = 'Selected: ' + (_TOURN_FMT_LABELS_LOCAL[_wiz.format] ?? _wiz.format);
      indEl.style.display = '';
    }
  }
}

// Back button
document.getElementById('tournament-new-back')?.addEventListener('click', () => {
  if (_wiz.step > 1) _wizGoStep(_wiz.step - 1);
  else showTournamentHub();
});

// ── Step 1 wiring ──

// Duration buttons
document.getElementById('tourn-duration-btns')?.querySelectorAll('[data-dur]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('tourn-duration-btns').querySelectorAll('[data-dur]')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tourn-duration').value = btn.dataset.dur;
    _wiz.duration = btn.dataset.dur;
  });
});

document.getElementById('btn-wizard-1-next')?.addEventListener('click', () => {
  const name = (document.getElementById('tourn-name')?.value ?? '').trim();
  if (!name) { _tell('Please enter a tournament name.'); return; }
  _wiz.name        = name;
  _wiz.duration    = document.getElementById('tourn-duration')?.value ?? '3m';
  _wiz.totalRounds = parseInt(document.getElementById('tourn-num-rounds')?.value ?? '3') || 3;
  _wizGoStep(2);
});

// ── Step 2 wiring ──

// Tournament wizard: formats that require pair assignment before the game starts
const _TOURN_TEAM_FMTS = new Set(['betterball','csm','best2','foursomes','greensomes','scramble','groupscramble']);
// Tournament wizard: formats that support the shared/individual pair-handicap choice
const PAIR_HCP_FORMATS = new Set(['betterball','csm']);

// Format display labels
const _TOURN_FMT_LABELS = {
  stableford:   '⭐ Stableford',
  strokeplay:   'Stroke Play',
  betterball:   'Better Ball',
  csm:          'Combined',
  foursomes:    'Foursomes',
  greensomes:   '🌿 Greensomes',
  scramble:     'Scramble (Pair)',
  best2:        '🏅 Best 2',
  groupscramble:'Group Scramble',
};

function _wizUpdateHeroFormat() {
  const el = document.getElementById('wiz-hero-format');
  if (!el) return;
  const f = _wiz.format;
  el.textContent = f ? (_TOURN_FMT_LABELS[f] ?? f) : '';
  el.style.display = f ? '' : 'none';
}

function _wizSetFormat(fmt) {
  _wiz.format = fmt;
  _wizUpdateHeroFormat();
  const hidEl = document.getElementById('tourn-format');
  if (hidEl) hidEl.value = fmt;
  // Show selected indicator
  const indEl = document.getElementById('wiz-fmt-selected');
  if (indEl) {
    indEl.textContent = 'Selected: ' + (_TOURN_FMT_LABELS[fmt] ?? fmt);
    indEl.style.display = '';
  }
  _wizUpdatePairHcpPanel();
}

function _wizUpdatePairHcpPanel() {
  const panel   = document.getElementById('tourn-pair-hcp-panel');
  if (panel) panel.style.display = PAIR_HCP_FORMATS.has(_wiz.format) ? '' : 'none';
  const gsPanel = document.getElementById('tourn-gs-hcp-panel');
  if (gsPanel) gsPanel.style.display = _wiz.format === 'groupscramble' ? '' : 'none';
  // Show tee shot panel for all scramble formats
  const SCRAMBLE_TOURN_FMTS = new Set(['scramble', 'groupscramble']);
  const drivesPanel = document.getElementById('tourn-drives-panel');
  if (drivesPanel) {
    const show = SCRAMBLE_TOURN_FMTS.has(_wiz.format);
    drivesPanel.style.display = show ? '' : 'none';
    if (show) renderWizDrivesGrids();
  }
}

function renderWizDrivesGrids() {
  // Use player count from wizard step 1 (number of players per group)
  const teamSize  = _wiz.playersPerGroup ?? _wiz.numPlayers ?? 4;
  const numHoles  = 18; // tournaments always play full round initially; no front/back in wizard

  // Try to count par-3s from wizard's selected course/tee (not available in wizard — show generic max)
  const maxTotal = Math.floor(numHoles / teamSize);
  const maxPar3  = 3; // conservative default without course data

  function buildWizGrid(containerId, hintId, max, currentVal, onSelect) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    grid.innerHTML = '';
    for (let i = 0; i <= max; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'holes-btn' + (i === currentVal ? ' active' : '');
      btn.style.cssText = 'padding:0.45rem 0.3rem;font-size:1rem;';
      btn.textContent = i;
      btn.addEventListener('click', () => { onSelect(i); renderWizDrivesGrids(); });
      grid.appendChild(btn);
    }
    const hint = document.getElementById(hintId);
    if (hint) hint.textContent = `Min. per player · max ${max} (18 holes ÷ ${teamSize} players)`;
  }

  buildWizGrid('tourn-drives-total-grid', 'tourn-drives-total-hint', maxTotal,
    _wiz.drivesTotal ?? 0, v => { _wiz.drivesTotal = v || null; });
  buildWizGrid('tourn-drives-par3-grid', 'tourn-drives-par3-hint', maxPar3,
    _wiz.drivesPar3 ?? 0, v => { _wiz.drivesPar3 = v || null; });
}

// Wire wizard cat-tiles (same expand/collapse logic as Play screen initCategoryTiles)
(function initWizCategoryTiles() {
  const tiles = document.querySelectorAll('#tourn-format-tiles .cat-tile');
  tiles.forEach(tile => {
    const formatsId = tile.getAttribute('aria-controls');
    const formatsEl = formatsId ? document.getElementById(formatsId) : null;
    if (!formatsEl) return; // no dropdown (shouldn't happen in wizard)

    holdTouch(tile, () => {
      const opening = tile.getAttribute('aria-expanded') !== 'true';
      // Close all wizard tiles
      tiles.forEach(t => {
        t.setAttribute('aria-expanded', 'false');
        const fid = t.getAttribute('aria-controls');
        const fel = fid ? document.getElementById(fid) : null;
        if (fel) fel.hidden = true;
      });
      if (opening) {
        tile.setAttribute('aria-expanded', 'true');
        formatsEl.hidden = false;
      }
    });
  });
})();

// Wire wizard p2v2 sub-accordions (Pair Up formats)
(function initWizP2v2Accordion() {
  document.querySelectorAll('#wiz-cat-pair-formats .p2v2-row').forEach(row => {
    const btn   = row.querySelector('.wiz-p2v2-fmt-btn');
    const modes = row.querySelector('.p2v2-modes');
    if (!btn || !modes) return;

    holdTouch(btn, () => {
      const opening = !btn.classList.contains('open');
      // Close all pair sub-accordions
      document.querySelectorAll('#wiz-cat-pair-formats .p2v2-fmt-btn').forEach(b => {
        b.classList.remove('open');
        const m = b.closest('.p2v2-row')?.querySelector('.p2v2-modes');
        if (m) m.hidden = true;
      });
      if (opening) {
        btn.classList.add('open');
        modes.hidden = false;
      }
    });

    // Mode buttons — for wizard these just set the format (always Stableford)
    modes.querySelectorAll('.wiz-p2v2-mode-btn').forEach(modeBtn => {
      holdTouch(modeBtn, () => {
        const fmt = modeBtn.dataset.fmt ?? row.dataset.fmt;
        _wizSetFormat(fmt);
        // Close all wizard cat-tiles after selection
        document.querySelectorAll('#tourn-format-tiles .cat-tile').forEach(t => {
          t.setAttribute('aria-expanded', 'false');
          const fid = t.getAttribute('aria-controls');
          const fel = fid ? document.getElementById(fid) : null;
          if (fel) fel.hidden = true;
        });
      });
    });
  });
})();

// Wire wizard flat fmt-btns (Solo Scoring and Team Events)
document.querySelectorAll('#tourn-format-tiles .wiz-fmt-btn').forEach(btn => {
  holdTouch(btn, () => {
    const fmt = btn.dataset.fmt;
    if (!fmt) return;
    _wizSetFormat(fmt);
    // Close all wizard cat-tiles after selection
    document.querySelectorAll('#tourn-format-tiles .cat-tile').forEach(t => {
      t.setAttribute('aria-expanded', 'false');
      const fid = t.getAttribute('aria-controls');
      const fel = fid ? document.getElementById(fid) : null;
      if (fel) fel.hidden = true;
    });
  });
});

document.getElementById('tourn-pair-hcp-btns')?.querySelectorAll('[data-phcp]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('tourn-pair-hcp-btns').querySelectorAll('[data-phcp]')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tourn-pair-hcp-mode').value = btn.dataset.phcp;
    _wiz.pairHcpMode = btn.dataset.phcp;
  });
});

document.getElementById('tourn-gs-hcp-btns')?.querySelectorAll('[data-gshcp]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('tourn-gs-hcp-btns').querySelectorAll('[data-gshcp]')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tourn-gs-hcp-mode').value = btn.dataset.gshcp;
    _wiz.gsHcpMode = btn.dataset.gshcp;
  });
});

document.getElementById('btn-pair-hcp-info')?.addEventListener('click', () => {
  showScreen('screen-pair-hcp-info');
});
document.getElementById('pair-hcp-info-back')?.addEventListener('click', () => {
  showScreen('screen-tournament-new');
  _wizGoStep(2);
});

document.getElementById('tourn-hcp-mode-btns')?.querySelectorAll('[data-hcp]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('tourn-hcp-mode-btns').querySelectorAll('[data-hcp]')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tourn-hcp-mode').value = btn.dataset.hcp;
    _wiz.hcpMode = btn.dataset.hcp;
    const strengthPanel = document.getElementById('tourn-hcp-strength-panel');
    if (strengthPanel) strengthPanel.style.display = btn.dataset.hcp === 'auto' ? '' : 'none';
  });
});

document.getElementById('tourn-strength-btns')?.querySelectorAll('[data-str]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('tourn-strength-btns').querySelectorAll('[data-str]')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tourn-hcp-strength').value = btn.dataset.str;
    _wiz.hcpStrength = parseInt(btn.dataset.str) || 3;
  });
});

document.getElementById('btn-hcp-info')?.addEventListener('click', () => {
  showScreen('screen-tournament-hcp-info');
});
document.getElementById('tournament-hcp-info-back')?.addEventListener('click', () => {
  showScreen('screen-tournament-new');
  _wizGoStep(2);
});

document.getElementById('btn-wizard-2-back')?.addEventListener('click', () => _wizGoStep(1));
document.getElementById('btn-wizard-2-next')?.addEventListener('click', () => {
  _wiz.format      = document.getElementById('tourn-format')?.value ?? 'stableford';
  if (!_wiz.format) { _tell('Please select a scoring format.'); return; }
  _wiz.hcpMode     = document.getElementById('tourn-hcp-mode')?.value ?? 'none';
  _wiz.hcpStrength = parseInt(document.getElementById('tourn-hcp-strength')?.value ?? '3') || 3;
  _wiz.pairHcpMode = document.getElementById('tourn-pair-hcp-mode')?.value ?? 'shared';
  _wiz.gsHcpMode   = document.getElementById('tourn-gs-hcp-mode')?.value ?? 'average';
  _wizBuildCourseStep();
  _wizGoStep(3);
});

// ── Step 3 wiring ──

function _courseSnap(courseId) {
  const c = (allCourses ?? []).find(x => x.id === courseId);
  if (!c) return null;
  return { name: c.name, location: c.location ?? null, town: c.town ?? null, country: c.country ?? null,
    tees: (c.tees ?? []).map(t => ({ name: t.name, color: t.color, courseRating: t.courseRating ?? null,
      slopeRating: t.slopeRating ?? null, si: t.si ?? [], par: t.par ?? [] })) };
}

function _teeOptionsHtml(courseId, selected) {
  const c = (allCourses ?? []).find(x => x.id === courseId);
  const tees = c?.tees ?? [];
  if (!tees.length) return '<option value="">Default tee</option>';
  return tees.map(t => `<option value="${_esc(t.name)}"${t.name === selected ? ' selected' : ''}>${_esc(t.name)}</option>`).join('');
}

function _wizBuildCourseStep() {
  const singleEl   = document.getElementById('tourn-course-single');
  const perRoundEl = document.getElementById('tourn-course-per-round');
  const listEl     = document.getElementById('tourn-course-per-round-list');
  const singleSel  = document.getElementById('tourn-course-select-single');

  // Populate the single-course select
  if (singleSel) {
    singleSel.innerHTML = (allCourses ?? [])
      .map(c => `<option value="${_esc(c.id)}">${_esc(c.name)}</option>`).join('');
  }

  const teeSingle = document.getElementById('tourn-tee-select-single');
  if (singleSel && teeSingle) {
    const refreshTee = () => { teeSingle.innerHTML = _teeOptionsHtml(singleSel.value, teeSingle.value); };
    singleSel.onchange = refreshTee;
    refreshTee();
  }
  const isSame = _wiz.courseMode === 'same';
  if (singleEl)   singleEl.style.display   = isSame ? '' : 'none';
  if (perRoundEl) perRoundEl.style.display  = isSame ? 'none' : '';

  // Per-round: only build round 1 selector (rest set when starting each round)
  if (!isSame && listEl) {
    listEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:0.75rem;">
        <div style="font-size:0.85rem;font-weight:700;white-space:nowrap;">Round 1</div>
        <div class="course-pick" role="button" tabindex="0" aria-label="Choose a course" style="flex:1;"><select tabindex="-1" id="tourn-course-r1" style="font-size:0.95rem;">
          ${(allCourses ?? []).map(c => `<option value="${_esc(c.id)}">${_esc(c.name)}</option>`).join('')}
        </select></div>
      </div>
      <div style="display:flex;align-items:center;gap:0.75rem;">
        <div style="font-size:0.85rem;font-weight:700;white-space:nowrap;">Tees</div>
        <select id="tourn-tee-r1" style="flex:1;font-size:0.95rem;"></select>
      </div>`;
    const r1s = document.getElementById('tourn-course-r1'), t1s = document.getElementById('tourn-tee-r1');
    if (r1s && t1s) { const rf = () => { t1s.innerHTML = _teeOptionsHtml(r1s.value, t1s.value); }; r1s.onchange = rf; rf(); }
  }
}

// Same / different course toggle
document.getElementById('btn-same-course')?.addEventListener('click', () => {
  document.getElementById('btn-same-course')?.classList.add('active');
  document.getElementById('btn-diff-courses')?.classList.remove('active');
  document.getElementById('tourn-course-mode').value = 'same';
  _wiz.courseMode = 'same';
  _wizBuildCourseStep();
});
document.getElementById('btn-diff-courses')?.addEventListener('click', () => {
  document.getElementById('btn-diff-courses')?.classList.add('active');
  document.getElementById('btn-same-course')?.classList.remove('active');
  document.getElementById('tourn-course-mode').value = 'different';
  _wiz.courseMode = 'different';
  _wizBuildCourseStep();
});

document.getElementById('btn-wizard-3-back')?.addEventListener('click', () => _wizGoStep(2));
document.getElementById('btn-wizard-3-next')?.addEventListener('click', () => {
  if (_wiz.courseMode === 'same') {
    _wiz.courseId = document.getElementById('tourn-course-select-single')?.value ?? null;
    _wiz.teeName  = document.getElementById('tourn-tee-select-single')?.value || null;
  } else {
    const r1 = document.getElementById('tourn-course-r1')?.value ?? null;
    const t1 = document.getElementById('tourn-tee-r1')?.value || null;
    _wiz.courseIds = r1 ? [{ roundNum: 1, courseId: r1, teeName: t1 }] : [];
  }
  _wizBuildPlayersStep();
  _wizGoStep(4);
});

// ── Step 4 wiring ──

// _wiz.players = [{ friendId, name, hcpIndex }]
function _wizBuildPlayersStep() {
  _wizRenderPlayerList();
  const countEl = document.getElementById('tourn-player-count-label');
  if (countEl) countEl.textContent = `${_wiz.players.length} player${_wiz.players.length !== 1 ? 's' : ''} added`;
}

function _wizRenderPlayerList() {
  _ensurePlayerCardStyles();
  const listEl = document.getElementById('tourn-player-list');
  if (!listEl) return;
  if (!_wiz.players.length) {
    listEl.innerHTML = '<div style="padding:0.5rem 0;font-size:0.85rem;color:var(--text-muted);text-align:center;">No players added yet</div>';
    return;
  }
  if (_wiz.format === 'groupscramble') {
    // Show all players as a single joined team with team HCP badge
    const hcpArr   = _wiz.players.map(p => p.hcpIndex ?? 0);
    const teamHcp  = hcpArr.length
      ? texasTeamHandicap(hcpArr, _wiz.gsHcpMode ?? 'average', 100)
      : '—';
    let teamHtml = `<div style="background:var(--surface2);border:1px solid var(--border);
        border-radius:var(--radius-sm);padding:0.6rem 0.75rem;margin-bottom:0.5rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
        <span style="font-weight:800;font-size:0.95rem;color:var(--gold);">Group Scramble Team</span>
        <span style="font-size:0.85rem;font-weight:700;color:var(--muted2);">Team HCP ${teamHcp}</span>
      </div>
      <div class="pp-grid">`;
    _wiz.players.forEach((p, i) => {
      teamHtml += `<div class="pp-card pp-paired" style="position:relative;">
        <button data-wiz-remove="${i}" style="position:absolute;top:4px;right:4px;
                background:none;border:none;color:var(--danger);font-size:0.85rem;
                cursor:pointer;padding:2px 5px;line-height:1;border-radius:4px;">✕</button>
        <div class="pp-name" style="font-size:14px;padding-right:1.4rem;">${_esc(p.name)}</div>
        <div class="pp-bottom" style="margin-top:auto;">
          <div class="pp-stat">
            <div class="pp-stat-label">HCP Index</div>
            <div class="pp-stat-value">${p.hcpIndex ?? '—'}</div>
          </div>
        </div>
      </div>`;
    });
    teamHtml += `</div></div>`;
    listEl.innerHTML = teamHtml;
  } else {
    listEl.innerHTML = `<div class="pp-grid">${_wiz.players.map((p, i) => `
      <div class="pp-card" style="position:relative;">
        <button data-wiz-remove="${i}" style="position:absolute;top:4px;right:4px;
                background:none;border:none;color:var(--danger);font-size:0.85rem;
                cursor:pointer;padding:2px 5px;line-height:1;border-radius:4px;">✕</button>
        <div class="pp-name" style="font-size:14px;padding-right:1.4rem;">${_esc(p.name)}</div>
        <div class="pp-bottom" style="margin-top:auto;">
          <div class="pp-stat">
            <div class="pp-stat-label">HCP Index</div>
            <div class="pp-stat-value">${p.hcpIndex ?? '—'}</div>
          </div>
        </div>
      </div>`).join('')}</div>`;
  }

  listEl.querySelectorAll('[data-wiz-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      _wiz.players.splice(parseInt(btn.dataset.wizRemove), 1);
      _wizBuildPlayersStep();
    });
  });
}

document.getElementById('btn-tourn-add-player')?.addEventListener('click', () => {
  _openFriendPickerForWizard();
});

function _openFriendPickerForWizard() {
  _ensurePlayerCardStyles();
  // Use allFriends (already loaded global) — field is .hcp, not .hcpIndex
  const all = allFriends ?? [];
  if (!all.length) {
    _tell('No friends saved yet. Add players in the Friends & Players tab first.');
    return;
  }

  // Exclude already-added players (match by profileId or name)
  const available = all.filter(f =>
    !_wiz.players.some(wp =>
      (f.profileId && wp.friendId === f.profileId) ||
      (wp.name === (f.name || f.username))
    )
  );

  if (!available.length) {
    _tell('All your friends are already in the tournament.');
    return;
  }

  const existing = document.getElementById('modal-wiz-friend-pick');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'modal-wiz-friend-pick';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal-box" style="max-width:380px;display:flex;flex-direction:column;max-height:85vh;">
      <div class="modal-header">
        <div class="modal-title">Add Players</div>
        <button class="btn-close" id="wiz-fp-close">✕</button>
      </div>
      <div id="wiz-fp-list" style="flex:1;overflow-y:auto;padding:0.5rem;">
        <div class="pp-grid">
        ${available.map(f => {
          const name = f.name || f.username || '(no name)';
          const hcp  = f.hcp ?? 0;
          const pid  = f.profileId ?? f.id ?? name;
          return `<label class="wiz-fp-row pp-card" data-fp-id="${_esc(String(pid))}"
            data-fp-name="${_esc(name)}"
            data-fp-hcp="${hcp}"
            style="cursor:pointer;position:relative;">
            <input type="checkbox" class="wiz-fp-cb" style="position:absolute;top:6px;right:6px;
              width:1.1rem;height:1.1rem;accent-color:var(--gold);flex-shrink:0;" />
            <div class="pp-name" style="font-size:14px;padding-right:1.4rem;">${_esc(name)}</div>
            <div class="pp-bottom" style="margin-top:auto;">
              <div class="pp-stat">
                <div class="pp-stat-label">HCP Index</div>
                <div class="pp-stat-value">${hcp != null ? hcp : '—'}</div>
              </div>
            </div>
          </label>`;
        }).join('')}
        </div>
      </div>
      <div style="padding:0.75rem 1rem;border-top:1px solid var(--border);">
        <button id="wiz-fp-add" class="btn btn-primary" style="width:100%;font-weight:700;" disabled>
          Add Selected Players
        </button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  // Keep Add button label and enabled state in sync with checkboxes
  function _syncAddBtn() {
    const checked = modal.querySelectorAll('.wiz-fp-cb:checked');
    const btn = document.getElementById('wiz-fp-add');
    if (!btn) return;
    const n = checked.length;
    btn.disabled = n === 0;
    btn.textContent = n === 0 ? 'Add Selected Players'
      : n === 1 ? 'Add 1 Player'
      : `Add ${n} Players`;
  }

  document.getElementById('wiz-fp-close')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

  modal.querySelectorAll('.wiz-fp-row').forEach(row => {
    row.addEventListener('change', () => {
      const cb = row.querySelector('.wiz-fp-cb');
      row.classList.toggle('pp-paired', !!cb?.checked);
      _syncAddBtn();
    });
  });

  document.getElementById('wiz-fp-add')?.addEventListener('click', () => {
    modal.querySelectorAll('.wiz-fp-cb:checked').forEach(cb => {
      const row = cb.closest('.wiz-fp-row');
      if (!row) return;
      _wiz.players.push({
        friendId: row.dataset.fpId,
        name:     row.dataset.fpName,
        hcpIndex: parseFloat(row.dataset.fpHcp) || 0,
      });
    });
    modal.remove();
    _wizBuildPlayersStep();
  });
}

document.getElementById('btn-wizard-4-back')?.addEventListener('click', () => _wizGoStep(3));
document.getElementById('btn-wizard-4-next')?.addEventListener('click', () => {
  // Team formats need a pairing step; solo formats create directly
  if (_TOURN_TEAM_FMTS.has(_wiz.format)) {
    _wizBuildPairingStep();
    _wizGoStep(5);
  } else {
    _wizCreateTournament();
  }
});

// ── Player card styles (shared across wizard, setup, review, pairs screens) ──
function _ensurePlayerCardStyles() {
  if (document.getElementById('pp-styles')) return;
  const s = document.createElement('style');
  s.id = 'pp-styles';
  s.textContent = `
    .pp-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
    .pp-pair-row { grid-column:span 2; display:flex; gap:0; position:relative; }
    .pp-card { flex:1; min-width:0; background:var(--surface-2,rgba(255,255,255,0.05));
      border:1.5px solid var(--border,rgba(255,255,255,0.12)); border-radius:12px;
      padding:10px 11px 9px; display:flex; flex-direction:column; gap:6px;
      user-select:none; -webkit-user-select:none;
      transition:transform 0.12s ease,box-shadow 0.12s ease,border-color 0.15s ease,opacity 0.15s ease; }
    .pp-card.pp-drag { cursor:grab; touch-action:none; }
    .pp-card.pp-drag:active { cursor:grabbing; }
    .pp-card.pp-paired { border-color:var(--gold); box-shadow:0 0 10px rgba(6,122,69,0.25); }
    .pp-pair-row .pp-card:first-child { border-radius:12px 0 0 12px; border-right:none; }
    .pp-pair-row .pp-card:last-child  { border-radius:0 12px 12px 0; border-left:none; }
    .pp-card.pp-drop-target { border-color:var(--gold)!important;
      box-shadow:0 0 0 2px var(--gold),0 0 16px rgba(6,122,69,0.45)!important;
      animation:pp-pulse 0.85s ease-in-out infinite alternate; }
    @keyframes pp-pulse { from{box-shadow:0 0 0 1.5px var(--gold),0 0 8px rgba(6,122,69,0.3)} to{box-shadow:0 0 0 2.5px var(--gold),0 0 20px rgba(6,122,69,0.55)} }
    .pp-pair-divider { position:relative;width:0;display:flex;align-items:center;justify-content:center;z-index:2; }
    .pp-chain { position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
      width:18px;height:18px;background:var(--gold);border-radius:50%;
      display:flex;align-items:center;justify-content:center;font-size:9px;color:#111;
      box-shadow:0 0 6px rgba(6,122,69,0.5);pointer-events:none; }
    .pp-name { font-size:15px;font-weight:900;line-height:1.2;overflow:hidden;
      display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical; }
    .pp-bottom { display:flex;align-items:flex-end;justify-content:space-between;gap:4px; }
    .pp-stat { display:flex;flex-direction:column;gap:1px; }
    .pp-stat-right { text-align:right; }
    .pp-stat-label { font-size:8.5px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:var(--text-muted);line-height:1; }
    .pp-stat-value { font-size:15px;font-weight:900;color:var(--gold);font-variant-numeric:tabular-nums;line-height:1; }
    .pp-partner { font-size:10px;font-weight:700;color:var(--text-muted);line-height:1; }
    .pp-partner.pp-partner-active { color:var(--gold-light,#f0bb3a); }
    @keyframes pp-snap-left  { 0%{transform:translateX(0) scale(1)} 35%{transform:translateX(-8px) scale(1.05)} 65%{transform:translateX(2px) scale(0.98)} 100%{transform:translateX(0) scale(1)} }
    @keyframes pp-snap-right { 0%{transform:translateX(0) scale(1)} 35%{transform:translateX(8px) scale(1.05)} 65%{transform:translateX(-2px) scale(0.98)} 100%{transform:translateX(0) scale(1)} }
    .pp-snap-left  { animation:pp-snap-left  0.22s cubic-bezier(0.34,1.56,0.64,1) both; }
    .pp-snap-right { animation:pp-snap-right 0.22s cubic-bezier(0.34,1.56,0.64,1) both; }
  `;
  document.head.appendChild(s);
}

// ── Step 5: Pairing — PairPicker drag-to-pair ──

/* PairPicker
   Renders a drag-to-pair card grid.  Each card shows:
     - Player name (large, bold)
     - Bottom-left:  "Index" label + value in gold
     - Bottom-right: "Playing" label + partner abbrev (gold) or "—" (dim)
   Drag (pointer events) one card onto another to pair; drag a paired card
   away from its partner to unpair.  A spring-bounce animation fires on snap.
   Writes results back to _wiz.pairs on every change.
*/
class PairPicker {
  constructor(container, players, initialPairs, onChange, options = {}) {
    this.container  = container;
    this.players    = players;   // array of { name, hcpIndex }
    this.pairs      = initialPairs; // array of [idxA, idxB|null]
    this.onChange   = onChange;
    this.pairHcpFn  = options.pairHcpFn ?? null; // (piA, piB) => number
    this._drag      = null;
    this._injectStyles();
    this.render();
  }

  // ── flat index → pair + slot ──
  _findSlot(playerIdx) {
    for (let pi = 0; pi < this.pairs.length; pi++) {
      for (let si = 0; si < 2; si++) {
        if (this.pairs[pi][si] === playerIdx) return { pi, si };
      }
    }
    return null;
  }

  _partnerOf(playerIdx) {
    const slot = this._findSlot(playerIdx);
    if (!slot) return null;
    const other = this.pairs[slot.pi][slot.si === 0 ? 1 : 0];
    return other != null ? other : null;
  }

  _abbrev(name) {
    if (!name) return '—';
    const p = name.trim().split(/\s+/);
    return p.length > 1 ? p[0][0] + '. ' + p.slice(1).join(' ') : name;
  }

  _cardHTML(playerIdx) {
    const p       = this.players[playerIdx];
    const hcp     = p.hcpIndex != null ? p.hcpIndex : '—';
    const hcp2    = p.hcpIndex2 != null ? p.hcpIndex2 : null; // optional second stat (e.g. course hcp)
    const isPaired = this._partnerOf(playerIdx) != null;
    return `
      <div class="pp-card pp-drag${isPaired ? ' pp-paired' : ''}" data-pidx="${playerIdx}">
        <div class="pp-name">${_esc(p.name)}</div>
        <div class="pp-bottom">
          <div class="pp-stat">
            <div class="pp-stat-label">Index</div>
            <div class="pp-stat-value">${_esc(String(hcp))}</div>
          </div>
          ${hcp2 != null ? `<div class="pp-stat pp-stat-right">
            <div class="pp-stat-label">Course HCP</div>
            <div class="pp-stat-value" style="font-size:13px;">${_esc(String(hcp2))}</div>
          </div>` : ''}
        </div>
      </div>`;
  }

  render() {
    // Group into paired rows (span 2 cols) + solo cards
    const done   = new Set();
    const rows   = [];
    this.pairs.forEach(pair => {
      const [a, b] = pair;
      if (b != null) {
        rows.push({ type: 'pair', a, b });
        done.add(a); done.add(b);
      } else {
        rows.push({ type: 'solo', a });
        done.add(a);
      }
    });

    let html = '<div class="pp-grid">';
    rows.forEach(row => {
      if (row.type === 'pair') {
        let pairHcpBadge = '';
        if (this.pairHcpFn) {
          const ph = this.pairHcpFn(row.a, row.b);
          pairHcpBadge = `<div class="pp-pair-hcp" style="
            position:absolute;top:-0.9rem;right:0;
            font-size:0.65rem;font-weight:800;color:var(--gold);
            text-transform:uppercase;letter-spacing:0.06em;
            background:var(--surface-2,rgba(20,20,20,0.85));
            padding:1px 6px;border-radius:4px;pointer-events:none;">
            Pair HCP ${ph}</div>`;
        }
        html += `<div class="pp-pair-row" style="position:relative;margin-top:${this.pairHcpFn ? '0.9rem' : '0'};">` +
                pairHcpBadge +
                this._cardHTML(row.a) +
                `<div class="pp-pair-divider"><span class="pp-chain">⛓</span></div>` +
                this._cardHTML(row.b) + `</div>`;
      } else {
        html += this._cardHTML(row.a);
      }
    });
    html += '</div>';

    this.container.innerHTML = html;
    this._bindPointer();
  }

  _bindPointer() {
    this.container.querySelectorAll('.pp-card').forEach(card => {
      card.addEventListener('pointerdown', e => this._onDown(e, card));
    });
  }

  _onDown(e, card) {
    // Only primary pointer / left button
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    card.setPointerCapture(e.pointerId);

    const rect    = card.getBoundingClientRect();
    const playerIdx = +card.dataset.pidx;

    // Create ghost
    const ghost = card.cloneNode(true);
    ghost.style.cssText = `
      position:fixed;left:${rect.left}px;top:${rect.top}px;
      width:${rect.width}px;height:${rect.height}px;
      pointer-events:none;z-index:9999;opacity:0.92;
      transform:scale(1.07);
      box-shadow:0 8px 24px rgba(0,0,0,0.55),0 0 0 2px var(--gold),0 0 14px rgba(6,122,69,0.4);
      border-color:var(--gold);transition:none;`;
    document.body.appendChild(ghost);

    // Dim the origin card
    card.style.opacity = '0.3';

    this._drag = {
      ghost, card, playerIdx,
      ox: e.clientX - rect.left,
      oy: e.clientY - rect.top,
      over: null,
    };

    const onMove = e2 => this._onMove(e2);
    const onUp   = e2 => { this._onUp(e2); card.releasePointerCapture(e2.pointerId); card.removeEventListener('pointermove', onMove); card.removeEventListener('pointerup', onUp); };
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerup', onUp);
  }

  _onMove(e) {
    const d = this._drag;
    if (!d) return;
    const x = e.clientX - d.ox;
    const y = e.clientY - d.oy;
    d.ghost.style.left = x + 'px';
    d.ghost.style.top  = y + 'px';

    // Hit-test other cards
    d.ghost.style.display = 'none';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    d.ghost.style.display = '';
    const target = el?.closest('.pp-card');

    // Update drop-target highlight
    if (d.over && d.over !== target) {
      d.over.classList.remove('pp-drop-target');
    }
    if (target && target !== d.card) {
      target.classList.add('pp-drop-target');
      d.over = target;
    } else {
      d.over = null;
    }
  }

  _onUp(e) {
    const d = this._drag;
    this._drag = null;
    if (!d) return;

    // Clean up ghost + dim
    d.ghost.remove();
    d.card.style.opacity = '';
    if (d.over) d.over.classList.remove('pp-drop-target');

    const targetCard = d.over;
    if (!targetCard) { this.render(); return; }

    const fromIdx = d.playerIdx;
    const toIdx   = +targetCard.dataset.pidx;
    if (fromIdx === toIdx) { this.render(); return; }

    this._doPair(fromIdx, toIdx);
  }

  _doPair(fromIdx, toIdx) {
    // Unpair each from their current partner first
    this._unpair(fromIdx);
    this._unpair(toIdx);

    // Find their (now-solo) slots
    const fromSlot = this._findSlot(fromIdx);
    const toSlot   = this._findSlot(toIdx);

    // Merge: put toIdx into fromIdx's pair, remove toIdx's solo pair
    if (fromSlot && toSlot) {
      this.pairs[fromSlot.pi][1] = toIdx;
      // Remove toIdx's now-empty pair entry
      this.pairs.splice(toSlot.pi, 1);
    }

    this.render();
    this._snapAnimation(fromIdx, toIdx);
    this.onChange(this.pairs);
  }

  _unpair(playerIdx) {
    const slot = this._findSlot(playerIdx);
    if (!slot) return;
    const { pi, si } = slot;
    const partnerSlot = si === 0 ? 1 : 0;
    const partner = this.pairs[pi][partnerSlot];
    if (partner == null) return; // already solo

    // Split: current pair becomes two solo entries
    const a = this.pairs[pi][0];
    const b = this.pairs[pi][1];
    this.pairs.splice(pi, 1, [a, null], [b, null]);
  }

  _snapAnimation(idxA, idxB) {
    // Find the two cards in the re-rendered DOM and fire spring animation
    const cards = this.container.querySelectorAll('.pp-card');
    cards.forEach(c => {
      const idx = +c.dataset.pidx;
      if (idx === idxA) { c.classList.add('pp-snap-left');  c.addEventListener('animationend', () => c.classList.remove('pp-snap-left'),  { once: true }); }
      if (idx === idxB) { c.classList.add('pp-snap-right'); c.addEventListener('animationend', () => c.classList.remove('pp-snap-right'), { once: true }); }
    });
  }

  _injectStyles() { _ensurePlayerCardStyles(); }
}

function _wizBuildPairingStep() {
  const listEl = document.getElementById('wiz-pair-list');
  const warnEl = document.getElementById('wiz-pair-warning');
  if (!listEl) return;

  const players = _wiz.players;

  // Initialise pairs array: all solo until the user drags to pair
  if (!_wiz.pairs || _wiz.pairs.length !== players.length) {
    _wiz.pairs = players.map((_, i) => [i, null]);
  }

  // Odd-player warning
  const odd = players.length % 2 !== 0;
  if (warnEl) {
    warnEl.style.display = odd ? '' : 'none';
    warnEl.textContent   = odd ? 'Odd number of players — one player will remain solo.' : '';
  }

  // Build display player list with both HCP index and course HCP
  const ppPlayers = players.map(p => ({
    name:      p.name,
    hcpIndex:  p.hcpIndex ?? 0,
    hcpIndex2: p.courseHcp ?? p.hcpIndex ?? 0,
  }));

  new PairPicker(listEl, ppPlayers, _wiz.pairs, updatedPairs => {
    _wiz.pairs = updatedPairs;
  });
}

document.getElementById('btn-wizard-5-back')?.addEventListener('click', () => _wizGoStep(4));
document.getElementById('btn-wizard-5-create')?.addEventListener('click', () => _wizCreateTournament());

async function _wizCreateTournament() {
  if (!_wiz.players.length) {
    if (!(await _ask('Create the tournament with no players?', 'You can add players later, from the organiser page.', 'Create it'))) return;
  }

  const isTeam = _TOURN_TEAM_FMTS.has(_wiz.format);
  const btn = document.getElementById(isTeam ? 'btn-wizard-5-create' : 'btn-wizard-4-next');
  if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }

  try {
    const secret = _genOrganiserSecret();
    const hash   = await _sha256(secret);

    // Build courses array for the Worker
    let courses;
    if (_wiz.courseMode === 'same' && _wiz.courseId) {
      courses = Array.from({ length: _wiz.totalRounds }, (_, i) => ({ roundNum: i + 1, courseId: _wiz.courseId, teeName: _wiz.teeName ?? null, courseSnapshot: _courseSnap(_wiz.courseId) }));
    } else {
      courses = (_wiz.courseIds ?? []).map(c => ({ ...c, courseSnapshot: _courseSnap(c.courseId) }));
    }

    // Build pairs array (indices → player names) for team formats
    let pairsPayload = null;
    if (_TOURN_TEAM_FMTS.has(_wiz.format) && _wiz.pairs?.length) {
      pairsPayload = _wiz.pairs.map(pair => pair.map(idx => idx != null ? _wiz.players[idx]?.name ?? null : null));
    }

    const payload = {
      name:         _wiz.name,
      totalRounds:  _wiz.totalRounds,
      format:       _wiz.format,
      hcpMode:      _wiz.hcpMode,
      hcpStrength:  _wiz.hcpMode === 'auto' ? _wiz.hcpStrength : null,
      pairHcpMode:  PAIR_HCP_FORMATS.has(_wiz.format) ? (_wiz.pairHcpMode ?? 'shared') : null,
      gsHcpMode:      _wiz.format === 'groupscramble' ? (_wiz.gsHcpMode ?? 'average') : null,
      drivesTotal:    ['scramble','groupscramble'].includes(_wiz.format) ? (_wiz.drivesTotal ?? null) : null,
      drivesPar3:     ['scramble','groupscramble'].includes(_wiz.format) ? (_wiz.drivesPar3  ?? null) : null,
      pairs:          pairsPayload,
      duration:     _wiz.duration,
      organiserHash: hash,
      courses,
    };

    // 1. Create tournament in Worker (gets code + expiresAt back)
    const resp = await _tournWorkerFetch('/tournament', 'POST', payload, secret);
    const code = resp.code;
    if (!code) throw new Error('No code returned from server');

    // 2. Persist organiser secret locally
    try { localStorage.setItem(`lb-organiser-secret-${code}`, secret); } catch {}

    // 3. Create roster (POST players)
    if (_wiz.players.length) {
      const rosterPlayers = _wiz.players.map(p => ({
        name:          p.name,
        handicapIndex: p.hcpIndex,
        friendsId:     p.friendId ?? null,
      }));
      await _tournWorkerFetch(`/roster/${code}`, 'POST', { players: rosterPlayers }, secret);
    }

    // 4. Fetch fresh tournament record from Worker and store in IDB
    const tournRecord = await _tournWorkerFetch(`/tournament/${code}`);
    const toStore = {
      ...tournRecord,
      code,
      isOrganiser:   true,
      organiserHash: hash,  // store hash locally so we know we're organiser
      rosterCachedAt: null,
    };
    await idbTournaments.put(toStore);
    await _flushTournamentCache();

    // 5. Navigate to organiser admin screen
    showTournamentOrganiserAdmin(code);

  } catch (err) {
    _tell('Could not create tournament: ' + err.message);
    if (btn) { btn.disabled = false; btn.textContent = _TOURN_TEAM_FMTS.has(_wiz.format) ? 'CREATE →' : 'NEXT →'; }
  }
}

// ── Join Tournament Screen ───────────────────────────────────────

function showTournamentJoin() {
  // Reset
  const codeEl    = document.getElementById('join-tournament-code');
  const errEl     = document.getElementById('join-code-error');
  const previewEl = document.getElementById('join-preview-card');
  if (codeEl)    { codeEl.value = ''; }
  if (errEl)     { errEl.style.display = 'none'; errEl.textContent = ''; }
  if (previewEl) { previewEl.style.display = 'none'; }
  showScreen('screen-tournament-join');
  setTimeout(() => codeEl?.focus(), 200);
}

document.getElementById('tournament-join-back')?.addEventListener('click', () => showTournamentHub());

document.getElementById('join-tournament-code')?.addEventListener('input', e => {
  e.target.value = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
});

document.getElementById('btn-join-lookup')?.addEventListener('click', async () => {
  const code   = (document.getElementById('join-tournament-code')?.value ?? '').trim().toUpperCase();
  const errEl  = document.getElementById('join-code-error');
  const btn    = document.getElementById('btn-join-lookup');
  if (!code) { if (errEl) { errEl.textContent = 'Enter a code.'; errEl.style.display = ''; } return; }

  btn.disabled = true; btn.textContent = 'Looking up…';
  if (errEl) errEl.style.display = 'none';

  try {
    const data = await _tournWorkerFetch(`/tournament/${code}`);
    _renderJoinPreview(code, data);
  } catch (err) {
    if (errEl) { errEl.textContent = '❌ ' + (err.message ?? 'Not found'); errEl.style.display = ''; }
  } finally {
    btn.disabled = false; btn.textContent = 'LOOK UP →';
  }
});

function _renderJoinPreview(code, t) {
  const card   = document.getElementById('join-preview-card');
  const nameEl = document.getElementById('join-preview-name');
  const metaEl = document.getElementById('join-preview-meta');
  const playEl = document.getElementById('join-preview-players');
  const alrEl  = document.getElementById('join-already-joined');
  if (!card) return;

  if (nameEl) nameEl.textContent = t.name ?? code;
  if (metaEl) {
    const fmt = TOURN_FORMAT_LABELS[t.format] ?? t.format ?? '—';
    const hcp = TOURN_HCP_LABELS[t.hcpMode] ?? t.hcpMode ?? '—';
    metaEl.textContent = `${fmt} · ${t.totalRounds} round${t.totalRounds !== 1 ? 's' : ''} · ${hcp}`;
  }

  // Check if already joined
  const existing = _readTournamentCache().find(tc => tc.code === code);
  if (alrEl) alrEl.style.display = existing ? '' : 'none';

  // Show roster preview (fetch from Worker)
  if (playEl) {
    playEl.textContent = 'Loading players…';
    _tournWorkerFetch(`/roster/${code}`).then(r => {
      const players = r.players ?? [];
      playEl.textContent = players.length
        ? players.map(p => p.name).join(', ')
        : 'No players yet.';
    }).catch(() => { playEl.textContent = '—'; });
  }

  card.style.display = '';

  document.getElementById('btn-join-tourn-confirm').onclick = async () => {
    const joinBtn = document.getElementById('btn-join-tourn-confirm');
    joinBtn.disabled = true; joinBtn.textContent = 'Joining…';
    try {
      // Store the tournament record locally
      const toStore = { ...t, code, isOrganiser: false, rosterCachedAt: null };
      const _tmo = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);
      try {
        await _tmo(idbTournaments.put(toStore), 5000);
        await _tmo(_flushTournamentCache(), 5000);
      } catch (idbErr) {
        // Local DB slow/stale — keep going: record in the lightweight cache so the
        // tournament still appears, and the detail screen re-saves it when it loads.
        console.warn('[join] local save failed, using cache fallback:', idbErr);
        try {
          const cache = _readTournamentCache().filter(tc => tc.code !== code);
          cache.push({ code, name: t.name, status: t.status, format: t.format,
            totalRounds: t.totalRounds, currentRound: t.currentRound, isOrganiser: false, expiresAt: t.expiresAt });
          localStorage.setItem('lb-tournaments', JSON.stringify(cache));
        } catch {}
      }
      joinBtn.disabled = false; joinBtn.textContent = 'JOIN TOURNAMENT →';
      showTournamentDetail(code);
    } catch (err) {
      _tell('Could not join: ' + err.message);
      joinBtn.disabled = false; joinBtn.textContent = 'JOIN TOURNAMENT →';
    }
  };
}

// ── Tournament Detail Screen ─────────────────────────────────────

async function showTournamentDetail(code) {
  const nameEl     = document.getElementById('td-tournament-name');
  const metaEl     = document.getElementById('td-meta');
  const standEl    = document.getElementById('td-standings');
  const roundsEl   = document.getElementById('td-rounds');
  const startBtn   = document.getElementById('btn-start-next-round');
  const roundNumEl = document.getElementById('td-next-round-num');
  const rejoinBtn  = document.getElementById('btn-view-leaderboard');
  const adminBtn   = document.getElementById('btn-td-organiser-admin');
  const awaitEl    = document.getElementById('td-awaiting-finalisation');

  if (nameEl) nameEl.textContent = '…';
  if (metaEl) metaEl.textContent = '';
  showScreen('screen-tournament-detail');

  try {
    // Always fetch fresh from Worker so round statuses are up to date.
    // Merge with IDB to preserve isOrganiser flag and cached fields.
    let t = await idbTournaments.get(code).catch(() => null);
    try {
      const fresh = await _tournWorkerFetch(`/tournament/${code}`);
      t = { ...(t ?? {}), ...fresh, code,
            isOrganiser: t?.isOrganiser ?? false,
            rosterCachedAt: t?.rosterCachedAt ?? null };
      await idbTournaments.put(t);
      await _flushTournamentCache();
    } catch {
      // Worker unreachable — fall back to cached IDB data
      if (!t) throw new Error('Tournament not found');
    }

    const isOrganiser = !!(t.isOrganiser || _getOrganiserSecret(code));
    if (nameEl) nameEl.textContent = t.name ?? code;
    if (metaEl) {
      const fmt = TOURN_FORMAT_LABELS[t.format] ?? t.format ?? '—';
      metaEl.textContent = `${fmt} · ${t.totalRounds} rounds`;
    }

    // Rounds list
    const rounds = t.rounds ?? [];
    if (roundsEl) {
      roundsEl.innerHTML = rounds.length
        ? rounds.map(r => {
            const statusIcon = { scheduled:'📅', inProgress:'🟢', awaitingFinalisation:'⏳', finalised:'✅' }[r.status] ?? '—';
            return `<div style="display:flex;align-items:center;gap:0.75rem;padding:0.5rem 0;
                                border-bottom:1px solid var(--border);">
              <div style="font-size:1.1rem;">${statusIcon}</div>
              <div>
                <div style="font-weight:700;font-size:0.92rem;">Round ${r.roundNum}</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">
                  ${r.status === 'finalised' ? 'Finalised' : r.status === 'inProgress' ? 'In progress' : r.status === 'awaitingFinalisation' ? 'Awaiting finalisation' : 'Scheduled'}
                </div>
              </div>
            </div>`;
          }).join('')
        : '<div style="font-size:0.85rem;color:var(--text-muted);padding:0.5rem 0;">No rounds yet.</div>';
    }

    // Which round is next?
    const nextRound = rounds.find(r => r.status === 'scheduled') ?? null;
    const awaitingRound = rounds.find(r => r.status === 'awaitingFinalisation') ?? null;
    const liveRound = rounds.find(r => r.status === 'inProgress') ?? null;

    // Awaiting finalisation notice
    if (awaitEl) {
      if (awaitingRound) {
        awaitEl.style.display = '';
        const awn = document.getElementById('td-awaiting-round-num');
        if (awn) awn.textContent = awaitingRound.roundNum;
      } else {
        awaitEl.style.display = 'none';
      }
    }

    // Start next round button
    if (startBtn) {
      if (nextRound && !awaitingRound) {
        startBtn.style.display = '';
        if (roundNumEl) roundNumEl.textContent = nextRound.roundNum;
        startBtn.onclick = () => showTournamentStartRound(code, nextRound.roundNum, t);
      } else {
        startBtn.style.display = 'none';
      }
    }

    // Rejoin live round
    if (rejoinBtn) {
      if (liveRound) {
        rejoinBtn.style.display = '';
        rejoinBtn.onclick = () => {
          // Check per-round localStorage for a saved group state
          const key = `lb-round-state-${code}-${liveRound.roundNum}`;
          const saved = (() => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } })();
          if (saved && gameState) { enterGameScreen(); }
          else showHome(); // fallback — Active Games card will handle it
        };
      } else {
        rejoinBtn.style.display = 'none';
      }
    }

    // Organiser Admin button
    if (adminBtn) adminBtn.style.display = isOrganiser ? '' : 'none';
    if (adminBtn) adminBtn.onclick = () => showTournamentOrganiserAdmin(code);

    // Secondary buttons — View Leaderboard opens the in-app hub leaderboard
    const lbViewBtn = document.getElementById('btn-td-view-leaderboard-full');
    if (lbViewBtn) {
      // Show leaderboard for the most recent non-scheduled round, or round 1 as fallback
      const _finalisedMax = rounds.filter(r => r.status === 'finalised').reduce((max, r) => Math.max(max, r.roundNum), 0);
      const lbRound = liveRound?.roundNum
        ?? awaitingRound?.roundNum
        ?? (_finalisedMax > 0 ? _finalisedMax : 1);
      lbViewBtn.onclick = () => showTournamentHubLeaderboard(code, lbRound);
    }

    // Remove / leave tournament
    const removeBtn = document.getElementById('btn-td-remove-tournament');
    if (removeBtn) {
      removeBtn.textContent = isOrganiser ? 'Delete Tournament' : 'Remove from My List';
      removeBtn.onclick = async () => {
        const sure = isOrganiser
          ? await _ask(`Delete ${t.name ?? code} for everyone?`, 'This can’t be undone.', 'Delete tournament', { danger: true })
          : await _ask(`Remove ${t.name ?? code}?`, 'It goes from your tournament list only.', 'Remove it');
        if (!sure) return;
        // Remove from IDB and local cache
        await idbTournaments.delete(code).catch(() => {});
        try {
          const cache = _readTournamentCache().filter(tc => tc.code !== code);
          localStorage.setItem('lb-tournaments', JSON.stringify(cache));
        } catch {}
        // Remove organiser secret if present
        try { localStorage.removeItem(`lb-organiser-secret-${code}`); } catch {}
        showTournamentHub();
      };
    }

    // Back
    document.getElementById('tournament-detail-back').onclick = () => showTournamentHub();

    // Standings — minimal: just list round totals per player from KV (future enhancement)
    if (standEl) {
      standEl.innerHTML = '<div style="font-size:0.82rem;color:var(--text-muted);">Standings available after first round is finalised.</div>';
    }

  } catch (err) {
    if (nameEl) nameEl.textContent = 'Error';
    _tell('Could not load tournament: ' + err.message);
  }
}

// ── Start Round Screen ───────────────────────────────────────────

async function showTournamentStartRound(code, roundNum, tournRecord) {
  _ensurePlayerCardStyles();
  const numEl   = document.getElementById('tsr-round-num');
  const nameEl  = document.getElementById('tsr-tourn-name');
  const listEl  = document.getElementById('tsr-player-list');
  const noteEl  = document.getElementById('tsr-hcp-note');
  const crsCard = document.getElementById('tsr-course-card');
  const crsSel  = document.getElementById('tsr-course-select');

  if (numEl)  numEl.textContent  = roundNum;
  if (nameEl) nameEl.textContent = tournRecord?.name ?? code;
  if (listEl) listEl.innerHTML   = 'Loading roster…';
  showScreen('screen-tournament-start-round');

  try {
    const secret  = _getOrganiserSecret(code);
    // Fetch roster and already-claimed players for this round in parallel
    const [roster, claimedData] = await Promise.all([
      _tournWorkerFetch(`/roster/${code}`, 'GET', null, secret),
      _tournWorkerFetch(`/roster/${code}/claimed/${roundNum}`).catch(() => ({ claimed: {} })),
    ]);
    const players = roster.players ?? [];
    // claimed: { [playerId]: { groupId, claimedAt } }
    let claimed = claimedData.claimed ?? {};

    // Course: if same course for all rounds, pre-select; else show picker
    // Check courses[] array first, then fall back to rounds[].courseId (also stored per-round by Worker)
    const courses    = tournRecord?.courses ?? [];
    const thisRound  = courses.find(c => c.roundNum === roundNum);
    const roundsArr  = tournRecord?.rounds ?? [];
    const thisRoundEntry = roundsArr.find(r => r.roundNum === roundNum);
    const resolvedCourseId = thisRound?.courseId ?? thisRoundEntry?.courseId ?? null;
    // Joined from another device: import the organiser's course if we don't have it locally
    if (resolvedCourseId && !(allCourses ?? []).some(c => c.id === resolvedCourseId)) {
      const snap = thisRound?.courseSnapshot;
      if (snap?.tees?.length) {
        try {
          await courseSave({ id: resolvedCourseId, name: snap.name, location: snap.location, town: snap.town,
            country: snap.country, tees: snap.tees, isDefault: false, createdBy: currentUser?.id ?? null });
          allCourses = await coursesLoadAll();
        } catch (e) { console.warn('[tsr] course import failed', e); }
      }
    }
    const hasCourse  = !!resolvedCourseId && (allCourses ?? []).some(c => c.id === resolvedCourseId);

    if (crsCard) crsCard.style.display = hasCourse ? 'none' : '';
    if (crsSel) {
      crsSel.innerHTML = (allCourses ?? []).map(c => `<option value="${_esc(c.id)}">${_esc(c.name)}</option>`).join('');
      if (resolvedCourseId) crsSel.value = resolvedCourseId;
    }

    // Handicap note
    if (noteEl && tournRecord?.hcpMode !== 'none') {
      noteEl.style.display = '';
      const modeLabel = TOURN_HCP_LABELS[tournRecord.hcpMode] ?? tournRecord.hcpMode;
      noteEl.textContent = `${modeLabel} handicaps will be applied. Adjusted indices are shown below.`;
    } else if (noteEl) {
      noteEl.style.display = 'none';
    }

    const isGS = tournRecord?.format === 'groupscramble';

    // Player checklist
    if (listEl) {
      if (!players.length) {
        listEl.innerHTML = '<div style="font-size:0.85rem;color:var(--text-muted);">No players in roster yet.</div>';
      } else {
        const _toggleCard = (label) => {
          const cb = label.querySelector('input[type=checkbox]');
          if (cb) label.classList.toggle('pp-paired', cb.checked);
        };

        if (isGS) {
          // Group Scramble: show all roster players as a single joined team
          const gsHcpMode = tournRecord?.gsHcpMode ?? 'average';
          const hcpArr    = players.map(p => p.adjustedHcp ?? p.originalHcp ?? p.hcpIndex ?? 0);
          const teamHcp   = hcpArr.length ? texasTeamHandicap(hcpArr, gsHcpMode, 100) : '—';
          let gsHtml = `<div style="background:var(--surface2);border:1px solid var(--border);
              border-radius:var(--radius-sm);padding:0.6rem 0.75rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
              <span style="font-weight:800;font-size:0.95rem;color:var(--gold);">Group Scramble Team</span>
              <span style="font-size:0.85rem;font-weight:700;color:var(--muted2);">Team HCP ${teamHcp}</span>
            </div>
            <div class="pp-grid">`;
          players.forEach(p => {
            const origHcp = p.originalHcp ?? p.hcpIndex ?? 0;
            const adjHcp  = p.adjustedHcp  ?? origHcp;
            gsHtml += `<label class="pp-card" style="cursor:pointer;position:relative;" data-tsr-label>
              <input type="checkbox" data-player-id="${_esc(p.playerId ?? p.id)}"
                data-player-name="${_esc(p.name)}"
                data-player-orig-hcp="${origHcp}"
                data-player-adj-hcp="${adjHcp}"
                style="position:absolute;top:6px;right:6px;width:1.1rem;height:1.1rem;accent-color:var(--gold);">
              <div class="pp-name" style="font-size:14px;padding-right:1.4rem;">${_esc(p.name)}</div>
              <div class="pp-bottom" style="margin-top:auto;">
                <div class="pp-stat">
                  <div class="pp-stat-label">Player Index</div>
                  <div class="pp-stat-value">${fmtHandicap(origHcp)}</div>
                </div>
                <div class="pp-stat pp-stat-right">
                  <div class="pp-stat-label">Temp Index</div>
                  <div class="pp-stat-value">${fmtHandicap(adjHcp)}</div>
                </div>
              </div>
            </label>`;
          });
          gsHtml += `</div></div>`;
          listEl.innerHTML = gsHtml;
        } else {
          // Determine which roster players are already friends / the current user
          const myId = _cfProfileLoad()?.id ?? null;
          const friendIds = new Set(allFriends.map(f => f.cfProfileId).filter(Boolean));

          listEl.innerHTML = `<div class="pp-grid">${players.map(p => {
            const origHcp  = p.originalHcp ?? p.hcpIndex ?? 0;
            const adjHcp   = p.adjustedHcp ?? origHcp;
            const pid      = p.playerId ?? p.id ?? null;
            const isMe     = pid && pid === myId;
            const isFriend = pid && friendIds.has(pid);
            const _nmKey   = (p.name ?? '').trim().toLowerCase();
            const isFriendByName = allFriends.some(f => (f.name || `${f.firstName ?? f.first_name ?? ''} ${f.lastName ?? f.last_name ?? ''}`).trim().toLowerCase() === _nmKey);
            const _myName  = `${currentProfile?.first_name ?? ''} ${currentProfile?.last_name ?? ''}`.trim().toLowerCase();
            const isMeByName = !!_myName && _myName === _nmKey;
            const canAdd   = pid && !isMe && !isMeByName && !isFriend && !isFriendByName;
            const isClaimed = pid && !!claimed[pid];
            return `<label class="pp-card${isClaimed ? ' pp-card-taken' : ''}"
              style="cursor:${isClaimed ? 'default' : 'pointer'};position:relative;${isClaimed ? 'opacity:0.45;' : ''}"
              data-tsr-label${isClaimed ? '' : ''}>
              <input type="checkbox" data-player-id="${_esc(pid)}"
                data-player-name="${_esc(p.name)}"
                data-player-orig-hcp="${origHcp}"
                data-player-adj-hcp="${adjHcp}"
                ${isClaimed ? 'disabled' : ''}
                style="position:absolute;top:6px;right:6px;
                  width:1.1rem;height:1.1rem;accent-color:var(--gold);">
              <div class="pp-name" style="font-size:14px;padding-right:1.4rem;">${_esc(p.name)}</div>
              ${isClaimed ? `<div style="font-size:0.6rem;color:var(--muted);margin-top:0.15rem;letter-spacing:0.02em;">Already in a group</div>` : ''}
              ${canAdd && !isClaimed ? `<button class="btn-add-to-friends" data-pid="${_esc(pid)}"
                data-pname="${_esc(p.name)}" data-phcp="${origHcp}"
                style="align-self:flex-start;margin:0.25rem 0 0.35rem;font-size:0.65rem;
                  padding:0.2rem 0.45rem;border-radius:4px;border:1px solid var(--accent,#3b82f6);
                  background:transparent;color:var(--accent,#3b82f6);cursor:pointer;line-height:1.2;"
                title="Add ${_esc(p.name)} to your friends">＋ Friend</button>` : ''}
              <div class="pp-bottom" style="margin-top:auto;">
                <div class="pp-stat">
                  <div class="pp-stat-label">Player Index</div>
                  <div class="pp-stat-value">${fmtHandicap(origHcp)}</div>
                </div>
                <div class="pp-stat pp-stat-right">
                  <div class="pp-stat-label">Temp Index</div>
                  <div class="pp-stat-value">${fmtHandicap(adjHcp)}</div>
                </div>
              </div>

            </label>`;
          }).join('')}</div>`;

          // Wire Add-to-friends buttons (stop propagation so label click isn't triggered)
          listEl.querySelectorAll('.btn-add-to-friends').forEach(btn => {
            btn.addEventListener('click', async (e) => {
              e.preventDefault(); e.stopPropagation();
              btn.disabled = true; btn.textContent = '…';
              try {
                const pid   = btn.dataset.pid;
                const pname = btn.dataset.pname;
                const phcp  = parseFloat(btn.dataset.phcp) || 0;
                // Fetch the CF profile so we get alias etc.
                let cfProfile = null;
                try { cfProfile = await _workerFetch(`/player/${pid}`); } catch {}
                if (cfProfile) {
                  await _addFriendFromCFProfile(cfProfile);
                } else {
                  // Fallback: create a guest profile from roster data
                  const nameParts = pname.trim().split(/\s+/);
                  await guestProfileCreate(currentUser?.id ?? null, {
                    name: pname, first_name: nameParts[0] ?? pname,
                    last_name: nameParts.slice(1).join(' ') ?? '',
                    hcp: phcp, cfProfileId: pid,
                  });
                  allFriends = await friendsLoad(currentUser?.id ?? null);
                }
                btn.textContent = '✓';
                btn.style.borderColor = '#48bb78'; btn.style.color = '#48bb78';
                // Mark as added so re-render isn't needed
                friendIds.add(pid);
              } catch (err) {
                console.error('[tsr] add friend failed:', err);
                btn.disabled = false; btn.textContent = '＋ Friend';
              }
            });
          });
        }
        listEl.querySelectorAll('[data-tsr-label]').forEach(label => {
          label.addEventListener('change', (e) => {
            const cb = label.querySelector('input[type=checkbox]');
            if (cb?.checked) {
              const alreadyChecked = [...listEl.querySelectorAll('input[type=checkbox]:checked')].length;
              if (alreadyChecked > 4) {
                cb.checked = false;
                _tell('A playing group can have a maximum of 4 players.');
                return;
              }
            }
            _toggleCard(label);
          });
        });
      }
    }

    // Launch button
    const launchBtn = document.getElementById('btn-tsr-launch');
    if (launchBtn) {
      launchBtn.onclick = async () => {
        const checked = [...(listEl?.querySelectorAll('input[type=checkbox]:checked') ?? [])];
        if (!checked.length) { _tell('Select at least one player for this group.'); return; }
        launchBtn.disabled = true;
        launchBtn.textContent = 'Checking…';
        const selectedPlayers = checked.map(cb => ({
          playerId:     cb.dataset.playerId,
          name:         cb.dataset.playerName,
          hcpIndex:     parseFloat(cb.dataset.playerOrigHcp) || 0,  // raw profile index
          gameHandicap: parseFloat(cb.dataset.playerAdjHcp)  || 0,  // adjusted playing handicap
        }));

        // Determine course — prefer pre-resolved value, then picker, then rounds entry
        let courseId = resolvedCourseId ?? crsSel?.value ?? null;

        // Build a group ID
        const groupId = `g${Date.now()}`;

        // Claim these players in CF so other devices see them as taken
        const playerNames = {};
        selectedPlayers.forEach(p => { if (p.playerId) playerNames[p.playerId] = p.name; });
        try {
          const claimPayload = {
            roundNum, groupId,
            playerIds: selectedPlayers.map(p => p.playerId).filter(Boolean),
            playerNames,
          };
          // Use raw fetch so we can read the 409 body before throwing
          const claimR = await fetch(`${SYNC_WORKER_URL}/roster/${code}/claim`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(claimPayload),
            signal: AbortSignal.timeout(8000),
          });
          const claimData = await claimR.json().catch(() => ({}));
          if (claimR.status === 409 && claimData.conflictingPlayers?.length) {
            const names = claimData.conflictingPlayers.map(c => c.name || c.playerId).join(', ');
            _tell(`These players have already been picked by another group:\n${names}\n\nPlease deselect them and try again.`);
            // Refresh claimed state and grey out conflicting cards immediately
            try {
              const fresh = await _tournWorkerFetch(`/roster/${code}/claimed/${roundNum}`);
              claimed = fresh.claimed ?? {};
            } catch {}
            (claimData.conflictingPlayers ?? []).forEach(c => {
              const cb = listEl?.querySelector(`input[data-player-id="${CSS.escape(c.playerId)}"]`);
              if (cb) {
                cb.checked = false; cb.disabled = true;
                const lbl = cb.closest('label');
                if (lbl) { lbl.style.opacity = '0.45'; lbl.style.cursor = 'default'; }
              }
            });
            launchBtn.disabled = false;
            launchBtn.textContent = 'Tee Off →';
            return;
          }
          // Non-conflict error (network, 5xx, etc.) — non-fatal, proceed optimistically
          if (!claimR.ok) console.warn('[tsr] claim HTTP', claimR.status, '— proceeding anyway');
        } catch (claimErr) {
          // Network failure — non-fatal, proceed optimistically
          console.warn('[tsr] claim failed (non-fatal):', claimErr);
        }
        const stateKey = `lb-round-state-${code}-${roundNum}-${groupId}`;
        try {
          localStorage.setItem(stateKey, JSON.stringify({
            code, roundNum, groupId, courseId, players: selectedPlayers,
            startedAt: new Date().toISOString(),
          }));
        } catch {}

        // Import tournament context into the main setup flow and start a game
        setup.tournamentId     = code;
        setup.tournRoundNumber = roundNum;
        setup.players = selectedPlayers.map(p => ({
          name: p.name, hcpIndex: p.hcpIndex,           // true index
          tournAdjustedIndex: p.gameHandicap || p.hcpIndex, // index after tournament adjustments
          tournamentPlayerId: p.playerId,
        }));
        setup.courseId  = courseId;
        {
          const tn = thisRound?.teeName ?? null;
          const crs = (allCourses ?? []).find(c => c.id === courseId);
          const ti  = tn ? (crs?.tees ?? []).findIndex(t => t.name === tn) : -1;
          if (ti >= 0) setup.teeIdx = ti;
        }
        setup.scoring   = tournRecord?.format ?? 'stableford';
        // Tournaments offer Combined Score as Stableford only
        if (setup.scoring === 'csm') setup.teamScoringMode = 'stableford';
        setup.holes     = 18;
        setup.numGroups  = 1;
        setup.numPlayers = selectedPlayers.length;
        // Thread Group Scramble HCP mode + tee shot config from tournament record
        if (isGS) setup.gsHcpMode = tournRecord?.gsHcpMode ?? 'average';
        if (isGS || tournRecord?.format === 'scramble') {
          setup.texasDrivesTotal = tournRecord?.drivesTotal ?? null;
          setup.texasDrivesPar3  = tournRecord?.drivesPar3  ?? null;
        }
        try {
          buildSetupReview();
          showScreen('screen-setup-review');
        } catch (err) {
          console.error('[tsr] launch failed:', err);
          _tell('Could not start the round: ' + (err?.message ?? err));
        }
        launchBtn.disabled = false;
        launchBtn.textContent = 'Launch Round →';
      };
    }

    document.getElementById('tournament-start-round-back').onclick = () => showTournamentDetail(code);

  } catch (err) {
    if (listEl) listEl.innerHTML = `<div style="color:var(--danger);font-size:0.85rem;">Error: ${err.message}</div>`;
  }
}

// ── Organiser Admin Screen ───────────────────────────────────────

async function showTournamentOrganiserAdmin(code) {
  const nameEl     = document.getElementById('oa-tourn-name');
  const rosterEl   = document.getElementById('oa-roster-table');
  const roundsEl   = document.getElementById('oa-rounds-list');
  const conflictsEl = document.getElementById('oa-conflicts');
  if (nameEl) nameEl.textContent = code;
  if (rosterEl)  rosterEl.innerHTML  = 'Loading…';
  if (roundsEl)  roundsEl.innerHTML  = '';
  showScreen('screen-tournament-organiser-admin');

  const secret = _getOrganiserSecret(code);

  try {
    const [tournData, rosterData] = await Promise.all([
      _tournWorkerFetch(`/tournament/${code}`),
      _tournWorkerFetch(`/roster/${code}`, 'GET', null, secret),
    ]);

    if (nameEl) nameEl.textContent = tournData.name ?? code;

    const players = rosterData.players ?? [];
    const rounds  = tournData.rounds   ?? [];
    const isAuto  = tournData.hcpMode === 'auto';

    // ── Roster table ──
    if (rosterEl) {
      if (!players.length) {
        rosterEl.innerHTML = '<div style="font-size:0.85rem;color:var(--text-muted);">No players in roster.</div>';
      } else {
        const hcpCols = isAuto
          ? '<th style="padding:0.4rem 0.5rem;text-align:right;">Orig HCP</th><th style="padding:0.4rem 0.5rem;text-align:right;">Adj HCP</th>'
          : '<th style="padding:0.4rem 0.5rem;text-align:right;">HCP</th>';

        const rows = players.map(p => {
          const hcpCells = isAuto
            ? `<td style="padding:0.4rem 0.5rem;text-align:right;font-variant-numeric:tabular-nums;">${p.originalHcp ?? '—'}</td>
               <td style="padding:0.4rem 0.5rem;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;color:var(--gold);">${p.adjustedHcp ?? p.originalHcp ?? '—'}</td>`
            : `<td style="padding:0.4rem 0.5rem;text-align:right;">${p.originalHcp ?? '—'}</td>`;
          return `<tr>
            <td style="padding:0.4rem 0.5rem;font-weight:600;">${_esc(p.name)}</td>
            ${hcpCells}
            <td style="padding:0.4rem 0.5rem;font-size:0.75rem;color:var(--text-muted);">${_esc(p.playerId ?? '')}</td>
          </tr>`;
        }).join('');

        rosterEl.innerHTML = `
          <table style="width:100%;border-collapse:collapse;font-size:0.85rem;">
            <thead>
              <tr style="font-size:0.72rem;font-weight:800;letter-spacing:0.05em;
                         text-transform:uppercase;color:var(--text-muted);
                         border-bottom:1px solid var(--border);">
                <th style="padding:0.4rem 0.5rem;text-align:left;">Player</th>
                ${hcpCols}
                <th style="padding:0.4rem 0.5rem;text-align:left;">ID</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>`;
      }
    }

    // ── Rounds list with finalise buttons ──
    if (roundsEl) {
      roundsEl.innerHTML = rounds.map(r => {
        const canFinalise = r.status === 'inProgress' || r.status === 'awaitingFinalisation';
        const statusLabel = { scheduled:'Scheduled', inProgress:'In progress', awaitingFinalisation:'Awaiting finalisation', finalised:'Finalised' }[r.status] ?? r.status;
        return `
          <div class="card" style="padding:0.75rem 1rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
              <div>
                <div style="font-weight:700;">Round ${r.roundNum}</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">${statusLabel}</div>
              </div>
              ${canFinalise && secret
                ? `<button class="btn btn-outline" data-finalise-round="${r.roundNum}"
                           style="padding:0.5rem 0.85rem;font-size:0.82rem;font-weight:800;
                                  border-color:var(--gold-border);color:var(--gold);">
                     Finalise
                   </button>`
                : (r.status === 'finalised' ? '<span style="color:var(--green);font-size:0.85rem;font-weight:700;">Done</span>' : '')}
            </div>
          </div>`;
      }).join('') || '<div style="font-size:0.85rem;color:var(--text-muted);">No rounds yet.</div>';

      // Wire finalise buttons
      roundsEl.querySelectorAll('[data-finalise-round]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const roundNum = parseInt(btn.dataset.finaliseRound);
          await _organiserFinaliseRound(code, roundNum, secret, tournData);
        });
      });
    }

    // Conflicts placeholder
    if (conflictsEl) conflictsEl.style.display = 'none';

    // Back + late joiner
    document.getElementById('tournament-organiser-admin-back').onclick = () => showTournamentHub();
    document.getElementById('btn-oa-add-late-joiner').onclick = () => _tell('Late-joiner flow coming soon.');

    // Go to tournament hub
    const goHubBtn = document.getElementById('btn-oa-go-hub');
    if (goHubBtn) goHubBtn.onclick = () => showTournamentHub();

    // Show tournament code button
    const showCodeBtn = document.getElementById('btn-oa-show-code');
    if (showCodeBtn) showCodeBtn.onclick = () => _showTournamentCodeModal(code);

  } catch (err) {
    if (rosterEl) rosterEl.innerHTML = `<div style="color:var(--danger);">Error: ${err.message}</div>`;
  }
}

function _showTournamentCodeModal(code) {
  const modal    = document.getElementById('modal-tourn-code');
  const codeEl   = document.getElementById('modal-code-display');
  const linkEl   = document.getElementById('modal-invite-link');
  const copyBtn  = document.getElementById('btn-copy-invite');
  const closeBtn = document.getElementById('btn-tourn-code-close');
  if (!modal) return;

  const inviteLink = `${location.origin}/?join=${code}`;
  if (codeEl) codeEl.textContent = code;
  if (linkEl) linkEl.textContent = inviteLink;

  modal.style.display = 'flex';
  modal.classList.add('open');

  if (copyBtn) {
    copyBtn.onclick = () => {
      navigator.clipboard.writeText(inviteLink).then(() => {
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
      }).catch(() => {
        copyBtn.textContent = 'Copy failed';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
      });
    };
  }
  const _close = () => { modal.style.display = 'none'; modal.classList.remove('open'); };
  if (closeBtn) closeBtn.onclick = _close;
  modal.onclick = e => { if (e.target === modal) _close(); };
}

async function _organiserFinaliseRound(code, roundNum, secret, tournData, force = false) {
  const btn = document.querySelector(`[data-finalise-round="${roundNum}"]`);
  if (btn) { btn.disabled = true; btn.textContent = 'Finalising…'; }

  try {
    const body = force ? { force: true } : {};
    const resp = await _tournWorkerFetch(`/tournament/${code}/finalise/${roundNum}`, 'POST', body, secret);

    if (resp.requiresConfirm) {
      // Force-confirm gate: show excluded players and ask organiser to confirm
      const excNames = (resp.excluded ?? []).map(p => p.name ?? p).join(', ') || 'some players';
      const mean = resp.meanPreview != null ? ` (mean: ${resp.meanPreview.toFixed(1)} pts)` : '';
      const msg = `${resp.validCount ?? 0} valid score${(resp.validCount ?? 0) !== 1 ? 's' : ''} received${mean}.\n\nExcluded (DNF or incomplete): ${excNames}\n\nThe excluded players get no adjustment for this round.`;
      if (await _ask('Finalise this round?', msg, 'Finalise anyway')) {
        await _organiserFinaliseRound(code, roundNum, secret, tournData, true);
      } else {
        if (btn) { btn.disabled = false; btn.textContent = 'Finalise'; }
      }
      return;
    }

    // Success — refresh the screen
    // Update IDB tournament record
    try {
      const fresh = await _tournWorkerFetch(`/tournament/${code}`);
      await idbTournaments.put({ ...fresh, code, isOrganiser: true, rosterCachedAt: null });
      await _flushTournamentCache();
    } catch {}

    _tell(`Round ${roundNum} finalised! Adjustments applied.`);
    showTournamentOrganiserAdmin(code);

  } catch (err) {
    _tell('Finalise failed: ' + err.message);
    if (btn) { btn.disabled = false; btn.textContent = 'Finalise'; }
  }
}

// ── Profile screen: wire the Friends & Players button ────────────

document.getElementById('btn-profile-friends')?.addEventListener('click', () => showFriends());


// ================================================================
// TOURNAMENT HUB LEADERBOARD  (post-round end screen)
// ================================================================
// Called after a hub tournament round is saved.
// Pulls all scores from the worker, shows a ranked table per player
// with their total pts and the handicap adjustment applied this round.
// ================================================================

async function showTournamentHubLeaderboard(code, roundNum) {
  if (!code) { showHome(); return; }

  showScreen('screen-tourn-hub-lb');

  const nameEl     = document.getElementById('thbl-tourn-name');
  const statusEl   = document.getElementById('thbl-status');
  const tableEl    = document.getElementById('thbl-table');
  const refreshBtn = document.getElementById('btn-thbl-refresh');
  const finishBtn  = document.getElementById('btn-thbl-finish');

  // Tournament name
  if (nameEl) {
    try {
      const t = await idbTournaments.get(code);
      nameEl.textContent = t?.name ?? code;
    } catch { nameEl.textContent = code; }
  }

  if (finishBtn) finishBtn.onclick = () => showHome();

  // Which round did we just complete?
  // roundNum is passed from the end-round handler; fall back to _tournState if not provided.
  if (!roundNum || roundNum < 1) {
    try { const ts = _tournState(); roundNum = ts.currentRound > 0 ? ts.currentRound : 1; } catch { roundNum = 1; }
  }

  // Organiser secret — only present on the device that created the tournament
  const secret = _getOrganiserSecret(code);

  async function _loadAndRender() {
    if (statusEl) { statusEl.textContent = 'Loading scores…'; statusEl.style.display = ''; }
    if (tableEl)  tableEl.innerHTML = '';

    try {
      // Fetch raw scores
      console.log('[lb] fetching scores for code=', code, 'roundNum=', roundNum, 'secret=', !!secret);
      const data = await _workerFetch(`/scores/${code.toUpperCase()}`);
      console.log('[lb] scores response:', JSON.stringify(data).slice(0, 300));

      // Check if all players have completed 18 holes for this round
      const thisRoundEntries = (data?.rounds ?? []).filter(r => (r.round ?? 1) === roundNum);
      const allIn = thisRoundEntries.length > 0 &&
        thisRoundEntries.every(r =>
          (r.players ?? []).every(p => (p.holesPlayed ?? 18) >= 18)
        );
      console.log('[lb] thisRoundEntries=', thisRoundEntries.length, 'allIn=', allIn);
      if (thisRoundEntries.length) {
        thisRoundEntries.forEach(r => r.players?.forEach(p =>
          console.log('[lb] player', p.name, 'holesPlayed=', p.holesPlayed)));
      }

      // Auto-finalise if organiser — worker is idempotent and returns cached adjustments instantly
      // Don't gate on allIn: even after the round is done, we need adjustments to display the Cut column
      let adjustments = null, _needsConfirm = false;
      if (secret) {
        try {
          if (statusEl) { statusEl.textContent = 'All scores in — applying adjustments…'; statusEl.style.display = ''; }
          console.log('[lb] calling finalise for round', roundNum);
          const resp = await _tournWorkerFetch(`/tournament/${code}/finalise/${roundNum}`, 'POST', {}, secret);
          console.log('[lb] finalise response:', JSON.stringify(resp).slice(0, 300));
          if (resp?.adjustments?.length) {
            adjustments = resp.adjustments;
          }
          if (resp?.requiresConfirm && statusEl) {
            _needsConfirm = true;
            const ex = (resp.excluded ?? []).map(p => p.name ?? p).join(', ');
            statusEl.textContent = `Handicap adjustments not applied yet — waiting for complete scores from: ${ex}. Finalise the round from Organiser Admin when ready.`;
            statusEl.style.display = '';
          }
          // Update local IDB tournament record with new state
          try {
            const fresh = await _tournWorkerFetch(`/tournament/${code}`);
            await idbTournaments.put({ ...fresh, code, isOrganiser: true, rosterCachedAt: null });
          } catch {}
        } catch (finErr) {
          console.error('[lb] finalise error:', finErr);
        }
      } else {
        console.log('[lb] no organiser secret — reading adjustments from roster');
        try {
          const ro = await _tournWorkerFetch(`/roster/${code}`);
          const list = (ro.players ?? []).map(rp => {
            const h = (rp.adjustments ?? []).find(x => x.round === roundNum);
            return h ? { playerId: rp.playerId, name: rp.name, before: h.before, after: h.after, delta: h.delta, mean: h.mean, excluded: false } : null;
          }).filter(Boolean);
          if (list.length) adjustments = list;
        } catch (e) { console.warn('[lb] roster adjustments unavailable', e); }
      }

      if (statusEl && !_needsConfirm) statusEl.style.display = 'none';

      // Determine total rounds for the tournament so we always render the
      // correct number of columns — even mid-round when the server only has
      // data for completed rounds.
      let totalRounds = 1;
      try {
        const t = await idbTournaments.get(code);
        if (t?.totalRounds > 1) totalRounds = t.totalRounds;
      } catch {}
      // Fallback: use the highest round number seen in server data
      const serverMaxRound = Math.max(...(data?.rounds ?? []).map(r => r.round ?? 1), 0);
      if (serverMaxRound > totalRounds) totalRounds = serverMaxRound;

      _renderHubLbTable(tableEl, data, adjustments, roundNum, totalRounds);

    } catch (fetchErr) {
      console.error('[lb] load error:', fetchErr);
      if (statusEl) { statusEl.textContent = 'Could not load scores — check connection and refresh.'; }
    }
  }

  if (refreshBtn) refreshBtn.onclick = () => _loadAndRender();

  await _loadAndRender();
}

function _renderHubLbTable(tableEl, data, adjustments, roundNum, totalRounds) {
  if (!tableEl) return;
  const rounds = data?.rounds ?? [];

  // totalRounds: the declared length of the tournament (may be larger than server data).
  // numRounds: how many rounds we'll show columns for — always at least totalRounds
  //            so the table is stable as rounds arrive.
  const serverMaxRound = rounds.length ? Math.max(...rounds.map(r => r.round ?? 1)) : 1;
  const numRounds = Math.max(totalRounds ?? 1, serverMaxRound);
  const isMultiRound = numRounds > 1;

  if (!rounds.length) {
    tableEl.innerHTML = '<p style="text-align:center;padding:2rem;color:var(--text-muted);">No scores yet — waiting for groups to finish.</p>';
    return;
  }

  // Build adjustment lookup by player name
  const adjByName = {};
  if (adjustments) {
    for (const a of adjustments) {
      if (a.name) adjByName[a.name] = a;
    }
  }

  // Aggregate by player name across all rounds.
  // For incomplete rounds (holes < 18) we track holesPlayed so we can note it.
  const byPlayer = {};
  for (const r of rounds) {
    for (const p of (r.players ?? [])) {
      if (!p.name) continue;
      if (!byPlayer[p.name]) {
        byPlayer[p.name] = { name: p.name, roundMap: {}, totalPts: 0, hcp: p.hcp ?? 0, maxHolesThisRound: 0 };
      }
      const entry = byPlayer[p.name];
      const rn  = r.round ?? 1;
      const pts = p.pts ?? p.total ?? 0;
      const hp  = p.holesPlayed ?? 18;
      entry.totalPts += pts;
      entry.hcp = p.hcp ?? entry.hcp;
      entry.roundMap[rn] = { pts, holesPlayed: hp };
      // Track holes played for current round only (for the "thru" note)
      if (rn === roundNum) entry.maxHolesThisRound = Math.max(entry.maxHolesThisRound, hp);
    }
  }

  const players = Object.values(byPlayer);
  // Sort by total tournament points descending
  players.sort((a, b) => b.totalPts - a.totalPts);

  const showAdj = adjustments && adjustments.length > 0;

  // Update hero subtitle
  const subtitleEl = document.getElementById('thbl-subtitle');
  if (subtitleEl) {
    if (isMultiRound) {
      const completedRounds = new Set(rounds.map(r => r.round ?? 1)).size;
      const allDone = completedRounds >= numRounds;
      subtitleEl.textContent = allDone
        ? `Tournament total — ${numRounds} rounds`
        : `Tournament total (R${completedRounds} of ${numRounds} complete)`;
    } else {
      subtitleEl.textContent = `Round ${roundNum} scores`;
    }
  }

  // Column headers — always render numRounds columns in multi-round mode
  let ptsHdr;
  if (isMultiRound) {
    ptsHdr = Array.from({ length: numRounds }, (_, i) => {
      const rn = i + 1;
      const isLive = rn === roundNum;
      const style = isLive
        ? `${_thStyle()};color:var(--accent,#3b82f6);`
        : _thStyle();
      return `<th style="${style}">R${rn}</th>`;
    }).join('') + `<th style="${_thStyle()}">Tot</th>`;
  } else {
    ptsHdr = `<th style="${_thStyle()}">Pts</th>`;
  }

  const rows = players.map((p, rank) => {
    const badge = rank === 0 ? '🥇' : rank === 1 ? '🥈' : rank === 2 ? '🥉' : `${rank+1}`;
    const adj   = adjByName[p.name];

    // Show holes-played note for the current round if not complete
    const curRoundEntry = p.roundMap[roundNum];
    const curHoles = curRoundEntry?.holesPlayed ?? 18;
    const thruNote = curHoles < 18
      ? ` <span style="font-size:0.7rem;color:var(--text-muted);">(thru ${curHoles})</span>`
      : '';

    // Adjustment cell
    let adjCell = '';
    if (showAdj) {
      if (adj && !adj.excluded) {
        const sign  = adj.delta < 0 ? '' : '+';
        const color = adj.delta < 0 ? '#e53e3e' : '#38a169';
        adjCell = `<td style="${_tdStyle()};color:${color};font-weight:800;">${sign}${adj.delta.toFixed(1)}</td>`;
      } else {
        adjCell = `<td style="${_tdStyle()};color:var(--text-muted);">–</td>`;
      }
    }

    // Score cells
    let ptsCells;
    if (isMultiRound) {
      ptsCells = Array.from({ length: numRounds }, (_, i) => {
        const rn = i + 1;
        const rd = p.roundMap[rn];
        const isLive = rn === roundNum;
        const style = isLive
          ? `${_tdStyle()};color:var(--accent,#3b82f6);`
          : _tdStyle();
        if (rd) {
          return `<td style="${style}">${rd.pts}</td>`;
        } else {
          // Round not yet played
          return `<td style="${_tdStyle()};color:var(--text-muted);">–</td>`;
        }
      }).join('') + `<td style="${_tdStyle(true)}">${p.totalPts}</td>`;
    } else {
      ptsCells = `<td style="${_tdStyle(true)}">${p.totalPts}</td>`;
    }

    return `<tr style="border-bottom:1px solid var(--border,rgba(0,0,0,0.07));">
      <td style="${_tdStyle()}">${badge}</td>
      <td style="padding:0.65rem 0.5rem;font-size:0.88rem;font-weight:700;color:var(--text-dark);">
        ${p.name}${thruNote}
      </td>
      ${adjCell}
      ${ptsCells}
    </tr>`;
  }).join('');

  const adjHdr = showAdj ? `<th style="${_thStyle()}">Cut</th>` : '';

  const liveNote = isMultiRound
    ? `<p style="font-size:0.72rem;color:var(--accent,#3b82f6);text-align:center;padding:0.25rem 0 0;">Current round (R${roundNum}) shown in blue</p>`
    : '';

  tableEl.innerHTML = `
    <table style="width:100%;border-collapse:collapse;font-family:var(--font-ui);">
      <thead>
        <tr style="background:var(--surface2,rgba(0,0,0,0.06));border-bottom:2px solid var(--border,rgba(0,0,0,0.1));">
          <th style="${_thStyle()}">#</th>
          <th style="padding:0.5rem;text-align:left;font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.07em;color:var(--text-muted);">Player</th>
          ${adjHdr}
          ${ptsHdr}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    ${liveNote}
    ${showAdj ? `<p style="font-size:0.72rem;color:var(--text-muted);text-align:center;padding:0.5rem 0 0;">Cut = handicap adjustment applied for this round</p>` : ''}`;
}

function _thStyle() {
  return 'padding:0.5rem;text-align:center;font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:0.07em;color:var(--text-muted);';
}
function _tdStyle(bold) {
  return `padding:0.65rem 0.5rem;text-align:center;font-size:${bold ? '1rem' : '0.88rem'};font-weight:${bold ? '800' : '600'};color:var(--text-dark);`;
}

// Wire the back button on the hub leaderboard screen
document.getElementById('btn-thbl-back-detail')?.addEventListener('click', () => showTournamentHub());
