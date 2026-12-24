/* LEADERBOARD — D1 migration 0004: course requests */
/* Block comments only: the D1 console joins a paste onto one line. Safe to re-run. */
/* status: new, researching, submitted-pending, approved, rejected, duplicate. */
/* requester_email is kept only until the "your course is ready" email is sent or the request is closed. */

CREATE TABLE IF NOT EXISTS course_requests (
  id               TEXT PRIMARY KEY,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  course_name      TEXT NOT NULL,
  location         TEXT NOT NULL,
  match_key        TEXT NOT NULL,
  notes            TEXT,
  requester_name   TEXT,
  requester_email  TEXT,
  player_id        TEXT REFERENCES players(id),
  status           TEXT NOT NULL DEFAULT 'new',
  duplicate_of     TEXT,
  admin_course_id  TEXT,
  handled_at       TEXT,
  ready_email_at   TEXT,
  handler_notes    TEXT
);
CREATE INDEX IF NOT EXISTS idx_course_requests_status ON course_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_course_requests_match ON course_requests(match_key);
CREATE INDEX IF NOT EXISTS idx_course_requests_course ON course_requests(admin_course_id);
CREATE INDEX IF NOT EXISTS idx_course_requests_player ON course_requests(player_id);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (4, 'course_requests', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
