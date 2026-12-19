# Shoreline: a demo canvas

A sample product designed in one canvas. Shoreline is made up: a coastal sensor network with a web dashboard and a phone app.
Every number on the boards is sample data.

```sh
./bin/canvas serve examples/demo        # from the repo root; prints http://127.0.0.1:<port>/
```

What it shows, and where to look in the files:

| On the canvas | Feature | In the files |
| --- | --- | --- |
| Dashboard, light and dark | HTML boards in a group; two themes of one screen sharing one stylesheet | `boards/dashboard-*.html`, `boards/shoreline.css` |
| Screen flow, three phones | Boards at phone size (390 × 844); their buttons move the canvas to the next screen | `boards/pair-*.html`, `boards/flow.js` |
| Motion study | A click-to-play board (`"mode": "click"`): loaded only when you press Play; honours reduced motion | `boards/motion-study.html` |
| Architecture map | Text nodes with shapes and Lucide icons, swimlane groups, labelled edges, `groupLabels: "inside"`, `edgesAboveGroups` | `canvas.json` |
| Colour by: Team, Status, One reading's path | Colour views (`colorBy`), with legends, icon swaps and edge colours | `canvas.json` → `colorBy` |
| The page colours | A custom `theme` (light and dark, following the system) | `canvas.json` → `theme` |
| Jumps | Links to `#board=<id>` in text nodes; `jump` on a node (click *Web dashboard* or *Mobile app*) | `canvas.json` |
| Host page demo | A page that frames the canvas and drives it with the host API: fold lanes, switch views, focus a path, hear clicks | `host.html` |

The colours were checked against WCAG 2: board text is at least 4.5:1 on its background, the theme's text colours at
least 4.5:1 on the page and on boards, icons and edges at least 3:1. `test/demo.test.mjs` checks the theme and every colour
view with the viewer's own contrast code, and that `canvas check examples/demo` reports nothing.

Try the commands on it:

```sh
./bin/canvas check examples/demo                  # no errors, no warnings
./bin/canvas export examples/demo /tmp/shoreline  # a static site
python3 -m http.server -d /tmp/shoreline 8000     # or any static web server
```

The rules the boards follow are in [DESIGN.md](DESIGN.md). Icons: [Lucide](https://lucide.dev) (ISC); the dashboards copy a few
Lucide icons into their markup (see `THIRD_PARTY_NOTICES.md` at the repo root).
