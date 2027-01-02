// ================================================================
// LEADERBOARD CLUB ADMIN — club-sw.js
// Makes /club, and /society, an app that can be installed, and keeps the player app's worker (sw2.js) away from it. It keeps nothing:
// Club Admin shows members' details, so it always asks the server, and says so when there is no connection.
// ================================================================
const NAME = new URL(self.registration.scope).pathname.startsWith('/society') ? 'Society Admin' : 'Club Admin';
const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${NAME}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#061a38;color:#fff;font:16px/1.5 system-ui,sans-serif;text-align:center"><div style="padding:24px"><h1 style="font-size:24px;margin:0 0 6px">No connection</h1><p style="margin:0 0 18px;color:#cfe3fb">${NAME} needs the internet. Nothing has been lost.</p><button onclick="location.reload()" style="min-height:46px;padding:0 22px;border:0;border-radius:12px;background:#7cc4ff;color:#061a38;font:700 16px system-ui">Try again</button></div>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
