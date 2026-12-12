/**
 * Bisect the on-device render: which step hangs?
 *
 * Each step runs with its own timeout so a hang is reported as a hang rather
 * than as an infinite wait. The steps are ordered cheapest-first, so the
 * first one that fails is the culprit.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.APP_URL ?? 'https://edgecut-agent.vercel.app/';
const PORT = 9466;
const profile = mkdtempSync(join(tmpdir(), 'ec-bisect-'));

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--headless=new',
  '--no-first-run',
  '--disable-gpu',
  '--window-size=1400,2000',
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
    }, 600000);
  });
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails));
  }
  return res.result.value;
}

await send('Page.enable');
await send('Runtime.enable');
await sleep(3000);

console.log('=== bisecting the render ===\n');

const out = await evaluate(`(async () => {
  const results = [];
  const withTimeout = (p, ms, label) => Promise.race([
    p.then(v => ({ ok: true, label, ms, value: v })),
    new Promise(r => setTimeout(() => r({ ok: false, label, ms, error: 'TIMED OUT after ' + ms + 'ms' }), ms)),
  ]);

  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/ffmpeg/ffmpeg.js';
    s.onload = res; s.onerror = () => rej(new Error('wrapper failed'));
    document.head.appendChild(s);
  });

  const toBlobURL = async (url, mime) => {
    const r = await fetch(url); const b = await r.blob();
    return URL.createObjectURL(new Blob([b], { type: mime }));
  };

  let t = performance.now();
  const coreURL = await toBlobURL('https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js', 'text/javascript');
  const wasmURL = await toBlobURL('https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.wasm', 'application/wasm');
  results.push({ label: 'fetch core blobs', ok: true, ms: Math.round(performance.now() - t) });

  const ff = new window.FFmpegWASM.FFmpeg();
  const logs = [];
  ff.on('log', ({ message }) => { if (logs.length < 80) logs.push(message); });

  t = performance.now();
  const loaded = await withTimeout(ff.load({ coreURL, wasmURL }), 90000, 'load core');
  results.push(loaded);
  if (!loaded.ok) return { results, logs };

  // write the input
  const sample = await (await fetch('/sample/sample-raw.mp4')).blob();
  t = performance.now();
  await withTimeout(ff.writeFile('input.mp4', new Uint8Array(await sample.arrayBuffer())), 30000, 'write input');
  results.push({ label: 'write input', ok: true, ms: Math.round(performance.now() - t) });

  // STEP 1 — trivial: probe the file, no filtering, no encoding
  t = performance.now();
  const s1 = await withTimeout(ff.exec(['-i', 'input.mp4', '-t', '0.5', '-f', 'null', '-']), 60000, 'exec: probe only');
  results.push(s1.ok ? { label: s1.label, ok: true, ms: s1.ms, value: s1.value } : s1);
  if (!s1.ok) return { results, logs };

  // STEP 2 — crop + scale to 9:16, no drawtext, no audio
  t = performance.now();
  const s2 = await withTimeout(ff.exec(['-i','input.mp4','-vf',"crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920,setsar=1",'-t','1','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-r','30','-y','o2.mp4']), 120000, 'exec: crop+scale');
  results.push(s2.ok ? { label: s2.label, ok: true, ms: s2.ms, value: s2.value } : s2);
  if (!s2.ok) return { results, logs };

  // STEP 3 — add drawtext with the font
  const font = new Uint8Array(await (await fetch('/fonts/Roboto-Bold.ttf')).arrayBuffer());
  await ff.writeFile('/fonts/Roboto-Bold.ttf', font);

  t = performance.now();
  const s3 = await withTimeout(ff.exec(['-i','input.mp4','-vf',"crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920,setsar=1,drawtext=fontfile=/fonts/Roboto-Bold.ttf:text='Test':fontcolor=white:fontsize=64:x=100:y=300",'-t','1','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-r','30','-y','o3.mp4']), 120000, 'exec: + drawtext');
  results.push(s3.ok ? { label: s3.label, ok: true, ms: s3.ms, value: s3.value } : s3);

  return { results, logs };
})()`);

console.log('--- steps ---');
for (const r of out.results) {
  const ms = r.ms != null ? `${r.ms}ms` : '';
  console.log(`  ${r.ok ? 'OK  ' : 'FAIL'} ${String(r.label).padEnd(28)} ${ms} ${r.error ?? ('rc=' + r.value ?? '')}`);
}
console.log('\n--- ffmpeg log (last 30) ---');
for (const l of (out.logs ?? []).slice(-30)) console.log('  ' + String(l).slice(0, 220));

ws.close();
chrome.kill();
process.exit(0);
