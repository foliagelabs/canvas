import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { check } from '../lib/check.mjs';
import { load, save, iconKind, SHAPES as LIB_SHAPES, ICON_POSITIONS } from '../lib/canvasfile.mjs';
import { sanitise, cleanElement } from '../tools/build-icons.mjs';
import { stage } from '../lib/publish.mjs';
import { makeServer, listen } from '../lib/server.mjs';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '../bin/canvas');
const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8' });
const N = (n, x, y, title = n) => ({ id: n, type: 'file', file: `boards/${n}.html`, x, y, width: 100, height: 100, title });
const tmp = () => mkdtempSync(join(tmpdir(), 'canvas-test-'));
const get = (port, path) => new Promise((ok, fail) => {
  // raw request so '..' is not normalised away by a URL parser
  const r = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => ok({ status: res.statusCode, body: b })); });
  r.on('error', fail); r.end();
});

test('check: missing board is an error', () => {
  const d = tmp();
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [N('A', 0, 0)] }));
  const r = check(d);
  assert.ok(r.errors.some(e => e.includes('board missing: boards/A.html')));
});

test('check: unlisted board warns, external script errors', () => {
  const d = tmp(); mkdirSync(join(d, 'boards'));
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [N('A', 0, 0)] }));
  writeFileSync(join(d, 'boards/A.html'), '<script src="https://evil.example.com/x.js"></script><script src="https://unpkg.com/a@1/a.js"></script>');
  writeFileSync(join(d, 'boards/B.html'), '<p>b</p>');
  const r = check(d);
  assert.ok(r.warnings.some(w => w.includes('not listed') && w.includes('B.html')));
  assert.equal(r.errors.filter(e => e.includes('external')).length, 1);
  assert.ok(r.errors[0].includes('evil.example.com'));
});

test('check: duplicate titles error, overlap warns', () => {
  const d = tmp(); mkdirSync(join(d, 'boards'));
  for (const n of ['A', 'B']) writeFileSync(join(d, `boards/${n}.html`), '<p/>');
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [N('A', 0, 0, 'T'), N('B', 50, 0, 'T')] }));
  const r = check(d);
  assert.ok(r.errors.some(e => e.includes('duplicate title')));
  assert.ok(r.warnings.some(w => w.includes('overlap')));
});

test('init + add: slot placement and canvas.json update', () => {
  const d = join(tmp(), 'demo');
  assert.equal(cli('init', d).status, 0);
  let cv = JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8'));
  assert.deepEqual(cv.nodes.map(n => n.file), ['boards/Example.html']);
  const nd = f => cv.nodes.find(n => n.file === f);
  assert.equal(cli('add', d, 'Two').status, 0);
  assert.equal(cli('add', d, 'Three', '--w', '800', '--h', '600').status, 0);
  assert.equal(cli('add', d, 'Four', '--x', '-500', '--y', '-500').status, 0);
  cv = JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8'));
  assert.deepEqual([nd('boards/Two.html').x, nd('boards/Two.html').y], [1440 + 80, 0]);
  assert.deepEqual([nd('boards/Three.html').x, nd('boards/Three.html').width], [2 * (1440 + 80), 800]);
  assert.deepEqual([nd('boards/Four.html').x, nd('boards/Four.html').y], [-500, -500]);
  assert.ok(existsSync(join(d, 'boards/Two.html')));
  assert.equal(cli('add', d, 'Two').status, 1); // exists
  assert.equal(cli('check', d).status, 0);
});

test('serve: viewer, support.js, traversal', async () => {
  const d = join(tmp(), 'demo'); cli('init', d);
  mkdirSync(join(d, 'boards/sub'), { recursive: true });
  const s = makeServer(d); const port = await listen(s, 0);
  try {
    assert.equal((await get(port, '/')).status, 200);
    assert.ok((await get(port, '/')).body.includes('viewer.js'));
    assert.equal((await get(port, '/canvas.json')).status, 200);
    assert.equal((await get(port, '/boards/Example.html')).status, 200);
    assert.equal((await get(port, '/support.js')).status, 200);
    assert.equal((await get(port, '/boards/sub/support.js')).status, 200);
    const t = await get(port, '/../../../etc/passwd'); assert.ok([403, 404].includes(t.status));
    const t2 = await get(port, '/%2e%2e/%2e%2e/etc/passwd'); assert.ok([403, 404].includes(t2.status));
    assert.equal((await get(port, '/nope.html')).status, 404);
  } finally { s.close(); }
});

test('import-dc converts a Claude Design canvas', () => {
  const d = tmp(), out = join(d, 'out');
  writeFileSync(join(d, 'old.json'), JSON.stringify({ attachments: {}, boards: {
    'A.dc.html': { x: 10, y: 20, w: 300, h: 200, title: 'Alpha', expand: 'fill' }, '../intro/x/index.html': { x: 0, y: 0, w: 1, h: 1 } } }));
  const r = cli('import-dc', out, join(d, 'old.json'));
  assert.equal(r.status, 0);
  assert.match(r.stderr, /NOT imported \(outside the canvas folder\): \.\.\/intro\/x\/index\.html/);
  const cv = JSON.parse(readFileSync(join(out, 'canvas.json'), 'utf8'));
  assert.equal(cv.nodes.length, 1);
  assert.deepEqual(cv.nodes[0], { id: 'a-dc', type: 'file', file: 'A.dc.html', x: 10, y: 20, width: 300, height: 200, title: 'Alpha' });
});

test('import-dc --copy brings boards outside the folder, with their folder', () => {
  const d = tmp(), proj = join(d, 'project'), out = join(d, 'out');
  mkdirSync(join(d, 'intro/x'), { recursive: true }); mkdirSync(proj);
  writeFileSync(join(d, 'intro/x/index.html'), '<script src="sim.js"></script>');
  writeFileSync(join(d, 'intro/x/sim.js'), '1');
  writeFileSync(join(proj, 'A.dc.html'), '<script src="./support.js"></script>');
  writeFileSync(join(proj, 'support.js'), '// rt');
  writeFileSync(join(proj, 'canvas.json'), JSON.stringify({ boards: {
    'A.dc.html': { x: 10, y: 20, w: 300, h: 200, title: 'Alpha' },
    '../intro/x/index.html': { x: 0, y: -500, w: 1440, h: 960, title: '0.1 · Intro' } } }));
  const r = cli('import-dc', out, join(proj, 'canvas.json'), '--copy', 'boards', '--click', 'intro/');
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /NOT imported/);
  const cv = JSON.parse(readFileSync(join(out, 'canvas.json'), 'utf8'));
  const byFile = Object.fromEntries(cv.nodes.map(n => [n.file, n]));
  assert.deepEqual(Object.keys(byFile).sort(), ['boards/A.dc.html', 'boards/intro/x/index.html']);
  assert.equal(byFile['boards/intro/x/index.html'].y, -500);
  assert.equal(byFile['boards/intro/x/index.html'].mode, 'click');
  assert.equal(byFile['boards/A.dc.html'].mode, undefined);
  for (const f of ['boards/A.dc.html', 'boards/support.js', 'boards/intro/x/index.html', 'boards/intro/x/sim.js']) assert.ok(existsSync(join(out, f)), f);
  assert.equal(check(out).errors.length, 0, JSON.stringify(check(out).errors));
});

// Jumps (viewer/viewer.js): the pure helpers between the <jump-helpers> markers, loaded on their own.
const VIEWER_JS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.js'), 'utf8');
const jumpHelpers = () => {
  const m = /\/\/ <jump-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/jump-helpers>/.exec(VIEWER_JS);
  assert.ok(m, 'viewer.js keeps its <jump-helpers> block');
  return new Function(`${m[1]}\nreturn { jumpTarget, hashTarget, boardView, clickJump, jumpTimer, DBL_MS, crossValue, crossMessage, isCrossLink, stateView };`)();
};
const BOARDS = [{ file: 'boards/A.html', title: 'Studio overview' }, { file: 'boards/B.html', title: 'Goals' }, { file: 'boards/C.html' }];

test('jump: a canvas:jump message names a board by file or by title', () => {
  const { jumpTarget } = jumpHelpers();
  assert.equal(jumpTarget({ type: 'canvas:jump', file: 'boards/B.html' }, BOARDS), BOARDS[1]);
  assert.equal(jumpTarget({ type: 'canvas:jump', file: './boards/C.html' }, BOARDS), BOARDS[2], 'a leading ./ is fine');
  assert.equal(jumpTarget({ type: 'canvas:jump', title: 'Studio overview' }, BOARDS), BOARDS[0]);
  assert.equal(jumpTarget({ type: 'canvas:jump', file: 'boards/A.html', title: 'Goals' }, BOARDS), BOARDS[0], 'file wins over title');
});

test('jump: anything else is ignored', () => {
  const { jumpTarget } = jumpHelpers();
  for (const d of [null, undefined, 'canvas:jump', 42, {}, { type: 'other', file: 'boards/A.html' },
    { type: 'canvas:jump' }, { type: 'canvas:jump', file: 'boards/Z.html' }, { type: 'canvas:jump', file: ['boards/A.html'] },
    { type: 'canvas:jump', title: 'goals' }, { type: 'canvas:jump', file: '../boards/A.html' }])
    assert.equal(jumpTarget(d, BOARDS), null, JSON.stringify(d));
});

test('jump: #board=<file or title>[&fit=whole] deep link', () => {
  const { hashTarget } = jumpHelpers();
  assert.deepEqual(hashTarget('#board=boards/B.html', BOARDS), { b: BOARDS[1], fit: 'width' });
  assert.deepEqual(hashTarget('#board=boards%2FC.html', BOARDS), { b: BOARDS[2], fit: 'width' });
  assert.deepEqual(hashTarget('#board=Studio%20overview', BOARDS), { b: BOARDS[0], fit: 'width' });
  assert.deepEqual(hashTarget('#board=boards%2FB.html&fit=whole', BOARDS), { b: BOARDS[1], fit: 'whole' });
  assert.deepEqual(hashTarget('#board=boards%2FB.html&fit=odd', BOARDS), { b: BOARDS[1], fit: 'width' });
  for (const h of ['', '#', '#board=', '#b=boards/A.html', '#board=boards/Z.html', '#board=%E0%A4%A', '#fit=whole&board=boards/A.html'])
    assert.equal(hashTarget(h, BOARDS), null, h);
});

test('jump: a board that fits is shown whole; a tall one fills the width, top first, at most 100 %', () => {
  const { boardView } = jumpHelpers();
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  // 1440 x 960 in a 1600 x 1000 window: whole board, centred
  let b = { x: 100, y: 200, w: 1440, h: 960 }, v = boardView(b, 1600, 1000);
  assert.ok(close(v.sc, Math.min(1600 / 1440, 1000 / 960) * .88));
  assert.ok(close(v.tx + (b.x + b.w / 2) * v.sc, 800) && close(v.ty + (b.y + b.h / 2) * v.sc, 500), 'centred');
  // 1000 x 7800 (a tall board): width fill capped at 100 %, top 48 px below the window top, centred across
  b = { x: 40000, y: 0, w: 1000, h: 7800 }; v = boardView(b, 1600, 1000);
  assert.equal(v.sc, 1);
  assert.ok(close(v.ty + b.y * v.sc, 48), 'top at the top');
  assert.ok(close(v.tx + (b.x + b.w / 2) * v.sc, 800), 'centred across');
  // a bit taller than the window (1000 x 1500): still whole, the zoom stays over half the width fill
  b = { x: 0, y: 0, w: 1000, h: 1500 }; v = boardView(b, 1600, 1000);
  assert.ok(close(v.sc, Math.min(1600 / 1000, 1000 / 1500) * .88));
  // wide window, wide tall board: the width fill is under 100 %
  b = { x: 0, y: 0, w: 2400, h: 9000 }; v = boardView(b, 1600, 1000);
  assert.ok(close(v.sc, 1600 * .94 / 2400));
  // fit 'whole' keeps the old fit for a tall board
  b = { x: 0, y: 0, w: 1000, h: 7800 }; v = boardView(b, 1600, 1000, 'whole');
  assert.ok(close(v.sc, Math.min(1600 / 1000, 1000 / 7800) * .88));
});

test('viewer: boards stay sandboxed (scripts and popups only) and only its own iframes can move it', () => {
  const sb = /setAttribute\('sandbox','([^']*)'\)/.exec(VIEWER_JS);
  assert.ok(sb, 'iframes get a sandbox');
  const flags = sb[1].split(/\s+/).sort();
  assert.deepEqual(flags, ['allow-popups', 'allow-popups-to-escape-sandbox', 'allow-scripts']);
  const onMsg = /addEventListener\('message',e=>\{([\s\S]*?)\n\}\);/.exec(VIEWER_JS);
  assert.ok(onMsg, 'a message listener');
  const body = onMsg[1];
  assert.ok(/o\.ifr\.contentWindow===e\.source/.test(body), 'the sender must be one of its own board iframes');
  assert.ok(body.indexOf('if(!own)return') < body.indexOf('jumpTarget('), 'the source check comes before any jump');
  assert.ok(/addEventListener\('hashchange'/.test(VIEWER_JS), 'hash changes jump too');
});

test('viewer: double-click finds the board under the pointer (pointer capture sends dblclick to the viewport)', () => {
  const dbl = /vp\.addEventListener\('dblclick',e=>\{([^\n]*)\}\);/.exec(VIEWER_JS);
  assert.ok(dbl, 'a dblclick handler on the viewport');
  assert.ok(/elementFromPoint\(e\.clientX,e\.clientY\)\?\.closest\('\.b'\)/.test(dbl[1]), 'looks up the board at the pointer');
  assert.ok(/setPointerCapture/.test(VIEWER_JS), 'the capture that makes this needed is still there');
});

// Diagrams (viewer/viewer.js <diagram-helpers>): JSON Canvas 1.0 text/link nodes, colours, edges.
const diagram = () => {
  const m = /\/\/ <diagram-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/diagram-helpers>/.exec(VIEWER_JS);
  assert.ok(m, 'viewer.js keeps its <diagram-helpers> block');
  const j = /\/\/ <jump-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/jump-helpers>/.exec(VIEWER_JS)[1];  // md() asks isCrossLink
  return new Function(`${j}\n${m[1]}\nreturn { canvasColor, autoSides, edgeList, edgePath, arrowPath, md, safeHref, nodeTitle, sidePoint, SHAPES, shapeOf, shapeGeom, iconSpec, iconPosOf, ICON_POSITIONS, needsLucide, cleanIconMarkup, colorViews, viewColor, viewIcon, clampFill, DEFAULT_FILL, parseColor, toHex, mixFill, relLuminance, contrastRatio, readableOn };`)();
};
const box = (id, x, y, w = 200, h = 100, extra = {}) => ({ id, type: 'text', text: id, x, y, width: w, height: h, ...extra });

test('diagram: colours are the spec presets 1-6 or hex, anything else none', () => {
  const { canvasColor } = diagram();
  for (const p of ['1', '2', '3', '4', '5', '6']) assert.match(canvasColor(p), /^#[0-9a-f]{6}$/);
  assert.equal(canvasColor('#FF0000'), '#FF0000');
  assert.equal(canvasColor('#abc'), '#abc');
  for (const c of ['7', 'red', '#ff', 'url(x)', 3, null, undefined, '#ff0000;background:url(x)']) assert.equal(canvasColor(c), '', String(c));
});

test('diagram: edges pick facing sides when none are given, keep given ones, and default their ends per the spec', () => {
  const { edgeList } = diagram();
  const nodes = [box('a', 0, 0), box('b', 600, 40), box('c', 20, 500), box('d', 0, 0, 10, 10, { x: 'no' })];
  const [h, v, given, bad] = edgeList(nodes, [
    { id: 'h', fromNode: 'a', toNode: 'b' },
    { id: 'v', fromNode: 'a', toNode: 'c', label: 'next', color: '4' },
    { id: 'g', fromNode: 'b', toNode: 'c', fromSide: 'bottom', toSide: 'right', fromEnd: 'arrow', toEnd: 'none' },
    { id: 's', fromNode: 'a', toNode: 'b', fromSide: 'middle', toSide: 'top' },
  ]);
  assert.deepEqual([h.fs, h.ts, h.fromArrow, h.toArrow], ['right', 'left', false, true], 'fromEnd none, toEnd arrow by default');
  assert.deepEqual(h.p0, { x: 200, y: 50 }); assert.deepEqual(h.p1, { x: 600, y: 90 });
  assert.deepEqual([v.fs, v.ts, v.label], ['bottom', 'top', 'next']); assert.match(v.color, /^#/);
  assert.deepEqual([given.fs, given.ts, given.fromArrow, given.toArrow], ['bottom', 'right', true, false]);
  assert.deepEqual([bad.fs, bad.ts], ['right', 'top'], 'an unknown side falls back to the automatic one');
  assert.equal(edgeList(nodes, [{ fromNode: 'a', toNode: 'zz' }, { fromNode: 'a', toNode: 'a' }, { fromNode: 'a', toNode: 'd' }, null, 'x']).length, 0,
    'edges to a missing node, to itself or to a node without a box are not drawn');
  assert.deepEqual(edgeList(nodes, undefined), []);
});

test('diagram: edge path leaves room for an arrow, whose tip sits on the side', () => {
  const { edgePath, arrowPath } = diagram();
  const r = edgePath([100, 50], [400, 50], 'right', 'left', false, true);
  assert.match(r.d, /^M100,50C/); assert.match(r.d, / 388,50$/, 'ends 12 px short of the left side for the head');
  assert.deepEqual(r.mid.map(Math.round), [244, 50]);
  assert.equal(arrowPath([400, 50], 'left'), 'M400,50L388,44.6L388,55.4Z');
});

test('diagram: markdown is escaped first, links are safe, # links stay in the canvas', () => {
  const { md, safeHref, nodeTitle } = diagram();
  assert.equal(md('# Stage 1\nPlan the **slice**, then *test* it.'), '<h1>Stage 1</h1><p>Plan the <strong>slice</strong>, then <em>test</em> it.</p>');
  assert.equal(md('- one\n- `two`\n\n1. a\n2. b'), '<ul><li>one</li><li><code>two</code></li></ul><ol><li>a</li><li>b</li></ol>');
  assert.equal(md('[Goals](#board=boards/goals.html&fit=whole)'), '<p><a href="#board=boards/goals.html&amp;fit=whole">Goals</a></p>');
  assert.equal(md('[site](https://example.org/a)'), '<p><a href="https://example.org/a" target="_blank" rel="noopener">site</a></p>');
  assert.equal(md('[x](javascript:alert(1))'), '<p>x)</p>', 'a javascript: link keeps its text only');
  assert.equal(md('<script>alert(1)</script> <img src=x onerror=y>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=y&gt;</p>');
  assert.equal(md('```\n<b>x</b>\n```'), '<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
  assert.equal(md('> quoted'), '<blockquote>quoted</blockquote>');
  for (const u of ['javascript:x', 'data:text/html,x', 'vbscript:x', '//evil.example/x']) assert.equal(safeHref(u), '', u);
  for (const u of ['https://a.b', 'mailto:a@b.c', '#board=x', 'boards/x.html', '../x.html']) assert.equal(safeHref(u), u, u);
  assert.equal(nodeTitle({ type: 'text', text: '\n## **Stage 2**: build\nmore' }), 'Stage 2: build');
  assert.equal(nodeTitle({ type: 'group', label: 'Phase 1' }), 'Phase 1');
  assert.equal(nodeTitle({ type: 'link', url: 'https://x.y' }), 'https://x.y');
});

test('jump: a message or #board= can name any node by id', () => {
  const { jumpTarget, hashTarget } = jumpHelpers();
  const T = [...BOARDS, { id: 'stage-2', x: 0, y: 0, w: 10, h: 10, title: 'Stage 2' }];
  assert.equal(jumpTarget({ type: 'canvas:jump', id: 'stage-2' }, T), T[3]);
  assert.equal(hashTarget('#board=stage-2', T).b, T[3]);
});

test('check: edges must join existing nodes; bad sides, ends and colours warn', () => {
  const d = tmp(); mkdirSync(join(d, 'boards')); writeFileSync(join(d, 'boards/A.html'), '<p>A</p>');
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({
    nodes: [N('A', 0, 0), box('t1', 300, 0, 200, 100, { color: '9' }), { id: 't2', type: 'text', text: 'x', x: 0, y: 'a', width: 1, height: 1 }],
    edges: [{ id: 'e1', fromNode: 'A', toNode: 't1', fromSide: 'middle', toEnd: 'big', color: 'blue' }, { id: 'e2', fromNode: 'A', toNode: 'ghost' }],
  }));
  const r = check(d);
  assert.ok(r.errors.some(e => e === 'edge e2: toNode "ghost" is not a node'), r.errors.join('\n'));
  assert.ok(r.errors.some(e => e === 't2: y is not a number'), r.errors.join('\n'));
  for (const w of ['edge e1: fromSide "middle"', 'edge e1: toEnd "big"', 'edge e1: color "blue"', 't1: color "9"'])
    assert.ok(r.warnings.some(x => x.startsWith(w)), `${w}\n${r.warnings.join('\n')}`);
});

test('viewer: edges are drawn in one SVG under the nodes and redrawn on every view change', () => {
  assert.ok(/vp\.insertBefore\(svg,world\)/.test(VIEWER_JS), 'the edge layer sits before #world, so nodes paint over it');
  assert.ok(/drawEdges\(\);\n clearTimeout\(pend\)/.test(VIEWER_JS), 'apply() redraws the edges');
  assert.ok(/\.tn a'\)\|\|e\.target\.closest\('\.ln a'\)\)return;/.test(VIEWER_JS), 'links in text and link nodes click normally (no drag)');
});

// Board jumps and posters on every unloaded board.
// A fake element: closest(sel) answers for the classes it carries ('.b.jmp:not(.live)' needs .jmp and no .live).
const fakeEl = (...cls) => ({ closest: s => {
  const has = c => cls.includes(c);
  if (s === '.tn.jmp') return has('tn') && has('jmp') ? { node: 'tn' } : null;
  if (s === '.b.jmp:not(.live)') return has('b') && has('jmp') && !has('live') ? { node: 'b' } : null;
  return null;
} });

test('jump: a file node keeps "jump" through load/save and passes check', () => {
  const d = tmp(); mkdirSync(join(d, 'boards')); writeFileSync(join(d, 'boards/A.html'), '<p>A</p>'); writeFileSync(join(d, 'boards/B.html'), '<p>B</p>');
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [{ ...N('A', 0, 0), jump: 'boards/B.html', poster: 'p.png' }, N('B', 300, 0)], edges: [] }));
  writeFileSync(join(d, 'p.png'), 'x');
  const cv = load(d); assert.equal(cv.nodes[0].jump, 'boards/B.html'); save(d, cv);
  assert.equal(load(d).nodes[0].jump, 'boards/B.html');
  const r = check(d); assert.deepEqual(r.errors, [], r.errors.join('\n'));
  assert.ok(!r.warnings.some(w => /jump/.test(w)), r.warnings.join('\n'));
});

test('jump: a click under 5 px on a non-live .b.jmp jumps after the double-click window; a live board and a drag do not', () => {
  const { clickJump, DBL_MS } = jumpHelpers();
  const j = clickJump(fakeEl('b', 'jmp'), 2, 3);
  assert.ok(j && j.delay === DBL_MS && DBL_MS >= 300, 'a board waits out the double-click window');
  assert.equal(clickJump(fakeEl('b', 'jmp', 'live'), 0, 0), null, 'a live board keeps its own clicks');
  assert.equal(clickJump(fakeEl('b', 'jmp'), 5, 0), null, '5 px or more is a drag');
  assert.equal(clickJump(fakeEl('b'), 0, 0), null, 'a board without "jump" does nothing');
  assert.equal(clickJump(fakeEl('tn', 'jmp'), 1, 1).delay, 0, 'a text node still jumps at once');
});

test('jump: a double-click on a board cancels the pending jump (and a lone click fires it once)', () => {
  const { jumpTimer } = jumpHelpers();
  let now = 0, q = []; const st = (f, ms) => { q.push({ f, at: now + ms }); return q.length; };
  const ct = id => { q[id - 1] = null; };
  const advance = ms => { now += ms; for (let i = 0; i < q.length; i++) if (q[i] && q[i].at <= now) { const f = q[i].f; q[i] = null; f(); } };
  const t = jumpTimer(st, ct); let n = 0;
  t.set(() => n++, 400); advance(399); t.cancel(); advance(1000);       // click, then dblclick: cancelled
  assert.equal(n, 0, 'a double-click does not jump');
  t.set(() => n++, 400); advance(401); assert.equal(n, 1, 'a lone click jumps after the window');
  t.set(() => n++, 400); t.set(() => n++, 400); advance(1000); assert.equal(n, 2, 'a second click replaces the first');
  t.set(() => n++, 0); assert.equal(n, 3, 'no delay runs at once');
  assert.ok(/vp\.addEventListener\('dblclick',e=>\{jt\.cancel\(\);/.test(VIEWER_JS), 'dblclick cancels the pending jump');
  assert.ok(/addEventListener\('pointerdown',e=>\{[^\n]*jt\.cancel\(\)/.test(VIEWER_JS), 'a new press cancels it too');
  assert.ok(/jump:n\.jump/.test(VIEWER_JS) && /classList\.add\('jmp'\)/.test(VIEWER_JS), 'boards read "jump"');
});

test('viewer: a poster shows on every board that is not loaded, whatever its mode, and not over a loaded one', () => {
  assert.ok(/if\(b\.poster\)\{ph\.classList\.add\('poster'\)/.test(VIEWER_JS), 'the poster is set for every board, not only click-mode ones');
  assert.ok(/e\.ph\.style\.display=e\.ifr\?'none':'flex'/.test(VIEWER_JS), 'the placeholder (and poster) is hidden once the iframe is there');
  assert.ok(/if\(!click\)ph\.textContent=''\}/.test(VIEWER_JS), 'a live board\'s poster has no caption over it (the title bar names the board; a fixed caption hid small boards)');
  assert.ok(/\.b \.ph\.poster\{[^}]*background-size:cover/.test(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8')));
});

// Shapes and icons on text nodes (process maps).
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Distance from (x, y) to a shape's outline, worked out independently of the path string: from the polygon's edges, the ellipse's
// implicit form (scaled to px) or the rounded rectangle's signed distance.
const outlineDist = (g, w, h, x, y) => {
  if (g.kind === 'poly') {
    let best = Infinity;
    g.pts.forEach((a, i) => {
      const b = g.pts[(i + 1) % g.pts.length], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
    });
    return best;
  }
  if (g.kind === 'ellipse') return Math.abs(Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2)) - 1) * Math.min(w, h) / 2;
  const qx = Math.abs(x - w / 2) - (w / 2 - g.r), qy = Math.abs(y - h / 2) - (h / 2 - g.r);
  return Math.abs(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - g.r);
};

test('shapes: styleAttributes.shape names the shape, anything else is a rectangle', () => {
  const { shapeOf, SHAPES } = diagram();
  assert.deepEqual(SHAPES, ['rectangle', 'rounded', 'pill', 'diamond', 'circle', 'hexagon']);
  assert.deepEqual(LIB_SHAPES, SHAPES, 'lib/ and viewer/ list the same shapes');
  for (const s of SHAPES) assert.equal(shapeOf({ styleAttributes: { shape: s } }), s);
  for (const n of [{}, null, { styleAttributes: {} }, { styleAttributes: { shape: 'parallelogram' } }, { styleAttributes: { shape: 3 } }, { styleAttributes: 'diamond' }, { shape: 'diamond' }])
    assert.equal(shapeOf(n), 'rectangle', JSON.stringify(n));
});

test('shapes: an edge anchor (the middle of a side of the box) lies on the outline of every shape', () => {
  const { shapeGeom, sidePoint, SHAPES } = diagram();
  for (const shape of SHAPES) for (const [w, h] of [[280, 140], [200, 200], [120, 300], [400, 60]]) {
    const g = shapeGeom(shape, w, h), n = { x: 1000, y: -500, width: w, height: h };
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const p = sidePoint(n, side);
      assert.ok(outlineDist(g, w, h, p.x - n.x, p.y - n.y) < 1e-6, `${shape} ${w}x${h} ${side}`);
    }
    assert.ok(outlineDist(g, w, h, w / 2, h / 2) > 1 || shape === 'rectangle' && false, 'the centre is not on the outline');
  }
});

test('shapes: the text box fits inside the shape (a diamond: its inscribed rectangle)', () => {
  const { shapeGeom, SHAPES } = diagram();
  const inside = (g, w, h, x, y) => {
    if (g.kind === 'poly') return g.pts.every((a, i) => { const b = g.pts[(i + 1) % g.pts.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9; }) || g.pts.every((a, i) => { const b = g.pts[(i + 1) % g.pts.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 1e-9; });
    if (g.kind === 'ellipse') return Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2)) <= 1 + 1e-9;
    return true;
  };
  for (const shape of SHAPES) {
    const w = 280, h = 140, g = shapeGeom(shape, w, h), [l, t, r, b] = g.inset;
    assert.ok(l >= 0 && t >= 0 && l + r < w && t + b < h, `${shape} inset is a real box`);
    for (const [x, y] of [[l, t], [w - r, t], [l, h - b], [w - r, h - b]]) assert.ok(inside(g, w, h, x, y), `${shape} corner ${x},${y}`);
  }
  assert.ok(shapeGeom('diamond', 280, 140).inset[0] >= 280 / 4, 'the diamond text box is at most half the width');
  assert.match(shapeGeom('hexagon', 280, 140).d, /^M0,70L/, 'hexagon: pointy left and right (a vertex on the middle of each side)');
});

test('shapes and icons: kept through load/save, shape and icon values pass check, unknown ones warn', () => {
  const d = tmp(); mkdirSync(join(d, 'icons'));
  writeFileSync(join(d, 'icons/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const nodes = [
    box('ok', 0, 0, 200, 100, { styleAttributes: { shape: 'diamond' }, icon: 'circle-check' }),
    box('own', 300, 0, 200, 100, { icon: 'icons/mark.svg' }),
    box('badshape', 600, 0, 200, 100, { styleAttributes: { shape: 'parallelogram' } }),
    box('badname', 900, 0, 200, 100, { icon: 'no-such-icon-xyz' }),
    box('missing', 1200, 0, 200, 100, { icon: 'icons/gone.svg' }),
    box('unsafe', 1500, 0, 200, 100, { icon: 'javascript:alert(1).svg' }),
    box('unsafe2', 1800, 0, 200, 100, { icon: '../secret.svg' }),
  ];
  save(d, { nodes, edges: [] });
  const back = load(d);
  assert.deepEqual(back.nodes[0].styleAttributes, { shape: 'diamond' });
  assert.equal(back.nodes[0].icon, 'circle-check');
  const r = check(d);
  assert.deepEqual(r.errors, []);
  const w = r.warnings.join('\n');
  assert.ok(!/ok:|own:/.test(w), w);
  assert.match(w, /badshape: shape "parallelogram"/);
  assert.match(w, /badname: icon "no-such-icon-xyz" is not a Lucide icon name/);
  assert.match(w, /missing: icon file missing: icons\/gone\.svg/);
  assert.match(w, /unsafe: icon "javascript:alert\(1\)\.svg" is not a Lucide name or a safe relative path/);
  assert.match(w, /unsafe2: icon "\.\.\/secret\.svg" is not/);
});

test('icons: a path must be relative and end .svg; the viewer and canvas check agree', () => {
  const { iconSpec } = diagram();
  const good = ['icons/mark.svg', 'mark.svg', './a/b.SVG'];
  const bad = ['javascript:alert(1).svg', 'data:image/svg+xml,x.svg', '//evil.example/x.svg', 'https://evil.example/x.svg', '/etc/x.svg', '\\x.svg', '../x.svg', 'a/../../x.svg', 'a//b.svg', 'x.svg?y', 'x.svg#y', 'icons/x.png', 'C:/x.svg', '#x.svg', '', '  ', 'Bad Name', 'a b', 3, null, {}];
  for (const v of good) { assert.equal(iconSpec(v)?.kind, 'img', v); assert.equal(iconKind(v)?.kind, 'img', v); }
  for (const v of bad) { assert.equal(iconSpec(v), null, String(v)); assert.equal(iconKind(v), null, String(v)); }
  assert.deepEqual(iconSpec('circle-check'), { kind: 'lucide', name: 'circle-check' });
  assert.deepEqual(iconKind('circle-check'), { kind: 'lucide', name: 'circle-check' });
  assert.ok(/ic\.src=url\(sp\.src\)/.test(VIEWER_JS) && !/innerHTML=[^;\n]*sp\.src/.test(VIEWER_JS), 'an own .svg is an <img>, never inlined');
});

test('icons: the build sanitiser keeps only geometric elements and attributes', () => {
  const dirty = {
    good: [['path', { d: 'M1 2 3-4.5a.5.5 0 0 1 .9 0z' }], ['circle', { cx: 12, cy: 12, r: 10 }], ['rect', { x: 1, y: 1, width: 5, height: 5, rx: 1 }]],
    evil: [['script', { d: 'alert(1)' }], ['path', { d: 'M0 0', onload: 'alert(1)' }], ['foreignObject', { x: 1 }], ['path', { d: 'M0 0"/><script>alert(1)</script>' }], ['image', { href: 'x' }], ['style', {}]],
    'Not A Name': [['path', { d: 'M0 0' }]],
    'only-bad': [['script', {}]],
  };
  const out = sanitise(dirty);
  assert.deepEqual(Object.keys(out), ['evil', 'good']);
  assert.equal(out.good, '<path d="M1 2 3-4.5a.5.5 0 0 1 .9 0z"/><circle cx="12" cy="12" r="10"/><rect x="1" y="1" width="5" height="5" rx="1"/>');
  assert.equal(out.evil, '<path d="M0 0"/>', 'script, foreignObject, image, style and the on* attribute are dropped, and a value that closes the tag is refused');
  assert.equal(cleanElement('path', { d: 'M0 0', fill: 'red', style: 'x' }), '<path d="M0 0"/>');
  assert.equal(cleanElement('__proto__', { d: 'M0' }), '');
});

test('icons: the viewer checks the bundled markup again before it inlines it', () => {
  const { cleanIconMarkup } = diagram();
  assert.equal(cleanIconMarkup('<path d="M0 0"/><circle cx="1" cy="2" r="3"/>'), '<path d="M0 0"/><circle cx="1" cy="2" r="3"/>');
  for (const m of ['<script>alert(1)</script>', '<path d="M0 0" onload="x"/>', '<foreignObject/>', '<path d="M0 0"/><script/>', '<path d="a&quot;"/>', '<path d="M0 0">', '<__proto__ d="1"/>', '<circle d="M0 0"/>', 5, null])
    assert.equal(cleanIconMarkup(m), '', String(m));
});

test('icons: the vendored Lucide file is clean, credited and licensed', () => {
  const j = JSON.parse(readFileSync(join(ROOT, 'viewer/icons/lucide.json'), 'utf8')), { cleanIconMarkup } = diagram();
  const names = Object.keys(j);
  assert.ok(names.length > 1500 && names.includes('circle-check') && names.includes('git-branch'), `${names.length} icons`);
  for (const k of names) assert.equal(cleanIconMarkup(j[k]), j[k], k);
  const lic = readFileSync(join(ROOT, 'viewer/icons/LICENSE-lucide.txt'), 'utf8');
  assert.match(lic, /ISC License/); assert.match(lic, /Cole Bemis/); assert.match(lic, /1\.70\.0/);
  assert.match(readFileSync(join(ROOT, 'README.md'), 'utf8'), /Lucide[^\n]*1\.70\.0[^\n]*ISC/s);
});

test('icons: the Lucide set is fetched only when a node uses a name from it', () => {
  const { needsLucide } = diagram();
  assert.equal(needsLucide([box('a', 0, 0), box('b', 0, 0, 1, 1, { icon: 'icons/mark.svg' }), box('c', 0, 0, 1, 1, { icon: 'javascript:x.svg' })]), false);
  assert.equal(needsLucide([box('a', 0, 0), box('b', 0, 0, 1, 1, { icon: 'clock' })]), true);
  assert.ok(/if\(needsLucide\(texts\)\)loadLucide\(\)/.test(VIEWER_JS), 'the set is requested up front only behind needsLucide');
  assert.equal((VIEWER_JS.match(/loadLucide\(\)/g) || []).length, 3, 'loadLucide: its definition, the needsLucide call, and mounting a Lucide icon (a colour view naming one)');
  assert.equal((VIEWER_JS.match(/lucide\.json/g) || []).length, 1);
});

test('serve and publish carry the bundled icons (under viewer-icons/, so a canvas keeps its own icons/ folder)', async () => {
  const d = join(tmp(), 'demo'); cli('init', d); mkdirSync(join(d, 'icons'));
  writeFileSync(join(d, 'icons/lucide.json'), '{"mine":1}');
  const s = makeServer(d); const port = await listen(s, 0);
  try {
    const r = await get(port, '/viewer-icons/lucide.json');
    assert.equal(r.status, 200); assert.ok(JSON.parse(r.body)['circle-check']);
    assert.equal((await get(port, '/icons/lucide.json')).body, '{"mine":1}', "the canvas's own icons/ is untouched");
    assert.equal((await get(port, '/viewer-icons/nope.json')).status, 404);
    for (const p of ['/viewer-icons/..%2f..%2fREADME.md', '/viewer-icons/%2e%2e%2fLICENSE']) assert.ok([403, 404].includes((await get(port, p)).status), p);
  } finally { s.close(); }
  const t = stage(d);
  assert.ok(existsSync(join(t, 'viewer-icons/lucide.json')) && existsSync(join(t, 'viewer-icons/LICENSE-lucide.txt')), 'publish stages the icons and their licence');
  assert.ok(existsSync(join(t, 'icons/lucide.json')));
});

test('viewer: shaped nodes get an SVG outline and an inner box; redraws are one per animation frame', () => {
  assert.ok(/setAttribute\('preserveAspectRatio','none'\)/.test(VIEWER_JS) && /setAttribute\('vector-effect','non-scaling-stroke'\)/.test(VIEWER_JS));
  assert.ok(/function apply\(\)\{if\(!raf\)raf=requestAnimationFrame\(paint\)\}/.test(VIEWER_JS), 'many pointermoves in a frame make one paint');
  const css = readFileSync(join(ROOT, 'viewer/viewer.css'), 'utf8');
  assert.ok(/\.tn\.jmp:hover \.bg path\{stroke-width:3px\}/.test(css), 'jump hover thickens the shape outline');
  assert.ok(/\.tn \.ic\{[^}]*color:var\(--nc/.test(css) && /stroke:currentColor/.test(css), 'icons take the node colour');
});

test('icon position: the default per node kind, and the viewer and the library list the same positions', () => {
  const { iconPosOf, ICON_POSITIONS: vp } = diagram();
  assert.deepEqual(vp, ICON_POSITIONS);
  assert.deepEqual(ICON_POSITIONS, ['above', 'below', 'left', 'right', 'inline']);
  assert.equal(iconPosOf({}, 'rectangle'), 'left');
  for (const sh of ['rounded', 'pill', 'diamond', 'circle', 'hexagon']) assert.equal(iconPosOf({}, sh), 'above', sh);
  assert.equal(iconPosOf({ styleAttributes: { iconPosition: 'bogus' } }, 'rectangle'), 'left', 'unknown falls back to the default');
  assert.equal(iconPosOf({ styleAttributes: { iconPosition: 'bogus' } }, 'diamond'), 'above');
  for (const p of ICON_POSITIONS) for (const sh of ['rectangle', 'diamond']) assert.equal(iconPosOf({ styleAttributes: { iconPosition: p } }, sh), p);
});

test('icon position: each position is a class and a flex direction; no gutter, no absolute icon; margin rules reach .tx', () => {
  const css = readFileSync(join(ROOT, 'viewer/viewer.css'), 'utf8');
  assert.ok(/ip-above \.ig\{flex-direction:column\}/.test(css), 'above');
  assert.ok(/ip-below \.ig\{flex-direction:column-reverse\}/.test(css), 'below');
  assert.ok(/ip-left \.ig\{flex-direction:row\}/.test(css), 'left');
  assert.ok(/ip-right \.ig\{flex-direction:row-reverse\}/.test(css), 'right');
  assert.ok(/ip-inline \.ic\{[^}]*width:1em;height:1em/.test(css), 'inline is 1em of the block');
  assert.ok(!/hasic:not\(\.sh\)\{padding-left/.test(css) && !/\.tn \.ic\{[^}]*position:absolute/.test(css), 'no gutter, no absolute icon');
  assert.ok(/\.tn \.tx>:first-child\{margin-top:0\}/.test(css) && /\.tn:not\(\.sh\) \.tx>:last-child\{margin-bottom:0\}/.test(css), 'first/last margin rules reach .tx (not the last one in a shape: its flex column keeps the old spacing)');
  assert.ok(/classList\.add\('hasic','ip-'\+pos\)/.test(VIEWER_JS) && /b\.insertBefore\(ic,b\.firstChild\)/.test(VIEWER_JS), 'the viewer sets the class and puts an inline icon in the first block');
});

test('icon position: check warns on an unknown value and on a position without an icon', () => {
  const d = tmp();
  save(d, { nodes: [
    box('ok', 0, 0, 200, 100, { styleAttributes: { iconPosition: 'inline' }, icon: 'clock' }),
    box('bad', 300, 0, 200, 100, { styleAttributes: { iconPosition: 'diagonal' }, icon: 'clock' }),
    box('noicon', 600, 0, 200, 100, { styleAttributes: { iconPosition: 'left' } }),
  ], edges: [] });
  const r = check(d), w = r.warnings.join('\n');
  assert.deepEqual(r.errors, []);
  assert.ok(!/ok:/.test(w), w);
  assert.match(w, /bad: iconPosition "diagonal" is not above, below, left, right, inline/);
  assert.match(w, /noicon: iconPosition is set but the node has no icon/);
});

// Jumps to another canvas: same tab, same origin, Back keeps the view.
const PAGE = 'http://127.0.0.1:8960/maps/';
test('cross jump: a path before #board= navigates the same tab; plain values stay in the canvas', () => {
  const { crossValue, crossMessage, isCrossLink } = jumpHelpers();
  assert.deepEqual(crossValue('../cards/#board=card-12', PAGE), { href: 'http://127.0.0.1:8960/cards/#board=card-12' });
  assert.deepEqual(crossValue('/cards/#board=a%20b&fit=whole', PAGE), { href: 'http://127.0.0.1:8960/cards/#board=a%20b&fit=whole' });
  for (const v of ['boards/goals.html', 'Goals', 'stage-2', '#board=x', '', null, 5]) assert.equal(crossValue(v, PAGE), null, String(v));
  assert.deepEqual(crossMessage({ type: 'canvas:jump', canvas: '../cards/', id: 'card 1' }, PAGE), { href: 'http://127.0.0.1:8960/cards/#board=card%201' });
  assert.deepEqual(crossMessage({ type: 'canvas:jump', canvas: '../cards/' }, PAGE), { href: 'http://127.0.0.1:8960/cards/' }, 'a path alone opens the canvas at its saved or fit view');
  assert.equal(crossMessage({ type: 'canvas:jump', file: 'boards/A.html' }, PAGE), null, 'no canvas: an ordinary jump');
  assert.equal(crossMessage({ type: 'other', canvas: '../cards/' }, PAGE), null);
  assert.ok(isCrossLink('../cards/#board=x') && isCrossLink('cards/#board=x'));
  for (const h of ['#board=x', 'https://a.b/#board=x', '//h/#board=x', 'cards/x.html', '../x.html#top', 'javascript:x#board=']) assert.ok(!isCrossLink(h), h);
});

test('cross jump: another origin, a scheme or //host is refused', () => {
  const { crossValue, crossMessage } = jumpHelpers();
  for (const v of ['https://example.com/#board=x', 'http://127.0.0.1:9999/#board=x', '//example.com/#board=x', '\\\\example.com/#board=x', 'javascript:alert(1)#board=x', 'data:text/html,x#board=x', '/\t/example.com/#board=x'])
    assert.deepEqual(crossValue(v, PAGE), { refused: true }, v);
  for (const c of ['https://example.com/', '//example.com/', 'javascript:alert(1)']) assert.deepEqual(crossMessage({ type: 'canvas:jump', canvas: c, id: 'x' }, PAGE), { refused: true }, c);
  assert.deepEqual(crossValue('../cards/#board=x', 'file:///tmp/maps/index.html'), { refused: true }, 'a file: page has no origin');
});

test('cross jump: a markdown link with a path before #board= gets data-xc and no target; others are as before', () => {
  const { md } = diagram();
  assert.equal(md('[Card](../cards/#board=card-12)'), '<p><a href="../cards/#board=card-12" data-xc="1">Card</a></p>');
  assert.equal(md('[Here](#board=a)'), '<p><a href="#board=a">Here</a></p>');
  assert.equal(md('[x](https://e.com/#board=a)'), '<p><a href="https://e.com/#board=a" target="_blank" rel="noopener">x</a></p>');
  assert.equal(md('[x](../cards/index.html)'), '<p><a href="../cards/index.html" target="_blank" rel="noopener">x</a></p>');
});

test('cross jump: the view in the history entry wins over the #board= hash and the saved view; every navigation keeps it first', () => {
  const { stateView } = jumpHelpers();
  assert.deepEqual(stateView({ canvasView: { sc: 0.37, tx: -120.5, ty: 44 }, other: 1 }), { sc: 0.37, tx: -120.5, ty: 44 });
  for (const s of [null, {}, { canvasView: { sc: 0, tx: 1, ty: 1 } }, { canvasView: { sc: 1, tx: 'a', ty: 1 } }, 'x']) assert.equal(stateView(s), null);
  const hash = VIEWER_JS.indexOf('const h=hashTarget(location.hash,targets);if(h)show1'), st = VIEWER_JS.indexOf('stateView(history.state);if(sv)({sc,tx,ty}=sv)');
  assert.ok(hash > 0 && st > hash, 'the history view is applied after the hash');
  assert.ok(/function goCanvas[\s\S]*?save\(\);location\.assign/.test(VIEWER_JS), 'the view is stored before navigating');
  assert.ok(/function remember\(\)\{try\{history\.replaceState\(.*canvasView:\{sc,tx,ty\}/.test(VIEWER_JS));
  assert.ok(/addEventListener\('pageshow'/.test(VIEWER_JS));
  const onMsg = /addEventListener\('message',e=>\{([\s\S]*?)\n\}\);/.exec(VIEWER_JS)[1];
  assert.ok(onMsg.indexOf('if(!own)return') < onMsg.indexOf('crossMessage('), 'cross messages also need an own iframe');
});

test('check: cross-canvas jumps warn on a missing canvas.json, a missing node, another origin; each target loads once', () => {
  const root = tmp(), a = join(root, 'maps'), b = join(root, 'cards');
  for (const d of [a, b]) mkdirSync(d);
  writeFileSync(join(b, 'canvas.json'), JSON.stringify({ nodes: [{ id: 'card-1', type: 'text', text: '# Card One\nx', x: 0, y: 0, width: 10, height: 10 }, { id: 'f', type: 'file', file: 'boards/F.html', title: 'Fee', x: 20, y: 0, width: 10, height: 10 }], edges: [] }));
  const t = (id, extra) => ({ id, type: 'text', text: id, x: 0, y: 0, width: 10, height: 10, ...extra });
  writeFileSync(join(a, 'canvas.json'), JSON.stringify({ start: 'nope', nodes: [
    t('ok1', { text: '[a](../cards/#board=card-1) [b](../cards/#board=Card%20One) [c](../cards/#board=boards/F.html)', jump: '../cards/#board=Fee' }),
    t('bad1', { text: '[a](../cards/#board=card-9)' }), t('bad2', { jump: '../nowhere/#board=x' }), t('bad3', { jump: 'https://example.com/#board=x' }),
    t('plain', { text: '[a](#board=whatever) [b](https://example.com/#board=q)', jump: 'boards/x.html' })], edges: [] }));
  const w = check(a).warnings;
  assert.equal(w.filter(x => /ok1/.test(x)).length, 0, w.join('\n'));
  assert.ok(w.some(x => /bad1: link.*"card-9" is not a node or board in \.\.\/cards\//.test(x)), w.join('\n'));
  assert.ok(w.some(x => /bad2: jump.*has no canvas\.json/.test(x)), w.join('\n'));
  assert.ok(w.some(x => /bad3: jump.*another origin/.test(x)), w.join('\n'));
  assert.equal(w.filter(x => /plain/.test(x)).length, 0);
  assert.ok(w.some(x => /start "nope"/.test(x)), w.join('\n'));
});

test('start: canvas.json keeps a top-level "start"; check accepts a node id, a board file or a title', () => {
  const d = join(tmp(), 'c'); cli('init', d);
  const cv = load(d); cv.start = 'Example'; save(d, cv);
  assert.equal(load(d).start, 'Example');
  const t = cv.nodes.find(n => n.type === 'file');
  for (const v of [t.id, t.file, t.title]) { const c = load(d); c.start = v; save(d, c); assert.equal(check(d).warnings.filter(x => /start/.test(x)).length, 0, v); }
  assert.ok(/const startNode=/.test(VIEWER_JS) && VIEWER_JS.indexOf('!init&&startNode') < VIEWER_JS.indexOf("if(q.get('b'))"), 'start only applies when nothing is saved');
});

test('serve: a parent folder serves every subfolder with a canvas.json as a canvas page', async () => {
  const root = tmp(); for (const n of ['maps', 'cards']) { mkdirSync(join(root, n)); cli('init', join(root, n)); }
  mkdirSync(join(root, 'plain'));
  const s = makeServer(root); const port = await listen(s, 0);
  try {
    for (const p of ['/maps/', '/cards/index.html']) assert.ok((await get(port, p)).body.includes('viewer.js'), p);
    assert.equal((await get(port, '/maps')).status, 301);
    assert.equal((await get(port, '/maps/viewer.js')).status, 200);
    assert.equal((await get(port, '/cards/viewer-icons/lucide.json')).status, 200);
    assert.equal((await get(port, '/maps/canvas.json')).status, 200);
    assert.equal((await get(port, '/plain/')).status, 404);
    assert.equal((await get(port, '/plain/viewer.js')).status, 404);
  } finally { s.close(); }
});

// Colour views (top-level "colorBy"): parsing, neutral vs named, restore, URL handling, check warnings.
const VIEWS = [
  { id: 'kind', label: 'Kind of step', legend: [{ color: '4', label: 'Build' }, { color: '#abc', label: 'Test' }, { color: 'red', label: 'bad' }, { color: '1' }, { label: 'no colour' }],
    nodes: { a: { color: '4', icon: 'hammer' }, b: { color: '#112233' }, c: {} }, edges: { e1: { color: '2' } } },
  { id: 'owner' }, { id: 'kind', label: 'dup' }, { label: 'no id' }, null, { id: 'x', label: 7, nodes: [], edges: 'no' },
];

test('colour views: parsing keeps valid views, defaults the label, drops bad legend entries, ignores no-id and duplicate views', () => {
  const { colorViews } = diagram();
  const v = colorViews({ colorBy: VIEWS });
  assert.deepEqual(v.map(x => x.id), ['kind', 'owner', 'x']);
  assert.deepEqual(v.map(x => x.label), ['Kind of step', 'owner', 'x']);
  assert.deepEqual(v[0].legend, [{ color: '#46a758', label: 'Build' }, { color: '#abc', label: 'Test' }]);
  assert.deepEqual(v[1].nodes, {}); assert.deepEqual(v[2].edges, {});
  assert.deepEqual(colorViews({}), []); assert.deepEqual(colorViews({ colorBy: 'x' }), []);
});

test('colour views: a named node or edge takes the view colour, an unnamed one is neutral, no view gives the base colour back', () => {
  const { colorViews, viewColor, viewIcon } = diagram();
  const [k] = colorViews({ colorBy: VIEWS });
  assert.equal(viewColor(k, 'nodes', 'a', '#999999'), '#46a758');
  assert.equal(viewColor(k, 'nodes', 'b', '#999999'), '#112233');
  assert.equal(viewColor(k, 'nodes', 'c', '#999999'), '', 'named without a colour: neutral');
  assert.equal(viewColor(k, 'nodes', 'zz', '#999999'), '', 'unnamed: neutral');
  assert.equal(viewColor(k, 'nodes', '__proto__', '#999999'), '', 'prototype keys are not names');
  assert.equal(viewColor(k, 'edges', 'e1', ''), '#f76b15');
  assert.equal(viewColor(k, 'edges', 'e2', '#999999'), '');
  assert.equal(viewColor(null, 'nodes', 'zz', '#999999'), '#999999');
  assert.equal(viewIcon(k, 'a', 'clock'), 'hammer');
  assert.equal(viewIcon(k, 'b', 'clock'), 'clock', 'a node keeps its icon unless the view names one');
  assert.equal(viewIcon(k, 'zz', undefined), undefined);
  assert.equal(viewIcon(null, 'a', 'clock'), 'clock');
  const [bad] = colorViews({ colorBy: [{ id: 'v', nodes: { a: { icon: '../x.svg' } } }] });
  assert.equal(viewIcon(bad, 'a', 'clock'), 'clock', 'an unusable icon leaves the node its own');
});

test('colour views: load and save keep "colorBy"', () => {
  const d = tmp(); writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [], edges: [], colorBy: VIEWS }));
  const cv = load(d); save(d, cv);
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8')).colorBy, JSON.parse(JSON.stringify(VIEWS)));
});

test('colour views: the viewer switches by --nc / --ec and classes only, keeps the camera and adds no history entry', () => {
  assert.match(VIEWER_JS, /function recolour/);
  const body = /function recolour[\s\S]*?\n}\n/.exec(VIEWER_JS)[0];
  assert.ok(!/\b(sc|tx|ty)\s*=[^=]/.test(body) && !/apply\(|fitRect|show1/.test(body), 'recolour does not touch the camera');
  const pick = /function pickView[\s\S]*?\n}\n/.exec(VIEWER_JS)[0];
  assert.match(pick, /replaceState/); assert.ok(!/pushState|location\.(assign|href\s*=)/.test(pick));
  assert.match(pick, /searchParams\.set\('colorBy'/); assert.match(pick, /u\.hash/);
  assert.match(VIEWER_JS, /\{\.\.\.\(history\.state[^\n]*colorBy:curView/, 'the choice rides in history.state beside canvasView');
});

test('check: colour views warn on a missing or duplicate id, unknown node and edge ids, bad colours, icons and legend entries', () => {
  const d = tmp();
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [box('a', 0, 0), box('b', 300, 0)], edges: [{ id: 'e1', fromNode: 'a', toNode: 'b' }], colorBy: [
    { label: 'no id' }, { id: 'ok', legend: [{ color: '4', label: 'Build' }], nodes: { a: { color: '4', icon: 'hammer' } }, edges: { e1: { color: '#fff' } } }, { id: 'ok' },
    { id: 'bad', nodes: { ghost: { color: '3' }, a: { color: 'teal', icon: 'no-such-lucide-icon' }, b: { icon: '../up.svg' } }, edges: { ghost2: {} },
      legend: [{ label: 'no colour' }, { color: '4' }, { color: 'blue', label: 'x' }] }] }));
  const w = check(d).warnings.join('\n');
  for (const s of ['colorBy[0]: no id', 'colorBy "ok": duplicate id', 'node "ghost" is not in this canvas', 'edge "ghost2" is not in this canvas', 'color "teal"',
    'icon "no-such-lucide-icon"', 'icon "../up.svg"', 'legend[0] has no color', 'legend[1] has no label', 'legend[2]: color "blue"']) assert.ok(w.includes(s), s + '\n' + w);
  const good = tmp();
  writeFileSync(join(good, 'canvas.json'), JSON.stringify({ nodes: [box('a', 0, 0)], edges: [], colorBy: [{ id: 'ok', legend: [{ color: '4', label: 'Build' }], nodes: { a: { color: '4', icon: 'hammer' } } }] }));
  assert.deepEqual(check(good).warnings.filter(x => x.includes('colorBy')), []);
});

test('colour views: fill is clamped to 0..1, a missing or non-number fill is 0.1, and check warns outside the range', () => {
  const { colorViews, clampFill } = diagram();
  assert.deepEqual([undefined, 0, 0.35, 1, 2, -1, '0.5', NaN, null, Infinity].map(clampFill), [0.1, 0, 0.35, 1, 1, 0, 0.1, 0.1, 0.1, 0.1]);
  assert.deepEqual(colorViews({ colorBy: [{ id: 'a' }, { id: 'b', fill: 0.7 }, { id: 'c', fill: 3 }] }).map(v => v.fill), [0.1, 0.7, 1]);
  const d = tmp();
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [box('a', 0, 0)], edges: [], colorBy: [{ id: 'lo', fill: -0.2 }, { id: 'hi', fill: 1.5 }, { id: 'str', fill: '0.5' }, { id: 'ok', fill: 0 }, { id: 'ok2', fill: 1 }] }));
  const w = check(d).warnings.filter(x => x.includes('fill'));
  assert.equal(w.length, 3); assert.ok(/"lo": fill -0.2 is outside 0 to 1/.test(w[0]) && /"hi": fill 1.5 is outside/.test(w[1]) && /"str": fill "0.5" is not a number/.test(w[2]));
});

test('colour maths: parse, mix like color-mix, WCAG contrast, and a text colour that reaches 4.5:1 at any fill', () => {
  const { parseColor, toHex, mixFill, contrastRatio, readableOn } = diagram();
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('#1a1e1b'), { r: 26, g: 30, b: 27, a: 1 });
  assert.equal(parseColor('#00000080').a.toFixed(2), '0.50');
  assert.deepEqual(parseColor('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 });
  assert.equal(parseColor('rgba(10 20 30 / 50%)').a, 0.5);
  assert.equal(parseColor('red'), null); assert.equal(parseColor(5), null);
  const K = parseColor('#000'), W = parseColor('#fff');
  assert.equal(contrastRatio(K, W), 21); assert.equal(contrastRatio(W, W), 1);
  assert.ok(Math.abs(contrastRatio(parseColor('#777'), W) - 4.48) < 0.02, 'grey #777 on white is 4.48');
  assert.equal(toHex(mixFill(parseColor('#ff0000'), W, 0.5)), '#ff8080');
  assert.equal(toHex(mixFill(parseColor('#ff0000'), W, 0)), '#ffffff'); assert.equal(toHex(mixFill(parseColor('#ff0000'), W, 1)), '#ff0000');
  assert.equal(toHex(mixFill(parseColor('#ff000080'), W, 1)).slice(0, 3), '#ff', 'alpha counts as a fraction of the fill');
  for (const theme of [{ board: '#fff', fg: '#1a1e1b', acc: '#4f7a1d', mut: '#6b756e' }, { board: '#141a16', fg: '#e4e8e2', acc: '#c6de7a', mut: '#66736b' }].map(t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, parseColor(v)])))) {
    for (const c of ['#e5484d', '#f76b15', '#e2b203', '#46a758', '#12a5c1', '#8e4ec6', '#000000', '#ffffff', '#808080', '#777777', '#fff59d', '#0a1f44'])
      for (let f = 0; f <= 1.0001; f += 0.05) {
        const r = readableOn(parseColor(c), theme, f), bg = parseColor(r.bg), txt = parseColor(r.fin);
        assert.ok(contrastRatio(txt, bg) >= 4.5, `${c} at ${f.toFixed(2)} on ${toHex(theme.board)}: ${r.fin} on ${r.bg} = ${contrastRatio(txt, bg).toFixed(2)}`);
        if (r.link) assert.equal(r.link, r.fin);
      }
  }
  const lt = { board: parseColor('#fff'), fg: parseColor('#1a1e1b'), acc: parseColor('#4f7a1d'), mut: parseColor('#6b756e') };
  assert.equal(readableOn(parseColor('#46a758'), lt, 0.1).text, '', 'as drawn: the theme text stays');
  assert.equal(readableOn(parseColor('#46a758'), lt, 0.1).link, '');
  assert.equal(readableOn(parseColor('#0a1f44'), lt, 1).text, '#ffffff', 'a dark fill gets white text');
  assert.equal(readableOn(parseColor('#fff59d'), lt, 1).text, '', 'a light fill keeps the dark theme text');
  assert.notEqual(readableOn(parseColor('#46a758'), lt, 0.35).link, '', 'the link colour is swapped when the accent falls under 4.5:1');
});

test('colour views: fill rides one --fill variable on the world, the colour maths runs once per switch and per scheme change, and the views carry it', () => {
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8');
  assert.equal((css.match(/color-mix\(in srgb,var\(--nc\) calc\(var\(--fill,\.1\)\*100%\)/g) || []).length, 3, 'text/link nodes, the shape path and a folded group');
  assert.doesNotMatch(css, /var\(--nc\) 10%/);
  assert.match(VIEWER_JS, /w\.style\.setProperty\('--fill',v\?v\.fill:DEFAULT_FILL\)/);
  assert.match(VIEWER_JS, /addEventListener\('change',readable\)/, 'a colour-scheme change recomputes');
  assert.ok(!/function drawEdges[\s\S]*readable\(\)[\s\S]*\n\}/.test(VIEWER_JS.slice(VIEWER_JS.indexOf('function drawEdges'), VIEWER_JS.indexOf('function drawEdges') + 1500)), 'not per frame');
  assert.match(VIEWER_JS, /views\.map\(v=>\(\{id:v\.id,label:v\.label,fill:v\.fill,legend:/, 'ready and get carry fill');
});

// Host page API (viewer/viewer.js <host-bridge>): a designed page frames the viewer and drives it. The pure parts, loaded with the diagram helpers.
const hostApi = () => {
  const j = /\/\/ <jump-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/jump-helpers>/.exec(VIEWER_JS)[1];
  const d = /\/\/ <diagram-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/diagram-helpers>/.exec(VIEWER_JS)[1];
  const m = /\/\/ <host-bridge>[^\n]*\n([\s\S]*?)\/\/ <\/host-bridge>/.exec(VIEWER_JS);
  assert.ok(m, 'viewer.js keeps its <host-bridge> block');
  return new Function(`${j}\n${d}\n${m[1]}\nreturn { hostParse, hostModel, hostState, hostDerive, groupChildren, foldBox, routeEdge, hostBox, boundsOf, visibleBoxes, hostRect, hostGroupAt, hostDispatch, hostBridge, hostMove, reanchor, edgeList, foldLabelPx, HOST_OPS, FOLD_W, FOLD_H, FOLD_LS };`)();
};
const gbox = (id, x, y, w, h) => ({ id, type: 'group', label: id, x, y, width: w, height: h });
// G (0,0 600x400) holds a, b and the nested group H (300,0 280x200) holding c; d is outside, to the right.
const HNODES = [gbox('G', 0, 0, 600, 400), gbox('H', 300, 0, 280, 200), box('a', 20, 50, 100, 60), box('b', 20, 250, 100, 60), box('c', 320, 40, 100, 60), box('d', 800, 100, 100, 60)];
const HEDGES = [{ id: 'ab', fromNode: 'a', toNode: 'b' }, { id: 'ad', fromNode: 'a', toNode: 'd' }, { id: 'cd', fromNode: 'c', toNode: 'd', fromSide: 'right', toSide: 'left' }];
const hstate = (h = hostApi()) => h.hostState(HNODES, ['kind', 'owner']);

test('host: an envelope is ours only with type canvas:host; v must be 1; an unknown op is refused; req is a string or a number', () => {
  const { hostParse } = hostApi();
  assert.equal(hostParse(null), null); assert.equal(hostParse({ type: 'canvas:jump' }), null); assert.equal(hostParse('x'), null);
  assert.deepEqual(hostParse({ type: 'canvas:host', v: 1, op: 'get', req: 7 }), { req: 7, op: 'get', args: { type: 'canvas:host', v: 1, op: 'get', req: 7 } });
  assert.match(hostParse({ type: 'canvas:host', v: 2, op: 'get', req: 'r' }).error, /unsupported v/);
  assert.match(hostParse({ type: 'canvas:host', op: 'get' }).error, /unsupported v/);
  assert.match(hostParse({ type: 'canvas:host', v: 1, op: 'explode', req: 1 }).error, /unknown op/);
  assert.match(hostParse({ type: 'canvas:host', v: 1, op: 'toString' }).error, /unknown op/);
  assert.match(hostParse({ type: 'canvas:host', v: 1 }).error, /unknown op/);
  assert.equal(hostParse({ type: 'canvas:host', v: 1, op: 'get', req: {} }).req, undefined);
  assert.equal(hostParse({ type: 'canvas:host', v: 1, op: 'get', req: NaN }).req, undefined);
});

test('host: a group contains the nodes whose box lies inside it, nested groups and their children included', () => {
  const h = hostApi(), S = hstate(h), G = S.byId.get('G'), H = S.byId.get('H');
  assert.deepEqual(h.groupChildren(S.list, G).map(n => n.id).sort(), ['H', 'a', 'b', 'c']);
  assert.deepEqual(h.groupChildren(S.list, H).map(n => n.id), ['c']);
  assert.deepEqual(h.groupChildren(S.list, S.byId.get('a')), []);
  assert.ok(!h.groupChildren([box('e', 50, 50, 100, 100)], { x: 0, y: 0, width: 100, height: 100 }).length, 'a box that pokes out is not a child');
});

test('host: folding hides the children, nests (the outer group wins) and stays separate from the hidden set', () => {
  const h = hostApi(), S = hstate(h);
  h.hostDispatch(S, 'hide', { ids: ['a'] });
  h.hostDispatch(S, 'fold', { group: 'H' });
  assert.deepEqual([...S.D.hiddenAll].sort(), ['a', 'c']);
  h.hostDispatch(S, 'fold', { group: 'G' });
  assert.deepEqual([...S.D.hiddenAll].sort(), ['H', 'a', 'b', 'c']);
  assert.equal(S.D.foldOf.get('c'), 'G', 'the outermost folded group holds c');
  assert.equal(S.D.count.get('G'), 4);
  h.hostDispatch(S, 'unfold', { group: 'G' }); h.hostDispatch(S, 'unfold', { group: 'H' });
  assert.deepEqual([...S.D.hiddenAll], ['a'], 'a stays hidden by the page after an unfold');
  assert.deepEqual([...S.hidden], ['a']);
  const b = h.foldBox(S.byId.get('G'));
  assert.deepEqual([b.x, b.y, b.width, b.height], [0, 0, h.FOLD_W, h.FOLD_H]);
  assert.equal(h.foldBox(gbox('s', 5, 6, 100, 30)).height, 30, 'a small group is not made bigger');
});

test('host: an edge with one end in a folded group attaches to the folded box; both ends inside it: not drawn; a hidden end: not drawn', () => {
  const h = hostApi(), S = hstate(h), E = edgeListOf(h);
  const by = Object.fromEntries(E.map(e => [e.id, e]));
  assert.equal(h.routeEdge(by.ab, S.byId, S.D, S.hidden), by.ab, 'nothing folded: the edge as it is');
  h.hostDispatch(S, 'fold', { group: 'G' });
  assert.equal(h.routeEdge(by.ab, S.byId, S.D, S.hidden), null, 'both ends inside the folded group');
  const r = h.routeEdge(by.ad, S.byId, S.D, S.hidden), fb = h.foldBox(S.byId.get('G'));
  assert.equal(r.fs, 'right'); assert.equal(r.ts, 'left');
  assert.deepEqual(r.p0, { x: fb.x + fb.width, y: fb.y + fb.height / 2 }, 'leaves the folded box');
  assert.deepEqual(r.p1, by.ad.p1, 'the end that did not move keeps its point');
  assert.deepEqual(h.routeEdge(by.cd, S.byId, S.D, S.hidden).p0, r.p0, 'a nested child folds with its group');
  h.hostDispatch(S, 'hide', { ids: ['d'] });
  assert.equal(h.routeEdge(by.ad, S.byId, S.D, S.hidden), null, 'an end hidden by the page');
  h.hostDispatch(S, 'unfold', { group: 'G' });
  assert.equal(h.routeEdge(by.ab, S.byId, S.D, S.hidden), by.ab);
  h.hostDispatch(S, 'hide', { ids: ['G'] }); h.hostDispatch(S, 'fold', { group: 'G' });
  assert.equal(h.routeEdge(by.ad, S.byId, S.D, new Set(['G'])), null, 'the folded group itself is hidden');
});
function edgeListOf(h) {
  const j = /\/\/ <jump-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/jump-helpers>/.exec(VIEWER_JS)[1];
  const d = /\/\/ <diagram-helpers>[^\n]*\n([\s\S]*?)\/\/ <\/diagram-helpers>/.exec(VIEWER_JS)[1];
  return new Function(`${j}\n${d}\nreturn edgeList;`)()(HNODES, HEDGES);
}

test('host: hide, show and setHidden (replace); dim, undim and setDimmed; unknown ids are reported and the rest apply', () => {
  const { hostDispatch } = hostApi(), S = hstate();
  let r = hostDispatch(S, 'hide', { ids: ['a', 'zzz', 'b'] });
  assert.deepEqual(r.reply, { ok: true, unknown: ['zzz'] }); assert.equal(r.fx.redraw, true); assert.deepEqual([...S.hidden], ['a', 'b']);
  r = hostDispatch(S, 'show', { ids: ['a'] }); assert.deepEqual([...S.hidden], ['b']);
  r = hostDispatch(S, 'setHidden', { ids: ['c', 'd'] }); assert.deepEqual([...S.hidden].sort(), ['c', 'd'], 'replaces the set');
  assert.equal(r.fx.redraw, true);
  r = hostDispatch(S, 'setHidden', { ids: ['d', 'c'] }); assert.equal(r.fx.redraw, undefined, 'no change, no redraw');
  hostDispatch(S, 'dim', { ids: ['a'] }); hostDispatch(S, 'dim', { ids: ['b'] }); hostDispatch(S, 'undim', { ids: ['a'] });
  assert.deepEqual([...S.dimmed], ['b']);
  hostDispatch(S, 'setDimmed', { ids: ['c'] }); assert.deepEqual([...S.dimmed], ['c']);
  assert.deepEqual([...S.hidden].sort(), ['c', 'd'], 'dimming is separate from hiding');
  for (const bad of [{}, { ids: 'a' }, { ids: [1] }]) assert.equal(hostDispatch(S, 'hide', bad).reply.ok, false, JSON.stringify(bad));
  hostDispatch(S, 'select', { id: 'a' }); hostDispatch(S, 'fold', { group: 'H' });
  r = hostDispatch(S, 'showAll', {}); assert.equal(r.fx.redraw, true);
  assert.ok(!S.hidden.size && !S.dimmed.size && !S.folded.size && S.D.hiddenAll.size === 0);
  assert.equal(S.selected, 'a', 'showAll leaves the selection');
  assert.equal(hostDispatch(S, 'showAll', {}).fx.redraw, undefined);
});

test('host: colorBy, select, fold, focus, fit and get answer or refuse', () => {
  const h = hostApi(), { hostDispatch } = h, S = hstate(h);
  assert.deepEqual(hostDispatch(S, 'colorBy', { id: 'owner' }).reply, { ok: true, colorBy: 'owner' });
  assert.equal(hostDispatch(S, 'colorBy', { id: 'owner' }).fx.colorBy, 'owner');
  assert.equal(hostDispatch(S, 'colorBy', { id: null }).fx.colorBy, '', 'null is "As drawn"');
  const nope = hostDispatch(S, 'colorBy', { id: 'nope' }); assert.equal(nope.reply.ok, false); assert.equal(nope.fx.colorBy, undefined);
  assert.equal(hostDispatch(S, 'select', { id: 'a' }).fx.select, true); assert.equal(S.selected, 'a');
  assert.equal(hostDispatch(S, 'select', { id: 'x' }).reply.ok, false); assert.equal(S.selected, 'a');
  hostDispatch(S, 'select', { id: null }); assert.equal(S.selected, null);
  assert.equal(hostDispatch(S, 'fold', { group: 'a' }).reply.error, 'not a group: a');
  assert.deepEqual(hostDispatch(S, 'fold', { group: 'zz' }).reply.unknown, ['zz']);
  assert.equal(hostDispatch(S, 'fold', {}).reply.ok, false);
  assert.deepEqual(hostDispatch(S, 'fold', { group: 'G' }).reply, { ok: true, children: 4 });
  hostDispatch(S, 'hide', { ids: ['d'] });
  let r = hostDispatch(S, 'focus', { ids: ['a', 'd', 'c', 'q'], fit: 'whole' });
  assert.equal(r.reply.ok, false, 'a, c are folded away, d is hidden: nothing visible'); assert.deepEqual(r.reply.unknown, ['q']);
  r = hostDispatch(S, 'focus', { ids: ['G', 'd', 'q'] });
  assert.deepEqual(r.fx.focus, { ids: ['G'], fit: 'width' }); assert.deepEqual(r.reply.unknown, ['q']);
  assert.equal(hostDispatch(S, 'focus', { ids: ['G'], fit: 'tall' }).reply.ok, false);
  assert.equal(hostDispatch(S, 'focus', { ids: ['G'], fit: 'whole' }).fx.focus.fit, 'whole');
  assert.equal(hostDispatch(S, 'fit', {}).fx.fitAll, true);
  assert.deepEqual(h.boundsOf(h.visibleBoxes(S)), { x: 0, y: 0, width: h.FOLD_W, height: h.FOLD_H }, 'fit counts the folded box, not the folded children, and skips hidden nodes');
  S.cam = () => ({ sc: 2, tx: -100, ty: 50, vw: 800, vh: 600 });
  r = hostDispatch(S, 'get', {});
  assert.deepEqual(r.reply, { ok: true, camera: { sc: 2, tx: -100, ty: 50 }, rect: [50, -25, 400, 300], colorBy: null, hidden: ['d'], dimmed: [], selected: null, folded: ['G'], placed: {}, views: [{ id: 'kind', label: 'kind', legend: [] }, { id: 'owner', label: 'owner', legend: [] }] });
  assert.equal(hostDispatch(S, 'nope', {}).reply.ok, false);
  hostDispatch(S, 'hide', { ids: ['G', 'a', 'b', 'c', 'H', 'd'] });
  assert.equal(hostDispatch(S, 'fit', {}).reply.ok, false, 'nothing visible: no fit');
});

test('host: the visible rectangle, and the group under a world point (the smallest visible one)', () => {
  const h = hostApi(), S = hstate(h);
  assert.deepEqual(h.hostRect({ sc: 0.5, tx: 100, ty: -40, vw: 1000, vh: 500 }), [-200, 80, 2000, 1000]);
  assert.equal(h.hostGroupAt(S, 330, 50), 'H'); assert.equal(h.hostGroupAt(S, 50, 300), 'G'); assert.equal(h.hostGroupAt(S, 700, 300), null);
  h.hostDispatch(S, 'hide', { ids: ['H'] }); assert.equal(h.hostGroupAt(S, 330, 50), 'G');
  h.hostDispatch(S, 'fold', { group: 'G' }); assert.equal(h.hostGroupAt(S, 50, 300), null, 'a folded group answers only inside its small box');
  assert.equal(h.hostGroupAt(S, 50, 30), 'G');
});

test('host: the bridge is inert unframed or under a cross-origin parent, and answers only its same-origin parent', () => {
  const h = hostApi();
  const mkWin = (parentOf, sent) => {
    const w = { listeners: [], innerWidth: 800, innerHeight: 600, location: { pathname: '/m/' }, addEventListener(t, f) { if (t === 'message') this.listeners.push(f); } };
    w.parent = parentOf === 'self' ? w : parentOf === 'cross' ? { get location() { throw new Error('SecurityError'); }, postMessage() { sent.push('LEAK'); } }
      : { location: { origin: 'http://h' }, postMessage: (m, o) => sent.push([m, o]) };
    return w;
  };
  for (const kind of ['self', 'cross']) {
    const sent = [], w = mkWin(kind, sent), S = hstate(h);
    const b = h.hostBridge({ win: w, origin: 'http://h', S, recs: new Map(), edges: [], apply() {}, cam: () => ({ sc: 1, tx: 0, ty: 0 }) });
    assert.equal(b.on, false, kind); b.ready(); b.click(null, 0, 0); b.colorChanged('x'); assert.deepEqual(sent, [], kind); assert.equal(w.listeners.length, 0, kind);
  }
  const sent = [], w = mkWin('same', sent), S = hstate(h); let applied = 0;
  const b = h.hostBridge({ win: w, origin: 'http://h', S, recs: new Map(), edges: [], apply() { applied++; }, cam: () => ({ sc: 1, tx: 0, ty: 0 }) });
  assert.equal(b.on, true); assert.equal(w.listeners.length, 1);
  b.ready();
  assert.deepEqual(sent[0], [{ type: 'canvas:event', v: 1, event: 'ready', canvas: '/m/', nodes: 6, groups: ['G', 'H'], colorBy: ['kind', 'owner'], views: [{ id: 'kind', label: 'kind', legend: [] }, { id: 'owner', label: 'owner', legend: [] }] }, 'http://h']);
  const send = (data, o = {}) => w.listeners[0]({ data, source: w.parent, origin: 'http://h', ...o });
  sent.length = 0;
  send({ type: 'canvas:host', v: 1, op: 'hide', ids: ['a', 'zz'], req: 1 });
  assert.deepEqual(sent, [[{ type: 'canvas:reply', v: 1, req: 1, ok: true, unknown: ['zz'] }, 'http://h']]); assert.equal(applied, 1);
  sent.length = 0;
  send({ type: 'canvas:host', v: 1, op: 'hide', ids: ['b'] }); assert.deepEqual(sent, [], 'no req, no reply');
  send({ type: 'canvas:host', v: 2, op: 'get', req: 'x' }); assert.equal(sent[0][0].ok, false); assert.match(sent[0][0].error, /unsupported v/);
  send({ type: 'canvas:host', v: 1, op: 'bogus', req: 'y' }); assert.equal(sent[1][0].ok, false);
  send({ type: 'canvas:host', v: 1, op: 'hide', ids: 5, req: 'z' }); assert.equal(sent[2][0].ok, false);
  sent.length = 0;
  send({ type: 'canvas:host', v: 1, op: 'get', req: 2 }, { origin: 'http://evil' });
  send({ type: 'canvas:host', v: 1, op: 'get', req: 3 }, { source: {} });
  send({ type: 'canvas:host', v: 1, op: 'get', req: 4 }, { origin: 'null' });
  assert.deepEqual(sent, [], 'a message from another origin or another window is ignored');
  b.colorChanged('kind'); b.colorChanged('kind'); b.colorChanged('');
  assert.deepEqual(sent.map(x => [x[0].event, x[0].id]), [['colorBy', 'kind'], ['colorBy', null]], 'one event per change of the colour view');
  sent.length = 0;
  send({ type: 'canvas:host', v: 1, op: 'select', id: 'a', req: 5 });
  assert.deepEqual(sent.map(x => x[0].event || x[0].type), ['select', 'canvas:reply']);
  assert.ok(sent.every(x => x[1] === 'http://h'), 'always posts with the page origin as the target');
});

test('host: the bridge sits in one block; unframed it changes nothing; chrome=0 hides the bar and the hint; hidden nodes leave search and fit', () => {
  assert.equal((VIEWER_JS.match(/^\/\/ <host-bridge>/gm) || []).length, 1); assert.equal((VIEWER_JS.match(/^\/\/ <\/host-bridge>/gm) || []).length, 1);
  assert.match(VIEWER_JS, /get\('chrome'\)==='0'[^\n]*nochrome/);
  assert.match(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8'), /\.nochrome #bar,\.nochrome #help/);
  assert.match(VIEWER_JS, /targets\.filter\(b=>!host\.hidden\(b\.id\)/, 'search skips hidden nodes');
  assert.match(VIEWER_JS, /const fitAll=\(\)=>\{const b=boundsOf\(visibleBoxes\(S\)\)/, 'fit-all uses visible nodes only');
  assert.match(VIEWER_JS, /function paint\(\)\{\n raf=0;host\.sync\(\);/, 'state reaches the DOM inside the one paint per frame');
  assert.match(VIEWER_JS, /requestAnimationFrame\(\(\)=>host\.ready\(\)\)/); assert.match(VIEWER_JS, /pageshow',e=>\{if\(e\.persisted\)\{host\.ready\(\)/, 'ready again on a bfcache restore');
  assert.match(VIEWER_JS, /host\.click\(drag\.el[^\n]*\n const j=/, 'the click event goes out before a jump');
});

test('viewer: ?legend=0 hides the colour legend; ready and get carry each colour view\'s label and legend', () => {
  assert.ok(/get\('legend'\)==='0'\)document\.body\.classList\.add\('nolegend'\)/.test(VIEWER_JS));
  assert.ok(/\.nolegend #legend\{display:none\}/.test(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8')));
  assert.ok(/event:'ready'[^\n]*views:S\.keys/.test(VIEWER_JS), 'ready carries views');
  assert.ok(/folded:\[\.\.\.S\.folded\],placed:Object\.fromEntries\(S\.placed\),views:S\.keys/.test(VIEWER_JS), 'get carries views');
});


// place / unplace: the page moves nodes for this load; the model, folds, edges and get follow.
test('host: place moves the named boxes, reports unknown ids, and get reports placed', () => {
  const h = hostApi(), S = hstate(h);
  const r = h.hostDispatch(S, 'place', { positions: { a: [1000, 20], zzz: [0, 0], d: [5, 6] } });
  assert.deepEqual(r.reply, { ok: true, unknown: ['zzz'], placed: ['a', 'd'] });
  assert.deepEqual(r.fx.moved, ['a', 'd']); assert.equal(r.fx.redraw, true);
  assert.deepEqual([S.byId.get('a').x, S.byId.get('a').y, S.byId.get('a').width], [1000, 20, 100], 'size is kept');
  assert.deepEqual(h.hostDispatch(S, 'get', {}).reply.placed, { a: [1000, 20], d: [5, 6] });
  assert.equal(h.hostDispatch(S, 'place', { positions: { a: [1000, 20] } }).fx.redraw, undefined, 'no change, no redraw');
  assert.deepEqual(h.hostDispatch(S, 'place', { positions: {} }).reply, { ok: true, unknown: [], placed: [] });
});

test('host: place rejects bad coordinates and bad envelopes without throwing or moving anything', () => {
  const h = hostApi(), S = hstate(h);
  for (const bad of [[NaN, 0], [Infinity, 0], [0, -Infinity], ['1', 2], [1], [1, 2, 3], null, 'x', { x: 1, y: 2 }]) {
    const r = h.hostDispatch(S, 'place', { positions: { b: [7, 8], a: bad } });
    assert.equal(r.reply.ok, false, JSON.stringify(bad)); assert.deepEqual(r.reply.invalid, ['a']);
    assert.equal(r.fx.moved, undefined); assert.deepEqual([S.byId.get('b').x, S.byId.get('b').y], [20, 250], 'atomic: the valid one did not move either');
  }
  for (const bad of [undefined, null, [], 'a', 3]) assert.equal(h.hostDispatch(S, 'place', { positions: bad }).reply.ok, false);
  assert.equal(S.placed.size, 0);
});

test('host: unplace restores file positions, all or by ids, and only what was placed', () => {
  const h = hostApi(), S = hstate(h);
  h.hostDispatch(S, 'place', { positions: { a: [1, 2], b: [3, 4], c: [5, 6] } });
  let r = h.hostDispatch(S, 'unplace', { ids: ['a', 'zzz', 'd'] });
  assert.deepEqual(r.reply, { ok: true, unknown: ['zzz'], restored: ['a'] }); assert.deepEqual(r.fx.moved, ['a']);
  assert.deepEqual([S.byId.get('a').x, S.byId.get('a').y], [20, 50]); assert.deepEqual(Object.keys(h.hostDispatch(S, 'get', {}).reply.placed), ['b', 'c']);
  assert.equal(h.hostDispatch(S, 'unplace', { ids: 'b' }).reply.ok, false);
  r = h.hostDispatch(S, 'unplace', {});
  assert.deepEqual(r.reply.restored, ['b', 'c']); assert.deepEqual(h.hostDispatch(S, 'get', {}).reply.placed, {});
  assert.deepEqual([S.byId.get('b').x, S.byId.get('b').y, S.byId.get('c').x, S.byId.get('c').y], [20, 250, 320, 40]);
  assert.equal(h.hostDispatch(S, 'unplace', {}).fx.redraw, undefined, 'nothing placed, no redraw');
  h.hostDispatch(S, 'place', { positions: { a: [9, 9] } }); h.hostDispatch(S, 'place', { positions: { a: [20, 50] } });
  assert.deepEqual(h.hostDispatch(S, 'get', {}).reply.placed, {}, 'placing back at the file position is no override');
});

test('host: edges re-anchor on a placed node, automatic sides follow, given sides stay, and a folded group reroutes from its new place', () => {
  const h = hostApi(), S = hstate(h), E = edgeListOf(h), by = Object.fromEntries(E.map(e => [e.id, e]));
  assert.deepEqual([by.ab.fs, by.ab.ts], ['bottom', 'top']);
  h.hostDispatch(S, 'place', { positions: { b: [400, 50], d: [900, 700] } });
  for (const e of E) h.reanchor(e, S.byId.get(e.from), S.byId.get(e.to));
  assert.deepEqual([by.ab.fs, by.ab.ts], ['right', 'left'], 'b is now to the right of a');
  assert.deepEqual(by.ab.p0, { x: 120, y: 80 }); assert.deepEqual(by.ab.p1, { x: 400, y: 80 });
  assert.deepEqual([by.cd.fs, by.cd.ts], ['right', 'left'], 'given sides stay'); assert.deepEqual(by.cd.p1, { x: 900, y: 730 });
  assert.deepEqual(by.cd.p0, { x: 420, y: 70 });
  h.hostDispatch(S, 'fold', { group: 'G' });
  const r = h.routeEdge(by.ad, S.byId, S.D, S.hidden), fb = h.foldBox(S.byId.get('G'));
  assert.deepEqual(r.p1, by.ad.p1, 'the end outside follows d'); assert.deepEqual([r.fs, r.p0], ['bottom', { x: fb.x + fb.width / 2, y: fb.y + fb.height }], 'leaves the folded box toward the moved d');
});

test('host: fold membership follows a place', () => {
  const h = hostApi(), S = hstate(h);
  assert.deepEqual(h.groupChildren(S.list, S.byId.get('G')).map(n => n.id).sort(), ['H', 'a', 'b', 'c']);
  h.hostDispatch(S, 'place', { positions: { d: [30, 330], a: [2000, 0] } });   // d into G, a out of it
  const kids = h.groupChildren(S.list, S.byId.get('G')).map(n => n.id).sort();
  assert.deepEqual(kids, ['H', 'b', 'c', 'd']);
  assert.equal(h.hostDispatch(S, 'fold', { group: 'G' }).reply.children, 4);
  assert.equal(S.D.foldOf.get('d'), 'G'); assert.ok(!S.D.foldOf.has('a'));
  h.hostDispatch(S, 'hide', { ids: ['b'] }); h.hostDispatch(S, 'place', { positions: { c: [330, 50] } });
  assert.ok(S.hidden.has('b') && S.folded.has('G'), 'hidden and folded stay across a place');
  h.hostDispatch(S, 'unplace', {}); assert.equal(S.D.foldOf.has('d'), false, 'unplace recomputes the folds');
});
test('host: placed nodes move group hit-testing, fit bounds and focus boxes', () => {
  const h = hostApi(), S = hstate(h);
  h.hostDispatch(S, 'place', { positions: { H: [1000, 1000] } });
  assert.equal(h.hostGroupAt(S, 1100, 1100), 'H'); assert.equal(h.hostGroupAt(S, 400, 100), 'G', 'H left G; its old spot is G');
  assert.deepEqual(h.boundsOf(h.visibleBoxes(S)), { x: 0, y: 0, width: 1280, height: 1200 });
  assert.deepEqual([h.hostBox(S, 'H').x, h.hostBox(S, 'H').y], [1000, 1000]);
});

// Per-group folded size (25 Nov): foldWidth, foldHeight, foldLabelSize.
test('host: a folded group takes its own foldWidth, foldHeight and foldLabelSize; without them 260 x 48, label 20; min() with the group; bad values fall back', () => {
  const h = hostApi();
  const nodes = [{ ...gbox('P', 0, 0, 800, 500), foldWidth: 340, foldHeight: 72, foldLabelSize: 24 }, gbox('Q', 0, 600, 800, 500), { ...gbox('R', 1000, 0, 200, 40), foldWidth: 340, foldHeight: 72 },
    { ...gbox('B', 1000, 600, 800, 500), foldWidth: -5, foldHeight: 'x', foldLabelSize: NaN }, box('p1', 20, 50), box('q1', 20, 650), box('o', 1500, 100)];
  const S = h.hostState(nodes, []);
  const bx = id => { const b = h.foldBox(S.byId.get(id)); return [b.width, b.height, h.foldLabelPx(S.byId.get(id))]; };
  assert.deepEqual(bx('P'), [340, 72, 24]);
  assert.deepEqual(bx('Q'), [260, 48, 20]);
  assert.deepEqual(bx('R').slice(0, 2), [200, 40], 'min() with a smaller group');
  assert.deepEqual(bx('B'), [260, 48, 20], 'not a positive number: the default');
  h.hostDispatch(S, 'fold', { group: 'P' });
  assert.deepEqual([h.hostBox(S, 'P').width, h.hostBox(S, 'P').height], [340, 72]);
  assert.equal(h.hostGroupAt(S, 330, 70), 'P', 'hit-test uses the bigger box'); assert.equal(h.hostGroupAt(S, 330, 80), null);
  assert.deepEqual(h.boundsOf([h.hostBox(S, 'P')]), { x: 0, y: 0, width: 340, height: 72 });
  const r = h.routeEdge({ id: 'e', fromNode: 'p1', from: 'p1', to: 'o', toNode: 'o', fs: 'right', ts: 'left', p0: { x: 0, y: 0 }, p1: { x: 1500, y: 130 } }, S.byId, S.D, S.hidden);
  assert.equal(r.fs, 'right'); assert.deepEqual(r.p0, { x: 340, y: 36 }, 'ends on the outline of the 340 x 72 box');
});

test('check: foldWidth, foldHeight and foldLabelSize must be positive numbers on group nodes', () => {
  const d = tmp();
  save(d, { nodes: [{ id: 'ok', type: 'group', label: 'a', x: 0, y: 0, width: 500, height: 300, foldWidth: 340, foldHeight: 72, foldLabelSize: 24 },
    { id: 'bad', type: 'group', label: 'b', x: 0, y: 400, width: 500, height: 300, foldWidth: 0, foldHeight: '72', foldLabelSize: -1 },
    { id: 'inf', type: 'group', label: 'c', x: 0, y: 800, width: 500, height: 300, foldWidth: null },
    box('t', 600, 0, 200, 100, { foldWidth: 300 })], edges: [] });
  const r = check(d), w = r.warnings.join('\n');
  assert.deepEqual(r.errors, []);
  assert.ok(!/ok: fold/.test(w), w);
  assert.match(w, /bad: foldWidth 0 is not a positive number/); assert.match(w, /bad: foldHeight "72" is not a positive number/); assert.match(w, /bad: foldLabelSize -1 is not/);
  assert.match(w, /inf: foldWidth null is not a positive number/);
  assert.match(w, /t: foldWidth is only for group nodes/);
});

// "edgesAboveGroups": groups in their own layer under the edges.
test('edgesAboveGroups: load and save keep it, check warns when it is not a boolean', () => {
  const d = tmp(); writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [], edges: [], edgesAboveGroups: true }));
  const cv = load(d); save(d, cv);
  assert.equal(JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8')).edgesAboveGroups, true);
  const w = v => { const e = tmp(); writeFileSync(join(e, 'canvas.json'), JSON.stringify({ nodes: [], edges: [], ...(v === undefined ? {} : { edgesAboveGroups: v }) })); return check(e).warnings.filter(x => x.startsWith('edgesAboveGroups')); };
  assert.equal(w(true).length, 0); assert.equal(w(false).length, 0); assert.equal(w().length, 0);
  assert.equal(w('yes').length, 1); assert.equal(w(1).length, 1);
});

test('edgesAboveGroups: the viewer puts #gworld (groups only) before the edges SVG, with the world transform; without the flag nothing changes', () => {
  assert.match(VIEWER_JS, /cv\.edgesAboveGroups===true\?document\.createElement\('div'\):null/, 'only a true flag makes the layer');
  assert.match(VIEWER_JS, /vp\.insertBefore\(gworld,world\)/, 'the group layer is inserted before #world; the edges SVG is then inserted before #world, after it');
  assert.ok(VIEWER_JS.indexOf('vp.insertBefore(gworld,world)') < VIEWER_JS.indexOf('vp.insertBefore(svg,world)'), 'gworld, then edges, then #world');
  assert.match(VIEWER_JS, /\(gworld\|\|world\)\.appendChild\(d\);reg\(g\.id/, 'groups go to #gworld only when it exists, else to #world as before');
  assert.match(VIEWER_JS, /if\(gworld\)gworld\.style\.transform=world\.style\.transform;/, 'same transform, same paint()');
  assert.match(VIEWER_JS, /for\(const w of \[world,gworld\]\)if\(w\)w\.style\.setProperty\('--fill'/, 'the fill share reaches folded groups in the new layer');
  assert.match(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8'), /#world,#gworld\{position:absolute/);
});

// "groupLabels": "inside": each group's label inside its own panel.
test('groupLabels: load and save keep it, check warns on other values, the viewer moves the label only when inside', () => {
  const d = tmp(); writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [], edges: [], groupLabels: 'inside' }));
  const cv = load(d); save(d, cv);
  assert.equal(JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8')).groupLabels, 'inside');
  const w = v => { const e = tmp(); writeFileSync(join(e, 'canvas.json'), JSON.stringify({ nodes: [], edges: [], ...(v === undefined ? {} : { groupLabels: v }) })); return check(e).warnings.filter(x => x.startsWith('groupLabels')); };
  assert.equal(w().length, 0); assert.equal(w('inside').length, 0); assert.equal(w('above').length, 0);
  assert.equal(w('left').length, 1); assert.equal(w(true).length, 1);
  assert.match(VIEWER_JS, /if\(cv\.groupLabels==='inside'\)document\.body\.classList\.add\('glin'\)/);
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8');
  assert.match(css, /\.glin \.g:not\(\.fold\) \.gl\{top:12px\}/, 'inside, and a folded group keeps its own header layout');
});


// will-change:transform only while the camera moves: a permanent hint kept Chrome's raster at the first-drawn scale (soft borders, icons and text after zooming in).
test('viewer: will-change is not permanent, the mv class carries it and is cleared after the camera settles', () => {
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/viewer.css'), 'utf8');
  const rules = css.split('}').filter(r => r.includes('will-change'));
  assert.equal(rules.length, 1);
  assert.match(rules[0], /\n#vp\.mv #world,#vp\.mv #gworld\{will-change:transform$/, 'only under #vp.mv');
  assert.match(VIEWER_JS, /vp\.classList\.add\('mv'\);clearTimeout\(mvT\);mvT=setTimeout\(\(\)=>vp\.classList\.remove\('mv'\),MV_MS\)/);
});

const CANOPY = { scheme: 'dark', dark: { bg: '#090B0E', dot: '#1C2129', fg: '#E7EAEE', mut: '#8C95A2', panel: '#111419F0', 'panel-s': '#111419', line: '#262B34', ctl: '#171B21', 'ctl-h': '#1F242C', board: '#0F1216', ph: '#3A404B', acc: '#6CC4FF', edge: '#5A6372' } };
const themed = theme => { const d = tmp(); mkdirSync(join(d, 'boards')); writeFileSync(join(d, 'boards/A.html'), '<p>a</p>'); writeFileSync(join(d, 'canvas.json'), JSON.stringify({ nodes: [N('A', 0, 0)], theme })); return d; };

test('check: theme accepts a valid one, flags unknown keys, bad colours and bad schemes', () => {
  assert.deepEqual(check(themed(CANOPY)).errors, []);
  assert.deepEqual(check(themed({ scheme: 'auto', light: { bg: 'rgb(1, 2, 3)', fg: 'hsla(120, 50%, 50%, 0.5)', acc: '#abc', dot: '#abcd' } })).errors, []);
  const e = r => check(themed(r)).errors.join('\n');
  assert.match(e({ colours: {} }), /unknown key "colours"/);
  assert.match(e({ dark: { background: '#000' } }), /unknown variable "background"/);
  assert.match(e({ dark: { bg: 'red' } }), /theme\.dark\.bg: "red" is not a colour/);
  assert.match(e({ dark: { bg: '#12' } }), /not a colour/);
  assert.match(e({ light: { bg: 'var(--x)' } }), /not a colour/);
  assert.match(e({ light: { bg: 'rgb(0,0,0);}body{x:y' } }), /not a colour/);
  assert.match(e({ scheme: 'sepia' }), /theme\.scheme "sepia"/);
  assert.match(e({ dark: 'x' }), /theme\.dark must be an object/);
  assert.match(check(themed('x')).errors.join(), /theme must be an object/);
});

test('publish: the theme is carried into the staged canvas.json, and the viewer page applies it before first paint', () => {
  const t = stage(themed(CANOPY));
  assert.deepEqual(JSON.parse(readFileSync(join(t, 'canvas.json'), 'utf8')).theme, CANOPY);
  const html = readFileSync(join(t, 'index.html'), 'utf8');
  assert.ok(html.indexOf('canvas.json') < html.indexOf('viewer.js'), 'the theme script runs in the head, before viewer.js');
  assert.match(html, /data-scheme/);
});
