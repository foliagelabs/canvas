# Security Policy

## Supported versions

Security fixes are provided for the latest release line on `main`:

| Version | Supported |
| --- | --- |
| `0.2.x` | Yes |
| `< 0.2.0` | No |

## Reporting a vulnerability

Please **do not** report security vulnerabilities in public GitHub issues or pull requests.

Instead, use GitHub's Private Vulnerability Reporting for this repository:

- **Report privately:** https://github.com/foliagelabs/canvas/security/advisories/new

Include as much of the following as you can:

- Affected component (`viewer/`, `bin/canvas`, `lib/`, `runtime/support.js`, or export output)
- Steps to reproduce or a minimal proof-of-concept `canvas.json` / HTML board
- Potential security impact (for example sandbox escape, XSS in viewer markdown/icons/theme, path traversal in `canvas serve` or `canvas export`, or cross-origin host API bypass)
- Suggested fix or mitigation, if you have one

We aim to acknowledge reports within 3 business days and coordinate a fix and disclosure timeline with you.

## Security model

`canvas` is designed around these boundaries — violations of any of them are security bugs:

1. **Sandboxed board iframes:** HTML boards render inside `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"` iframes (no `allow-same-origin`, no `allow-top-navigation`). A board cannot read the viewer DOM, viewer cookies/localStorage, or forge host API messages.
2. **Same-origin host page API:** `postMessage` commands (`canvas:host`) and events (`canvas:event`) are accepted and emitted only when `e.source === window.parent && e.origin === location.origin`.
3. **Sanitised icons and markdown:** Bundled Lucide icons in `viewer/icons/lucide.json` are allow-list sanitised to geometric SVG elements at build time (`tools/build-icons.mjs`) and validated again in `viewer/viewer.js` before inlining. Custom `.svg` icons are rendered via `<img>` (never inlined) and restricted to safe relative paths. Markdown in text nodes is HTML-escaped and restricted to safe link schemes (`javascript:` and `data:` are stripped).
4. **Safe theme values:** Viewer `theme` values are restricted to known CSS custom property names and validated CSS colour literals (`#hex`, `rgb()`, `rgba()`, `hsl()`, `hsla()`).
5. **Loopback dev server and export safety:** `canvas serve` binds to `127.0.0.1` and blocks path traversal outside the canvas root. `canvas export` skips dotfiles/dot-folders (`.git`, `.env`, etc.) and `node_modules`, and refuses to overwrite non-empty directories that lack the `.canvas-export` marker.
6. **User-supplied `canvas publish` commands:** `canvas publish` executes the command provided via `--cmd` or `CANVAS_PUBLISH_CMD` through `/bin/sh` with shell-quoted `{dir}` and `{title}`. Only run trusted publish commands and keep credential env files outside git.
