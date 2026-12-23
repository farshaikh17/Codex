// Farhan's focus (22-23 Dec 2026): sales-quota and cold-calling roles are capped; AI automation titles get a small lift. Built-in Farhan rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { farhanFocusAdjust, FARHAN_QUOTA_COLD, FARHAN_AI_AUTOMATION, AVOID_TITLE_CAP, FARHAN_AI_BONUS } from '../worker/discovery.ts';

test('quota and cold-calling wording caps the score at the avoid cap', () => {
  assert.equal(farhanFocusAdjust('Account Manager', 'You will carry a quota of 40k monthly', 80), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('SDR', 'Daily cold calling and cold outreach', 90), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Growth Lead', 'Cold email campaigns to prospects', 85), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Revenue Ops', 'commission-only pay', 75), AVOID_TITLE_CAP);
});

test('a low score stays low under the cap', () => {
  assert.equal(farhanFocusAdjust('Account Manager', 'quota', 30), 30);
});

test('an AI automation title gets the lift, capped at 95 and only for role-matched rows', () => {
  assert.equal(farhanFocusAdjust('AI Automation Engineer', 'Build workflows', 60), 60 + FARHAN_AI_BONUS);
  assert.equal(farhanFocusAdjust('AI Automation Engineer', 'Build workflows', 93), 95);
  assert.equal(farhanFocusAdjust('AI Automation Engineer', 'Build workflows', 60, false), 60);
});

test('ordinary roles are unchanged', () => {
  assert.equal(farhanFocusAdjust('CRM Operations Specialist', 'Own the HubSpot workflows and onboarding', 77), 77);
  assert.equal(FARHAN_AI_AUTOMATION.test('Automation Specialist'), false);
});
