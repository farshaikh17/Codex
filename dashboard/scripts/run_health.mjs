// "Did today's daily run actually do its job?" (plan R8: a run must not go green while doing nothing). Reads the run's own report files
// and decides; the workflow's last job turns a "no" into a red run. Counts only; no job text.
//   node scripts/run_health.mjs --work ../work   -> prints the decision, writes healthy=true|false and reasons=... to $GITHUB_OUTPUT
// Unhealthy when any of:
//   - the still-open check had targets but verified 0 of them;
//   - every source of the boards and more-sources steps failed (a missing report means its step ended before any source finished);
//   - nothing was written (no new job, no new row, nothing re-scored) although the dataset was fresh;
//   - the dataset snapshot was stale (over 48 hours; engine/dataset_discovery.py writes dataset_stale.txt), the download failed, or the manifest
//     could not be read. A red health job does not make the guards re-run the day (they count the successful "discover" job).
// A source skipped or stopped for time is a warning line (timeWarnings()), not a failure.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Pure decision. Each input is the parsed report (or null when the file is missing). */
export function decideHealth({ targets = null, liveness = null, sources = null, boards = null, apply = null, dataset = null, stale = false } = {}) {
  const reasons = [];
  const nTargets = Array.isArray(targets) ? targets.length : num(targets?.targets);
  if (nTargets > 0 && num(liveness?.alive) === 0) reasons.push(`still-open check had ${nTargets} targets but verified 0`);
  const ran = [sources, boards].flatMap((r) => (r && typeof r === 'object' ? Object.values(r) : [])).filter((r) => r && typeof r === 'object' && !r.skipped);
  if (!sources && !boards) reasons.push('no source report at all (both source steps ended before any source finished)');
  else if (ran.length && ran.every((r) => r.error)) reasons.push(`every source failed (${ran.length})`);
  const fresh = !!dataset && !stale && !dataset.stale && dataset.dataset !== 'download_failed';
  const written = num(apply?.new_jobs) + num(apply?.rows) + num(apply?.rescored) + num(apply?.rescreened_legacy);
  if (apply && fresh && written === 0) reasons.push('0 rows written although the dataset was fresh');
  if (stale || dataset?.stale) reasons.push('the dataset snapshot is over 48 hours old');
  if (dataset?.dataset === 'download_failed') reasons.push('the dataset download failed (the other sources still ran)');
  else if (dataset && 'snapshot_age_hours' in dataset && dataset.snapshot_age_hours === null) reasons.push('the dataset manifest could not be read (no closures were made)');
  return { healthy: reasons.length === 0, reasons };
}

/** Pure: warnings (never a failure) for the sources a step skipped or stopped for time (QA 3 F2: a source skipped every run is never read). */
export function timeWarnings(...reports) {
  const out = [];
  for (const rep of reports) {
    for (const [name, r] of Object.entries(rep && typeof rep === 'object' ? rep : {})) {
      if (!r || typeof r !== 'object') continue;
      if (r.skipped === 'time budget') out.push(`${name} was skipped for time`);
      else if (r.stopped === 'time cap') out.push(`${name} was stopped at its time cap (${num(r.cap_seconds)} s, read ${num(r.read)})`);
    }
  }
  return out;
}

/** Sources known to give nothing without a setting of the owner's: an empty read is expected, not an outage. */
const OPTIONAL = new Set(['adzuna']);
/** Pure: warnings for a source that failed or read nothing, and for one employer site inside a source that did (QA round 2: Workday was refused on
 *  every run for weeks and Tata Power never gave a posting, while every run was green). */
export function sourceWarnings(...reports) {
  const out = [];
  for (const rep of reports) {
    for (const [name, r] of Object.entries(rep && typeof rep === 'object' ? rep : {})) {
      if (!r || typeof r !== 'object' || r.skipped || OPTIONAL.has(name)) continue;
      if (r.error) out.push(`${name} failed (${String(r.error).replace(/[\r\n]+/g, ' ').slice(0, 120)}), read ${num(r.read)}`);
      else if ('read' in r && num(r.read) === 0 && r.stopped !== 'time cap') out.push(`${name} read nothing`);
      for (const [site, x] of Object.entries(r.sites && typeof r.sites === 'object' ? r.sites : {})) {
        if (x?.error) out.push(`${name}, ${site}: failed (${String(x.error).replace(/[\r\n]+/g, ' ').slice(0, 100)})`);
        else if (num(x?.read) === 0) out.push(`${name}, ${site}: read nothing`);
      }
    }
  }
  return out;
}

const read = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--work');
  const dir = i >= 0 ? args[i + 1] : '../work';
  const d = decideHealth({ targets: read(dir, 'liveness_targets.json'), liveness: read(dir, 'liveness_report.json'), sources: read(dir, 'more_sources_report.json'),
    boards: read(dir, 'boards_report.json'), apply: read(dir, 'apply.report.json'), dataset: read(dir, 'report.json'), stale: fs.existsSync(path.join(dir, 'dataset_stale.txt')) });
  console.log(`Run health: ${d.healthy ? 'ok' : 'FAILED - ' + d.reasons.join('; ')}`);
  for (const r of d.reasons) console.log(`::error title=Daily run health::${r}`);
  const warn = timeWarnings(read(dir, 'more_sources_report.json'), read(dir, 'boards_report.json'));
  for (const w of warn) console.log(`::warning title=Source skipped for time::${w}`);
  const quiet = sourceWarnings(read(dir, 'more_sources_report.json'), read(dir, 'boards_report.json'));
  for (const w of quiet) console.log(`::warning title=Source gave nothing::${w}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `healthy=${d.healthy}\nreasons=${d.reasons.join('; ').replace(/[\r\n]/g, ' ')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Run health:** ${d.healthy ? 'ok' : 'failed - ' + d.reasons.join('; ')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY && warn.length) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Sources short of time:** ${warn.join('; ')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY && quiet.length) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Sources that gave nothing:** ${quiet.join('; ')}\n`);
}
