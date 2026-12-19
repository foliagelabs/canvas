# canvas

[![CI](https://github.com/foliagelabs/canvas/actions/workflows/ci.yml/badge.svg)](https://github.com/foliagelabs/canvas/actions/workflows/ci.yml)
![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen)
[![JSON Canvas 1.0](https://img.shields.io/badge/JSON%20Canvas-1.0%20superset-7c3aed)](https://jsoncanvas.org/spec/1.0/)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**A pan-and-zoom canvas for HTML design boards and JSON Canvas diagrams, kept as plain files in git.**

Each board is an ordinary HTML page: a screen, a flow step, a motion study. One `canvas.json` lays the boards out on an
infinite canvas, together with diagram nodes, groups and edges. The viewer shows it all in the browser; the `canvas` CLI
scaffolds, checks, serves (with live reload) and exports it as a static site. Pure Node.js and vanilla JavaScript, with
zero npm dependencies.

Made and used at [Foliage Labs](https://github.com/foliagelabs).

## Quickstart (60 seconds)

You need Node.js 22 or newer and git.

```sh
git clone https://github.com/foliagelabs/canvas.git && cd canvas
./bin/canvas serve examples/demo        # open the URL it prints
```

That is [Shoreline](examples/demo/), a demo product: a dashboard in light and dark, a phone flow, a motion study and an
architecture map with colour views. Then make your own:

```sh
./bin/canvas init ../my-app/design                        # canvas.json, DESIGN.md, README.md, boards/Example.html
./bin/canvas add ../my-app/design Login --w 390 --h 844   # a phone-sized board at the next free spot
./bin/canvas serve ../my-app/design                       # edit boards/Login.html: the canvas reloads it on save
./bin/canvas check ../my-app/design                       # before you commit
./bin/canvas export ../my-app/design ../my-app-site       # a static site for any web host
```

`./bin/canvas install` links `canvas` into `~/.local/bin`, so you can drop the `./bin/`.

## Why we built canvas

We design products with people and AI agents working on the same files. Our designs had lived in tools where an agent cannot
open the file, a pull request cannot show what changed, and a screen is often a picture of a screen. We wanted the design to live
next to the code: real HTML that runs, laid out on one canvas, reviewed in pull requests, edited with plain file tools,
shared as a static page. canvas is that, and deliberately no more.

How it compares, as we understand these tools in December 2026 (products change; corrections welcome):

| | **canvas** | **Claude Design** | **Figma / Penpot** | **Excalidraw / Obsidian Canvas** | **Storybook** |
| --- | --- | --- | --- | --- | --- |
| Where the work lives | plain files in your repo | in Claude; boards export as `.dc.html` files | in the app (Penpot can be self-hosted) | Excalidraw: the browser or `.excalidraw` files; Obsidian: `.canvas` files in your vault | your repo |
| What a screen is | a real HTML page: scripts, CSS, animation | a generated HTML prototype | vector frames with prototyping | shapes, notes, cards and embeds | a component, rendered by your build |
| Many screens on one canvas | yes, beside diagrams | yes | yes | yes | no: one story or docs page at a time |
| Review in a pull request | line diffs of HTML and JSON | export first | in the app | JSON files you can diff | yes |
| Agents edit it with plain file tools | yes, and an [Agent Skill](#use-it-with-coding-agents) teaches them the workflow | Claude is the editor | through the app's plugins and APIs | yes, the files are JSON | yes |
| What you install | Node.js 22; no dependencies, no account | nothing; a Claude account | an account, or a Penpot server of your own | nothing (Excalidraw on the web) or the Obsidian app | npm dev dependencies |
| Licence | Apache-2.0 | proprietary service | Figma: proprietary; Penpot: MPL-2.0 | Excalidraw: MIT; Obsidian: proprietary app, JSON Canvas spec MIT | MIT |

Use something else when it fits better. To draw vectors or work in real-time multiplayer, Figma and Penpot are made for it.
For a whiteboard, use Excalidraw, Miro or Obsidian Canvas (canvas reads and writes the same JSON Canvas files as
Obsidian). To build and test components in isolation, use Storybook. canvas has no vector editing, no comments and no
multiplayer, and it is desktop-first.

Product names are trademarks of their owners.

## What you get

- **HTML boards** as live, sandboxed iframes, loaded as you approach them (at most 24 at once); click-to-play boards for
  heavy animation; posters; boards that move the canvas (`canvas:jump`).
- **Diagrams**: all of JSON Canvas 1.0 (text, link and group nodes, edges with labels and arrows), plus node shapes
  (`rounded`, `pill`, `diamond`, `circle`, `hexagon`), the bundled [Lucide](https://lucide.dev) icon set, swimlanes, and
  jumps between nodes and between canvases.
- **Colour views** (`colorBy`): several colourings of one layout (by team, status, request path), with legends. Text stays
  readable at any tint: the viewer checks WCAG contrast and adjusts.
- **Themes**: the viewer's own colours per canvas, light and dark.
- **A host page API**: frame the canvas in your own page and drive it (fold, dim, focus, select, recolour, move nodes) with
  `postMessage`. See [docs/HOST-API.md](docs/HOST-API.md) and the demo's `host.html`.
- **`canvas check`**: missing or unlisted boards, external scripts, overlaps, bad edges, shapes, icons, colours and theme
  values, large binaries.
- **Static export**: one folder for GitHub Pages, Cloudflare Pages, Netlify, S3 or nginx.

## Commands

| Command | What it does |
| --- | --- |
| `canvas init <dir> [--title T]` | scaffold a canvas: `canvas.json`, `DESIGN.md`, `README.md`, `boards/Example.html` |
| `canvas serve [dir] [--port N] [--live off]` | serve it on 127.0.0.1 (first free port from 8960), with live reload |
| `canvas add <dir> <Name> [--w 1440 --h 960] [--x N --y N]` | add a board from a template at the next free slot |
| `canvas check <dir>` | validate; exits 1 on errors |
| `canvas export <dir> <out-dir>` | check, then write a self-contained static site (alias: `canvas build`) |
| `canvas publish <dir> [--title T] [--cmd C] [--env F] [...]` | export to a temporary folder and run your own upload command on it |
| `canvas import-dc <dir> <dc-canvas.json> [--copy <sub>] [--click <text>]` | convert a Claude Design canvas |
| `canvas install` | link the CLI into `~/.local/bin` |
| `canvas version`, `canvas help` | |

## Live reload

While `canvas serve` runs, saving a board reloads the boards on screen, and saving `canvas.json` reloads the page; your view
is kept. The server watches the folder (ignoring dot-folders and `node_modules`) and tells the page over server-sent events.
`--live off` turns it off. Exported sites never include it.

## Export, deploy, publish

`canvas export design/app dist/app` writes the canvas, the viewer, the icons and the runtime into one folder that any static
web host serves as it is. `canvas publish` does the same in a temporary folder and hands it to a command you choose, from
`--cmd` or `CANVAS_PUBLISH_CMD`:

```sh
export CANVAS_PUBLISH_CMD='npx wrangler pages deploy {dir} --project-name my-canvas'
canvas publish design/app --title "App screens"
```

Without a command, `canvas publish` stops and says how to set one. Details, including env files for credentials:
[docs/DEPLOY.md](docs/DEPLOY.md).

## Use it with coding agents

canvas ships an [Agent Skill](skill/canvas/SKILL.md) that teaches a coding agent the workflow: scaffold, add boards, follow
the canvas's `DESIGN.md`, check, serve, export. Install it into your project with one command, from your project's root
(`<canvas>` is where you cloned this repository):

```sh
mkdir -p .claude/skills && cp -R <canvas>/skill/canvas .claude/skills/   # Claude Code (or ~/.claude/skills/ for all projects)
mkdir -p .agents/skills && cp -R <canvas>/skill/canvas .agents/skills/   # agents that read .agents/skills (Codex CLI, Gemini CLI, ...)
```

The skill calls `canvas`, so run `<canvas>/bin/canvas install` once (or put `bin/` on your `PATH`).

## Moving from Claude Design

Point `canvas import-dc` at the export's `canvas.json`; `--copy boards` copies the `.dc.html` boards found beside it into
the new canvas's `boards/`:

```sh
canvas import-dc design/app export/canvas.json --copy boards
```

Positions and sizes are kept. The boards render through `runtime/support.js`, which `canvas serve` provides and
`canvas export` copies beside them.

## Documentation

- [docs/FORMAT.md](docs/FORMAT.md): the canvas folder and `canvas.json` (JSON Canvas 1.0 and what canvas adds), boards,
  diagrams, jumps, colour views, themes, addresses, and what `canvas check` reports.
- [docs/HOST-API.md](docs/HOST-API.md): driving the viewer from your own page.
- [docs/DEPLOY.md](docs/DEPLOY.md): export, static hosting, `canvas publish`.
- [examples/demo](examples/demo/): every feature in one canvas.
- [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md),
  [CHANGELOG.md](CHANGELOG.md).

## Credits

- [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) (MIT, Obsidian): the file format canvas extends.
- [Lucide](https://lucide.dev) icons, lucide-static 1.70.0, ISC licence (icons derived from Feather: MIT, Cole Bemis), in `viewer/icons/`.
- [Obsidian Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas) (GPL-3.0): canvas uses the same
  `styleAttributes.shape` key and the names `pill`, `diamond` and `circle`, for compatibility; none of its code.

Full notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licence

Apache-2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). Copyright 2026 Foliage Labs.
