import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/lib/editor.ts';
let s = readFileSync(p, 'utf8');

// import the scanner
const oldImport = `import {
  INK_MIN_PIXELS,
  blobToImageData,
  findInk,
  type InkRegion,
} from './probe.ts';`;
const newImport = `import {
  INK_MIN_PIXELS,
  blobToImageData,
  findInk,
  type InkRegion,
} from './probe.ts';
import { frameToImageData, scanForForeignWatermark } from './source-scan.ts';`;
if (!s.includes(oldImport)) { console.error('IMPORT NOT FOUND'); process.exit(1); }
s = s.replace(oldImport, newImport);

// scan the source for a foreign watermark, right after the source is probed
const oldProbe = `  const sourceDuration = await probeVideo(file);
  const blocks = buildTextBlocks(plan);`;
const newProbe = `  const sourceDuration = await probeVideo(file);
  const foreignWatermark = await scanSourceForWatermark(file);
  const blocks = buildTextBlocks(plan);`;
if (!s.includes(oldProbe)) { console.error('PROBE ANCHOR NOT FOUND'); process.exit(1); }
s = s.replace(oldProbe, newProbe);

// pass it through
const oldCall = `  const facts = await measureOutput(output, plan, blocks, probe);`;
const newCall = `  const facts = await measureOutput(output, plan, blocks, probe, foreignWatermark);`;
if (!s.includes(oldCall)) { console.error('CALL ANCHOR NOT FOUND'); process.exit(1); }
s = s.replace(oldCall, newCall);

// the scanner itself
const anchor = `/**
 * Render the text layers over black and measure where the ink landed.`;
const scanFn = `/**
 * Look for a foreign platform watermark in the creator's own source clip.
 *
 * This is a property of the creator's file, not of our output — but it can be
 * measured, so it is measured rather than asserted. When the frame cannot be
 * read, the answer is null and the verifier reports it as unmeasurable, which
 * blocks. An unmeasured check is never a pass.
 */
async function scanSourceForWatermark(file: File): Promise<boolean | null> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await waitForMetadata(video, 'The clip could not be read for scanning.');

    const imageData = await frameToImageData(video);
    if (!imageData) return null;

    return scanForForeignWatermark(imageData).result;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

${anchor}`;
if (!s.includes(anchor)) { console.error('FN ANCHOR NOT FOUND'); process.exit(1); }
s = s.replace(anchor, scanFn);

writeFileSync(p, s);
console.log('source watermark scan wired in');
