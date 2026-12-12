/**
 * Record the demo video.
 *
 * Chrome's screencast API gives real frames of the real page, and the frames
 * are written as PNGs so they can be assembled into an MP4 with ffmpeg.
 *
 * The recording is of the LIVE app with the real model and the real on-device
 * render — nothing is faked, because the whole claim is that the edit
 * happens in the browser.
 */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP = process.env.APP_URL ?? 'https://edgecut-agent.vercel.app/';
const OUT_DIR = process.env.FRAME_DIR ?? '/tmp/ec_frames';
const PORT = 9488;
const WIDTH = 1600;
const HEIGHT = 900;

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'ec-rec-'));

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--headless=new',
  '--no-first-run',
  '--disable-gpu',
  '--hide-scrollbars',
  `--window-size=${WIDTH},${HEIGHT}`,
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('no debuggable page');
}

const ws = new WebSocket(await findTarget());
let nextId = 1;
const pending = new Map();
let frameIndex = 0;

ws.addEventListener('message', (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(new Error(JSON.stringify(data.error)));
    else resolve(data.result);
  }
  if (data.method === 'Page.screencastFrame') {
    const { data: base64, sessionId } = data.params;
    const name = join(OUT_DIR, `f${String(frameIndex).padStart(5, '0')}.png`);
    writeFileSync(name, Buffer.from(base64, 'base64'));
    frameIndex++;
    // Acknowledge so the next frame is sent.
    send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  }
});

await new Promise((res, rej) => {
  ws.addEventListener('open', res);
  ws.addEventListener('error', rej);
});

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`${method} timed out`)); }
    }, 300000);
  });
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? 'eval failed');
  return res.result.value;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false,
});

console.log('starting the screencast…');
await send('Page.startScreencast', { format: 'png', quality: 90, everyNthFrame: 1 });

await send('Page.navigate', { url: `${APP}?autoplay=1` });
console.log('demo running — capturing the real pipeline…');

const deadline = Date.now() + 240000;
let title = '';
while (Date.now() < deadline) {
  await sleep(2000);
  title = await evaluate('document.title');
  console.log(`  ${title}  (${frameIndex} frames)`);
  if (/Verified|Approved|Error/.test(title)) break;
}

// Hold on the verified state for a few seconds so the verdict is on screen.
await sleep(6000);

// Scroll to the verification panel so the checks are visible in the recording.
await evaluate(`document.getElementById('verification')?.scrollIntoView({behavior:'instant',block:'start'})`);
await sleep(3500);

// Then the provenance panel.
await evaluate(`document.getElementById('provenance')?.scrollIntoView({behavior:'instant',block:'start'})`);
await sleep(2500);

await send('Page.stopScreencast');
console.log(`\ncaptured ${frameIndex} frames -> ${OUT_DIR}`);
console.log(`final state: ${title}`);

ws.close();
chrome.kill();
process.exit(0);
