/* LEADERBOARD — D1 migration 0003: recovery email, magic links, device moves */
/* Block comments only: the D1 console joins a paste onto one line. Safe to re-run. */
/* No email address is ever stored. email_hash is an HMAC-SHA-256 of the lower-cased */
/* address keyed with the Worker secret EMAIL_HASH_KEY; hint is a masked form such as s•••@w•••.net. */

CREATE TABLE IF NOT EXISTS recovery_emails (
  player_id    TEXT PRIMARY KEY REFERENCES players(id),
  email_hash   TEXT NOT NULL UNIQUE,
  hint         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  verified_at  TEXT NOT NULL
);

/* One-time links and codes: verify_email, recover (email sign-in), transfer (move from an old phone). */
/* Only a SHA-256 of the token is stored. */
CREATE TABLE IF NOT EXISTS magic_links (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  purpose     TEXT NOT NULL,
  player_id   TEXT NOT NULL REFERENCES players(id),
  email_hash  TEXT,
  hint        TEXT,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_magic_links_player ON magic_links(player_id, purpose);
CREATE INDEX IF NOT EXISTS idx_magic_links_expires ON magic_links(expires_at);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (3, 'recovery_security', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
