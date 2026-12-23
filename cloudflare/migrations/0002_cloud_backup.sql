/* LEADERBOARD — D1 migration 0002: cloud backup and recovery codes */
/* Phase 2 of the Cloudflare implementation spec. */
/* Paste the whole file into the D1 console (leaderboard → Console) and run it. */
/* The console joins a paste onto one line, so this file uses only block comments. */
/* Safe to re-run: every statement uses IF NOT EXISTS / OR IGNORE. */

/* One row per player: which stored version is the current backup. */
CREATE TABLE IF NOT EXISTS backups (
  player_id        TEXT PRIMARY KEY REFERENCES players(id),
  current_backup_id TEXT NOT NULL,
  current_object_key TEXT NOT NULL,   /* d1:<backupId> while payloads live in backup_chunks; r2 key later */
  revision         INTEGER NOT NULL,
  schema_version   INTEGER NOT NULL,
  size_bytes       INTEGER NOT NULL,  /* stored (possibly gzipped) bytes */
  data_bytes       INTEGER,           /* uncompressed JSON bytes */
  encoding         TEXT NOT NULL DEFAULT 'identity', /* identity or gzip */
  checksum_sha256  TEXT NOT NULL,     /* of the stored bytes */
  device_id        TEXT,
  app_version      TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

/* Every successful upload, including the current one. Old ones are pruned after each upload. */
CREATE TABLE IF NOT EXISTS backup_versions (
  backup_id        TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  object_key       TEXT NOT NULL,
  revision         INTEGER NOT NULL,
  schema_version   INTEGER NOT NULL,
  size_bytes       INTEGER NOT NULL,
  data_bytes       INTEGER,
  encoding         TEXT NOT NULL DEFAULT 'identity',
  checksum_sha256  TEXT NOT NULL,
  device_id        TEXT,
  app_version      TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backup_versions_player_created ON backup_versions(player_id, created_at DESC);

/* Backup payloads, split into chunks of up to 1 MB (D1 rows are limited to 2 MB). */
CREATE TABLE IF NOT EXISTS backup_chunks (
  backup_id  TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  data       BLOB NOT NULL,
  PRIMARY KEY (backup_id, idx)
);

/* Ways to prove identity on a new device. Phase 2 uses type recovery_code only. */
CREATE TABLE IF NOT EXISTS recovery_identities (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  type             TEXT NOT NULL,     /* email, passkey, recovery_code */
  identifier_hash  TEXT,              /* SHA-256 of the recovery code; the code itself is never stored */
  credential_id    TEXT,
  public_key       TEXT,
  created_at       TEXT NOT NULL,
  last_used_at     TEXT,
  revoked_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_recovery_player_id ON recovery_identities(player_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recovery_identifier ON recovery_identities(identifier_hash);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (2, 'cloud_backup', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
