# The canvas format

A canvas is a folder of plain files. `canvas.json` says where everything sits; boards are ordinary HTML files. The viewer
(`viewer/`) reads the folder as it is, so anything that can write files can make a canvas: a person, a script, an agent.

```
my-canvas/
  canvas.json    positions and sizes of every node (JSON Canvas 1.0, plus the extras below)
  DESIGN.md      this canvas's rules: purpose, reference boards, proven patterns, colours and type, what never to do
  README.md      what the canvas is and how to view it
  boards/*.html  one HTML file per board
  icons/*.svg    optional: your own icons for text nodes
```

`canvas init` writes this layout. `canvas.json` is read and written only in `lib/canvasfile.mjs` (and read by
`viewer/viewer.js`), so the format changes in one place. `canvas check` validates everything on this page; what it reports
is listed at the end.

## JSON Canvas 1.0, and what canvas adds

canvas reads [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) as specified: `nodes` (`file`, `text`, `link`, `group`)
and `edges`. Files written by other JSON Canvas tools open as they are. canvas adds optional keys beside the spec's; a tool
that does not know them ignores them.

| Key | Where | What |
| --- | --- | --- |
| `title` | file node | the board's name: shown on the canvas, used by search and jumps |
| `mode` | file node | `"live"` (default: loads when you come near) or `"click"` (loads only when Play is pressed; for heavy animation) |
| `poster` | file node | an image (path relative to the canvas) shown while the board is not loaded |
| `jump` | file or text node | a click moves the canvas to another node (see Jumps) |
| `styleAttributes.shape` | text node | the outline: `rectangle`, `rounded`, `pill`, `diamond`, `circle`, `hexagon` |
| `icon`, `styleAttributes.iconPosition` | text node | a Lucide icon or your own `.svg`, and where it sits |
| `foldWidth`, `foldHeight`, `foldLabelSize` | group node | the size of the group when a host page folds it |
| `start` | top level | the node the canvas opens on |
| `groupLabels`, `edgesAboveGroups` | top level | swimlane layout |
| `colorBy` | top level | colour views: several colourings of one layout |
| `theme` | top level | the viewer's own colours |

## Boards (file nodes)

```json
{ "id": "login", "type": "file", "file": "boards/login.html", "x": 0, "y": 0, "width": 390, "height": 844, "title": "Login" }
```

- A board is drawn as a live `<iframe>` of its file, at its `width` x `height` in CSS pixels. Give the page a matching
  `<meta name="viewport" content="width=390">` so it renders at the size it was designed for.
- Boards load when they come near the view and at a zoom where they can be read. At most 24 are live at once; the rest show
  their title (or their `poster`).
- `"mode": "click"` never loads until Play is pressed; only one click-mode board runs at a time.
- Double-click a board to use it (Esc leaves). Its title opens it full size in a new tab.
- Boards run in `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"` iframes (no same-origin, no top
  navigation): scripts work and a `target="_blank"` link opens a normal tab, but a board cannot touch the viewer and has no
  localStorage or cookies.
- External scripts and stylesheets are refused by `canvas check`, apart from a short allow list of font and CDN hosts
  (`fonts.googleapis.com`, `fonts.gstatic.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdnjs.cloudflare.com`).

## Diagrams: text, link and group nodes, and edges

The viewer draws text and link nodes itself (no iframe), so a canvas can be a diagram with hundreds of nodes.

- **Text nodes** (`"type": "text"`) hold markdown. It is escaped first; links may be `http(s)`, `mailto`, `#...` or
  relative (`javascript:` and `data:` are dropped).
- **Link nodes** (`"type": "link"`) are a card with the URL and an Open link.
- **Groups** (`"type": "group"`) are labelled frames. A group's children are the nodes whose box lies inside its box.
- **Colours**: any node or edge may have `"color"`: `"1"` to `"6"` (the spec's red, orange, yellow, green, cyan and purple)
  or a hex colour.
- **Edges**: `fromNode`, `toNode`, optional `fromSide` / `toSide` (`top`, `right`, `bottom`, `left`), `fromEnd` (default
  `none`) and `toEnd` (default `arrow`), `color` and `label`. They are curves leaving each side, and keep their width while
  you zoom. With no side given, the facing sides along the axis where the nodes are further apart are used.

### Shapes and icons (text nodes)

`"styleAttributes": { "shape": "..." }` picks the outline: `rectangle` (default, a plain card), `rounded`, `pill`, `diamond`
(a flowchart decision; the text sits in its inscribed rectangle), `circle` (an ellipse when the box is not square) or
`hexagon` (pointed left and right). The outline is drawn in the node's colour; edges meet it at the middle of a side of the
box. The key and the names `pill`, `diamond` and `circle` are the ones the Obsidian Advanced Canvas plugin saves, so these
files open there; `rectangle`, `rounded` and `hexagon` are canvas's own (Obsidian shows them as its default card).

`"icon"` adds a mark: a [Lucide](https://lucide.dev) icon name (`"circle-check"`, stroked in the node's colour; the icon set
is fetched only by a canvas that uses one) or a relative path ending `.svg` (`"icons/mark.svg"`, shown as an image with its
own colours, never inlined; absolute paths, `//host`, `..` and other schemes are refused).
`"styleAttributes": { "iconPosition": "above" | "below" | "left" | "right" | "inline" }` moves it; by default it sits left of
the first line on a card and above the text in a shape. `inline` puts it at the start of the first line, as big as its text.

### Swimlanes

- `"edgesAboveGroups": true` draws groups in their own layer under the edges (groups, edges, nodes), so a line crossing a
  lane shows over its fill.
- `"groupLabels": "inside"` puts each group's label at its top left, inside the frame, instead of above it (`"above"` is the
  default).

## Jumps

- A link `[Goals](#board=boards/goals.html)` in a text node moves the canvas to that board. `#board=` takes a board file or
  title, or any node's id or first line.
- `"jump": "<board file, title or node id>"` on a text node makes the whole node a jump. On a board it jumps on one click
  while the board is not live (it waits out the double-click, so a double-click still makes the board live).
- A board moves the canvas by posting to its parent:

  ```js
  parent.postMessage({ type: 'canvas:jump', file: 'boards/goals.html' }, '*');  // or { type: 'canvas:jump', title: 'Goals' }
  ```

  `file` is the path as `canvas.json` lists it (a leading `./` is fine); `title` matches a board title exactly. The viewer
  acts only on messages from its own board iframes. A board takes clicks once it is live (double-click it).
- A board is shown whole and centred, unless that would need less than half the zoom of filling the window's width: then (a
  board much taller than the window) it fills the width, at most 100 %, top first. `fit: 'whole'` in the message (or
  `&fit=whole` after `#board=`) shows all of it.
- **Another canvas**: `[Card 12](../cards/#board=card-12)` in a text node, `"jump": "../cards/#board=card-12"`, or
  `{ type: 'canvas:jump', canvas: '../cards/', id: 'card-12' }` from a board opens that canvas in the same tab and lands on
  the node; Back returns to the view you left. The path is relative to the viewer page, so canvases served side by side (for
  example subfolders of one folder) can link to each other. Only the same origin is allowed: a scheme, `//host` or another
  origin is refused.
- `"start": "<node id, board file or title>"` (top level) is where the canvas opens when nothing else says; without it, the
  canvas opens fitted.

## Colour views (`colorBy`)

Several colourings of one layout: by team, by status, by the path of one request. The toolbar shows a "Colour by" select
with "As drawn" (the canvas's own colours) and each view, and a legend.

```json
"colorBy": [
  { "id": "status", "label": "Status", "fill": 0.18,
    "legend": [{ "color": "4", "label": "Live" }, { "color": "#b45309", "label": "Beta" }],
    "nodes": { "api": { "color": "4", "icon": "circle-check" }, "rules": { "color": "#b45309", "icon": "flag" } },
    "edges": { "e-breach": { "color": "#b45309" } } }
]
```

- Everything but `id` is optional; `label` defaults to the id. Colours and icons are written as on nodes.
- In a view, a node or edge it does not name is drawn neutral, so the view shows only what it names. A node keeps its own
  icon unless the view names one.
- `fill` (0 to 1, default 0.1) is how much of the colour tints a coloured node's background. The viewer keeps text readable
  at any fill: where the theme's text, link or code colour would fall under 4.5:1 (WCAG 2), it switches to black or white,
  and draws an icon under 3:1 in the text colour, in light and dark.
- Switching never moves the camera. `?colorBy=<id>` opens a view; Back and Forward restore each entry's colouring.

## Viewer colours (`theme`)

```json
"theme": {
  "scheme": "auto",
  "light": { "bg": "#F4F6F9", "fg": "#0F172A", "acc": "#2563EB" },
  "dark":  { "bg": "#0B1020", "fg": "#E2E8F0", "acc": "#60A5FA" }
}
```

- Sets the viewer's colours (page, toolbar, panels, dots, cards, edges), not the boards' own.
- `scheme`: `"auto"` (default) follows the system; `"dark"` or `"light"` forces that set.
- `dark` and `light` map variable names to colours. Names: `bg dot fg mut panel panel-s line ctl ctl-h board ph acc edge`.
  A name left out keeps the default.
- Colours: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `hsl()`, `hsla()`; nothing else.
- A small script in the `<head>` of `viewer/index.html` applies the theme before the first paint, so the default colours
  never flash.

## Addresses

| Address | Opens |
| --- | --- |
| `#board=<file, title or id>` (`&fit=whole`) | on that node, on load and on every hash change |
| `?b=<board file>` | on that board, shown whole |
| `?view=x,y,w,h` | on that world rectangle |
| `?fit` | fitted to everything |
| `?colorBy=<id>` | in that colour view |
| `?chrome=0` | without the toolbar and hint line (for a page that frames the viewer) |
| `?legend=0` | without the colour legend |

The view you leave is kept in the history entry and in localStorage, so Back, Forward and reload land where you were.

## Claude Design boards

Boards exported from Claude Design (`*.dc.html`) render through `runtime/support.js`, which `canvas serve` provides at
`/support.js` and at any `<dir>/support.js` without its own file, and which `canvas export` copies beside them.
`canvas import-dc <dir> <export canvas.json>` converts the export's layout (positions and sizes are kept).

## What `canvas check` reports

Errors (exit code 1): a `canvas.json` that cannot be read, a board file that is missing, an external script or stylesheet
outside the allow list, a duplicate board title, a position or size that is not a number, a `mode` other than `live` or
`click`, an edge to a node that does not exist, and a `theme` with unknown keys or values that are not colours.

Warnings: overlapping boards; an HTML file in `boards/` that `canvas.json` does not list; a node without an id or with a
repeated one; an unknown node type, colour, shape or `iconPosition`, or an `iconPosition` without an icon; an icon that is
not a Lucide name, or a path that is unsafe or missing; a fold size on a node that is not a group, or one that is not a
positive number; an edge side, end or colour that is not valid; a `start` that names no node; a jump to another origin, to a
folder without `canvas.json` or to a node that canvas does not hold; a `groupLabels` or `edgesAboveGroups` value that is not
valid; a colour view with a bad or repeated id, a bad `fill`, a node or edge id the canvas lacks, or a bad colour, icon or
legend entry; and a binary file over 1 MB (store large files outside git).
