# AGENTS.md

Guidance for coding agents and contributors working in `foliagelabs/canvas`.

## What this repository is

`canvas` is a zero-dependency pan-and-zoom infinite canvas for HTML design boards and JSON Canvas 1.0 diagrams, kept as plain files in git. It requires Node.js >= 22 and ships a vanilla JavaScript browser viewer, a CLI, a static site exporter, an interactive demo, and an Agent Skill.

## Repository layout

- `bin/canvas`: CLI entrypoint (`init`, `serve`, `add`, `check`, `export`/`build`, `publish`, `import-dc`, `install`, `version`, `help`).
- `lib/`: Core Node.js modules (ESM, zero dependencies):
  - `canvasfile.mjs`: Single source of truth for reading, writing, and migrating `canvas.json`.
  - `check.mjs`: Canvas validator (boards, scripts, overlaps, edges, shapes, icons, jumps, colour views, themes, large binaries).
  - `server.mjs`: Loopback static server (`127.0.0.1`) with SSE live reload (`--live off` disables).
  - `publish.mjs`: Static site staging (`canvas export`) and user-supplied command runner (`canvas publish`).
  - `templates.mjs`: Scaffolding templates for `canvas init` and `canvas add`.
- `viewer/`: Browser viewer (`index.html`, `viewer.js`, `viewer.css`, `live.js`, and sanitised Lucide icon geometry in `viewer/icons/lucide.json` + `LICENSE-lucide.txt`).
- `runtime/support.js`: Self-contained Apache-2.0 compatibility shim for imported `*.dc.html` boards.
- `examples/demo/`: Shoreline interactive demo showcasing every viewer and format feature (including `host.html`).
- `skill/canvas/SKILL.md`: Portable Agent Skill for coding agents using the `canvas` CLI in any repository.
- `docs/`: Public documentation (`FORMAT.md`, `HOST-API.md`, `DEPLOY.md`).
- `tools/`: Maintainer utilities (`gate.sh`, `build-icons.mjs`, `perf-canvas.mjs`).
- `test/`: `node:test` test suite covering CLI, viewer logic, host API, export/publish, live reload, demo contrast/integrity, and open-source hygiene.

## Engineering rules

1. **Zero npm dependencies.** Keep runtime, CLI, viewer, and tests on Node.js >= 22 built-ins and vanilla browser APIs.
2. **Keep `canvas.json` I/O in one place.** Read/write changes go through `lib/canvasfile.mjs` and stay backwards-compatible with JSON Canvas 1.0.
3. **Preserve security boundaries.**
   - Never add `allow-same-origin` or `allow-top-navigation` to board iframes.
   - Keep `postMessage` host API checks strictly same-origin (`e.source` + `e.origin`).
   - Keep icon SVG sanitisation in both `tools/build-icons.mjs` and `viewer/viewer.js`, and keep markdown escaping + URL scheme filtering intact.
   - Keep `canvas serve` bound to `127.0.0.1` and reject path traversal outside the canvas root.
4. **Keep docs, demo, and tests in sync.** Any change to `canvas.json`, CLI flags, viewer behaviour, or the host API must update tests in `test/` and the relevant file in `docs/`.
5. **Respect licences and hygiene.** This project is licensed under Apache-2.0 (`LICENSE` and `NOTICE`). Preserve third-party attributions (`THIRD_PARTY_NOTICES.md`, `viewer/icons/LICENSE-lucide.txt`). Do not commit personal paths, secrets, internal references, or binaries over 1 MB (`test/oss-hygiene.test.mjs` enforces this).

## Verification

Run the full public gate before opening a pull request:

```sh
sh tools/gate.sh
```

Useful individual commands:

```sh
node --test                                  # run all unit and integration tests
./bin/canvas check examples/demo             # validate the demo canvas (0 errors, 0 warnings)
./bin/canvas serve examples/demo             # preview the demo locally with live reload
./bin/canvas export examples/demo dist/demo  # build a standalone static site
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for pull request expectations and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.
