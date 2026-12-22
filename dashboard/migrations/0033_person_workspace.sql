-- Migration: 0033_person_workspace.sql
-- A person's own workspace (worker/workspace.ts): what they are looking for in plain choices, their CV text, standard answers and weekly goal, their
-- drafts per job, and what they told us about the site. All private to the person and removed with them. Additive and safe to replay.
CREATE TABLE IF NOT EXISTS person_search (
  candidate_id TEXT PRIMARY KEY,
  choices TEXT NOT NULL CHECK (length(choices) <= 8192),
  changed_day TEXT NOT NULL,
  changes_today INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS person_kit (
  candidate_id TEXT PRIMARY KEY,
  cv_text TEXT NOT NULL DEFAULT '' CHECK (length(cv_text) <= 30000),
  answers TEXT NOT NULL DEFAULT '[]' CHECK (length(answers) <= 30000),
  weekly_goal INTEGER NOT NULL DEFAULT 5,
  steps_hidden INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS job_drafts (
  candidate_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) <= 12000),
  written_by TEXT NOT NULL DEFAULT 'person',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (candidate_id, job_id, kind)
);
CREATE TABLE IF NOT EXISTS person_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id TEXT NOT NULL,
  page TEXT,
  message TEXT NOT NULL CHECK (length(message) <= 2000),
  created_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_person_feedback_candidate ON person_feedback(candidate_id, created_at);
