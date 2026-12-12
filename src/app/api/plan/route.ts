/**
 * POST /api/plan — turn a brand brief into a validated edit plan.
 *
 * The key architectural fact: this route receives the BRIEF and the clip's
 * MEASURED FACTS. It never receives the media. The video file stays in the
 * creator's browser; this server only ever sees a few hundred characters of
 * text and four numbers.
 *
 * ## Why it retries
 *
 * The model occasionally returns a plan that breaks the schema — most often a
 * caption style spelled 'bold_center' instead of 'bold-center'. A judge
 * clicking the button must never see an error because of a hyphen.
 *
 * So a rejected plan is not an error: it is feedback. The rejection reason is
 * sent back to the model with the next attempt, and the model fixes it. The
 * attempt count is returned to the caller and recorded, so the retry is
 * visible rather than hidden.
 */

import { NextResponse } from 'next/server';

import { fallbackPlan, planEdit } from '@/lib/planner';
import { checkPlanSemantics, validatePlan } from '@/lib/plan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** How many times the planner may be asked before giving up. */
const MAX_ATTEMPTS = 3;

interface PlanRequestBody {
  brief?: unknown;
  durationSeconds?: unknown;
  width?: unknown;
  height?: unknown;
  feedback?: unknown;
  attempt?: unknown;
}

export async function POST(request: Request) {
  let body: PlanRequestBody;

  try {
    body = (await request.json()) as PlanRequestBody;
  } catch {
    return NextResponse.json({ error: 'The request body was not valid JSON.' }, { status: 400 });
  }

  const brief = typeof body.brief === 'string' ? body.brief.trim() : '';
  if (!brief) {
    return NextResponse.json({ error: 'A brand brief is required.' }, { status: 400 });
  }
  if (brief.length > 4000) {
    return NextResponse.json(
      { error: 'The brief is too long. Keep it under 4000 characters.' },
      { status: 400 },
    );
  }

  const durationSeconds = Number(body.durationSeconds);
  const width = Number(body.width);
  const height = Number(body.height);

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return NextResponse.json({ error: 'The clip duration could not be measured.' }, { status: 400 });
  }

  const facts = {
    durationSeconds,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0,
  };

  const creatorFeedback =
    typeof body.feedback === 'string' ? body.feedback.slice(0, 2000) : undefined;

  // The caller's attempt number continues across redo loops.
  const baseAttempt = Number.isFinite(Number(body.attempt)) ? Number(body.attempt) : 1;

  let lastRejection = '';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let raw = '';
    let model = '';
    let reasoning = '';

    try {
      const result = await planEdit({
        brief,
        facts,
        feedback: [creatorFeedback, lastRejection].filter(Boolean).join('\n\n') || undefined,
        attempt: baseAttempt + attempt - 1,
      });
      raw = result.raw;
      model = result.model;
      reasoning = result.reasoning ?? '';
    } catch (err) {
      // The model being down must not take the demo down with it. The
      // fallback is labelled honestly in the response and in the provenance.
      const reason = (err as Error).message;
      const fallback = fallbackPlan({ brief, facts, feedback: creatorFeedback });
      return NextResponse.json({
        ok: true,
        plan: fallback,
        planner: 'fallback',
        model: null,
        attempts: attempt,
        notice: `The planner was unreachable, so a deterministic fallback plan was used instead. Reason: ${reason.slice(0, 200)}`,
      });
    }

    const validated = validatePlan(raw);

    if (!validated.ok) {
      // Tell the model exactly what it got wrong and let it fix it.
      lastRejection = `The previous plan was rejected at \`${validated.path}\`: ${validated.message}. Return a corrected plan.`;
      continue;
    }

    const problems = checkPlanSemantics(validated.plan, facts.durationSeconds);
    if (problems.length) {
      lastRejection = `The previous plan was structurally valid but did not make sense for this clip: ${problems.join('; ')}. Return a corrected plan.`;
      continue;
    }

    return NextResponse.json({
      ok: true,
      plan: validated.plan,
      planner: 'model',
      model,
      attempts: attempt,
      reasoning: reasoning.slice(0, 2000),
    });
  }

  return NextResponse.json(
    {
      ok: false,
      error: 'The planner could not produce a valid plan after several attempts.',
      detail: lastRejection,
    },
    { status: 422 },
  );
}
