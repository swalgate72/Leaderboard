/* LEADERBOARD — D1 migration 0005: provisional courses, checks, reports and course history */
/* Run after 0004, once: the first line cannot be repeated. Block comments only (see 0004). */
/* course_requests.status: new, researching, provisional, awaiting-validation, approved, rejected, duplicate. */
/* request_courses.status: provisional, approved, merged, rejected. card is JSON: name, location, town, country, tees. */
/* A photo is a data URL, kept only until the course is approved, merged or turned down. */

ALTER TABLE course_requests ADD COLUMN tees TEXT;

CREATE TABLE IF NOT EXISTS request_courses (
  id               TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL UNIQUE REFERENCES course_requests(id),
  status           TEXT NOT NULL DEFAULT 'provisional',
  version          INTEGER NOT NULL DEFAULT 1,
  card             TEXT NOT NULL,
  source_notes     TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  checked_by       TEXT,
  checked_at       TEXT,
  checked_version  INTEGER,
  replaced_by      TEXT,
  nudged_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_request_courses_status ON request_courses(status, created_at);

CREATE TABLE IF NOT EXISTS course_versions (
  course_id        TEXT NOT NULL,
  version          INTEGER NOT NULL,
  saved_at         TEXT NOT NULL,
  saved_by         TEXT NOT NULL,
  card             TEXT NOT NULL,
  source_notes     TEXT,
  PRIMARY KEY (course_id, version)
);

CREATE TABLE IF NOT EXISTS course_reports (
  id               TEXT PRIMARY KEY,
  course_id        TEXT NOT NULL,
  version          INTEGER NOT NULL,
  player_id        TEXT,
  created_at       TEXT NOT NULL,
  tee              TEXT,
  hole             INTEGER,
  note             TEXT NOT NULL,
  photo            TEXT,
  resolved_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_course_reports_course ON course_reports(course_id, resolved_at);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (5, 'provisional_courses', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
