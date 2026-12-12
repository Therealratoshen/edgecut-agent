import { readFileSync, writeFileSync } from 'node:fs';

const p = 'src/lib/editor.ts';
let s = readFileSync(p, 'utf8');

// use the shared layout helpers and the measured font sizes
const oldImport = `import { buildTextBlocks, safeArea, type TextBlock } from './layout.ts';`;
const newImport = `import {
  buildTextBlocks,
  drawtextPosition,
  safeArea,
  type TextBlock,
} from './layout.ts';
import { loadRenderFont } from './text-metrics.ts';`;
if (!s.includes(oldImport)) { console.error('IMPORT NOT FOUND'); process.exit(1); }
s = s.replace(oldImport, newImport);

// the drawtext filter now uses the block's measured font size and position
const oldDraw = `  blocks.forEach((block) => {
    const isInfinite = !Number.isFinite(block.duration_s);
    const enable = isInfinite
      ? ''
      : \`:enable='between(t\\\\,\${block.t_s.toFixed(3)}\\\\,\${(block.t_s + block.duration_s).toFixed(3)})'\`;

    const fontSize = block.role === 'caption' ? 64 : block.role === 'watermark' ? 34 : 30;
    const box = block.role === 'caption' ? ':box=1:boxcolor=black@0.55:boxborderw=14' : '';
    const fontColor = block.role === 'disclosure' ? 'white@0.92' : 'white';
    const padX = block.role === 'caption' ? 24 : 18;
    const padY = block.role === 'caption' ? 12 : 8;

    parts.push(
      \`drawtext=fontfile=\${FONT_PATH}:text='\${escapeFilterText(block.text)}'\` +
        \`:fontcolor=\${fontColor}:fontsize=\${fontSize}\` +
        \`:x=\${block.rect.x + padX}:y=\${block.rect.y + padY}\${box}\${enable}\`,
    );
  });`;

const newDraw = `  blocks.forEach((block) => {
    const isInfinite = !Number.isFinite(block.duration_s);
    const enable = isInfinite
      ? ''
      : \`:enable='between(t\\\\,\${block.t_s.toFixed(3)}\\\\,\${(block.t_s + block.duration_s).toFixed(3)})'\`;

    const box = block.role === 'caption' ? ':box=1:boxcolor=black@0.55:boxborderw=14' : '';
    const fontColor = block.role === 'disclosure' ? 'white@0.92' : 'white';
    const { x, y } = drawtextPosition(block);

    parts.push(
      \`drawtext=fontfile=\${FONT_PATH}:text='\${escapeFilterText(block.text)}'\` +
        \`:fontcolor=\${fontColor}:fontsize=\${block.fontSize}\` +
        \`:x=\${x}:y=\${y}\${box}\${enable}\`,
    );
  });`;

if (!s.includes(oldDraw)) {
  console.error('DRAWTEXT ANCHOR NOT FOUND');
  process.exit(1);
}
s = s.replace(oldDraw, newDraw);

// the probe filter must use the same measured sizes and positions
const oldProbeDraw = `  for (const block of blocks) {
    const fontSize = block.role === 'caption' ? 64 : block.role === 'watermark' ? 34 : 30;
    const fontColor = 'white';
    const padX = block.role === 'caption' ? 24 : 18;
    const padY = block.role === 'caption' ? 12 : 8;

    parts.push(
      \`drawtext=fontfile=\${FONT_PATH}:text='\${escapeFilterText(block.text)}'\` +
        \`:fontcolor=\${fontColor}:fontsize=\${fontSize}\` +
        \`:x=\${block.rect.x + padX}:y=\${block.rect.y + padY}\`,
    );
  }`;

const newProbeDraw = `  for (const block of blocks) {
    const { x, y } = drawtextPosition(block);
    parts.push(
      \`drawtext=fontfile=\${FONT_PATH}:text='\${escapeFilterText(block.text)}'\` +
        \`:fontcolor=white:fontsize=\${block.fontSize}\` +
        \`:x=\${x}:y=\${y}\`,
    );
  }`;

if (!s.includes(oldProbeDraw)) {
  console.error('PROBE DRAW ANCHOR NOT FOUND');
  process.exit(1);
}
s = s.replace(oldProbeDraw, newProbeDraw);

// the font must be loaded into the browser's font engine BEFORE the layout
// is computed, so the measured widths are the real ones
const oldBlocks = `  const sourceDuration = await probeVideo(file);
  const foreignWatermark = await scanSourceForWatermark(file);
  const blocks = buildTextBlocks(plan);`;
const newBlocks = `  // The layout is measured against the real font, so the font has to be
  // in the browser's font engine first.
  await loadRenderFont();

  const sourceDuration = await probeVideo(file);
  const foreignWatermark = await scanSourceForWatermark(file);
  const blocks = buildTextBlocks(plan);`;
if (!s.includes(oldBlocks)) { console.error('BLOCKS ANCHOR NOT FOUND'); process.exit(1); }
s = s.replace(oldBlocks, newBlocks);

writeFileSync(p, s);
console.log('editor now uses measured layout');
