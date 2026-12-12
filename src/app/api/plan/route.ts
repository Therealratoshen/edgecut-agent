/**
 * POST /api/plan — turn a brand brief into a validated edit plan.
 *
 * The key architectural fact: this route receives the BRIEF and the clip's
 * MEASURED FACTS. It never receives the media. The video file stays in the
 * creator's browser; this server only ever sees a few hundred characters of
 * text and four numbers.
 *
 * The response is a validated plan or a specific rejection. A rejection names
 * the field that failed, because that string goes back to the model on the
 * next attempt.
 */

import { NextResponse } from 'next/server';

import { fallbackPlan, planEdit } from '@/lib/planner';
import { checkPlanSemantics, validatePlan } from '@/lib/plan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
    return NextResponse.json({ error: 'The brief is too long. Keep it under 4000 characters.' }, { status: 400 });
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

  const feedback = typeof body.feedback === 'string' ? body.feedback.slice(0, 2000) : undefined;
  const attempt = Number.isFinite(Number(body.attempt)) ? Number(body.attempt) : 1;

  let raw = '';
  let model = '';
  let reasoning = '';

  try {
    const result = await planEdit({ brief, facts, feedback, attempt });
    raw = result.raw;
    model = result.model;
    reasoning = result.reasoning ?? '';
  } catch (err) {
    // The model being down must not take the demo down with it. The
    // fallback is labelled honestly in the response and in the provenance.
    const reason = (err as Error).message;
    const fallback = fallbackPlan({ brief, facts, feedback, attempt });
    return NextResponse.json({
      ok: true,
      plan: fallback,
      planner: 'fallback',
      model: null,
      notice: `The planner was unreachable, so a deterministic fallback plan was used instead. Reason: ${reason.slice(0, 200)}`,
    });
  }

  const validated = validatePlan(raw);

  if (!validated.ok) {
    // The model produced something that is not a plan. Tell the caller
    // exactly what was wrong, in the field path, so the redo loop can fix it.
    return NextResponse.json(
      {
        ok: false,
        error: 'The planner returned a plan that did not match the schema.',
        field: validated.path,
        detail: validated.message,
        raw: validated.raw,
        model,
      },
      { status: 422 },
    );
  }

  const problems = checkPlanSemantics(validated.plan, facts.durationSeconds);
  if (problems.length) {
    return NextResponse.json(
      {
        ok: false,
        error: 'The plan was structurally valid but did not make sense for this clip.',
        detail: problems.join('; '),
        problems,
        model,
      },
      { status: 422 },
    );
  }

  return NextResponse.json({
    ok: true,
    plan: validated.plan,
    planner: 'model',
    model,
    reasoning: reasoning.slice(0, 2000),
  });
}
