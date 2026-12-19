# Third-party notices

canvas is licensed under the Apache License 2.0 (see `LICENSE` and `NOTICE`). It has no npm dependencies. It includes or
builds on the following third-party work, each under its own licence.

## Lucide icons: ISC (some icons MIT, from Feather)

- Source: [Lucide](https://lucide.dev) ([github.com/lucide-icons/lucide](https://github.com/lucide-icons/lucide)), the
  `lucide-static` package, version 1.70.0.
- Where: `viewer/icons/lucide.json` holds the icons' shapes, rebuilt and sanitised by `tools/build-icons.mjs` (only plain
  geometry is kept). The full licence text ships beside it in `viewer/icons/LICENSE-lucide.txt` and is copied into every
  exported site (`viewer-icons/LICENSE-lucide.txt`).
- The demo boards in `examples/demo/boards/` copy the markup of a few Lucide icons into inline SVG sprites. The same licences
  apply to them.
- Licence: ISC, Copyright (c) 2026 Lucide Icons and Contributors.
- Icons derived from [Feather](https://github.com/feathericons/feather) (the list is in `viewer/icons/LICENSE-lucide.txt`)
  are also under the MIT License, Copyright (c) 2013-present Cole Bemis.

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

```
The MIT License (MIT) (for the icons derived from Feather)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## JSON Canvas 1.0 specification: MIT

- Source: [jsoncanvas.org/spec/1.0](https://jsoncanvas.org/spec/1.0/), created by Obsidian, published under the MIT
  License ([github.com/obsidianmd/jsoncanvas](https://github.com/obsidianmd/jsoncanvas)).
- Use: canvas reads and writes the JSON Canvas 1.0 file format and extends it with optional keys (`docs/FORMAT.md`). No
  code from the specification's repository is included.

## Obsidian Advanced Canvas: names only

- Source: [Obsidian Advanced Canvas](https://github.com/Developer-Mike/obsidian-advanced-canvas) (release 7.1.3, GPL-3.0).
- Use: for compatibility, canvas uses the same key, `styleAttributes.shape`, and the same value names `pill`, `diamond` and
  `circle` that the plugin saves, so files open in both. None of its code is used.

## Claude Design boards

`runtime/support.js` is canvas's own code (Apache-2.0): a small stand-in, written for canvas, for the runtime that boards
exported from Claude Design (`*.dc.html`) expect. It implements the subset of that board format the viewer needs (see the
comment at its top); it is not Anthropic's runtime. Claude is a trademark of Anthropic.
