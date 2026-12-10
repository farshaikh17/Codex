import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { splitFullName, matchFieldKey, buildProfileValues } = require('../../extension/fieldMatcher.js');

test('splitFullName splits first and last name cleanly', () => {
  assert.deepEqual(splitFullName('Farhan Shaikh'), { first: 'Farhan', last: 'Shaikh' });
  assert.deepEqual(splitFullName('Sana'), { first: 'Sana', last: '' });
  assert.deepEqual(splitFullName('A B C'), { first: 'A', last: 'B C' });
  assert.deepEqual(splitFullName(''), { first: '', last: '' });
});

test('matchFieldKey maps standard ATS form descriptors accurately', () => {
  assert.equal(matchFieldKey('First Name *'), 'first_name');
  assert.equal(matchFieldKey('Last Name *'), 'last_name');
  assert.equal(matchFieldKey('Full Name name'), 'full_name');
  assert.equal(matchFieldKey('Email Address email'), 'email');
  assert.equal(matchFieldKey('Phone tel'), 'phone');
  assert.equal(matchFieldKey('LinkedIn Profile'), 'linkedin_url');
  assert.equal(matchFieldKey('GitHub / Portfolio Website'), 'portfolio_url');
  assert.equal(matchFieldKey('Current Company'), 'current_company');
  assert.equal(matchFieldKey('City / Location'), 'location');
  assert.equal(matchFieldKey('Notice Period (days)'), 'notice_period');
  assert.equal(matchFieldKey('Years of Experience'), 'years_experience');
  assert.equal(matchFieldKey('Expected CTC / Salary'), 'expected_salary');
  assert.equal(matchFieldKey('Work Authorization'), 'work_authorization');
});

test('matchFieldKey avoids false positives on company name and relocation questions', () => {
  assert.equal(matchFieldKey('Company Name'), null);
  assert.equal(matchFieldKey('Are you willing to relocate?'), null);
});

test('buildProfileValues produces normalized map including split names', () => {
  const values = buildProfileValues({
    full_name: 'Farhan Shaikh',
    email: 'farhan@example.com',
    linkedin_url: 'https://linkedin.com/in/example',
  });
  assert.equal(values.first_name, 'Farhan');
  assert.equal(values.last_name, 'Shaikh');
  assert.equal(values.full_name, 'Farhan Shaikh');
  assert.equal(values.email, 'farhan@example.com');
  assert.equal(values.linkedin_url, 'https://linkedin.com/in/example');
});
