#!/usr/bin/env node
// Builds viewer/icons/lucide.json (icon name -> inner SVG markup) from an extracted lucide-static package, and copies its
// licence next to it. The viewer inlines this markup, so it is SANITISED here: only path, circle, rect, line, polyline,
// polygon and ellipse elements, each with geometric attributes whose values look like numbers or path data; everything
// else (script, foreignObject, style, on* attributes, hrefs, ...) is dropped.
//   node tools/build-icons.mjs <dir of the extracted lucide-static package> [out dir (default viewer/icons)]
// The package is untrusted data: this script only reads icon-nodes.json (JSON) and LICENSE from it; it runs nothing in it.
// Pinned: lucide-static 1.70.0 (https://github.com/lucide-icons/lucide, ISC; some icons MIT from Feather).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const VERSION = '1.70.0';
export const ELEMENTS = {
  path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'], polygon: ['points'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
};
const VALUE = /^[0-9a-zA-Z\s.,+\-]*$/;  // numbers and path data; no quotes, angle brackets, colons or parentheses
const NAME = /^[a-z0-9][a-z0-9-]*$/;

// One element [tag, attrs] -> markup, or '' when it is not allowed.
export function cleanElement(tag, attrs) {
  const keep = Object.hasOwn(ELEMENTS, tag) ? ELEMENTS[tag] : null;
  if (!keep || !attrs || typeof attrs !== 'object') return '';
  const out = [];
  for (const k of keep) {
    if (attrs[k] === undefined) continue;
    const v = String(attrs[k]);
    if (VALUE.test(v)) out.push(`${k}="${v}"`);
  }
  if (!out.length) return '';
  return `<${tag} ${out.join(' ')}/>`;
}

// icon-nodes.json: { name: [[tag, attrs], ...] } -> { name: markup }, names that are not plain kebab-case dropped.
export function sanitise(nodes) {
  const out = {};
  for (const name of Object.keys(nodes).sort()) {
    if (!NAME.test(name) || !Array.isArray(nodes[name])) continue;
    const parts = nodes[name].map(e => Array.isArray(e) ? cleanElement(e[0], e[1]) : '').filter(Boolean);
    if (parts.length) out[name] = parts.join('');
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const src = process.argv[2];
  if (!src) { console.error('usage: build-icons.mjs <extracted lucide-static dir> [out dir]'); process.exit(2); }
  const out = process.argv[3] || join(dirname(fileURLToPath(import.meta.url)), '../viewer/icons');
  const pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
  if (pkg.name !== 'lucide-static' || pkg.version !== VERSION) { console.error(`expected lucide-static ${VERSION}, found ${pkg.name} ${pkg.version}`); process.exit(1); }
  const icons = sanitise(JSON.parse(readFileSync(join(src, 'icon-nodes.json'), 'utf8')));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'lucide.json'), JSON.stringify(icons) + '\n');
  writeFileSync(join(out, 'LICENSE-lucide.txt'),
    `Lucide icons, lucide-static ${VERSION} (https://lucide.dev, https://github.com/lucide-icons/lucide).\n` +
    `lucide.json holds the icons' shapes (paths, circles, rects, lines), rebuilt by tools/build-icons.mjs.\n` +
    `The licence below must stay with them.\n\n` + readFileSync(join(src, 'LICENSE'), 'utf8'));
  console.log(`${Object.keys(icons).length} icons -> ${join(out, 'lucide.json')}`);
}
