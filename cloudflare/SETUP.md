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
