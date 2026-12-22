-- Migration: 0032_connected_apps.sql
-- Claude connected to one person's own data (worker/oauth.ts). One row per connection; its one-time code, access token and refresh token are stored as
-- hashes only and replaced in place. Additive and safe to replay; no existing row changes.
CREATE TABLE IF NOT EXISTS oauth_grants (
  id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,                 -- the personal link it was made with: revoking the link ends it
  app TEXT NOT NULL,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code_expires INTEGER NOT NULL,
  access_hash TEXT,
  access_expires INTEGER NOT NULL DEFAULT 0,
  refresh_hash TEXT,
  old_refresh_hash TEXT,                    -- the one before, to notice a stolen copy being used
  rotated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_grants_code ON oauth_grants(code_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_grants_access ON oauth_grants(access_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_grants_refresh ON oauth_grants(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_oauth_grants_old_refresh ON oauth_grants(old_refresh_hash);
CREATE INDEX IF NOT EXISTS idx_oauth_grants_candidate ON oauth_grants(candidate_id);
