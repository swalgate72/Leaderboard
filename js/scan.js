// ================================================================
// LEADERBOARD — js/scan.js
// The QR scanner: a full-screen camera that reads friend and tournament codes.
// It only ever hands back a code. Nothing scanned is opened, stored or sent, and
// the picture never leaves the phone.
// Uses the browser's own reader where there is one, and jsQR elsewhere (iPhone),
// fetched the first time the scanner opens. sw2.js keeps a copy for offline use.
// ================================================================

import { inviteFromLocation, normaliseInviteCode } from './cloud.js?v=20261229c';
import { tournamentFromLocation } from './tournament.js?v=20261229c';

const OUR_SITES = ['https://ldrbd.app', 'https://www.ldrbd.app'];
const JSQR = '/jsQR.min.js?v=1.4.0';
const NOT_OURS  = 'That isn’t a Leaderboard code. Try again, or type the 6-character code.';
const NO_CAMERA = 'Leaderboard needs the camera to scan codes. You can allow it in Settings, or type the code instead.';

/**
 * The code in a scanned or typed text, or null if it isn't one of ours.
 * type is 'friend' or 'tournament' from a link, and null for a bare code, which doesn't say.
 * from ('friend', 'tournament' or 'home') is where the scanner was opened.
 * A second organiser's key (#org=) is left out on purpose: a QR code can only ever ask to join.
 */
export function leaderboardCode(text, from = 'home') {
  const raw = String(text ?? '').trim();
  let url = null;
  try { url = new URL(raw); } catch {}
  if (url) {
    if (!OUR_SITES.includes(url.origin)) return null;
    const friend = inviteFromLocation(url)?.code, tourn = tournamentFromLocation(url)?.code;
    return friend ? { type: 'friend', code: friend } : tourn ? { type: 'tournament', code: tourn } : null;
  }
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z0-9]{6}$/.test(code) || (from === 'friend' && !normaliseInviteCode(code))) return null;
  return { type: null, code };
}

let _jsQR = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve();
  return _jsQR ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = JSQR;
    s.onload = () => (window.jsQR ? done() : fail(new Error('jsQR missing')));
    s.onerror = () => { s.remove(); fail(new Error('jsQR not loaded')); };
    document.head.appendChild(s);
  }).catch(e => { _jsQR = null; throw e; });
}

async function nativeReader() {
  try {
    if ((await window.BarcodeDetector?.getSupportedFormats())?.includes('qr_code')) return new window.BarcodeDetector({ formats: ['qr_code'] });
  } catch {}
  return null;
}

/** Open the scanner. onCode({ type, code }) runs once, after the scanner has closed. Cancel runs nothing. */
export function scanQr(onCode, { from = 'home' } = {}) {
  if (document.querySelector('.tn-scan')) return;
  const before = document.activeElement;
  const el = document.createElement('div');
  el.className = 'tn-scan';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Scan QR code');
  el.innerHTML = `<video playsinline muted></video>
    <div class="scan-top"><button type="button" class="scan-round" data-s="torch" aria-label="Torch" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 5 14h6l-1 8 8-12h-6z"/></svg></button><button type="button" class="scan-round" data-s="close" aria-label="Close">✕</button></div>
    <div class="scan-view"><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.500 4.500L19 7.500"/></svg></i><p>Point at the other player’s QR code</p><p class="scan-note" role="status"></p></div>
    <button type="button" class="scan-type" data-s="type">Type the code instead</button>
    <form class="scan-entry" hidden><p></p>
      <label class="su-field"><span>6-character code</span><input class="tn-code-in" type="text" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>
      <p class="su-err" role="alert"></p><button type="submit" class="su-next">Use this code</button><button type="button" class="su-quiet" data-s="close">Cancel</button></form>`;
  const $ = s => el.querySelector(s);
  const video = $('video'), note = $('.scan-note'), entry = $('.scan-entry'), input = $('input'), torch = $('[data-s="torch"]');
  video.muted = true;

  let mode = 'camera';           // 'camera', 'typing' or 'done'
  let run = 0;                   // goes up whenever the camera starts or stops, so late answers are dropped
  let stream = null, lastText = null;

  function stop() {
    run++;
    stream?.getTracks().forEach(t => t.stop());
    stream = null; video.srcObject = null;
    torch.hidden = true; torch.setAttribute('aria-pressed', 'false');
  }
  function close() {
    mode = 'done'; stop();
    document.removeEventListener('visibilitychange', seen);
    document.removeEventListener('keydown', keys);
    window.removeEventListener('pagehide', stop);
    el.remove();
    before?.focus?.({ preventScroll: true });
  }
  function typing(why = '') {
    mode = 'typing'; stop();
    el.classList.add('is-typing');
    entry.querySelector('p').textContent = why;
    entry.hidden = false;
    // With no reason given they asked to type, so bring up the keyboard
    if (!why) input.focus();
  }
  function finish(found) {
    mode = 'done'; stop();
    navigator.vibrate?.(60);
    // The picture is gone with the camera, so the frame shows the tick on its own
    note.textContent = '';
    el.classList.add('is-read');
    setTimeout(() => { close(); onCode(found); }, 450);
  }

  async function start() {
    stop();
    const mine = run;
    let got = null, reader = null;
    try {
      const ready = nativeReader().then(async r => { if (!r) await loadJsQR(); return r; });
      ready.catch(() => {});     // reported below, once the camera has answered
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
      got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (mine !== run) { got.getTracks().forEach(t => t.stop()); return; }
      stream = got;
      video.srcObject = got;
      await video.play();
      reader = await ready;
      if (mine !== run) return;
    } catch {
      if (mine === run) typing(NO_CAMERA);
      return;
    }
    const track = got.getVideoTracks()[0];
    track.addEventListener('ended', () => { if (mine === run) typing(NO_CAMERA); });
    torch.hidden = !track.getCapabilities?.().torch;
    look(mine, reader);
  }

  const canvas = document.createElement('canvas'), draw = canvas.getContext('2d', { willReadFrequently: true });
  async function look(mine, reader) {
    let text = '';
    try {
      const w = video.videoWidth, h = video.videoHeight;
      if (w && h && reader) text = (await reader.detect(video))[0]?.rawValue ?? '';
      else if (w && h) {
        const k = Math.min(1, 640 / Math.max(w, h));
        canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
        draw.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = draw.getImageData(0, 0, canvas.width, canvas.height);
        text = window.jsQR(img.data, img.width, img.height)?.data ?? '';
      }
    } catch {
      // The browser's reader gave up: carry on with ours
      if (reader) { reader = null; try { await loadJsQR(); } catch { if (mine === run) typing(NO_CAMERA); return; } }
    }
    if (mine !== run) return;
    if (text && text !== lastText) {
      lastText = text;
      const found = leaderboardCode(text, from);
      if (found) { finish(found); return; }
      note.textContent = NOT_OURS;
    }
    setTimeout(() => { if (mine === run) look(mine, reader); }, 180);
  }

  // Leaving the app switches the camera off; coming back switches it on again
  const seen = () => { if (document.hidden) stop(); else if (mode === 'camera') start(); };
  const keys = e => { if (e.key === 'Escape' && !el.classList.contains('is-read')) close(); };

  el.addEventListener('click', e => {
    const what = e.target.closest('[data-s]')?.dataset.s;
    if (!what || el.classList.contains('is-read')) return;
    if (what === 'close') close();
    if (what === 'type') typing();
    if (what === 'torch') {
      const on = torch.getAttribute('aria-pressed') !== 'true';
      stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: on }] }).then(() => torch.setAttribute('aria-pressed', String(on)), () => { torch.hidden = true; });
    }
  });
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ''); $('.su-err').textContent = ''; });
  entry.addEventListener('submit', e => {
    e.preventDefault();
    const code = input.value.replace(/[\s-]/g, '');
    const found = leaderboardCode(code, from);
    if (!found) { $('.su-err').textContent = 'Codes are 6 letters and numbers, like K7P4QX.'; return; }
    close(); onCode(found);
  });
  document.addEventListener('visibilitychange', seen);
  document.addEventListener('keydown', keys);
  window.addEventListener('pagehide', stop);

  document.body.appendChild(el);
  $('.scan-top [data-s="close"]').focus({ preventScroll: true });
  start();
}
