// The demo canvas (examples/demo): canvas check has nothing to report, it shows the features its README lists, its colours
// meet WCAG 2 by the viewer's own contrast code (viewer/viewer.js <diagram-helpers>), its host page speaks only the host API,
// and its export holds every file it refers to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../lib/check.mjs';
import { exportSite, MARKER } from '../lib/publish.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = join(ROOT, 'examples', 'demo');
const VIEWER_JS = readFileSync(join(ROOT, 'viewer', 'viewer.js'), 'utf8');
const block = name => {
  const m = new RegExp(`// <${name}>[^\\n]*\\n([\\s\\S]*?)// </${name}>`).exec(VIEWER_JS);
  assert.ok(m, `viewer.js keeps its <${name}> block`);
  return m[1];
};
const helpers = () => new Function(`${block('jump-helpers')}\n${block('diagram-helpers')}\nreturn { canvasColor, parseColor, contrastRatio, readableOn, colorViews, mixFill };`)();
const hostOps = () => new Function(`${block('jump-helpers')}\n${block('diagram-helpers')}\n${block('host-bridge')}\nreturn HOST_OPS;`)();
const demo = () => JSON.parse(readFileSync(join(DEMO, 'canvas.json'), 'utf8'));

test('demo: canvas check reports no errors and no warnings', () => {
  assert.deepEqual(check(DEMO), { errors: [], warnings: [] });
});

test('demo: shows the features its README lists', () => {
  const c = demo(), of = t => c.nodes.filter(n => n.type === t);
  assert.ok(of('file').length >= 5, 'HTML boards');
  assert.ok(of('file').some(n => n.mode === 'click'), 'a click-to-play board');
  assert.ok(of('group').length >= 6, 'groups and swimlanes');
  assert.ok(of('link').length >= 1, 'a link node');
  assert.ok(new Set(c.nodes.map(n => n.styleAttributes?.shape).filter(Boolean)).size >= 4, 'several node shapes');
  assert.ok(c.nodes.filter(n => n.icon).length >= 12, 'Lucide icons');
  assert.ok(c.nodes.some(n => n.jump), 'a node that jumps');
  assert.ok(c.nodes.some(n => /\]\(#board=/.test(n.text || '')), 'links that move the canvas');
  assert.ok(c.edges.filter(e => e.label).length >= 8, 'labelled edges');
  assert.equal(c.groupLabels, 'inside');
  assert.equal(c.edgesAboveGroups, true);
  assert.deepEqual(c.colorBy.map(v => v.id), ['team', 'status', 'path']);
  assert.ok(c.colorBy.every(v => v.legend?.length), 'every colour view has a legend');
  assert.ok(c.colorBy.some(v => Object.values(v.nodes).some(e => e.icon)), 'a view swaps icons');
  assert.ok(c.colorBy.some(v => Object.keys(v.edges || {}).length), 'a view colours edges');
  assert.ok(c.theme?.light && c.theme?.dark, 'a custom theme, light and dark');
});

test('demo: the theme meets WCAG 2 contrast in light and in dark', () => {
  const { parseColor, contrastRatio } = helpers(), t = demo().theme;
  assert.equal(t.scheme, 'auto');
  for (const set of ['light', 'dark']) {
    const c = Object.fromEntries(Object.entries(t[set]).map(([k, v]) => [k, parseColor(v)]));
    // text and links on boards and on the page: 4.5:1; edges (lines) on the page: 3:1
    for (const [fg, bg, min] of [['fg', 'board', 4.5], ['mut', 'board', 4.5], ['acc', 'board', 4.5], ['fg', 'bg', 4.5], ['mut', 'bg', 4.5], ['edge', 'bg', 3]]) {
      const r = contrastRatio(c[fg], c[bg]);
      assert.ok(r >= min, `${set}: ${fg} on ${bg} is ${r.toFixed(2)}:1, under ${min}:1`);
    }
  }
});

test('demo: colour views keep the designed text colours; icons, edges and lane labels reach 3:1', () => {
  const H = helpers(), c = demo(), byId = new Map(c.nodes.map(n => [n.id, n]));
  for (const set of ['light', 'dark']) {
    const t = Object.fromEntries(Object.entries(c.theme[set]).map(([k, v]) => [k, H.parseColor(v)]));
    const theme = { board: t.board, fg: t.fg, acc: t.acc, mut: t.mut };
    for (const v of H.colorViews(c)) {
      for (const [id, e] of Object.entries(v.nodes)) {
        const hex = H.canvasColor(e.color);
        if (!hex) continue;
        // readableOn answers '' where the stylesheet's colour already reaches 4.5:1 on the tinted node, else the colour it switches to
        const nc = H.parseColor(hex), r = H.readableOn(nc, theme, v.fill), at = `${set} · ${v.id} · ${id}`, text = byId.get(id).text || '';
        assert.equal(r.text, '', `${at}: text needs no override`);
        if (/\]\(/.test(text)) assert.equal(r.link, '', `${at}: links need no override`);
        if (/^>/m.test(text)) assert.equal(r.mut, '', `${at}: quotes need no override`);
        const icon = r.icon ? H.parseColor(r.icon) : { ...nc, a: 1 };  // the viewer draws an icon under 3:1 in the text colour
        assert.ok(H.contrastRatio(icon, H.parseColor(r.bg)) >= 3, `${at}: icon under 3:1`);
      }
      for (const [id, e] of Object.entries(v.edges)) {
        const hex = H.canvasColor(e.color);
        if (!hex) continue;
        const r = H.contrastRatio(H.parseColor(hex), t.bg);
        assert.ok(r >= 3, `${set} · ${v.id} · edge ${id}: ${r.toFixed(2)}:1 on the page, under 3:1`);
      }
    }
    // a coloured group draws its label in its colour over 5% of that colour on the page (viewer.css .g.c); 28 px semibold is large text
    for (const g of c.nodes.filter(n => n.type === 'group' && n.color)) {
      const gc = H.parseColor(H.canvasColor(g.color)), r = H.contrastRatio(gc, H.mixFill(gc, t.bg, 0.05));
      assert.ok(r >= 3, `${set} · group ${g.id}: label ${r.toFixed(2)}:1, under 3:1`);
    }
  }
});

test('demo: each board is drawn at the width it was designed for, with the shared stylesheet', () => {
  for (const n of demo().nodes.filter(n => n.type === 'file')) {
    const html = readFileSync(join(DEMO, n.file), 'utf8');
    const m = /<meta name="viewport" content="width=(\d+)">/.exec(html);
    assert.ok(m, `${n.file}: a fixed-width viewport`);
    assert.equal(Number(m[1]), n.width, `${n.file}: viewport width is the node width`);
    assert.ok(html.includes('<link rel="stylesheet" href="shoreline.css">'), `${n.file}: links shoreline.css`);
  }
});

test('demo: host.html uses only host API ops and checks who sent each message', () => {
  const ops = hostOps(), html = readFileSync(join(DEMO, 'host.html'), 'utf8');
  const used = [...html.matchAll(/call\('([A-Za-z]+)'/g)].map(m => m[1]);
  assert.ok(new Set(used).size >= 6, 'several ops');
  for (const op of used) assert.ok(ops.includes(op), `host.html calls ${op}, which is not a host op`);
  assert.ok(html.includes("'fold' : 'unfold'") && ops.includes('fold') && ops.includes('unfold'), 'lanes fold and unfold');
  assert.ok(html.includes('e.source !== frame.contentWindow || e.origin !== location.origin'), 'listens only to the framed canvas');
  assert.match(html, /postMessage\(\{ type: 'canvas:host', v: 1, [^}]*\}, location\.origin\)/, 'posts to its own origin only');
  assert.ok(html.includes('src="./?chrome=0&amp;legend=0"'), 'frames the canvas without its toolbar and legend');
});

test('demo: the exported site holds every file it refers to', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'canvas-demo-')), out = join(tmp, 'site');
  try {
    exportSite(DEMO, out, () => {});
    for (const f of ['index.html', 'viewer.js', 'viewer.css', 'canvas.json', 'viewer-icons/lucide.json', 'support.js', 'host.html', '.nojekyll', MARKER]) {
      assert.ok(existsSync(join(out, f)), `export has ${f}`);
    }
    for (const n of JSON.parse(readFileSync(join(out, 'canvas.json'), 'utf8')).nodes.filter(n => n.type === 'file')) {
      assert.ok(existsSync(join(out, n.file)), `export has ${n.file}`);
    }
    const pages = ['index.html', 'host.html', ...readdirSync(join(out, 'boards')).filter(f => f.endsWith('.html')).map(f => `boards/${f}`)];
    let refs = 0;
    for (const p of pages) {
      for (const m of readFileSync(join(out, p), 'utf8').matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/g)) {
        const v = m[1].replace(/&amp;/g, '&');
        if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(v)) continue;  // other sites, root paths, anchors in the page
        const path = v.split(/[?#]/)[0], at = resolve(dirname(join(out, p)), path || '.');
        assert.ok(existsSync(path === '' || path.endsWith('/') ? join(at, 'index.html') : at), `${p} refers to ${v}, which the export lacks`);
        refs++;
      }
    }
    assert.ok(refs >= 10, `found ${refs} references`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
