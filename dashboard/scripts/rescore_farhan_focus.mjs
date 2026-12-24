// Farhan only (owner, 22-23 Dec 2026): applies the focus rule of farhanFocusAdjust() (worker/discovery.ts) to his SAVED scores: a sales-quota or
// cold-calling title or description is capped at the avoid cap; an AI automation title gets a small lift. Sana's rows are never selected.
// Rows already tagged "farhan_focus_v1" are skipped, so re-running is harmless. It changes only overall_score and that tag.
// It reads a JSON export of Farhan's saved rows and writes SQL. It writes nothing to any database itself.
//   node --import ./test/register.mjs scripts/rescore_farhan_focus.mjs --rows farhan_rows.json [--out farhan_focus.sql]
// The export query: SELECT s.job_id, s.overall_score, s.score_breakdown, jb.title, jb.description FROM candidate_job_scores s
//   JOIN jobs jb ON jb.id = s.job_id WHERE s.candidate_id = 'farhan_shaikh'
import fs from 'node:fs';
import { farhanFocusAdjust, farhanFocusLift, FARHAN_ROLE } from '../worker/discovery.ts';

const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
export const TAG = 'farhan_focus_v1';
/** Pure: exported rows in, planned SQL and counts out. Only Farhan's rows; a row whose new score equals its stored one is left alone. */
export function planFocus(rows) {
  const counts = { examined: 0, already_tagged: 0, unchanged: 0, capped_quota: 0, lifted_ai: 0 };
  const statements = [];
  for (const r of rows) {
    counts.examined++;
    let bd = null; try { bd = JSON.parse(r.score_breakdown); } catch { /* not JSON: tagged below only if it is */ }
    if (bd && bd[TAG]) { counts.already_tagged++; continue; }
    const stored = Number(r.overall_score);
    // Only role-matched rows get the lift, as in evaluate() (farhanBuiltIn); the cap applies to any row.
    const next = farhanFocusLift(r.title, r.description, farhanFocusAdjust(r.title, r.description, stored), FARHAN_ROLE.test(r.title || ''));
    if (next === stored) { counts.unchanged++; continue; }
    if (next < stored) counts.capped_quota++; else counts.lifted_ai++;
    statements.push(`UPDATE candidate_job_scores SET overall_score = ${next}, score_breakdown = CASE WHEN json_valid(score_breakdown) THEN json_set(score_breakdown, '$.${TAG}', 'applied') ELSE score_breakdown END WHERE candidate_id = 'farhan_shaikh' AND job_id = ${q(r.job_id)};`);
  }
  return { statements, counts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const rows = JSON.parse(fs.readFileSync(opt('--rows'), 'utf8'));
  const plan = planFocus(rows);
  console.log(JSON.stringify(plan.counts, null, 1));
  if (opt('--out')) fs.writeFileSync(opt('--out'), ['BEGIN;', ...plan.statements, 'COMMIT;'].join('\n') + '\n');
}
