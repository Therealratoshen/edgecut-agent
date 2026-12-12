/**
 * Probe: which filters does the ffmpeg.wasm core actually have?
 *
 * This decides the whole caption strategy, so it is measured, not assumed.
 * `drawtext` needs freetype; the stock core is not guaranteed to have it.
 */
import { createFFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import { readFile } from 'node:fs/promises';

const base = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';

const ffmpeg = createFFmpeg({ logLevel: 'error' });
await ffmpeg.load({
  coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
  wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
});

const out = await ffmpeg.exec(['-filters']);
const log = ffmpeg.getLogger ? ffmpeg.getLogger() : [];

const text = Array.isArray(log)
  ? log.map((l) => (typeof l === 'object' ? l.message : String(l))).join('\n')
  : String(log);

const wanted = [
  'drawtext',
  'drawbox',
  'overlay',
  'crop',
  'scale',
  'concat',
  'trim',
  'atrim',
  'setsar',
  'format',
  'fade',
  'volume',
  'amix',
  'anullsrc',
];

console.log('=== filter availability ===');
for (const f of wanted) {
  const re = new RegExp(`^\\s*${f}\\s`, 'm');
  console.log(`${re.test(text) ? 'YES' : 'NO '}  ${f}`);
}

console.log('\n=== encoders ===');
const enc = await ffmpeg.exec(['-encoders']);
const encLog = ffmpeg.getLogger();
const encText = Array.isArray(encLog)
  ? encLog.map((l) => (typeof l === 'object' ? l.message : String(l))).join('\n')
  : String(encLog);
for (const e of ['libx264', 'libvpx', 'aac', 'libmp3lame']) {
  const re = new RegExp(`\\s${e}\\s`, 'm');
  console.log(`${re.test(encText) ? 'YES' : 'NO '}  ${e}`);
}
