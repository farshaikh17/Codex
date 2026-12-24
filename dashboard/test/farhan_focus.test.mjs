// Farhan's focus (22-23 Dec 2026): quota or cold-calling wording and off-lane work are capped; AI automation titles get a small lift, applied last.
// Built-in Farhan rows only (evaluate() and the profile engine both call these).
import test from 'node:test';
import assert from 'node:assert/strict';
import { farhanFocusAdjust, farhanFocusLift, FARHAN_AI_BONUS, AVOID_TITLE_CAP } from '../worker/discovery.ts';

test('quota and cold-calling wording caps the score at the avoid cap', () => {
  assert.equal(farhanFocusAdjust('Account Manager', 'You will carry a quota of 40k monthly', 80), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('SDR', 'Daily cold calling and cold outreach', 90), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Revenue Ops', 'commission-only pay', 75), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Account Manager', 'quota', 30), 30, 'a low score stays low');
});

test('a quota is a cap only when the role carries it, not when a RevOps analyst reports on the sales team', () => {
  const shipbob = 'Own revenue and pipeline analytics across the funnel: pipeline generation and coverage, conversion, bookings, quota attainment, forecasting, and cohort performance.';
  assert.equal(farhanFocusAdjust('Senior Revenue Data Analyst (RevOps)', shipbob, 69), 69, 'ShipBob: analyst reports on quota, does not carry one');
  assert.equal(farhanFocusAdjust('Account Executive', 'You will carry a quota of new business each month.', 70), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Sales Lead', 'Hit your monthly quota with outbound calls.', 70), AVOID_TITLE_CAP);
});

test('cold email on its own is not capped, nor is email automation work', () => {
  assert.equal(farhanFocusAdjust('Growth Lead', 'Cold email campaigns to prospects', 85), 85);
  assert.equal(farhanFocusAdjust('Email Automation Specialist', 'Build email workflows in CRM', 80), 80);
});

test('off-lane work is capped by type; his own lane is kept', () => {
  assert.equal(farhanFocusAdjust('Assistant Manager - Learning Operations', '', 80), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Supply Chain Operations Specialist', '', 66), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Platform Professional Services Senior Consultant - NGSIEM', '', 85), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Identity Automation Engineer', '', 73), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Senior Engineer - Threat Exposure Management', '', 81), AVOID_TITLE_CAP);
  assert.equal(farhanFocusAdjust('Supply Chain Implementation Specialist', '', 80), 80, 'lane words keep it open');
  assert.equal(farhanFocusAdjust('Founding Operations Lead', '', 75), 75);
  assert.equal(farhanFocusAdjust('Technical Operations Lead', '', 75), 75);
  assert.equal(farhanFocusAdjust('Training Operations Manager APJ', '', 80), AVOID_TITLE_CAP, 'stays capped (owner: training operations is off-lane)');
});

test('the AI automation lift applies to role-matched titles, is capped at 95, and never lifts a capped row', () => {
  assert.equal(farhanFocusLift('AI Automation Engineer', 'Build workflows', 60, true), 60 + FARHAN_AI_BONUS);
  assert.equal(farhanFocusLift('AI Automation Engineer', 'Build workflows', 93, true), 95);
  assert.equal(farhanFocusLift('AI Automation Engineer', 'Build workflows', 60, false), 60);
  assert.equal(farhanFocusLift('AI Automation Engineer', 'you will carry a quota', 40, true), 40, 'quota-capped row is not lifted');
  assert.equal(farhanFocusLift('CRM Operations Specialist', 'HubSpot workflows', 77, true), 77);
});
