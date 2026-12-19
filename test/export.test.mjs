// canvas export (a static site written into a folder) and canvas publish (the site handed to a command you choose):
// lib/publish.mjs and bin/canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { exportSite, publishCommand, shellQuote, MARKER } from '../lib/publish.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'canvas');
const tmp = () => mkdtempSync(join(tmpdir(), 'canvas-export-test-'));
// The CLI, without any publish command or env files from the environment the tests run in.
const cli = (args, env = {}) => {
  const e = { ...process.env, ...env };
  for (const k of ['CANVAS_PUBLISH_CMD', 'CANVAS_PUBLISH_ENV']) if (!(k in env)) delete e[k];
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: e });
};
const SKIP = process.platform === 'win32' ? 'canvas publish runs its command with /bin/sh' : false;

// A small canvas: a board in boards/, a Lucide icon and an icon file of its own, plus files that must never ship.
function canvas() {
  const d = tmp();
  for (const f of ['boards', 'icons', '.git', 'node_modules/x']) mkdirSync(join(d, f), { recursive: true });
  writeFileSync(join(d, 'canvas.json'), JSON.stringify({
    nodes: [
      { id: 'a', type: 'file', file: 'boards/A.html', x: 0, y: 0, width: 400, height: 300, title: 'A' },
      { id: 't', type: 'text', text: 'Hello', icon: 'star', x: 500, y: 0, width: 200, height: 100 },
      { id: 'u', type: 'text', text: 'Mine', icon: 'icons/mine.svg', x: 500, y: 200, width: 200, height: 100 },
    ],
    edges: [{ id: 'e', fromNode: 't', toNode: 'u' }],
  }));
  writeFileSync(join(d, 'boards/A.html'), '<!doctype html><title>A</title><p>a</p>');
  writeFileSync(join(d, 'icons/mine.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>');
  writeFileSync(join(d, '.env'), 'SECRET=1\n');
  writeFileSync(join(d, '.git/config'), '[core]\n');
  writeFileSync(join(d, 'node_modules/x/index.js'), '');
  return d;
}

// A stand-in publish command: a Node script that writes what it was given (arguments, environment, the site's files) to $REPORT.
function fakePublisher() {
  const d = tmp(), script = join(d, 'publish.mjs'), report = join(d, 'report.json');
  writeFileSync(script, [
    "import { readdirSync, writeFileSync } from 'node:fs';",
    'const [site, ...args] = process.argv.slice(2);',
    'writeFileSync(process.env.REPORT, JSON.stringify({ site, args, files: readdirSync(site), dir: process.env.CANVAS_PUBLISH_DIR,',
    '  title: process.env.CANVAS_PUBLISH_TITLE, token: process.env.PUB_TOKEN ?? null, other: process.env.PUB_OTHER ?? null }));',
  ].join('\n'));
  return { cmd: `${shellQuote(process.execPath)} ${shellQuote(script)}`, report, read: () => JSON.parse(readFileSync(report, 'utf8')) };
}

test('export: writes the canvas, the viewer, the icons and the runtime, and leaves out dotfiles and node_modules', () => {
  const d = canvas(), out = join(tmp(), 'site');
  const r = cli(['export', d, out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /canvas: exported .* to .*site/);
  for (const f of ['index.html', 'viewer.js', 'viewer.css', 'canvas.json', 'boards/A.html', 'icons/mine.svg', 'viewer-icons/lucide.json',
    'viewer-icons/LICENSE-lucide.txt', 'support.js', 'boards/support.js', '.nojekyll', MARKER]) assert.ok(existsSync(join(out, f)), `site has ${f}`);
  for (const f of ['index.html', 'viewer.js', 'viewer.css']) {
    assert.equal(readFileSync(join(out, f), 'utf8'), readFileSync(join(ROOT, 'viewer', f), 'utf8'), `${f} is the viewer's own file`);
  }
  assert.ok(!readFileSync(join(out, 'index.html'), 'utf8').includes('__canvas'), 'no live-reload script in a static site');
  for (const f of ['.env', '.git', 'node_modules', 'live.js']) assert.ok(!existsSync(join(out, f)), `${f} is left out`);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'canvas.json'), 'utf8')), JSON.parse(readFileSync(join(d, 'canvas.json'), 'utf8')));
});

test('export: build is the same command', () => {
  const out = join(tmp(), 'site');
  const r = cli(['build', canvas(), out]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, 'index.html')) && existsSync(join(out, MARKER)));
});

test('export: needs a canvas folder and an output folder', () => {
  const r = cli(['export', canvas()]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage: canvas export <dir> <out-dir>/);
});

test('export: a canvas with check errors exports nothing', () => {
  const d = canvas(), out = join(tmp(), 'site');
  rmSync(join(d, 'boards/A.html'));
  const r = cli(['export', d, out]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /error: board missing: boards\/A\.html/);
  assert.match(r.stderr, /canvas check failed; nothing exported/);
  assert.ok(!existsSync(out), 'no output folder was made');
});

test('export: rebuilds its own output; refuses other non-empty folders, files, and folders inside or around the canvas', () => {
  const d = canvas(), quiet = () => {}, out = join(tmp(), 'site');
  exportSite(d, out, quiet);
  writeFileSync(join(out, 'stale.txt'), 'old');
  exportSite(d, out, quiet);
  assert.ok(!existsSync(join(out, 'stale.txt')), 'an earlier export is emptied first');
  const other = tmp();
  writeFileSync(join(other, 'keep.txt'), 'mine');
  assert.throws(() => exportSite(d, other, quiet), /not empty and was not made by canvas export/);
  assert.equal(readFileSync(join(other, 'keep.txt'), 'utf8'), 'mine', 'nothing touched');
  const empty = tmp();
  exportSite(d, empty, quiet);
  assert.ok(existsSync(join(empty, 'index.html')), 'an existing empty folder is fine');
  assert.throws(() => exportSite(d, d, quiet), /is the canvas folder/);
  assert.throws(() => exportSite(d, join(d, 'site'), quiet), /inside the canvas folder/);
  assert.throws(() => exportSite(d, dirname(d), quiet), /holds the canvas folder/);
  const file = join(tmp(), 'f');
  writeFileSync(file, 'x');
  assert.throws(() => exportSite(d, file, quiet), /is not a folder/);
});

test('publish: the command line puts in the site and title quoted, then the passed-on options', () => {
  assert.deepEqual(publishCommand('deploy', '/s', 'T', ['--slug', 'x']), { script: 'deploy "$@"', args: ['/s', '--title', 'T', '--slug', 'x'] });
  const p = publishCommand('up {dir} --name {title} {dir}', '/a b', "it's $(x) $&", ['--slug', 'x']);
  assert.equal(p.script, `up '/a b' --name 'it'\\''s $(x) $&' '/a b' "$@"`);
  assert.deepEqual(p.args, ['--slug', 'x']);
  assert.equal(shellQuote("a'b"), `'a'\\''b'`);
});

test('publish: without a command it says how to set one, and runs nothing', () => {
  const r = cli(['publish', canvas()]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--cmd/);
  assert.match(r.stderr, /CANVAS_PUBLISH_CMD/);
  assert.match(r.stderr, /canvas export <dir> <out-dir>/);
});

test('publish: runs the command on the staged site with the title and every option it does not use itself', { skip: SKIP }, () => {
  const d = canvas(), p = fakePublisher();
  const r = cli(['publish', d, '--title', 'My canvas', '--slug', 'mine', '--project', 'demo', '--cmd', p.cmd], { REPORT: p.report });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /canvas: published /);
  const got = p.read();
  assert.deepEqual(got.args, ['--title', 'My canvas', '--slug', 'mine', '--project', 'demo']);
  assert.equal(got.dir, got.site);
  assert.equal(got.title, 'My canvas');
  for (const f of ['index.html', 'viewer.js', 'viewer.css', 'canvas.json', 'boards', 'icons', 'viewer-icons', 'support.js']) assert.ok(got.files.includes(f), `site has ${f}`);
  for (const f of ['.env', '.git', 'node_modules']) assert.ok(!got.files.includes(f), `${f} is left out`);
  assert.ok(!existsSync(got.site), 'the staged folder is removed afterwards');
});

test('publish: CANVAS_PUBLISH_CMD with {dir} and {title}, env files from CANVAS_PUBLISH_ENV', { skip: SKIP }, () => {
  const d = canvas(), p = fakePublisher(), e = tmp();
  writeFileSync(join(e, 'a.env'), 'PUB_TOKEN="from-a"\nexport PUB_OTHER=other\n# a comment\n');
  const r = cli(['publish', d, '--title', "It's $HOME & more", '--slug', 's'], {
    REPORT: p.report, CANVAS_PUBLISH_CMD: `${p.cmd} {dir} --name {title}`, CANVAS_PUBLISH_ENV: [join(e, 'a.env'), join(e, 'missing.env')].join(delimiter),
  });
  assert.equal(r.status, 0, r.stderr);
  const got = p.read();
  assert.deepEqual(got.args, ['--name', "It's $HOME & more", '--slug', 's'], 'the title reaches the command as typed');
  assert.equal(got.token, 'from-a');
  assert.equal(got.other, 'other');
  assert.match(r.stderr, /env file not found: .*missing\.env/);
});

test('publish: a failing command fails canvas publish, and the staged site is still removed', { skip: SKIP }, () => {
  const mark = join(tmp(), 'site.txt');
  // a shell function, so the site folder and options that follow the command are harmless arguments
  const r = cli(['publish', canvas(), '--cmd', `fail() { echo "$CANVAS_PUBLISH_DIR" > ${shellQuote(mark)}; return 3; }; fail`]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /publish command exited with 3/);
  const site = readFileSync(mark, 'utf8').trim();
  assert.ok(site && !existsSync(site), 'the staged folder is removed');
});

test('publish: a canvas with check errors is not published', { skip: SKIP }, () => {
  const d = canvas(), p = fakePublisher();
  rmSync(join(d, 'boards/A.html'));
  const r = cli(['publish', d, '--cmd', p.cmd], { REPORT: p.report });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /canvas check failed; not publishing/);
  assert.ok(!existsSync(p.report), 'the command never ran');
});
