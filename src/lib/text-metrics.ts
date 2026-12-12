/**
 * Text measurement — the real advance width, from the real font.
 *
 * The first version of the layout estimated the width of a string from its
 * character count. It was wrong: the estimate was narrower than the actual
 * Roboto Bold glyphs, so a long caption ran past the right edge of the safe
 * area and the verifier — correctly — reported that 5.8% of the text was
 * outside it.
 *
 * So the width is MEASURED, using the same font file the renderer burns in,
 * through the browser's own font engine. The layout and the render then
 * agree, because they use the same metrics.
 *
 * The font is loaded once as a `FontFace`, so the canvas measures it with
 * exactly the glyphs ffmpeg will draw.
 */

const FONT_URL = '/fonts/Roboto-Bold.ttf';
const FONT_FAMILY = 'EdgeCutRoboto';

let fontPromise: Promise<void> | null = null;

/** Load the render font into the browser's font engine. */
export async function loadRenderFont(): Promise<void> {
  if (fontPromise) return fontPromise;

  fontPromise = (async () => {
    const face = new FontFace(FONT_FAMILY, `url(${FONT_URL})`, { weight: '700' });
    await face.load();
    document.fonts.add(face);
  })();

  try {
    await fontPromise;
  } catch (err) {
    fontPromise = null;
    throw err;
  }
}

let measureCtx: CanvasRenderingContext2D | null = null;

/**
 * The rendered width of a string, in pixels, at the given font size.
 *
 * Falls back to a conservative estimate if the font has not loaded yet. The
 * fallback is deliberately WIDER than the old estimate, so an unloaded font
 * produces a safe (too-wide) box rather than an overflowing one.
 */
export function measureTextWidth(text: string, fontSize: number): number {
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }

  if (measureCtx) {
    measureCtx.font = `700 ${fontSize}px ${FONT_FAMILY}, Roboto, sans-serif`;
    const width = measureCtx.measureText(text).width;
    if (width > 0) return Math.ceil(width);
  }

  // Conservative fallback: 0.66em per character, which is close to Roboto
  // Bold's uppercase average and errs wide.
  return Math.ceil(text.length * fontSize * 0.66);
}

/**
 * The font size that fits a string inside a maximum width.
 *
 * A caption that is too long is shrunk rather than clipped — a clipped
 * caption is a defect the safe-zone check would not catch.
 */
export function fitFontSize(
  text: string,
  desiredSize: number,
  maxWidth: number,
  minSize = 24,
): number {
  let size = desiredSize;
  while (size > minSize && measureTextWidth(text, size) > maxWidth) {
    size -= 2;
  }
  return size;
}
