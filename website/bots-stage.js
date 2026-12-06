// The Bots section's animation: the Bots as a board, like the app's All Bots page. Each card's status line changes,
// and work one Bot hands to another flies from card to card. The cards never change size. Plain DOM, no dependencies.
(function () {
  var stage = document.getElementById('bots-stage');
  if (!stage) return;
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  var BOTS = {
    sup: { n: 'Support', job: 'First reply within an hour', c: '#5B84B8', tools: ['whatsapp', 'zendesk', 'notion'] },
    ex: { n: 'Assistant', job: 'Inbox and calendar under control', c: '#4F9C98', tools: ['gmail', 'googlecalendar'] },
    rel: { n: 'Release', job: 'Main green, errors triaged', c: '#7D74B8', tools: ['linear', 'github', 'sentry'] },
    bk: { n: 'Bookkeeper', job: 'Books closed by the 5th', c: '#5E9B6E', tools: ['quickbooks', 'stripe'] },
    soc: { n: 'Social', job: 'Four posts a week', c: '#C77B93', tools: ['instagram', 'buffer'] },
    sal: { n: 'Sales', job: 'Every lead followed up same day', c: '#D49A55', tools: ['hubspot', 'calendly'] }
  };
  var ORDER = ['sup', 'ex', 'rel', 'bk', 'soc', 'sal'];
  var TOOL = { whatsapp: ['WhatsApp', '#25D366'], zendesk: ['Zendesk'], notion: ['Notion'], gmail: ['Gmail', '#EA4335'], googlecalendar: ['Calendar', '#4285F4'],
    linear: ['Linear', '#5E6AD2'], github: ['GitHub'], sentry: ['Sentry'], quickbooks: ['QuickBooks', '#2CA01C'], stripe: ['Stripe', '#635BFF'],
    instagram: ['Instagram', '#FF0069'], buffer: ['Buffer'], hubspot: ['HubSpot', '#FF7A59'], calendly: ['Calendly', '#006BFF'] };
  // A story: a Bot uses a tool ({b, t, s}), or hands the work to another Bot ({b, to, s}).
  var STORIES = [
    [{ b: 'ex', t: 'gmail', s: 'Found an invoice in the inbox' }, { b: 'ex', to: 'bk', s: 'Invoice for the books' }, { b: 'bk', t: 'quickbooks', s: 'Booked and matched' }],
    [{ b: 'sup', t: 'whatsapp', s: 'A customer asks about a refund' }, { b: 'sup', t: 'notion', s: 'Looked up the policy' }, { b: 'sup', t: 'whatsapp', s: 'Replied, refund on its way' }],
    [{ b: 'rel', t: 'sentry', s: 'New error on checkout' }, { b: 'rel', t: 'github', s: 'Fix merged, checks green' }, { b: 'rel', to: 'sup', s: 'Fixed, tell the customer' }, { b: 'sup', t: 'zendesk', s: 'Told the customer' }],
    [{ b: 'sal', t: 'hubspot', s: 'Call finished, deal moved' }, { b: 'sal', to: 'ex', s: 'Book a follow-up' }, { b: 'ex', t: 'googlecalendar', s: 'Follow-up booked for Tuesday' }],
    [{ b: 'soc', t: 'instagram', s: 'Answered 12 comments' }, { b: 'soc', t: 'buffer', s: 'Scheduled Thursday’s post' }],
    [{ b: 'bk', t: 'stripe', s: 'Payout reconciled' }, { b: 'bk', to: 'sal', s: 'Customer paid, upsell?' }, { b: 'sal', t: 'calendly', s: 'Sent a booking link' }]
  ];
  var IDLE = { sup: 'Watching the support inbox', ex: 'Sorting the inbox', rel: 'Watching the error feed', bk: 'Waiting for new receipts', soc: 'Next post Thursday', sal: 'Checking for new leads' };

  function logo(id, cls) { var t = TOOL[id] || []; return '<svg class="lg ' + (cls || 'sm') + '" style="color:' + (t[1] || 'var(--ink)') + '" aria-hidden="true"><use href="logos.svg#' + id + '"/></svg>'; }
  // The Bot's face: the same little robot as in the app's Bot tiles
  function face(c) {
    return '<svg viewBox="18 8 84 60" aria-hidden="true"><rect x="22" y="12" width="76" height="54" rx="17" fill="' + c + '"/>' +
      '<rect x="30" y="22" width="60" height="34" rx="11" fill="#1c1917"/><circle cx="47" cy="38" r="4.2" fill="#8FE9B1"/><circle cx="73" cy="38" r="4.2" fill="#8FE9B1"/>' +
      '<path d="M54 48q6 4 12 0" stroke="#8FE9B1" stroke-width="3" fill="none" stroke-linecap="round"/></svg>';
  }

  // One timeline for both styles: a step every BEAT ms, two stories interleaved so the stage is never empty or busy.
  var BEAT = 1500, timer = null, lanes = [{ i: 0, k: 0 }, { i: 1, k: 0 }], lane = 0, nextStory = 2, view = null, seen = false;
  function tick() {
    var L = lanes[lane]; lane = 1 - lane;
    var story = STORIES[L.i], step = story[L.k];
    view.step(step, L.k === story.length - 1);
    L.k++;
    if (L.k >= story.length) { L.k = 0; L.i = nextStory++ % STORIES.length; }
  }
  function start() { if (timer || reduced) return; tick(); timer = setInterval(tick, BEAT); }
  function stop() { clearInterval(timer); timer = null; }

  // Fly a small work item from one point to another inside the stage (screen coordinates of two elements).
  function fly(from, to, color) {
    var r = stage.getBoundingClientRect(), a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    var x1 = a.left + a.width / 2 - r.left, y1 = a.top + a.height / 2 - r.top, x2 = b.left + b.width / 2 - r.left, y2 = b.top + b.height / 2 - r.top;
    var p = document.createElement('i'); p.className = 'bs-packet'; p.style.background = color; stage.appendChild(p);
    var mx = (x1 + x2) / 2, my = Math.min(y1, y2) - 40 - Math.abs(x2 - x1) * .08;   // a gentle arc, never a straight jump
    var t0 = performance.now(), D = 900;
    (function f(now) {
      var t = Math.min(1, (now - t0) / D), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, u = 1 - e;
      var x = u * u * x1 + 2 * u * e * mx + e * e * x2, y = u * u * y1 + 2 * u * e * my + e * e * y2;
      p.style.transform = 'translate(' + (x - 6) + 'px,' + (y - 6) + 'px) scale(' + (1 - Math.abs(t - .5) * .5) + ')';
      p.style.opacity = t > .92 ? (1 - t) / .08 : 1;
      if (t < 1) requestAnimationFrame(f); else p.remove();
    })(t0);
    return D;
  }

  // ---- relay: the Bots as a board ----
  function relay() {
    stage.innerHTML = ORDER.map(function (id) {
      var b = BOTS[id];
      return '<div class="bs-card" data-bot="' + id + '"><div class="bs-face">' + face(b.c) + '</div><div class="bs-main"><div class="bs-top"><b>' + b.n + '</b><span class="r-tools">' + b.tools.map(function (t) { return logo(t); }).join('') + '</span></div>' +
        '<p class="bs-job">' + b.job + '</p><p class="bs-status"><span class="bs-dot"></span><span class="bs-tool"></span><span class="bs-text">' + IDLE[id] + '</span></p></div></div>';
    }).join('');
    var cards = {}; [].forEach.call(stage.querySelectorAll('.bs-card'), function (c) { cards[c.dataset.bot] = c; });
    var idleAt = {};
    function status(id, tool, text, busy) {
      var c = cards[id], st = c.querySelector('.bs-status');
      st.classList.add('out');
      setTimeout(function () {
        c.querySelector('.bs-tool').innerHTML = tool ? logo(tool) : '';
        c.querySelector('.bs-text').textContent = text;
        c.classList.toggle('busy', !!busy); st.classList.remove('out');
      }, 180);
      clearTimeout(idleAt[id]);
      idleAt[id] = setTimeout(function () { status(id, null, IDLE[id], false); }, 4200);
    }
    return { step: function (s) {
      if (s.to) { status(s.b, null, 'Handed over: ' + s.s, true); var d = fly(cards[s.b].querySelector('.bs-face'), cards[s.to].querySelector('.bs-face'), BOTS[s.b].c);
        setTimeout(function () { cards[s.to].classList.add('got'); setTimeout(function () { cards[s.to].classList.remove('got'); }, 700); status(s.to, null, 'From ' + BOTS[s.b].n + ': ' + s.s, true); }, d); }
      else status(s.b, s.t, s.s, true);
    } };
  }

  view = relay();
  if (reduced) return;
  new IntersectionObserver(function (e) { seen = e[0].isIntersecting; if (seen && !document.hidden) start(); else stop(); }, { threshold: .25 }).observe(stage);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else if (seen) start(); });
})();
