// canvas check: returns {errors: [], warnings: []}
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { load, boardList, SHAPES, ICON_POSITIONS, iconKind, lucideSet, crossForms, hasTarget, THEME_VARS, THEME_SCHEMES, isThemeColor } from './canvasfile.mjs';

export const ALLOWED_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com'];
const BIG = 1024 * 1024;
const COLOR = /^([1-6]|#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8}))$/i;

function walk(dir, out = []) {
  for (const n of readdirSync(dir, { withFileTypes: true })) {
    if (n.name === 'node_modules' || n.name.startsWith('.')) continue;
    const p = join(dir, n.name);
    if (n.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

export function externalRefs(html) {
  const bad = [];
  const re = /<(?:script|link|img|iframe|source|video)\b[^>]*?\b(?:src|href)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
  for (const m of html.matchAll(re)) {
    // only scripts and stylesheets are policed
    const tag = m[0].slice(1, 7).toLowerCase();
    const isStyle = /^<link\b/i.test(m[0]) ? /rel\s*=\s*["']?stylesheet/i.test(m[0]) : false;
    if (!(tag.startsWith('script') || isStyle)) continue;
    let host; try { host = new URL(m[1].startsWith('//') ? 'https:' + m[1] : m[1]).hostname; } catch { host = m[1]; }
    if (!ALLOWED_HOSTS.includes(host)) bad.push(m[1]);
  }
  for (const m of html.matchAll(/@import\s+(?:url\()?["']?(https?:\/\/[^"')\s;]+)/gi)) {
    let host; try { host = new URL(m[1]).hostname; } catch { host = m[1]; }
    if (!ALLOWED_HOSTS.includes(host)) bad.push(m[1]);
  }
  return bad;
}

export function check(dir) {
  const errors = [], warnings = [];
  let cv;
  try { cv = load(dir); } catch (e) { return { errors: [e.message], warnings }; }
  const bs = boardList(cv);
  const titles = new Map();
  for (const b of bs) {
    const p = join(dir, b.file);
    if (!existsSync(p)) errors.push(`board missing: ${b.file}`);
    else if (/\.html?$/i.test(b.file)) {
      for (const u of externalRefs(readFileSync(p, 'utf8'))) errors.push(`${b.file}: external script/style not allowed: ${u}`);
    }
    for (const k of ['x', 'y', 'w', 'h']) if (!Number.isFinite(b[k])) errors.push(`${b.file}: ${k} is not a number`);
    if (b.mode && !['live', 'click'].includes(b.mode)) errors.push(`${b.file}: mode must be "live" or "click"`);
    const t = b.title || b.file;
    if (titles.has(t)) errors.push(`duplicate title "${t}": ${titles.get(t)} and ${b.file}`); else titles.set(t, b.file);
  }
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], c = bs[j];
    if (a.x < c.x + c.w && a.x + a.w > c.x && a.y < c.y + c.h && a.y + a.h > c.y) warnings.push(`boards overlap: ${a.file} and ${c.file}`);
  }
  // Every node needs a unique id and a box; edges must join two existing nodes (JSON Canvas 1.0).
  const ids = new Set();
  for (const n of cv.nodes) {
    const name = n.id ?? n.file ?? '(no id)';
    if (typeof n.id !== 'string' || !n.id) warnings.push(`node without an id (edges can't reach it): ${n.file || n.type || JSON.stringify(n).slice(0, 60)}`);
    else if (ids.has(n.id)) warnings.push(`duplicate node id: ${n.id} (an edge to it picks one)`); else ids.add(n.id);
    if (!['file', 'text', 'link', 'group'].includes(n.type)) warnings.push(`${name}: unknown node type "${n.type}" (not drawn)`);
    if (n.type !== 'file') for (const k of ['x', 'y', 'width', 'height']) if (!Number.isFinite(n[k])) errors.push(`${name}: ${k} is not a number`);
    for (const k of ['foldWidth', 'foldHeight', 'foldLabelSize']) {
      if (n[k] === undefined) continue;
      if (n.type !== 'group') warnings.push(`${name}: ${k} is only for group nodes (ignored)`);
      else if (typeof n[k] !== 'number' || !Number.isFinite(n[k]) || n[k] <= 0) warnings.push(`${name}: ${k} ${JSON.stringify(n[k])} is not a positive number (the default is used)`);
    }
    if (n.color !== undefined && !COLOR.test(String(n.color))) warnings.push(`${name}: color "${n.color}" is not "1".."6" or a hex colour`);
  }
  // Text-node shapes and icons: unknown values are drawn as a plain card (shape) or not at all (icon).
  for (const n of cv.nodes) {
    const name = n.id ?? '(no id)', shape = n.styleAttributes?.shape;
    if (shape !== undefined && shape !== null && !SHAPES.includes(shape)) warnings.push(`${name}: shape "${shape}" is not ${SHAPES.join(', ')} (drawn as a rectangle)`);
    const pos = n.styleAttributes?.iconPosition;
    if (pos !== undefined && pos !== null && !ICON_POSITIONS.includes(pos)) warnings.push(`${name}: iconPosition "${pos}" is not ${ICON_POSITIONS.join(', ')} (default position used)`);
    if (n.icon === undefined) {
      if (pos !== undefined && pos !== null) warnings.push(`${name}: iconPosition is set but the node has no icon`);
      continue;
    }
    const ic = iconKind(n.icon);
    if (!ic) warnings.push(`${name}: icon "${n.icon}" is not a Lucide name or a safe relative path ending .svg (not drawn)`);
    else if (ic.kind === 'lucide' && !lucideSet().has(ic.name)) warnings.push(`${name}: icon "${ic.name}" is not a Lucide icon name (not drawn)`);
    else if (ic.kind === 'img' && !existsSync(join(dir, ic.src))) warnings.push(`${name}: icon file missing: ${ic.src}`);
  }
  // "start" names a node of this canvas.
  if (cv.start !== undefined && (typeof cv.start !== 'string' || !hasTarget(cv, cv.start))) warnings.push(`start "${cv.start}" is not a node id, board file or title in this canvas (the page opens fit-all)`);
  // "theme": viewer colours (see canvasfile.mjs). Unknown keys and bad values are errors: the viewer would drop them silently.
  if (cv.theme !== undefined) {
    const t = cv.theme, isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(t)) errors.push('theme must be an object');
    else {
      for (const k of Object.keys(t)) if (!['scheme', 'dark', 'light'].includes(k)) errors.push(`theme: unknown key "${k}" (scheme, dark, light)`);
      if (t.scheme !== undefined && !THEME_SCHEMES.includes(t.scheme)) errors.push(`theme.scheme "${t.scheme}" must be one of ${THEME_SCHEMES.join(', ')}`);
      for (const set of ['dark', 'light']) {
        if (t[set] === undefined) continue;
        if (!isObj(t[set])) { errors.push(`theme.${set} must be an object`); continue; }
        for (const [k, v] of Object.entries(t[set])) {
          if (!THEME_VARS.includes(k)) errors.push(`theme.${set}: unknown variable "${k}" (${THEME_VARS.join(', ')})`);
          else if (!isThemeColor(v)) errors.push(`theme.${set}.${k}: "${v}" is not a colour (#rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba(), hsl(), hsla())`);
        }
      }
    }
  }
  // Jumps to another canvas: the folder needs a canvas.json, and the node a board or id in it. Each target canvas is loaded once.
  const others = new Map();
  for (const x of crossForms(cv)) {
    if (x.refused) { warnings.push(`${x.where}: "${x.value}" names another origin; the viewer refuses it`); continue; }
    if (x.path.startsWith('/')) continue;  // relative to the host root: not checkable here
    const td = resolve(dir, /(^|\/)index\.html?$/i.test(x.path) ? x.path.replace(/[^/]*$/, '') : x.path);
    if (!others.has(td)) { let o = null; try { o = td === resolve(dir) ? cv : load(td); } catch { /* none */ } others.set(td, o); }
    const o = others.get(td);
    if (!o) warnings.push(`${x.where}: "${x.path}" has no ${'canvas.json'} (jump to another canvas)`);
    else if (x.board && !hasTarget(o, x.board)) warnings.push(`${x.where}: "${x.board}" is not a node or board in ${x.path}`);
  }
  const SIDES = ['top', 'right', 'bottom', 'left'], ENDS = ['none', 'arrow'];
  for (const e of cv.edges) {
    const name = `edge ${e.id ?? '(no id)'}`;
    for (const k of ['fromNode', 'toNode']) if (!ids.has(e[k])) errors.push(`${name}: ${k} "${e[k]}" is not a node`);
    for (const k of ['fromSide', 'toSide']) if (e[k] !== undefined && !SIDES.includes(e[k])) warnings.push(`${name}: ${k} "${e[k]}" is not top, right, bottom or left (chosen automatically)`);
    for (const k of ['fromEnd', 'toEnd']) if (e[k] !== undefined && !ENDS.includes(e[k])) warnings.push(`${name}: ${k} "${e[k]}" is not none or arrow`);
    if (e.color !== undefined && !COLOR.test(String(e.color))) warnings.push(`${name}: color "${e.color}" is not "1".."6" or a hex colour`);
  }
  if (cv.groupLabels !== undefined && cv.groupLabels !== 'above' && cv.groupLabels !== 'inside') warnings.push(`groupLabels "${cv.groupLabels}" is not "above" or "inside" (labels stay above their group)`);
  if (cv.edgesAboveGroups !== undefined && typeof cv.edgesAboveGroups !== 'boolean') warnings.push('edgesAboveGroups is not a boolean (ignored, groups paint over the edges)');
  // Colour views (top-level "colorBy"): every colour, icon and id they name must exist; the viewer ignores what it cannot use.
  if (cv.colorBy !== undefined) {
    const nodeIds = new Set(cv.nodes.filter(n => typeof n.id === 'string' && n.id).map(n => n.id));
    const edgeIds = new Set(cv.edges.filter(e => typeof e.id === 'string' && e.id).map(e => e.id));
    const seen = new Set();
    if (!Array.isArray(cv.colorBy)) warnings.push('colorBy is not an array (no colour views)');
    else cv.colorBy.forEach((v, i) => {
      if (!v || typeof v !== 'object') { warnings.push(`colorBy[${i}]: not an object (ignored)`); return; }
      if (typeof v.id !== 'string' || !v.id) { warnings.push(`colorBy[${i}]: no id (ignored)`); return; }
      const name = `colorBy "${v.id}"`;
      if (seen.has(v.id)) { warnings.push(`${name}: duplicate id (the later entry is ignored)`); return; }
      seen.add(v.id);
      if (v.fill !== undefined && (typeof v.fill !== 'number' || !Number.isFinite(v.fill))) warnings.push(`${name}: fill ${JSON.stringify(v.fill)} is not a number from 0 to 1 (0.1 is used)`);
      else if (v.fill !== undefined && (v.fill < 0 || v.fill > 1)) warnings.push(`${name}: fill ${v.fill} is outside 0 to 1 (clamped)`);
      for (const [k, ids, what] of [['nodes', nodeIds, 'node'], ['edges', edgeIds, 'edge']]) {
        if (v[k] === undefined) continue;
        if (!v[k] || typeof v[k] !== 'object' || Array.isArray(v[k])) { warnings.push(`${name}: ${k} is not an object keyed by ${what} id`); continue; }
        for (const [id, e] of Object.entries(v[k])) {
          if (!ids.has(id)) warnings.push(`${name}: ${what} "${id}" is not in this canvas`);
          if (!e || typeof e !== 'object') { warnings.push(`${name}: ${what} "${id}": entry is not an object`); continue; }
          if (e.color !== undefined && !COLOR.test(String(e.color))) warnings.push(`${name}: ${what} "${id}": color "${e.color}" is not "1".."6" or a hex colour`);
          if (k === 'nodes' && e.icon !== undefined) {
            const ic = iconKind(e.icon);
            if (!ic) warnings.push(`${name}: node "${id}": icon "${e.icon}" is not a Lucide name or a safe relative path ending .svg (the node's own icon stays)`);
            else if (ic.kind === 'lucide' && !lucideSet().has(ic.name)) warnings.push(`${name}: node "${id}": icon "${ic.name}" is not a Lucide icon name (the node's own icon stays)`);
            else if (ic.kind === 'img' && !existsSync(join(dir, ic.src))) warnings.push(`${name}: node "${id}": icon file missing: ${ic.src}`);
          }
        }
      }
      if (v.legend !== undefined) {
        if (!Array.isArray(v.legend)) warnings.push(`${name}: legend is not an array`);
        else v.legend.forEach((l, j) => {
          if (!l || typeof l !== 'object') { warnings.push(`${name}: legend[${j}] is not an object`); return; }
          if (l.color === undefined) warnings.push(`${name}: legend[${j}] has no color (not shown)`);
          else if (!COLOR.test(String(l.color))) warnings.push(`${name}: legend[${j}]: color "${l.color}" is not "1".."6" or a hex colour (not shown)`);
          if (typeof l.label !== 'string' || !l.label) warnings.push(`${name}: legend[${j}] has no label (not shown)`);
        });
      }
    });
  }
  const bdir = join(dir, 'boards');
  if (existsSync(bdir)) for (const f of walk(bdir)) {
    const rel = relative(dir, f).split('\\').join('/');
    if (/\.html?$/i.test(rel) && !bs.some(b => b.file === rel)) warnings.push(`board not listed in canvas.json: ${rel}`);
  }
  for (const f of walk(dir)) {
    const rel = relative(dir, f);
    if (/\.(html?|css|js|mjs|json|md|txt|svg|sh|mjs)$/i.test(f)) continue;
    if (statSync(f).size > BIG) warnings.push(`${rel}: binary over 1 MB should be stored externally (e.g. Git LFS or object storage), not committed to git`);
  }
  return { errors, warnings };
}
