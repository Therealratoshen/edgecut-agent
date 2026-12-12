/**
 * Negative controls for the deterministic verifier.
 *
 * The house rule this file enforces: **a check that cannot go red is not a
 * check.** Every test below mutates one fact away from the passing state and
 * asserts the verifier catches it. If a mutation does not change the verdict,
 * the test fails — that is the point.
 *
 * There is no LLM here. The verifier is ordinary code, and ordinary code is
 * exactly what a model cannot argue with.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { checkAll, verify, ALL_CHECK_IDS } from '../src/lib/verifier.ts';

/**
 * A set of facts that passes every check.
 *
 * Note `hasForeignWatermark: false`. A foreign platform watermark is a
 * DEFECT and the brand watermark is WANTED — opposite facts, opposite names.
 */
function goodFacts() {
  return {
    width: 1080,
    height: 1920,
    durationSeconds: 15,
    hasForeignWatermark: false,
    hasBrandWatermark: true,
    hasLetterbox: false,
    textOutsideSafeZone: 0,
    hasDisclosure: true,
    targetAspect: '9:16',
  };
}

/** The verdict for one check id. */
function verdictOf(checks, id) {
  const found = checks.find((c) => c.id === id);
  assert.ok(found, `no check with id ${id}`);
  return found.verdict;
}

test('the baseline fact set passes every check', () => {
  const result = verify(goodFacts());
  assert.equal(result.passed, true, `expected pass, got: ${result.headline}`);
  for (const check of result.checks) {
    assert.equal(check.verdict, 'pass', `${check.id} should pass: ${check.measured}`);
    assert.equal(check.unverifiable, false);
  }
});

test('every declared check id is actually implemented', () => {
  const implemented = new Set(checkAll(goodFacts()).map((c) => c.id));
  for (const id of ALL_CHECK_IDS) {
    assert.ok(implemented.has(id), `check id ${id} is declared but never runs`);
  }
  assert.equal(implemented.size, ALL_CHECK_IDS.length, 'a check id is not produced');
});

/* ------------------------------------------------------------------ */
/* One mutant per check. Each must flip the verdict to fail.           */
/* ------------------------------------------------------------------ */

test('MUTANT aspect_ratio: a 16:9 output is rejected', () => {
  const facts = goodFacts();
  facts.width = 1920;
  facts.height = 1080;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'aspect_ratio'), 'fail');
});

test('MUTANT aspect_ratio: a near-miss ratio is still rejected', () => {
  const facts = goodFacts();
  facts.width = 1080;
  facts.height = 1700;
  const result = verify(facts);
  assert.equal(result.passed, false, 'a 1080x1700 frame must not pass as 9:16');
  assert.equal(verdictOf(result.checks, 'aspect_ratio'), 'fail');
});

test('MUTANT safe_zone: text outside the safe area is rejected', () => {
  const facts = goodFacts();
  facts.textOutsideSafeZone = 0.12;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'safe_zone'), 'fail');
});

test('MUTANT brand_watermark: a missing brand watermark is rejected', () => {
  const facts = goodFacts();
  facts.hasBrandWatermark = false;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'brand_watermark'), 'fail');
});

test('MUTANT foreign_watermark: a foreign platform watermark is reported', () => {
  const facts = goodFacts();
  facts.hasForeignWatermark = true;
  const result = verify(facts);

  // It FAILS the check — the fact is a real defect — but it is a WARNING,
  // not a block: the heuristic is not reliable enough to stop a good clip.
  assert.equal(verdictOf(result.checks, 'foreign_watermark'), 'fail');
  assert.equal(result.warnings.length, 1);
  assert.equal(result.blocking.length, 0);
  assert.match(result.headline, /warning/);
});

test('a blocking failure still blocks the clip', () => {
  const facts = goodFacts();
  facts.hasForeignWatermark = true;
  facts.hasBrandWatermark = false;
  const result = verify(facts);
  assert.equal(result.passed, false, 'the brand watermark check is blocking');
  assert.equal(result.blocking.length, 1);
  assert.equal(result.blocking[0].id, 'brand_watermark');
});

test('MUTANT letterbox: black bars are rejected', () => {
  const facts = goodFacts();
  facts.hasLetterbox = true;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'letterbox'), 'fail');
});

test('MUTANT duration: a clip over the platform limit is rejected', () => {
  const facts = goodFacts();
  facts.durationSeconds = 700;
  const result = verify(facts, 'tiktok');
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'duration'), 'fail');
});

test('MUTANT duration: the Instagram limit is lower than TikTok', () => {
  const facts = goodFacts();
  facts.durationSeconds = 200;
  assert.equal(verify(facts, 'tiktok').passed, true, '200s is fine for TikTok');
  assert.equal(verify(facts, 'instagram').passed, false, '200s is over the Reels limit');
});

test('MUTANT disclosure: a clip with no AI disclosure is rejected', () => {
  const facts = goodFacts();
  facts.hasDisclosure = false;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.equal(verdictOf(result.checks, 'disclosure'), 'fail');
});

/* ------------------------------------------------------------------ */
/* The two watermark facts are opposites. Conflating them is a bug.    */
/* ------------------------------------------------------------------ */

test('a brand watermark present and a foreign watermark absent both pass', () => {
  const facts = goodFacts();
  facts.hasBrandWatermark = true;
  facts.hasForeignWatermark = false;
  assert.equal(verify(facts).passed, true);
});

test('the brand watermark and the foreign watermark are separate checks', () => {
  const facts = goodFacts();
  facts.hasBrandWatermark = false;
  const result = verify(facts);
  assert.equal(verdictOf(result.checks, 'brand_watermark'), 'fail');
  assert.equal(verdictOf(result.checks, 'foreign_watermark'), 'pass');
});

/* ------------------------------------------------------------------ */
/* The unknown case. An unmeasured fact is NOT a pass.                 */
/* ------------------------------------------------------------------ */

test('an unmeasured fact is unverifiable and never counts as a pass', () => {
  const facts = goodFacts();
  delete facts.hasDisclosure;
  const result = verify(facts);
  assert.equal(result.passed, false, 'an unmeasured check must block, not pass');
  const check = result.checks.find((c) => c.id === 'disclosure');
  assert.equal(check.verdict, 'fail');
  assert.equal(check.unverifiable, true);
  assert.equal(check.measured, 'not measured');
});

test('every fact left unmeasured blocks the verdict', () => {
  const empty = {};
  const result = verify(empty);
  assert.equal(result.passed, false);
  const unverifiable = result.checks.filter((c) => c.unverifiable);
  assert.equal(unverifiable.length, result.checks.length, 'every check should be unverifiable');
});

test('a null fact is treated as unmeasured, not as false', () => {
  const facts = goodFacts();
  facts.hasForeignWatermark = null;
  const result = verify(facts);
  const check = result.checks.find((c) => c.id === 'foreign_watermark');
  assert.equal(check.unverifiable, true);
});

/**
 * The case that bit us once: a foreign watermark cannot be measured on the
 * device, so it is unverifiable. It must not be reported as a blocking
 * failure, and it must not be reported as a pass either — it is reported as
 * unknown, in a headline that says so.
 */
test('an unmeasurable BLOCKING check blocks and is named, never silently passed', () => {
  const facts = goodFacts();
  delete facts.hasDisclosure;
  const result = verify(facts);

  // It BLOCKS: an unmeasured check is never a pass.
  assert.equal(result.passed, false);
  assert.equal(result.blocking.length, 0, 'it is not reported as a defect');
  assert.equal(result.unverifiable.length, 1);
  assert.equal(result.unverifiable[0].id, 'disclosure');

  // And the headline says WHY, so it is not mistaken for a broken clip.
  assert.match(result.headline, /could not be measured/);
  assert.match(result.headline, /never a pass/);
});

/* ------------------------------------------------------------------ */
/* The headline names the first blocking defect, not a list.           */
/* ------------------------------------------------------------------ */

test('the headline names one defect, not a list of six', () => {
  const facts = goodFacts();
  facts.width = 1920;
  facts.height = 1080;
  facts.hasForeignWatermark = true;
  const result = verify(facts);
  assert.equal(result.passed, false);
  assert.ok(!result.headline.includes('foreign_watermark'), 'the headline should lead with the first defect');
  assert.ok(result.headline.length > 0);
});

test('the reasons list records every check with its measured value', () => {
  const result = verify(goodFacts());
  assert.equal(result.reasons.length, ALL_CHECK_IDS.length);
  for (const reason of result.reasons) {
    assert.match(reason, /: (pass|fail) — /);
  }
});
