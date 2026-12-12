/**
 * The three data contracts that cross every boundary in this app.
 *
 * The agent is only trustworthy if the shapes it exchanges are strict. A
 * planner that returns a loosely-typed object can silently produce a clip that
 * nobody verified. So every contract here is a Zod schema, and the plan is
 * validated at the door before anything is rendered.
 *
 * Three contracts:
 *   EditPlan     planner -> editor   (what to do)
 *   Changelog    editor  -> ui       (what actually happened)
 *   Provenance   verifier -> record  (what was checked, by whom, when)
 */

import { z } from 'zod';

/** Target frame the editor produces. One shape, one size, no surprises. */
export const TARGET_WIDTH = 1080;
export const TARGET_HEIGHT = 1920;
export const TARGET_ASPECT = '9:16';

/**
 * The AI disclosure burned into every frame.
 *
 * Permendag 19/2026 Pasal 47 prescribes no wording, icon, size or placement —
 * the obligation is to inform, not to any particular sentence. So the
 * load-bearing property is that the disclosure is PRESENT and legible, not
 * that it says this exactly. The English line is for judges reading an
 * English-language UI; it never appears on the frame.
 */
export const DISCLOSURE_BURN_IN = 'Video ini dibuat dengan bantuan AI.';
export const DISCLOSURE_CAPTION = 'Konten ini dibuat dengan bantuan AI.';
export const DISCLOSURE_ENG_BURN_IN = 'This video was made with the help of AI.';
export const DISCLOSURE_ENG_CAPTION = 'This content was made with the help of AI.';

/**
 * The hard cap on revisions. A redo loop that never terminates is a demo that
 * never ends, and a creator who cannot stop the agent is not in control of
 * their own clip.
 */
export const MAX_ITERATIONS = 3;

/** Caption styles the editor can actually render. */
export const CAPTION_STYLES = ['bold-top', 'bold-center', 'lower-third'] as const;

/**
 * The caption styles the model may mean, spelled the way people write them.
 *
 * A model asked for one of three values will sometimes return 'bold_top' or
 * 'center' or 'lower-third'. Rejecting the whole plan over a hyphen is
 * needless — the intent is unambiguous. These map to the canonical value;
 * anything NOT in this table still fails the enum, with the allowed values
 * named in the error.
 */
const CAPTION_STYLE_ALIASES: Record<string, (typeof CAPTION_STYLES)[number]> = {
  'bold-top': 'bold-top',
  'bold_top': 'bold-top',
  'boldtop': 'bold-top',
  'bold-top-left': 'bold-top',
  top: 'bold-top',
  'bold-centre': 'bold-center',
  'bold-center': 'bold-center',
  'bold_center': 'bold-center',
  'boldcenter': 'bold-center',
  center: 'bold-center',
  centre: 'bold-center',
  middle: 'bold-center',
  'lower-third': 'lower-third',
  'lower_third': 'lower-third',
  'lowerthird': 'lower-third',
  'lower third': 'lower-third',
  bottom: 'lower-third',
  third: 'lower-third',
  lower: 'lower-third',
};

/** Normalise a caption style, or return it unchanged so the enum rejects it. */
function normaliseCaptionStyle(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return CAPTION_STYLE_ALIASES[key] ?? value;
}

/* ------------------------------------------------------------------ */
/* EDIT PLAN — planner -> editor                                       */
/* ------------------------------------------------------------------ */

const HookSchema = z.object({
  start_s: z.number().min(0),
  end_s: z.number().min(0),
  reason: z.string().min(1).max(300),
});

const SegmentSchema = z.object({
  start_s: z.number().min(0),
  end_s: z.number().min(0),
  action: z.enum(['keep', 'cut', 'reorder']),
});

const CaptionSchema = z.object({
  t_s: z.number().min(0),
  text: z.string().min(1).max(160),
  style: z.preprocess(normaliseCaptionStyle, z.enum(CAPTION_STYLES)),
});

const FramingSchema = z.object({
  mode: z.enum(['center_crop', 'smart']),
  // The model naturally returns 10 or 8.0. Accept an integer-valued number
  // and normalise it, rather than rejecting a plan for a trailing zero.
  safe_zone_pct: z
    .number()
    .int()
    .min(0)
    .max(45)
    .or(z.number().min(0).max(45).transform((v) => Math.round(v))),
});

const WatermarkSchema = z.object({
  enabled: z.boolean(),
  text: z.string().max(80),
  position: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left']),
});

const TargetSchema = z.object({
  aspect_ratio: z.literal(TARGET_ASPECT),
  width: z.literal(TARGET_WIDTH),
  height: z.literal(TARGET_HEIGHT),
  max_duration_s: z.number().int().min(1).max(180),
});

/**
 * The strict plan schema.
 *
 * `.strict()` on every object is the point: an unexpected key is a rejection,
 * not a silently ignored field. If the model invents `music`, we want the
 * plan refused loudly rather than quietly edited without it.
 */
export const EditPlanSchema = z
  .object({
    brief_id: z.string().min(1).max(80),
    target: TargetSchema,
    hook: HookSchema,
    segments: z.array(SegmentSchema).min(1).max(24),
    captions: z.array(CaptionSchema).min(0).max(12),
    framing: FramingSchema,
    watermark: WatermarkSchema,
    rationale: z.string().min(1).max(600),
  })
  .strict();

export type EditPlan = z.infer<typeof EditPlanSchema>;

/**
 * The plan as it is *received* — before validation.
 *
 * The planner returns raw JSON. We keep the raw value so a rejected plan can
 * be shown to the user verbatim, which is the difference between "the model
 * misbehaved" and "here is exactly what it said".
 */
export type RawEditPlan = unknown;

/* ------------------------------------------------------------------ */
/* CHANGELOG — editor -> ui                                            */
/* ------------------------------------------------------------------ */

export const CHANGELOG_TYPES = [
  'reframe',
  'caption',
  'cut',
  'watermark',
  'disclosure',
  'duration',
] as const;

const ChangeSchema = z.object({
  type: z.enum(CHANGELOG_TYPES),
  detail: z.string().min(1).max(300),
});

export const ChangelogSchema = z.object({
  clip_id: z.string().min(1),
  changes: z.array(ChangeSchema).min(1),
  runtime: z.string().min(1),
  uploaded_to_server: z.literal(false),
});

export type Changelog = z.infer<typeof ChangelogSchema>;

/* ------------------------------------------------------------------ */
/* PROVENANCE — verifier -> record                                     */
/* ------------------------------------------------------------------ */

export const CHECK_IDS = [
  'aspect_ratio',
  'safe_zone',
  'brand_watermark',
  'foreign_watermark',
  'letterbox',
  'duration',
  'disclosure',
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export const VerdictSchema = z.enum(['pass', 'fail']);

const VerificationSchema = z.object({
  passed: z.boolean(),
  checks: z.record(z.enum(CHECK_IDS), z.boolean()),
  reasons: z.array(z.string().max(300)).max(24),
});

export const ProvenanceSchema = z.object({
  clip_id: z.string().min(1),
  created_utc: z.string().min(1),
  edited_by: z.enum(['agent', 'human', 'hybrid']),
  agent_version: z.string().min(1),
  tool_chain: z.array(z.string().min(1)).min(1),
  verification: VerificationSchema,
  ai_edited_label: z.literal(true),
  disclosure_text: z.literal(DISCLOSURE_BURN_IN),
  human_approved_by: z.string().min(1).nullable(),
  approval_utc: z.string().nullable(),
  signature: z.string().min(1),
});

export type Provenance = z.infer<typeof ProvenanceSchema>;

/* ------------------------------------------------------------------ */
/* Facts the verifier measures about the rendered file                 */
/* ------------------------------------------------------------------ */

/**
 * Everything the deterministic verifier knows about the output.
 *
 * Every field is optional on purpose. A field nobody measured stays
 * `undefined`, and the check that needed it reports "could not verify" —
 * never "pass". An unmeasured field that silently passes is a fake gate.
 */
export interface MediaFacts {
  /** Pixel width of the rendered output. */
  width?: number | null;
  /** Pixel height of the rendered output. */
  height?: number | null;
  /** Duration in seconds, as measured from the rendered output. */
  durationSeconds?: number | null;
  /**
   * Whether a watermark from ANOTHER platform is present in the source.
   *
   * This is a defect — a TikTok bug on a Reel marks the video as already
   * published elsewhere, and lowers its reach. It is NOT the brand watermark
   * this app burns in: that one is wanted, and it is verified separately by
   * `hasBrandWatermark`.
   */
  hasForeignWatermark?: boolean | null;
  /**
   * Whether the brand watermark the plan asked for is actually present in
   * the rendered output — measured from the output's own pixels.
   */
  hasBrandWatermark?: boolean | null;
  /** Whether the frame is letterboxed or pillarboxed. */
  hasLetterbox?: boolean | null;
  /** Fraction of on-screen text that falls outside the safe area. */
  textOutsideSafeZone?: number | null;
  /** Whether the AI disclosure burn-in is present. */
  hasDisclosure?: boolean | null;
  /** The aspect ratio the file is destined for. */
  targetAspect?: '9:16' | '4:5' | '1:1';
}
