# The host page API

A page of your own can frame the canvas viewer in an `<iframe>` and drive it: hide, dim, fold and move nodes, switch colour
views, focus and select, and hear clicks, hovers and camera moves. Use it to build a guided tour, an interactive
architecture map, or a dashboard around a diagram. A working page: [`examples/demo/host.html`](../examples/demo/host.html)
(run `canvas serve examples/demo` and open `/host.html`).

## Same origin only

The bridge works only when the viewer is framed by a page on its own origin. The viewer listens to messages with
`e.source === window.parent && e.origin === location.origin` and posts to `window.parent` with `targetOrigin` set to its
own origin. Unframed, or under a parent on another origin, nothing is heard or posted. Your page should check the same
in return: `e.source === frame.contentWindow && e.origin === location.origin`.

`?chrome=0` (framed or not) hides the toolbar and the hint line, so the page brings its own controls; `?legend=0` hides the
colour legend too, for a page that draws its own key from `views` in `ready` or `get`.

## Messages

Page to viewer: `{ type: 'canvas:host', v: 1, op: '<op>', ...args, req? }`. With `req` (a string or a number) the viewer
answers `{ type: 'canvas:reply', v: 1, req, ok: true | false, error?, ...result }`. An unknown op, bad arguments or a `v`
other than 1 give `ok: false` with an `error`, never a throw.

Viewer to page: `{ type: 'canvas:event', v: 1, event: '<name>', ... }`.

Ids are node ids. Ops that take `ids` report unknown ones as `unknown: [...]` in the reply and apply the rest.

## Ops

| Op | Effect |
| --- | --- |
| `hide {ids}` / `show {ids}` / `setHidden {ids}` | add to, remove from, or replace the hidden set. A hidden node is not drawn, nor are its edges; it leaves search and fit-all |
| `dim {ids}` / `undim {ids}` / `setDimmed {ids}` | dimmed nodes and their edges are drawn at 25 % opacity; they stay clickable |
| `showAll {}` | clears hidden, dimmed and folds (not the selection or the colour view) |
| `colorBy {id}` | switches the colour view (`null` = "As drawn"), recorded in `?colorBy=` as the toolbar does; an unknown id is `ok: false` |
| `focus {ids, fit?: 'whole'}` | one id frames it as `#board=` does; several fit their bounding box; hidden ids are skipped. Reply has `focused` |
| `fit {}` | fits every visible node |
| `select {id}` | outlines one node (a thicker stroke on a shaped one); `null` clears. No camera move; a `select` event follows |
| `fold {group}` / `unfold {group}` | folded, a group's children are hidden and the group is drawn as a header-sized box at its top-left with its label and child count (at most 260 x 48; the group's own `foldWidth`, `foldHeight` and `foldLabelSize` replace these). An edge with one end inside attaches to the folded box; an edge with both ends inside is not drawn. Separate from the hidden set: a node the page hid stays hidden after `unfold`. Reply has `children` |
| `place {positions: {<id>: [x, y], ...}}` | moves the named nodes so their box's top-left is at that world position, **for this page load only** (`canvas.json` is not touched). Edges, folds, `focus`, `fit`, search and event `rect`s follow. A group moves only its own box, never its children. A value that is not two finite numbers makes the call `ok: false` with `invalid: [ids]` and moves nothing. Reply has `placed` |
| `unplace {}` / `unplace {ids}` | puts every placed node (or just those) back at its file position. Reply has `restored` |
| `get {}` | `{ camera: {sc, tx, ty}, rect: [x, y, w, h] (the visible world), colorBy, hidden, dimmed, selected, folded, placed: {<id>: [x, y]}, views }` |

Every op that changes the picture is one redraw, in the viewer's one paint per animation frame.

## Events

| Event | When |
| --- | --- |
| `ready {canvas, nodes, groups: [ids], colorBy: [ids], views: [{id, label, fill, legend: [{color, label}]}]}` | after every load, once laid out, and on a back/forward-cache restore (`canvas` is `location.pathname`; `color` is a CSS hex colour) |
| `click {id, kind: 'text' \| 'file' \| 'link' \| 'group', rect}` | a click that moved under 5 px on a node (a group: on its blank area; the smallest group wins). `rect` is the node's box in the iframe's CSS pixels. A `jump` node still jumps, after the event. A click inside a live board is the board's own |
| `hover {id \| null, kind?, rect?}` | when the node under the pointer changes, never per pixel |
| `view {sc, tx, ty, rect}` | once the camera has settled, 100 ms after the last pan, zoom or resize |
| `colorBy {id \| null}` | whenever the colour view changes (toolbar, op, Back or Forward) |
| `select {id \| null}` | after a `select` op |

A reload of the canvas (for example by live reload while `canvas serve` runs) resets hidden, dimmed, folded, placed and
selected nodes, and sends `ready` again: build your controls from `ready`, not once at page load.

## A minimal page

```html
<iframe id="v" src="./?chrome=0"></iframe>
<script>
const v = document.getElementById('v');
let n = 0;
const waiting = new Map();
const call = (op, args = {}) => new Promise(ok => {
  const req = ++n;
  waiting.set(req, ok);
  v.contentWindow.postMessage({ type: 'canvas:host', v: 1, op, ...args, req }, location.origin);
});
addEventListener('message', e => {
  if (e.source !== v.contentWindow || e.origin !== location.origin) return;
  const d = e.data;
  if (d.type === 'canvas:reply') { waiting.get(d.req)?.(d); waiting.delete(d.req); }
  else if (d.event === 'ready') call('colorBy', { id: d.colorBy[0] ?? null }).then(() => call('fold', { group: d.groups[0] }));
  else if (d.event === 'click') console.log('clicked', d.id, d.kind, d.rect);
});
</script>
```

To open a phase of a process in place (its sub-steps laid out in the file but hidden): `setDimmed` the others, `place` the
sub-steps, `show` them and `focus` the phase with them; to close it, `hide` them and `unplace`.
