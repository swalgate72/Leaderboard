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

# Phase 3 — recovery email, device moves, privacy, and the move to an EU database

Already done: the Resend account, its DNS records for `mail.ldrbd.app`, and the three Worker values
`RESEND_API_KEY`, `EMAIL_HASH_KEY` (secrets) and `EMAIL_FROM` (text). Never change `EMAIL_HASH_KEY`:
recovery emails are recognised by it.

Do steps 1 to 5 in one go, then merge the PR straight away. Phones that were linked to the old database
link again by themselves and upload their data as a new first backup. Nothing on any phone is lost.

1. **Create the EU database.** Storage & Databases → D1 SQL Database → Create.
   Name `leaderboard-eu`. Under **Data location**, choose **Specify jurisdiction** → **EU**. Create.
   (Cloudflare only lets you choose this when a database is created.)
2. **Create the tables.** Open `leaderboard-eu` → Console. Paste and run each file in turn:
   `cloudflare/migrations/0001_identity_invites.sql`, then `0002_cloud_backup.sql`, then `0003_recovery_security.sql`.
   Check: `SELECT version, name FROM schema_migrations;` lists 1, 2 and 3.
3. **Point the Worker at it.** Workers & Pages → `leaderboardsync` → Settings → Bindings.
   Remove the D1 binding `DB` (the one for `leaderboard`). Add → D1 database → variable name `DB`,
   database `leaderboard-eu`. Save. Leave the KV bindings alone.
4. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` from this branch → Deploy.
5. **Check it.** `https://leaderboardsync.sw-77d.workers.dev/api/health` should show
   `{"ok":true,"data":{"db":true,"email":true}}`. `email:false` means one of the three email values is missing.

Then merge the PR. A week later, once everything works, delete the old `leaderboard` database
(it only holds the first test players and your own first link).

---

# Tournaments (build 20261223p)

Uses the `GAMES` key-value storage that is already bound. There is no new binding, secret, table or migration,
and nothing here touches the database. Do this before merging, or publishing and joining a tournament will say
"Tournaments are not ready on the server yet".

1. **Update the Worker code.** Workers & Pages → `leaderboardsync` → Edit code. Replace everything with
   `cloudflare-worker.js` from this branch → Deploy. It already contains the Phase 3 code, and all earlier routes are unchanged.
2. **Check it.** Open `https://leaderboardsync.sw-77d.workers.dev/t/ZZZZZZ`. It should say
   `"code":"not_found"`. If there is no `code` in the answer, the old Worker is still running.

Tournaments are deleted automatically 400 days after their last change.

---

# Course requests and provisional courses (build 20261225d)

Do steps 1 to 4 in the Cloudflare dashboard, then merge. Until then the request form says requests aren't available.
Run the SQL before the new Worker code: "Download my data" and "Delete my account" read the new tables too.
If the app is merged first, the shared course library still reaches phones through the old Worker.

1. **Add the tables.** Storage & Databases → D1 SQL Database → `leaderboard-eu` → Console.
   Paste and run `cloudflare/migrations/0004_course_requests.sql` (safe to run again), then
   `cloudflare/migrations/0005_provisional_courses.sql` (once only: "duplicate column name: tees" means it has been started before).
   Check: `SELECT version, name FROM schema_migrations;` lists `4 course_requests` and `5 provisional_courses`.
2. **Say where alerts go.** Workers & Pages → `leaderboardsync` → Settings → Variables and Secrets → Add.
   Type **Secret**, name `COURSE_ALERT_EMAIL`, value: the inbox that should hear about requests and courses to validate.
   This repository is public, so never write the address in a file here.
3. **Make a key for the assistant.** Same place: type **Secret**, name `COURSE_KEY`, value: a new random password of
   at least 20 characters. It can read course requests and save provisional courses. It cannot approve one.
   To let an assistant use the Course Admin page as well, see the last section: never share your own password.
4. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` from this branch → Deploy.
5. **Check it.** `https://leaderboardsync.sw-77d.workers.dev/api/health` should show
   `"courseRequests":true,"courseKey":true,"courseAlerts":true`.

Closed requests lose the player's name, notes and link after 12 months. Alerts stop at 30 a day and emails to players at
40 a day, because Resend's free plan allows 100 a day and recovery emails need some of them. Requests are still saved past
that. `GET /api/course-requests/open-count` is public and holds no personal data: an assistant can poll it to know when to look.
How an assistant works through the queue: `cloudflare/COURSE-REQUESTS.md`.

---

# Ryder Cup tournaments (build 20261227d)

No new binding, secret, table or migration. Ordinary tournaments, including ones being played, carry on as before.

1. **Update the Worker code.** Workers & Pages → `leaderboardsync` → Edit code. Replace everything with
   `cloudflare-worker.js` from this branch → Deploy. It includes the course requests code above, so do that section first
   if it has not been done.
2. **Check it.** `https://leaderboardsync.sw-77d.workers.dev/t/cup` should show `{"ok":true}`.

Until then, publishing a Ryder Cup says it isn't ready on the server yet, and the setup is kept on the phone.

---

# Course Admin sign-in (build 20261227g)

Replaces the shared admin key with an email, a password and an emailed code. Do all of it in one go: from the merge until
step 4 is done, Course Admin says the server needs its update. The app, tournaments and the course requests key carry on.

1. **Merge the pull request.** Vercel then passes `ldrbd.app/admin-api` on to the Worker (`vercel.json`).
2. **Add the tables.** Storage & Databases → D1 SQL Database → `leaderboard-eu` → Console. Paste and run
   `cloudflare/migrations/0006_admin_login.sql` (safe to run again).
3. **Say who the admin is.** Workers & Pages → `leaderboardsync` → Settings → Variables and Secrets → Add. Type **Secret**,
   name `ADMIN_EMAIL`, value: the address you will sign in with. This repository is public, so never write it in a file here.
4. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` → Deploy.
5. **Check it.** `https://leaderboardsync.sw-77d.workers.dev/api/health` should show `"adminLogin":true`.
6. **Choose your password.** Open `https://ldrbd.app/admin` → **Email me the set-up link** → open the link → choose a password
   of 12 characters or more → sign in with it and the code that is emailed. The set-up link can't be used again, and the
   set-up button goes once the account exists.
7. **Delete the old key.** Same place as step 3: delete `ADMIN_SECRET`. Nothing reads it any more.
8. **Give an assistant access, if you want to.** Course Admin → Settings → Assistant access → Create token. It is shown once.
   An assistant can edit pending, provisional and approved courses. It can't approve, delete or turn anything down.

Locked out? "Forgot password?" emails a reset link. Codes and links need Resend to be working. Changing `ADMIN_EMAIL` later does
not change the account. Changing `EMAIL_HASH_KEY` would stop the password working until it is reset (and would break players'
recovery emails, so never do it).

---

# Recovery email confirmation (build 20261228a)

No database step and no new secrets.

1. **Merge the pull request.**
2. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` → Deploy.

Until step 2, the confirmation screen works but can't say which profile the link is for.

---

# Moving a recovery email to another profile (build 20261228b)

1. **Merge the pull request.**
2. **Add the table.** Storage & Databases → D1 SQL Database → `leaderboard-eu` → Console. Paste and run
   `cloudflare/migrations/0007_recovery_email_moves.sql` (safe to run again).
3. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` → Deploy.
4. **Check it.** `https://leaderboardsync.sw-77d.workers.dev/api/health` should show `"emailMove":true`.

Until then, an address on another profile is refused, as before.

---

# The admin app (build 20261230k)

No database step and no new secrets. The small table it uses (`admin_pulse`) is made by the Worker itself.

1. **Merge the pull request.**
2. **Update the Worker code.** Edit code → replace everything with `cloudflare-worker.js` → Deploy.
3. **Check it.** Open `https://www.ldrbd.app/admin` and sign in. The amber card "The server needs its update" has gone.

Until step 2 the app works, but looks for new requests every 45 seconds instead of every 5, and has no tournament boards, round
approval or security flags.
