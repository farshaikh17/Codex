# Career Job Engine — Cloud & Local MCP Setup

Career Job Engine exposes **both** a hosted **Cloud MCP** endpoint on Cloudflare Workers and a **Local stdio MCP** server for Antigravity, Codex CLI, and Claude Desktop.

## 1. Cloud MCP (Streamable HTTP)

- **Endpoint:** `https://career-job-engine.farshaikh17.workers.dev/mcp`
- **Connect Claude (web, desktop or phone):** Settings → Connectors → add a custom connector → paste the endpoint → Connect. Our page opens: enter your
  personal link and PIN. Claude then sees your own jobs and nobody else's. Open your personal link once first, to choose the PIN.
- **Claude Code:** `claude mcp add --transport http career-jobs https://career-job-engine.farshaikh17.workers.dev/mcp`, then `/mcp` to sign in.
- **Disconnect:** your page → Privacy.
- **Discovery:** `GET https://career-job-engine.farshaikh17.workers.dev/mcp`
- **Tools included:**
  - `get_today_shortlist` — Best matches, Worth a try, New today, and live counts
  - `search_jobs` — Filter active jobs by keyword, tier (`READY`/`STRETCH`/`HOLD`), and applied status
  - `get_job_details` — Full job description, eligibility, score breakdown, and application state
  - `get_application_prep` — Matched skills, gaps to bridge, and pitch bullets
  - `list_applications` — Clara-style pipeline tracker (`SAVED`, `APPLIED`, `INTERVIEW`, `OFFER`, `REJECTED`)
  - `update_application_status` — Mark status & notes directly in the dashboard
  - `get_pipeline_summary` — Stage totals, due follow-ups, and apply-queue counts
  - `queue_job_for_autofill` — Queue a job + drafted custom answers for the Chrome extension
  - `get_apply_queue` — Check status of queued browser applications
- **Only when a person connects with their own sign-in:**
  - `get_my_profile` — What they look for, their CV text and usual answers
  - `get_application_drafts` / `save_application_draft` — Drafts kept on a job (cover note, CV changes, answers, message, interview). Nothing is sent
  - `get_my_progress` — Weekly goal, replies, interviews, and applications with no news

## 2. Antigravity / Claude Desktop (`mcp_config.json`)

Add this entry to your `mcp_config.json` (zero extra npm installs required):

```json
{
  "mcpServers": {
    "career-job-engine": {
      "command": "node",
      "args": ["C:/Users/admin/.gemini/antigravity/scratch/codex-live-main/mcp/server.mjs"],
      "env": {
        "CJE_MCP_URL": "https://career-job-engine.farshaikh17.workers.dev/mcp"
      }
    }
  }
}
```

> For the operator, who sees everyone. For one person, use the sign-in above instead. Required: everyone's data is private, so add `"CJE_OPERATOR_KEY": "<your-admin-key>"` inside `"env"`. Keep that file on your own computer; the key opens everything.

## 3. Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.career_job_engine]
command = "node"
args = ["C:/Users/admin/.gemini/antigravity/scratch/codex-live-main/mcp/server.mjs"]
```

## 4. End-to-End Agent Apply + Track Flow

1. Agent calls `get_today_shortlist` (`farhan_shaikh` or `sana_ansari`).
2. Agent calls `prepare_application_packet` -> inspects live ATS form fields (Greenhouse/Lever/Ashby/HTML) + tailored prep.
3. Agent drafts answers to any custom screening questions and calls `queue_job_for_autofill` (`mode: "autofill"` or `"assisted_submit"`).
4. In Chrome/Edge, click the Career Job Engine extension → click **Fill Queued Job** (or **Auto-Fill & Submit**). The extension fills your local PII + PDF resume + MCP-drafted custom answers, stops on any CAPTCHA or missing required field, and syncs `APPLIED` back to the dashboard tracker.
