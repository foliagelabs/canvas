# Sharing a canvas: export, deploy, publish

## `canvas export`: a static site

```sh
canvas export design/app dist/app      # or: canvas build design/app dist/app
```

`canvas export <dir> <out-dir>` runs `canvas check` (errors stop it; nothing is written) and writes a self-contained static
site into `<out-dir>`:

- the canvas folder as it is: `canvas.json`, boards, icons and other files. Dotfiles and dot-folders (`.git`, `.env`, ...)
  and `node_modules` are left out, and symlinks are copied as the files they point to;
- the viewer: `index.html`, `viewer.js`, `viewer.css`;
- the bundled Lucide icons and their licence in `viewer-icons/`;
- `support.js`, the runtime that Claude Design boards (`*.dc.html`) need, at the root and beside boards in subfolders;
- `.nojekyll`, so GitHub Pages serves every file as it is;
- `.canvas-export`, a marker. `<out-dir>` must be new, empty, or an earlier export: an earlier export is emptied and written
  again; any other folder that is not empty is refused, as are the canvas folder itself, a folder inside it, and a folder
  that holds it.

The site has no live reload and no server code. Open it through a web server, not from the file system: the viewer reads
`canvas.json` with a request, and browsers generally refuse such requests for `file://` pages.

```sh
python3 -m http.server -d dist/app 8000   # then http://127.0.0.1:8000/
```

## Where to put it

Any static host serves the folder as it is: GitHub Pages, Cloudflare Pages, Netlify, an S3-compatible bucket behind a CDN,
or nginx. Upload the contents of `<out-dir>` with your host's usual tool. Two examples (check your host's docs for the
current commands):

```sh
npx wrangler pages deploy dist/app --project-name my-canvas     # Cloudflare Pages
rsync -a --delete dist/app/ user@example.com:/var/www/canvas/   # any server you can reach over SSH
```

Several canvases can share one site: export each into its own subfolder, and they can link to each other with relative
jumps (`../other/#board=...`, see [FORMAT.md](FORMAT.md#jumps)).

A site needs no special headers. A strict Content Security Policy can break it, though: the viewer page has one small inline
script (it applies the theme before the first paint), boards usually carry inline scripts and styles, and boards are
iframes from the same site (`frame-src 'self'`).

## `canvas publish`: export and upload in one command

`canvas publish` stages the same site in a temporary folder, runs a command you choose on it, and removes the folder
afterwards. canvas has no hosting service of its own; the command is yours.

```sh
export CANVAS_PUBLISH_CMD='npx wrangler pages deploy {dir} --project-name my-canvas'
canvas publish design/app --title "App screens"
```

- The command comes from `--cmd "<command>"` or `CANVAS_PUBLISH_CMD`. Without one, `canvas publish` stops with an error
  that says how to set it (and suggests `canvas export`).
- It runs through `/bin/sh`. If the command contains `{dir}`, `{dir}` and `{title}` are replaced by the site folder and the
  title, shell-quoted. Otherwise the site folder and `--title <title>` are added after the command.
- Every other option is passed on, in order: `canvas publish design/app --slug app --project web` adds `--slug app
  --project web`.
- The command's environment also has `CANVAS_PUBLISH_DIR` (the site folder) and `CANVAS_PUBLISH_TITLE` (the title, by
  default the folder's name).
- Credentials stay out of your shell history: `--env <file>` or `CANVAS_PUBLISH_ENV` loads `KEY=value` files into the
  command's environment (several files are separated like `PATH`, `:` on macOS and Linux; `~/` is your home folder). A
  missing file is a warning.
- A command that fails (a non-zero exit) makes `canvas publish` fail.
- Windows has no `/bin/sh`: run `canvas export` and upload the folder, or use WSL.
