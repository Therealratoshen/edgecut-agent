import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/lib/editor.ts';
let s = readFileSync(p, 'utf8');

const startMark = 'async function measureOutput(';
const endMark = '  } finally {\n    URL.revokeObjectURL(url);\n  }\n}';

const start = s.indexOf(startMark);
const end = s.indexOf(endMark, start);
if (start < 0 || end < 0) {
  console.error('BOUNDS NOT FOUND');
  process.exit(1);
}

const replacement = `async function measureOutput(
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
    const textOutsideSafeZone = probe.total > 0 ? probe.outside / probe.total : 0;

    return {
      width,
      height,
      durationSeconds,
      // A foreign platform watermark would have to come from the creator's
      // own source footage. This app never adds one and never inspects the
      // original beyond the frame it renders, so the honest answer is that
      // it cannot be measured here — and an unmeasured fact is never a pass.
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

s = s.slice(0, start) + replacement + s.slice(end + endMark.length);
writeFileSync(p, s);
console.log('measureOutput replaced with the measuring version');
