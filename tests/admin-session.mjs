// A signed-in admin for tests of the admin page's routes. How signing in works is tested in admin-login.test.mjs.
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
export const ADMIN_SQL = ['0001_identity_invites', '0006_admin_login'].map(f => fileURLToPath(new URL(`../cloudflare/migrations/${f}.sql`, import.meta.url)));
const made = new WeakMap();
/** The headers the admin page's requests carry. One session per database. */
export async function signedIn(env) {
  if (!made.has(env.DB)) {
    const token = randomBytes(32).toString('base64url'), now = new Date().toISOString();
    await env.DB.prepare('INSERT INTO admin_accounts (id, email, password_hash, created_at, password_changed_at) VALUES (?, ?, ?, ?, ?)').bind('adm', 'boss@example.com', 'x', now, now).run();
    await env.DB.prepare('INSERT INTO admin_sessions (id, token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind('s', createHash('sha256').update(token).digest('hex'), 'adm', now, new Date(Date.now() + 864e5).toISOString()).run();
    made.set(env.DB, { Cookie: '__Host-lb_admin=' + token, 'X-Admin-Request': '1' });
  }
  return made.get(env.DB);
}
