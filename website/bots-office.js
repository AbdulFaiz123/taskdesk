// The Bots section's little office: Bots sit at their laptops, stand up when work comes in, walk the corridors
// to the tools, hand results to each other and sit down again. Plain DOM + requestAnimationFrame, no dependencies.
(function () {
  var S = document.getElementById('office-stage');
  if (!S) return;
  var wrap = document.getElementById('office');
  var NS = 'of-';
  function LG(n, c) { return '<svg style="fill:currentColor;color:' + (c || 'inherit') + '" role="img" aria-hidden="true"><use href="logos.svg#' + n + '"/></svg>'; }
  var BOTS = {
    bk: { n: 'Bookkeeper', c: '#5E9B6E', d: '#3F6E4E', a: '$', h: 'glasses' },
    sup: { n: 'Support', c: '#5B84B8', d: '#3C5F8C', a: 'chat', h: 'headset' },
    soc: { n: 'Social', c: '#C77B93', d: '#8F4F66', a: 'heart', h: 'none' },
    sal: { n: 'Sales', c: '#D49A55', d: '#9C6A2E', a: 'chart', h: 'tie' },
    rel: { n: 'Release', c: '#7D74B8', d: '#51498A', a: 'code', h: 'phones' },
    ex: { n: 'Assistant', c: '#4F9C98', d: '#33706D', a: 'cal', h: 'ear' }
  };
  var DK = '#1c1917', GL = '#8FE9B1';
  function sym(a, x, y, col, s) {
    var m = {
      '$': '<text x="' + x + '" y="' + (y + 6 * s) + '" text-anchor="middle" font-size="' + 17 * s + '" font-weight="700" fill="' + col + '" font-family="Geist,sans-serif">$</text>',
      chat: '<path d="M' + (x - 8 * s) + ' ' + (y - 6 * s) + 'h' + 16 * s + 'a' + 3 * s + ' ' + 3 * s + ' 0 013 ' + 3 * s + 'v' + 8 * s + 'a' + 3 * s + ' ' + 3 * s + ' 0 01-3 ' + 3 * s + 'h-' + 6 * s + 'l-' + 4 * s + ' ' + 4 * s + 'v-' + 4 * s + 'h-' + 6 * s + 'a' + 3 * s + ' ' + 3 * s + ' 0 01-3-' + 3 * s + 'v-' + 8 * s + 'a' + 3 * s + ' ' + 3 * s + ' 0 013-' + 3 * s + 'z" fill="' + col + '"/>',
      heart: '<path d="M' + x + ' ' + (y + 8 * s) + 'C' + (x - 12 * s) + ' ' + y + ' ' + (x - 11 * s) + ' ' + (y - 8 * s) + ' ' + (x - 5 * s) + ' ' + (y - 7 * s) + 'c' + 3 * s + ' 0 ' + 4 * s + ' ' + 2 * s + ' ' + 5 * s + ' ' + 3 * s + 'c' + s + '-' + s + ' ' + 2 * s + '-' + 3 * s + ' ' + 5 * s + '-' + 3 * s + 'c' + 6 * s + ' -' + s + ' ' + 7 * s + ' ' + 7 * s + '-' + 5 * s + ' ' + 15 * s + 'z" fill="' + col + '"/>',
      chart: '<path d="M' + (x - 8 * s) + ' ' + (y + 7 * s) + 'V' + (y + s) + 'M' + (x - 2.5 * s) + ' ' + (y + 7 * s) + 'V' + (y - 4 * s) + 'M' + (x + 3 * s) + ' ' + (y + 7 * s) + 'V' + (y - s) + 'M' + (x + 8.5 * s) + ' ' + (y + 7 * s) + 'V' + (y - 7 * s) + '" stroke="' + col + '" stroke-width="' + 3.5 * s + '" stroke-linecap="round"/>',
      code: '<path d="M' + (x - 3 * s) + ' ' + (y - 6 * s) + 'l-' + 6 * s + ' ' + 6 * s + ' ' + 6 * s + ' ' + 6 * s + 'M' + (x + 3 * s) + ' ' + (y - 6 * s) + 'l' + 6 * s + ' ' + 6 * s + '-' + 6 * s + ' ' + 6 * s + '" stroke="' + col + '" stroke-width="' + 3 * s + '" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
      cal: '<rect x="' + (x - 9 * s) + '" y="' + (y - 8 * s) + '" width="' + 18 * s + '" height="' + 16 * s + '" rx="' + 3 * s + '" fill="' + col + '"/><rect x="' + (x - 9 * s) + '" y="' + (y - 8 * s) + '" width="' + 18 * s + '" height="' + 5 * s + '" rx="' + 2 * s + '" fill="#0003"/>'
    };
    return m[a];
  }
  function parts(b) {
    var c = b.c, d = b.d, h = b.h, acc = '';
    if (h === 'headset') acc = '<path d="M25 32Q25 6 60 6Q95 6 95 32" stroke="' + DK + '" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="18" y="28" width="9" height="18" rx="4" fill="' + DK + '"/><rect x="93" y="28" width="9" height="18" rx="4" fill="' + DK + '"/><path d="M24 44Q26 58 42 58" stroke="' + DK + '" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="43" cy="58" r="3.5" fill="' + DK + '"/>';
    if (h === 'phones') acc = '<path d="M25 32Q25 6 60 6Q95 6 95 32" stroke="' + DK + '" stroke-width="5" fill="none" stroke-linecap="round"/><rect x="17" y="26" width="11" height="22" rx="5" fill="' + d + '"/><rect x="92" y="26" width="11" height="22" rx="5" fill="' + d + '"/>';
    if (h === 'ear') acc = '<rect x="92" y="30" width="10" height="16" rx="5" fill="' + DK + '"/><path d="M98 46Q100 60 84 60" stroke="' + DK + '" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="83" cy="60" r="3" fill="' + DK + '"/>';
    var sides = (h === 'headset' || h === 'phones' || h === 'ear') ? '' : '<rect x="18" y="30" width="8" height="16" rx="4" fill="' + d + '"/><rect x="94" y="30" width="8" height="16" rx="4" fill="' + d + '"/>';
    var gl = h === 'glasses' ? '<rect x="38" y="31" width="19" height="16" rx="6" fill="none" stroke="#fff" stroke-width="2.5"/><rect x="63" y="31" width="19" height="16" rx="6" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M57 39h6" stroke="#fff" stroke-width="2.5"/>' : '';
    var face = '<rect x="24" y="14" width="72" height="50" rx="16" fill="' + c + '"/>' + sides + '<rect x="31" y="24" width="58" height="32" rx="11" fill="' + DK + '"/><circle cx="47" cy="38" r="4" fill="' + GL + '"/><circle cx="73" cy="38" r="4" fill="' + GL + '"/><path d="M54 48q6 4 12 0" stroke="' + GL + '" stroke-width="3" fill="none" stroke-linecap="round"/>' + gl + acc;
    var torso = '<rect x="26" y="66" width="68" height="46" rx="14" fill="' + c + '"/><rect x="52" y="60" width="16" height="9" rx="3" fill="' + d + '"/>';
    var tie = h === 'tie' ? '<path d="M55 68h10l3 8-8 22-8-22z" fill="' + d + '"/>' : '<path d="M48 68l12 16 12-16" stroke="#fff" stroke-width="2.5" fill="none" opacity=".85"/>';
    return { face: face, torso: torso, tie: tie };
  }
  function screen(b) {
    var c = b.c, d = b.d;
    return '<rect x="14" y="66" width="92" height="46" rx="7" fill="#2a2623"/><rect x="19" y="71" width="82" height="36" rx="3" fill="#fff"/><rect x="19" y="71" width="82" height="9" rx="3" fill="' + c + '"/><circle cx="25" cy="75.5" r="1.6" fill="#fff"/><circle cx="31" cy="75.5" r="1.6" fill="#fff"/>' + sym(b.a, 44, 95, c, .9) +
      '<rect x="62" y="86" width="30" height="3.5" rx="1.7" fill="#e3dfd8"/><rect x="62" y="94" width="22" height="3.5" rx="1.7" fill="#e3dfd8"/><rect x="62" y="102" width="26" height="3.5" rx="1.7" fill="#e3dfd8"/>' +
      '<rect x="6" y="112" width="108" height="6" rx="3" fill="#8b857e"/><circle cx="30" cy="66" r="8" fill="' + d + '"/><circle cx="90" cy="66" r="8" fill="' + d + '"/>';
  }
  var N = {
    whatsapp: { x: 210, y: 222, l: ['whatsapp', '#25D366', 'WhatsApp'] }, zendesk: { x: 380, y: 222, l: ['zendesk', null, 'Zendesk'] },
    gmail: { x: 210, y: 422, l: ['gmail', '#EA4335', 'Gmail'] }, notion: { x: 380, y: 322, l: ['notion', null, 'Notion'] }, instagram: { x: 380, y: 422, l: ['instagram', '#FF0069', 'Instagram'] },
    calendar: { x: 540, y: 222, l: ['googlecalendar', '#4285F4', 'Calendar'] }, hub: { x: 540, y: 322, l: ['taskdesk', null, 'Taskdesk'] }, quickbooks: { x: 540, y: 422, l: ['quickbooks', '#2CA01C', 'QuickBooks'] },
    linear: { x: 700, y: 222, l: ['linear', '#5E6AD2', 'Linear'] }, hubspot: { x: 700, y: 422, l: ['hubspot', '#FF7A59', 'HubSpot'] },
    github: { x: 860, y: 222, l: ['github', null, 'GitHub'] }, stripe: { x: 860, y: 422, l: ['stripe', '#635BFF', 'Stripe'] }
  };
  var D = { sup: { x: 200, y: 98 }, ex: { x: 540, y: 98 }, rel: { x: 860, y: 98 }, bk: { x: 200, y: 560 }, soc: { x: 380, y: 560 }, sal: { x: 700, y: 560 } };
  Object.keys(D).forEach(function (k) { N['d:' + k] = { x: D[k].x, y: D[k].y, desk: k }; });
  var E = [['whatsapp', 'zendesk'], ['whatsapp', 'gmail'], ['zendesk', 'notion'], ['notion', 'instagram'], ['gmail', 'instagram'], ['notion', 'hub'], ['zendesk', 'calendar'], ['calendar', 'hub'], ['hub', 'quickbooks'], ['instagram', 'quickbooks'], ['calendar', 'linear'], ['quickbooks', 'hubspot'], ['linear', 'hubspot'], ['linear', 'github'], ['github', 'stripe'], ['hubspot', 'stripe'],
    ['d:sup', 'whatsapp'], ['d:ex', 'calendar'], ['d:rel', 'github'], ['d:bk', 'gmail'], ['d:soc', 'instagram'], ['d:sal', 'hubspot']];
  var adj = {}; Object.keys(N).forEach(function (k) { adj[k] = []; });
  E.forEach(function (e) { adj[e[0]].push(e[1]); adj[e[1]].push(e[0]); });
  function dist(a, b) { return Math.hypot(N[a].x - N[b].x, N[a].y - N[b].y); }
  function route(a, b) {
    if (a === b) return [a];
    var q = {}, prev = {}, open = [a]; q[a] = 0;
    while (open.length) {
      open.sort(function (x, y) { return q[x] - q[y]; });
      var u = open.shift(); if (u === b) break;
      adj[u].forEach(function (v) { var nd = q[u] + dist(u, v); if (q[v] === undefined || nd < q[v]) { q[v] = nd; prev[v] = u; open.push(v); } });
    }
    var p = [b]; while (p[0] !== a) p.unshift(prev[p[0]]); return p;
  }
  var h = '<svg class="' + NS + 'floor" width="1000" height="600" aria-hidden="true">';
  E.forEach(function (e) { h += '<line class="' + NS + 'lane" x1="' + N[e[0]].x + '" y1="' + N[e[0]].y + '" x2="' + N[e[1]].x + '" y2="' + N[e[1]].y + '"/>'; });
  E.forEach(function (e) { h += '<line class="' + NS + 'dash" x1="' + N[e[0]].x + '" y1="' + N[e[0]].y + '" x2="' + N[e[1]].x + '" y2="' + N[e[1]].y + '"/>'; });
  h += '</svg>';
  Object.keys(N).forEach(function (k) {
    var n = N[k];
    if (n.desk) { h += '<div class="' + NS + 'desk" style="left:' + n.x + 'px;top:' + (n.y - 30) + 'px"></div><div class="' + NS + 'dn" style="left:' + n.x + 'px;top:' + (n.y + 8) + 'px">' + BOTS[n.desk].n + '</div>'; }
    else {
      var hub = k === 'hub';
      h += '<div class="' + NS + 'chip' + (hub ? ' ' + NS + 'hub' : '') + '" id="' + NS + 'c_' + k + '" title="' + n.l[2] + '" style="left:' + (n.x + 34) + 'px;top:' + (n.y + 14) + 'px">' + (hub ? '<img src="icon.png" alt="">' : LG(n.l[0], n.l[1])) + '<span class="' + NS + 'ring"></span></div>';
    }
  });
  S.innerHTML = h;
  var bots = {};
  Object.keys(BOTS).forEach(function (id, i) {
    var b = BOTS[id], p = parts(b), d = b.d, el = document.createElement('div');
    el.className = NS + 'bot';
    el.innerHTML = '<svg viewBox="0 0 120 124" aria-hidden="true"><ellipse cx="60" cy="121" rx="30" ry="3.5" fill="#0002"/>' +
      '<g class="lgL"><rect x="40" y="104" width="15" height="14" rx="5" fill="' + d + '"/></g><g class="lgR"><rect x="65" y="104" width="15" height="14" rx="5" fill="' + d + '"/></g>' +
      '<g class="bod">' + p.torso + p.tie + p.face + '<g class="scr">' + screen(b) + '</g>' +
      '<g class="arL" style="transform-origin:20px 72px"><rect x="14" y="70" width="12" height="32" rx="6" fill="' + d + '"/><circle cx="20" cy="103" r="6.5" fill="' + d + '"/></g>' +
      '<g class="arR" style="transform-origin:100px 72px"><rect x="94" y="70" width="12" height="32" rx="6" fill="' + d + '"/><circle cx="100" cy="103" r="6.5" fill="' + d + '"/></g></g></svg>' +
      '<i class="' + NS + 'pk" style="border-color:' + b.d + ';color:' + b.c + '"></i><span class="' + NS + 'say"></span>';
    S.appendChild(el);
    var q = function (s) { return el.querySelector(s); };
    bots[id] = { id: id, b: b, el: el, home: 'd:' + id, place: 'd:' + id, x: N['d:' + id].x, y: N['d:' + id].y, path: [], q: [], st: 'sit', t: 0, carry: false, phase: i * 2, say: '', flip: 1,
      r: { lgL: q('.lgL'), lgR: q('.lgR'), bod: q('.bod'), scr: q('.scr'), arL: q('.arL'), arR: q('.arR'), pk: q('.' + NS + 'pk'), say: q('.' + NS + 'say') } };
  });
  var trays = {};
  Object.keys(D).forEach(function (k) { var t = document.createElement('i'); t.className = NS + 'tray'; t.style.left = (D[k].x + 50) + 'px'; t.style.top = (D[k].y - 14) + 'px'; S.appendChild(t); trays[k] = t; });
  var ST = [
    [{ b: 'ex', f: 'gmail', t: 'd:bk', p: 'Invoice found', d: 'For you' }, { b: 'bk', f: 'd:bk', t: 'quickbooks', p: 'On it', d: 'Booked' }],
    [{ b: 'sup', f: 'whatsapp', t: 'notion', p: 'Customer asks', d: 'Looking it up' }, { b: 'sup', f: 'notion', t: 'whatsapp', p: 'Found it', d: 'Replied' }],
    [{ b: 'sal', f: 'hubspot', t: 'calendar', p: 'Call finished', d: 'Follow-up booked' }, { b: 'ex', f: 'calendar', t: 'gmail', p: 'Invite ready', d: 'Sent' }],
    [{ b: 'rel', f: 'linear', t: 'github', p: 'Bug picked up', d: 'Fix PR open' }, { b: 'rel', f: 'github', t: 'd:sup', p: 'PR merged', d: 'Tell customer' }, { b: 'sup', f: 'd:sup', t: 'whatsapp', p: 'On it', d: 'Told them' }],
    [{ b: 'soc', f: 'notion', t: 'instagram', p: 'Draft ready', d: 'Scheduled' }],
    [{ b: 'bk', f: 'stripe', t: 'quickbooks', p: 'Payment in', d: 'Booked' }],
    [{ b: 'sal', f: 'gmail', t: 'hubspot', p: 'New lead', d: 'In the CRM' }]];
  var stories = ST.map(function (steps, i) { return { steps: steps, i: 0, state: 'wait', at: 1 + i * 2.4 }; });
  var occ = {}, now = 0, SPEED = 135, BS = .72;
  var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function enq(s) { var st = s.steps[s.i]; bots[st.b].q.push({ s: s, st: st }); }
  function say(bt, t, d) { bt.say = t; bt.sayUntil = now + d; }
  function pulse(pl) { var c = document.getElementById(NS + 'c_' + pl); if (c) c.querySelector('.' + NS + 'ring').dataset.t = now; }
  function blocked(bt, nx, ny) {
    // a Bot waits behind anyone who is standing still (working at a tool, handing over), so nobody walks through them
    for (var k in bots) { var o = bots[k]; if (o === bt || o.st === 'sit') continue;
      var still = !((o.st === 'toPick' || o.st === 'toDrop' || o.st === 'toHome') && o.path.length > 0);
      var dn = Math.hypot(nx - o.x, ny - o.y); if (still && dn < 50 && dn < Math.hypot(bt.x - o.x, bt.y - o.y)) return true; }
    return false;
  }
  function walk(bt, dt) {
    if (!bt.path.length) return true;
    var tgt = N[bt.path[0]], dx = tgt.x - bt.x, dy = tgt.y - bt.y, L = Math.hypot(dx, dy), m = SPEED * dt;
    var ux = dx / (L || 1), uy = dy / (L || 1), nx = bt.x + ux * Math.min(L, m), ny = bt.y + uy * Math.min(L, m);
    if (blocked(bt, nx, ny)) { bt.tox = 0; bt.toy = 0; return false; }
    bt.tox = -uy * 15; bt.toy = ux * 15;              // keep to the right in a corridor, so two Bots pass each other
    if (bt.path.length === 1 && bt.path[0].indexOf('d:') === 0 && bt.path[0] !== 'd:' + bt.id) { bt.tox = 46; bt.toy = 0; }  // arrive beside a colleague's desk
    if (L <= m) { bt.x = tgt.x; bt.y = tgt.y; bt.place = bt.path.shift(); return bt.path.length === 0; }
    bt.x = nx; bt.y = ny; if (Math.abs(dx) > 6) bt.flip = dx > 0 ? 1 : -1; bt.phase += m / 9; return false;
  }
  function stepBot(bt, dt) {
    var pl, o;
    switch (bt.st) {
      case 'sit': if (bt.q.length && now > (bt.wake || 0)) { bt.cur = bt.q.shift(); bt.st = 'stand'; bt.t = .45; } break;
      case 'stand': bt.t -= dt; if (bt.t <= 0) { bt.path = route(bt.place, bt.cur.st.f).slice(1); bt.st = 'toPick'; } break;
      case 'idleStand': bt.t -= dt; if (bt.q.length) { bt.cur = bt.q.shift(); bt.path = route(bt.place, bt.cur.st.f).slice(1); bt.st = 'toPick'; } else if (bt.t <= 0) { bt.path = route(bt.place, bt.home).slice(1); bt.st = 'toHome'; } break;
      case 'toPick':
        if (walk(bt, dt)) {
          pl = bt.cur.st.f; if (occ[pl] && occ[pl] !== bt.id) break;
          if (pl.indexOf('d:') !== 0) occ[pl] = bt.id;
          bt.st = 'pick'; bt.t = .9; say(bt, bt.cur.st.p, .9); bt.carry = true;
          o = pl.indexOf('d:') === 0 ? pl.slice(2) : null; if (o && trays[o]) trays[o].style.display = 'none';
        } break;
      case 'pick': bt.t -= dt; if (bt.t <= 0) { occ[bt.cur.st.f] = null; bt.path = route(bt.place, bt.cur.st.t).slice(1); bt.st = 'toDrop'; } break;
      case 'toDrop':
        if (walk(bt, dt)) {
          pl = bt.cur.st.t; if (occ[pl] && occ[pl] !== bt.id) break;
          if (pl.indexOf('d:') !== 0) occ[pl] = bt.id;
          bt.st = 'drop'; bt.t = 1; say(bt, bt.cur.st.d, 1); pulse(pl);
        } break;
      case 'drop':
        bt.t -= dt;
        if (bt.t <= 0) {
          pl = bt.cur.st.t; occ[pl] = null; bt.carry = false;
          if (pl.indexOf('d:') === 0 && pl !== 'd:' + bt.id) { o = pl.slice(2); trays[o].style.display = 'block'; trays[o].style.borderColor = bt.b.d; trays[o].style.color = bt.b.c; }
          var s = bt.cur.s; s.i++; if (s.i < s.steps.length) enq(s); else { s.state = 'wait'; s.i = 0; s.at = now + 4 + rnd() * 5; }
          bt.cur = null; bt.st = 'idleStand'; bt.t = bt.q.length ? 0 : 1.4;
        } break;
      case 'toHome': if (walk(bt, dt)) { bt.st = 'sit'; bt.wake = now + .8; } break;
    }
  }
  function render(bt, ms) {
    var moving = (bt.st === 'toPick' || bt.st === 'toDrop' || bt.st === 'toHome') && bt.path.length > 0;
    var seated = bt.st === 'sit' || (bt.st === 'stand' && bt.t > .2);
    var r = bt.r, sw = moving ? Math.sin(bt.phase) : 0;
    var bob = moving ? -Math.abs(Math.sin(bt.phase)) * 2.4 : ((bt.st === 'pick' || bt.st === 'drop') ? Math.sin(ms / 230) * -.9 : 0);
    r.scr.style.display = seated ? '' : 'none';
    r.lgL.style.display = r.lgR.style.display = seated ? 'none' : '';
    r.arL.style.display = r.arR.style.display = seated ? 'none' : '';
    r.bod.style.transform = 'translateY(' + bob + 'px)';
    r.lgL.style.transform = 'translateY(' + (moving ? Math.max(0, sw) * -5 : 0) + 'px)';
    r.lgR.style.transform = 'translateY(' + (moving ? Math.max(0, -sw) * -5 : 0) + 'px)';
    var aL = bt.carry ? -58 : sw * 18, aR = bt.carry ? 58 : -sw * 18;
    r.arL.style.transform = 'rotate(' + aL + 'deg)'; r.arR.style.transform = 'rotate(' + aR + 'deg)';
    r.pk.style.display = bt.carry && !seated ? 'block' : 'none'; r.pk.style.transform = 'translateY(' + bob + 'px)';
    var sy = (bt.st === 'sit' || bt.st === 'stand') ? bt.y + 8 : bt.y, fx = seated ? 1 : bt.flip;
    var visit = (bt.st === 'pick' || bt.st === 'drop') && bt.place.indexOf('d:') === 0 && bt.place !== 'd:' + bt.id; // at a colleague's desk: stand beside it
    bt.ox = (bt.ox || 0) + ((moving ? bt.tox || 0 : (visit ? 46 : 0)) - (bt.ox || 0)) * .12; bt.oy = (bt.oy || 0) + ((moving ? bt.toy || 0 : 0) - (bt.oy || 0)) * .12;
    bt.el.style.transform = 'translate(' + (bt.x + bt.ox - 34) + 'px,' + (sy + bt.oy - 66) + 'px) scale(' + fx * BS + ',' + BS + ')';
    bt.el.style.zIndex = Math.round(sy + bt.oy);
    var talking = now < (bt.sayUntil || 0);
    if (talking) r.say.textContent = bt.say; r.say.style.opacity = talking ? 1 : 0; r.say.style.transform = 'translateX(-50%) scale(' + fx / BS + ',' + 1 / BS + ')';
  }
  var last = 0, running = false, visible = true;
  function frame(ms) {
    if (!running) return;
    var dt = Math.min(.05, (ms - last) / 1000 || 0); last = ms; now += dt;
    stories.forEach(function (s) { if (s.state === 'wait' && now >= s.at) { var b = bots[s.steps[0].b]; if (b.q.length < 2) { s.state = 'run'; s.i = 0; enq(s); } else s.at = now + 1.5; } });
    Object.keys(bots).forEach(function (k) { stepBot(bots[k], dt); render(bots[k], ms); });
    var rings = S.querySelectorAll('.' + NS + 'ring');
    for (var i = 0; i < rings.length; i++) { var rg = rings[i], t = +rg.dataset.t; if (t && now - t < 1.1) { var k = (now - t) / 1.1; rg.style.opacity = 1 - k; rg.style.transform = 'scale(' + (1 + k * .6) + ')'; } else rg.style.opacity = 0; }
    requestAnimationFrame(frame);
  }
  function start() { if (running || matchMedia('(prefers-reduced-motion: reduce)').matches) return; running = true; last = performance.now(); requestAnimationFrame(frame); }
  function stop() { running = false; }
  Object.keys(bots).forEach(function (k) { render(bots[k], 0); });
  function fit() { var s = Math.min(1, wrap.clientWidth / 1000); S.style.transform = 'scale(' + s + ')'; wrap.style.height = Math.round(600 * s) + 'px'; }
  fit(); addEventListener('resize', fit);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible && !document.hidden) start(); else stop(); }).observe(wrap); else start();
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else if (visible) start(); });
})();
