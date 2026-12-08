// Bot helpers for the film options: an SVG Bot that wakes, works, blinks and sleeps by time (no CSS animation, so frames are exact).
window.botSvg = (id, cls = '') => BOTDATA.dirs['a-ring'][id].replace('<svg ', `<svg class="bot ${cls}" `);
window.botEl = (parent, id, size) => { const w = el(parent, 'abs'); w.innerHTML = botSvg(id); const svg = w.firstChild; css(w, { width: size + 'px', height: size + 'px' }); css(svg, { width: '100%', height: '100%' });
  return { w, svg, act: svg.querySelector('.act'), halo: svg.querySelector('.halo'), eo: svg.querySelector('.eo'), zz: svg.querySelector('.zz') }; };
// state: awake (bool), work (0..1 bounce phase or null), blink (bool), halo (0..1)
window.botState = (b, { awake, work = null, blink = false, halo = null, zz = 0 }) => {
  b.svg.classList.toggle('off', !awake);
  if (b.act) { if (work != null && work < 1) { const a = Math.sin(work * Math.PI) * (1 - work) * 2.2; b.act.style.transform = `translateY(${-8 * a}%) rotate(${-7 * a}deg) scale(${1 + 0.06 * a})`; } else b.act.style.transform = ''; }
  if (b.eo) b.eo.style.transform = blink ? 'scaleY(.12)' : '';
  if (b.halo) { if (halo != null && awake) { b.halo.style.opacity = (1 - halo) * 0.7; b.halo.style.transform = `scale(${1 + halo * 1.3})`; } else b.halo.style.opacity = 0; }
  if (b.zz) b.zz.style.transform = `translateY(${-Math.sin(zz * Math.PI * 2) * 4}%)`;
};
window.BOT = id => BOTDATA.bots.find(b => b.id === id);
