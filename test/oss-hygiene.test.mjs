// Open-source hygiene (the leak guard): no file names a home folder, a personal account or email address, or the company's
// internal tools, hosts and private repositories; the internal scaffolding stays out; nothing large is committed; the licence
// is stated the same way everywhere. It reads every file git would commit (tracked files plus new ones that are not ignored),
// or every file under the repository when there is no git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Third-party data, sanitised when it is built (tools/build-icons.mjs) rather than scanned here.
const SKIP = new Set(['viewer/icons/lucide.json']);
// Matched without regard to case. Base64, so that this public file does not itself list the private names it keeps out of the
// others; decode the string to read or extend the list (comma-separated).
const TERMS = Buffer.from(
  'L2hvbWUvLC9Vc2Vycy8samZpc2hlcixteWNlbCxzZWVkYmFuayxzZWVkIHB1dCxjbG91ZGZsYXJlLmVudixyMi5lbnYsRk9MSUFHRV9XRUJfRElSLGRhc2hib2FyZC5mb2xp' +
  'YWdlbGFicyxmb2xpYWdlLWVuZ2luZSxkcm9uZS1kb2NrLHNoaXB5YXJkLHN0YXR1cy1jbGksZm9saWFnZS1wdWJsaXNoLGZvbGlhZ2Utb3JjaCxkZXYvZm9saWFnZWxhYnMs' +
  'LmNvbmZpZy9mb2xpYWdlLGZvbGlhZ2VsYWJzLWxlYWQsY2FudmFzLWxlYWQsaW5maXNpY2FsCg==', 'base64').toString('utf8').trim().split(',').map(s => s.toLowerCase());
const PATTERNS = [
  [/foliagelabs\/(?!canvas(?![\w-]))[\w.-]+/i, 'a foliagelabs repository other than canvas'],
  [/[\w.%+-]+@(?:protonmail|proton|pm|gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|gmx)\.[a-z]{2,}/i, 'a personal email address'],
];
// Internal scaffolding the public repository does not carry (agent configuration and hooks, lane prompts, research notes).
const INTERNAL = ['.claude/', '.codex/', '.gemini/', '.agents/', '.githooks/', 'CLAUDE.md', 'manifests/', 'notebook/', 'artifacts/', 'docs/prompts/',
  'docs/HANDOFF.md', 'docs/VISION.md', 'docs/ROADMAP.md', 'tools/guards/', 'tools/burndown.sh', 'tools/morning-brief.sh', 'tools/items-check.sh'];

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.isFile()) out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out;
}
// { all: what git would commit, tracked: what git tracks }, only files that exist (a deleted file may still be in the index).
// Without git (an unpacked tarball), every file for both.
function files() {
  const git = args => spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const here = f => existsSync(join(ROOT, f)) && statSync(join(ROOT, f)).isFile();
  const tracked = git(['ls-files', '-z', '--cached']);
  if (tracked.error || tracked.status !== 0) { const every = walk(ROOT); return { all: every, tracked: every }; }
  const others = git(['ls-files', '-z', '--others', '--exclude-standard']);
  const list = s => (s || '').split('\0').filter(Boolean);
  const t = list(tracked.stdout).filter(here);
  return { all: [...new Set([...t, ...list(others.stdout).filter(here)])], tracked: t };
}
const lineOf = (text, i) => text.slice(0, i).split('\n').length;

test('hygiene: no file names a home folder, a personal account or email, or internal tools, hosts and repositories', () => {
  assert.ok(TERMS.length >= 20 && TERMS.every(t => /^[ -~]{4,}$/.test(t)), 'the term list decodes to readable terms');
  const hits = [];
  for (const f of files().all) {
    if (SKIP.has(f)) continue;
    const buf = readFileSync(join(ROOT, f));
    if (buf.subarray(0, 8000).includes(0)) continue;  // a binary file
    const text = buf.toString('utf8'), low = text.toLowerCase();
    for (const t of TERMS) {
      const i = low.indexOf(t);
      if (i >= 0) hits.push(`${f}:${lineOf(text, i)}: "${text.slice(i, i + t.length)}"`);
    }
    for (const [re, what] of PATTERNS) {
      const m = re.exec(text);
      if (m) hits.push(`${f}:${lineOf(text, m.index)}: ${what} ("${m[0]}")`);
    }
  }
  assert.deepEqual(hits, [], 'internal or personal names in files that would be published');
});

test('hygiene: the internal scaffolding is not in the repository', () => {
  const bad = files().tracked.filter(f => INTERNAL.some(p => (p.endsWith('/') ? f.startsWith(p) : f === p)));
  assert.deepEqual(bad, [], 'remove these with git rm before the repository goes public');
});

test('hygiene: no file over 1 MB is committed (large files belong in object storage or Git LFS)', () => {
  const big = files().all.filter(f => statSync(join(ROOT, f)).size > 1024 * 1024);
  assert.deepEqual(big, []);
});

test('hygiene: the licence is Apache-2.0 wherever it is stated, and third-party licences ship with the code', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'Apache-2.0');
  const licence = readFileSync(join(ROOT, 'LICENSE'), 'utf8');
  assert.match(licence, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(licence, /END OF TERMS AND CONDITIONS/);
  assert.match(readFileSync(join(ROOT, 'NOTICE'), 'utf8'), /^canvas\nCopyright 2026 Foliage Labs\n\nThis product includes software developed at Foliage Labs \(https:\/\/github\.com\/foliagelabs\/canvas\)\.\n?$/);
  assert.match(readFileSync(join(ROOT, 'README.md'), 'utf8'), /Apache-2\.0/);
  const notices = readFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  for (const s of ['Lucide', 'ISC', 'Feather', 'MIT', 'JSON Canvas']) assert.ok(notices.includes(s), `THIRD_PARTY_NOTICES.md names ${s}`);
  assert.ok(existsSync(join(ROOT, 'viewer/icons/LICENSE-lucide.txt')), 'the Lucide licence ships beside the icons');
  for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'viewer/', 'bin/', 'lib/', 'runtime/']) assert.ok(pkg.files.includes(f), `package.json files has ${f}`);
});
