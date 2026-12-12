import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/lib/editor.ts';
let s = readFileSync(p, 'utf8');

// ------------------------------------------------------------------ //
// 1. The watermark check means "a FOREIGN platform watermark is       //
//    present" — a defect. Our own brand watermark is not a defect.     //
//    Rename the fact so the two can never be confused again.          //
// ------------------------------------------------------------------ //

const oldFact = `  /** Whether a visible watermark is present. */
  hasWatermark?: boolean | null;`;

const newFact = `  /**
   * Whether a watermark from ANOTHER platform is present in the source.
   *
   * This is a defect — a TikTok bug on a Reel marks the video as already
   * published elsewhere. It is NOT the brand watermark this app burns in:
   * that one is wanted, and it is verified separately by \`hasBrandWatermark\`.
   */
  hasForeignWatermark?: boolean | null;
  /**
   * Whether the brand watermark the plan asked for is actually present in
   * the rendered output, measured from the pixels of the output.
   */
  hasBrandWatermark?: boolean | null;`;

if (!s.includes(oldFact)) {
  console.error('FACT ANCHOR NOT FOUND');
  process.exit(1);
}
s = s.replace(oldFact, newFact);

// ------------------------------------------------------------------ //
// 2. Replace measureOutput with a version that MEASURES.              //
// ------------------------------------------------------------------ //

const oldMeasureStart = `async function measureOutput(
  output: Blob,
  plan: EditPlan,
  blocks: TextBlock[],
): Promise<MediaFacts> {`;

const oldMeasureEnd = `  } finally {
    URL.revokeObjectURL(url);
  }
}`;

const startIdx = s.indexOf(oldMeasureStart);
if (startIdx < 0) {
  console.error('MEASURE START NOT FOUND');
  process.exit(1);
}
const endIdx = s.indexOf(oldMeasureEnd, startIdx);
if (endIdx < 0) {
  console.error('MEASURE END NOT FOUND');
  process.exit(1);
}

const newMeasure = `async function measureOutput(
  output: Blob,
  plan: EditPlan,
  blocks: TextBlock[],
  probe: InkRegion,
): Promise<MediaFacts> {
  const url = URL.createObjectURL(output);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await waitForMetadata(video, 'The rendered output could not be read back.');

    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const durationSeconds = Number.isFinite(video.duration) ? video.duration : 0;

    // Letterbox detection: a correctly cropped 9:16 frame fills edge to
    // edge. We sample the rendered frame and look for uniform black bands.
    const hasLetterbox = await detectLetterbox(video);

    // The text facts come from the PROBE render — the same text layers over
    // solid black, so every lit pixel is text and nothing else. They are
    // measurements of what was rendered, not a restatement of the plan.
    const hasDisclosure = (probe.perRegion.disclosure ?? 0) >= INK_MIN_PIXELS;
    const hasBrandWatermark = (probe.perRegion.watermark ?? 0) >= INK_MIN_PIXELS;

    // The fraction of text that landed outside the safe area, measured from
    // where the ink actually is.
    const textOutsideSafeZone =
      probe.total > 0 ? probe.outside / probe.total : 0;

    return {
      width,
      height,
      durationSeconds,
      // A foreign platform watermark would have to come from the creator's
      // own source footage. This app never adds one, and the source is the
      // creator's file — so the honest answer is that this cannot be
      // measured on-device, and an unmeasured fact is never a pass.
      hasForeignWatermark: null,
      hasBrandWatermark,
      hasLetterbox,
      textOutsideSafeZone,
      hasDisclosure,
      targetAspect: '9:16',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}`;

s = s.slice(0, startIdx) + newMeasure + s.slice(endIdx + oldMeasureEnd.length);

writeFileSync(p, s);
console.log('patched measureOutput + watermark semantics');
