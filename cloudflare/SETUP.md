# Cloudflare setup — Phase 1 (identity and friend invites)

Do these once, in the Cloudflare dashboard, **before** merging the app PR.
If the app goes live first nothing breaks: Add Friend just says it couldn't connect
until the Worker is updated.

1. **Create the database.** Storage & Databases → D1 SQL Database → Create.
   Name it `leaderboard`.
2. **Create the tables.** Open the `leaderboard` database → Console. Paste the whole of
   `cloudflare/migrations/0001_identity_invites.sql` and run it. It is safe to run again.
   The console joins the paste onto one line, which is why the file only uses `/* … */`
   comments. If you ever see "No SQL statements detected", a `--` comment has crept in:
   remove it, or use the Upload / `wrangler d1 execute` route instead.
   Check it worked: run `SELECT name FROM sqlite_master WHERE type='table';` and expect
   `devices`, `friendships`, `invites`, `players`, `rate_limits` and `schema_migrations`.
3. **Bind it to the Worker.** Workers & Pages → `leaderboardsync` → Settings → Bindings →
   Add → D1 database. Variable name `DB`, database `leaderboard`. Save.
   (The existing KV bindings stay as they are.)
4. **Update the Worker code.** `leaderboardsync` → Edit code. Replace everything with
   `cloudflare-worker.js` from this branch → Deploy. All existing routes are unchanged.
5. **Check it.** Open `https://leaderboardsync.sw-77d.workers.dev/api/health`.
   You should see `{"ok":true,"data":{"db":true}}`.
   If you see `not_configured`, the `DB` binding from step 3 is missing.
6. **Merge the PR** so Vercel deploys the app.

## Optional
- Billing alerts: Manage account → Notifications → add a usage alert (spec §16.1).
- Testing the Worker locally needs no Cloudflare account: `node tests/worker-api.test.mjs`
  (Node 22 or later).

# Phase 2 — cloud backup and recovery codes

Two steps, both in the Cloudflare dashboard, **before** merging the app PR.
No new bucket or binding is needed: backups are stored in the same `leaderboard`
D1 database (in chunks of up to 1 MB), behind functions that can move to R2 later.

1. **Add the backup tables.** Storage & Databases → D1 SQL Database → `leaderboard` → Console.
   Paste the whole of `cloudflare/migrations/0002_cloud_backup.sql` and run it (safe to run again).
   Check: `SELECT version, name FROM schema_migrations;` should list `1 identity_invites` and `2 cloud_backup`.
2. **Update the Worker code.** Workers & Pages → `leaderboardsync` → Edit code. Replace everything with
   `cloudflare-worker.js` from this branch → Deploy. All earlier routes are unchanged.

Then merge the PR. If the app goes live first, Profile shows "Backup failed" until step 2 is done;
nothing is lost, because local data is never changed by a backup.

What each player's backup costs: one row in `backups`, up to about a dozen rows in
`backup_versions` (newest 5 plus the last one of each of the past 7 days), and their chunks.
A typical backup is a few KB gzipped. The D1 free plan allows 500 MB per database.
