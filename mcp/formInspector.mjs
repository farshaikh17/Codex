import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { matchFieldKey } = require('../extension/fieldMatcher.js');

export function detectAtsProvider(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host.includes('greenhouse.io')) return 'greenhouse';
    if (host.includes('lever.co')) return 'lever';
    if (host.includes('ashbyhq.com')) return 'ashby';
    if (host.includes('myworkdayjobs.com') || host.includes('workday.com')) return 'workday';
    if (host.includes('zoho.')) return 'zoho';
    return 'generic';
  } catch {
    return 'generic';
  }
}

export function parseGreenhouseUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.toLowerCase().includes('greenhouse.io')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const jobsIdx = parts.indexOf('jobs');
    if (jobsIdx >= 1 && parts[jobsIdx + 1]) {
      return { board: parts[jobsIdx - 1], jobId: parts[jobsIdx + 1].replace(/\D.*$/, '') || parts[jobsIdx + 1] };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseLeverUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.toLowerCase().includes('lever.co')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return { company: parts[0], postingId: parts[1] };
    }
    return null;
  } catch {
    return null;
  }
}

function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseHtmlFormFields(html) {
  const source = String(html || '');
  const hasCaptcha =
    /g-recaptcha|h-captcha|cf-turnstile|challenges\.cloudflare\.com|recaptcha\/api/i.test(source);

  const labelByFor = new Map();
  const labelRe = /<label\b[^>]*for=["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi;
  let m;
  while ((m = labelRe.exec(source))) {
    labelByFor.set(m[1], stripTags(m[2]));
  }

  const standardFields = [];
  const customQuestions = [];
  const seen = new Set();

  const controlRe = /<(input|select|textarea)\b([^>]*)>/gi;
  while ((m = controlRe.exec(source))) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const type = (typeMatch ? typeMatch[1] : tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;

    const id = (attrs.match(/\bid=["']([^"']+)["']/i) || [])[1] || '';
    const name = (attrs.match(/\bname=["']([^"']+)["']/i) || [])[1] || '';
    const placeholder = (attrs.match(/\bplaceholder=["']([^"']+)["']/i) || [])[1] || '';
    const ariaLabel = (attrs.match(/\baria-label=["']([^"']+)["']/i) || [])[1] || '';
    const required = /\brequired\b/i.test(attrs) || /aria-required=["']true["']/i.test(attrs);
    const label = (id && labelByFor.get(id)) || ariaLabel || placeholder || name || id || type;

    const dedupeKey = `${tag}:${id}:${name}:${label}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    if (type === 'file') {
      standardFields.push({ key: 'resume_pdf', label, type: 'file', required });
      continue;
    }

    const matchedKey = matchFieldKey(`${label} ${name} ${id} ${placeholder}`);
    if (matchedKey) {
      standardFields.push({ key: matchedKey, label, type, required });
    } else {
      customQuestions.push({ label, name: name || id || null, type, required });
    }
  }

  return { hasCaptcha, standardFields, customQuestions };
}

export async function inspectApplicationForm(postingUrl, fetchImpl = fetch) {
  const provider = detectAtsProvider(postingUrl);

  if (provider === 'greenhouse') {
    const gh = parseGreenhouseUrl(postingUrl);
    if (gh) {
      const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(gh.board)}/jobs/${encodeURIComponent(gh.jobId)}?questions=true`;
      try {
        const res = await fetchImpl(apiUrl, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          const standardFields = [];
          const customQuestions = [];
          for (const q of data.questions || []) {
            const label = String(q.label || '').trim();
            const required = Boolean(q.required);
            const firstField = Array.isArray(q.fields) && q.fields[0] ? q.fields[0] : {};
            const type = String(firstField.type || 'input_text');
            if (type === 'input_file') {
              standardFields.push({ key: 'resume_pdf', label, type: 'file', required });
              continue;
            }
            const matchedKey = matchFieldKey(`${label} ${firstField.name || ''}`);
            if (matchedKey) {
              standardFields.push({ key: matchedKey, label, type, required });
            } else {
              customQuestions.push({
                label,
                name: firstField.name || null,
                type,
                required,
                options: Array.isArray(firstField.values) ? firstField.values.map((v) => v.label || v.value) : undefined,
              });
            }
          }
          return {
            provider: 'greenhouse',
            posting_url: postingUrl,
            title: data.title || null,
            has_captcha: false,
            standard_fields: standardFields,
            custom_questions: customQuestions,
            required_count: [...standardFields, ...customQuestions].filter((f) => f.required).length,
          };
        }
      } catch {
        // Fall through to HTML inspection
      }
    }
  }

  if (provider === 'lever') {
    const lv = parseLeverUrl(postingUrl);
    if (lv) {
      const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(lv.company)}/${encodeURIComponent(lv.postingId)}?mode=json`;
      try {
        const res = await fetchImpl(apiUrl, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          const standardFields = [
            { key: 'resume_pdf', label: 'Resume / CV', type: 'file', required: true },
            { key: 'full_name', label: 'Full name', type: 'text', required: true },
            { key: 'email', label: 'Email', type: 'email', required: true },
            { key: 'phone', label: 'Phone', type: 'tel', required: false },
            { key: 'current_company', label: 'Current company', type: 'text', required: false },
            { key: 'linkedin_url', label: 'LinkedIn URL', type: 'url', required: false },
            { key: 'portfolio_url', label: 'Portfolio / GitHub URL', type: 'url', required: false },
          ];
          return {
            provider: 'lever',
            posting_url: postingUrl,
            title: data.text || null,
            has_captcha: false,
            standard_fields: standardFields,
            custom_questions: [],
            required_count: standardFields.filter((f) => f.required).length,
          };
        }
      } catch {
        // Fall through to HTML inspection
      }
    }
  }

  const res = await fetchImpl(postingUrl, { headers: { Accept: 'text/html,application/xhtml+xml' } });
  if (!res.ok) {
    return {
      provider,
      posting_url: postingUrl,
      error: `Failed to load posting page (HTTP ${res.status})`,
      has_captcha: false,
      standard_fields: [],
      custom_questions: [],
      required_count: 0,
    };
  }
  const html = await res.text();
  const parsed = parseHtmlFormFields(html);
  return {
    provider,
    posting_url: postingUrl,
    has_captcha: parsed.hasCaptcha,
    standard_fields: parsed.standardFields,
    custom_questions: parsed.customQuestions,
    required_count: [...parsed.standardFields, ...parsed.customQuestions].filter((f) => f.required).length,
  };
}
