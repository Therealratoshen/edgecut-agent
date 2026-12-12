/**
 * Negative controls for plan validation.
 *
 * The planner is the only part of this app a model touches. If a bad plan can
 * slip past this gate, the model can put anything on a creator's screen. So
 * every case below is a mutant: something a model could plausibly return,
 * and the gate must reject it.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { validatePlan, checkPlanSemantics, describePlan } from '../src/lib/plan.ts';
import { EditPlanSchema } from '../src/lib/contract.ts';

/** A valid plan, used as the base for every mutation. */
function goodPlan() {
  return {
    brief_id: 'demo-brief-1',
    target: { aspect_ratio: '9:16', width: 1080, height: 1920, max_duration_s: 30 },
    hook: { start_s: 0, end_s: 3, reason: 'The opening line states the offer outright.' },
    segments: [
      { start_s: 0, end_s: 8, action: 'keep' },
      { start_s: 8, end_s: 12, action: 'cut' },
    ],
    captions: [{ t_s: 0.5, text: 'Kopi susu gula aren', style: 'bold-top' }],
    framing: { mode: 'center_crop', safe_zone_pct: 10 },
    watermark: { enabled: true, text: 'Brand Kita', position: 'bottom-right' },
    rationale: 'Keeps the product shot, removes the dead middle, opens on the offer.',
  };
}

test('a well-formed plan is accepted', () => {
  const result = validatePlan(goodPlan());
  assert.equal(result.ok, true);
  assert.equal(result.plan.target.width, 1080);
});

test('a plan delivered as a JSON string is accepted', () => {
  const result = validatePlan(JSON.stringify(goodPlan()));
  assert.equal(result.ok, true);
});

test('a plan wrapped in a markdown fence is accepted', () => {
  const result = validatePlan('```json\n' + JSON.stringify(goodPlan()) + '\n```');
  assert.equal(result.ok, true);
});

test('the plan schema itself rejects an unknown key', () => {
  const plan = goodPlan();
  plan.music = 'lofi-beat.mp3';
  const result = validatePlan(plan);
  assert.equal(result.ok, false, 'an unexpected key must be a rejection, not a silent ignore');
});

/* ------------------------------------------------------------------ */
/* Mutants — each one a thing a model might plausibly emit.            */
/* ------------------------------------------------------------------ */

test('MUTANT: invalid JSON is rejected, not thrown', () => {
  const result = validatePlan('{ this is not json');
  assert.equal(result.ok, false);
  assert.equal(result.path, '$');
  assert.ok(result.raw.length > 0, 'the raw response must be kept for display');
});

test('MUTANT: a missing required field is rejected', () => {
  const plan = goodPlan();
  delete plan.hook;
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
  assert.match(result.path, /hook/);
});

test('MUTANT: a wrong type is rejected', () => {
  const plan = goodPlan();
  plan.hook = { start_s: 'zero', end_s: 3, reason: 'x' };
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
});

test('MUTANT: a wrong target resolution is rejected', () => {
  const plan = goodPlan();
  plan.target = { aspect_ratio: '9:16', width: 720, height: 1280, max_duration_s: 30 };
  const result = validatePlan(plan);
  assert.equal(result.ok, false, 'the target frame is fixed at 1080x1920');
});

test('MUTANT: an invalid action value is rejected', () => {
  const plan = goodPlan();
  plan.segments[0].action = 'delete-everything';
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
});

test('MUTANT: an invalid caption style is rejected', () => {
  const plan = goodPlan();
  plan.captions[0].style = 'rainbow-3d';
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
});

test('MUTANT: a negative timestamp is rejected', () => {
  const plan = goodPlan();
  plan.captions[0].t_s = -5;
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
});

test('MUTANT: an empty segments array is rejected', () => {
  const plan = goodPlan();
  plan.segments = [];
  const result = validatePlan(plan);
  assert.equal(result.ok, false);
});

/* ------------------------------------------------------------------ */
/* Semantic checks — a valid shape can still be a nonsense plan.      */
/* ------------------------------------------------------------------ */

test('a hook that ends before it starts is a semantic problem', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  plan.hook = { start_s: 5, end_s: 2, reason: 'backwards' };
  const problems = checkPlanSemantics(plan, 20);
  assert.ok(problems.some((p) => p.includes('hook')));
});

test('a segment past the end of the source clip is a semantic problem', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  plan.segments[0].end_s = 900;
  const problems = checkPlanSemantics(plan, 20);
  assert.ok(problems.some((p) => p.includes('segments.0')));
});

test('a plan that keeps nothing is a semantic problem', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  plan.segments = [{ start_s: 0, end_s: 5, action: 'cut' }];
  const problems = checkPlanSemantics(plan, 20);
  assert.ok(problems.some((p) => p.includes('kept')));
});

test('an enabled watermark with empty text is a semantic problem', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  plan.watermark = { enabled: true, text: '   ', position: 'bottom-right' };
  const problems = checkPlanSemantics(plan, 20);
  assert.ok(problems.some((p) => p.includes('watermark')));
});

test('a well-formed plan produces no semantic problems', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  assert.deepEqual(checkPlanSemantics(plan, 20), []);
});

test('describePlan summarises the plan for the UI', () => {
  const plan = EditPlanSchema.parse(goodPlan());
  const summary = describePlan(plan);
  assert.match(summary, /hook/);
  assert.match(summary, /kept/);
});
