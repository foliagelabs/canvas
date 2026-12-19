// Static server for one canvas folder. 127.0.0.1 only. Serves the viewer at /, the folder's files, and the runtime
// shim at /support.js and at any <dir>/support.js that has no file of its own.
// Live reload ({ live: true }, what canvas serve uses): the viewer page also loads /__canvas/live.js (viewer/live.js), which
// listens to /__canvas/live, a server-sent event stream fed by a watch on the folder. A changed canvas.json reloads the page
// (the viewer keeps its view in the history entry); any other changed file reloads the boards that are loaded.
import { createServer } from 'node:http';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const VIEWER = join(ROOT, 'viewer');
export const RUNTIME = join(ROOT, 'runtime', 'support.js');
export const LIVE_CLIENT = join(VIEWER, 'live.js');
const LIVE_TAG = '<script src="/__canvas/live.js"></script>';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

const inside = (base, p) => p === base || p.startsWith(base + sep);
async function isFile(p) { try { return (await stat(p)).isFile(); } catch { return false; } }

// The live-reload feed: one recursive watch on the folder while at least one page listens. Changes are gathered for 80 ms,
// then sent as one event: "reload" when a canvas.json changed, else "change". Dot-folders and node_modules are not watched.
function liveFeed(base) {
  const pages = new Set();
  let watcher = null, timer = null, changed = new Set();
  const flush = () => {
    timer = null;
    const files = [...changed]; changed = new Set();
    const event = files.some(f => f === 'canvas.json' || f.endsWith('/canvas.json')) ? 'reload' : 'change';
    const msg = `event: ${event}\ndata: ${JSON.stringify({ files })}\n\n`;
    for (const res of pages) res.write(msg);
  };
  const note = rel => {
    if (!watcher) return;  // stopped while the file was being looked at
    changed.add(rel);
    if (!timer) timer = setTimeout(flush, 80);
  };
  const stop = () => {
    if (watcher) { try { watcher.close(); } catch { /* already closed */ } watcher = null; }
    clearTimeout(timer); timer = null; changed = new Set();
  };
  const start = () => {
    const since = Date.now() - 50;  // file times can trail the clock by a few milliseconds
    try {
      watcher = watch(base, { recursive: true }, (type, name) => {
        if (!name) return;
        const rel = String(name).split(sep).join('/');
        if (rel.split('/').some(s => s.startsWith('.') || s === 'node_modules')) return;
        // Only real changes: a file not modified since the watch began is not one (a recursive watch may report files it
        // finds while it starts, and a page that reloaded on those would reload forever). A file that is gone was deleted.
        stat(join(base, rel)).then(st => { if (st.mtimeMs >= since) note(rel); }, () => note(rel));
      });
      watcher.on('error', stop);
      watcher.unref?.();
    } catch { watcher = null; }  // no recursive watch here: the page simply does not reload by itself
  };
  return {
    connect(req, res) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
      if (req.method === 'HEAD') return res.end();
      res.write('retry: 1000\n\n');
      pages.add(res);
      if (!watcher) start();
      res.on('close', () => { pages.delete(res); if (!pages.size) stop(); });
    },
    // end each stream and drop its connection, so server.close() does not wait out the keep-alive timeout
    close() { for (const res of pages) res.end(() => res.socket?.destroy()); pages.clear(); stop(); },
  };
}

export function makeServer(dir, { live = false } = {}) {
  const base = resolve(dir);
  const feed = live ? liveFeed(base) : null;
  const server = createServer(async (req, res) => {
    const send = async (code, file, type) => {
      try {
        const body = code === 200 ? await readFile(file) : file;
        res.writeHead(code, { 'content-type': type || TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch { res.writeHead(500); res.end('error'); }
    };
    // The viewer page; with live reload it also loads the live-reload client.
    const page = async () => {
      const file = join(VIEWER, 'index.html');
      if (!feed) return send(200, file);
      try {
        const html = (await readFile(file, 'utf8')).replace('</body>', LIVE_TAG + '</body>');
        res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : html);
      } catch { res.writeHead(500); res.end('error'); }
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'method not allowed', 'text/plain');
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(400, 'bad request', 'text/plain'); }
      if (path.includes('\0') || path.split('/').includes('..')) return send(403, 'forbidden', 'text/plain');
      const rel = path.replace(/^\/+/, '');
      if (feed && rel === '__canvas/live') return feed.connect(req, res);
      if (feed && rel === '__canvas/live.js') return send(200, LIVE_CLIENT);
      if (rel === '' || rel === 'index.html') return page();
      if (rel === 'viewer.js' || rel === 'viewer.css') { const f = join(VIEWER, rel); return send(200, f); }
      // A parent folder of canvases: every subfolder that holds a canvas.json is a canvas page of its own, so canvases served side
      // by side can link to each other (../cards/#board=...). /maps redirects to /maps/ so its relative paths resolve.
      const sub = /^(.*?)\/?(index\.html|viewer\.js|viewer\.css|viewer-icons\/.*)?$/.exec(rel);
      const cdir = resolve(base, sub[1]);
      if (sub[1] && inside(base, cdir) && await isFile(join(cdir, 'canvas.json'))) {
        const what = sub[2];
        if (!what && !path.endsWith('/')) { res.writeHead(301, { location: path + '/' }); return res.end(); }
        if (!what || what === 'index.html' && !await isFile(resolve(base, rel))) return page();
        if ((what === 'viewer.js' || what === 'viewer.css') && !await isFile(resolve(base, rel))) return send(200, join(VIEWER, what));
        if (what?.startsWith('viewer-icons/')) { const f = resolve(VIEWER, 'icons', what.slice(13)); return inside(join(VIEWER, 'icons'), f) && await isFile(f) ? send(200, f) : send(404, 'not found', 'text/plain'); }
      }
      // the bundled Lucide icons (viewer/icons/) are served under viewer-icons/, so a canvas's own icons/ folder stays its own
      if (rel.startsWith('viewer-icons/')) { const f = resolve(VIEWER, 'icons', rel.slice(13)); return inside(join(VIEWER, 'icons'), f) && await isFile(f) ? send(200, f) : send(404, 'not found', 'text/plain'); }
      const file = resolve(base, rel);
      if (!inside(base, file)) return send(403, 'forbidden', 'text/plain');
      if (await isFile(file)) return send(200, file);
      if (rel === 'support.js' || rel.endsWith('/support.js')) return send(200, RUNTIME);
      return send(404, 'not found', 'text/plain');
    } catch { return send(500, 'error', 'text/plain'); }
  });
  if (feed) {  // the event streams never end by themselves: close them first, or close() would wait for them forever
    const close = server.close.bind(server);
    server.close = cb => { feed.close(); return close(cb); };
  }
  return server;
}

export function listen(server, port) {
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server.address().port));
  });
}

export async function listenFree(server, from = 8960) {
  for (let p = from; p < from + 200; p++) {
    try { return await listen(server, p); } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
  }
  throw new Error('no free port');
}
