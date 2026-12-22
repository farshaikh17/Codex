/**
 * Cloud MCP (Streamable HTTP JSON-RPC 2.0) + Apply Assist Queue for Career Job Engine.
 * Exposes shortlist, job search, application prep, Clara-style pipeline tracking,
 * and browser auto-fill queueing at /mcp while delegating data & auth to the core router.
 */

import { DRAFT_KINDS } from './workspace';

export interface McpBridge {
  callApi: (request: Request) => Promise<Response>;
  /** set when a person's connected app asks (oauth.ts): everything is about them, and only them */
  person?: string | null;
  writeAllowed?: () => Promise<boolean>;
  isBuiltinCandidate: (candidateId: string) => boolean;
  isOperator: (request: Request) => Promise<boolean>;
  openTrackerEnabled: () => boolean;
  corsHeaders: (request: Request) => Record<string, string>;
}

const VALID_APP_STATUSES = new Set([
  'SAVED',
  'REVIEWING',
  'APPLIED',
  'SUBMITTED',
  'SCREENING',
  'INTERVIEWING',
  'OFFER',
  'REJECTED',
  'WITHDRAWN',
]);
const VALID_QUEUE_STATUSES = new Set(['QUEUED', 'IN_PROGRESS', 'FILLED', 'SUBMITTED', 'NEEDS_USER', 'FAILED']);
const VALID_QUEUE_MODES = new Set(['autofill', 'assisted_submit']);

let applyQueueEnsured = false;
export async function ensureApplyQueueTable(db: D1Database): Promise<void> {
  if (applyQueueEnsured) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS apply_queue (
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
    )`),
    db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_apply_queue_candidate_job ON apply_queue(candidate_id, job_id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_apply_queue_candidate_status ON apply_queue(candidate_id, status, updated_at)`),
  ]);
  applyQueueEnsured = true;
}

export function resetApplyQueueEnsuredForTests(): void {
  applyQueueEnsured = false;
}

function jsonRpcResult(id: string | number | null, result: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  headers: Record<string, string>,
  status = 200
): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function textToolResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }],
    ...(isError ? { isError: true } : {}),
  };
}

export const MCP_TOOLS = [
  {
    name: 'get_today_shortlist',
    description:
      "Get today's curated shortlist (Best matches, Worth a try, New today) and live counts for a candidate.",
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string', description: 'Candidate ID.' },
      },
      required: ['candidate_id'],
    },
  },
  {
    name: 'search_jobs',
    description:
      'Search active jobs for a candidate with optional keyword, tier/qualification filter, and applied exclusion.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        search: { type: 'string', description: 'Optional keyword filter (title, company, skill).' },
        tier: { type: 'string', description: 'Optional tier: READY, STRETCH, or HOLD.' },
        exclude_applied: { type: 'boolean', description: 'Defaults to true.' },
        limit: { type: 'number', description: 'Max rows to return (1-50, default 20).' },
      },
      required: ['candidate_id'],
    },
  },
  {
    name: 'get_job_details',
    description:
      'Get full job details, description, eligibility classification, score breakdown, and current application state.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        job_id: { type: 'string' },
      },
      required: ['candidate_id', 'job_id'],
    },
  },
  {
    name: 'get_application_prep',
    description:
      'Generate structured application prep for a job: matched strengths, gaps to address, pitch bullets, and ATS field hints.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        job_id: { type: 'string' },
      },
      required: ['candidate_id', 'job_id'],
    },
  },
  {
    name: 'list_applications',
    description:
      'List tracked applications (SAVED, APPLIED, INTERVIEW, OFFER, REJECTED) with timestamps, notes, and follow-ups.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        status: { type: 'string', description: 'Optional status filter: SAVED, APPLIED, INTERVIEW, OFFER, REJECTED.' },
      },
      required: ['candidate_id'],
    },
  },
  {
    name: 'update_application_status',
    description:
      'Create or update a tracked application status (SAVED, APPLIED, INTERVIEW, OFFER, REJECTED) and notes in the dashboard.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        job_id: { type: 'string' },
        status: { type: 'string', enum: ['SAVED', 'APPLIED', 'INTERVIEW', 'OFFER', 'REJECTED'] },
        notes: { type: 'string' },
      },
      required: ['candidate_id', 'job_id', 'status'],
    },
  },
  {
    name: 'get_pipeline_summary',
    description:
      'Get a Clara-style pipeline summary combining application stage counts, follow-ups due, and browser apply-queue counts.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
      },
      required: ['candidate_id'],
    },
  },
  {
    name: 'queue_job_for_autofill',
    description:
      'Queue a job for one-click Auto-Fill or Safe Assisted-Submit in the Chrome extension, optionally attaching custom form answers.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        job_id: { type: 'string' },
        posting_url: { type: 'string', description: 'Optional override URL; defaults to the job posting URL.' },
        mode: { type: 'string', enum: ['autofill', 'assisted_submit'], description: 'Defaults to autofill.' },
        answers: {
          type: 'object',
          description: 'Optional map of custom screening question keywords/labels to drafted answers.',
          additionalProperties: { type: 'string' },
        },
      },
      required: ['candidate_id', 'job_id'],
    },
  },
  {
    name: 'get_apply_queue',
    description:
      'List jobs queued for browser auto-fill / assisted submit and their current state (QUEUED, FILLED, SUBMITTED, NEEDS_USER, FAILED).',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        status: { type: 'string', description: 'Optional queue status filter.' },
      },
      required: ['candidate_id'],
    },
  },
];

// Only for a person's own connected app: their CV, answers and drafts are never read with the operator key.
const PERSON_TOOLS = [
  { name: 'get_my_profile', description: "The person's own profile: what they are looking for, their CV text and their usual answers. Read it before writing anything for them, and use only facts found here.",
    inputSchema: { type: 'object', properties: {}, required: [] } },
  { name: 'get_application_drafts', description: 'The drafts saved on one job: cover note, CV changes, answers, message, interview preparation.',
    inputSchema: { type: 'object', properties: { job_id: { type: 'string' } }, required: ['job_id'] } },
  { name: 'save_application_draft', description: 'Save one draft on a job, for the person to check, copy and send themselves. Replaces the draft of that kind. Nothing is sent to the employer. Never include a fact that is not in their profile.',
    inputSchema: { type: 'object', properties: { job_id: { type: 'string' }, kind: { type: 'string', enum: Object.keys(DRAFT_KINDS) }, body: { type: 'string', description: 'Plain text, up to 12,000 characters.' } }, required: ['job_id', 'kind', 'body'] } },
  { name: 'get_my_progress', description: 'How the job search is going: weekly goal, applications per week, replies, interviews, and applications with no news for a while.',
    inputSchema: { type: 'object', properties: {}, required: [] } },
];
const PERSON_NAMES = new Set(PERSON_TOOLS.map((t) => t.name));

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const WRITES = new Set(['update_application_status', 'queue_job_for_autofill', 'save_application_draft']);
/** The tools as this caller sees them: which ones only read, and for a person's own app no question about whose data. */
function toolsFor(bridge: McpBridge) {
  return [...MCP_TOOLS, ...(bridge.person ? PERSON_TOOLS : [])].map((t: any) => {
    const annotations = { readOnlyHint: !WRITES.has(t.name), destructiveHint: false, openWorldHint: false };
    if (!bridge.person) return { ...t, annotations };
    const { candidate_id: _own, ...properties } = t.inputSchema.properties;
    return { ...t, annotations, inputSchema: { ...t.inputSchema, properties, required: (t.inputSchema.required || []).filter((x: string) => x !== 'candidate_id') } };
  });
}

async function canAccessCandidate(
  request: Request,
  candidateId: string,
  bridge: McpBridge,
  write: boolean
): Promise<boolean> {
  if (!candidateId) return false;
  if (bridge.person) return candidateId === bridge.person;
  if (await bridge.isOperator(request)) return true;
  if (!bridge.isBuiltinCandidate(candidateId)) return false;
  if (write && !bridge.openTrackerEnabled()) return false;
  return true;
}

export async function listApplyQueue(
  db: D1Database,
  candidateId: string,
  status?: string | null
): Promise<any[]> {
  await ensureApplyQueueTable(db);
  const cleanStatus = status && VALID_QUEUE_STATUSES.has(status.toUpperCase()) ? status.toUpperCase() : null;
  const sql = `SELECT q.id, q.candidate_id, q.job_id, q.posting_url, q.mode, q.answers_json, q.status,
      q.last_message, q.created_at, q.updated_at, j.title AS job_title, j.company AS job_company
    FROM apply_queue q
    LEFT JOIN jobs j ON j.id = q.job_id
    WHERE q.candidate_id = ? ${cleanStatus ? 'AND q.status = ?' : ''}
    ORDER BY q.updated_at DESC
    LIMIT 50`;
  const stmt = cleanStatus ? db.prepare(sql).bind(candidateId, cleanStatus) : db.prepare(sql).bind(candidateId);
  const res = await stmt.all<any>();
  return (res.results || []).map((row: any) => {
    let answers: Record<string, string> = {};
    try {
      answers = JSON.parse(row.answers_json || '{}');
    } catch {}
    return {
      id: row.id,
      candidate_id: row.candidate_id,
      job_id: row.job_id,
      job_title: row.job_title || null,
      job_company: row.job_company || null,
      posting_url: row.posting_url,
      mode: row.mode,
      answers,
      status: row.status,
      last_message: row.last_message,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

export async function upsertApplyQueueItem(
  db: D1Database,
  input: {
    candidate_id: string;
    job_id: string;
    posting_url?: string;
    mode?: string;
    answers?: Record<string, string>;
    status?: string;
    last_message?: string;
  }
): Promise<any> {
  await ensureApplyQueueTable(db);
  const mode = VALID_QUEUE_MODES.has(String(input.mode || '').toLowerCase())
    ? String(input.mode).toLowerCase()
    : 'autofill';
  const status = VALID_QUEUE_STATUSES.has(String(input.status || '').toUpperCase())
    ? String(input.status).toUpperCase()
    : 'QUEUED';
  const answersJson = JSON.stringify(input.answers && typeof input.answers === 'object' ? input.answers : {});
  let postingUrl = String(input.posting_url || '').trim();
  if (!postingUrl) {
    const jobRow = await db
      .prepare('SELECT original_posting_url, source_url FROM jobs WHERE id = ?')
      .bind(input.job_id)
      .first<{ original_posting_url?: string; source_url?: string }>();
    postingUrl = String(jobRow?.original_posting_url || jobRow?.source_url || '').trim();
  }
  const id = `aq_${input.candidate_id}_${input.job_id}`;
  await db
    .prepare(
      `INSERT INTO apply_queue (id, candidate_id, job_id, posting_url, mode, answers_json, status, last_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(candidate_id, job_id) DO UPDATE SET
         posting_url = CASE WHEN excluded.posting_url != '' THEN excluded.posting_url ELSE apply_queue.posting_url END,
         mode = excluded.mode,
         answers_json = excluded.answers_json,
         status = excluded.status,
         last_message = excluded.last_message,
         updated_at = datetime('now')`
    )
    .bind(id, input.candidate_id, input.job_id, postingUrl, mode, answersJson, status, String(input.last_message || ''))
    .run();

  const items = await listApplyQueue(db, input.candidate_id);
  return items.find((item) => item.id === id) || null;
}

export async function updateApplyQueueItem(
  db: D1Database,
  id: string,
  candidateId: string,
  patch: { status?: string; last_message?: string; answers?: Record<string, string> }
): Promise<any | null> {
  await ensureApplyQueueTable(db);
  const existing = await db
    .prepare('SELECT id, candidate_id, job_id, status, last_message, answers_json FROM apply_queue WHERE id = ? AND candidate_id = ?')
    .bind(id, candidateId)
    .first<any>();
  if (!existing) return null;

  const nextStatus =
    patch.status && VALID_QUEUE_STATUSES.has(patch.status.toUpperCase())
      ? patch.status.toUpperCase()
      : existing.status;
  const nextMessage = patch.last_message !== undefined ? String(patch.last_message) : existing.last_message;
  const nextAnswers =
    patch.answers && typeof patch.answers === 'object' ? JSON.stringify(patch.answers) : existing.answers_json;

  await db
    .prepare(`UPDATE apply_queue SET status = ?, last_message = ?, answers_json = ?, updated_at = datetime('now') WHERE id = ? AND candidate_id = ?`)
    .bind(nextStatus, nextMessage, nextAnswers, id, candidateId)
    .run();

  const items = await listApplyQueue(db, candidateId);
  return items.find((item) => item.id === id) || null;
}

function buildPrepFromJob(job: any) {
  const breakdown = job?.score?.breakdown || {};
  const matched = Array.isArray(breakdown.matched_skills) ? breakdown.matched_skills : [];
  const missing = Array.isArray(breakdown.missing_skills) ? breakdown.missing_skills : [];
  return {
    job_id: job.id,
    title: job.title,
    company: job.company,
    posting_url: job.original_posting_url || job.source_url || null,
    overall_score: job?.score?.overall_score ?? 0,
    qualification_status: job.qualification_status || null,
    why_fit: job.why_line || job.qualification_reason || '',
    matched_skills: matched,
    gaps_to_address: missing,
    pitch_outline: [
      `Lead with direct alignment on ${matched.slice(0, 4).join(', ') || job.title}.`,
      job.why_line ? `Emphasize fit signal: ${job.why_line}` : `Tailor summary for ${job.company} (${job.title}).`,
      missing.length ? `Proactively bridge gap(s): ${missing.slice(0, 3).join(', ')}.` : 'All core tracked skills matched.',
    ],
    ready_for_autofill: Boolean(job.original_posting_url || job.source_url),
  };
}

// A list for a chat: the fields a person would ask about, no empty ones. The full text of one job comes from get_job_details.
const BRIEF = ['id', 'application_id', 'job_id', 'title', 'company', 'workplace_type', 'employment_type', 'location_restrictions', 'salary_raw_text', 'salary_min', 'salary_max', 'salary_currency', 'salary_period',
  'why_line', 'qualification_status', 'qualification_reason', 'remote_from_india', 'application_state', 'app_status', 'applied_at', 'notes', 'discovered_at', 'is_active'];
function briefJob(j: any) {
  const all: Record<string, unknown> = { ...Object.fromEntries(BRIEF.map((k) => [k, j?.[k]])), url: j?.original_posting_url || j?.source_url, overall_score: j?.score?.overall_score ?? j?.overall_score };
  if (!j?.app_status && j?.application) Object.assign(all, { app_status: j.application.status, notes: j.application.notes, applied_at: j.application.applied_at });
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 'UNKNOWN'));
}
function brief(data: any): any {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) && v.some((x: any) => x?.title && x?.company) ? v.map(briefJob) : v]));
}

async function callJsonApi(
  bridge: McpBridge,
  baseUrl: URL,
  sourceReq: Request,
  pathAndQuery: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: any }> {
  const headers = new Headers(init?.headers || {});
  const auth = sourceReq.headers.get('Authorization');
  if (auth && !bridge.person && !headers.has('Authorization')) headers.set('Authorization', auth);
  const viewToken = sourceReq.headers.get('X-View-Token');
  if (viewToken && !bridge.person && !headers.has('X-View-Token')) headers.set('X-View-Token', viewToken);
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const req = new Request(`${baseUrl.origin}${pathAndQuery}`, {
    method: init?.method || 'GET',
    headers,
    body: init?.body,
  });
  const res = await bridge.callApi(req);
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = { status: res.status };
  }
  return { ok: res.ok, status: res.status, data };
}

async function executeMcpTool(
  name: string,
  args: Record<string, any>,
  request: Request,
  env: { DB: D1Database },
  bridge: McpBridge
) {
  const url = new URL(request.url);
  const candidateId = String(args?.candidate_id || bridge.person || '').trim();
  const isWrite = WRITES.has(name);

  if (!(await canAccessCandidate(request, candidateId, bridge, isWrite))) {
    return textToolResult({ error: `Unauthorized or unknown candidate_id: ${candidateId || '(missing)'}` }, true);
  }

  if (name === 'queue_job_for_autofill' && bridge.writeAllowed && !(await bridge.writeAllowed())) return textToolResult({ error: 'Too many changes in the last hour. Please wait a while and try again.' }, true);

  if (PERSON_NAMES.has(name)) {
    if (!bridge.person) return textToolResult({ error: 'This works only when the person connects their own app.' }, true);
    const ask = (path: string, init?: RequestInit) => callJsonApi(bridge, url, request, `/api/me/${path}`, init), jobId = encodeURIComponent(String(args.job_id || ''));
    if (name === 'get_my_profile') {
      const [search, kit] = await Promise.all([ask('search'), ask('kit')]), k = kit.data || {};
      return textToolResult({ looking_for: search.data?.choices, cv_text: k.cv_text || null, answers: k.answers, ...(k.cv_text ? {} : { note: 'No CV text yet. The person adds it on the My profile page of the site.' }) }, !search.ok || !kit.ok);
    }
    const res = name === 'get_my_progress' ? await ask('progress') : name === 'get_application_drafts' ? await ask(`drafts?job_id=${jobId}`)
      : await ask('drafts', { method: 'PUT', body: JSON.stringify({ job_id: String(args.job_id || ''), kind: args.kind, body: args.body }) });
    const { assistant: _a, steps: _s, ...data } = res.data || {};
    return textToolResult(data, !res.ok);
  }

  switch (name) {
    case 'get_today_shortlist': {
      const res = await callJsonApi(bridge, url, request, `/api/today?candidate_id=${encodeURIComponent(candidateId)}`);
      return textToolResult(brief(res.data), !res.ok);
    }
    case 'search_jobs': {
      const params = new URLSearchParams({
        candidate_id: candidateId,
        exclude_applied: String(args.exclude_applied !== false),
        limit: String(Math.min(50, Math.max(1, Number(args.limit || 20)))),
        compact: '1',
      });
      if (args.search) params.set('search', String(args.search));
      if (args.tier) params.set('tier', String(args.tier).toUpperCase());
      const res = await callJsonApi(bridge, url, request, `/api/jobs?${params.toString()}`);
      return textToolResult(brief(res.data), !res.ok);
    }
    case 'get_job_details': {
      const jobId = String(args.job_id || '').trim();
      if (!jobId) return textToolResult({ error: 'job_id is required' }, true);
      const res = await callJsonApi(
        bridge,
        url,
        request,
        `/api/jobs/${encodeURIComponent(jobId)}?candidate_id=${encodeURIComponent(candidateId)}`
      );
      return textToolResult(res.data, !res.ok);
    }
    case 'get_application_prep': {
      const jobId = String(args.job_id || '').trim();
      if (!jobId) return textToolResult({ error: 'job_id is required' }, true);
      const res = await callJsonApi(
        bridge,
        url,
        request,
        `/api/jobs/${encodeURIComponent(jobId)}?candidate_id=${encodeURIComponent(candidateId)}`
      );
      if (!res.ok) return textToolResult(res.data, true);
      return textToolResult(buildPrepFromJob(res.data));
    }
    case 'list_applications': {
      const params = new URLSearchParams({ candidate_id: candidateId });
      if (args.status) params.set('status', String(args.status).toUpperCase());
      const res = await callJsonApi(bridge, url, request, `/api/applications?${params.toString()}`);
      return textToolResult(brief(res.data), !res.ok);
    }
    case 'update_application_status': {
      const jobId = String(args.job_id || '').trim();
      const status = String(args.status || '').toUpperCase();
      if (!jobId || !VALID_APP_STATUSES.has(status)) {
        return textToolResult({ error: `Valid job_id and status (${[...VALID_APP_STATUSES].join('|')}) required` }, true);
      }
      const res = await callJsonApi(bridge, url, request, `/api/applications`, {
        method: 'POST',
        body: JSON.stringify({
          candidate_id: candidateId,
          job_id: jobId,
          status,
          ...(args.notes !== undefined ? { notes: String(args.notes) } : {}),
        }),
      });
      return textToolResult(res.data, !res.ok);
    }
    case 'get_pipeline_summary': {
      const [appsRes, followRes, queueItems] = await Promise.all([
        callJsonApi(bridge, url, request, `/api/applications?candidate_id=${encodeURIComponent(candidateId)}`),
        callJsonApi(bridge, url, request, `/api/follow-ups?candidate_id=${encodeURIComponent(candidateId)}`),
        listApplyQueue(env.DB, candidateId),
      ]);
      const apps = Array.isArray(appsRes.data?.applications) ? appsRes.data.applications : [];
      const counts: Record<string, number> = {
        SAVED: 0,
        REVIEWING: 0,
        APPLIED: 0,
        SUBMITTED: 0,
        SCREENING: 0,
        INTERVIEWING: 0,
        OFFER: 0,
        REJECTED: 0,
        WITHDRAWN: 0,
      };
      for (const a of apps) {
        const s = String(a?.application?.status || a?.status || '').toUpperCase();
        if (s in counts) counts[s] += 1;
      }
      const queueCounts: Record<string, number> = {};
      for (const q of queueItems) {
        queueCounts[q.status] = (queueCounts[q.status] || 0) + 1;
      }
      return textToolResult({
        candidate_id: candidateId,
        application_counts: counts,
        total_tracked: apps.length,
        follow_ups_due: Array.isArray(followRes.data?.due) ? followRes.data.due.length : 0,
        apply_queue_counts: queueCounts,
        recent_queue: queueItems.slice(0, 10),
      });
    }
    case 'queue_job_for_autofill': {
      const jobId = String(args.job_id || '').trim();
      if (!jobId) return textToolResult({ error: 'job_id is required' }, true);
      const item = await upsertApplyQueueItem(env.DB, {
        candidate_id: candidateId,
        job_id: jobId,
        posting_url: args.posting_url ? String(args.posting_url) : undefined,
        mode: args.mode ? String(args.mode) : 'autofill',
        answers: args.answers && typeof args.answers === 'object' ? args.answers : {},
        status: 'QUEUED',
        last_message: 'Queued via MCP',
      });
      return textToolResult({ ok: true, item });
    }
    case 'get_apply_queue': {
      const items = await listApplyQueue(env.DB, candidateId, args.status ? String(args.status) : null);
      return textToolResult({ candidate_id: candidateId, count: items.length, items });
    }
    default:
      return textToolResult({ error: `Unknown tool: ${name}` }, true);
  }
}

export async function handleMcpRequest(
  request: Request,
  env: { DB: D1Database },
  bridge: McpBridge
): Promise<Response> {
  const headers = bridge.corsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (request.method === 'GET') {
    // this server sends nothing on its own, so there is no stream to open
    if ((request.headers.get('Accept') || '').includes('text/event-stream')) return new Response(null, { status: 405, headers: { Allow: 'POST', ...headers } });
    return new Response(
      JSON.stringify({
        name: 'career-job-engine-cloud-mcp',
        version: '1.0.0',
        protocol: 'mcp-streamable-http',
        endpoint: '/mcp',
        tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...headers } }
    );
  }

  if (request.method !== 'POST') {
    return jsonRpcError(null, -32600, 'Method not allowed; use POST /mcp for JSON-RPC 2.0', headers, 405);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonRpcError(null, -32700, 'Parse error: invalid JSON body', headers, 400);
  }

  const id = body?.id ?? null;
  const method = String(body?.method || '');
  const params = body?.params || {};

  if (method === 'initialize') {
    return jsonRpcResult(
      id,
      {
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        serverInfo: { name: 'career-job-engine-cloud-mcp', version: '1.0.0' },
        capabilities: { tools: {}, resources: {} },
      },
      headers
    );
  }

  if (method.startsWith('notifications/') || method === 'initialized') {
    return new Response(null, { status: 202, headers });
  }

  if (method === 'ping') {
    return jsonRpcResult(id, {}, headers);
  }

  if (method === 'tools/list') {
    return jsonRpcResult(id, { tools: toolsFor(bridge) }, headers);
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const result = await executeMcpTool(toolName, toolArgs, request, env, bridge);
    return jsonRpcResult(id, result, headers);
  }

  if (method === 'resources/list') {
    return jsonRpcResult(
      id,
      {
        resources: bridge.person ? [{ uri: `cje://today/${bridge.person}`, name: 'My shortlist today', mimeType: 'application/json' }] : [
          {
            uri: 'cje://today/farhan_shaikh',
            name: 'Farhan Today Shortlist',
            mimeType: 'application/json',
          },
          {
            uri: 'cje://today/sana_ansari',
            name: 'Sana Today Shortlist',
            mimeType: 'application/json',
          },
        ],
      },
      headers
    );
  }

  if (method === 'resources/read') {
    const uri = String(params?.uri || '');
    const m = uri.match(/^cje:\/\/today\/([a-z0-9_]+)$/i);
    if (!m) return jsonRpcError(id, -32602, `Unsupported resource URI: ${uri}`, headers);
    const cid = m[1];
    if (!(await canAccessCandidate(request, cid, bridge, false))) {
      return jsonRpcError(id, -32602, `Unauthorized or unknown candidate: ${cid}`, headers);
    }
    const res = await callJsonApi(bridge, new URL(request.url), request, `/api/today?candidate_id=${encodeURIComponent(cid)}`);
    return jsonRpcResult(
      id,
      { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(brief(res.data)) }] },
      headers
    );
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`, headers);
}
