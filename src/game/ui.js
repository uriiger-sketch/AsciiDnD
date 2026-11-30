// The game's interface and its hands: the HUD, the stick and buttons, keys and mouse,
// the talking box, the cards, the ledger. All of it is text.

import { GUNS, DEEDS } from './game.js';
import { clamp } from '../engine/math.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const WAYS = ['^ ahead', '/ ahead, right', '> right', '\\ behind, right', 'v behind', '/ behind, left', '< left', '\\ ahead, left'];

export class UI {
  constructor(g) {
    this.g = g;
    this.pending = null; // { type: 'say' | 'choose', ... }
    this.auto = null; // test hook: (options) => index
    this.keys = new Set();
    this.downs = new Set();
    this.last = {};
    this.tLast = performance.now();
    this.bind();
  }
  show(on) { $('game').hidden = !on; }
  live() { const g = this.g; return g.active && !g.paused; }

  // ------------------------------------------------------------------ hands
  bind() {
    const g = this.g, canvas = g.engine.gl.canvas, keys = this.keys;
    const uv = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
    const look = (dx, dy) => { g.cam.yaw -= dx * 0.0062; g.cam.pitch = clamp(g.cam.pitch + dy * 0.0042, 0.1, 1.15); g.lastLook = performance.now(); };

    // the picture: drag to look, tap to pick a target and shoot; the mouse shoots where it points
    const pts = new Map();
    let pinch = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.live()) return;
      if (this.advance()) return;
      if (g.busy) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* the finger is already gone */ }
      const mouse = e.pointerType === 'mouse';
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false, fire: mouse && e.button === 0, look: !mouse || e.button !== 0 });
      if (mouse && e.button === 0) { const [u, v] = uv(e); g.pointAt(u, v, true); g.in.fire = true; }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p || !this.live()) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > 9) p.moved = true;
      if (p.fire) { const [u, v] = uv(e); g.pointAt(u, v, false); return; }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) g.cam.dist = clamp(g.cam.dist * (pinch / d), 7, 26);
        pinch = d;
      } else if (p.look && p.moved) look(dx, dy);
    });
    const up = (e) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      pinch = 0;
      if (!p) return;
      if (p.fire) { g.in.fire = false; g.aimPt = null; return; }
      if (!p.moved && performance.now() - p.t < 380 && this.live() && !g.busy) { const [u, v] = uv(e); g.pointAt(u, v, true); }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { if (!this.live()) return; e.preventDefault(); g.cam.dist = clamp(g.cam.dist * Math.exp(e.deltaY * 0.0012), 7, 26); }, { passive: false });

    // the stick
    const zone = $('stick'), nub = $('nub'), base = $('stickBase');
    let sid = null, sx = 0, sy = 0;
    const R = 46;
    const stickMove = (e) => {
      let dx = e.clientX - sx, dy = e.clientY - sy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      nub.style.transform = `translate(${dx}px, ${dy}px)`;
      g.in.mx = dx / R; g.in.my = -dy / R;
      this.touchMove = true;
    };
    const stickEnd = (e) => {
      if (e.pointerId !== sid) return;
      sid = null; g.in.mx = 0; g.in.my = 0; this.touchMove = false;
      nub.style.transform = ''; base.classList.remove('on');
    };
    zone.addEventListener('pointerdown', (e) => {
      if (!this.live() || sid !== null) return;
      e.preventDefault();
      try { zone.setPointerCapture(e.pointerId); } catch (err) { /* the finger is already gone */ }
      sid = e.pointerId; sx = e.clientX; sy = e.clientY;
      const r = zone.getBoundingClientRect();
      base.style.left = sx - r.left + 'px'; base.style.top = sy - r.top + 'px';
      base.classList.add('on');
      stickMove(e);
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === sid) stickMove(e); });
    zone.addEventListener('pointerup', stickEnd);
    zone.addEventListener('pointercancel', stickEnd);

    // the buttons
    const press = (id, down, upFn) => {
      const b = $(id);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!this.live() || g.busy) return; this.downs.add(id); down(); });
      const off = () => { this.downs.delete(id); upFn && upFn(); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    press('bFire', () => { g.in.fire = true; }, () => { g.in.fire = false; });
    press('bRoll', () => g.roll());
    press('bLoad', () => g.reload());
    press('bSwap', () => g.swap());
    press('bHeal', () => g.heal());
    press('bDyn', () => g.throwDyn());
    press('bAct', () => g.act());
    $('gmenu').addEventListener('click', () => this.menu());
    $('dlg').addEventListener('click', (e) => { if (!e.target.closest('button')) this.advance(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // keys
    const axes = () => {
      if (this.touchMove) return;
      g.in.mx = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      g.in.my = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
    };
    addEventListener('keydown', (e) => {
      if (!g.active) return;
      const k = e.key.toLowerCase();
      if (k === 'escape' || k === 'm') { this.menu(); return; }
      if (g.paused) return;
      if (this.pending) {
        if (this.pending.type === 'choose') this.pending.keys(k);
        else if (k === ' ' || k === 'enter' || k === 'e' || k === 'f') { e.preventDefault(); this.advance(); }
        return;
      }
      if (e.repeat) { if (k === ' ') e.preventDefault(); return; }
      keys.add(k);
      axes();
      if (k === ' ') { e.preventDefault(); g.roll(); }
      else if (k === 'r') g.reload();
      else if (k === 'e' || k === 'f') g.act();
      else if (k === 'q' || k === 'tab') { e.preventDefault(); g.swap(); }
      else if (k === 'h') g.heal();
      else if (k === 'g') g.throwDyn();
      else if (k === 'j' || k === 'enter') g.in.fire = true;
    });
    addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); keys.delete(k); axes(); if (k === 'j' || k === 'enter') g.in.fire = false; });
    addEventListener('blur', () => { keys.clear(); g.in.mx = 0; g.in.my = 0; g.in.fire = false; });
  }

  // ------------------------------------------------------------------ the HUD, once a frame
  set(id, text, cls) {
    const k = text + '|' + (cls ?? '');
    if (this.last[id] === k) return;
    this.last[id] = k;
    const e = $(id);
    e.textContent = text;
    if (cls !== undefined) e.className = cls;
  }
  hud(g, ctx, ob, boss) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.tLast) / 1000);
    this.tLast = now;
    if (this.keys.has('arrowleft')) { g.cam.yaw += dt * 2; g.lastLook = now; }
    if (this.keys.has('arrowright')) { g.cam.yaw -= dt * 2; g.lastLook = now; }
    const S = g.S, p = g.p, w = GUNS[S.weapon];
    // where to
    let way = '';
    if (ob.at) {
      const dx = ob.at[0] - p.x, dz = ob.at[1] - p.z, d = Math.hypot(dx, dz), cy = g.engine.cam.yaw;
      const rel = Math.atan2(dx * Math.cos(cy) - dz * Math.sin(cy), -dx * Math.sin(cy) - dz * Math.cos(cy));
      way = d < 5 ? 'here' : `${WAYS[((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8]}   ${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'}`;
    }
    this.set('objText', ob.text);
    this.set('objWay', way);
    // you
    const hp = Math.max(0, Math.ceil(p.hp));
    this.set('hpOn', '#'.repeat(hp), p.hp <= p.max * 0.25 ? 'low' : '');
    this.set('hpOff', '-'.repeat(Math.max(0, p.max - hp)));
    this.set('hpNum', ` ${hp}/${p.max}`);
    this.set('gunName', w.name);
    if (w.melee) this.set('gunAmmo', '', '');
    else {
      const n = S.loaded[S.weapon] || 0;
      this.set('gunAmmo', p.reloadT > 0 ? 'loading' + '.'.repeat(1 + (((p.reloadAll - p.reloadT) / p.reloadAll) * 3) | 0) : 'o'.repeat(n) + '.'.repeat(w.mag - n) + '  +' + S.ammo[w.ammo], n === 0 && p.reloadT <= 0 ? 'low' : '');
    }
    this.set('purse', '$' + S.money);
    // what your hands can do
    const b = (id, text, on, hot) => { this.set(id, text, 'btn' + (on ? '' : ' off') + (hot ? ' hot' : '') + (id === 'bFire' ? ' big' : '') + (this.downs.has(id) ? ' down' : '')); };
    b('bFire', w.melee ? (S.knife ? 'CUT' : 'HIT') : 'FIRE', true, false);
    b('bRoll', p.mounted ? '' : 'ROLL', !p.mounted && p.rollCd <= 0);
    b('bLoad', 'LOAD', !w.melee && (S.loaded[S.weapon] || 0) < w.mag && S.ammo[w.ammo] > 0, !w.melee && !(S.loaded[S.weapon] > 0) && p.reloadT <= 0 && S.ammo[w.ammo] > 0);
    b('bSwap', 'SWAP', S.guns.length + (S.knife ? 1 : 0) > 0);
    b('bHeal', S.items.bandage ? 'HEAL ' + S.items.bandage : 'HEAL', S.items.bandage > 0 && p.hp < p.max, S.items.bandage > 0 && p.hp <= p.max * 0.35);
    b('bDyn', S.items.dynamite ? 'DYN ' + S.items.dynamite : 'DYN', S.items.dynamite > 0);
    const act = $('bAct');
    if ((ctx ? ctx.label : '') !== this.last.act) { this.last.act = ctx ? ctx.label : ''; act.textContent = ctx ? ctx.label : ''; act.hidden = !ctx; }
    // the one you came for
    const bb = $('boss');
    if (boss) {
      const n = 24, f = Math.max(0, Math.ceil((boss.hp / boss.max) * n));
      this.set('bossName', boss.k.name);
      this.set('bossOn', '#'.repeat(f));
      this.set('bossOff', '-'.repeat(n - f));
    }
    if (bb.hidden === !!boss) bb.hidden = !boss;
  }

  toast(html) {
    const t = el('div', 'toast');
    t.innerHTML = html;
    $('toasts').appendChild(t);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
    setTimeout(() => t.remove(), 4300);
  }

  // ------------------------------------------------------------------ talking
  _open(who) {
    $('dlg').hidden = false;
    $('hud').hidden = true;
    $('dlgWho').textContent = who || '';
  }
  closeDialogue() {
    $('dlg').hidden = true;
    $('hud').hidden = false;
    $('dlgOpts').textContent = '';
  }
  _button(a, onClick) {
    const b = el('button', 'verb' + (a.free ? ' free' : '') + (a.ok === false ? ' no' : ''), a.label);
    if (a.ok === false && a.lack) b.appendChild(el('span', 'lack', 'needs ' + a.lack));
    else if (a.note) b.appendChild(el('span', 'note', a.note));
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }
  // Show a line; resolves when the player taps on.
  say(who, text) {
    this._open(who);
    $('dlgOpts').textContent = '';
    $('dlgMore').hidden = false;
    const box = $('dlgText');
    if (this.auto) { box.textContent = text; return Promise.resolve(); }
    return new Promise((resolve) => {
      let n = 0;
      box.textContent = '';
      const step = () => {
        n = Math.min(text.length, n + 3);
        box.textContent = text.slice(0, n);
        if (n >= text.length) { clearInterval(timer); p.done = true; }
      };
      const timer = setInterval(step, 20);
      const p = (this.pending = { type: 'say', done: false, finish: () => { clearInterval(timer); box.textContent = text; p.done = true; }, resolve: () => { clearInterval(timer); this.pending = null; resolve(); } });
    });
  }
  // options: [{ label, key?, ok?, lack?, note?, free? }]; resolves with the chosen index.
  choose(who, text, options) {
    this._open(who);
    if (text !== null) $('dlgText').textContent = text;
    $('dlgMore').hidden = true;
    if (this.auto) return Promise.resolve(this.auto(options, who, text));
    return new Promise((resolve) => {
      const box = $('dlgOpts');
      box.textContent = '';
      const pick = (i) => { if (options[i].ok === false) return; this.pending = null; box.textContent = ''; resolve(i); };
      options.forEach((o, i) => box.appendChild(this._button(o, () => pick(i))));
      this.pending = { type: 'choose', keys: (k) => { const i = parseInt(k, 10) - 1; if (options[i]) pick(i); } };
    });
  }
  // tap or key to move a spoken line along
  advance() {
    const p = this.pending;
    if (!p || p.type !== 'say') return false;
    if (!p.done) p.finish(); else p.resolve();
    return true;
  }

  // ------------------------------------------------------------------ cards and the ledger
  card({ kick, title, lines, buttons }) {
    const c = $('card');
    c.textContent = '';
    if (kick) c.appendChild(el('div', 'kick', kick));
    if (title) c.appendChild(el('div', 'word', title));
    if (lines) c.appendChild(el('div', 'lines', lines));
    c.hidden = false;
    if (this.auto) { c.hidden = true; return Promise.resolve(0); }
    return new Promise((resolve) => {
      const col = el('div', 'col');
      (buttons || ['GO ON']).forEach((b, i) => {
        const btn = el('button', '', b);
        btn.addEventListener('click', () => { c.hidden = true; resolve(i); });
        col.appendChild(btn);
      });
      c.appendChild(col);
    });
  }
  menu() {
    const g = this.g, j = $('journal'), box = $('journalIn');
    if (!g.active || g.p.dead) return;
    if (!j.hidden) { j.hidden = true; g.paused = false; return; }
    g.paused = true; g.in.fire = false;
    const S = g.S, st = S.stats;
    box.textContent = '';
    const h = (t) => box.appendChild(el('h2', '', t));
    const p = (t) => box.appendChild(el('p', '', t));
    h('LEFT FOR DEAD');
    p(`${st.kills} killed. ${st.deaths} death${st.deaths === 1 ? '' : 's'}. $${S.money}.${S.armor ? ' Wearing a hide vest.' : ''}`);
    h('WHAT YOU DO, YOU BECOME');
    for (const d of DEEDS) {
      const have = S.perks[d.id], n = Math.min(d.need, S.deeds[d.count] || 0);
      const r = el('div', 'wordrow' + (have ? '' : ' no'));
      r.appendChild(el('b', '', d.name));
      r.appendChild(el('span', '', have ? d.gives : `${d.what}: ${n}/${d.need}`));
      box.appendChild(r);
    }
    h('HANDS');
    p('Touch: left thumb moves. Drag the picture to look. Tap one of them to choose your target. FIRE shoots whoever is marked [ ].');
    p('Keys: WASD move, mouse aims and fires, right-drag looks, SPACE roll, R load, Q swap, H heal, G dynamite, E act.');
    p('A red line, a ring or a lane on the ground is a promise. Be somewhere else when it is kept.');
    const row = el('div', 'rowb');
    const btn = (label, run) => { const b = el('button', '', label); b.addEventListener('click', () => run(b)); row.appendChild(b); };
    btn('RESUME', () => this.menu());
    btn(g.sfx.muted ? 'SOUND: OFF' : 'SOUND: ON', (b) => { g.sfx.muted = !g.sfx.muted; b.textContent = g.sfx.muted ? 'SOUND: OFF' : 'SOUND: ON'; });
    btn('QUIT TO TITLE', () => { j.hidden = true; g.paused = false; g.onQuit && g.onQuit(); });
    box.appendChild(row);
    j.hidden = false;
  }
}
