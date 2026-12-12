/**
 * Plan validation — the door between the model and the renderer.
 *
 * A model that returns malformed JSON, or a plan with a 400-second segment in
 * a 30-second clip, must not reach ffmpeg. This module is the only way a
 * plan enters the editor, and it refuses anything that does not typecheck.
 *
 * The rejection is *specific*. "Invalid plan" tells the user nothing. Naming
 * the field and the rule tells them what the model got wrong, and lets the
 * redo loop send that back as feedback.
 */

import { EditPlanSchema, type EditPlan, type RawEditPlan } from './contract.ts';

export interface PlanRejection {
  ok: false;
  /** The field path that failed, e.g. `segments.0.end_s`. */
  path: string;
  /** What was wrong, in one sentence. */
  message: string;
  /** The raw text the model returned, kept so it can be shown verbatim. */
  raw: string;
}

export interface PlanAccepted {
  ok: true;
  plan: EditPlan;
}

export type PlanResult = PlanAccepted | PlanRejection;

/**
 * Parse a model response into a plan, or explain why it is not a plan.
 *
 * Accepts a raw string (what the model actually emitted) or an already
 * parsed value. A string that is not JSON at all is a rejection with a
 * useful path, not a thrown exception — the redo loop needs to read this.
 */
export function validatePlan(input: RawEditPlan): PlanResult {
  let candidate: unknown = input;
  let raw = '';

  if (typeof input === 'string') {
    raw = input;
    const trimmed = input.trim();
    // A model sometimes wraps JSON in a markdown fence. Strip exactly one
    // fence and nothing else — a stray ``` inside the JSON is a rejection.
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
    const jsonText = fenced ? fenced[1] : trimmed;

    try {
      candidate = JSON.parse(jsonText);
    } catch (err) {
      return {
        ok: false,
        path: '$',
        message: `The response was not valid JSON: ${(err as Error).message}`,
        raw: raw.slice(0, 2000),
      };
    }
  } else {
    raw = safeStringify(input);
  }

  const parsed = EditPlanSchema.safeParse(candidate);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue.path.length ? issue.path.join('.') : '$';
    return {
      ok: false,
      path,
      message: issue.message,
      raw: raw.slice(0, 2000),
    };
  }

  return { ok: true, plan: parsed.data };
}

/**
 * Semantic checks that a schema cannot express.
 *
 * The shape can be perfect and the plan still be nonsense: a segment that
 * ends before it starts, a hook window outside the clip, a caption at 900
 * seconds. These are rejected here rather than rendered into a broken file.
 */
export function checkPlanSemantics(plan: EditPlan, sourceDurationSeconds: number): string[] {
  const problems: string[] = [];

  if (plan.hook.end_s <= plan.hook.start_s) {
    problems.push(`hook: end_s (${plan.hook.end_s}) must be greater than start_s (${plan.hook.start_s})`);
  }

  if (sourceDurationSeconds > 0) {
    if (plan.hook.end_s > sourceDurationSeconds + 0.5) {
      problems.push(
        `hook: end_s (${plan.hook.end_s}) is past the end of the source clip (${sourceDurationSeconds.toFixed(2)}s)`,
      );
    }

    for (const [i, seg] of plan.segments.entries()) {
      if (seg.end_s <= seg.start_s) {
        problems.push(`segments.${i}: end_s (${seg.end_s}) must be greater than start_s (${seg.start_s})`);
      }
      if (seg.end_s > sourceDurationSeconds + 0.5) {
        problems.push(
          `segments.${i}: end_s (${seg.end_s}) is past the end of the source clip (${sourceDurationSeconds.toFixed(2)}s)`,
        );
      }
    }

    for (const [i, cap] of plan.captions.entries()) {
      if (cap.t_s > sourceDurationSeconds + 0.5) {
        problems.push(
          `captions.${i}: t_s (${cap.t_s}) is past the end of the source clip (${sourceDurationSeconds.toFixed(2)}s)`,
        );
      }
    }
  }

  const kept = plan.segments.filter((s) => s.action === 'keep');
  if (!kept.length) {
    problems.push('segments: at least one segment must be kept, or the output would be empty');
  }

  if (plan.watermark.enabled && !plan.watermark.text.trim()) {
    problems.push('watermark: text must not be empty when the watermark is enabled');
  }

  // A safe zone of zero means on-screen text may sit under the platform's
  // own buttons and get covered. The model sometimes asks for 0 to "maximise
  // the frame"; that is a plan that will fail the safe-zone check on the
  // creator's screen, so it is refused here rather than rendered.
  if (plan.framing.safe_zone_pct < 5) {
    problems.push(
      `framing.safe_zone_pct: ${plan.framing.safe_zone_pct} is too small — use at least 5 so on-screen text is not covered by platform buttons`,
    );
  }

  return problems;
}

/**
 * A compact, readable rendering of the plan for the UI and the demo video.
 */
export function describePlan(plan: EditPlan): string {
  const kept = plan.segments.filter((s) => s.action === 'keep');
  const cut = plan.segments.filter((s) => s.action === 'cut');
  const parts = [
    `hook ${plan.hook.start_s.toFixed(1)}s–${plan.hook.end_s.toFixed(1)}s`,
    `${kept.length} kept segment${kept.length === 1 ? '' : 's'}`,
  ];
  if (cut.length) parts.push(`${cut.length} cut`);
  if (plan.captions.length) parts.push(`${plan.captions.length} captions`);
  return parts.join(' · ');
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
