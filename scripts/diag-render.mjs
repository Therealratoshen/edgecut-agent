/**
 * Diagnose the on-device render.
 *
 * Two questions, answered separately:
 *   1. Does the wasm render complete at all?
 *   2. If it is slow, how slow — and what does it cost?
 *
 * The ffmpeg log is captured, because a silent hang in ffmpeg.wasm is
 * indistinguishable from a slow one unless the log says which.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.APP_URL ?? 'https://edgecut-agent.vercel.app/';
const PORT = 9455;
const profile = mkdtempSync(join(tmpdir(), 'ec-diag-'));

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

console.log('=== diagnostic ===\n');

const out = await evaluate(`(async () => {
  const t0 = performance.now();
  const marks = [];
  const mark = (l) => marks.push({ l, at: Math.round(performance.now() - t0) });

  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/ffmpeg/ffmpeg.js';
    s.onload = res;
    s.onerror = () => rej(new Error('wrapper failed'));
    document.head.appendChild(s);
  });
  mark('wrapper loaded');

  const toBlobURL = async (url, mime) => {
    const r = await fetch(url);
    const b = await r.blob();
    return URL.createObjectURL(new Blob([b], { type: mime }));
  };

  const coreURL = await toBlobURL('https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js', 'text/javascript');
  const wasmURL = await toBlobURL('https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.wasm', 'application/wasm');
  mark('core fetched');

  const ff = new window.FFmpegWASM.FFmpeg();
  const logs = [];
  ff.on('log', ({ message }) => { if (logs.length < 60) logs.push(message); });
  await ff.load({ coreURL, wasmURL });
  mark('core loaded');

  // a SHORT clip: 2 seconds only, to separate "slow" from "stuck"
  const sample = await (await fetch('/sample/sample-raw.mp4')).blob();
  await ff.writeFile('input.mp4', new Uint8Array(await sample.arrayBuffer()));
  const font = new Uint8Array(await (await fetch('/fonts/Roboto-Bold.ttf')).arrayBuffer());
  await ff.writeFile('/fonts/Roboto-Bold.ttf', font);
  mark('input + font written');

  const vf = "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920,setsar=1,select='between(t\\\\,0\\\\,2)',setpts=N/FRAME_RATE/TB,drawtext=fontfile=/fonts/Roboto-Bold.ttf:text='Kopi susu gula aren':fontcolor=white:fontsize=64:x=100:y=300:box=1:boxcolor=black@0.55:boxborderw=14,drawtext=fontfile=/fonts/Roboto-Bold.ttf:text='Video ini dibuat dengan bantuan AI.':fontcolor=white@0.92:fontsize=30:x=180:y=1650";

  const execStart = performance.now();
  const rc = await ff.exec(['-i','input.mp4','-vf',vf,'-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-r','30','-t','30','-movflags','+faststart','-y','output.mp4']);
  mark('exec done rc=' + rc + ' in ' + Math.round(performance.now() - execStart) + 'ms');

  const data = await ff.readFile('output.mp4');
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  mark('read ' + bytes.length + ' bytes');

  return { marks, logs, total: Math.round(performance.now() - t0) };
})()`);

console.log('--- timeline ---');
for (const m of out.marks) console.log(`  ${String(m.at).padStart(7)}ms  ${m.l}`);
console.log(`\nTOTAL ${out.total}ms`);
console.log('\n--- ffmpeg log (last 25) ---');
for (const l of out.logs.slice(-25)) console.log('  ' + l.slice(0, 220));

ws.close();
chrome.kill();
process.exit(0);
