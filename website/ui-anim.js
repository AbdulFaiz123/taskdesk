// The illustrations play once when they scroll into view: parts settle in one after another, then a pick or a press happens.
// The hero card loops like the run next to it. Reduced motion: everything stays as drawn.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [].forEach.call(document.querySelectorAll('[data-ui]'), function (ui) {
    var kind = ui.getAttribute('data-ui'), parts = [].slice.call(ui.querySelectorAll('[data-s]')), timers = [];
    var pick = ui.querySelector('[data-pick]'), state = ui.querySelector('[data-state]'), press = ui.querySelector('[data-press]');
    var bars = [].slice.call(ui.querySelectorAll('.ui-use i'));
    function later(f, ms) { timers.push(setTimeout(f, ms)); }
    function clear() { timers.forEach(clearTimeout); timers = []; }
    function reset() {
      ui.classList.remove('fade'); parts.forEach(function (p) { p.classList.remove('on'); });
      if (pick) pick.classList.remove('picked'); if (press) press.classList.remove('pressed');
      if (state) state.textContent = 'Needs you';
      bars.forEach(function (b) { b.style.transform = 'scaleX(0)'; });
    }
    function play() {
      reset();
      parts.forEach(function (p, i) { later(function () { p.classList.add('on'); }, 250 + i * (kind === 'engines' ? 160 : 260)); });
      var t = 250 + parts.length * (kind === 'engines' ? 160 : 260) + 500;
      if (kind === 'engines') later(function () { bars.forEach(function (b) { b.style.transform = ''; }); }, 500);
      if (kind === 'ask') {
        later(function () { pick.classList.add('picked'); }, t + 500);
        later(function () { state.textContent = 'Working'; }, t + 1100);
        later(function () { ui.classList.add('fade'); later(play, 600); }, t + 4200);
      }
      if (kind === 'done') later(function () { press.classList.add('pressed'); }, t + 400);
    }
    ui.classList.add('anim');
    var inView = false;
    new IntersectionObserver(function (e, o) {
      var now = e[e.length - 1].isIntersecting;
      if (now === inView) return;
      inView = now;
      if (now) { clear(); play(); if (kind !== 'ask') o.disconnect(); }
      else if (kind === 'ask') { clear(); reset(); }
    }, { threshold: .35 }).observe(ui);
  });
})();
