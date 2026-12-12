/**
 * Capture the finished demo: a full-page screenshot of the live app after
 * the pipeline has run.
 *
 * This is what the deck's demo screenshots and the video's still frames come
 * from. It waits for the real pipeline to finish — the app reports its stage
 * in the document title — and then captures the whole page.
 */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP = process.env.APP_URL ?? 'https://edgecut-agent.vercel.app/';
const OUT = process.env.OUT ?? '/tmp/edgecut-full.png';
const PORT = 9477;
const profile = mkdtempSync(join(tmpdir(), 'ec-shot-'));

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--headless=new',
  '--no-first-run',
  '--disable-gpu',
  '--hide-scrollbars',
  '--window-size=1400,2600',
  `${APP}?autoplay=1`,
], { stdio: ['ignore', 'pipe', 'pipe'] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.url.startsWith('http'));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('no debuggable page');
}

const ws = new WebSocket(await findTarget());
let nextId = 1;
const pending = new Map();

ws.addEventListener('message', (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(new Error(JSON.stringify(data.error)));
    else resolve(data.result);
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
    }, 240000);
  });
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? 'eval failed');
  return res.result.value;
}

await send('Page.enable');
await send('Runtime.enable');

console.log('waiting for the pipeline to finish…');
const deadline = Date.now() + 200000;
let title = '';
while (Date.now() < deadline) {
  await sleep(2000);
  title = await evaluate('document.title');
  console.log(`  ${title}`);
  if (/Verified|Approved|Error/.test(title)) break;
}

if (!/Verified PASS|Approved/.test(title)) {
  console.error(`did not reach a verified state: ${title}`);
}

// Let the output video and the provenance card settle.
await sleep(2500);

const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
});
writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
console.log(`\nwrote ${OUT}`);
console.log(`final state: ${title}`);

ws.close();
chrome.kill();
process.exit(0);
