// Shoreline demo: a button with data-jump="<board file>" moves the canvas to that board. The board posts canvas:jump to the
// viewer (see "Jumping between boards" in docs/FORMAT.md). It works once the board is live: double-click it on the canvas.
// Opened full size in a tab of its own (no viewer around it), the buttons do nothing.
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-jump]');
  if (b && window.parent !== window) window.parent.postMessage({ type: 'canvas:jump', file: b.getAttribute('data-jump') }, '*');
});
