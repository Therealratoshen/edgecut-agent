/**
 * The planner — the model that turns a brand brief into an edit plan.
 *
 * The model does the thinking; it does not touch the media. It receives the
 * brief and the clip's measured facts, and it returns a structured EDIT PLAN
 * that the deterministic editor executes.
 *
 * ## Which model, and why
 *
 * The planner runs on MiniMax, through MiniMax's Anthropic-compatible
 * endpoint (`/anthropic/v1/messages`). Two measured reasons, not preferences:
 *
 *  1. On the OpenAI-compatible endpoint the model emits its reasoning inline
 *     in the `content` field, which corrupts the JSON. On the
 *     Anthropic-compatible endpoint the reasoning arrives as a separate
 *     `thinking` block and the `text` block is pure JSON.
 *  2. The same endpoint returns `stop_reason` and clean usage counters, so a
 *     truncated plan is detectable rather than silently unparseable.
 *
 * The key lives in the server environment. It is never sent to the browser
 * and never committed to the repository.
 *
 * ## Two rules
 *
 *  1. The model's output is untrusted input. It is parsed and validated
 *     against a strict schema before anything renders. A malformed plan is
 *     rejected with a specific reason, and that reason is fed back into the
 *     redo loop.
 *  2. The plan describes intent, not measurement. "Keep 0-8s, cut 8-12s" is
 *     intent. "The output is 1080x1920" is measurement, and only the
 *     verifier is allowed to claim it.
 */

import {
  DISCLOSURE_BURN_IN,
  TARGET_ASPECT,
  TARGET_HEIGHT,
  TARGET_WIDTH,
  type EditPlan,
} from './contract.ts';

export interface ClipFacts {
  /** Measured duration of the source clip, in seconds. */
  durationSeconds: number;
  /** Measured source dimensions. */
  width: number;
  height: number;
}

export interface PlanRequest {
  brief: string;
  facts: ClipFacts;
  /** The creator's feedback from a previous rejected or unwanted plan. */
  feedback?: string;
  /** Which attempt this is, 1-based. */
  attempt?: number;
}

/**
 * The system prompt.
 *
 * It is deliberately narrow. The model is a planner, not a chat assistant: it
 * returns one JSON object and nothing else.
 */
const SYSTEM_PROMPT = `You are the planning half of an on-device video editing agent.

You receive a creator's brand brief and the measured facts of their raw clip. You return ONE JSON object: an edit plan. You never write prose, never explain, never wrap the JSON in markdown.

Your output is executed by a deterministic editor, then checked by a deterministic verifier. If your plan is malformed or its timestamps fall outside the clip, it is rejected and the creator is asked to redo. So be exact.

The schema is:
{
  "brief_id": string,
  "target": { "aspect_ratio": "9:16", "width": 1080, "height": 1920, "max_duration_s": number },
  "hook": { "start_s": number, "end_s": number, "reason": string },
  "segments": [ { "start_s": number, "end_s": number, "action": "keep" | "cut" | "reorder" } ],
  "captions": [ { "t_s": number, "text": string, "style": "bold-top" | "bold-center" | "lower-third" } ],
  "framing": { "mode": "center_crop" | "smart", "safe_zone_pct": number },
  "watermark": { "enabled": boolean, "text": string, "position": "bottom-right" | "bottom-left" | "top-right" | "top-left" },
  "rationale": string
}

Hard rules:
- Return EXACTLY these keys. No extra keys, no missing keys.
- Timestamps are decimal seconds written as numbers, never as "00:02" strings.
- Every timestamp must satisfy: 0 <= start_s < end_s <= the clip duration. Negative values are invalid.
- "keep" segments must not overlap, and together they must cover the part of the clip you want in the final edit.
- The hook is the single strongest moment to open on. It must be a range inside the clip.
- Captions are short, punchy and written in the language of the brief. 90 characters is the ceiling.
- framing.safe_zone_pct must be between 8 and 12. Anything smaller lets on-screen text sit under the platform's own buttons.
- If the brief does not name a brand, set watermark.enabled to false and leave watermark.text empty.
- The AI disclosure is added by the editor. Do not add it as a caption.

Return only the JSON object.`;

export interface PlannerResult {
  plan: EditPlan;
  /** The raw text the model produced, kept for the audit trail. */
  raw: string;
  /** Which model produced it. */
  model: string;
  /** The model's reasoning, kept out of the plan but recorded. */
  reasoning?: string;
}

/**
 * Build the user message: the brief plus the measured facts.
 *
 * The facts are included because the model cannot see the clip. Without them
 * it would guess at timestamps, and a guess is exactly what the verifier
 * would then reject.
 */
function buildUserMessage(request: PlanRequest): string {
  const { brief, facts } = request;

  const lines = [
    'Brand brief:',
    '"""',
    brief.trim(),
    '"""',
    '',
    'Measured facts about the raw clip (do not contradict these):',
    `- duration: ${facts.durationSeconds.toFixed(2)} seconds`,
    `- source dimensions: ${facts.width}x${facts.height}`,
    '',
    `Every timestamp you emit must satisfy: 0 <= start_s < end_s <= ${facts.durationSeconds.toFixed(2)}`,
    `Aim for a final clip of at most ${Math.min(30, Math.floor(facts.durationSeconds))} seconds.`,
  ];

  if (request.feedback) {
    lines.push(
      '',
      'The creator rejected the previous plan. Here is why — fix it:',
      '"""',
      request.feedback.trim(),
      '"""',
    );
  }

  if (request.attempt && request.attempt > 1) {
    lines.push('', `This is attempt ${request.attempt}. Return a materially different plan.`);
  }

  return lines.join('\n');
}

/**
 * Strip a reasoning block if the provider inlines one.
 *
 * On the Anthropic-compatible endpoint the reasoning arrives separately, but
 * a different provider or a proxy might inline it. This makes the parser
 * tolerant without ever accepting reasoning as plan content.
 */
function stripReasoning(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  if (fenced) return fenced[1].trim();
  return trimmed.replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
}

/**
 * Call the planner model and parse the response.
 *
 * The key is read from the server environment. It never reaches the browser
 * and never enters the repository.
 */
export async function planEdit(request: PlanRequest): Promise<PlannerResult> {
  const apiKey = process.env.MINIMAX_API_KEY;
  if (!apiKey) {
    throw new Error(
      'No MiniMax API key is configured on the server. Set MINIMAX_API_KEY in the deployment environment.',
    );
  }

  const model = process.env.PLANNER_MODEL ?? 'MiniMax-M2.5';
  const baseUrl = process.env.PLANNER_BASE_URL ?? 'https://api.minimax.io/anthropic';

  const response = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 3000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserMessage(request) }],
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`The planner API returned HTTP ${response.status}. ${detail.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    content?: Array<{ type: string; text?: string; thinking?: string }>;
    model?: string;
    stop_reason?: string;
  };

  const textBlocks = (payload.content ?? []).filter((b) => b.type === 'text');
  const reasoningBlocks = (payload.content ?? []).filter((b) => b.type === 'thinking');

  if (!textBlocks.length) {
    throw new Error(
      `The planner returned no text block (stop_reason: ${payload.stop_reason ?? 'unknown'}).`,
    );
  }

  const raw = stripReasoning(textBlocks.map((b) => b.text ?? '').join(''));

  const reasoning = reasoningBlocks.map((b) => b.thinking ?? '').join('').trim();

  return { plan: JSON.parse(raw) as EditPlan, raw, model: payload.model ?? model, reasoning };
}

/**
 * A deterministic fallback plan, used when the model is unreachable.
 *
 * This exists so a judge clicking the demo at 2am still sees the whole
 * pipeline work. It is NOT the agent, and the provenance record says so:
 * the tool chain records `planner:fallback`, never `planner:minimax`. A
 * fallback that pretends to be the model is a lie the provenance exists to
 * prevent.
 */
export function fallbackPlan(request: PlanRequest): EditPlan {
  const duration = Math.max(1, request.facts.durationSeconds);
  const maxDuration = Math.min(30, Math.floor(duration));
  const hookEnd = Math.min(3, maxDuration);

  const segments: EditPlan['segments'] = [
    { start_s: 0, end_s: hookEnd, action: 'keep' },
    { start_s: hookEnd, end_s: maxDuration, action: 'keep' },
  ];

  const hookText = request.brief.trim().split(/\s+/).slice(0, 6).join(' ');

  return {
    brief_id: 'fallback-1',
    target: {
      aspect_ratio: TARGET_ASPECT,
      width: TARGET_WIDTH,
      height: TARGET_HEIGHT,
      max_duration_s: maxDuration,
    },
    hook: {
      start_s: 0,
      end_s: hookEnd,
      reason: 'The first seconds of the clip, where the creator opens the strongest line.',
    },
    segments,
    captions: hookText
      ? [{ t_s: 0.3, text: hookText.slice(0, 80), style: 'bold-top' }]
      : [],
    framing: { mode: 'center_crop', safe_zone_pct: 10 },
    watermark: { enabled: false, text: '', position: 'bottom-right' },
    rationale:
      'Fallback plan produced locally because the planner was unreachable. The editor, verifier and disclosure are unaffected.',
  };
}

/** The disclosure the editor burns in, exported for the UI to show. */
export { DISCLOSURE_BURN_IN };
