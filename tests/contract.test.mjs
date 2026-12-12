/**
 * Tests for the plan contract's tolerance.
 *
 * The model occasionally spells a caption style the way a person writes it.
 * Rejecting a whole plan over a hyphen would hand the creator an error for
 * something with an unambiguous intent — so those spellings are normalised.
 *
 * The rule this file protects: normalisation must be NARROW. It maps a
 * known spelling to a known style. It never guesses, and an unknown value
 * still fails the enum with the allowed values named.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { EditPlanSchema } from '../src/lib/contract.ts';

function planWith(style) {
  return {
    brief_id: 'b1',
    target: { aspect_ratio: '9:16', width: 1080, height: 1920, max_duration_s: 30 },
    hook: { start_s: 0, end_s: 3, reason: 'the opening line' },
    segments: [{ start_s: 0, end_s: 8, action: 'keep' }],
    captions: [{ t_s: 0.5, text: 'Kopi susu gula aren', style }],
    framing: { mode: 'center_crop', safe_zone_pct: 10 },
    watermark: { enabled: false, text: '', position: 'bottom-right' },
    rationale: 'Keeps the product shot.',
  };
}

test('the canonical styles pass through unchanged', () => {
  for (const style of ['bold-top', 'bold-center', 'lower-third']) {
    const parsed = EditPlanSchema.safeParse(planWith(style));
    assert.equal(parsed.success, true, `${style} should be accepted`);
    assert.equal(parsed.data.captions[0].style, style);
  }
});

test('a near-miss spelling is normalised to the canonical style', () => {
  const cases = [
    ['bold_top', 'bold-top'],
    ['BOLD-TOP', 'bold-top'],
    ['bold-center', 'bold-center'],
    ['bold_center', 'bold-center'],
    ['center', 'bold-center'],
    ['centre', 'bold-center'],
    ['lower_third', 'lower-third'],
    ['lower third', 'lower-third'],
    ['bottom', 'lower-third'],
  ];

  for (const [input, expected] of cases) {
    const parsed = EditPlanSchema.safeParse(planWith(input));
    assert.equal(parsed.success, true, `${input} should be accepted`);
    assert.equal(parsed.data.captions[0].style, expected);
  }
});

test('an unknown style is still rejected, and the error names the allowed values', () => {
  const parsed = EditPlanSchema.safeParse(planWith('rainbow-3d'));
  assert.equal(parsed.success, false, 'an unknown style must not be guessed at');
  const message = parsed.error.issues[0].message;
  assert.match(message, /bold-top/);
  assert.match(message, /bold-center/);
  assert.match(message, /lower-third/);
});

test('normalisation does not extend to other fields', () => {
  // A different field with a near-miss value is still a rejection.
  const plan = planWith('bold-top');
  plan.segments[0].action = 'delete-everything';
  assert.equal(EditPlanSchema.safeParse(plan).success, false);
});

test('an unknown key is still a rejection', () => {
  const plan = planWith('bold-top');
  plan.music = 'lofi.mp3';
  assert.equal(EditPlanSchema.safeParse(plan).success, false);
});
