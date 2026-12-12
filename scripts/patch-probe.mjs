import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/lib/editor.ts';
let s = readFileSync(p, 'utf8');

// ------------------------------------------------------------------ //
// 1. imports: bring in the probe helpers                             //
// ------------------------------------------------------------------ //
const oldImport = `import { buildTextBlocks, textOutsideSafeArea, type TextBlock } from './layout.ts';`;
const newImport = `import { buildTextBlocks, safeArea, type TextBlock } from './layout.ts';
import {
  INK_MIN_PIXELS,
  blobToImageData,
  findInk,
  type InkRegion,
} from './probe.ts';`;
if (!s.includes(oldImport)) { console.error('IMPORT NOT FOUND'); process.exit(1); }
s = s.replace(oldImport, newImport);

// ------------------------------------------------------------------ //
// 2. a probe filter: the same text layers over solid black            //
// ------------------------------------------------------------------ //
const anchor = `/**
 * Read a video file's duration and dimensions using the browser's own decoder.`;
const probeFn = `/**
 * The PROBE filter: the same text layers, over solid black.
 *
 * Rendering the text alone on black is what makes the text measurable. On a
 * black frame every lit pixel IS text, so there is no false positive from
 * bright footage and no ambiguity about what was found.
 */
function buildProbeFilter(blocks: TextBlock[]): string {
  const parts: string[] = ['color=c=black:s=1080x1920:r=30'];

  for (const block of blocks) {
    const fontSize = block.role === 'caption' ? 64 : block.role === 'watermark' ? 34 : 30;
    const fontColor = 'white';
    const padX = block.role === 'caption' ? 24 : 18;
    const padY = block.role === 'caption' ? 12 : 8;

    parts.push(
      \`drawtext=fontfile=\${FONT_PATH}:text='\${escapeFilterText(block.text)}'\` +
        \`:fontcolor=\${fontColor}:fontsize=\${fontSize}\` +
        \`:x=\${block.rect.x + padX}:y=\${block.rect.y + padY}\`,
    );
  }

  return parts.join(',');
}

/**
 * Render the text layers over black and measure where the ink landed.
 *
 * This is the measurement behind the safe-zone, brand-watermark and
 * disclosure checks. Without it those checks would be a restatement of the
 * plan rather than a look at the artefact.
 */
async function renderProbe(
  instance: FFmpegInstance,
  blocks: TextBlock[],
  safeZonePct: number,
): Promise<InkRegion> {
  await instance.writeFile('probe-black.mp4', await solidBlackFrame());

  await instance.exec([
    '-i',
    'probe-black.mp4',
    '-vf',
    buildProbeFilter(blocks),
    '-frames:v',
    '1',
    '-f',
    'image2',
    '-c:v',
    'png',
    '-y',
    'probe.png',
  ]);

  const data = await instance.readFile('probe.png');
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as unknown as ArrayBufferLike);
  const imageData = await blobToImageData(new Blob([bytes], { type: 'image/png' }));

  // The region for each block, expanded a little so antialiased edges at the
  // boundary still count.
  const regions: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const block of blocks) {
    const key = block.role === 'caption' ? \`caption_\${block.t_s.toFixed(2)}\` : block.role;
    if (regions[key]) continue;
    regions[key] = {
      x: Math.max(0, block.rect.x - 8),
      y: Math.max(0, block.rect.y - 8),
      width: block.rect.width + 16,
      height: block.rect.height + 16,
    };
  }

  const safe = safeArea(safeZonePct);
  return findInk(imageData, regions, safe);
}

/**
 * A one-frame black video, written into the wasm filesystem.
 *
 * It is a tiny valid MP4 so ffmpeg can decode it without a lavfi device.
 */
async function solidBlackFrame(): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the measurement frame.');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 1080, 1920);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the measurement frame.'))), 'image/png');
  });

  // ffmpeg reads the PNG fine as an input.
  return new Uint8Array(await blob.arrayBuffer());
}

${anchor}`;
if (!s.includes(anchor)) { console.error('ANCHOR NOT FOUND'); process.exit(1); }
s = s.replace(anchor, probeFn);

writeFileSync(p, s);
console.log('patched probe render into editor');
