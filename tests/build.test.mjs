// Every build tag has to match, or phones can never finish updating (js/update.js).
// Run: node tests/build.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const { build } = JSON.parse(read('version.json'));
const app = read('js/app.js'), sw = read('sw2.js');
assert.match(build, /^\d{8}[a-z]+$/);
assert.ok(app.includes(`window.APP_BUILD = '${build}'`) && app.includes(`const APP_BUILD = '${build}'`), 'app.js says the same build');
assert.ok(sw.includes(`const CACHE_NAME = 'leaderboard-v${build}'`), 'sw2.js says the same build');
assert.ok(read('index.html').includes(`app.js?v=${build}`), 'index.html loads it');

// Everything the app imports is downloaded with the update, under exactly the same address
const essential = sw.slice(sw.indexOf('ESSENTIAL_URLS = ['), sw.indexOf('OPTIONAL_URLS = [')).match(/'\/[^']*'/g).map(s => s.slice(1, -1));
for (const url of essential) assert.ok(url === '/' || existsSync(new URL('.' + url.split('?')[0], root)), `${url} exists`);
const files = ['provider.js', 'local.js', 'scoring.js', ...readdirSync(new URL('js/', root)).filter(f => f !== 'view.js').map(f => 'js/' + f)];
for (const f of files) for (const [, path] of read(f).matchAll(/^(?!\s*\/\/).*from '(\.[^']+)'/gm)) {
  const u = new URL(path, new URL(f, 'http://x/')), url = u.pathname + u.search;
  assert.ok(essential.includes(url), `${f} imports ${url}, which sw2.js does not download`);
}

// The admin app updates the same way, with its own worker, cache and files
const admin = read('admin-app.js'), adminSw = read('admin-sw.js');
assert.ok(admin.includes(`const ADMIN_BUILD = '${build}'`), 'admin-app.js says the same build');
assert.ok(adminSw.includes(`const BUILD = '${build}'`), 'admin-sw.js says the same build');
const adminList = adminSw.slice(adminSw.indexOf('ESSENTIAL_URLS = ['), adminSw.indexOf('OPTIONAL_URLS = [')).match(/'\/[^']*'/g).map(s => s.slice(1, -1)), listed = new Set(adminList);
for (const url of [...adminList, ...adminSw.match(/OPTIONAL_URLS = \[(.*)\]/)[1].match(/\/[^']+/g)]) assert.ok(existsSync(new URL('.' + url.split('?')[0], root)), `${url} exists`);
for (const [, url] of read('admin-courses.html').matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css)\?[^"]*)"/g)) assert.ok(listed.has(url), `Course Admin loads ${url}, which admin-sw.js does not download`);
// Everything it reaches, through every import
const seen = new Set(), follow = f => { if (seen.has(f)) return; seen.add(f); for (const [, path] of read(f).matchAll(/^(?!\s*\/\/).*from '(\.[^']+)'/gm)) { const u = new URL(path, new URL(f, 'http://x/')); assert.ok(listed.has(u.pathname + u.search), `${f} imports ${u.pathname + u.search}, which admin-sw.js does not download`); follow(u.pathname.slice(1)); } };
follow('admin-app.js');
assert.ok(!essential.some(u => u.startsWith('/admin')) && /startsWith\('admin-/.test(sw), 'the player app leaves the admin app alone');
console.log('build tags ok', build);
