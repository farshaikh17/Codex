// Pure ATS field-matching and safety-check helpers (loaded by content.js and unit-tested in Node).
(function (root) {
  function splitFullName(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first: '', last: '' };
    if (parts.length === 1) return { first: parts[0], last: '' };
    return { first: parts[0], last: parts.slice(1).join(' ') };
  }

  function matchFieldKey(descriptor) {
    const d = String(descriptor || '').toLowerCase();
    if (!d.trim()) return null;
    if (/\bfirst[\s_-]*name\b|given[\s_-]*name/.test(d)) return 'first_name';
    if (/\blast[\s_-]*name\b|family[\s_-]*name|surname/.test(d)) return 'last_name';
    if (/\bfull[\s_-]*name\b|\byour name\b|\bname\b/.test(d) && !/company|employer|school|file/.test(d)) return 'full_name';
    if (/\be-?mail\b/.test(d)) return 'email';
    if (/\bphone\b|\bmobile\b|\btelephone\b|\bwhatsapp\b/.test(d)) return 'phone';
    if (/\blinkedin\b/.test(d)) return 'linkedin_url';
    if (/\bgithub\b|\bportfolio\b|\bwebsite\b|\bpersonal url\b/.test(d)) return 'portfolio_url';
    if (/\bcurrent company\b|\bcurrent employer\b|\borganization\b/.test(d)) return 'current_company';
    if (/\bcity\b|\blocation\b|\baddress\b|\breside\b|\bcountry\b/.test(d) && !/relocat/.test(d)) return 'location';
    if (/\bnotice period\b|\bearliest start\b|\bhow soon\b/.test(d)) return 'notice_period';
    if (/\byears of.*experience\b|\bexperience.*years\b|\btotal experience\b/.test(d)) return 'years_experience';
    if (/\bsalary\b|\bcompensation\b|\bctc\b|\bexpected pay\b/.test(d)) return 'expected_salary';
    if (/\bwork authorization\b|\bauthorized to work\b|\bvisa\b|\bsponsorship\b/.test(d)) return 'work_authorization';
    return null;
  }

  function buildProfileValues(profile) {
    const { first, last } = splitFullName(profile?.full_name || '');
    return {
      full_name: String(profile?.full_name || '').trim(),
      first_name: first,
      last_name: last,
      email: String(profile?.email || '').trim(),
      phone: String(profile?.phone || '').trim(),
      location: String(profile?.location || '').trim(),
      linkedin_url: String(profile?.linkedin_url || '').trim(),
      portfolio_url: String(profile?.portfolio_url || '').trim(),
      current_company: String(profile?.current_company || '').trim(),
      years_experience: String(profile?.years_experience || '').trim(),
      notice_period: String(profile?.notice_period || '').trim(),
      expected_salary: String(profile?.expected_salary || '').trim(),
      work_authorization: String(profile?.work_authorization || '').trim(),
    };
  }

  const api = { splitFullName, matchFieldKey, buildProfileValues };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CJEFieldMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
