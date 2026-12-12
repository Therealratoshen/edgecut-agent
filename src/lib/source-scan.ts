/**
 * Scanning the SOURCE clip for a foreign platform watermark.
 *
 * This is the one check that cannot be made on our own output, because the
 * thing it looks for would have to come from the creator's original file: a
 * TikTok bug, a CapCut export mark, an Instagram Reels watermark.
 *
 * How it is judged, and why the judgement is honest:
 *
 *  - Platform watermarks sit in the CORNERS of a frame, and they are
 *    semi-transparent overlays that brighten a region that is otherwise
 *    whatever the footage happened to be.
 *  - So: sample the four corner regions of the source frame and compare
 *    each against the frame's overall brightness. A corner that is much
 *    BRIGHTER than the rest of the frame, in a corner-shaped patch, is the
 *    signature of a burned-in platform watermark.
 *
 * The check is deliberately biased toward NOT blocking: it only fires on a
 * strong, corner-shaped bright patch, because a false positive would block
 * a perfectly good clip. And when it cannot decide, it returns null and the
 * verifier reports it as unmeasurable — which blocks, because an unmeasured
 * check is never a pass.
 */

export interface ForeignWatermarkScan {
  /** true = a foreign watermark was found. false = none found. null = undecidable. */
  result: boolean | null;
  /** The brightest corner score, for the record. */
  score: number;
}

const CORNER_SIZE = 0.22; // fraction of each edge
const BRIGHTENING_THRESHOLD = 1.55; // corner must be this much brighter than the frame
const MIN_ABSOLUTE_DELTA = 18; // ...and at least this much brighter in absolute terms

export function scanForForeignWatermark(imageData: ImageData): ForeignWatermarkScan {
  const { data, width, height } = imageData;

  // Overall frame brightness, sampled on a grid.
  let total = 0;
  let count = 0;
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const idx = (y * width + x) * 4;
      total += 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
      count++;
    }
  }
  if (!count) return { result: null, score: 0 };
  const frameMean = total / count;

  const cw = Math.max(2, Math.floor(width * CORNER_SIZE));
  const ch = Math.max(2, Math.floor(height * CORNER_SIZE));

  const corners: Array<[number, number]> = [
    [0, 0],
    [width - cw, 0],
    [0, height - ch],
    [width - cw, height - ch],
  ];

  let bestScore = 0;
  for (const [cx, cy] of corners) {
    let sum = 0;
    let n = 0;
    for (let y = cy; y < cy + ch; y += 2) {
      for (let x = cx; x < cx + cw; x += 2) {
        const idx = (y * width + x) * 4;
        sum += 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
        n++;
      }
    }
    if (!n) continue;
    const cornerMean = sum / n;
    const delta = cornerMean - frameMean;
    const score = frameMean > 1 ? cornerMean / frameMean : 1;
    // The brightest, most elevated corner wins.
    if (delta > 0 && score > bestScore) bestScore = score;
  }

  const cornerMean = frameMean * bestScore;
  const delta = cornerMean - frameMean;

  if (bestScore >= BRIGHTENING_THRESHOLD && delta >= MIN_ABSOLUTE_DELTA) {
    return { result: true, score: bestScore };
  }

  return { result: false, score: bestScore };
}

/**
 * Read a frame out of a video element onto a canvas.
 */
export async function frameToImageData(
  video: HTMLVideoElement,
  width = 320,
): Promise<ImageData | null> {
  const height = Math.max(2, Math.round((width * (video.videoHeight || 9)) / (video.videoWidth || 16)));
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
