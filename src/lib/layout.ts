/**
 * Layout — where every piece of on-screen text lands.
 *
 * This module computes the geometry of captions, the watermark and the AI
 * disclosure on the 1080x1920 frame. It is deliberately pure: no canvas, no
 * ffmpeg, no DOM. The only thing it asks the outside world is the measured
 * width of a string, which comes from the same font file the renderer burns
 * in — so the layout and the render agree.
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
import { fitFontSize, measureTextWidth } from './text-metrics.ts';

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
  /** The font size this block is actually rendered at. */
  fontSize: number;
}

/** Nominal font size for a caption at 1080 wide. */
const CAPTION_FONT_SIZE = 64;
const WATERMARK_FONT_SIZE = 34;
const DISCLOSURE_FONT_SIZE = 30;

/**
 * Line height as a multiple of the font size.
 *
 * Measured against Roboto Bold: at fontsize=64 the cap height is 46px and a
 * descender adds roughly 13px, so 1.25em of line box holds the glyphs with
 * room to spare.
 */
const LINE_HEIGHT_RATIO = 1.35;

/**
 * ffmpeg's drawtext y is the TOP of the glyph box, not the baseline.
 *
 * Measured: fontfile=Roboto-Bold.ttf, fontsize=64, y=500 puts the ink in
 * rows 500..545. An earlier version assumed a baseline and added an 0.8em
 * ascent offset, which pushed every caption and the AI disclosure down into
 * the unsafe margin — and the verifier caught it, correctly, at 5.8% of text
 * outside the safe area.
 */
const GLYPH_TOP_INSET = 1;

/** Horizontal padding inside a caption's background box. */
const CAPTION_PAD_X = 24;
const CAPTION_PAD_Y = 14;

/**
 * Wrap a caption onto at most two lines, breaking on words.
 */
function wrap(text: string, maxWidth: number, fontSize: number): string[] {
  if (measureTextWidth(text, fontSize) <= maxWidth) return [text];

  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTextWidth(candidate, fontSize) <= maxWidth || !current) {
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
 * Where a caption of the given style sits, and how big it is.
 *
 * The font size is chosen so the longest line fits the safe area's width. A
 * caption that does not fit is shrunk, not clipped.
 */
export function captionLayout(
  text: string,
  style: 'bold-top' | 'bold-center' | 'lower-third',
  safeZonePct: number = SAFE_MARGIN_PCT,
): { rect: Rect; fontSize: number; lines: string[] } {
  const safe = safeArea(safeZonePct);

  // Leave room for the background box's own padding.
  const usableWidth = safe.width - CAPTION_PAD_X * 2;

  const fontSize = fitFontSize(text, CAPTION_FONT_SIZE, usableWidth);
  const lines = wrap(text, usableWidth, fontSize);

  const textWidth = Math.max(...lines.map((l) => measureTextWidth(l, fontSize)));
  const boxWidth = Math.min(safe.width, textWidth + CAPTION_PAD_X * 2);
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  const boxHeight = lines.length * lineHeight + CAPTION_PAD_Y * 2;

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
    rect: {
      x: Math.round((TARGET_WIDTH - boxWidth) / 2),
      y: Math.round(y),
      width: boxWidth,
      height: boxHeight,
    },
    fontSize,
    lines,
  };
}

/**
 * Where the watermark sits.
 */
export function watermarkLayout(
  text: string,
  position: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left',
  safeZonePct: number = SAFE_MARGIN_PCT,
): { rect: Rect; fontSize: number } {
  const safe = safeArea(safeZonePct);
  const fontSize = Math.min(
    WATERMARK_FONT_SIZE,
    fitFontSize(text, WATERMARK_FONT_SIZE, safe.width - 40, 16),
  );
  const width = Math.min(safe.width, measureTextWidth(text, fontSize) + 36);
  const height = Math.round(fontSize * LINE_HEIGHT_RATIO) + 16;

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

  return { rect: { x: Math.round(x), y: Math.round(y), width, height }, fontSize };
}

/**
 * Where the AI disclosure sits.
 *
 * It goes at the very bottom of the frame, inside the safe area, and it is
 * present on every frame — a first-frame-only burn-in dies on a re-crop, and
 * a screenshot of any other frame would carry no disclosure.
 */
export function disclosureLayout(safeZonePct: number = SAFE_MARGIN_PCT): {
  rect: Rect;
  fontSize: number;
} {
  const safe = safeArea(safeZonePct);
  const fontSize = Math.min(
    DISCLOSURE_FONT_SIZE,
    fitFontSize(DISCLOSURE_BURN_IN, DISCLOSURE_FONT_SIZE, safe.width - 40, 16),
  );
  const width = Math.min(safe.width, measureTextWidth(DISCLOSURE_BURN_IN, fontSize) + 36);
  const height = Math.round(fontSize * LINE_HEIGHT_RATIO) + 12;
  return {
    rect: {
      x: Math.round((TARGET_WIDTH - width) / 2),
      y: safe.y + safe.height - height,
      width,
      height,
    },
    fontSize,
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
    const { rect, fontSize } = captionLayout(
      caption.text,
      caption.style,
      plan.framing.safe_zone_pct,
    );
    blocks.push({
      text: caption.text,
      rect,
      role: 'caption',
      t_s: caption.t_s,
      duration_s: 4.0,
      fontSize,
    });
  }

  if (plan.watermark.enabled && plan.watermark.text.trim()) {
    const { rect, fontSize } = watermarkLayout(
      plan.watermark.text,
      plan.watermark.position,
      plan.framing.safe_zone_pct,
    );
    blocks.push({
      text: plan.watermark.text,
      rect,
      role: 'watermark',
      t_s: 0,
      duration_s: Number.POSITIVE_INFINITY,
      fontSize,
    });
  }

  const disclosure = disclosureLayout(plan.framing.safe_zone_pct);
  blocks.push({
    text: DISCLOSURE_BURN_IN,
    rect: disclosure.rect,
    role: 'disclosure',
    t_s: 0,
    duration_s: Number.POSITIVE_INFINITY,
    fontSize: disclosure.fontSize,
  });

  return blocks;
}

/**
 * The fraction of all text ink that falls outside the safe area.
 *
 * Weighted by area, because a big caption out of the safe zone matters more
 * than a small one. Zero means every block is inside.
 */
export function textOutsideSafeArea(
  blocks: TextBlock[],
  safeZonePct: number = SAFE_MARGIN_PCT,
): number {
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

/**
 * The drawtext offsets for a block.
 *
 * ffmpeg's drawtext x/y is the LEFT BASELINE. The layout rect is a box with
 * padding, so the baseline has to be pulled up by the ascent and in by the
 * padding to land the glyphs inside the box.
 */
export function drawtextPosition(block: TextBlock): { x: number; y: number } {
  const isCaption = block.role === 'caption';
  const padX = isCaption ? CAPTION_PAD_X : 18;
  const padY = isCaption ? CAPTION_PAD_Y : 8;
  return {
    // The 1px accounts for the font's own left side bearing.
    x: block.rect.x + padX + GLYPH_TOP_INSET,
    y: block.rect.y + padY,
  };
}
