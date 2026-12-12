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
 *
 * A note on the watermark check, because it is easy to get backwards:
 *
 *   - A watermark from ANOTHER platform (a TikTok bug on a Reel) is a
 *     DEFECT. It marks the video as already published elsewhere.
 *   - The brand watermark this app burns in is WANTED.
 *
 * These are opposite facts and they have opposite names. Conflating them
 * once already made the demo report FAIL on a perfectly good clip.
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
  /**
   * How much a failure of this check matters.
   *
   * 'block' means the clip cannot ship. 'warn' means the finding is real and
   * is reported, but it does not stop the clip on its own — used where the
   * check cannot be made reliably enough to gate on.
   */
  severity: 'block' | 'warn';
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
    severity: 'block' as const,
    expected,
    explain:
      'Vertical content that does not match the frame it is published into is not prioritised by the recommendation system.',
    rewriteHint: 'Export at 9:16 (1080x1920) so the video fills the whole frame.',
  };

  if (facts.width == null || facts.height == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  const { width, height } = facts;
  if (width <= 0 || height <= 0) {
    return [{ ...base, verdict: 'fail', measured: `${width}x${height}`, unverifiable: false }];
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

/**
 * The brand watermark: is the one the plan asked for actually in the file?
 *
 * This is measured from the rendered output's pixels, not asserted from the
 * plan. If the burn-in silently failed, this check goes red.
 */
export function checkBrandWatermark(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'brand_watermark' as const,
    severity: 'block' as const,
    expected: 'the brand watermark from the brief is present in the frame',
    explain:
      'The watermark is what makes the clip attributable to the brand that paid for it. A plan that asks for one and does not get one is a failed edit.',
    rewriteHint: 'Burn the watermark into the frame, inside the safe area.',
  };

  if (facts.hasBrandWatermark == null) {
    return [{ ...base, verdict: 'fail', measured: 'not measured', unverifiable: true }];
  }

  return [
    {
      ...base,
      verdict: facts.hasBrandWatermark ? 'pass' : 'fail',
      measured: facts.hasBrandWatermark ? 'brand watermark present' : 'brand watermark missing',
      unverifiable: false,
    },
  ];
}

/**
 * A foreign platform watermark.
 *
 * This one cannot be measured on-device: it would have to come from the
 * creator's own source footage, and this app never sees the pixels of the
 * original beyond the frame it renders. An unmeasured fact is never a pass,
 * so it is reported as unverifiable rather than quietly green.
 *
 * It is a WARN rather than a BLOCK, because refusing to ship a clip for a
 * watermark nobody can measure would be worse than saying so.
 */
export function checkForeignWatermark(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'foreign_watermark' as const,
    // A WARNING, not a block. It is a heuristic, and a false positive on a
    // good clip is worse than a missed watermark. It is reported with its
    // measured value either way.
    severity: 'warn' as const,
    expected: 'no watermark from another platform',
    explain:
      "Another platform's watermark marks the video as already published elsewhere and lowers its reach.",
    rewriteHint: 'Export from the master file without a platform watermark.',
  };

  if (facts.hasForeignWatermark == null) {
    return [
      {
        ...base,
        verdict: 'fail',
        measured: 'not measurable on-device',
        unverifiable: true,
      },
    ];
  }

  return [
    {
      ...base,
      verdict: facts.hasForeignWatermark ? 'fail' : 'pass',
      measured: facts.hasForeignWatermark
        ? 'a foreign platform watermark is present'
        : 'no foreign platform watermark',
      unverifiable: false,
    },
  ];
}

export function checkLetterbox(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'letterbox' as const,
    severity: 'block' as const,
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
    severity: 'block' as const,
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
    severity: 'block' as const,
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
      { ...base, verdict: 'fail', measured: `${seconds.toFixed(2)}s`, unverifiable: false },
    ];
  }

  return [
    { ...base, verdict: 'pass', measured: `${seconds.toFixed(2)}s`, unverifiable: false },
  ];
}

export function checkDisclosure(facts: MediaFacts): CheckResult[] {
  const base = {
    id: 'disclosure' as const,
    severity: 'block' as const,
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
    ...checkBrandWatermark(facts),
    ...checkLetterbox(facts),
    ...checkDuration(facts, platform),
    ...checkDisclosure(facts),
    ...checkForeignWatermark(facts),
  ];
}

/**
 * The verdict.
 *
 * A check that could not be measured is reported separately from a check that
 * failed, and neither is silently green. The headline names the first
 * BLOCKING defect; the unverifiable ones are listed too, because a clip
 * that nobody could fully check is not the same as a clean clip.
 */
export function verify(
  facts: MediaFacts,
  platform: 'tiktok' | 'instagram' = 'tiktok',
): {
  passed: boolean;
  headline: string;
  checks: CheckResult[];
  reasons: string[];
  blocking: CheckResult[];
  warnings: CheckResult[];
  unverifiable: CheckResult[];
} {
  const checks = checkAll(facts, platform);
  // A blocking failure stops the clip. A warning is reported but does not.
  const blocking = checks.filter(
    (c) => c.verdict === 'fail' && !c.unverifiable && c.severity === 'block',
  );
  const warnings = checks.filter(
    (c) => c.verdict === 'fail' && c.severity === 'warn',
  );
  const unverifiable = checks.filter(
    (c) => c.verdict === 'fail' && c.unverifiable && c.severity === 'block',
  );
  const unverifiableWarnings = checks.filter(
    (c) => c.verdict === 'fail' && c.unverifiable && c.severity === 'warn',
  );
  const reasons = checks.map((c) => `${c.id}: ${c.verdict} — ${c.measured}`);

  if (blocking.length) {
    const first = blocking[0];
    return {
      passed: false,
      headline: `${first.explain} (${first.measured})`,
      checks,
      reasons,
      blocking,
      warnings,
      unverifiable,
    };
  }

  if (unverifiable.length) {
    // An unmeasured BLOCKING check is never a pass. It blocks, and it is
    // named as unmeasurable rather than reported as a defect — the clip might
    // be perfect, but nobody proved it, and the record must say so.
    return {
      passed: false,
      headline: `${unverifiable.length} check${
        unverifiable.length === 1 ? '' : 's'
      } could not be measured on-device (${unverifiable
        .map((c) => c.id)
        .join(', ')}) — an unmeasured check is never a pass.`,
      checks,
      reasons,
      blocking,
      warnings,
      unverifiable,
    };
  }

  const warningNote = warnings.length
    ? ` ${warnings.length} warning${warnings.length === 1 ? '' : 's'}: ${warnings
        .map((c) => c.id)
        .join(', ')}.`
    : '';

  return {
    passed: true,
    headline: `All blocking checks passed. The clip is ready to export.${warningNote}`,
    checks,
    reasons,
    blocking,
    warnings,
    unverifiable,
  };
}

/** Every check id the verifier knows about. Used by the tests to prove coverage. */
export const ALL_CHECK_IDS = CHECK_IDS;
