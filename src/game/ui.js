// The game's interface and its hands: the HUD, the stick and buttons, keys and mouse,
// the talking box, the cards, the ledger. All of it is text.

import { GUNS, DEEDS } from './game.js';
import { TUNE } from './combat.js';
import { clamp } from '../engine/math.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
// The hotbar: what each numbered slot holds, and how each thing is drawn in it.
export const SLOTS = ['blade', 'side', 'shotgun', 'rifle', 'bandage', 'dynamite'];
const SLOT_ID = ['s1', 's2', 's3', 's4', 'bHeal', 'bDyn'];
const ICON = {
  fists: ' nnnn \n(____)',
  knife: '    __,\n=|==__/',
  rusty: '  ____,\n /(o)-\'\n/_/',
  colt: '  ____,\n /(o)-\'\n/_/',
  shotgun: ' ,====-\n/_/',
  rifle: '  _[-----\n\\_/\'',
  bandage: '[=+=]',
  dynamite: "  '*\n[!!!]",
  none: '.',
};
const WAYS = ['^ ahead', '/ ahead, right', '> right', '\\ behind, right', 'v behind', '/ behind, left', '< left', '\\ ahead, left'];
// what each on-screen button is called on a keyboard and on a gamepad: [keys, pad]
const CAPS = { bFire: ['CLICK', 'RT'], bRoll: ['SPACE', 'A'], bLoad: ['R', 'X'], bSwap: ['Q', 'Y'], bAct: ['E', 'B'], objGo: ['T', 'SELECT'] };
const MORE = { touch: 'tap >', keys: 'SPACE >', pad: 'A >' };
const NAVKEY = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
const RUMBLE_KEY = 'sundown.rumble';
const HANDS = {
  touch: [
    'The left thumb moves you; pushing it sideways also turns the view, so you steer as you go. Or tap the ground and you walk there, round any building in the way. Drag the picture to look, pinch to come closer.',
    'Tap one of them to mark your target. FIRE shoots whoever is marked [ ]. Tap a slot in the bar to take up a weapon or use a thing.',
    'Tap [ GO ] on the objective to be taken to it. On a long road Dot is whistled up and you ride.',
  ],
  keys: [
    'WASD or the arrows move and steer. The mouse fires where it points; right-drag looks, the wheel comes closer, and a right-click on the ground walks you there.',
    'SPACE roll, R load, Q swap, TAB mark the next one (SHIFT+TAB the one before), H heal, G dynamite, 1-6 take up a weapon or use a thing, E act, V bring the view round behind you.',
    'T takes you to the objective. On a long road Dot is whistled up and you ride. ESC or M opens this ledger. A gamepad works too: press anything on it.',
  ],
  pad: [
    'Left stick moves and steers, right stick looks; press it in to bring the view round behind you. RT fires at whoever is marked [ ]. RB and LB mark the next one round.',
    'A roll, B act, X load, Y swap, LT dynamite. D-pad: up heal, down dynamite, left and right change weapon.',
    'SELECT takes you to the objective. On a long road Dot is whistled up and you ride. START opens this ledger.',
  ],
};

export class UI {
  static SLOTS = SLOTS;
  constructor(g) {
    this.g = g;
    this.pending = null; // { type: 'say' | 'choose', ... }
    this.auto = null; // test hook: (options) => index
    this.keys = new Set();
    this.downs = new Set();
    this.last = {};
    this.tLast = performance.now();
    this.edges = [];
    this.panT = 0; // when the card, ledger or title now showing came up
    this.dev = null; // whose hands: 'touch' | 'keys' | 'pad'
    this.padRumble = null; // set by the gamepad, when it has one that can shake
    try { this.noRumble = localStorage.getItem(RUMBLE_KEY) === 'off'; } catch (e) { this.noRumble = false; }
    this.setDevice(matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys');
    this.bind();
  }
  show(on) { $('game').hidden = !on; document.body.classList.toggle('playing', on); }
  live() { const g = this.g; return g.active && !g.paused; }

  // ------------------------------------------------------------------ whose hands
  // The screen names its buttons for whatever you last touched: a thumb, a key or a gamepad.
  setDevice(d) {
    if (this.dev === d) return;
    this.dev = d;
    document.body.dataset.dev = d;
    $('dlgMore').textContent = MORE[d];
    for (const id in CAPS) { const e = $(id), k = d === 'touch' ? '' : CAPS[id][d === 'pad' ? 1 : 0]; if (k) e.dataset.k = k; else delete e.dataset.k; }
    if (d === 'touch') this.navClear();
  }
  // a wound, a shot, a fuse: felt in the hand where the hand can feel it
  rumble(k, ms) {
    if (this.noRumble || this.auto) return;
    k = clamp(k, 0, 1);
    try {
      if (this.dev === 'pad') { if (this.padRumble) this.padRumble(k, ms); }
      else if (this.dev === 'touch' && k >= 0.45 && navigator.vibrate) navigator.vibrate(Math.round(ms * 0.3));
    } catch (e) { /* no motor */ }
  }

  // ------------------------------------------------------------------ walking a card, the ledger or the title by key or pad
  // the list of buttons now on offer, if any
  panel() {
    if (!$('inspect').hidden) return null;
    for (const id of ['card', 'journal', 'title']) if (!$(id).hidden) return id === 'journal' ? $('journalIn') : $(id);
    if (this.pending && this.pending.type === 'choose' && !$('dlg').hidden) return $('dlgOpts');
    return null;
  }
  navList(pan) { return [...pan.querySelectorAll('button')].filter((b) => !b.hidden && b.offsetParent !== null); }
  navClear() { for (const o of document.querySelectorAll('.nav')) o.classList.remove('nav'); }
  navTo(b, quiet) {
    this.navClear();
    b.classList.add('nav');
    try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); }
    if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
    if (!quiet) this.g.sfx('click');
  }
  navMove(d, pan = this.panel()) {
    if (!pan) return false;
    const list = this.navList(pan);
    if (!list.length) return false;
    let i = list.findIndex((b) => b.classList.contains('nav') || b === document.activeElement);
    i = i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length;
    this.navTo(list[i]);
    return true;
  }
  // press the one chosen; with nothing chosen yet, a lone button is pressed and a list only lights its first
  navPick(pan = this.panel()) {
    if (!pan || performance.now() - this.panT < 420) return false;
    const list = this.navList(pan), cur = list.find((b) => b.classList.contains('nav') || b === document.activeElement);
    if (cur) cur.click();
    else if (list.length === 1) list[0].click();
    else if (list.length) this.navTo(list[0]);
    return true;
  }
  // light the button most likely wanted, for hands that are not on the glass
  navHome(pan = this.panel(), pick) {
    this.panT = performance.now();
    if (!pan || this.dev === 'touch') return;
    const list = this.navList(pan), b = (pick && list.find(pick)) || list[0];
    if (b) this.navTo(b, true);
  }
  // step back out of whatever is open; false if there was nothing to leave
  back() {
    const g = this.g, pan = this.panel();
    if (g.inspector && g.inspector.open) { g.inspector.close(); return true; }
    if (pan && pan.id === 'journalIn') { this.menu(); return true; }
    if (this.pending && this.pending.type === 'choose') return this.pending.back();
    return false;
  }

  // ------------------------------------------------------------------ hands
  bind() {
    const g = this.g, canvas = g.engine.gl.canvas, keys = this.keys;
    const uv = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
    const look = (dx, dy) => { g.cam.yaw -= dx * 0.0062; g.cam.pitch = clamp(g.cam.pitch + dy * 0.0042, 0.1, 1.15); g.lastLook = performance.now(); };

    // the stick: wherever the left thumb lands in the lower left of the picture. Past the rim the
    // base follows the thumb, so reversing is always one short pull away; close to straight counts
    // as straight.
    const zone = $('stick'), nub = $('nub'), base = $('stickBase');
    let sid = null, sx = 0, sy = 0, sT = 0, sMoved = false, sX0 = 0, sY0 = 0;
    const R = 50, DEAD = 0.18;
    const place = () => { const r = zone.getBoundingClientRect(); base.style.left = sx - r.left + 'px'; base.style.top = sy - r.top + 'px'; };
    const stickMove = (e) => {
      let dx = e.clientX - sx, dy = e.clientY - sy, l = Math.hypot(dx, dy);
      if (Math.hypot(e.clientX - sX0, e.clientY - sY0) > 10) sMoved = true;
      if (l > R) { sx += dx * (1 - R / l); sy += dy * (1 - R / l); dx *= R / l; dy *= R / l; l = R; place(); }
      nub.style.transform = `translate(${dx}px, ${dy}px)`;
      const m = l / R;
      if (m < DEAD) { g.in.mx = 0; g.in.my = 0; }
      else {
        let a = Math.atan2(-dy, dx);
        const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
        if (Math.abs(a - q) < 0.26) a = q;
        const k = Math.min(1, (m - DEAD) / 0.6);
        g.in.mx = Math.abs(Math.cos(a)) < 1e-6 ? 0 : Math.cos(a) * k; g.in.my = Math.abs(Math.sin(a)) < 1e-6 ? 0 : Math.sin(a) * k;
      }
      this.touchMove = true;
    };
    const stickEnd = (e) => {
      sid = null; g.in.mx = 0; g.in.my = 0; this.touchMove = false;
      nub.style.transform = ''; base.classList.remove('on');
      // a quick touch that never became a push is a tap on the picture under it
      if (e.type === 'pointerup' && !sMoved && performance.now() - sT < 320 && this.live() && !g.busy) { const [u, v] = uv(e); g.pointAt(u, v, true, true); }
    };
    // a finger (never a mouse) that lands in the lower left of the picture is the stick
    const stickStart = (e) => {
      if (e.pointerType === 'mouse' || sid !== null || e.clientX > innerWidth * 0.5 || e.clientY < innerHeight * 0.34) return false;
      sid = e.pointerId; sx = sX0 = e.clientX; sy = sY0 = e.clientY; sT = performance.now(); sMoved = false;
      place();
      base.classList.add('on');
      stickMove(e);
      return true;
    };
    // the picture: drag to look; tap an enemy to mark and shoot them, tap the ground to walk there;
    // the mouse shoots where it points
    const pts = new Map();
    let pinch = 0;
    document.addEventListener('pointerdown', (e) => { this.setDevice(e.pointerType === 'mouse' ? 'keys' : 'touch'); this.navClear(); }, true);
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.live()) return;
      if (this.advance()) return;
      if (g.busy) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* the finger is already gone */ }
      if (stickStart(e)) return;
      const mouse = e.pointerType === 'mouse';
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false, fire: mouse && e.button === 0, look: !mouse || e.button !== 0 });
      if (mouse && e.button === 0) { const [u, v] = uv(e); g.pointAt(u, v, true); g.in.fire = true; }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === sid) { if (this.live()) stickMove(e); return; }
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
      if (e.pointerId === sid) { stickEnd(e); return; }
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      pinch = 0;
      if (!p) return;
      if (p.fire) { g.in.fire = false; g.aimPt = null; return; }
      if (!p.moved && performance.now() - p.t < 380 && this.live() && !g.busy) { const [u, v] = uv(e); g.pointAt(u, v, true, true); }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { if (!this.live()) return; e.preventDefault(); g.cam.dist = clamp(g.cam.dist * Math.exp(e.deltaY * 0.0012), 7, 26); }, { passive: false });

    // nothing on this page should scroll, bounce or zoom under a thumb (lists and sliders excepted)
    document.addEventListener('touchmove', (e) => { if (!(e.target.closest && e.target.closest('#journal, #shots, #weathers, input'))) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());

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
    // the hotbar: a tap on a weapon takes it up, a tap on a thing uses it
    for (const id of SLOT_ID) {
      const b = $(id);
      b.textContent = '';
      b.append(el('b'), el('pre'), el('i'));
    }
    press('s1', () => g.slot(0)); press('s2', () => g.slot(1)); press('s3', () => g.slot(2)); press('s4', () => g.slot(3));
    press('bHeal', () => g.heal());
    press('bDyn', () => g.throwDyn());
    press('bAct', () => g.act());
    $('gmenu').addEventListener('click', () => this.menu());
    $('dlg').addEventListener('click', (e) => { if (!e.target.closest('button')) this.advance(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    $('obj').addEventListener('click', () => { if (this.live() && !g.busy) g.goObjective(); });

    // keys, by their place on the board and not the letter printed on them (so any layout works)
    const held = (...c) => (c.some((k) => keys.has(k)) ? 1 : 0);
    const axes = () => {
      if (this.touchMove) return;
      g.in.mx = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
      g.in.my = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
    };
    addEventListener('keydown', (e) => {
      const c = e.code;
      if (e.ctrlKey || e.metaKey || e.altKey) return; // the browser's own shortcuts are the browser's
      if (!/^(Shift|Control|Alt|Meta|OS)/.test(c)) this.setDevice('keys');
      // a card, the ledger or the title: the keys walk its buttons
      const pan = this.panel();
      if (pan && pan.id !== 'dlgOpts') {
        const ledger = pan.id === 'journalIn', d = NAVKEY[c];
        if (c === 'Escape' || c === 'KeyM' || c === 'KeyP') { if (ledger && !e.repeat) this.menu(); }
        else if (d) { e.preventDefault(); if (ledger && d[1]) $('journal').scrollBy(0, d[1] * 80); else this.navMove(d[0] || d[1], pan); }
        else if (c === 'Enter' || c === 'Space' || c === 'KeyE') { e.preventDefault(); if (!e.repeat) this.navPick(pan); }
        return;
      }
      if (!g.active) return;
      if (c === 'Escape' && !e.repeat && this.pending && this.pending.type === 'choose' && this.pending.back()) return;
      if (c === 'Escape' || c === 'KeyM' || c === 'KeyP') { if (!e.repeat) this.menu(); return; }
      if (g.paused) return;
      if (this.pending) {
        if (this.pending.type === 'choose') {
          const d = NAVKEY[c];
          if (d) { e.preventDefault(); this.navMove(d[0] || d[1]); }
          else if (c === 'Enter' || c === 'Space' || c === 'KeyE' || c === 'KeyF') { e.preventDefault(); if (!e.repeat) this.navPick(); }
          else this.pending.keys(c.startsWith('Digit') ? c.slice(5) : c.startsWith('Numpad') ? c.slice(6) : e.key);
        } else if (c === 'Space' || c === 'Enter' || c === 'KeyE' || c === 'KeyF') { e.preventDefault(); if (!e.repeat) this.advance(); }
        return;
      }
      if (c.startsWith('Arrow') || c === 'Space' || c === 'Tab' || c === 'Enter') e.preventDefault();
      if (e.repeat) return;
      // a button clicked a moment ago must not answer to the fire key
      const fe = document.activeElement;
      if (fe && fe.tagName === 'BUTTON') fe.blur();
      keys.add(c);
      axes();
      if (c === 'Space') g.roll();
      else if (c === 'KeyR') g.reload();
      else if (c === 'KeyE' || c === 'KeyF') g.act();
      else if (c === 'KeyQ') g.swap();
      else if (c === 'Tab') g.nextTarget(e.shiftKey ? -1 : 1);
      else if (c === 'KeyV') g.lookAhead();
      else if (c === 'KeyH') g.heal();
      else if (c === 'KeyG') g.throwDyn();
      else if (c === 'KeyT') g.goObjective();
      else if (c === 'KeyJ' || c === 'Enter') g.in.fire = true;
      else if (/^(Digit|Numpad)[0-9]$/.test(c)) g.slot((+c.slice(-1) + 9) % 10); // 1 is the first slot, 0 the tenth
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'Space' && this.panel()) e.preventDefault(); // (some browsers click a focused button as the bar comes up)
      keys.delete(e.code); axes();
      if (e.code === 'KeyJ' || e.code === 'Enter') g.in.fire = false;
    });
    // a game left alone in a hidden tab waits for you
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.live() && !g.busy && !g.p.dead && !this.auto && $('journal').hidden) this.menu(); });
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
    const S = g.S, p = g.p, w = GUNS[S.weapon];
    // where to
    let way = '';
    if (ob.at) {
      const dx = ob.at[0] - p.x, dz = ob.at[1] - p.z, d = Math.hypot(dx, dz), cy = g.engine.cam.yaw;
      const rel = Math.atan2(dx * Math.cos(cy) - dz * Math.sin(cy), -dx * Math.sin(cy) - dz * Math.cos(cy));
      way = d < 5 ? 'here' : `${WAYS[((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8]}   ${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'}`;
    }
    this.set('objKick', g.chapter.kick ? g.chapter.kick() : 'Chapter one: left for dead');
    if (this.last.objText !== undefined && this.last.objText !== ob.text + '|' && !g.combat.hot) { const e = $('objText'); e.classList.remove('fresh'); void e.offsetWidth; e.classList.add('fresh'); }
    this.set('objText', ob.text);
    this.set('objWay', way);
    this.set('objGo', !ob.at || g.combat.hot || way === 'here' ? '' : g.walk && g.walk.auto ? '[ STOP ]' : '[ GO ]');
    // you
    const hp = Math.max(0, Math.ceil(p.hp));
    // what was just lost stays lit a beat and then drains, a notch at a time; what was gained glows green
    const tNow = performance.now();
    if (this.hpWas === undefined || hp > this.hpGhost || this.auto) this.hpGhost = hp;
    if (hp < this.hpWas) this.hpHold = tNow + 380;
    if (hp > this.hpWas) this.hpGain = tNow + 500;
    this.hpWas = hp;
    if (this.hpGhost > hp && tNow > (this.hpHold || 0) && tNow - (this.hpStep || 0) > 55) { this.hpGhost--; this.hpStep = tNow; }
    const ghost = Math.min(p.max, Math.max(hp, this.hpGhost));
    this.set('hpOn', '#'.repeat(hp), p.hp <= p.max * 0.25 ? 'low' : tNow < (this.hpGain || 0) ? 'gain' : '');
    this.set('hpGhost', '#'.repeat(ghost - hp));
    this.set('hpOff', '-'.repeat(Math.max(0, p.max - ghost)));
    this.set('hpNum', ` ${hp}/${p.max}`);
    this.set('gunName', w.name);
    if (w.melee) this.set('gunAmmo', '', '');
    else {
      // the cylinder itself is drawn in the gun's slot; up here, the rounds you carry
      const n = S.loaded[S.weapon] || 0;
      this.set('gunAmmo', p.reloadT > 0 ? 'loading' + '.'.repeat(1 + (((p.reloadAll - p.reloadT) / p.reloadAll) * 3) | 0) : '+' + S.ammo[w.ammo], n === 0 && p.reloadT <= 0 ? 'low' : '');
    }
    this.set('purse', '$' + S.money);
    this.slots(g);
    // what your hands can do
    const b = (id, text, on, hot) => { this.set(id, text, 'btn' + (on ? '' : ' off') + (hot ? ' hot' : '') + (id === 'bFire' ? ' big' : '') + (this.downs.has(id) ? ' down' : '')); };
    b('bFire', w.melee ? (S.knife ? 'CUT' : 'HIT') : 'FIRE', true, false);
    b('bRoll', p.mounted ? '' : 'ROLL', !p.mounted && p.rollCd <= 0);
    b('bLoad', 'LOAD', !w.melee && (S.loaded[S.weapon] || 0) < w.mag && S.ammo[w.ammo] > 0, !w.melee && !(S.loaded[S.weapon] > 0) && p.reloadT <= 0 && S.ammo[w.ammo] > 0);
    b('bSwap', 'SWAP', S.guns.length + (S.knife ? 1 : 0) > 0);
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
    this.threats(g, now);
  }

  // Marks at the edge of the picture for those hunting you from outside it: a chevron pointing
  // their way, bright while they are about to shoot; and a red one for where a wound came from.
  threats(g, now) {
    const box = $('edge'), cam = g.engine.cam, p = g.p, C = g.combat, W = innerWidth, H = innerHeight;
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw); // forward along the ground; right is (-fz, fx)
    const top = 66, bot = this.dev === 'touch' || W < 880 ? 190 : 120, cy = (top + H - bot) / 2, hw = W / 2 - 24, hh = Math.max(40, (H - top - bot) / 2);
    let n = 0;
    const put = (dx, dz, cls) => {
      const r = dx * -fz + dz * fx, f = dx * fx + dz * fz, l = Math.hypot(r, f) || 1, sx = r / l, sy = -f / l;
      const t = Math.min(hw / (Math.abs(sx) || 1e-6), hh / (Math.abs(sy) || 1e-6));
      let e = this.edges[n];
      if (!e) { e = this.edges[n] = box.appendChild(el('i', '', '>')); e.k = ''; }
      n++;
      const k = `${Math.round(W / 2 + sx * t)},${Math.round(cy + sy * t)},${Math.atan2(sy, sx).toFixed(2)},${cls}`;
      if (e.k === k) return;
      e.k = k;
      e.className = cls;
      e.style.transform = `translate(${Math.round(W / 2 + sx * t)}px, ${Math.round(cy + sy * t)}px) rotate(${Math.atan2(sy, sx).toFixed(2)}rad)`;
    };
    if (C.hot && !p.dead && !g.busy) {
      const list = [];
      for (const a of C.actors) {
        if (a.dead || a.team !== 1 || !a.alert || a.k.prop) continue;
        const s = cam.project([a.x, a.y + 1.2, a.z]);
        if (s && s[0] > 0.03 && s[0] < 0.97 && s[1] > 0.05 && s[1] < 0.97) continue; // in the picture already
        const d = Math.hypot(a.x - p.x, a.z - p.z);
        if (d < 95) list.push([d, a]);
      }
      list.sort((a, b) => a[0] - b[0]);
      for (const [d, a] of list.slice(0, 6)) {
        const soon = a.state === 'lock' || a.state === 'mark' || a.state === 'raise' || a.state === 'charge' || a.fanT > 0 || a.levelT > 0 || a.gs === 'spin' || a.gs === 'fire';
        put(a.x - p.x, a.z - p.z, soon ? 'soon' : d < 14 ? 'near' : 'far');
      }
    }
    const h = g.hurtBy;
    if (h && now - h.t < 900 && !p.dead) put(h.x - p.x, h.z - p.z, 'hit');
    for (let i = n; i < this.edges.length; i++) { const e = this.edges[i]; if (e.k !== '') { e.k = ''; e.className = 'off'; } }
  }

  // the numbered slots, drawn afresh only when something in them changes
  slots(g) {
    const S = g.S, p = g.p;
    for (let i = 0; i < SLOTS.length; i++) {
      const k = SLOTS[i], id = SLOT_ID[i];
      let w = null, icon = 'none', foot = '', cls = 'slot empty', label = '', footLow = false;
      if (k === 'blade') { w = S.knife ? 'knife' : 'fists'; label = S.knife ? 'KNIFE' : 'FISTS'; }
      else if (k === 'side') w = S.guns.includes('colt') ? 'colt' : S.guns.includes('rusty') ? 'rusty' : null;
      else if (k === 'shotgun' || k === 'rifle') w = S.guns.includes(k) ? k : null;
      if (w) {
        const gun = GUNS[w];
        icon = w; cls = 'slot';
        label = label || gun.name;
        if (!gun.melee) { const n = S.loaded[w] || 0; foot = 'o'.repeat(n) + '.'.repeat(Math.max(0, gun.mag - n)); footLow = n === 0; }
        if (S.weapon === w) cls += ' on';
      } else if (k === 'bandage' || k === 'dynamite') {
        const n = S.items[k] || 0;
        label = k === 'bandage' ? 'HEAL' : 'DYN';
        if (n > 0) {
          icon = k; foot = 'x' + n; cls = 'slot use';
          if (k === 'bandage' && p.hp <= p.max * 0.35 && p.hp < p.max) cls += ' hot';
        } else foot = label.toLowerCase();
      }
      if (this.downs.has(id)) cls += ' down';
      const key = icon + '|' + foot + '|' + cls + '|' + footLow;
      if (this.last[id] === key) continue;
      this.last[id] = key;
      const e = $(id), [nb, pre, ft] = e.children;
      nb.textContent = String(i + 1);
      pre.textContent = ICON[icon];
      ft.textContent = foot;
      ft.className = footLow ? 'low' : '';
      e.className = cls;
      e.setAttribute('aria-label', `${i + 1}: ${label || k}${foot ? ' ' + foot : ''}`);
    }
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
      const box = $('dlgOpts'), t0 = performance.now();
      box.textContent = '';
      const pick = (i) => {
        if (options[i].ok === false) { this.g.sfx('click'); return; }
        // the same shelf offered again (a shop) keeps your place on it, if you walked there by key or pad
        const b = box.children[i];
        this.keep = b && b.classList.contains('nav') ? { who, i } : null;
        this.pending = null; box.textContent = ''; resolve(i);
      };
      options.forEach((o, i) => box.appendChild(this._button(o, () => pick(i))));
      const out = options.findIndex((o) => o.free);
      this.pending = {
        type: 'choose',
        keys: (k) => { const i = parseInt(k, 10) - 1; if (options[i] && performance.now() - t0 > 200) pick(i); },
        back: () => { if (out < 0) return false; pick(out); return true; }, // the way out, where there is one
      };
      this.panT = t0;
      const kept = this.keep;
      this.keep = null;
      if (kept && kept.who === who && box.children[kept.i] && this.dev !== 'touch') this.navTo(box.children[kept.i], true);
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
      this.navHome(c);
    });
  }
  menu() {
    const g = this.g, j = $('journal'), box = $('journalIn');
    if (!g.active || g.p.dead) return;
    if (!j.hidden) { j.hidden = true; g.paused = false; this.navClear(); return; }
    g.paused = true; g.in.fire = false;
    const S = g.S, st = S.stats, ch = g.chapter;
    box.textContent = '';
    const h = (t) => box.appendChild(el('h2', '', t));
    const p = (t) => box.appendChild(el('p', '', t));
    h(ch.title ? ch.title() : 'LEFT FOR DEAD');
    p(`${st.kills} killed. ${st.deaths} death${st.deaths === 1 ? '' : 's'}. $${S.money}.${S.armor > 1 ? ' Wearing a plated vest.' : S.armor ? ' Wearing a hide vest.' : ''}`);
    const row = el('div', 'rowb');
    const btn = (label, run) => { const b = el('button', '', label); b.addEventListener('click', () => run(b)); row.appendChild(b); return b; };
    btn('RESUME', () => this.menu());
    btn('ARMOURY', () => g.inspect(GUNS[S.weapon] && S.weapon !== 'fists' ? S.weapon : 'knife', { ledger: true }));
    const DIFF = ['easy', 'normal', 'hard'], dname = () => TUNE[g.difficulty].name;
    btn(dname(), (b) => { g.setDifficulty(DIFF[(DIFF.indexOf(g.difficulty) + 1) % 3]); b.textContent = dname(); });
    btn(g.sfx.muted ? 'SOUND: OFF' : 'SOUND: ON', (b) => { g.sfx.muted = !g.sfx.muted; b.textContent = g.sfx.muted ? 'SOUND: OFF' : 'SOUND: ON'; });
    const shake = () => 'RUMBLE: ' + (this.noRumble ? 'OFF' : 'ON');
    btn(shake(), (b) => {
      this.noRumble = !this.noRumble;
      try { localStorage.setItem(RUMBLE_KEY, this.noRumble ? 'off' : 'on'); } catch (e) { /* storage unavailable */ }
      b.textContent = shake();
      this.rumble(0.6, 160);
    });
    btn('QUIT TO TITLE', () => { j.hidden = true; g.paused = false; g.onQuit && g.onQuit(); });
    box.appendChild(row);
    // the trail so far: what is done is struck through, what is next is marked
    const log = ch.journal ? ch.journal() : [];
    if (log.length) {
      h('THE TRAIL');
      for (const e of log) {
        const r = el('div', 'qrow' + (e.done ? ' done' : ''));
        r.appendChild(el('b', '', e.done ? 'x' : '>'));
        r.appendChild(el('span', '', e.text));
        box.appendChild(r);
      }
    }
    h('WHAT YOU DO, YOU BECOME');
    for (const d of DEEDS) {
      const have = S.perks[d.id], n = Math.min(d.need, S.deeds[d.count] || 0);
      const r = el('div', 'wordrow' + (have ? '' : ' no'));
      r.appendChild(el('b', '', d.name));
      r.appendChild(el('span', '', have ? d.gives : `${d.what}: ${n}/${d.need}`));
      box.appendChild(r);
    }
    h('HANDS');
    for (const t of HANDS[this.dev]) p(t);
    p('Your hands load the guns themselves once nobody is shooting at you. In a fight, LOAD is yours to call.');
    p('A red line, a ring or a lane on the ground is a promise. Be somewhere else when it is kept.');
    p('A mark at the edge of the picture is somebody hunting you from outside it. A bright one is about to shoot.');
    if (this.dev !== 'touch') p(this.dev === 'pad' ? 'On glass: the left thumb moves, a tap marks a target or walks you there. On keys: WASD, mouse, SPACE, R, Q, TAB, E.' : 'On glass: the left thumb moves and steers, a tap marks a target or walks you there, and the buttons do the rest.');
    // the armoury, last: what you carry turns on black; what you lack is only an outline
    h('ARMOURY');
    const arms = el('div', 'rowb arms');
    for (const k of ['knife', 'rusty', 'colt', 'shotgun', 'rifle']) {
      const have = k === 'knife' ? S.knife : S.guns.includes(k);
      const b = el('button', 'arm' + (have ? '' : ' no'), GUNS[k].name);
      b.addEventListener('click', () => g.inspect(k, { ledger: true }));
      arms.appendChild(b);
    }
    box.appendChild(arms);
    j.hidden = false;
    j.scrollTop = 0;
    this.navHome(box);
  }
}
