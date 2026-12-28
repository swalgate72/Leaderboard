// Which install card each browser gets, and how often it may be shown.
// Run: node tests/install.test.mjs
import assert from 'node:assert/strict';
import { browserKind, mayAsk, isShareLink } from '../js/install.js';
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const DROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ';
const is = (ua, want, more = {}) => { const got = browserKind({ ua, ...more }); for (const k in want) assert.equal(got[k], want[k], `${k} for ${ua}`); };

is(IOS + 'Version/18.6 Mobile/15E148 Safari/604.1', { kind: 'ios', safari: true, dots: false });
is(IOS + 'Version/26.1 Mobile/15E148 Safari/604.1', { kind: 'ios', safari: true, dots: true });
is(IOS + 'CriOS/143.0 Mobile/15E148 Safari/604.1', { kind: 'ios', safari: false, dots: false });
is(IOS + 'Mobile/15E148 WhatsApp/2.26', { kind: 'in-app', ios: true });
is(IOS + 'Mobile/15E148 Instagram 400.0', { kind: 'in-app', ios: true });
is(IOS + 'Mobile/15E148', { kind: 'in-app' });                                  // any app's own web view
is(IOS + 'Mobile/15E148', { kind: 'installed' }, { standalone: true });         // our own app looks the same but for this
is('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', { kind: 'ios', iPad: true, dots: false }, { platform: 'MacIntel', touch: 5 });
is('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', { kind: 'desktop', mac: true }, { platform: 'MacIntel' });
is(DROID + 'Chrome/143.0.0.0 Mobile Safari/537.36', { kind: 'android' });
is(DROID.replace('K)', 'Pixel 8; wv)') + 'Version/4.0 Chrome/143.0 Mobile Safari/537.36', { kind: 'in-app', android: true });
is(DROID + 'Chrome/143.0.0.0 Mobile Safari/537.36', { kind: 'installed' }, { standalone: true });

const DAY = 864e5, now = Date.now();
assert.equal(mayAsk({}, now), true);
assert.equal(mayAsk({ shows: 1, at: now - 29 * DAY }, now), false, 'not again for 30 days');
assert.equal(mayAsk({ shows: 2, at: now - 30 * DAY }, now), true);
assert.equal(mayAsk({ shows: 3, at: now - 900 * DAY }, now), false, 'three at most, ever');

for (const [pathname, search] of [['/f/K7P4QX', ''], ['/t/ABC234', ''], ['/', '?f=K7P4QX'], ['/', '?t=ABC234'], ['/', '?from=STEVE-1'], ['/', '?via=round']]) assert.ok(isShareLink({ pathname, search }), pathname + search);
assert.equal(isShareLink({ pathname: '/', search: '' }), false);
console.log('install card ok');
