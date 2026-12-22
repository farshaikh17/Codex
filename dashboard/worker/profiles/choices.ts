// What a person says they are looking for, in the plain choices of the "What are you looking for?" form, and the profile config (schema.ts) it becomes.
// Pure: no database. The same validation as scripts/profile_config.mjs, so both the scorer and the daily discovery read exactly this config.
import { parseProfileConfig, mergedConfig, type ProfileConfig, type Level } from './schema.ts';
import { FAMILY_CATALOG } from './families.ts';
import { COUNTRY_NAMES } from './countries.ts';

export const LEVEL_CHOICES: Record<string, { label: string; min: Level; max: Level }> = {
  starting: { label: 'Starting out', min: 'entry', max: 'mid' },
  experienced: { label: 'Experienced', min: 'junior', max: 'senior' },
  senior: { label: 'Senior or specialist', min: 'mid', max: 'lead' },
  leading: { label: 'Leading a team', min: 'senior', max: 'director' },
};
export const WORK_CHOICES: Record<string, string> = { remote: 'Remote only', both: 'Remote or near me', local: 'On-site or hybrid near me' };
export type Choices = { families: string[]; titles: string[]; avoid: string[]; skills: string[]; years: number; level: string; home: string; work: string;
  other_countries: string[]; abroad: boolean; languages: string[]; part_time: boolean };

const list = (v: any, max: number) => [...new Map((Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]/) : []).map((x: any) => String(x ?? '').trim().replace(/\s+/g, ' ').slice(0, 60))
  .filter((x: string) => x.length >= 2).map((x: string) => [x.toLowerCase(), x])).values()].slice(0, max) as string[];
/** Validates the form; the error is a sentence for the person. */
export function parseChoices(b: any): { ok: true; value: Choices } | { ok: false; error: string } {
  if (!b || typeof b !== 'object') return { ok: false, error: 'Fill in the form first.' };
  const families = list(b.families, 5), titles = list(b.titles, 15), years = Number(b.years);
  if (!families.every((f) => FAMILY_CATALOG[f])) return { ok: false, error: 'Choose the kinds of work from the list.' };
  if (!families.length && !titles.length) return { ok: false, error: 'Choose at least one kind of work, or type a job title.' };
  if (!(years >= 0 && years <= 50)) return { ok: false, error: 'Years of experience must be 0 to 50.' };
  if (!LEVEL_CHOICES[b.level]) return { ok: false, error: 'Choose your level.' };
  const home = String(b.home || ''), other = list(b.other_countries, 5).filter((c) => c !== home);
  if (!COUNTRY_NAMES[home] || !other.every((c) => COUNTRY_NAMES[c])) return { ok: false, error: 'Choose your country from the list.' };
  if (!WORK_CHOICES[b.work]) return { ok: false, error: 'Choose where you want to work.' };
  return { ok: true, value: { families, titles, avoid: list(b.avoid, 20), skills: list(b.skills, 30), years: Math.round(years), level: b.level, home, work: b.work,
    other_countries: b.work === 'remote' ? [] : other, abroad: b.work !== 'remote' && b.abroad === true, languages: list(b.languages, 6), part_time: b.part_time === true } };
}
export function choicesConfig(c: Choices): { ok: true; config: ProfileConfig } | { ok: false; error: string } {
  const place: any[] = [];
  if (c.work !== 'local') place.push({ policy: 'remote_from_country', country: c.home, remote_only: c.work === 'remote', worldwide_ok: true });
  if (c.work !== 'remote') place.push({ policy: 'onsite_in', countries: [c.home, ...c.other_countries] });
  if (c.abroad) place.push({ policy: 'abroad_with_visa' });
  const lv = LEVEL_CHOICES[c.level];
  const r = parseProfileConfig({ schema: 1, engine: 'profile', field: { packs: ['keyword'], role_families: c.families, title: { must: c.titles, avoid: c.avoid }, skills: { positive: c.skills }, target_roles: c.titles },
    level: { years: c.years, min: lv.min, max: lv.max }, place, employment_types: ['FULL_TIME', 'CONTRACT', ...(c.part_time ? ['PART_TIME', 'FREELANCE'] : [])],
    language: { spoken: c.languages.length ? c.languages : ['English'] }, thresholds: { qualify: 60 },
    // each kind of work adds its first search words in turn, so the daily search covers all of them
    discovery: { search_terms: [...new Set([...c.titles.slice(0, 5), ...[0, 1, 2].flatMap((i) => c.families.map((f) => FAMILY_CATALOG[f].search[i]).filter(Boolean))])].slice(0, 12), countries: [c.home, ...c.other_countries] } });
  if (!r.ok) return { ok: false, error: r.errors[0] };
  const again = parseProfileConfig({ ...mergedConfig(r.config), resolved: true });
  return again.ok ? { ok: true, config: again.config } : { ok: false, error: again.errors[0] };
}
/** The title words the search matches on (the same rule as engine/profile_plan.py). */
export const matchWords = (c: Choices) => [...new Set([...c.families.flatMap((f) => FAMILY_CATALOG[f].title), ...c.titles])];
export const formOptions = () => ({ families: Object.values(FAMILY_CATALOG).map((f) => ({ key: f.key, label: f.label, examples: f.title.slice(0, 3) })).sort((a, b) => a.label.localeCompare(b.label)),
  countries: Object.entries(COUNTRY_NAMES).map(([code, c]) => ({ code, name: c.name.replace(/^the /, '') })).sort((a, b) => a.name.localeCompare(b.name)),
  levels: Object.entries(LEVEL_CHOICES).map(([key, l]) => ({ key, label: l.label })), work: Object.entries(WORK_CHOICES).map(([key, label]) => ({ key, label })) });
