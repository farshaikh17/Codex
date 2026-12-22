-- Migration: 0031_person_access.sql
-- Sign-in for a person's own page: the PIN they choose for their personal link, the devices signed in with it, and a short record of sign-in events.
-- Only hashes of links, PINs and sessions are stored; no IP address. Additive and safe to replay; no existing row changes.
CREATE TABLE IF NOT EXISTS person_pins (
  token_hash TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_person_pins_candidate ON person_pins(candidate_id);
CREATE TABLE IF NOT EXISTS person_sessions (
  session_hash TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  device TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_person_sessions_candidate ON person_sessions(candidate_id);
CREATE TABLE IF NOT EXISTS access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id TEXT NOT NULL,
  event TEXT NOT NULL,
  device TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_access_log_candidate ON access_log(candidate_id, at);
