// The home page: the typed hero, the film animations (only while on screen), the Bot crew, the film dialog,
// the dark top bar over dark sections and the user data with your Tailscale key.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Hero: real lines people get from their agents, and what they answer. Faster and faster, then the line.
  const PAIRS = [
    ['Should I continue?', 'yes'],
    ['Would you like me to proceed?', 'go ahead'],
    ['Do you want to proceed?', '1'],
    ['Want me to keep going?', 'keep going'],
    ['Shall I go ahead and fix it?', 'yes please'],
    ['Do you want me to run the tests?', 'y'],
    ['Would you like me to implement this?', 'do it'],
    ['This is a good stopping point. Continue?', 'continue'],
    ['Want me to deploy it?', 'ship it'],
    ["Let me know if you'd like me to continue.", 'just do it'],
    ['Should I continue?', 'stop asking'],
    ["It's late. Pick this up tomorrow?", "it's 2pm"]
  ];
  const hero = document.getElementById('hero');
  const hist = hero.querySelector('[data-hist]'), q = hero.querySelector('[data-q]'), a = hero.querySelector('[data-a]'), n = hero.querySelector('[data-n]');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const pace = k => Math.max(0.3, 1 - k * 0.08); // typing and pauses get shorter: impatience
  let tok = { dead: true };
  async function type(text, k, me) {
    a.textContent = '';
    for (const ch of text) { if (me.dead) return; a.textContent += ch; await sleep((24 + Math.random() * 16) * pace(k)); }
  }
  function finish() { n.textContent = PAIRS.length; hero.classList.add('end'); }
  async function play(byClick) {
    tok.dead = true; tok = { dead: false }; const me = tok;
    hero.classList.remove('end'); hist.innerHTML = ''; q.textContent = ''; a.textContent = ''; n.textContent = 0;
    if (reduce && !byClick) { finish(); return; }
    await sleep(300);
    for (let k = 0; k < PAIRS.length; k++) {
      if (me.dead) return;
      const [qq, aa] = PAIRS[k];
      q.textContent = qq; a.textContent = ''; n.textContent = k + 1;
      await sleep(300 * pace(k));
      await type(aa, k, me);
      await sleep(360 * pace(k));
      if (me.dead) return;
      const d = document.createElement('div'); d.append(qq + ' '); const b = document.createElement('b'); b.textContent = '› ' + aa; d.append(b); hist.append(d);
      while (hist.children.length > 4) hist.firstChild.remove();
      [...hist.children].forEach((c, i, all) => c.style.opacity = (0.3 + 0.7 * (i + 1) / all.length).toFixed(2));
    }
    await sleep(200);
    if (!me.dead) finish();
  }
  hero.addEventListener('click', e => { if (!hero.classList.contains('end') && !e.target.closest('a,button')) finish(); });
  hero.querySelector('[data-replay]').addEventListener('click', e => { e.stopPropagation(); play(true); });
  play();

  // The film's animations run in frames, only while they are on screen (they loop by themselves).
  const io = new IntersectionObserver(es => es.forEach(e => {
    const f = e.target;
    if (e.isIntersecting && !f.firstChild) { const i = document.createElement('iframe'); i.src = f.dataset.anim; i.title = f.dataset.title || 'Animation'; i.tabIndex = -1; f.append(i); }
    else if (!e.isIntersecting && f.firstChild) f.firstChild.remove();
  }), { rootMargin: '200px 0px' });
  document.querySelectorAll('[data-anim]').forEach(f => io.observe(f));

  // The Bot crew: the ring heads from the film.
  const crew = document.getElementById('crew');
  if (crew && window.BOTDATA) ['bookkeeper', 'release', 'inbox', 'support', 'errors', 'social', 'sales', 'assistant'].forEach(id => {
    const b = BOTDATA.bots.find(x => x.id === id); if (!b) return;
    const d = document.createElement('div'); d.className = 'mate';
    d.innerHTML = `<span class="f" aria-hidden="true">${BOTDATA.dirs['a-ring'][id].replace('<svg ', '<svg class="bot" ')}</span><b></b><span></span>`;
    d.querySelector('b').textContent = b.name; d.querySelector('span:last-child').textContent = b.job;
    crew.append(d);
  });

  // The film in a dialog.
  const film = document.getElementById('film'), vid = film.querySelector('video');
  document.querySelectorAll('[data-film]').forEach(btn => btn.addEventListener('click', e => { e.stopPropagation(); film.showModal(); vid.currentTime = 0; vid.play(); }));
  film.querySelector('[data-close]').addEventListener('click', () => film.close());
  film.addEventListener('click', e => { if (e.target === film) film.close(); });
  film.addEventListener('close', () => vid.pause());

  // The top bar turns dark over the dark sections.
  const top = document.getElementById('top'), darks = [...document.querySelectorAll('.dk')];
  const onDark = () => top.classList.toggle('ondark', darks.some(d => { const r = d.getBoundingClientRect(); return r.top <= 30 && r.bottom > 30; }));
  addEventListener('scroll', onDark, { passive: true }); onDark();

  // Your own server: the Tailscale key goes into the user data here in the page, nowhere else.
  const key = document.getElementById('tskey'), ci = document.getElementById('cloudinit');
  if (key && ci) { const base = ci.textContent; key.addEventListener('input', () => { const v = key.value.trim().replace(/[^A-Za-z0-9_-]/g, ''); ci.textContent = v ? base.replace('tskey-auth-REPLACE-ME', v) : base; }); }
})();
