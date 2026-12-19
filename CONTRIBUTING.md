# Contributing to canvas

Thank you for your interest in contributing to `canvas`!

## Project ethos

`canvas` is deliberately small, fast, and self-contained:

- **Zero npm dependencies.** Everything runs on Node.js >= 22 built-ins and vanilla HTML/CSS/JavaScript.
- **Plain files in git.** A canvas is a folder with `canvas.json` (a [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) superset) and ordinary HTML boards.
- **Safe by default.** Boards run in sandboxed iframes without `allow-same-origin`, the host API enforces same-origin messaging, SVG icons are sanitised before inlining, and `canvas serve` binds to `127.0.0.1`.

Before proposing a large feature, please open an issue so we can align on scope and format compatibility.

## Development setup

You only need Node.js >= 22 and git:

```sh
git clone https://github.com/foliagelabs/canvas.git
cd canvas
sh tools/gate.sh
```

Preview the interactive Shoreline demo locally:

```sh
./bin/canvas serve examples/demo
```

## Making a change

1. Branch from `main`:
   ```sh
   git checkout -b fix/my-change
   ```
2. Keep `canvas.json` parsing/serialization changes centralized in `lib/canvasfile.mjs` and backwards-compatible with JSON Canvas 1.0.
3. Add or update tests in `test/` using Node's built-in `node:test` runner.
4. Update the relevant docs (`docs/FORMAT.md`, `docs/HOST-API.md`, `docs/DEPLOY.md`, `README.md`, or `skill/canvas/SKILL.md`) when behaviour or format keys change.
5. Run the full quality gate before opening your pull request:
   ```sh
   sh tools/gate.sh
   ```
   This runs syntax checks, the complete `node --test` suite (including `test/oss-hygiene.test.mjs`, `test/demo.test.mjs`, `test/export.test.mjs`, and `test/live.test.mjs`), `canvas check examples/demo`, and a static export smoke test.

## Visual changes

If you change `viewer/` or `examples/demo/`, inspect your changes in a real browser in both light and dark modes, check WCAG 2 text and icon contrast, and attach screenshots to your pull request.

## Pull request checklist

- Keep pull requests focused on one change.
- Fill out the pull request template, including verification notes.
- Do not commit binaries over 1 MB or third-party assets without compatible licence attribution.

## Licensing and third-party notices

`canvas` is licensed under the **Apache License 2.0** (`Apache-2.0`); see [LICENSE](LICENSE) and [NOTICE](NOTICE).

By submitting a contribution to this repository, you agree that your contribution is licensed under the Apache License 2.0 (see Section 5 of [LICENSE](LICENSE)), without any additional terms or conditions.

If your contribution introduces or updates any third-party asset or specification reference (such as icons), preserve all required notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and alongside the asset (for example `viewer/icons/LICENSE-lucide.txt` for Lucide ISC / Feather MIT icons).

## Code of Conduct

All contributors and maintainers are expected to follow our [Code of Conduct](CODE_OF_CONDUCT.md).
