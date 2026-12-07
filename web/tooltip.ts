// Tooltips for every [data-tip]: one fixed pill on top of everything, placed from the element's box so it never
// leaves the window or gets cut by a parent's overflow. Below the element by default, above when there is no room
// below (the reply box, the sidebar's footer), moved sideways to stay inside the window, wrapped when it is long.

export type Box = { left: number; top: number; width: number; height: number };
export type Place = { left: number; top: number; above: boolean };

const GAP = 6;
const EDGE = 8;

/** Where a tip of size `tip` goes for an element at `el` in a window of `vw` × `vh` (all in CSS pixels). */
export function placeTip(el: Box, tip: { width: number; height: number }, vw: number, vh: number): Place {
  const below = el.top + el.height + GAP;
  const roomBelow = vh - EDGE - below;
  const roomAbove = el.top - GAP - EDGE;
  const above = tip.height > roomBelow && roomAbove > roomBelow;
  let top = above ? el.top - GAP - tip.height : below;
  top = Math.max(EDGE, Math.min(top, vh - EDGE - tip.height));
  // Centred on the element, then pushed back inside the window.
  let left = el.left + el.width / 2 - tip.width / 2;
  left = Math.max(EDGE, Math.min(left, vw - EDGE - tip.width));
  return { left: Math.round(left), top: Math.round(top), above };
}

const DELAY = 550;

/** Starts the tooltips for the whole page (once). */
export function startTooltips(doc: Document = document): void {
  const win = doc.defaultView;
  if (!win || (win as unknown as { __tips?: boolean }).__tips) return;
  (win as unknown as { __tips?: boolean }).__tips = true;
  const pill = doc.createElement('div');
  pill.className = 'tip-pill';
  pill.setAttribute('role', 'tooltip');
  pill.hidden = true;
  doc.body.appendChild(pill);

  let target: HTMLElement | null = null;
  let timer = 0;
  const watch = new MutationObserver(() => (target && target.isConnected && target.getAttribute('data-tip') ? show() : hide()));

  function blocked(el: HTMLElement): boolean {
    // An open dialog covers the page: only tips inside it show.
    for (const s of doc.querySelectorAll('.scrim')) if (!s.contains(el)) return true;
    return false;
  }
  function show() {
    if (!target) return;
    const text = target.getAttribute('data-tip');
    if (!text || !target.isConnected || blocked(target)) return hide(false);
    pill.textContent = text;
    pill.hidden = false;
    pill.style.left = '0px';
    pill.style.top = '0px';
    const r = target.getBoundingClientRect();
    const t = pill.getBoundingClientRect();
    const p = placeTip({ left: r.left, top: r.top, width: r.width, height: r.height }, t, win!.innerWidth, win!.innerHeight);
    pill.style.left = `${p.left}px`;
    pill.style.top = `${p.top}px`;
    pill.classList.add('on');
  }
  function hide(forget = true) {
    win!.clearTimeout(timer);
    pill.classList.remove('on');
    pill.hidden = true;
    if (forget) {
      target = null;
      watch.disconnect();
    }
  }
  doc.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType === 'touch') return;
    const el = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null;
    if (el === target) return;
    hide();
    if (!el) return;
    target = el;
    watch.observe(el, { attributes: true, attributeFilter: ['data-tip'] });
    timer = win.setTimeout(show, DELAY);
  });
  doc.addEventListener('pointerout', (e) => {
    if (!target) return;
    const to = (e as PointerEvent).relatedTarget as Node | null;
    if (to && target.contains(to)) return;
    hide();
  });
  // A click keeps a tip that changes on click ("Copied"), else it goes; keys, scrolling and leaving the window end it.
  doc.addEventListener('pointerdown', () => {
    if (!target) return;
    if (pill.hidden) return hide();
    win.setTimeout(() => { if (target && !target.isConnected) hide(); }, 120);
  }, true);
  doc.addEventListener('keydown', () => hide(), true);
  doc.addEventListener('scroll', () => hide(), true);
  win.addEventListener('blur', () => hide());
  win.addEventListener('resize', () => hide());
}
