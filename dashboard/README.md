# Career Job Engine dashboard

The dashboard for the career job engine: a React/Vite frontend and a Cloudflare Worker API (`worker/index.ts`) on
Cloudflare D1, for two candidates (Farhan Shaikh and Sana Ansari). This folder lives inside the collector repository
(`farshaikh17/Codex`); the collector, the matching engine and the sync into D1 are in the repository root.

## Who can do what

Nobody's page is public. Each person signs in to their own with a personal link and a PIN; the operator holds `ADMIN_API_KEY` and opens
`/app?operator=1`. The full table, the layers and the operator's steps are in [docs/SECURITY.md](docs/SECURITY.md).

A new route needs the operator key until it is listed on purpose: `PUBLIC_READ_PATTERNS` (reads a signed-in person or a read-only link may ask for,
about the person they belong to) and `LINK_ROUTES` (a signed-in person's own changes), both in `worker/index.ts`. Answers use explicitly selected
fields and pass a second filter that removes private keys.

## Layout

```
dashboard/
  frontend/      React + Vite app (built to frontend/dist, served by the Worker as static assets)
  worker/        Worker API (index.ts) and cloud discovery (discovery.ts)
  migrations/    D1 migrations 0001-0008 (0008 is the only one a release applies; seed migrations are never replayed)
  scripts/       post_deploy_smoke.mjs (public smoke test), fingerprint.mjs (protected-record comparison), ...
  test/          Worker unit tests (SQLite harness), bundle-privacy test, real-browser tests (test/e2e)
  docs/          RELEASE.md, QA_REPORT.md, KNOWN_ISSUES.md, REPOSITORIES.md
  wrangler.toml  the one Worker named career-job-engine
```

## Develop and verify (no Cloudflare account needed)

```
cd dashboard
npm ci
npm run verify      # frontend build, Worker dry-run bundle, unit + public-view + bundle-privacy tests, migration chain
```

Real-browser tests against the real Worker runtime and a local D1 (disposable data and a throwaway key only) are in
`docs/RELEASE.md`. Releases are made only by the manual **Dashboard release to production** workflow.
