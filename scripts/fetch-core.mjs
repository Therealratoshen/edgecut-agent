/**
 * Fetch the ffmpeg.wasm core at BUILD time and serve it from our own origin.
 *
 * Why: the core is ~31MB. If the demo fetched it from a CDN at runtime, every
 * judge visit would pull 31MB from a third party, and a CDN hiccup or a
 * rate limit would kill the demo on the one screen that matters. Serving it
 * from our own origin removes that whole failure class — and the browser
 * caches it after the first load.
 *
 * The core is NOT committed to the repository: it is downloaded during the
 * build and gitignored, so the repo stays small for the judges who read it.
 *
 * If the download fails, the build FAILS. A deployment without the core is
 * a broken demo, and a broken demo should not look like a successful deploy.
 */

import { createWriteStream } from 'node:fs';
import { mkdir, stat, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = join(ROOT, 'public', 'ffmpeg-core');

const CORE_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';

const FILES = [
  { name: 'ffmpeg-core.js', minBytes: 100_000 },
  { name: 'ffmpeg-core.wasm', minBytes: 10_000_000 },
];

async function download(url, dest, minBytes) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`${url} -> HTTP ${response.status}`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(dest));

  const { size } = await stat(dest);
  if (size < minBytes) {
    throw new Error(`${dest} is ${size} bytes, expected at least ${minBytes}. The download was truncated.`);
  }
  return size;
}

async function main() {
  await mkdir(DEST, { recursive: true });

  for (const file of FILES) {
    const dest = join(DEST, file.name);
    try {
      const { size } = await stat(dest);
      if (size >= file.minBytes) {
        console.log(`ffmpeg core: ${file.name} already present (${(size / 1048576).toFixed(1)}MB)`);
        continue;
      }
      await rm(dest, { force: true });
    } catch {
      // not there yet
    }

    console.log(`ffmpeg core: fetching ${file.name}…`);
    const size = await download(`${CORE_BASE}/${file.name}`, dest, file.minBytes);
    console.log(`ffmpeg core: ${file.name} (${(size / 1048576).toFixed(1)}MB)`);
  }
}

main().catch((err) => {
  console.error(`\nCould not fetch the ffmpeg core: ${err.message}`);
  console.error('The demo needs it. Fix the network or pre-seed public/ffmpeg-core/, then build again.');
  process.exit(1);
});
