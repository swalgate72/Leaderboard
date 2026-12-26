// What the QR scanner accepts. Run: node tests/scan.test.mjs
import assert from 'node:assert/strict';
import { leaderboardCode } from '../js/scan.js';

const friend = { type: 'friend', code: 'K7P4QX' }, tourn = { type: 'tournament', code: 'ABC234' };

// Our own links, in every form the app opens
assert.deepEqual(leaderboardCode('https://ldrbd.app/f/K7P4QX'), friend);
assert.deepEqual(leaderboardCode(' https://www.ldrbd.app/?f=k7p4qx '), friend);
assert.deepEqual(leaderboardCode('https://ldrbd.app/t/ABC234'), tourn);
assert.deepEqual(leaderboardCode('https://ldrbd.app/?t=abc234'), tourn);
// The kind in the link wins over where the scanner was opened
assert.deepEqual(leaderboardCode('https://ldrbd.app/t/ABC234', 'friend'), tourn);
// An organiser's key is never passed on
assert.deepEqual(leaderboardCode('https://ldrbd.app/?t=ABC234#org=abcdefgh12345678'), tourn);

// Bare codes don't say which kind they are
for (const t of ['K7P4QX', 'k7p-4qx', 'K7P 4QX']) assert.deepEqual(leaderboardCode(t), { type: null, code: 'K7P4QX' });
assert.deepEqual(leaderboardCode('OLD100', 'tournament'), { type: null, code: 'OLD100' });
assert.equal(leaderboardCode('OLD100', 'friend'), null, 'friend codes have no O, 0, 1, I or L');

// Everything else
for (const t of [
  '', null, 'hello', 'hello there golfer', 'WIFI:S:Clubhouse;T:WPA;P:secret;;', 'K7P4QXX',
  'https://example.com', 'https://example.com/f/K7P4QX', 'https://ldrbd.app.evil.com/f/K7P4QX', 'https://ldrbd.app@evil.com/f/K7P4QX',
  'https://evil.com/?u=https://ldrbd.app/f/K7P4QX', 'http://ldrbd.app/f/K7P4QX', 'https://ldrbd.app:8443/f/K7P4QX', 'https://lԁrbd.app/f/K7P4QX',
  'javascript:alert(1)', 'data:text/html,K7P4QX', 'https://ldrbd.app/', 'https://ldrbd.app/admin', 'https://ldrbd.app/f/K7P4Q0', 'https://ldrbd.app/#move=ABCDEFGHJK',
]) assert.equal(leaderboardCode(t), null, String(t));

console.log('scan: all passed');
