# Shoreline: design rules

The rules every board in this canvas follows. Read this before adding or editing a board. (`canvas init` writes a file like
this one for every new canvas; this one is filled in.)

## Purpose

Show what one canvas holds for a product: screens explored side by side, a flow, a motion study and the system behind them.
Shoreline itself is invented: a network of coastal sensors (wave buoys, tide gauges, weather masts) with a web dashboard
for harbour staff and a phone app for setting sensors up in the field. All data on the boards is sample data and says so.

## Reference boards

- `boards/dashboard-light.html`: the dashboard layout, the chart, the table and the alert list. New desktop screens copy it.
- `boards/pair-1-welcome.html`: the phone frame and type sizes. New phone screens copy it.
- `boards/shoreline.css`: every colour, size and component. Boards add no colours of their own.

## Proven patterns

- One stylesheet, themes by attribute: `data-theme="light"`, `"dark"` or `"auto"` (follows the system) on `<html>`. The light and
  dark dashboards are the same markup with a different attribute, so they cannot drift apart.
- A board's `<meta name="viewport" content="width=…">` equals its width in `canvas.json` (1440, 390, 1900), so it renders at
  the size it was designed for.
- Phone buttons that lead somewhere carry `data-jump="boards/<next>.html"`; `boards/flow.js` turns a click into a
  `canvas:jump` message and the canvas moves to that board.
- Charts are inline SVG with the numbers in the markup: no chart library, nothing fetched from the network.
- Icons are inline SVG `<symbol>`s copied from Lucide (ISC), used with `<use href="#…">`.
- Motion respects `prefers-reduced-motion`: the motion study stops its loops when it is set.

## Colours and typography

- Tokens in `boards/shoreline.css`, light and dark: background, surface, line, text, muted text, accent, and three status
  pairs (ok, warn, bad), each a text colour on a tinted background.
- Contrast (WCAG 2): body and muted text at least 4.5:1 on their background, status text at least 4.5:1 on its tint
  (6.4:1 to 6.8:1 in light), chart lines and icons at least 3:1 (the chart line is 5.2:1 in light, 7.0:1 in dark).
- Type: the system UI font at a 14 px base; phone screens use 15 to 16 px for body copy and 28 px titles; numbers in tables
  use tabular figures.
- Corner radius: 12 px on cards and large buttons, 8 px on buttons and navigation items, fully round on pills.
- The one fixed palette is the camera viewfinder on *Pair 2*: it stays dark in both themes, like a camera view.

## What never to do

- No external scripts or stylesheets: `canvas check` refuses them (a few font and CDN hosts are allowed; this canvas uses none).
- No colour set in a board: boards use the tokens in `shoreline.css`. No text below 4.5:1.
- No real customer names, places or data on a demo board; everything is invented and labelled as sample data.
- No animation that runs when the user asked for reduced motion.
