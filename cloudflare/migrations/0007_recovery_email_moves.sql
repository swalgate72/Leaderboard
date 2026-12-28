/* LEADERBOARD — D1 migration 0007: log of recovery emails moved from one profile to another */
/* Block comments only: the D1 console joins a paste onto one line. Safe to re-run. */
/* id is the confirmation link's id. email_hash is the keyed fingerprint from recovery_emails, never an address. */

CREATE TABLE IF NOT EXISTS recovery_email_moves (
  id              TEXT PRIMARY KEY,
  at              TEXT NOT NULL,
  email_hash      TEXT,
  from_player_id  TEXT NOT NULL REFERENCES players(id),
  to_player_id    TEXT NOT NULL REFERENCES players(id)
);
CREATE INDEX IF NOT EXISTS idx_recovery_email_moves_at ON recovery_email_moves(at);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (7, 'recovery_email_moves', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
