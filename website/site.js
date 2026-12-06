// Shared by every page: the top bar's line once the page scrolls, and the Copy buttons.
(function () {
  var top = document.getElementById('top');
  if (top) { var on = function () { top.classList.toggle('scrolled', scrollY > 4); }; addEventListener('scroll', on, { passive: true }); on(); }
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var text = document.querySelector(b.dataset.copy).textContent;
      navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1600); },
        function () { b.textContent = /Mac/.test(navigator.platform) ? 'Press ⌘C' : 'Press Ctrl+C'; });
    });
  });
})();
