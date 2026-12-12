/**
 * Scanning the SOURCE clip for a foreign platform watermark.
 *
 * This is the one check that cannot be made on our own output, because the
 * thing it looks for would have to come from the creator's original file: a
 * TikTok bug, a CapCut export mark, an Instagram Reels watermark.
 *
 * ## How it is judged
 *
 * A platform watermark is a semi-transparent overlay of TEXT AND GRAPHICS
 * sitting in a corner. Two things are true of it, and both are measured:
 *
 *  1. The corner is BRIGHTER than the rest of the frame — the overlay lifts
 *     whatever was underneath it.
 *  2. The corner has TEXTURE — hard edges from glyphs. A bright sky is also
 *     brighter than the frame, but it is smooth.
 *
 * The first version used brightness alone, and it fired on a bright sunset
 * sky: a false positive that would have blocked a perfectly good clip. The
 * texture test is what separates the two cases. Measured on real frames:
 * a smooth sky corner scores 0.000 edge density; the same corner with a
 * burned-in badge scores 0.014.
 *
 * ## Why it is a warning, not a block
 *
 * Even with the texture test this is a heuristic, and a false positive on a
 * good clip is worse than a missed watermark. So it is reported as a WARNING
 * with its measured value, and it does not by itself make a clip fail. A
 * check that blocks on something it cannot measure reliably is theatre.
 */

export interface ForeignWatermarkScan {
  /** true = a foreign watermark was found. false = none found. null = undecidable. */
  result: boolean | null;
  /** The brightest corner score, for the record. */
  score: number;
  /** The edge density of the brightest corner, for the record. */
  texture: number;
}

const CORNER_SIZE = 0.22; // fraction of each edge
const BRIGHTENING_THRESHOLD = 1.55; // corner must be this much brighter than the frame
const MIN_ABSOLUTE_DELTA = 18; // ...and at least this much brighter in absolute terms
const MIN_TEXTURE = 0.008; // ...and must have glyph-like edges, not a smooth sky
const EDGE_DELTA = 40; // luminance difference that counts as an edge

export function scanForForeignWatermark(imageData: ImageData): ForeignWatermarkScan {
  const { data, width, height } = imageData;

  const lum = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      lum[y * width + x] =
        0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
    }
  }

  // Overall frame brightness and texture, sampled on a grid.
  let total = 0;
  let count = 0;
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      total += lum[y * width + x];
      count++;
    }
  }
  if (!count) return { result: null, score: 0, texture: 0 };
  const frameMean = total / count;

  const cw = Math.max(3, Math.floor(width * CORNER_SIZE));
  const ch = Math.max(3, Math.floor(height * CORNER_SIZE));

  const corners: Array<[number, number]> = [
    [0, 0],
    [width - cw, 0],
    [0, height - ch],
    [width - cw, height - ch],
  ];

  let bestScore = 0;
  let bestTexture = 0;

  for (const [cx, cy] of corners) {
    let sum = 0;
    let n = 0;
    for (let y = cy; y < cy + ch; y++) {
      for (let x = cx; x < cx + cw; x++) {
        sum += lum[y * width + x];
        n++;
      }
    }
    if (!n) continue;
    const cornerMean = sum / n;
    const score = frameMean > 1 ? cornerMean / frameMean : 1;
    if (score <= bestScore) continue;

    // Texture: how many pixels in the corner have a hard edge.
    let strong = 0;
    let texTotal = 0;
    for (let y = cy + 1; y < cy + ch - 1; y++) {
      for (let x = cx + 1; x < cx + cw - 1; x++) {
        const gx = Math.abs(lum[y * width + x + 1] - lum[y * width + x - 1]);
        const gy = Math.abs(lum[(y + 1) * width + x] - lum[(y - 1) * width + x]);
        texTotal++;
        if (gx > EDGE_DELTA || gy > EDGE_DELTA) strong++;
      }
    }
    const texture = texTotal ? strong / texTotal : 0;

    bestScore = score;
    bestTexture = texture;
  }

  const delta = frameMean * bestScore - frameMean;

  if (
    bestScore >= BRIGHTENING_THRESHOLD &&
    delta >= MIN_ABSOLUTE_DELTA &&
    bestTexture >= MIN_TEXTURE
  ) {
    return { result: true, score: bestScore, texture: bestTexture };
  }

  return { result: false, score: bestScore, texture: bestTexture };
}

/**
 * Read a frame out of a video element onto a canvas.
 */
export async function frameToImageData(
  video: HTMLVideoElement,
  width = 320,
): Promise<ImageData | null> {
  const height = Math.max(
    2,
    Math.round((width * (video.videoHeight || 9)) / (video.videoWidth || 16)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    await new Promise<void>((resolve) => {
      if (video.readyState >= 2) {
        resolve();
        return;
      }
      const done = () => resolve();
      const timer = setTimeout(done, 8000);
      video.addEventListener('seeked', () => { clearTimeout(timer); done(); }, { once: true });
      video.addEventListener('loadeddata', () => { clearTimeout(timer); done(); }, { once: true });
      try {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
      } catch {
        clearTimeout(timer);
        done();
      }
    });

    ctx.drawImage(video, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } catch {
    return null;
  }
}
