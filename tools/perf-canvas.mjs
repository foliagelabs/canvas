#!/usr/bin/env node
// Perf check for the viewer: ~400 text nodes (mixed shapes, about half with icons) and ~400 edges, then a scripted pan
// and zoom in headless Chrome; prints the median and p95 of requestAnimationFrame deltas (ms).
//   node tools/perf-canvas.mjs gen <out dir>                   write the test canvas (canvas.json + icons/mark.svg)
//   PLAYWRIGHT=<dir of the playwright package> node tools/perf-canvas.mjs run <canvas dir> [viewer dir] [shots prefix]
// A static page: Chrome starts with --disable-gpu (no browser slot needed). [viewer dir] defaults to this repo's viewer/;
// pass another checkout's viewer/ to compare.
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname, extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHAPES = ['rectangle', 'rounded', 'pill', 'diamond', 'circle', 'hexagon'];
const ICONS = ['circle-check', 'clock', 'git-branch', 'bug', 'rocket', 'file-text', 'users', 'shield', 'cpu', 'icons/mark.svg'];

export function gen(dir, cols = 25, rows = 16) {
  mkdirSync(join(dir, 'icons'), { recursive: true });
  writeFileSync(join(dir, 'icons/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#e5484d"/><path d="M7 12h10" stroke="#fff" stroke-width="3"/></svg>\n');
  const nodes = [], edges = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, shape = SHAPES[i % SHAPES.length];
    const n = { id: `n${i}`, type: 'text', text: `**Stage ${i}**\nshape ${shape}`, x: c * 360, y: r * 240, width: shape === 'circle' ? 240 : 280, height: shape === 'diamond' ? 200 : 140, color: String(1 + (i % 6)) };
    if (shape !== 'rectangle') n.styleAttributes = { shape };
    if (i % 2) n.icon = ICONS[(i >> 1) % ICONS.length];
    nodes.push(n);
  }
  let k = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (c + 1 < cols) edges.push({ id: `e${k++}`, fromNode: `n${i}`, toNode: `n${i + 1}`, ...(i % 7 === 0 ? { label: 'next' } : {}) });
    if (r + 1 < rows) edges.push({ id: `e${k++}`, fromNode: `n${i}`, toNode: `n${i + cols}` });
  }
  // Three colour views over every node and edge (the second swaps the icon of every third node), for the switch-cost check.
  const names = ['Build', 'Test', 'Ship', 'Run'], by = (id, label, f, icon) => ({ id, label, legend: names.map((l, j) => ({ color: String(1 + j), label: l })),
    nodes: Object.fromEntries(nodes.map((n, i) => [n.id, { color: String(1 + (f(i) % 4)), ...(icon && i % 3 === 0 ? { icon: icon[i % icon.length] } : {}) }])),
    edges: Object.fromEntries(edges.filter((e, i) => i % 2).map((e, i) => [e.id, { color: String(1 + (i % 4)) }])) });
  const colorBy = [by('kind', 'Kind of step', i => i), by('owner', 'Owner', i => i >> 3, ['rocket', 'bug', 'icons/mark.svg']), by('cost', 'Cost', i => (i * 7) >> 2)];
  writeFileSync(join(dir, 'canvas.json'), JSON.stringify({ nodes, edges, colorBy }));
  return { nodes: nodes.length, edges: edges.length };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
function serve(canvasDir, viewerDir) {
  const s = createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const tries = ['index.html', 'viewer.js', 'viewer.css'].includes(p) ? [join(viewerDir, p)]
      : p.startsWith('viewer-icons/') ? [join(viewerDir, 'icons', p.slice(13))] : [join(canvasDir, p)];
    const f = tries[0];
    if (p.includes('..') || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    s.hits.push(p);
    res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
  });
  s.hits = [];
  return new Promise(ok => s.listen(0, '127.0.0.1', () => ok(s)));
}
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

export async function run(canvasDir, viewerDir, shots) {
  const pw = await import(pathToFileURL(join(process.env.PLAYWRIGHT || '', 'index.mjs')).href).catch(() => import(join(process.env.PLAYWRIGHT || '', 'index.js')));
  const chromium = (pw.chromium || pw.default.chromium);
  const srv = await serve(canvasDir, viewerDir), port = srv.address().port;
  const browser = await chromium.launch({ args: ['--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/?view=0,0,9000,3840`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const frames = (name) => page.evaluate(async (name) => {
    const vp = document.getElementById('vp'), d = [], js = [];
    const ev = (dx, dy, ctrl) => vp.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, deltaMode: 0, ctrlKey: !!ctrl, clientX: 800, clientY: 500, bubbles: true, cancelable: true }));
    const N = 180; let last = performance.now(), i = 0;
    await new Promise(done => { const f = t => { d.push(t - last); last = t; if (i++ >= N) return done(); 
      // two input events per frame, as a fast mouse or trackpad delivers
      const t0 = performance.now();
      for (let k = 0; k < 2; k++) name === 'pan' ? ev(i < N / 2 ? 7 : -7, i < N / 2 ? 3 : -3) : ev(0, i < N / 2 ? -20 : 20, true);
      js.push(performance.now() - t0);
      requestAnimationFrame(f); }; requestAnimationFrame(f); });
    return { d: d.slice(2), js: js.slice(2) };
  }, name);
  const out = {}, cdp = await page.context().newCDPSession(page);
  for (const slow of [1, 4]) for (const name of ['pan', 'zoom']) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.goto(`http://127.0.0.1:${port}/?view=0,0,9000,3840`, { waitUntil: 'load' }); await page.waitForTimeout(800);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
    await cdp.send('Performance.enable');
    const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    const { d, js } = await frames(name);
    const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    const per = k => +(((m1[k] - m0[k]) * 1000 / (slow * 180))).toFixed(2);  // ms per frame, undone for the CPU throttle
    out[`${name}${slow > 1 ? ` (CPU x${slow})` : ''}`] = { frame_ms_median: +pct(d, .5).toFixed(1), frame_ms_p95: +pct(d, .95).toFixed(1), input_js_ms_median: +pct(js, .5).toFixed(2), input_js_ms_p95: +pct(js, .95).toFixed(2), script_ms_per_frame: per('ScriptDuration'), style_layout_ms_per_frame: +(per('RecalcStyleDuration') + per('LayoutDuration')).toFixed(2), frames: d.length };
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.goto(`http://127.0.0.1:${port}/?view=0,0,9000,3840`, { waitUntil: 'load' }); await page.waitForTimeout(800);
  const stats = await page.evaluate(() => ({ texts: document.querySelectorAll('.tn').length, shaped: document.querySelectorAll('.tn.sh').length, icons: document.querySelectorAll('.tn .ic').length, edges: document.querySelectorAll('#edges .e').length }));
  if (shots) {
    await page.screenshot({ path: `${shots}-fit.png` });
    await page.evaluate(() => { location.hash = '#board=n27'; }); await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}-close.png` });
  }
  await browser.close(); srv.close();
  return { ...out, stats, errors, hits: [...new Set(srv.hits)].filter(h => h.startsWith('viewer-icons')) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'gen') console.log(gen(a));
  else if (cmd === 'run') console.log(JSON.stringify(await run(resolve(a), resolve(b || join(HERE, '../viewer')), c), null, 1));
  else { console.error('usage: perf-canvas.mjs gen <dir> | run <canvas dir> [viewer dir] [shots prefix]'); process.exit(2); }
}
