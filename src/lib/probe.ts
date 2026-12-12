/**
 * Measuring the rendered text, from pixels.
 *
 * The verifier's job is to measure the artefact, not to restate the plan.
 * "The plan asked for a watermark, so a watermark is present" is an
 * assertion; the bytes in the file are the evidence.
 *
 * How it is measured:
 *
 *  1. A PROBE frame is rendered — the same text layers, over solid black.
 *     On black, every lit pixel IS text, so there is no ambiguity and no
 *     false positive from the source footage.
 *  2. The probe is read back into a canvas and the ink is located.
 *  3. Each text block is confirmed by counting ink inside its own region,
 *     and the safe-zone check is computed from where the ink actually landed,
 *     not from where the layout intended to put it.
 *
 * The probe costs one extra cheap frame. It buys checks that are true
 * measurements instead of echoes.
 */

/** A pixel counts as ink above this luminance on a black background. */
const INK_THRESHOLD = 40;

export interface InkRegion {
  /** Total lit pixels found. */
  total: number;
  /** Lit pixels outside the safe area. */
  outside: number;
  /** Lit pixels inside each named region's rectangle. */
  perRegion: Record<string, number>;
  /**
   * The bounding box of ALL the ink found — where the text actually landed,
   * not where the layout intended to put it.
   *
   * This is what the safe-zone check is computed from. Using the layout rect
   * instead would make the check a restatement of the layout.
   */
  inkBounds: { x: number; y: number; width: number; height: number } | null;
}

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Find the ink in a rendered frame.
 *
 * The frame must be a solid-black probe render — that is what makes "lit
 * pixel" mean "text" rather than "bright part of the footage".
 */
export function findInk(
  imageData: ImageData,
  regions: Record<string, RectLike>,
  safeArea: RectLike,
): InkRegion {
  const { data, width, height } = imageData;
  let total = 0;
  let outside = 0;
  const perRegion: Record<string, number> = {};
  for (const key of Object.keys(regions)) perRegion[key] = 0;

  // The ink's own bounding box, measured.
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Luminance of the pixel, ignoring alpha (the probe is opaque).
      const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
      if (lum < INK_THRESHOLD) continue;

      total++;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const insideSafe =
        x >= safeArea.x &&
        x <= safeArea.x + safeArea.width &&
        y >= safeArea.y &&
        y <= safeArea.y + safeArea.height;
      if (!insideSafe) outside++;

      for (const [key, rect] of Object.entries(regions)) {
        if (
          x >= rect.x &&
          x <= rect.x + rect.width &&
          y >= rect.y &&
          y <= rect.y + rect.height
        ) {
          perRegion[key]++;
          break;
        }
      }
    }
  }

  const inkBounds =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  return { total, outside, perRegion, inkBounds };
}

/** A region counts as holding text if it has this many lit pixels. */
export const INK_MIN_PIXELS = 12;

/** Load a PNG blob into an ImageData on a canvas. */
export async function blobToImageData(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not read the rendered frame back.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
