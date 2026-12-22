// Sign-in for a person's own page (migration 0031). Three things are needed to open it: the personal link the operator made (192 random bits), the PIN
// the person chose the first time they opened it, and, after that, a session cookie that page scripts cannot read. Rules:
// * The link alone opens nothing once a PIN is set, so a forwarded or leaked link is not enough.
// * Only hashes are stored. The PIN's hash is keyed with the link itself, which the database does not hold, so a copy of the database is not enough to guess it.
// * Five wrong PINs lock that link for 15 minutes (each try is counted before it is checked, so parallel tries cannot get past the count).
// * A session ends 30 days after it was last used, when its link is revoked, or when the person or the operator signs the device out.
import { sha256Hex } from './clients';

export const COOKIE = '__Host-cje_session';
const LINK = /^v1_[0-9a-f]{48}$/, SESSION = /^s1_[0-9a-f]{48}$/, PIN = /^\d{6,12}$/;
const MAX_TRIES = 5, LOCK_SECONDS = 900, SESSION_SECONDS = 30 * 86400, SEEN_EVERY = 3600, MAX_SESSIONS = 10, LOG_DAYS = 180;
const nowS = () => Math.floor(Date.now() / 1000);
export type Session = { candidate_id: string; session_hash: string; token_hash: string };

/** "Chrome on Android": enough for a person to recognise a device, not enough to identify one. */
export function deviceName(ua: string | null): string {
  const u = ua || '';
  const app = /Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox|FxiOS/.test(u) ? 'Firefox' : /Chrome|CriOS/.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : 'A browser';
  const os = /Android/.test(u) ? 'Android' : /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Windows/.test(u) ? 'Windows' : /Mac OS X/.test(u) ? 'Mac' : /CrOS/.test(u) ? 'Chromebook' : /Linux/.test(u) ? 'Linux' : '';
  return os ? `${app} on ${os}` : app;
}
/** Why a PIN is refused, or null. */
export function pinProblem(pin: unknown): string | null {
  if (typeof pin !== 'string' || !PIN.test(pin)) return 'Use 6 to 12 digits.';
  const d = [...pin].map(Number), step = d[1] - d[0];
  if (new Set(d).size < 3 || ([-1, 0, 1].includes(step) && d.every((x, i) => i === 0 || x - d[i - 1] === step))) return 'That PIN is easy to guess. Choose another one.';
  return null;
}
const pinHash = (token: string, pin: string) => sha256Hex(`pin|${token}|${pin}`);
const newSession = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return 's1_' + [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };
export const setCookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
function cookieValue(request: Request): string | null {
  for (const part of (request.headers.get('Cookie') || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim(); }
  return null;
}
const acting = new WeakSet<Request>();
/** A request made inside the Worker for a person whose connected app was already checked (oauth.ts). Nothing from outside can set this. */
export function actAs(request: Request, person: Session): Request { acting.add(request); seen.set(request, Promise.resolve(person)); return request; }
export const isActing = (request: Request) => acting.has(request);
export const hasSessionCookie = (request: Request) => acting.has(request) || cookieValue(request) !== null;

/** A change must come from this site's own page. (The browser extension's requests carry the cookie only when the person granted it access to this site.) */
export function sameSite(request: Request): boolean {
  const origin = request.headers.get('Origin') || '';
  return origin === new URL(request.url).origin || /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}

export const logAccess = (db: D1Database, cid: string, event: string, device: string | null = null) =>
  db.prepare('INSERT INTO access_log(candidate_id, event, device, at) VALUES (?, ?, ?, ?)').bind(cid, event, device, nowS());

const seen = new WeakMap<Request, Promise<Session | null>>();
/** The person signed in on this request, or null. Read once per request. A database without the tables has no sessions. */
export function sessionOf(db: D1Database, request: Request): Promise<Session | null> {
  let p = seen.get(request);
  if (!p) { p = readSession(db, request); seen.set(request, p); }
  return p;
}
async function readSession(db: D1Database, request: Request): Promise<Session | null> {
  const value = cookieValue(request);
  if (!value || !SESSION.test(value)) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD' && !sameSite(request)) return null;
  const hash = await sha256Hex(value), now = nowS();
  let row: any;
  try {
    row = await db.prepare(`SELECT s.candidate_id, s.session_hash, s.token_hash, s.seen_at FROM person_sessions s JOIN client_view_tokens v ON v.token_hash = s.token_hash AND v.candidate_id = s.candidate_id
      WHERE s.session_hash = ? AND s.expires_at > ? AND v.revoked_at IS NULL`).bind(hash, now).first<any>();
  } catch (e: any) { if (/no such table/i.test(String(e?.message))) return null; throw e; }
  if (!row) return null;
  if (now - row.seen_at > SEEN_EVERY) { try { await db.prepare('UPDATE person_sessions SET seen_at = ?, expires_at = ? WHERE session_hash = ?').bind(now, now + SESSION_SECONDS, hash).run(); } catch { /* next time */ } }
  return { candidate_id: row.candidate_id, session_hash: row.session_hash, token_hash: row.token_hash };
}

/** The live personal link for a token, or null. */
async function personalLink(db: D1Database, token: unknown): Promise<{ candidate_id: string; token_hash: string } | null> {
  if (typeof token !== 'string' || !LINK.test(token)) return null;
  return db.prepare(`SELECT v.candidate_id, v.token_hash FROM client_view_tokens v JOIN client_track_links t ON t.token_hash = v.token_hash AND t.candidate_id = v.candidate_id
    WHERE v.token_hash = ? AND v.revoked_at IS NULL`).bind(await sha256Hex(token)).first<any>();
}
export type Answer = { status: number; body: Record<string, unknown>; cookie?: string };
const DEAD: Answer = { status: 404, body: { error: 'This link no longer works. Ask the person who sent it for a new one.', dead: true } };

/** What the page should ask for: a new PIN (first time) or the PIN already chosen. */
export async function startSignIn(db: D1Database, token: unknown): Promise<Answer> {
  const link = await personalLink(db, token);
  if (!link) return DEAD;
  const has = await db.prepare('SELECT 1 AS ok FROM person_pins WHERE token_hash = ?').bind(link.token_hash).first();
  return { status: 200, body: { step: has ? 'enter' : 'choose' } };
}

/** Checks one PIN try against the link. Returns null when right; else the refusal. */
async function tryPin(db: D1Database, link: { candidate_id: string; token_hash: string }, hash: string, device: string): Promise<Answer | null> {
  const now = nowS();
  const row = await db.prepare(`UPDATE person_pins SET failures = CASE WHEN locked_until > 0 THEN 1 ELSE failures + 1 END,
      locked_until = CASE WHEN locked_until = 0 AND failures + 1 >= ? THEN ? ELSE 0 END WHERE token_hash = ? AND locked_until <= ? RETURNING pin_hash, failures, locked_until`)
    .bind(MAX_TRIES, now + LOCK_SECONDS, link.token_hash, now).first<any>();
  if (!row) return { status: 429, body: { error: 'Too many wrong PINs. Try again in 15 minutes.' } };
  if (row.pin_hash === hash) { await db.prepare('UPDATE person_pins SET failures = 0, locked_until = 0 WHERE token_hash = ?').bind(link.token_hash).run(); return null; }
  const locked = row.locked_until > now;
  await logAccess(db, link.candidate_id, locked ? 'LOCKED' : 'WRONG_PIN', device).run();
  return locked ? { status: 429, body: { error: 'Too many wrong PINs. Try again in 15 minutes.' } } : { status: 403, body: { error: 'That PIN is not right.' } };
}

const CONNECT = { title: 'Claude', how: 'You can ask Claude about your own jobs, and have it write drafts from your CV. In Claude, open Settings, then Connectors, add a custom connector with this address, and enter your PIN when it asks.' };
/** The person a link and PIN belong to, or the refusal. It never sets a first PIN: that happens on the person's own page. */
export async function checkPin(db: D1Database, request: Request, token: string, pin: string): Promise<{ candidate_id: string; token_hash: string } | Answer> {
  const link = await personalLink(db, token);
  if (!link) return DEAD;
  if (!(await db.prepare('SELECT 1 AS ok FROM person_pins WHERE token_hash = ?').bind(link.token_hash).first())) return { status: 409, body: { error: 'Open your personal link once and choose a PIN first, then come back here.' } };
  if (!PIN.test(pin)) return { status: 400, body: { error: 'Your PIN is 6 to 12 digits.' } };
  return (await tryPin(db, link, await pinHash(token, pin), deviceName(request.headers.get('User-Agent')))) || link;
}

export async function signIn(db: D1Database, request: Request, token: unknown, pin: unknown): Promise<Answer> {
  const link = await personalLink(db, token);
  if (!link) return DEAD;
  const device = deviceName(request.headers.get('User-Agent')), now = nowS();
  const has = await db.prepare('SELECT 1 AS ok FROM person_pins WHERE token_hash = ?').bind(link.token_hash).first();
  if (!has) { const bad = pinProblem(pin); if (bad) return { status: 400, body: { error: bad } }; }
  else if (typeof pin !== 'string' || !PIN.test(pin)) return { status: 400, body: { error: 'Your PIN is 6 to 12 digits.' } };
  const hash = await pinHash(token as string, pin as string);
  let first = false;
  if (!has) first = !!(await db.prepare('INSERT OR IGNORE INTO person_pins(token_hash, candidate_id, pin_hash) VALUES (?, ?, ?)').bind(link.token_hash, link.candidate_id, hash).run()).meta?.changes;
  if (!first) { const no = await tryPin(db, link, hash, device); if (no) return no; }
  const value = newSession();
  await db.batch([
    db.prepare('DELETE FROM person_sessions WHERE expires_at <= ?').bind(now),
    db.prepare(`DELETE FROM person_sessions WHERE candidate_id = ? AND session_hash NOT IN (SELECT session_hash FROM person_sessions WHERE candidate_id = ? ORDER BY seen_at DESC LIMIT ?)`)
      .bind(link.candidate_id, link.candidate_id, MAX_SESSIONS - 1),
    db.prepare('INSERT INTO person_sessions(session_hash, token_hash, candidate_id, device, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(value), link.token_hash, link.candidate_id, device, now, now, now + SESSION_SECONDS),
    ...(first ? [logAccess(db, link.candidate_id, 'PIN_CHOSEN', device)] : []),
    logAccess(db, link.candidate_id, 'SIGNED_IN', device),
    db.prepare('DELETE FROM access_log WHERE at < ?').bind(now - LOG_DAYS * 86400),
  ]);
  return { status: 200, body: { signed_in: true }, cookie: setCookie(value, SESSION_SECONDS) };
}

/** Signs out this device, or every device of this person. */
export async function signOut(db: D1Database, s: Session, request: Request, everywhere: boolean): Promise<void> {
  await db.batch([
    everywhere ? db.prepare('DELETE FROM person_sessions WHERE candidate_id = ?').bind(s.candidate_id) : db.prepare('DELETE FROM person_sessions WHERE session_hash = ?').bind(s.session_hash),
    ...(everywhere ? [db.prepare('DELETE FROM oauth_grants WHERE candidate_id = ?').bind(s.candidate_id)] : []),
    logAccess(db, s.candidate_id, everywhere ? 'SIGNED_OUT_EVERYWHERE' : 'SIGNED_OUT', deviceName(request.headers.get('User-Agent'))),
  ]);
}

/** The devices signed in and the last sign-in events, for the person's privacy page and the operator. No hash or address in it. */
export async function accessSummary(db: D1Database, cid: string, current: string | null = null) {
  const { results: devices } = await db.prepare('SELECT session_hash, device, created_at, seen_at FROM person_sessions WHERE candidate_id = ? AND expires_at > ? ORDER BY seen_at DESC').bind(cid, nowS()).all<any>();
  const { results: events } = await db.prepare('SELECT event, device, at FROM access_log WHERE candidate_id = ? ORDER BY at DESC, id DESC LIMIT 20').bind(cid).all<any>();
  const { results: apps } = await db.prepare('SELECT id, app, created_at, seen_at FROM oauth_grants WHERE candidate_id = ? AND access_hash IS NOT NULL AND expires_at > ? ORDER BY seen_at DESC').bind(cid, nowS()).all<any>();
  // The files anyone can download name no assistant (test/bundle-privacy.test.mjs), so a signed-in page gets these words from here.
  return { apps: apps || [], connect: CONNECT, devices: (devices || []).map((d: any) => ({ device: d.device, signed_in_at: d.created_at, seen_at: d.seen_at, this_device: d.session_hash === current })), events: events || [] };
}

/** Everything held about one person that they made or that describes them, for "Download my data". */
export async function personExport(db: D1Database, cid: string) {
  const all = async (sql: string) => { try { return (await db.prepare(sql).bind(cid).all<any>()).results || []; } catch (e: any) { if (/no such table/i.test(String(e?.message))) return []; throw e; } };
  const job = '(SELECT title FROM jobs WHERE id = x.job_id) AS job_title, (SELECT company FROM jobs WHERE id = x.job_id) AS company';
  return {
    exported_at: new Date().toISOString(),
    profile: (await all('SELECT * FROM candidates WHERE id = ?'))[0] || null,
    search_profile: (await all('SELECT display_title, summary_line, search_profile FROM client_profiles WHERE candidate_id = ?'))[0] || null,
    applications: await all(`SELECT x.job_id, ${job}, x.status, x.applied_at, x.notes, x.created_at, x.updated_at FROM applications x WHERE x.candidate_id = ?`),
    follow_ups: await all(`SELECT x.job_id, ${job}, x.follow_up_at, x.note FROM application_followups x WHERE x.candidate_id = ?`),
    marks: await all(`SELECT x.*, ${job} FROM job_feedback x WHERE x.candidate_id = ?`),
    past_applications: await all('SELECT company, role, outcome, decided_on, created_at FROM past_applications WHERE candidate_id = ?'),
    website_application: await all('SELECT full_name, email, phone, current_location, target_roles, work_preference, years_experience, linkedin_url, message, created_at FROM client_requests WHERE candidate_id = ?'),
    looking_for: (await all('SELECT choices, updated_at FROM person_search WHERE candidate_id = ?'))[0] || null,
    cv_and_answers: (await all('SELECT cv_text, answers, weekly_goal, updated_at FROM person_kit WHERE candidate_id = ?'))[0] || null,
    drafts: await all(`SELECT x.job_id, ${job}, x.kind, x.body, x.written_by, x.updated_at FROM job_drafts x WHERE x.candidate_id = ?`),
    messages_to_us: await all('SELECT page, message, created_at FROM person_feedback WHERE candidate_id = ?'),
    sign_ins: await all('SELECT event, device, at FROM access_log WHERE candidate_id = ? ORDER BY at DESC'),
  };
}
