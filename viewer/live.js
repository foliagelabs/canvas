// Live reload for `canvas serve` (lib/server.mjs adds this script to the viewer page; a static export never has it).
// "reload": a canvas.json changed, so the page reloads (the viewer keeps its view in the history entry and in localStorage).
// "change": another file changed, so every board that is loaded reloads (setting an iframe's src again navigates it).
(function () {
  if (typeof EventSource !== 'function') return;
  var feed = new EventSource('/__canvas/live');
  feed.addEventListener('reload', function () { location.reload(); });
  feed.addEventListener('change', function () {
    var frames = document.querySelectorAll('#world iframe');
    for (var i = 0; i < frames.length; i++) frames[i].src = frames[i].getAttribute('src');
  });
})();
