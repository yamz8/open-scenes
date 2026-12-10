#!/usr/bin/env node
// Record an Open Scenes view frame by frame on a headless Linux GPU server, reading pixels straight from the WebGPU
// canvas. Headless Chrome on a server renders WebGPU on the GPU but does not composite the canvas into page
// screenshots (they come out black), so harness/lib/capture_event.mjs cannot be used there.
//
// usage: capture_canvas.mjs --scene <slug> --out <dir> [--width 1920] [--height 1080] [--fps 30] [--duration 8]
//          [--query "snow=0&noise=0&ip=0"] [--t0 1700000000] [--lights <module.mjs>] [--frames 0,40,80]
//   --lights: an ES module exporting lights(t, T) -> { wall, far } (t = seconds from the start, T = duration); the
//             values are set on window.sceneView before each frame. Without it the lights stay as the scene has them.
//   --set "wall=0,far=1": fixed view values for every frame (applied after --lights).
//   --frames: only these frame numbers (for checks).
// Needs a server on --port (default 8731: `node server/director.mjs`). Writes <out>/NNNN.png.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const SCENE = flag('--scene'), OUT = resolve(flag('--out', 'frames'));
const W = +flag('--width', 1920), H = +flag('--height', 1080), FPS = +flag('--fps', 30), DUR = +flag('--duration', 8);
const T0 = +flag('--t0', 1700000000), PORT = +flag('--port', 8731), QUERY = flag('--query', 'snow=0&noise=0&ip=0');
const ONLY = flag('--frames') ? flag('--frames').split(',').map(Number) : null;
const SET = Object.fromEntries((flag('--set', '') || '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, +v]; }));
const lightsFn = flag('--lights') ? (await import(pathToFileURL(resolve(flag('--lights'))).href)).lights : null;
const FLAGS = (process.env.CHROME_GPU_FLAGS || '--enable-unsafe-webgpu --ignore-gpu-blocklist --use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --disable-vulkan-surface --disable-features=VulkanSurface').split(/\s+/);
if (!SCENE) { console.error('need --scene'); process.exit(2); }
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prof = mkdtempSync(join(tmpdir(), 'capcanvas-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${W},${H}`,
  '--force-device-scale-factor=1', '--hide-scrollbars', '--disable-http-cache', ...FLAGS, 'about:blank'], { stdio: 'ignore' });
const done = (code, msg) => { if (msg) console.error(msg); try { chrome.kill('SIGKILL'); } catch {} try { rmSync(prof, { recursive: true, force: true }); } catch {} process.exit(code); };

let target = null;
for (let i = 0; i < 80 && !target; i++) { await sleep(150); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
if (!target) done(1, 'chrome did not start');
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const errors = [];
const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description || 'exception');
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
await send('Runtime.enable');
// Headless window size includes ~143 px of window chrome; set the page's viewport exactly.
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// The GPU adapter appears about a second after Chrome starts on a headless server; the page asks once at load.
await sleep(2500);
const url = `http://127.0.0.1:${PORT}/index.html?scene=${encodeURIComponent(SCENE)}&bare=1&at=${T0}${QUERY ? '&' + QUERY : ''}`;
await send('Page.navigate', { url });
let ready = false;
for (let k = 0; k < 400 && !ready; k++) { await sleep(100); ready = (await ev('document.body.dataset.state')) === 'live' && (await ev('typeof window.sceneFrame')) === 'function'; }
if (!ready) done(1, `scene not ready: ${url} ${errors.join(' | ')}`);
const renderer = await ev('document.body.dataset.renderer');
if (renderer !== 'webgpu') done(1, `expected webgpu, got ${renderer}`);
// The view's canvas follows the page layout; make it fill the window so the whole frame is drawn at WxH.
await ev(`(() => { const s = document.createElement('style'); s.textContent = 'canvas#stream{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;transform:none!important}'; document.head.appendChild(s); return 1; })()`);
await sleep(300);

const n = Math.max(1, Math.round(DUR * FPS));
const list = ONLY ?? [...Array(n).keys()];
const t1 = Date.now();
for (const i of list) {
  const t = i / FPS;
  const L = { ...(lightsFn ? lightsFn(t, DUR) : {}), ...SET };
  const data = await ev(`(async () => { const v = window.sceneView; ${Object.entries(L).map(([k, x]) => `v[${JSON.stringify(k)}] = ${x};`).join(' ')}
    await window.sceneFrame(${(T0 + t).toFixed(5)}); const c = document.getElementById('stream'); return [c.width, c.height, c.toDataURL('image/png')]; })()`);
  if (data[0] !== W || data[1] !== H) done(1, `canvas is ${data[0]}x${data[1]}, wanted ${W}x${H}`);
  writeFileSync(join(OUT, `${String(i).padStart(4, '0')}.png`), Buffer.from(data[2].split(',')[1], 'base64'));
  if (i % 30 === 0) console.log(`frame ${i}/${n} ${((Date.now() - t1) / 1000).toFixed(1)} s`);
}
if (errors.length) done(1, `page errors: ${errors.slice(0, 5).join(' | ')}`);
console.log(`ok ${list.length} frames ${W}x${H} -> ${OUT}`);
done(0);
