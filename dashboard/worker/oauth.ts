// Claude's sign-in for the connector at /mcp: OAuth 2.1 as the MCP authorization rules and claude.com/docs/connectors/building/authentication ask for it.
// Claude is sent to /oauth/authorize here, the person enters their personal link and PIN, and Claude gets tokens for that one person. Rules:
// * Codes and tokens go only to Claude's own return address, or to a program on the person's own computer (Claude Code). That list is fixed, so
//   registering needs no storage and a made-up client gains nothing.
// * PKCE (S256) always. A code works once, for 5 minutes; using it twice ends the connection.
// * An access token lasts an hour. The refresh token changes at every use; an old one used again ends the connection.
// * It ends 30 days after its last use, when the link is revoked or its PIN reset, on "sign out everywhere", and from the privacy page.
import { sha256Hex } from './clients';
import { checkPin, logAccess, type Session } from './sessions';
import { esc } from './site';

const HOSTED = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/[\w/-]*$/;
const CODE_SECONDS = 300, ACCESS_SECONDS = 3600, IDLE_SECONDS = 30 * 86400, RETRY_SECONDS = 60, SEEN_EVERY = 3600, MAX_APPS = 10;
const SCOPE = 'jobs';
const nowS = () => Math.floor(Date.now() / 1000);
const secret = (prefix: string) => { const b = new Uint8Array(32); crypto.getRandomValues(b); return prefix + [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };
const ACCESS = /^cja_[0-9a-f]{64}$/;
export const redirectAllowed = (u: unknown): u is string => typeof u === 'string' && (HOSTED.includes(u) || LOOPBACK.test(u));
const appName = (redirect: string) => (HOSTED.includes(redirect) ? 'Claude' : 'An app on your computer (such as Claude Code)');

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
const refuse = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);

/** The two discovery documents, or null. */
export function discovery(url: URL): Response | null {
  const o = url.origin, open = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' };
  if (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname === '/.well-known/oauth-protected-resource/mcp')
    return json({ resource: `${o}/mcp`, authorization_servers: [o], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Career Job Engine' }, 200, open);
  if (url.pathname === '/.well-known/oauth-authorization-server')
    return json({ issuer: o, authorization_endpoint: `${o}/oauth/authorize`, token_endpoint: `${o}/oauth/token`, registration_endpoint: `${o}/oauth/register`, revocation_endpoint: `${o}/oauth/revoke`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE, 'offline_access'], authorization_response_iss_parameter_supported: true }, 200, open);
  return null;
}
/** The answer that makes Claude start the sign-in. */
export const askToSignIn = (url: URL, headers: Record<string, string>, expired: boolean): Response =>
  json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in with your personal link and PIN.' } }, 401,
    { ...headers, 'WWW-Authenticate': `Bearer ${expired ? 'error="invalid_token", ' : ''}resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"` });

/** Nothing is stored: the return address is checked against the fixed list here and again at every step. */
export function register(raw: string): Response {
  let b: any; try { b = JSON.parse(raw); } catch { b = null; }
  const uris = b?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(redirectAllowed)) return refuse('invalid_redirect_uri', 'Only Claude can connect here.');
  return json({ client_id: secret('c_').slice(0, 26), client_id_issued_at: nowS(), redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'], scope: SCOPE, client_name: String(b.client_name || 'Claude').slice(0, 80) }, 201);
}

export type Ask = { client_id: string; redirect_uri: string; code_challenge: string; state: string };
/** The request Claude sent the person here with. A wrong return address is never followed (string); any other fault goes back to Claude (redirect). */
export function readAsk(p: URLSearchParams, origin: string): { ask: Ask } | { problem: string } | { redirect: string } {
  const redirect_uri = p.get('redirect_uri') || '', client_id = p.get('client_id') || '', state = p.get('state') || '';
  if (!redirectAllowed(redirect_uri) || !/^c_[0-9a-f]{24}$/.test(client_id)) return { problem: 'This request did not come from Claude. Start again from the connector settings in Claude.' };
  const back = (error: string) => ({ redirect: withParams(redirect_uri, { error, state, iss: origin }) });
  if (state.length > 2000) return { problem: 'This request is not valid. Start again from Claude.' };
  if (p.get('response_type') !== 'code') return back('unsupported_response_type');
  if (p.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(p.get('code_challenge') || '')) return back('invalid_request');
  if (p.get('resource') && p.get('resource')!.replace(/\/$/, '') !== `${origin}/mcp`) return back('invalid_target');
  return { ask: { client_id, redirect_uri, code_challenge: p.get('code_challenge')!, state } };
}
export function withParams(uri: string, params: Record<string, string>): string {
  const u = new URL(uri); for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v); return u.toString();
}

/** The page: who asks, what it may do, and the PIN. site.ts SCRIPTS[2] fills in the link saved on this device. */
export function consentPage(a: Ask, origin: string, error = ''): string {
  const hosted = HOSTED.includes(a.redirect_uri), host = new URL(a.redirect_uri).host, who = hosted ? 'Claude' : 'an app on this computer';
  const hidden = Object.entries({ ...a, response_type: 'code', code_challenge_method: 'S256' }).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');
  return `<section class="page-h"><div class="wrap"><span class="kicker">Connect</span><h1>Let ${who} see your jobs?</h1><p>It will be sent back to <b>${esc(host)}</b>.</p></div></section>
<section class="sec" style="padding-top:26px"><div class="wrap">
<form class="f" id="connect" method="post" action="/oauth/authorize" style="max-width:620px">${hidden}
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}${hosted ? '' : '<div class="err" role="note">Continue only if you just started this yourself, for example from Claude Code on this computer.</div>'}
<p><b>It can:</b> read your matches, applications and notes, your CV and usual answers, change an application's stage and notes, save drafts on a job, and queue a job for the browser extension.</p>
<p><b>It cannot:</b> see anyone else, see your PIN, or apply to a job by itself. You can disconnect it at any time on your Privacy page.</p>
<details id="linkbox" open style="margin-bottom:16px"><summary>Your personal link</summary><label class="l" for="link">Paste the whole link you were sent</label><input class="in" id="link" name="link" autocomplete="off"></details>
<label class="l" for="pin">Your PIN</label><input class="in" id="pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" required>
<p style="margin:22px 0 0"><button class="btn btn-coral btn-lg" type="submit">Connect</button> <a class="btn btn-ghost btn-lg" href="${esc(withParams(a.redirect_uri, { error: 'access_denied', state: a.state, iss: origin }))}">Cancel</a></p>
<p style="margin:18px 0 0;font-size:14px;color:var(--muted)">No PIN yet? Open your personal link once, choose a PIN, then come back here.</p>
</form></div></section>`;
}

/** The PIN is right: one new connection and its one-time code. */
export async function approve(db: D1Database, request: Request, a: Ask, origin: string, linkText: string, pin: string): Promise<{ redirect: string } | { error: string; status: number }> {
  const token = /v1_[0-9a-f]{48}/.exec(linkText)?.[0];
  if (!token) return { error: 'Paste your whole personal link first.', status: 400 };
  const who = await checkPin(db, request, token, pin);
  if ('status' in who) return { error: String(who.body.error), status: who.status };
  const code = secret('cjc_'), now = nowS(), app = appName(a.redirect_uri);
  await db.batch([
    db.prepare('DELETE FROM oauth_grants WHERE expires_at <= ? OR (access_hash IS NULL AND code_expires <= ?)').bind(now, now),
    db.prepare('DELETE FROM oauth_grants WHERE candidate_id = ? AND id NOT IN (SELECT id FROM oauth_grants WHERE candidate_id = ? ORDER BY seen_at DESC LIMIT ?)').bind(who.candidate_id, who.candidate_id, MAX_APPS - 1),
    db.prepare(`INSERT INTO oauth_grants(id, candidate_id, token_hash, app, client_id, redirect_uri, code_hash, code_challenge, code_expires, created_at, seen_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(secret('g_').slice(0, 18), who.candidate_id, who.token_hash, app, a.client_id, a.redirect_uri, await sha256Hex(code), a.code_challenge, now + CODE_SECONDS, now, now, now + IDLE_SECONDS),
    logAccess(db, who.candidate_id, 'APP_CONNECTED', app),
  ]);
  return { redirect: withParams(a.redirect_uri, { code, state: a.state, iss: origin }) };
}

const LIVE_LINK = 'EXISTS (SELECT 1 FROM client_view_tokens v WHERE v.token_hash = oauth_grants.token_hash AND v.candidate_id = oauth_grants.candidate_id AND v.revoked_at IS NULL)';
const end = (db: D1Database, id: string) => db.prepare('DELETE FROM oauth_grants WHERE id = ?').bind(id).run();
const GONE = () => refuse('invalid_grant', 'This connection has ended. Connect again.');

export async function tokenEndpoint(db: D1Database, raw: string, origin: string): Promise<Response> {
  const p = new URLSearchParams(raw), now = nowS();
  if (p.get('resource') && p.get('resource')!.replace(/\/$/, '') !== `${origin}/mcp`) return refuse('invalid_target', 'Unknown resource.');
  const access = secret('cja_'), refresh = secret('cjr_');
  const tokens = () => json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE }, 200, { Pragma: 'no-cache' });
  if (p.get('grant_type') === 'authorization_code') {
    const g = await db.prepare(`SELECT id, client_id, redirect_uri, code_challenge, code_expires, access_hash FROM oauth_grants WHERE code_hash = ? AND ${LIVE_LINK}`).bind(await sha256Hex(p.get('code') || '')).first<any>();
    if (!g) return GONE();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.get('code_verifier') || '')));
    const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (g.access_hash || g.code_expires <= now || g.client_id !== p.get('client_id') || g.redirect_uri !== p.get('redirect_uri') || g.code_challenge !== challenge) { await end(db, g.id); return GONE(); }
    const done = await db.prepare('UPDATE oauth_grants SET access_hash = ?, access_expires = ?, refresh_hash = ?, seen_at = ?, expires_at = ? WHERE id = ? AND access_hash IS NULL RETURNING id')
      .bind(await sha256Hex(access), now + ACCESS_SECONDS, await sha256Hex(refresh), now, now + IDLE_SECONDS, g.id).first();
    if (!done) { await end(db, g.id); return GONE(); }
    return tokens();
  }
  if (p.get('grant_type') === 'refresh_token') {
    const old = await sha256Hex(p.get('refresh_token') || '');
    // The token before the current one still works for a minute: an answer lost on the way must not end the connection.
    const done = await db.prepare(`UPDATE oauth_grants SET access_hash = ?, access_expires = ?, refresh_hash = ?, old_refresh_hash = ?, rotated_at = CASE WHEN refresh_hash = ? THEN ? ELSE rotated_at END, seen_at = ?, expires_at = ?
      WHERE (refresh_hash = ? OR (old_refresh_hash = ? AND rotated_at > ?)) AND client_id = ? AND expires_at > ? AND ${LIVE_LINK} RETURNING id`)
      .bind(await sha256Hex(access), now + ACCESS_SECONDS, await sha256Hex(refresh), old, old, now, now, now + IDLE_SECONDS, old, old, now - RETRY_SECONDS, p.get('client_id') || '', now).first();
    if (done) return tokens();
    await db.prepare('DELETE FROM oauth_grants WHERE old_refresh_hash = ?').bind(old).run();   // a used token came back later: a copy is in use somewhere
    return GONE();
  }
  return refuse('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

export async function revokeEndpoint(db: D1Database, raw: string): Promise<Response> {
  const h = await sha256Hex(new URLSearchParams(raw).get('token') || '');
  await db.prepare('DELETE FROM oauth_grants WHERE access_hash = ? OR refresh_hash = ?').bind(h, h).run();
  return json({});
}

export const bearer = (request: Request): string => (request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1].trim() || '';
export const isAppToken = (t: string) => t.startsWith('cja_');
/** The person an access token stands for, or null. */
export async function personOf(db: D1Database, token: string): Promise<Session | null> {
  if (!ACCESS.test(token)) return null;
  const now = nowS();
  const g = await db.prepare(`SELECT id, candidate_id, token_hash, seen_at FROM oauth_grants WHERE access_hash = ? AND access_expires > ? AND ${LIVE_LINK}`).bind(await sha256Hex(token), now).first<any>();
  if (!g) return null;
  if (now - g.seen_at > SEEN_EVERY) { try { await db.prepare('UPDATE oauth_grants SET seen_at = ? WHERE id = ?').bind(now, g.id).run(); } catch { /* next time */ } }
  return { candidate_id: g.candidate_id, token_hash: g.token_hash, session_hash: '' };
}
