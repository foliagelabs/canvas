---
name: canvas
description: Create, edit, validate, preview, and export HTML design boards and JSON Canvas 1.0 diagrams on a pan-and-zoom infinite canvas using the open-source `canvas` CLI (https://github.com/foliagelabs/canvas). Use for UI mockups, interactive screen flows, design explorations, and architecture diagrams kept as plain files in git.
---

# canvas

Build UI mockups, interactive HTML screens, design explorations, and architecture diagrams as plain files in git, viewed on one pan-and-zoom canvas.

- Repository: https://github.com/foliagelabs/canvas
- Format reference: https://github.com/foliagelabs/canvas/blob/main/docs/FORMAT.md
- Host page API: https://github.com/foliagelabs/canvas/blob/main/docs/HOST-API.md
- Export & deploy guide: https://github.com/foliagelabs/canvas/blob/main/docs/DEPLOY.md

## Setup (once per machine)

Requires Node.js >= 22 (zero npm dependencies):

```sh
git clone https://github.com/foliagelabs/canvas.git
./canvas/bin/canvas install          # links `canvas` into ~/.local/bin/canvas
```

Install this skill into a project or user skills directory (works with Claude Code, Codex CLI, Antigravity, Gemini CLI, Cursor, and other tools supporting `SKILL.md`):

```sh
mkdir -p .claude/skills && cp -R <canvas-repo>/skill/canvas .claude/skills/
mkdir -p .agents/skills && cp -R <canvas-repo>/skill/canvas .agents/skills/
```

## Folder layout

```text
design/<canvas-name>/
  canvas.json        JSON Canvas 1.0 superset: board/node positions, groups, edges, colorBy, theme
  DESIGN.md          project design rules: purpose, reference boards, palette, type, constraints
  README.md          what the canvas shows and how to open it
  boards/*.html      one self-contained HTML file per board (plain HTML/CSS/JS or .dc.html)
  icons/*.svg        optional local SVG icons for diagram nodes
```

## Workflow

1. **Read `DESIGN.md` first.** Before creating or editing boards, read `<dir>/DESIGN.md` and the reference boards it names. If the canvas does not exist yet, scaffold it:
   ```sh
   canvas init design/<name> --title "<Title>"
   ```
2. **Add boards with the CLI (never hand-guess slots).**
   ```sh
   canvas add design/<name> <BoardName> --w 1440 --h 960
   canvas add design/<name> MobileLogin --w 390 --h 844
   ```
   Edit `boards/<BoardName>.html` directly with normal file tools.
   - Design each board for its declared `width` x `height` in CSS pixels, and include `<meta name="viewport" content="width=<w>">`.
   - Support light and dark appearance via `prefers-color-scheme` (or explicit themed board variants).
   - Boards run inside sandboxed iframes (`allow-scripts allow-popups allow-popups-to-escape-sandbox`, no `allow-same-origin`): scripts run, but there is no `localStorage` or cookies.
   - External `<script>`/`<link>` tags are rejected by `canvas check` except from the CDN allow list (`fonts.googleapis.com`, `fonts.gstatic.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`).
3. **Heavy animations & posters.** For boards with heavy animation or WebGL/canvas loops, set `"mode": "click"` (and optional `"poster": "posters/..."`) on the node in `canvas.json` so it loads only on Play.
4. **Diagrams, shapes, icons, colour views, jumps, themes.**
   - `canvas.json` supports full JSON Canvas 1.0 (`file`, `text`, `link`, `group` nodes and `edges`) plus `styleAttributes.shape` (`rectangle`, `rounded`, `pill`, `diamond`, `circle`, `hexagon`), bundled Lucide icon names (`"icon": "circle-check"`) or relative `.svg` paths, `styleAttributes.iconPosition` (`above`, `below`, `left`, `right`, `inline`), swimlanes (`"groupLabels": "inside"`, `"edgesAboveGroups": true`), `colorBy` colour views with WCAG 2 contrast adjustments, `jump` links (intra-canvas or `../other/#board=<id>`), `start`, and top-level `theme` (`scheme`, `light`, `dark`).
   - Full schema details: https://github.com/foliagelabs/canvas/blob/main/docs/FORMAT.md
5. **Validate before every commit.**
   ```sh
   canvas check design/<name>
   ```
   Exits `1` on errors (missing boards, bad JSON, disallowed external scripts, duplicate titles, broken edges, invalid theme values) and warns on overlaps, unlisted HTML files, bad icons/shapes/jumps, and binaries over 1 MB. Keep large binaries outside git (object storage or CDN).
6. **Preview locally with live reload.**
   ```sh
   canvas serve design/<name>
   ```
   Opens on `http://127.0.0.1:<port>/` (first free port from 8960). Saving a board reloads boards in place; saving `canvas.json` reloads the page while keeping camera position. Deep links: `#board=<id|file|title>`, `?b=boards/X.html`, `?view=x,y,w,h`, `?fit`, `?colorBy=<id>`, `?chrome=0`.
7. **Export or publish as a static site.**
   ```sh
   canvas export design/<name> dist/<name>
   ```
   Produces a self-contained static site (including `.nojekyll`) ready for GitHub Pages, Cloudflare Pages, Netlify, S3, or nginx. For one-step deploys via your own upload tool, configure `CANVAS_PUBLISH_CMD` or pass `--cmd`:
   ```sh
   canvas publish design/<name> --title "<Title>" --cmd "npx wrangler pages deploy {dir} --project-name my-canvas"
   ```
   See https://github.com/foliagelabs/canvas/blob/main/docs/DEPLOY.md.

## Importing from Claude Design

Convert an exported Claude Design canvas while preserving positions and sizes:

```sh
canvas import-dc design/<name> path/to/export/canvas.json --copy boards --click intro/
```

`--copy boards` brings every board (including boards outside the source folder) under `boards/`; `--click <text>` marks matching boards `"mode": "click"`. The included `runtime/support.js` shim is served and exported automatically.
