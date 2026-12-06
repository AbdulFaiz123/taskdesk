// Injected into the page under test. Draws captions, highlight rings, a cursor and key hints.
(() => {
  if (window.__uiw) return;
  const root = document.createElement('div');
  root.id = '__uiw_root';
  root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif';
  const style = document.createElement('style');
  style.textContent = `
    #__uiw_root .uiw-ring{position:fixed;border:3px solid #ef4444;border-radius:10px;box-shadow:0 0 0 4px rgba(239,68,68,.25),0 0 0 9999px rgba(0,0,0,.28);transition:all .35s ease;animation:uiwPulse 1.4s ease-in-out infinite}
    #__uiw_root .uiw-ring.multi{box-shadow:0 0 0 4px rgba(239,68,68,.25)}
    #__uiw_root .uiw-label{position:fixed;background:#ef4444;color:#fff;font-size:15px;font-weight:600;padding:6px 10px;border-radius:8px;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.25)}
    #__uiw_root .uiw-cap{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);max-width:80%;background:rgba(17,17,19,.92);color:#fff;font-size:20px;line-height:1.4;padding:14px 22px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.3);display:flex;gap:14px;align-items:center;transition:opacity .25s}
    #__uiw_root .uiw-cap .n{flex:none;background:#fff;color:#111;font-weight:700;font-size:14px;border-radius:999px;padding:3px 10px}
    #__uiw_root .uiw-note{position:fixed;top:24px;right:24px;max-width:380px;background:#fffbeb;color:#111;border:2px solid #f59e0b;font-size:16px;line-height:1.45;padding:12px 16px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.2)}
    #__uiw_root .uiw-cursor{position:fixed;width:26px;height:26px;left:-40px;top:-40px;transition:left .6s cubic-bezier(.4,0,.2,1),top .6s cubic-bezier(.4,0,.2,1)}
    #__uiw_root .uiw-click{position:fixed;width:16px;height:16px;border-radius:50%;border:3px solid #ef4444;animation:uiwClick .5s ease-out forwards}
    #__uiw_root .uiw-key{position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);background:rgba(17,17,19,.9);color:#fff;font-size:34px;font-weight:600;padding:14px 26px;border-radius:14px;animation:uiwFade 1.1s ease forwards}
    @keyframes uiwPulse{0%,100%{outline:0 solid rgba(239,68,68,.0)}50%{outline:6px solid rgba(239,68,68,.18)}}
    @keyframes uiwClick{from{transform:translate(-50%,-50%) scale(1);opacity:1}to{transform:translate(-50%,-50%) scale(3.2);opacity:0}}
    @keyframes uiwFade{0%{opacity:0}15%{opacity:1}75%{opacity:1}100%{opacity:0}}`;
  root.appendChild(style);
  const cursor = document.createElement('div');
  cursor.className = 'uiw-cursor';
  cursor.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l16 9-7 1.6L9.6 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  root.appendChild(cursor);
  (document.body || document.documentElement).appendChild(root);

  let rings = [];
  let raf = 0;
  let cap = null;
  let note = null;
  let cursorPos = { x: -40, y: -40 };

  function track() {
    for (const r of rings) {
      const b = r.el.getBoundingClientRect();
      const pad = 6;
      Object.assign(r.ring.style, { left: b.left - pad + 'px', top: b.top - pad + 'px', width: b.width + pad * 2 + 'px', height: b.height + pad * 2 + 'px' });
      if (r.label) {
        const lw = r.label.offsetWidth;
        let left = Math.min(Math.max(8, b.left - pad), window.innerWidth - lw - 8);
        let top = b.top - pad - 40;
        if (top < 8) top = b.bottom + pad + 8;
        Object.assign(r.label.style, { left: left + 'px', top: top + 'px' });
      }
    }
    raf = requestAnimationFrame(track);
  }

  window.__uiw = {
    caption(text, n, total) {
      if (!cap) {
        cap = document.createElement('div');
        cap.className = 'uiw-cap';
        root.appendChild(cap);
      }
      if (!text) { cap.style.opacity = '0'; return; }
      cap.style.opacity = '1';
      cap.innerHTML = '';
      if (n && total) {
        const s = document.createElement('span');
        s.className = 'n';
        s.textContent = `${n}/${total}`;
        cap.appendChild(s);
      }
      const t = document.createElement('span');
      t.textContent = text;
      cap.appendChild(t);
    },
    note(text) {
      if (!note) {
        note = document.createElement('div');
        note.className = 'uiw-note';
        root.appendChild(note);
      }
      note.textContent = text;
      note.style.display = 'block';
    },
    clearNote() { if (note) note.style.display = 'none'; },
    highlight(els, label) {
      this.clearHighlight();
      els.forEach((el, i) => {
        const ring = document.createElement('div');
        ring.className = 'uiw-ring' + (els.length > 1 ? ' multi' : '');
        root.insertBefore(ring, cursor);
        let lab = null;
        if (label && i === 0) {
          lab = document.createElement('div');
          lab.className = 'uiw-label';
          lab.textContent = label;
          root.appendChild(lab);
        }
        rings.push({ el, ring, label: lab });
      });
      cancelAnimationFrame(raf);
      track();
    },
    clearHighlight() {
      cancelAnimationFrame(raf);
      for (const r of rings) { r.ring.remove(); r.label && r.label.remove(); }
      rings = [];
    },
    moveCursor(x, y) {
      if (cursorPos.x < 0) {
        // First move: appear near the target, then glide in.
        cursor.style.transition = 'none';
        cursor.style.left = x + 120 + 'px';
        cursor.style.top = y + 80 + 'px';
        void cursor.offsetWidth;
        cursor.style.transition = '';
      }
      cursorPos = { x, y };
      cursor.style.left = x - 4 + 'px';
      cursor.style.top = y - 2 + 'px';
    },
    clickPulse() {
      const c = document.createElement('div');
      c.className = 'uiw-click';
      c.style.left = cursorPos.x + 'px';
      c.style.top = cursorPos.y + 'px';
      root.appendChild(c);
      setTimeout(() => c.remove(), 600);
    },
    badge(text) {
      let b = document.getElementById('__uiw_badge');
      if (!b) {
        b = document.createElement('div');
        b.id = '__uiw_badge';
        b.style.cssText = 'position:fixed;left:16px;bottom:16px;padding:6px 14px;border-radius:999px;font-size:16px;font-weight:700;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25)';
        root.appendChild(b);
      }
      b.textContent = text;
      b.style.background = /after|new|nach/i.test(text) ? '#16a34a' : '#111113';
    },
    key(k) {
      const d = document.createElement('div');
      d.className = 'uiw-key';
      d.textContent = k.replace('Meta', '⌘').replace('Control', 'Ctrl').replace('Shift', '⇧').replace('Enter', '↵ Enter').replace(/\+/g, ' ');
      root.appendChild(d);
      setTimeout(() => d.remove(), 1200);
    },
  };
})();
