// The hero's run: each step comes in with a spinner where its tag will be, settles, and the next one starts.
// The clock counts in step with it. At the end it holds, fades out as a whole and starts over. Still for reduced motion.
(function () {
  var run = document.querySelector('[data-run]');
  if (!run || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var steps = [].slice.call(run.querySelectorAll('li')), clock = run.querySelector('[data-clock]'), dot = run.querySelector('[data-dot]');
  var MIN = [0, 1, 3, 4, 6, 9, 11], WORK = 900, GAP = 350, HOLD = 3800, FADE = 600;
  var timers = [], shown = 0, visible = true;
  function later(f, ms) { timers.push(setTimeout(f, ms)); }
  function setClock(m) { clock.textContent = m + ' min'; }
  function reset() { run.classList.remove('fade'); steps.forEach(function (s) { s.classList.remove('on', 'now'); }); dot.classList.add('live'); setClock(0); shown = 0; }
  function next() {
    if (!visible) return;
    if (shown === steps.length) { dot.classList.remove('live'); later(function () { run.classList.add('fade'); later(function () { reset(); later(next, 300); }, FADE); }, HOLD); return; }
    var s = steps[shown++]; s.classList.add('on', 'now'); setClock(MIN[shown - 1]);
    later(function () { s.classList.remove('now'); later(next, GAP); }, s.classList.contains('done-step') ? 300 : WORK);
  }
  run.classList.add('anim'); reset();
  // Start when it is on screen; stop (and rewind) when it leaves, so it never runs unseen.
  new IntersectionObserver(function (e) {
    visible = e[0].isIntersecting;
    timers.forEach(clearTimeout); timers = [];
    if (visible) { reset(); later(next, 400); }
  }).observe(run);
})();
