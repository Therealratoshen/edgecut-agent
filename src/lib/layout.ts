/**
 * Layout — where every piece of on-screen text lands.
 *
 * This module computes the geometry of captions, the watermark and the AI
 * disclosure on the 1080x1920 frame. It is the single source of truth for
 * that geometry, and it is deliberately pure: no canvas, no ffmpeg, no DOM.
 *
 * Why it is separated from the renderer: the verifier has to check the safe
 * zone, and a check that shares code with the thing it checks proves
 * nothing. The layout is computed once, then the renderer draws to it and
 * the verifier measures the drawn result against it.
 */

import {
  DISCLOSURE_BURN_IN,
  TARGET_HEIGHT,
  TARGET_WIDTH,
  type EditPlan,
} from './contract.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The margin kept clear on every edge, as a fraction of the frame. */
export const SAFE_MARGIN_PCT = 10;

/**
 * The safe area — the region platform UI does not cover.
 *
 * Everything the viewer must be able to read lives inside this box. Text
 * outside it is covered by buttons or cut off.
 */
export function safeArea(safeZonePct: number = SAFE_MARGIN_PCT): Rect {
  const marginX = Math.round((TARGET_WIDTH * safeZonePct) / 100);
  const marginY = Math.round((TARGET_HEIGHT * safeZonePct) / 100);
  return {
    x: marginX,
    y: marginY,
    width: TARGET_WIDTH - marginX * 2,
    height: TARGET_HEIGHT - marginY * 2,
  };
}

/**
 * Is a rect fully inside the safe area?
 *
 * Uses a 1px tolerance: text sitting exactly on the boundary is fine, and
 * floating point noise should not fail a legitimate render.
 */
export function isInsideSafeArea(rect: Rect, safeZonePct: number = SAFE_MARGIN_PCT): boolean {
  const safe = safeArea(safeZonePct);
  const tolerance = 1;
  return (
    rect.x >= safe.x - tolerance &&
    rect.y >= safe.y - tolerance &&
    rect.x + rect.width <= safe.x + safe.width + tolerance &&
    rect.y + rect.height <= safe.y + safe.height + tolerance
  );
}

/** The fraction of a rect that lies outside the safe area, 0 to 1. */
export function fractionOutsideSafeArea(rect: Rect, safeZonePct: number = SAFE_MARGIN_PCT): number {
  const safe = safeArea(safeZonePct);
  const area = rect.width * rect.height;
  if (area <= 0) return 1;

  const overlapWidth = Math.max(
    0,
    Math.min(rect.x + rect.width, safe.x + safe.width) - Math.max(rect.x, safe.x),
  );
  const overlapHeight = Math.max(
    0,
    Math.min(rect.y + rect.height, safe.y + safe.height) - Math.max(rect.y, safe.y),
  );
  const overlap = overlapWidth * overlapHeight;
  return Math.max(0, Math.min(1, (area - overlap) / area));
}

/* ------------------------------------------------------------------ */
/* Text blocks                                                         */
/* ------------------------------------------------------------------ */

export interface TextBlock {
  /** What the text says. */
  text: string;
  /** Where it sits on the 1080x1920 frame. */
  rect: Rect;
  /** Which role this block plays. */
  role: 'caption' | 'watermark' | 'disclosure';
  /** When it appears, in seconds from the start of the output. */
  t_s: number;
  /** How long it stays, in seconds. */
  duration_s: number;
}

/** Font size for a caption at 1080 wide. */
const CAPTION_FONT_SIZE = 64;
const WATERMARK_FONT_SIZE = 34;
const DISCLOSURE_FONT_SIZE = 30;

/**
 * Approximate the rendered width of a string.
 *
 * This is an estimate, not a measurement — the real measurement happens in the
 * browser when the text is drawn to a canvas. The estimate exists so the
 * layout can place a box around the text before anything is rendered.
 */
function estimateWidth(text: string, fontSize: number): number {
  // A bold sans-serif averages roughly 0.58em per character for mixed case.
  return Math.ceil(text.length * fontSize * 0.58);
}

/** Wrap a caption onto at most two lines, breaking on words. */
function wrap(text: string, maxWidth: number, fontSize: number): string[] {
  if (estimateWidth(text, fontSize) <= maxWidth) return [text];

  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateWidth(candidate, fontSize) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

/**
 * Where a caption of the given style sits.
 */
export function captionRect(
  text: string,
  style: 'bold-top' | 'bold-center' | 'lower-third',
  safeZonePct: number = SAFE_MARGIN_PCT,
): Rect {
  const safe = safeArea(safeZonePct);
  const lines = wrap(text, safe.width, CAPTION_FONT_SIZE);
  const lineHeight = Math.round(CAPTION_FONT_SIZE * 1.25);
  const textWidth = Math.max(...lines.map((l) => estimateWidth(l, CAPTION_FONT_SIZE)));
  const boxWidth = Math.min(safe.width, textWidth + 48);
  const boxHeight = lines.length * lineHeight + 28;

  let y: number;
  switch (style) {
    case 'bold-top':
      y = safe.y + 40;
      break;
    case 'lower-third':
      y = safe.y + safe.height - boxHeight - 220;
      break;
    case 'bold-center':
    default:
      y = Math.round(TARGET_HEIGHT / 2 - boxHeight / 2);
      break;
  }

  return {
    x: Math.round((TARGET_WIDTH - boxWidth) / 2),
    y: Math.round(y),
    width: boxWidth,
    height: boxHeight,
  };
}

/**
 * Where the watermark sits.
 */
export function watermarkRect(
  text: string,
  position: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left',
  safeZonePct: number = SAFE_MARGIN_PCT,
): Rect {
  const safe = safeArea(safeZonePct);
  const width = Math.min(safe.width, estimateWidth(text, WATERMARK_FONT_SIZE) + 36);
  const height = WATERMARK_FONT_SIZE + 28;

  let x: number;
  let y: number;
  switch (position) {
    case 'bottom-right':
      x = safe.x + safe.width - width;
      y = safe.y + safe.height - height - 16;
      break;
    case 'bottom-left':
      x = safe.x;
      y = safe.y + safe.height - height - 16;
      break;
    case 'top-right':
      x = safe.x + safe.width - width;
      y = safe.y + 16;
      break;
    case 'top-left':
    default:
      x = safe.x;
      y = safe.y + 16;
      break;
  }

  return { x: Math.round(x), y: Math.round(y), width, height };
}

/**
 * Where the AI disclosure sits.
 *
 * It goes at the very bottom of the frame, inside the safe area, and it is
 * present on every frame — a first-frame-only burn-in dies on a re-crop, and
 * a screenshot of any other frame would carry no disclosure.
 */
export function disclosureRect(safeZonePct: number = SAFE_MARGIN_PCT): Rect {
  const safe = safeArea(safeZonePct);
  const width = Math.min(
    safe.width,
    estimateWidth(DISCLOSURE_BURN_IN, DISCLOSURE_FONT_SIZE) + 36,
  );
  const height = DISCLOSURE_FONT_SIZE + 22;
  return {
    x: Math.round((TARGET_WIDTH - width) / 2),
    y: safe.y + safe.height - height,
    width,
    height,
  };
}

/**
 * Every text block the editor will draw, in draw order.
 *
 * The disclosure comes last so it sits above anything else at the bottom of
 * the frame — no control can remove it, because the editor always draws it.
 */
export function buildTextBlocks(plan: EditPlan): TextBlock[] {
  const blocks: TextBlock[] = [];

  for (const caption of plan.captions) {
    blocks.push({
      text: caption.text,
      rect: captionRect(caption.text, caption.style, plan.framing.safe_zone_pct),
      role: 'caption',
      t_s: caption.t_s,
      duration_s: 4.0,
    });
  }

  if (plan.watermark.enabled && plan.watermark.text.trim()) {
    blocks.push({
      text: plan.watermark.text,
      rect: watermarkRect(
        plan.watermark.text,
        plan.watermark.position,
        plan.framing.safe_zone_pct,
      ),
      role: 'watermark',
      t_s: 0,
      duration_s: Number.POSITIVE_INFINITY,
    });
  }

  blocks.push({
    text: DISCLOSURE_BURN_IN,
    rect: disclosureRect(plan.framing.safe_zone_pct),
    role: 'disclosure',
    t_s: 0,
    duration_s: Number.POSITIVE_INFINITY,
  });

  return blocks;
}

/**
 * The fraction of all text ink that falls outside the safe area.
 *
 * Weighted by area, because a big caption out of the safe zone matters more
 * than a small one. Zero means every block is inside.
 */
export function textOutsideSafeArea(blocks: TextBlock[], safeZonePct: number = SAFE_MARGIN_PCT): number {
  let totalArea = 0;
  let outsideArea = 0;

  for (const block of blocks) {
    const area = block.rect.width * block.rect.height;
    totalArea += area;
    outsideArea += area * fractionOutsideSafeArea(block.rect, safeZonePct);
  }

  if (totalArea <= 0) return 0;
  return outsideArea / totalArea;
}
