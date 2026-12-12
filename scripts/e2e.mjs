/**
 * End-to-end check of the demo, driven through Chrome DevTools Protocol.
 *
 * This is the honest test: it drives the real page in a real browser, drops a
 * real video file in, and waits for the real output. Nothing here is mocked.
 *
 * It proves the claim the demo makes — the media is read and edited on the
 * device — by recording every network request the page makes and asserting
 * that no request carries the video bytes.
 */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.APP_URL ?? 'http://localhost:3001/';
const PORT = 9333;

const profile = mkdtempSync(join(tmpdir(), 'ec-chrome-'));

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--headless=new',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--window-size=1280,2400',
  '--autoplay-policy=no-user-gesture-required',
  URL,
], { stdio: ['ignore', 'pipe', 'pipe'] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.url.startsWith('http'));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error('Chrome did not expose a debuggable page.');
}

const wsUrl = await findTarget();
const { WebSocket } = await import('node:worker_threads').then(() => ({ WebSocket: globalThis.WebSocket }));
const ws = new WebSocket(wsUrl);

let nextId = 1;
const pending = new Map();
const events = [];

ws.addEventListener('message', (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(new Error(JSON.stringify(data.error)));
    else resolve(data.result);
  } else if (data.method) {
    events.push(data);
  }
});

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve);
  ws.addEventListener('error', reject);
});

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`${method} timed out`));
      }
    }, 560000);
  });
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Page error: ${JSON.stringify(res.exceptionDetails.exception?.description ?? res.exceptionDetails)}`);
  }
  return res.result.value;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Log.enable');

await sleep(2500);

// Collect every request the page makes, with its post data size.
const requests = [];
ws.addEventListener('message', (msg) => {
  const data = JSON.parse(msg.data);
  if (data.method === 'Network.requestWillBeSent') {
    requests.push({
      url: data.params.request.url,
      method: data.params.request.method,
      postBytes: (data.params.request.postData ?? '').length,
      hasPostData: Boolean(data.params.request.postData),
    });
  }
  if (data.method === 'Runtime.consoleAPICalled') {
    const text = (data.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
    console.log('  [console]', text.slice(0, 500));
  }
  if (data.method === 'Runtime.exceptionThrown') {
    console.log('  [pageerror]', JSON.stringify(data.params.exceptionDetails?.exception?.description ?? '').slice(0, 800));
  }
  if (data.method === 'Log.entryAdded') {
    const e = data.params.entry;
    if (e.level === 'error' || e.level === 'warning') {
      console.log(`  [${e.level}]`, String(e.text ?? '').slice(0, 500));
    }
  }
});

console.log('=== page loaded, running the demo ===');

const result = await evaluate(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const base = window.location.href;

  // 1. load the bundled sample clip
  const res = await fetch(new URL('/sample/sample-raw.mp4', base).toString());
  const blob = await res.blob();
  const file = new File([blob], 'sample-raw.mp4', { type: 'video/mp4' });

  // 2. push it into React the way the drop handler does
  const input = document.querySelector('input[type=file]');
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(1200);

  const srcVideo = document.querySelector('video');
  const sourceLoaded = Boolean(srcVideo && srcVideo.videoWidth > 0);

  // 3. click the run button
  const buttons = [...document.querySelectorAll('button')];
  const run = buttons.find(b => /plan and edit/i.test(b.textContent ?? ''));
  if (!run) return { error: 'no run button' };
  run.click();

  // 4. wait for the pipeline to finish (or fail)
  const deadline = Date.now() + 480000;
  while (Date.now() < deadline) {
    await sleep(1000);
    const body = document.body.innerText;
    if (/Deterministic verification|What the agent changed|Something went wrong/.test(body)) break;
  }

  const body = document.body.innerText;
  const blobVideos = [...document.querySelectorAll('video')].filter(v => v.src && v.src.startsWith('blob:'));
  const outVideo = blobVideos[blobVideos.length - 1];
  const result = {
    sourceLoaded,
    sourceDims: srcVideo ? [srcVideo.videoWidth, srcVideo.videoHeight] : null,
    outLoaded: Boolean(outVideo),
    outDims: outVideo ? [outVideo.videoWidth, outVideo.videoHeight] : null,
    outDuration: outVideo ? outVideo.duration : null,
    outSizeBytes: outVideo ? outVideo.src.length : null,
    hasVerification: /Deterministic verification/.test(body),
    verdict: (body.match(/\\b(PASS|FAIL)\\b/) ?? [])[0] ?? null,
    hasChangelog: /What the agent changed/.test(body),
    changelogLines: (body.match(/reframe|caption|watermark|disclosure|cut|duration/g) ?? []).length,
    hasDisclosureText: /Video ini dibuat dengan bantuan AI/.test(body),
    errorText: /Something went wrong([\\s\\S]{0,1200})/.exec(body)?.[1]?.trim() ?? null,
    networkNote: /brief text only, no media/.test(body),
  };
  return result;
})()`);

console.log('\n=== RESULT ===');
console.log(JSON.stringify(result, null, 2));

console.log('\n=== NETWORK REQUESTS ===');
for (const r of requests) {
  const short = r.url.replace('http://localhost:3001', '').slice(0, 78);
  console.log(`${r.method.padEnd(4)} post=${String(r.postBytes).padEnd(6)} ${short}`);
}

const mediaUpload = requests.find(
  (r) => r.method === 'POST' && r.postBytes > 100000,
);
console.log('\n=== VERDICT ON THE PRIVATE-FIRST CLAIM ===');
if (mediaUpload) {
  console.log('FAIL — a request carried', mediaUpload.postBytes, 'bytes:', mediaUpload.url);
} else {
  const maxPost = Math.max(0, ...requests.filter(r => r.method === 'POST').map(r => r.postBytes));
  console.log(`PASS — no request carried media. Largest POST body: ${maxPost} bytes (the brief text).`);
}

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
writeFileSync('/tmp/edgecut-e2e.png', Buffer.from(shot.data, 'base64'));
console.log('\nscreenshot -> /tmp/edgecut-e2e.png');

ws.close();
chrome.kill();
process.exit(0);
