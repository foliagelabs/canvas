export const canvasJson = (title) => ({ nodes: [], edges: [] });

export const designMd = (title) => `# ${title}: design rules

The rules every board in this canvas follows. Read this before adding or editing a board.

## Purpose

TODO: what this canvas designs, for whom, and what decision it supports.

## Reference boards

TODO: the boards that set the look (path and one line each). New boards copy from these.

## Proven patterns

TODO: layouts, components and flows that worked and are reused; why.

## Colours and typography

TODO: palette (tokens, light and dark), type scale, spacing, radii.

## What never to do

TODO: what was tried and rejected, and the team's standing preferences.
`;

export const readmeMd = (title) => `# ${title}

A design canvas: boards (plain HTML or Claude Design \`.dc.html\`) listed in \`canvas.json\` with their position and size. Run \`canvas serve .\` to view it, \`canvas add . <Name>\` for a new board, \`canvas check .\` before committing, and \`canvas export . <out-dir>\` for a static site you can deploy anywhere. Rules for the boards are in DESIGN.md.
`;

export const boardHtml = (name, w, h) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=${w}">
<title>${name}</title>
<style>
  :root{--bg:#fff;--fg:#1a1e1b;--mut:#6b756e}
  @media (prefers-color-scheme:dark){:root{--bg:#141a16;--fg:#e4e8e2;--mut:#8a958d}}
  html,body{margin:0;width:${w}px;height:${h}px;background:var(--bg);color:var(--fg);font:16px/1.4 system-ui,sans-serif}
  main{padding:48px}
  h1{margin:0 0 8px;font-size:32px}
  p{color:var(--mut)}
</style></head><body>
<main><h1>${name}</h1><p>Edit boards/${name}.html.</p></main>
</body></html>
`;
