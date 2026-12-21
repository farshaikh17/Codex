-- Migration: 0028_apply_queue.sql
-- Adds the Apply Assist Queue table so Cloud/Local MCP agents and the Chrome extension
-- can coordinate form-fill answers, assisted-submit readiness, and Clara-style tracking
-- without storing any candidate PII on the server.
CREATE TABLE IF NOT EXISTS apply_queue (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  posting_url TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'autofill',
  answers_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'QUEUED',
  last_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_apply_queue_candidate_job ON apply_queue(candidate_id, job_id);
CREATE INDEX IF NOT EXISTS idx_apply_queue_candidate_status ON apply_queue(candidate_id, status, updated_at);
