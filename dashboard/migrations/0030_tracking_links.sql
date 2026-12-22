-- Migration: 0030_tracking_links.sql
-- Which share links may also record that one client's own actions (save, applied, note, follow-up, Not for me). A share link without a row
-- here stays read-only, so every link made before this keeps exactly what it could do. Additive and safe to replay; no existing row changes.
CREATE TABLE IF NOT EXISTS client_track_links (
  token_hash TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
