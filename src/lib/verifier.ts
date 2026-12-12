/**
 * The deterministic verifier.
 *
 * No model is involved. Every check is a measurement against a stated rule,
 * so a verdict cannot be talked round by a model — the same property that
 * makes the "no agent says done" entries in this hackathon credible, applied
 * to the one thing that actually ships: the clip.
 *
 * The rule that shapes this file: **a check that cannot fail is not a check.**
 * Every check below can be made to go red, and `tests/verifier.test.mjs`
 * proves each one does.
 */

import {
  CHECK_IDS,
  DISCLOSURE_BURN_IN,
  TARGET_ASPECT,
  TARGET_HEIGHT,
  TARGET_WIDTH,
  type CheckId,
  type MediaFacts,
} from './contract.ts';

export interface CheckResult {
  id: CheckId;
  /** pass = measured and acceptable. fail = measured and unacceptable. */
  verdict: 'pass' | 'fail';
  /** What was measured, in the units the source used. */
  measured: string;
  /** What the rule requires. */
  expected: string;
  /** Why this matters, in one line. */
  explain: string;
  /** What to change to make it pass. */
  rewriteHint: string;
  /**
   * True when the check could not run because the fact was never measured.
   * This is deliberately NOT a pass. An unmeasured check is unknown.
   */
  unverifiable: boolean;
}

/** The longest clip Instagram Reels accepts. */
export const REELS_MAX_SECONDS = 180;
/** The longest clip TikTok accepts. */
export const TIKTOK_MAX_SECONDS = 600;

/** How close to 9:16 counts as 9:16, as a ratio tolerance. */
const ASPECT_TOLERANCE = 0.02;

export function checkAspect(facts: MediaFacts): CheckResult[] {
  const expected = `${TARGET_ASPECT} (${TARGET_WIDTH}x${TARGET_HEIGHT})`;
  const base = {
    id: 'aspect_ratio' as const,
    expected,
    explain:
      'Vertical content that does not match the frame it is published into is not prioritised by the recommendation system.',
    rewriteHint: 'Export at 9:16 (1080x1920) so the video fills the whole frame.',
  };

  if (facts.width == null || facts.height == null) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: 'not measured',
        unverifiable: true,
      },
    ];
  }

  const { width, height } = facts;
  if (width <= 0 || height <= 0) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: `${width}x${height}`,
        unverifiable: false,
      },
    ];
  }

  const ratio = width / height;
  const targetRatio = TARGET_WIDTH / TARGET_HEIGHT;
  const drift = Math.abs(ratio - targetRatio) / targetRatio;

  if (drift > ASPECT_TOLERANCE) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: `${width}x${height} (ratio ${ratio.toFixed(4)}, drift ${(drift * 100).toFixed(2)}%)`,
        unverifiable: false,
      },
    ];
  }

  return [
    {
      ...base,
      verdict: 'pass',
      measured: `${width}x${height} (ratio ${ratio.toFixed(4)})`,
      unverifiable: false,
    },
  ];
}

export function checkWatermark(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'watermark' as const,
    expected: 'no watermark from another platform',
    explain:
      'Another platform\'s watermark marks the video as already published elsewhere and lowers its reach.',
    rewriteHint: 'Export from the master file without a platform watermark.',
  };

  if (facts.hasWatermark == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  return [
    {
      ...base,
      verdict: facts.hasWatermark ? 'fail' : 'pass',
      measured: facts.hasWatermark ? 'watermark present' : 'no watermark detected',
      unverifiable: false,
    },
  ];
}

export function checkLetterbox(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'letterbox' as const,
    expected: 'video fills the frame — no black bars',
    explain:
      'Empty space above or below the video makes the watched duration feel shorter than the real duration.',
    rewriteHint: 'Crop or scale the video so it fills the frame instead of sitting in a black box.',
  };

  if (facts.hasLetterbox == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  return [
    {
      ...base,
      verdict: facts.hasLetterbox ? 'fail' : 'pass',
      measured: facts.hasLetterbox ? 'letterbox detected' : 'no letterbox detected',
      unverifiable: false,
    },
  ];
}

export function checkSafeZone(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'safe_zone' as const,
    expected: 'all on-screen text inside the safe area',
    explain:
      'Text outside the safe area is covered by platform buttons or cut off, so it never gets read.',
    rewriteHint: 'Move the text into the middle 80% of the frame and check it on a phone.',
  };

  if (facts.textOutsideSafeZone == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  const fraction = facts.textOutsideSafeZone;
  if (fraction > 0) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: `${(fraction * 100).toFixed(1)}% of text outside the safe area`,
        unverifiable: false,
      },
    ];
  }

  return [
    {
      ...base,
      verdict: 'pass',
      measured: 'all text inside the safe area',
      unverifiable: false,
    },
  ];
}

export function checkDuration(
  facts: MediaFacts,
  platform: 'tiktok' | 'instagram' = 'tiktok',
): CheckResult[] {
  const limit = platform === 'instagram' ? REELS_MAX_SECONDS : TIKTOK_MAX_SECONDS;
  const base = {
    id: 'duration' as const,
    expected: `at most ${limit}s`,
    explain: 'A clip outside the platform limit is trimmed or refused on upload.',
    rewriteHint: `Trim the clip to under ${limit} seconds.`,
  };

  if (facts.durationSeconds == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  const seconds = facts.durationSeconds;
  if (seconds > limit) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: `${seconds.toFixed(2)}s`,
        unverifiable: false,
      },
    ];
  }

  return [
    {
      ...base,
      verdict: 'pass',
      measured: `${seconds.toFixed(2)}s`,
      unverifiable: false,
    },
  ];
}

export function checkDisclosure(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'disclosure' as const,
    expected: `AI disclosure present and legible: "${DISCLOSURE_BURN_IN}"`,
    explain:
      'A significantly edited realistic clip carries a consumer disclosure. Permendag 19/2026 Pasal 47 prescribes no wording — what matters is that the disclosure is there and legible.',
    rewriteHint: 'Burn the disclosure into every frame, inside the safe area.',
  };

  if (facts.hasDisclosure == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  return [
    {
      ...base,
      verdict: facts.hasDisclosure ? 'pass' : 'fail',
      measured: facts.hasDisclosure ? 'disclosure present' : 'disclosure missing',
      unverifiable: false,
    },
  ];
}

/**
 * Run every check.
 *
 * The order is fixed so the first blocking defect is always the same one —
 * a list of six findings is a list nobody fixes.
 */
export function checkAll(
  facts: MediaFacts,
  platform: 'tiktok' | 'instagram' = 'tiktok',
): CheckResult[] {
  return [
    ...checkAspect(facts),
    ...checkSafeZone(facts),
    ...checkWatermark(facts),
    ...checkLetterbox(facts),
    ...checkDuration(facts, platform),
    ...checkDisclosure(facts),
  ];
}

/**
 * The one-line summary a creator sees.
 *
 * It names the first blocking defect and nothing else. If nothing is
 * blocking, it says what is left over — the warnings are real but they are
 * not the thing to fix first.
 */
export function verify(
  facts: MediaFacts,
  platform: 'tiktok' | 'instagram' = 'tiktok',
): { passed: boolean; headline: string; checks: CheckResult[]; reasons: string[] } {
  const checks = checkAll(facts, platform);
  const blocking = checks.filter((c) => c.verdict === 'fail');
  const warned = checks.filter((c) => c.verdict === 'pass' && c.id === 'duration');

  const reasons = checks.map((c) => `${c.id}: ${c.verdict} — ${c.measured}`);

  if (blocking.length) {
    const first = blocking[0];
    return {
      passed: false,
      headline: `${first.explain} (${first.measured})`,
      checks,
      reasons,
    };
  }

  return {
    passed: true,
    headline: warned.length
      ? 'Checks passed. Duration is longer than ideal but still inside the platform limit.'
      : 'All checks passed. The clip is ready to export.',
    checks,
    reasons,
  };
}

/** Every check id the verifier knows about. Used by the tests to prove coverage. */
export const ALL_CHECK_IDS = CHECK_IDS;
