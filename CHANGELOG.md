# Changelog

All notable changes to `canvas` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-19

First public open-source release under the **Apache License 2.0** (`Apache-2.0`).

### Added

- **Static site export (`canvas export` / `canvas build`):** validates a canvas with `canvas check` and writes a self-contained static bundle (viewer, canvas files, sanitised Lucide icons and licence, `runtime/support.js`, `.nojekyll`, and an overwrite-safety `.canvas-export` marker) for GitHub Pages, Cloudflare Pages, Netlify, S3, or nginx.
- **Generic pluggable `canvas publish`:** stages a static export in a temporary folder and hands it to any user-configured upload command via `--cmd` or `CANVAS_PUBLISH_CMD` (`{dir}` / `{title}` substitution, `--env` / `CANVAS_PUBLISH_ENV` env-file loading, and extra option forwarding).
- **Live reload in `canvas serve`:** watches the canvas folder (ignoring dotfiles and `node_modules`) and notifies open viewer tabs over Server-Sent Events (`viewer/live.js`) to reload boards in place or reload `canvas.json` while keeping the camera view (`--live off` disables; never included in static exports).
- **Shoreline interactive demo (`examples/demo/`):** demonstrates light/dark HTML dashboards, a 3-screen phone flow with `canvas:jump` navigation, a click-to-play motion study, swimlane architecture diagrams with shapes and Lucide icons, `colorBy` views, a custom light/dark viewer theme, and an interactive host API demo (`host.html`).
- **Complete public documentation & universal Agent Skill:** `docs/FORMAT.md`, `docs/HOST-API.md`, `docs/DEPLOY.md`, `skill/canvas/SKILL.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `AGENTS.md`.
- **Licensing & attribution package:** Apache License 2.0 (`LICENSE`), `NOTICE`, and `THIRD_PARTY_NOTICES.md` preserving attribution for Lucide icons (`lucide-static` 1.70.0, ISC; icons derived from Feather, MIT, in `viewer/icons/LICENSE-lucide.txt`), JSON Canvas 1.0 (MIT), and Obsidian Advanced Canvas shape key compatibility.
- **CI, Release, Pages, and hygiene verification:** SHA-pinned GitHub Actions workflows (`.github/workflows/ci.yml`, `release.yml`, `pages.yml`), `.github/dependabot.yml`, `.github/CODEOWNERS`, public `tools/gate.sh`, and automated open-source hygiene & compliance tests (`test/oss-hygiene.test.mjs`, `test/demo.test.mjs`, `test/export.test.mjs`, `test/live.test.mjs`).

### Core capabilities (from 0.1.x)

- **Zero-dependency Node.js >= 22 CLI and vanilla JS pan-and-zoom viewer** for HTML design boards and JSON Canvas 1.0 diagrams (`file`, `text`, `link`, `group` nodes and labelled `edges`).
- **Sandboxed HTML boards** (`allow-scripts allow-popups allow-popups-to-escape-sandbox`), proximity loading (up to 24 live boards), click-to-play `"mode": "click"`, and posters.
- **Diagram extensions:** `styleAttributes.shape` (`rectangle`, `rounded`, `pill`, `diamond`, `circle`, `hexagon`), bundled sanitised Lucide icons and relative `.svg` icons with `iconPosition`, swimlanes (`groupLabels`, `edgesAboveGroups`), `colorBy` views with WCAG 2 contrast adjustments, intra-canvas and cross-canvas jumps, `start` target, and per-canvas `theme`.
- **Same-origin host page API (`postMessage`):** `hide`/`show`, `dim`/`undim`, `fold`/`unfold`, `place`/`unplace`, `colorBy`, `focus`, `fit`, `select`, `get`, and lifecycle/interaction events.
- **Claude Design importer (`canvas import-dc`)** and self-contained Apache-2.0 board shim (`runtime/support.js`).
