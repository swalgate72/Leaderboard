/* LEADERBOARD — D1 migration 0006: admin accounts, sign-in codes, sessions, assistant access, audit list */
/* Block comments only: the D1 console joins a paste onto one line. Safe to re-run. */
/* No password, code, link, session or assistant token is stored in usable form. No address belongs in this file. */

CREATE TABLE IF NOT EXISTS admin_accounts (
  id                   TEXT PRIMARY KEY,
  email                TEXT NOT NULL UNIQUE,
  password_hash        TEXT NOT NULL, /* pbkdf2-sha256$iterations$salt$hash */
  created_at           TEXT NOT NULL,
  password_changed_at  TEXT NOT NULL
);

/* Password accepted, waiting for the emailed code. */
CREATE TABLE IF NOT EXISTS admin_logins (
  id               TEXT PRIMARY KEY,
  token_hash       TEXT NOT NULL UNIQUE,
  account_id       TEXT NOT NULL REFERENCES admin_accounts(id),
  code_hash        TEXT NOT NULL,
  code_expires_at  TEXT NOT NULL,
  attempts         INTEGER NOT NULL DEFAULT 0,
  sends            INTEGER NOT NULL DEFAULT 1,
  last_sent_at     TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  expires_at       TEXT NOT NULL,
  used_at          TEXT
);

/* Emailed set-password links. purpose: setup (first account, no account_id yet) or reset. */
CREATE TABLE IF NOT EXISTS admin_links (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  purpose     TEXT NOT NULL,
  account_id  TEXT REFERENCES admin_accounts(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);

CREATE TABLE IF NOT EXISTS assistant_tokens (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  account_id    TEXT NOT NULL REFERENCES admin_accounts(id),
  label         TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT,
  revoked_at    TEXT
);

/* token_id is set for an assistant session. */
CREATE TABLE IF NOT EXISTS admin_sessions (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  account_id  TEXT NOT NULL REFERENCES admin_accounts(id),
  token_id    TEXT REFERENCES assistant_tokens(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_account ON admin_sessions(account_id, revoked_at);

/* kind: signin, admin, assistant. result is empty only if an action was cut off part-way. */
CREATE TABLE IF NOT EXISTS admin_audit (
  id      TEXT PRIMARY KEY,
  at      TEXT NOT NULL,
  kind    TEXT NOT NULL,
  who     TEXT,
  action  TEXT NOT NULL,
  target  TEXT,
  result  TEXT,
  ip      TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit(at);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (6, 'admin_login', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
