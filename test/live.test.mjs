// Live reload for canvas serve: lib/server.mjs with { live: true } (the page script, the event stream, the folder watch)
// and the page side, viewer/live.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { makeServer, listen } from '../lib/server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CANVAS = { nodes: [{ id: 'a', type: 'file', file: 'boards/A.html', x: 0, y: 0, width: 400, height: 300 }], edges: [] };
function canvas(d = mkdtempSync(join(tmpdir(), 'canvas-live-test-'))) {
  mkdirSync(join(d, 'boards'), { recursive: true });
  writeFileSync(join(d, 'canvas.json'), JSON.stringify(CANVAS));
  writeFileSync(join(d, 'boards/A.html'), '<p>a</p>');
  const hourAgo = new Date(Date.now() - 3600e3);  // written well before any watch starts, as files usually are
  for (const f of ['canvas.json', 'boards/A.html', 'boards']) utimesSync(join(d, f), hourAgo, hourAgo);
  return d;
}
async function serve(dir, opts) { const s = makeServer(dir, opts); return { s, port: await listen(s, 0) }; }
const get = (port, path) => new Promise((ok, fail) => {
  http.get({ host: '127.0.0.1', port, path }, res => {
    let b = ''; res.setEncoding('utf8'); res.on('data', c => b += c);
    res.on('end', () => ok({ status: res.statusCode, type: res.headers['content-type'] || '', body: b }));
  }).on('error', fail);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Opens the event stream; events collects {event, data} as they arrive (the retry line is not an event).
function stream(port) {
  return new Promise((ok, fail) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/__canvas/live' }, res => {
      const events = [];
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
          const raw = buf.slice(0, i), ev = { event: 'message', data: '' };
          buf = buf.slice(i + 2);
          for (const line of raw.split('\n')) {
            if (line.startsWith('event: ')) ev.event = line.slice(7);
            else if (line.startsWith('data: ')) ev.data += line.slice(6);
          }
          if (!raw.startsWith('retry:')) events.push(ev);
        }
      });
      ok({ res, events, close: () => req.destroy() });
    });
    req.on('error', fail);
  });
}
// Changes a file (poke) every 150 ms until an event that pred accepts arrives; a watch can take a moment to start.
async function until(events, pred, poke) {
  for (let i = 0; i < 80; i++) {
    const e = events.find(pred);
    if (e) return e;
    poke(i);
    await sleep(150);
  }
  return events.find(pred) || null;
}

test('live: canvas serve adds the live-reload client to every viewer page; a plain server has none of it', async () => {
  const d = canvas();
  canvas(join(d, 'sub'));  // a canvas inside the served folder is a page of its own
  const a = await serve(d, { live: true }), b = await serve(d);
  try {
    for (const path of ['/', '/index.html', '/sub/']) {
      const p = await get(a.port, path);
      assert.equal(p.status, 200, path);
      assert.ok(p.body.includes('<script src="/__canvas/live.js"></script></body>'), `${path} loads the client`);
      assert.ok(p.body.includes('viewer.js'), `${path} is the viewer`);
    }
    const js = await get(a.port, '/__canvas/live.js');
    assert.equal(js.status, 200);
    assert.match(js.type, /javascript/);
    assert.equal(js.body, readFileSync(join(ROOT, 'viewer/live.js'), 'utf8'));
    assert.ok(!(await get(b.port, '/')).body.includes('__canvas'), 'no client without live');
    assert.equal((await get(b.port, '/__canvas/live.js')).status, 404);
    assert.equal((await get(b.port, '/__canvas/live')).status, 404);
  } finally { a.s.close(); b.s.close(); }
});

test('live: a new page gets no event until a file changes; then a board sends "change" and canvas.json "reload"', async () => {
  const d = canvas();
  const { s, port } = await serve(d, { live: true });
  const st = await stream(port);
  try {
    assert.equal(st.res.statusCode, 200);
    assert.match(st.res.headers['content-type'], /^text\/event-stream/);
    await sleep(600);
    assert.deepEqual(st.events, [], 'nothing changed, so nothing is sent (a reload here would repeat forever)');
    const ch = await until(st.events, e => e.event === 'change', i => writeFileSync(join(d, 'boards/A.html'), `<p>a ${i}</p>`));
    assert.ok(ch, 'a changed board sends "change"');
    assert.ok(JSON.parse(ch.data).files.includes('boards/A.html'), ch.data);
    const rl = await until(st.events, e => e.event === 'reload', i => writeFileSync(join(d, 'canvas.json'), JSON.stringify({ ...CANVAS, poke: i })));
    assert.ok(rl, 'a changed canvas.json sends "reload"');
    assert.ok(JSON.parse(rl.data).files.includes('canvas.json'), rl.data);
  } finally { st.close(); s.close(); }
});

test('live: changes in dot-folders and node_modules are not sent', async () => {
  const d = canvas();
  mkdirSync(join(d, '.git')); mkdirSync(join(d, 'node_modules'));
  const { s, port } = await serve(d, { live: true });
  const st = await stream(port);
  try {
    for (let i = 0; i < 6; i++) { writeFileSync(join(d, '.git', 'x'), String(i)); writeFileSync(join(d, 'node_modules', 'y.js'), String(i)); await sleep(100); }
    await sleep(400);
    assert.deepEqual(st.events.filter(e => /\.git|node_modules/.test(e.data)), []);
  } finally { st.close(); s.close(); }
});

test('live: closing the server ends the open streams', async () => {
  const { s, port } = await serve(canvas(), { live: true });
  const st = await stream(port);
  const ended = new Promise(r => st.res.on('close', r));
  await new Promise(r => s.close(r));
  await ended;
});

test('live: viewer/live.js reloads the page on "reload" and the loaded boards on "change"', () => {
  const src = readFileSync(join(ROOT, 'viewer/live.js'), 'utf8');
  const on = {}, frames = [{ src: 'old', getAttribute: () => 'boards/A.html' }, { src: 'old', getAttribute: () => 'boards/B.html' }];
  let url = null, reloads = 0, asked = null;
  class FakeEventSource { constructor(u) { url = u; } addEventListener(type, f) { on[type] = f; } }
  const document = { querySelectorAll: sel => { asked = sel; return frames; } };
  new Function('EventSource', 'document', 'location', src)(FakeEventSource, document, { reload: () => reloads++ });
  assert.equal(url, '/__canvas/live');
  on.change({ data: '{"files":["boards/A.html"]}' });
  assert.equal(asked, '#world iframe');
  assert.deepEqual(frames.map(f => f.src), ['boards/A.html', 'boards/B.html'], 'each board navigates to its own address again');
  assert.equal(reloads, 0);
  on.reload({ data: '{"files":["canvas.json"]}' });
  assert.equal(reloads, 1);
  assert.doesNotThrow(() => new Function('EventSource', 'document', 'location', src)(undefined, {}, {}), 'no EventSource: does nothing');
});
