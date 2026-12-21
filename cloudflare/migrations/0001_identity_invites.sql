-- ================================================================
-- LEADERBOARD — D1 migration 0001: identity, devices, invites, friends
-- Phase 1 of the Cloudflare implementation spec.
--
-- Run once in the Cloudflare dashboard:
--   Storage & Databases → D1 → leaderboard → Console → paste → Execute
-- (or: wrangler d1 execute leaderboard --remote --file=cloudflare/migrations/0001_identity_invites.sql)
--
-- Safe to re-run: every statement uses IF NOT EXISTS.
-- Timestamps are UTC ISO 8601 strings. IDs are UUIDs.
-- ================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id                     TEXT PRIMARY KEY,
  display_name           TEXT NOT NULL,
  handicap_index         REAL,
  status                 TEXT NOT NULL DEFAULT 'active', -- active, guest, merged, deleted
  created_by_player_id   TEXT REFERENCES players(id),
  claimed_at             TEXT,
  merged_into_player_id  TEXT REFERENCES players(id),
  legacy_alias           TEXT,                           -- old KV alias (e.g. STEVE-4821), for support/merge
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  deleted_at             TEXT
);

CREATE TABLE IF NOT EXISTS devices (
  id            TEXT PRIMARY KEY,
  player_id     TEXT NOT NULL REFERENCES players(id),
  token_hash    TEXT NOT NULL UNIQUE,                    -- SHA-256 hex of the device token; token itself is never stored
  label         TEXT,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT,
  revoked_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_player_id ON devices(player_id);

CREATE TABLE IF NOT EXISTS invites (
  id                    TEXT PRIMARY KEY,
  code                  TEXT NOT NULL,
  type                  TEXT NOT NULL,                   -- friend, tournament, guest_claim
  created_by_player_id  TEXT NOT NULL REFERENCES players(id),
  tournament_id         TEXT,
  guest_player_id       TEXT REFERENCES players(id),
  status                TEXT NOT NULL DEFAULT 'active',  -- active, used, revoked, expired
  max_uses              INTEGER,
  use_count             INTEGER NOT NULL DEFAULT 0,
  used_by_player_id     TEXT REFERENCES players(id),
  expires_at            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  used_at               TEXT,
  revoked_at            TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invites_active_code ON invites(code) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_invites_code ON invites(code);
CREATE INDEX IF NOT EXISTS idx_invites_creator ON invites(created_by_player_id);
CREATE INDEX IF NOT EXISTS idx_invites_tournament ON invites(tournament_id);

CREATE TABLE IF NOT EXISTS friendships (
  player_low_id   TEXT NOT NULL REFERENCES players(id),
  player_high_id  TEXT NOT NULL REFERENCES players(id),
  created_at      TEXT NOT NULL,
  PRIMARY KEY (player_low_id, player_high_id),
  CHECK (player_low_id < player_high_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_high ON friendships(player_high_id);

-- Fixed-window counters for rate limiting. key = action + ':' + hashed IP or player id.
CREATE TABLE IF NOT EXISTS rate_limits (
  key           TEXT PRIMARY KEY,
  window_start  INTEGER NOT NULL,                        -- unix seconds
  count         INTEGER NOT NULL
);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (1, 'identity_invites', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
