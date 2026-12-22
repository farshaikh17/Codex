import type { Job } from './types';

export function postingUrl(job: Pick<Job, 'original_posting_url' | 'source_url'>): string | null {
  for (const [value, allowHttp] of [[job.original_posting_url, false], [job.source_url, true]] as const) {
    if (!value || !/^https?:\/\//i.test(value)) continue;
    try {
      const url = new URL(value);
      if (!url.username && !url.password && (url.protocol === 'https:' || allowHttp)) return value;
    } catch { /* Try the source when the preferred posting address is incomplete. */ }
  }
  return null;
}

export function indiaRemotePayText(job: Pick<Job, 'salary_currency' | 'salary_min' | 'salary_max' | 'salary_period' | 'salary_raw_text'>): string {
  const { salary_min: min, salary_max: max, salary_currency, salary_period } = job;
  const format = (amount: number) => amount.toLocaleString(salary_currency === 'INR' ? 'en-IN' : 'en-US');
  if (min != null || max != null) {
    let range: string;
    if (min != null && max != null) range = min === max ? format(min) : `${format(min)} – ${format(max)}`;
    else if (min != null) range = `from ${format(min)}`;
    else range = `up to ${format(max!)}`;
    return [salary_currency, range, salary_period].filter(Boolean).join(' ');
  }
  const raw = job.salary_raw_text?.trim();
  if (raw?.startsWith('{')) {
    try {
      const metadata = JSON.parse(raw);
      if (Array.isArray(metadata?.tiers)) {
        const regions: string[] = [];
        for (const tier of metadata.tiers) {
          if (typeof tier?.title === 'string' && typeof tier?.summary === 'string' && tier.summary.trim()) {
            regions.push([tier.title.trim(), tier.summary.trim()].filter(Boolean).join(': '));
          }
        }
        if (regions.length) return regions.join(' · ');
      }
      const summary = metadata?.summary;
      if (typeof summary === 'string' && summary.trim()) return summary.trim();
    } catch { /* A source may supply incomplete compensation metadata. */ }
    return 'Salary published';
  }
  return raw || 'Salary published';
}

export function jobPayText(job: Job): string | null {
  if (!job.salary_published) return null;
  // Keep employer wording such as bonuses and equity when numeric bounds also exist.
  const raw = job.salary_raw_text?.trim();
  if (raw && !raw.startsWith('{')) return raw;
  return indiaRemotePayText(job);
}

// Small deterministic helpers for the job inspection panel. No network, no AI, nothing stored.

/** Links that open ready-made people searches for an employer. The candidate contacts people themselves; nothing is sent from here. */
export function peopleSearchLinks(company: string): { label: string; hint: string; url: string }[] {
  const c = String(company || '').replace(/\s+/g, ' ').trim();
  if (!c) return [];
  const li = (kw: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(kw)}`;
  return [
    { label: 'Recruiters', hint: 'recruiters and talent acquisition', url: li(`${c} recruiter`) },
    { label: 'Hiring managers', hint: 'heads and managers in the team', url: li(`${c} head of OR manager OR director`) },
    { label: 'Company on LinkedIn', hint: 'the employer page and its jobs', url: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(c)}` },
  ];
}

// Skills worth naming for the two kinds of search this engine runs (operations / CRM / automation work, and plant maintenance / reliability / energy work).
// A posting that asks for one of these and the candidate's profile does not list it is shown as a gap to think about, not as a verdict.
export const SKILL_VOCABULARY: string[] = [
  // operations, CRM, automation, implementation
  'salesforce', 'hubspot', 'zoho', 'gohighlevel', 'zapier', 'make.com', 'n8n', 'workato', 'sql', 'python', 'javascript', 'rest api', 'webhooks', 'api integration',
  'workflow automation', 'crm', 'revops', 'revenue operations', 'sales operations', 'onboarding', 'implementation', 'project management', 'stakeholder management',
  'process improvement', 'data migration', 'etl', 'reporting', 'dashboards', 'power bi', 'tableau', 'excel', 'google sheets', 'jira', 'confluence', 'airtable', 'notion',
  'customer success', 'technical documentation', 'sop', 'lean', 'six sigma', 'agile', 'scrum', 'ai automation', 'llm', 'prompt engineering', 'low-code', 'no-code',
  // plant, maintenance, reliability, energy
  'predictive maintenance', 'preventive maintenance', 'condition monitoring', 'vibration analysis', 'thermography', 'root cause analysis', 'rca', 'fmea', 'rcm',
  'cmms', 'sap pm', 'maximo', 'plc', 'scada', 'dcs', 'hvac', 'boiler', 'turbine', 'gas turbine', 'steam turbine', 'generator', 'transformer', 'switchgear', 'hvdc',
  'pumps', 'compressors', 'rotating equipment', 'heat exchanger', 'combined cycle', 'power plant', 'commissioning', 'shutdown', 'turnaround', 'outage', 'energy audit',
  'energy efficiency', 'iso 50001', 'iso 55000', 'iso 9001', 'osha', 'nebosh', 'hse', 'permit to work', 'loto', 'p&id', 'autocad', 'solar', 'wind', 'bess', 'hydrogen',
  'decarbonisation', 'decarbonization', 'sustainability', 'net zero',
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (text: string, term: string) => new RegExp(`(^|[^a-z0-9])${esc(term)}([^a-z0-9]|$)`, 'i').test(text);

/** Which of the vocabulary's skills a posting names, split by whether the candidate's profile lists them. */
export function skillGaps(description: string, profileSkills: string[] | null | undefined, vocabulary: string[] = SKILL_VOCABULARY): { asked: string[]; have: string[]; missing: string[] } {
  const text = String(description || '').toLowerCase();
  if (!text.trim()) return { asked: [], have: [], missing: [] };
  const mine = (profileSkills || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean);
  const asked = vocabulary.filter((t) => has(text, t));
  const listed = (t: string) => mine.some((s) => s === t || has(s, t) || has(t, s));
  return { asked, have: asked.filter(listed), missing: asked.filter((t) => !listed(t)) };
}

/** Today's calendar date on the viewer's own clock, as YYYY-MM-DD (not the UTC date, which is still yesterday for part of an Indian morning). */
export function localDay(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** How a follow-up date (YYYY-MM-DD) stands against today (both plain calendar dates, YYYY-MM-DD). */
export function followUpState(date: string | null | undefined, today: string): { key: 'none' | 'overdue' | 'today' | 'soon' | 'later'; label: string; days: number } {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return { key: 'none', label: '', days: 0 };
  const days = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  if (days < 0) return { key: 'overdue', label: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, days };
  if (days === 0) return { key: 'today', label: 'Follow up today', days };
  if (days <= 3) return { key: 'soon', label: `In ${days} day${days === 1 ? '' : 's'}`, days };
  return { key: 'later', label: `In ${days} days`, days };
}

// The daily run's shortlist step (scripts/dataset_apply.mjs) starts the reason of each row it promoted with this mark. A person's
// decision never carries it on its own (an override always shows as an override), so the mark says who put a job on Ready / Stretch.
export const AUTO_MARK = 'Shortlisted automatically. ';
export const isAutoShortlisted = (reason?: string | null) => String(reason || '').startsWith(AUTO_MARK);
export const withoutAutoMark = (reason?: string | null) => (isAutoShortlisted(reason) ? String(reason).slice(AUTO_MARK.length) : String(reason || ''));

/** "Updated <date, time>" for the page header, from the last daily run that did its work (ISO time, or null when none is recorded).
 *  stale = over 26 hours old (or none recorded): the page shows "Not updated today" in amber. undefined = the server does not report it yet. */
export const STALE_HOURS = 26;
export function updatedNote(lastRunAt: string | null | undefined, now: Date = new Date()): { label: string; stale: boolean; title: string } | null {
  if (lastRunAt === undefined) return null;
  const t = lastRunAt ? Date.parse(lastRunAt) : NaN;
  if (!Number.isFinite(t)) return { label: 'Not updated today', stale: true, title: 'No daily update is recorded yet.' };
  const when = new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const stale = (now.getTime() - t) / 3600000 > STALE_HOURS;
  return { label: stale ? 'Not updated today' : `Updated ${when}`, stale, title: `Last daily update: ${when}` };
}

/** Deterministic, human-reviewed talking points for applying to a role. */
export function buildApplicationBrief(job: Pick<Job, 'title' | 'role_family' | 'location_restrictions'>, company: string, matched: string[], missing: string[]): string {
  const lines = [
    `Application prep: ${job.title} at ${company || 'this company'}`,
    job.role_family ? `Focus area: ${job.role_family}` : '',
    matched.length ? `Matched skills to highlight: ${matched.slice(0, 6).join(', ')}` : 'Highlight relevant hands-on operational or engineering experience.',
    missing.length ? `Topics to prepare if asked: ${missing.slice(0, 4).join(', ')}` : 'All named vocabulary skills are already on your profile.',
  ].filter(Boolean);
  return lines.join('\n');
}

/** Short, ready-to-edit outreach note for recruiters or hiring managers on LinkedIn. */
export function buildOutreachNote(job: Pick<Job, 'title'>, company: string, matched: string[]): string {
  const skills = matched.length ? ` with hands-on experience in ${matched.slice(0, 3).join(', ')}` : '';
  const where = company ? ` at ${company}` : '';
  return `Hi — I just applied for the ${job.title} role${where}${skills}. Would appreciate a quick look at my profile or connecting if you're hiring for the team!`;
}

/** What to say when a read failed: only an offline device is told to check its connection. */
export function loadFailed(what: string, online: boolean = typeof navigator === 'undefined' || navigator.onLine !== false): string {
  return online ? `Something went wrong on our side, so ${what} did not load. Nothing of yours is lost; try again in a minute.` : `No connection, so ${what} did not load. Check the internet and try again.`;
}
