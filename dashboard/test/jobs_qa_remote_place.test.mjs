// QA 17 Dec (round 2): place and remote readings that put jobs on the lists that the candidates cannot take.
//  - Farhan: a job board's worldwide tag ('Anywhere in the World') won over the posting's own 'Headquarters: Remote, US' line, a 'can only hire in
//    the US, UK and Canada' limit or a time-zone window that leaves India out; office wording ('This position is office-based', 'Work from office',
//    'Hybrid (2 days in office)', '(Hybrid)' in the title) did not override a board's remote flag.
//  - Both: a foreign town that shares an Indian name ('Delhi, Ontario, Canada', 'Madras, Oregon', 'Hyderabad (Sindh)') was read as India.
//  - Sana: foreign cities written with no country (Karachi, Dhaka, Stavanger, 'Aberdeen, Scotland') were not capped like other places abroad.
// No personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, indianPlace, foreignLocation, remoteTaggedElsewhere, timeZoneExcludesIndia, remoteLockedElsewhere, onsiteByText, OFFICE_TITLE } from '../worker/discovery.ts';

const sana = { id: 'sana_ansari', qualification_threshold: 60, total_years_experience: 9.2,
  primary_skills: JSON.stringify(['Reliability', 'Preventive Maintenance', 'Root Cause Analysis', 'Maintenance Planning']),
  target_roles: JSON.stringify(['Maintenance Engineer (Power Plant)']) };
const farhan = { id: 'farhan_shaikh', qualification_threshold: 70, total_years_experience: 9,
  primary_skills: JSON.stringify(['HubSpot', 'Workflow Automation', 'CRM Configuration', 'Zapier', 'API Integrations']),
  target_roles: JSON.stringify(['Implementation Manager']) };
const PLANT = 'Plan preventive maintenance of boilers and turbines at our power plant, lead root cause analysis and maintenance planning. ';
const OPS = 'Own implementation: CRM configuration with HubSpot, workflow automation with Zapier and API integrations through go-live. ';
const evF = (description, o = {}) => evaluate(farhan, { id: 'x', title: o.title || 'Implementation Manager', company: 'Acme', url: 'https://e.com/x',
  location: o.location ?? 'Remote - India', description: OPS + description, remote: o.remote ?? true, source: o.source || 'greenhouse' });
const evS = (location) => evaluate(sana, { id: 'x', title: 'Maintenance Engineer', company: 'Acme Power', url: 'https://e.com/x', location,
  description: PLANT + PLANT, remote: false, source: 'successfactors' });
const WWR = { location: 'Anywhere in the World', source: 'weworkremotely' };

test('Farhan: the posting\'s own remote-country tag wins over a job board\'s worldwide tag', () => {
  for (const d of ['Headquarters: Remote, U.S. Bitwarden is trusted by millions of users worldwide.', 'Headquarters: Remote - Japan About Glean.',
    'Headquarters: United States (Remote) Grafana Labs builds observability.', 'Headquarters: Remote (United Kingdom) Thank you for considering us.',
    'Headquarters: New York, NY; Remote, US (Hub cities) We are a virtual clinic.', 'Headquarters: USA - Remote.', 'Remote United States.']) {
    const e = evF(d, WWR);
    assert.equal(e.eligibility, 'INELIGIBLE', d);
    assert.match(e.reason, /another country/, d);
  }
});

test('Farhan: hiring limits and time-zone windows that leave India out', () => {
  for (const d of ['Remote but must be in Canada.', 'We can only hire in the US, UK and Canada.',
    'We are currently only able to hire in the following countries: US, UK, Canada, Germany.', 'This role is not open to candidates outside the US.',
    'Candidates must be located in UTC-5 to UTC+1 time zones.', 'Must be within ±3 hours of GMT.']) {
    assert.equal(evF(d, WWR).eligibility, 'INELIGIBLE', d);
    assert.equal(evF(d, { location: 'Remote' }).eligibility, 'INELIGIBLE', d);
  }
  assert.equal(timeZoneExcludesIndia('Overlap with UTC+5 to UTC+8 is required.'), null);
  assert.equal(timeZoneExcludesIndia('Overlap of at least 4 hours with CET.'), null);
  assert.equal(timeZoneExcludesIndia('Within 3 hours of GMT; we also hire in India.'), null);
  assert.equal(remoteLockedElsewhere('We can only hire in India and Singapore.'), null);
  assert.equal(remoteLockedElsewhere('You must be in the office zero days a week.'), null);
});

test('Farhan: worldwide and India-remote postings stay eligible', () => {
  for (const d of ['Headquarters: San Francisco, CA We are fully distributed. Work from anywhere in the world.', 'Headquarters: Remote (Worldwide) We hire globally.',
    'Headquarters: Remote, US We hire across India and the US.', 'We partner with remote US-based clients. Work from anywhere in the world.',
    'Work from anywhere in the world. Must be available in IST time zone.']) {
    assert.equal(evF(d, WWR).eligibility, 'ELIGIBLE', d);
  }
  assert.ok(!remoteTaggedElsewhere('Headquarters: Remote - India We are building.'));
  for (const d of ['', 'You do not need to come to the office; this role is fully remote.', "You don't need to work from the office.",
    'Occasional travel to our Pune office once a quarter.', 'Work from office or from home, your choice; fully remote in India.']) {
    assert.equal(evF(d).eligibility, 'ELIGIBLE', d);
  }
});

test('Farhan: office wording overrides a board\'s remote flag', () => {
  for (const d of ['This position is office-based.', 'Work mode: Work from office (5 days).', 'You will be working on-site at our Bengaluru office.',
    'This role is not remote. You will work from our Bengaluru office.', 'Hybrid (2 days in office, Pune).', 'Work mode: WFO.']) {
    assert.ok(onsiteByText(d), d);
    assert.equal(evF(d, { location: 'Bengaluru, Karnataka, India', source: 'lever' }).eligibility, 'INELIGIBLE', d);
  }
  assert.equal(evF('', { title: 'Sr AI Automation Engineer (Hybrid)', location: 'KA, India' }).eligibility, 'INELIGIBLE');
  for (const t of ['Implementation Manager (Hybrid)', 'Project Manager - On-site', 'Analyst | Hybrid']) assert.ok(OFFICE_TITLE.test(t), t);
  for (const t of ['Hybrid Cloud Implementation Manager', 'Onsite Support Automation Lead']) assert.ok(!OFFICE_TITLE.test(t), t);
});

test('Farhan: Remote - EU names the right region', () => {
  const e = evF('', { location: 'Remote - EU' });
  assert.equal(e.eligibility, 'INELIGIBLE');
  assert.equal(e.reason, 'Remote within another country or region only, not from India.');
  assert.equal(evF('', { location: 'Remote - US' }).reason, 'Remote within the United States only.');
});

test('foreign towns with Indian names are not India', () => {
  for (const l of ['Delhi, Ontario, Canada', 'Delhi, LA, US', 'Delhi, Louisiana', 'Madras, Oregon', 'Calcutta, Ohio', 'Hyderabad, Sindh',
    'Hyderabad (Sindh)', 'Lahore, Punjab', 'Bombay Beach, California', 'Kerala, Australia']) {
    assert.ok(!indianPlace(l), l);
    assert.ok(foreignLocation(l), l);
    const e = evS(l);
    assert.notEqual(e.eligibility, 'ELIGIBLE', l);
    assert.ok(e.score <= 45, `${l}: ${e.score}`);
  }
  assert.equal(evF('', { location: 'Delhi, Ontario, Canada' }).eligibility, 'INELIGIBLE');
});

test('Indian places, including names shared with other countries, stay India', () => {
  for (const l of ['Pune, Maharashtra, India', 'New Delhi, Delhi, India', 'Hyderabad, Telangana', 'Chennai', 'Madras', 'Delhi NCR', 'Punjab, India',
    'Ludhiana, Punjab', 'Kochi, Kerala', 'Victoria Mills, Mumbai', 'Surat, Gujarat', 'Bangalore / London', 'Salem, Tamil Nadu', 'Jamnagar',
    'Noida, UP, in', 'Hyderabad, Telangana, IN']) {
    assert.ok(indianPlace(l), l);
    assert.equal(evS(l).eligibility, 'ELIGIBLE', l);
  }
});

test('Sana: foreign cities with no country are capped like other places abroad', () => {
  for (const l of ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Dhaka', 'Chattogram', 'Colombo', 'Kathmandu', 'Kabul', 'Baghdad', 'Erbil',
    'Tashkent', 'Baku', 'Kampala', 'Dar es Salaam', 'Male, Maldives', 'Victoria, Seychelles', 'Aberdeen', 'Aberdeen, Scotland', 'Teesside',
    'Stavanger', 'Esbjerg', 'Antwerp']) {
    assert.ok(foreignLocation(l), l);
    assert.ok(evS(l).score <= 45, `${l}: ${evS(l).score}`);
  }
});
