// canvas export and canvas publish. Both run canvas check, then stage a self-contained static site: the canvas folder plus
// the viewer (index.html, viewer.js, viewer.css), the bundled Lucide icons (viewer-icons/) and the Claude Design runtime shim
// (support.js). export keeps the site in a folder you deploy; publish hands it to a command you choose.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { VIEWER, RUNTIME } from './server.mjs';
import { check } from './check.mjs';

// The file canvas export leaves in its output folder. A later export empties and rebuilds a folder that has it, and refuses
// any other folder that is not empty.
export const MARKER = '.canvas-export';

export function loadEnvFile(p) {
  const env = {};
  if (!existsSync(p)) return env;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

// Left out of every site: dotfiles and dot-folders (.git, .env, .DS_Store, ...) and node_modules, at any depth below the
// canvas folder. The test is on the path relative to the canvas folder, so the folder may itself live under a dot-folder.
function leftOut(dir, p) {
  const rel = relative(dir, p);
  return rel !== '' && rel.split(sep).some(s => s.startsWith('.') || s === 'node_modules');
}

// Stages the site for the canvas in dir into out (a new temporary folder when out is not given) and returns out. The canvas
// folder is copied first (its canvas.json stays beside index.html; symlinks are copied as the files they point to, as canvas
// serve shows them), then the viewer and the runtime go on top.
export function stage(dir, out) {
  dir = resolve(dir);
  out = out === undefined ? mkdtempSync(join(tmpdir(), 'canvas-site-')) : resolve(out);
  mkdirSync(out, { recursive: true });
  cpSync(dir, out, { recursive: true, dereference: true, filter: s => !leftOut(dir, s) });
  for (const f of ['index.html', 'viewer.js', 'viewer.css']) cpSync(join(VIEWER, f), join(out, f));
  cpSync(join(VIEWER, 'icons'), join(out, 'viewer-icons'), { recursive: true });  // the bundled Lucide icons, fetched only by canvases that use one
  if (!existsSync(join(out, 'support.js'))) cpSync(RUNTIME, join(out, 'support.js'));
  // boards in subfolders find ./support.js beside themselves
  const cv = JSON.parse(readFileSync(join(out, 'canvas.json'), 'utf8'));
  for (const f of (cv.nodes || []).filter(n => n && n.type === 'file' && typeof n.file === 'string').map(n => n.file)) {
    const i = f.lastIndexOf('/'), sub = i > 0 ? join(out, f.slice(0, i)) : null;
    if (sub && existsSync(sub) && !existsSync(join(sub, 'support.js'))) cpSync(RUNTIME, join(sub, 'support.js'));
  }
  writeFileSync(join(out, '.nojekyll'), '');  // GitHub Pages: serve every file as it is
  return out;
}

const within = (a, b) => a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);  // a is b or lies inside it

// canvas export: canvas check, then the site into out. out must be new, empty, or the output of an earlier export (it has
// MARKER), which is emptied first. It may not be the canvas folder, lie inside it, or hold it. Throws with the reason on
// check errors and on an unusable out; check's warnings and errors go to log. Returns { out, warnings }.
export function exportSite(dir, out, log = m => console.error(m)) {
  dir = resolve(dir); out = resolve(out);
  if (within(out, dir)) throw new Error(`${out} is ${out === dir ? 'the canvas folder' : 'inside the canvas folder'}: export to a folder outside it`);
  if (within(dir, out)) throw new Error(`${out} holds the canvas folder: export to a new or empty folder outside it`);
  let earlier = false;
  if (existsSync(out)) {
    let names;
    try { names = readdirSync(out); } catch { throw new Error(`${out} is not a folder`); }
    if (names.length && !names.includes(MARKER)) throw new Error(`${out} is not empty and was not made by canvas export: export to a new or empty folder`);
    earlier = names.length > 0;
  }
  const r = check(dir);
  for (const w of r.warnings) log('warning: ' + w);
  if (r.errors.length) { for (const e of r.errors) log('error: ' + e); throw new Error('canvas check failed; nothing exported'); }
  if (earlier) rmSync(out, { recursive: true, force: true });
  stage(dir, out);
  writeFileSync(join(out, MARKER), 'Made by canvas export (https://github.com/foliagelabs/canvas).\nThe next export into this folder empties it and writes it again.\n');
  return { out, warnings: r.warnings };
}

// POSIX shell quoting for a value put into a command line.
export const shellQuote = s => `'${String(s).replace(/'/g, `'\\''`)}'`;

// The shell script and its arguments for a publish command. With {dir} in the command, {dir} and {title} are replaced by
// quoted values; without it, the site folder and --title <title> come first. Either way the forwarded options follow ("$@").
export function publishCommand(cmd, site, title, extra = []) {
  if (cmd.includes('{dir}')) return { script: cmd.replaceAll('{dir}', () => shellQuote(site)).replaceAll('{title}', () => shellQuote(title)) + ' "$@"', args: extra };
  return { script: cmd + ' "$@"', args: [site, '--title', title, ...extra] };
}

// Env files for the publish command: a list separated like PATH (":" on macOS and Linux); a leading ~/ means the home folder.
function envFiles(v) {
  return String(v || '').split(delimiter).map(s => s.trim()).filter(Boolean)
    .map(s => resolve(s === '~' || s.startsWith('~/') ? join(homedir(), s.slice(1)) : s));
}

const NO_CMD = [
  'canvas publish needs a command to hand the site to: pass --cmd "<command>" or set CANVAS_PUBLISH_CMD.',
  'The command gets the staged site folder and --title <title> (or put {dir} and {title} in it), for example:',
  '  --cmd "npx wrangler pages deploy {dir} --project-name my-canvas"',
  '  --cmd "rsync -a --delete {dir}/ user@example.com:/var/www/canvas/"',
  'To get the site as a folder you deploy yourself, run: canvas export <dir> <out-dir>',
].join('\n');

// canvas publish: canvas check, stage the site in a temporary folder, run the publish command on it through /bin/sh, remove
// the folder. The command is cmd or $CANVAS_PUBLISH_CMD; env files (env or $CANVAS_PUBLISH_ENV) are loaded into its
// environment, with CANVAS_PUBLISH_DIR and CANVAS_PUBLISH_TITLE. extra: options passed on to the command as given.
export function publish(dir, { title, cmd, env, extra = [] } = {}, log = m => console.error(m)) {
  dir = resolve(dir);
  const command = String(cmd ?? process.env.CANVAS_PUBLISH_CMD ?? '').trim();
  if (!command) throw new Error(NO_CMD);
  if (process.platform === 'win32') throw new Error('canvas publish runs its command with /bin/sh, which Windows does not have: run canvas export <dir> <out-dir> and deploy the folder, or use WSL');
  const r = check(dir);
  for (const w of r.warnings) log('warning: ' + w);
  if (r.errors.length) { for (const e of r.errors) log('error: ' + e); throw new Error('canvas check failed; not publishing'); }
  const vars = {};
  for (const f of envFiles(env ?? process.env.CANVAS_PUBLISH_ENV)) {
    if (existsSync(f)) Object.assign(vars, loadEnvFile(f)); else log(`warning: env file not found: ${f} (skipped)`);
  }
  const name = title || basename(dir), site = stage(dir);
  try {
    const { script, args } = publishCommand(command, site, name, extra);
    const p = spawnSync('/bin/sh', ['-c', script, 'canvas-publish', ...args], {
      stdio: 'inherit', env: { ...process.env, ...vars, CANVAS_PUBLISH_DIR: site, CANVAS_PUBLISH_TITLE: name },
    });
    if (p.error) throw new Error(`publish command did not start: ${p.error.message}`);
    if (p.status !== 0) throw new Error(`publish command exited with ${p.status ?? p.signal}`);
  } finally { rmSync(site, { recursive: true, force: true }); }
}
