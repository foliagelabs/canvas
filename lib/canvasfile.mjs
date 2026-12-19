// The ONLY module that reads or writes canvas.json, so the file format can be swapped later.
// Format: a JSON Canvas 1.0 superset (https://github.com/obsidianmd/jsoncanvas, spec/1.0.md, MIT):
//   {"nodes":[{"id","type":"file","file":"boards/X.html","x","y","width","height","title"?,"mode"?:"live"|"click"},
//             {"id","type":"group","label","x","y","width","height"},
//             {"id","type":"text","text":"<markdown>","x","y","width","height","jump"?},
//             {"id","type":"link","url","x","y","width","height"}],
//    "edges":[{"id","fromNode","toNode","fromSide"?,"toSide"?,"fromEnd"?,"toEnd"?,"color"?,"label"?}]}
// Any node may have "color" ("1".."6" or hex). The viewer draws every node type and the edges.
// Extras beside the spec: "title", "mode" and "poster" (click-mode image) on file nodes, "jump" (a board file, title or
// node id the whole node jumps to on one click) on text nodes, and on file nodes while the board is not live. Unknown keys are kept as they are.
// Text nodes also take a shape and an icon (for process maps): "styleAttributes":{"shape": rectangle (default) |
// rounded | pill | diamond | circle | hexagon}, the key and the names pill, diamond and circle as Obsidian's Advanced Canvas plugin
// saves them (github.com/Developer-Mike/obsidian-advanced-canvas, names only; rectangle, rounded and hexagon are ours under the
// same key), and "icon": a Lucide icon name (viewer/icons/lucide.json, lucide-static 1.70.0, ISC) or a relative path ending .svg
// (the canvas's own mark, drawn as an <img>), and "styleAttributes":{"iconPosition": above | below | left | right | inline} (absent: left
// on a plain card, above in a shape; inline puts the icon at the start of the first line's text).
// Top-level "start": a node id, board file or title the canvas opens on when nothing else says where (no history view, #board=,
// ?b=, ?view= or saved view); without it the page opens fit-all.
// Jumps to another canvas (same tab, 24 Nov): a text-node markdown link [Card](../cards/#board=card-12), or "jump":
// "../cards/#board=card-12" on a text or file node, or a board's {type:'canvas:jump', canvas:'../cards/', id|file|title}. The path
// is relative to the viewer page's URL and must stay on its origin (no scheme, no //host), so canvases served side by side can
// link to each other; Back returns to the view left. A path with no #board= part opens that canvas at its saved or fit view.
// Colour views (24 Nov): top-level "colorBy":[{"id","label"?,"fill"?:0..1,"legend"?:[{"color","label"}],"nodes"?:{"<node id>":{"color"?,"icon"?}},
// "edges"?:{"<edge id>":{"color"?}}}]. Colours and icons take the values they take on a node. The viewer's "Colour by" select lists "As drawn"
// (the canvas's own colours and icons, the default) and each view; in a view a node or edge it does not name is neutral (no colour), a node
// keeps its own icon unless the view names one, "fill" is the share of the node colour in a coloured node's background in that view
// (default 0.1, clamped to 0..1; the viewer keeps text readable at any value), and the legend shows in the bottom-left corner. ?colorBy=<id> in the URL opens a view.
// Viewer colours (2 Dec): top-level "theme": {"scheme":"auto"|"dark"|"light", "dark":{...}, "light":{...}}. "auto" (default) follows the
// system; "dark" or "light" forces that set. Each map overrides viewer.css variables by name without "--" (THEME_VARS); missing keys keep
// the defaults. Values are colours: #rgb #rgba #rrggbb #rrggbbaa or rgb() rgba() hsl() hsla() (isThemeColor). canvas check flags the rest.
// load() and save() keep "colorBy" like every other key they do not know.
// Folded groups (25 Nov): a group node may have "foldWidth", "foldHeight" (world px; the folded box is min(the group's own size, these); defaults 260, 48)
// and "foldLabelSize" (world px, default 20, only while folded). Each must be a positive finite number; canvas check warns otherwise.
// Top-level "edgesAboveGroups": true draws group nodes in their own layer under the edges, so a line crossing a group shows over its fill
// (order: groups, edges, other nodes). Absent or false: groups paint in the node layer, over the edges, as before. load() and save() keep it.
// Top-level "groupLabels": "inside" puts each group's label at the top left inside its panel; "above" (or absent) keeps it above the box.
// (viewer/viewer.js reads the same file in the browser: keep the two in step.)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILE = 'canvas.json';
export const THEME_VARS = ['bg', 'dot', 'fg', 'mut', 'panel', 'panel-s', 'line', 'ctl', 'ctl-h', 'board', 'ph', 'acc', 'edge'];
export const THEME_SCHEMES = ['auto', 'dark', 'light'];
const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC = /^(rgb|rgba|hsl|hsla)\(\s*[-+0-9.%\s,\/a-z]+\)$/i;  // simple on purpose: digits, %, deg, commas, slashes, spaces
export const isThemeColor = v => typeof v === 'string' && (HEX.test(v.trim()) || FUNC.test(v.trim()));
export const GAP = 80;

export function load(dir) {
  const p = join(dir, FILE);
  if (!existsSync(p)) throw new Error(`no ${FILE} in ${dir} (run: canvas init <dir>)`);
  let cv;
  try { cv = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { throw new Error(`${p}: ${e.message}`); }
  if (!cv || typeof cv !== 'object') throw new Error(`${p}: not an object`);
  if (cv.boards && !cv.nodes) throw new Error(`${p} is in the old Claude Design format: run canvas import-dc`);
  cv.nodes ||= []; cv.edges ||= [];
  return cv;
}

export function save(dir, cv) {
  writeFileSync(join(dir, FILE), JSON.stringify(cv, null, 2) + '\n');
}

// Boards = file nodes, flattened to {id,file,x,y,w,h,title,mode}.
export function boardList(cv) {
  return cv.nodes.filter(n => n.type === 'file').map(n => ({ id: n.id, file: n.file, x: n.x, y: n.y, w: n.width, h: n.height, title: n.title, mode: n.mode }));
}

export function addBoard(cv, file, { w = 1440, h = 960, x, y, title, mode }) {
  if (cv.nodes.some(n => n.type === 'file' && n.file === file)) throw new Error(`${file} is already in ${FILE}`);
  if (x === undefined || y === undefined) ({ x, y } = nextSlot(cv, w, h));
  const base = file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  let id = base.toLowerCase().replace(/[^a-z0-9]+/g, '-'), n = 2;
  while (cv.nodes.some(o => o.id === id)) id = `${id.replace(/-\d+$/, '')}-${n++}`;
  const node = { id, type: 'file', file, x, y, width: w, height: h, title: title || base };
  if (mode) node.mode = mode;
  cv.nodes.push(node);
  return node;
}

// Old Claude Design canvas ({"boards":{file:{x,y,w,h,title,expand}}, attachments...}) -> JSON Canvas superset.
// place(file) gives each board's new path, or null to leave it out (default: keep in-folder paths, leave out boards
// outside the folder, e.g. "../intro/x/index.html"). Left-out boards are returned in `skipped`, never dropped silently.
// Other top-level keys are carried over under "claudeDesign".
export function fromDesign(old, { mode, place } = {}) {
  const cv = { nodes: [], edges: [] }, skipped = [];
  place ||= f => (f.startsWith('../') || f.startsWith('/') ? null : f);
  for (const [file, b] of Object.entries(old.boards || {})) {
    const to = place(file);
    if (!to) { skipped.push(file); continue; }
    addBoard(cv, to, { w: b.w, h: b.h, x: b.x, y: b.y, title: b.title, mode: mode?.(to) });
  }
  const { boards, ...extra } = old;
  if (Object.keys(extra).length) cv.claudeDesign = extra;
  return { cv, skipped };
}

// Where import-dc --copy puts a board: in-folder files go to <sub>/<file>; a board outside the folder
// ("../intro/x/index.html") keeps its path below the shared parent: <sub>/intro/x/index.html.
export function copiedPath(file, sub) {
  const rel = file.replace(/^(\.\.\/)+/, '').replace(/^\/+/, '');
  return sub ? `${sub.replace(/\/+$/, '')}/${rel}` : rel;
}

// Next free slot, row-wise: boards fill rows of up to ROW_W world px, 80 px gaps; the row starts at the top-left of
// the existing boards. Skips any slot that overlaps an existing board.
export function nextSlot(cv, w, h, rowW = 4800) {
  const bs = boardList(cv);
  if (!bs.length) return { x: 0, y: 0 };
  const x0 = Math.min(...bs.map(b => b.x)), y0 = Math.min(...bs.map(b => b.y));
  const hit = (x, y) => bs.find(b => x < b.x + b.w + GAP && x + w + GAP > b.x && y < b.y + b.h + GAP && y + h + GAP > b.y);
  let x = x0, y = y0;
  for (let i = 0; i < 10000; i++) {
    const b = hit(x, y);
    if (!b) return { x, y };
    x = b.x + b.w + GAP;  // jump past the board in the way
    if (x + w > x0 + rowW) { x = x0; y += h + GAP; }
  }
  throw new Error('no free slot');
}

// Text-node shapes and icons (the viewer keeps the same rules in viewer/viewer.js).
export const ICON_POSITIONS = ['above', 'below', 'left', 'right', 'inline'];
export const SHAPES = ['rectangle', 'rounded', 'pill', 'diamond', 'circle', 'hexagon'];

// An "icon" value: {kind:'lucide', name}, {kind:'img', src} for a safe relative .svg path, or null (not usable).
// Safe: no scheme, no leading / or \ (so no //host), no .. segment, no ? # or control characters.
export function iconKind(v) {
  if (typeof v !== 'string') return null;
  v = v.trim();
  if (!v) return null;
  if (/\.svg$/i.test(v)) {
    if (/^[a-z][a-z0-9+.-]*:|^[\/\\#]|[\\?#\u0000-\u001f]/i.test(v) || v.split('/').some(x => x === '..' || x === '')) return null;
    return { kind: 'img', src: v };
  }
  return /^[a-z0-9][a-z0-9-]*$/.test(v) ? { kind: 'lucide', name: v } : null;
}

let lucideNames;
// The names in the vendored Lucide set, read from viewer/icons/lucide.json on first use.
export function lucideSet() {
  lucideNames ||= new Set(Object.keys(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../viewer/icons/lucide.json'), 'utf8'))));
  return lucideNames;
}

// Cross-canvas forms in a canvas (checked by `canvas check`): text-node markdown links and "jump" values that have a path
// before #board=. Returns [{where, value, path, board, refused}]; path is '' when refused (a scheme or //host).
// (The viewer's crossValue/isCrossLink in viewer/viewer.js decide the same way.)
export function crossForms(cv) {
  const out = [];
  const add = (where, v, link) => {
    const i = typeof v === 'string' ? v.indexOf('#board=') : -1;
    if (i <= 0 || !v.slice(0, i).trim()) return;
    const raw = v.slice(0, i).trim();
    const bad = /^([a-z][a-z0-9+.-]*:|[\/\\]{2})/i.test(raw);
    if (bad && link) return;  // an ordinary external link: opens a new tab as before
    let board = ''; try { board = new URLSearchParams(v.slice(i + 1)).get('board') || ''; } catch { /* */ }
    out.push({ where, value: v, path: bad ? '' : raw.split('?')[0], board, refused: bad });
  };
  for (const n of cv.nodes) {
    const name = n.id ?? n.file ?? '(no id)';
    if (typeof n.jump === 'string' && (n.type === 'text' || n.type === 'file')) add(`${name}: jump`, n.jump, false);
    if (n.type === 'text' && typeof n.text === 'string') for (const m of n.text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) if (!/^\s*#/.test(m[2])) add(`${name}: link`, m[2], true);
  }
  return out;
}

// A node's name for jumps (the viewer's nodeTitle): a text node's first line, a link's URL, a group's label, a board's title or file.
export function nodeTitle(n) {
  if (n.type === 'file') return n.title || n.file || '';
  if (n.type === 'group') return n.label || '';
  if (n.type === 'link') return String(n.url || '');
  const l = String(n.text || '').split('\n').find(x => x.trim()) || '';
  return l.replace(/^[#>\s*+-]+|[*_`~]/g, '').trim().slice(0, 80);
}

// Does a canvas have a node a jump value names (file, title, id or first line)?
export function hasTarget(cv, v) {
  const f = v.replace(/^\.\//, '');
  return cv.nodes.some(n => (n.type === 'file' && (n.file === f || n.title === v)) || n.id === v || nodeTitle(n) === v);
}
