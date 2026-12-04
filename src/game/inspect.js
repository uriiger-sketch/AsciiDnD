// The armoury. A weapon put in your hands gets a quiet moment to itself: the world goes dark and
// it turns slowly on black, set in its own glyphs, lit by one warm key light and a rim, its name
// above and what it is made of below as material chips. The ledger opens the same view on every
// gun you carry; the ones you do not are drawn in outline only, as if not yet forged.
//
// The picture is the engine's isolated view (Engine.solo): one EntityLayer, its own camera and
// light, the post chain for bloom and grade, nothing of the world. The game is paused meanwhile.

import { EntityLayer, Template } from '../engine/batch.js';
import { Camera } from '../engine/camera.js';
import { m4, smoothstep, v3 } from '../engine/math.js';
import { bakeGun, GUN_LOOK, GUN_ORDER } from '../world/guns.js';
import { GUNS } from './game.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
// what was said when it was handed over
const QUOTE = {
  knife: "A skinning knife, not a weapon. Nobody has told the coyotes.",
  rusty: 'It pulls left and it sticks one time in fifteen.',
  colt: 'Six rounds, and it does not stick.',
  shotgun: 'Two barrels, close work.',
  rifle: 'It belonged to a rider who stopped needing it.',
};
const GIFT_SECS = 3.6, LONG = { shotgun: 1, rifle: 1 };
const _a = m4.create(), _b = m4.create();

export class Inspector {
  constructor(g) {
    this.g = g;
    const gl = (this.gl = g.engine.gl);
    this.layer = new EntityLayer(gl);
    this.ent = this.layer.add({ template: null, rim: 1.3, fill: 0, minPx: 0.5 });
    this.cam = new Camera();
    this.cam.fov = (20 * Math.PI) / 180;
    this.cam.near = 0.5;
    this.cam.far = 60;
    this.cache = {};
    this.queue = [];
    this.open = null;
    // the studio: black, one warm key from the upper left, a pale rim from behind on the right
    const env = {
      keyDir: v3.norm([-0.55, 0.62, 0.58]), keyCol: [1.0, 0.8, 0.56], keyInt: 2.7,
      ambSky: [0.06, 0.062, 0.08], ambGnd: [0.035, 0.024, 0.016], fogCol: [0, 0, 0], fogDensity: 0,
      exposure: 1.3, wet: 0, dust: 0, wind: 0, night: 0, cloud: 0, heat: 0,
      sun: [0, 1, 0], sunVis: 0, moon: [0, -1, 0], moonVis: 0, zenith: [0, 0, 0], stars: 0, horizon: [0, 0, 0],
    };
    this.solo = {
      layer: this.layer, cam: this.cam,
      atmo: { env, windDir: [1, 0], windPhase: 0, flash: 0, flashPos: [0, 0, 0] },
      lights: [{ pos: [2.8, 2.2, -3.4], radius: 9, color: [2.6, 2.3, 1.9], intensity: 1 }],
      engine: { underglow: 0.05 },
      post: { contour: 0.55, vignette: 1.0, bloom: 0.5, saturation: 1.04, contrast: 1.08, hurt: 0, deadEye: 0, tint: [1, 1, 1] },
      update: (dt) => this.tick(dt),
    };
    this.dom();
  }

  // ------------------------------------------------------------------ the page over the picture
  dom() {
    const root = (this.root = $('inspect'));
    root.textContent = '';
    const top = el('div', 'iTop');
    this.kick = top.appendChild(el('div', 'kick'));
    this.name = top.appendChild(el('div', 'word'));
    this.quote = top.appendChild(el('div', 'lines'));
    const bot = el('div', 'iBot');
    this.chips = bot.appendChild(el('div', 'iChips'));
    const nav = bot.appendChild(el('div', 'iNav'));
    this.prev = nav.appendChild(el('button', 'iArrow', '<'));
    this.hint = nav.appendChild(el('span', 'iHint'));
    this.next = nav.appendChild(el('button', 'iArrow', '>'));
    this.veil = el('div', 'iVeil');
    root.append(top, bot, this.veil);
    const step = (d) => (e) => { e.stopPropagation(); this.step(d); };
    this.prev.addEventListener('pointerup', step(-1));
    this.next.addEventListener('pointerup', step(1));
    for (const b of [this.prev, this.next]) b.addEventListener('pointerdown', (e) => e.stopPropagation());
    // drag turns it; a tap (or any key) is enough of a look
    let drag = null;
    root.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, x0: e.clientX, y0: e.clientY, id: e.pointerId }; try { root.setPointerCapture(e.pointerId); } catch (err) { /* gone */ } });
    root.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id || !this.open) return;
      this.open.spin += (e.clientX - drag.x) * 0.008;
      drag.x = e.clientX;
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 10) { drag.moved = true; this.open.held = true; }
    });
    const up = (e) => { if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (!d.moved && e.type === 'pointerup') this.close(); };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    // keys go to the view while it is open (key-ups pass, so nothing is left held down)
    this.onKey = (e) => {
      if (!this.open) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (this.open.ledger && (e.code === 'ArrowLeft' || e.code === 'KeyA')) this.step(-1);
      else if (this.open.ledger && (e.code === 'ArrowRight' || e.code === 'KeyD')) this.step(1);
      else this.close();
    };
  }

  // the five, in the order you come by them; which you carry
  owned(k) { const S = this.g.S; return k === 'knife' ? !!S.knife : S.guns.includes(k); }

  template(kind, line) {
    const key = kind + (line ? ':line' : '');
    if (!this.cache[key]) {
      const b = bakeGun(kind, { lineArt: line, cols: LONG[kind] ? 128 : kind === 'knife' ? 84 : 74 });
      this.cache[key] = { t: new Template(this.gl, b.buf, 91), min: b.min, max: b.max };
    }
    return this.cache[key];
  }

  // ------------------------------------------------------------------ opening and closing
  // o.ledger: opened from the ledger (no time limit, < > walks the rack, outline for what you lack)
  show(kind, o = {}) {
    if (this.open) {
      if (!o.ledger) return new Promise((r) => this.queue.push([kind, o, r]));
      return null;
    }
    return new Promise((resolve) => this._show(kind, o, resolve));
  }
  _show(kind, o, resolve) {
    const g = this.g, ui = g.ui;
    this.open = { kind, ledger: !!o.ledger, t: 0, spin: 0, held: false, resolve, paused: g.paused, closing: false };
    g.paused = true;
    g.in.fire = false; g.in.mx = 0; g.in.my = 0;
    // anything the story says meanwhile waits until the moment is over
    if (!o.ledger) {
      this.held = [];
      this.ownToast = Object.prototype.hasOwnProperty.call(ui, 'toast') ? ui.toast : null;
      ui.toast = (h) => this.held.push(h);
    }
    this.set(kind);
    document.body.classList.add('inspecting');
    this.root.classList.toggle('ledger', !!o.ledger);
    this.veil.classList.remove('off');
    this.root.hidden = false;
    void this.veil.offsetWidth;
    this.veil.classList.add('off');
    addEventListener('keydown', this.onKey, true);
    g.engine.solo = this.solo;
    g.sfx(kind === 'knife' ? 'swish' : 'cock');
  }
  set(kind) {
    const op = this.open, line = op.ledger && !this.owned(kind);
    op.kind = kind; op.line = line; op.t = 0; op.spin = 0; op.held = false;
    const tp = this.template(kind, line);
    this.ent.template = tp.t;
    this.box = tp;
    const idx = GUN_ORDER.indexOf(kind);
    this.kick.textContent = op.ledger ? `The armoury   ${idx + 1} / ${GUN_ORDER.length}` : kind === 'knife' ? 'In your hand' : 'Yours now';
    this.name.textContent = GUNS[kind].name;
    this.quote.textContent = line ? (kind === 'rusty' && this.g.S.guns.includes('colt') ? 'Put by. You carry the Peacemaker now.' : 'Not yet yours.') : QUOTE[kind];
    this.chips.textContent = '';
    for (const [glyphs, what, col] of GUN_LOOK[kind].chips) {
      const c = this.chips.appendChild(el('span', 'iChip'));
      const b = c.appendChild(el('b', '', line ? '/_\\'.slice(0, glyphs.length) : glyphs));
      if (!line) b.style.color = col;
      c.appendChild(el('span', '', what));
    }
    this.root.classList.toggle('line', line);
    this.solo.post.contour = line ? 1.7 : 0.55; // an outline is drawn harder
    this.hint.textContent = op.ledger ? 'drag to turn   tap to go back' : 'tap to go on';
  }
  step(d) {
    if (!this.open || !this.open.ledger) return;
    const i = GUN_ORDER.indexOf(this.open.kind);
    this.set(GUN_ORDER[(i + d + GUN_ORDER.length) % GUN_ORDER.length]);
    this.g.sfx('click');
  }
  close() {
    const op = this.open;
    if (!op || op.closing) return;
    op.closing = true;
    this.veil.classList.remove('off');
    setTimeout(() => this.finish(), 260);
  }
  finish() {
    const g = this.g, op = this.open, ui = g.ui;
    if (!op) return;
    g.engine.solo = null;
    this.open = null;
    this.root.hidden = true;
    document.body.classList.remove('inspecting');
    removeEventListener('keydown', this.onKey, true);
    g.paused = op.paused;
    if (!op.ledger) {
      if (this.ownToast) ui.toast = this.ownToast; else delete ui.toast;
      for (const h of this.held) ui.toast(h);
    }
    op.resolve();
    const next = this.queue.shift();
    if (next) this._show(next[0], next[1], next[2]);
  }

  // ------------------------------------------------------------------ once a frame, while open
  tick(dt) {
    const op = this.open, e = this.ent, eng = this.g.engine;
    if (!op) return;
    op.t += dt;
    const t = op.t, aspect = eng.w / eng.h, up = aspect < 0.82; // a tall screen stands the gun on end
    // the turn: a gift turns once through its profile; the rack turns as long as you look
    let yaw;
    if (!op.ledger) { const k = smoothstep(0, GIFT_SECS, t); yaw = -0.62 + 1.0 * k; }
    else yaw = up ? -0.5 + t * 0.32 : -0.15 + 0.75 * Math.sin(t * 0.3);
    yaw += op.spin;
    // it comes together out of its own sparks, like something just forged
    e.dis = op.line ? 0 : 0.5 * Math.pow(1 - smoothstep(0, 1.0, t), 2);
    e.rim = op.line ? 0.8 : 1.3;
    const b = this.box, L = b.max[0] - b.min[0], H = b.max[1] - b.min[1], s = 4 / L;
    m4.translation(_a, -(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -(b.min[2] + b.max[2]) / 2);
    m4.scaling(_b, s, s, s);
    m4.mul(_a, _b, _a);
    if (up) { m4.rotation(_b, 0, 0, 1, Math.PI / 2 - 0.1); m4.mul(_a, _b, _a); }
    m4.rotation(_b, 0, 1, 0, yaw);
    m4.mul(e.model, _b, _a);
    // frame it: the whole sweep fits between the name above and the chips below
    const cam = this.cam;
    cam.pitch = up ? 0.08 : 0.17; cam.yaw = 0; cam.target = [0, up ? 0.05 : 0.14, 0];
    cam.dist = 10;
    cam.update(aspect, null);
    const ty = Math.tan(cam.fovY / 2), tx = ty * aspect;
    const w = up ? H * s : 4, h = up ? 4 : H * s;
    const long = LONG[op.kind];
    cam.dist = Math.max(w / 2 / (tx * (up ? 0.86 : long ? 0.94 : 0.84)), h / 2 / (ty * (up ? (long ? 0.74 : 0.62) : 0.7))) + 0.6;
    if (!op.ledger && t > GIFT_SECS && !op.held) this.close();
  }
}
