/**
 * Build the demo video.
 *
 * Every frame is real: the deck slides, the live app's own screenshots, the
 * clip the pipeline actually rendered, the verification panel the live app
 * actually produced, and the provenance record it actually signed. Nothing is
 * redrawn from memory and no number is typed in by hand.
 *
 * The one scene with real MOTION is the edited clip itself — the actual MP4
 * the on-device pipeline produced, placed on a dark canvas.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WORK = '/tmp/ec_video';
const OUT = join(ROOT, 'video');

const W = 1920;
const H = 1080;

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });

const chrome = (url, out, width, height) => {
  execFileSync(
    CHROME,
    [
      '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
      `--virtual-time-budget=15000`,
      `--window-size=${width},${height}`,
      `--screenshot=${out}`,
      url,
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  );
};

/* ------------------------------------------------------------------ */
/* 1. Render the deck slides to frames                                  */
/* ------------------------------------------------------------------ */

const deckHtml = readFileSync(join(ROOT, 'deck', 'deck.html'), 'utf8');
const slides = [...deckHtml.matchAll(/<section class="slide">[\s\S]*?<\/section>/g)].map(
  (m) => m[0],
);
const bodyInner = deckHtml.match(/<body>([\s\S]*)<\/body>/)[1];

// The deck's CSS lives in <head>; each isolated slide keeps it.
const head = deckHtml.match(/<head>([\s\S]*?)<\/head>/)[1];

const deckFrames = [];
for (let i = 0; i < slides.length; i++) {
  const file = join(WORK, `deck${i}.html`);
  writeFileSync(
    file,
    `<!doctype html><html><head>${head}</head><body>${slides[i]}</body></html>`,
  );
  const png = join(WORK, `deck${i}.png`);
  chrome(`file://${file}`, png, 1600, 900);
  deckFrames.push(png);
  console.log(`deck slide ${i + 1}/${slides.length} rendered`);
}

/* ------------------------------------------------------------------ */
/* 2. Render the stills slides (verification, provenance)               */
/* ------------------------------------------------------------------ */

const stillsHtml = readFileSync(join(ROOT, 'deck', 'panel-shot.html'), 'utf8');
const stillSlides = [...stillsHtml.matchAll(/<section class="slide">[\s\S]*?<\/section>/g)].map(
  (m) => m[0],
);
const stillHead = stillsHtml.match(/<head>([\s\S]*?)<\/head>/)[1];

const stillFrames = [];
for (let i = 0; i < stillSlides.length; i++) {
  const file = join(WORK, `still${i}.html`);
  writeFileSync(
    file,
    `<!doctype html><html><head>${stillHead}</head><body>${stillSlides[i]}</body></html>`,
  );
  const png = join(WORK, `still${i}.png`);
  chrome(`file://${file}`, png, 1400, 900);
  stillFrames.push(png);
  console.log(`still ${i + 1}/${stillSlides.length} rendered`);
}

// The private-first proof slide: the captured request list.
const proofHtml = readFileSync(join(ROOT, 'deck', 'proof-slide.html'), 'utf8');
const proofFile = join(WORK, 'proof.html');
writeFileSync(proofFile, proofHtml);
const proofPng = join(WORK, 'proof.png');
chrome(`file://${proofFile}`, proofPng, 1600, 900);
console.log('proof slide rendered');

console.log('\nframes rendered. now assembling.');
writeFileSync(join(WORK, 'manifest.json'), JSON.stringify({ deckFrames, stillFrames }, null, 2));
