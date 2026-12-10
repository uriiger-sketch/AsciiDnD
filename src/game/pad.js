// A gamepad, read once a frame (the standard layout: two sticks, four faces, bumpers, triggers).
//
//   left stick   move and steer          right stick  look (press: view behind you)
//   RT           fire                    LT           dynamite
//   RB / LB      mark the next one round
//   A  roll      B  act                  X  load      Y  swap
//   D-pad        up heal, down dynamite, left / right change weapon
//   SELECT       go to the objective     START        the ledger
//
// In a card, the ledger, the title or a list of answers the stick and D-pad walk the buttons,
// A presses, B backs out.

import { clamp } from '../engine/math.js';

const DEAD = 0.18;
const dead = (v = 0) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));
const A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, SELECT = 8, START = 9, R3 = 11, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

export class Pad {
  constructor(g) {
    this.g = g;
    this.was = new Array(17).fill(false);
    this.now = new Array(17).fill(false);
    this.nx = 0; this.ny = 0; this.rep = 0;
    this.gp = null;
    this.held = false; // is the pad the one holding the stick and trigger just now
    g.ui.padRumble = (k, ms) => {
      const act = this.gp && this.gp.vibrationActuator;
      if (act && act.playEffect) { const r = act.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: k, strongMagnitude: k * 0.7 }); if (r && r.catch) r.catch(() => {}); }
    };
  }
  find() {
    let pads = null;
    try { pads = navigator.getGamepads ? navigator.getGamepads() : null; } catch (e) { pads = null; }
    if (!pads) return null;
    let any = null;
    for (const p of pads) { if (!p || p.connected === false) continue; if (p.mapping === 'standard') return p; any = any || p; }
    return any;
  }
  letGo() {
    if (!this.held) return;
    this.held = false;
    const i = this.g.in;
    i.mx = 0; i.my = 0; i.fire = false;
  }
  poll(dt) {
    const g = this.g, ui = g.ui, gp = (this.gp = this.find());
    if (!gp) { this.letGo(); return; }
    const now = this.now, was = this.was, btn = gp.buttons;
    let any = false;
    for (let i = 0; i < 17; i++) { const b = btn[i]; now[i] = !!b && (b.pressed || b.value > 0.45); any = any || now[i]; }
    const lx = dead(gp.axes[0]), ly = dead(gp.axes[1]), rx = dead(gp.axes[2]), ry = dead(gp.axes[3]);
    if (any || Math.hypot(lx, ly) > 0.3 || Math.hypot(rx, ry) > 0.3) ui.setDevice('pad');
    if (ui.dev !== 'pad') { this.letGo(); for (let i = 0; i < 17; i++) was[i] = now[i]; return; }
    const hit = (i) => now[i] && !was[i];
    // a direction for walking lists: once on the push, then again and again while held
    const nx = (now[RIGHT] ? 1 : 0) - (now[LEFT] ? 1 : 0) || (Math.abs(lx) > 0.6 ? Math.sign(lx) : 0);
    const ny = (now[DOWN] ? 1 : 0) - (now[UP] ? 1 : 0) || (Math.abs(ly) > 0.6 ? Math.sign(ly) : 0);
    let step = null;
    if (nx || ny) {
      this.rep -= dt;
      if (nx !== this.nx || ny !== this.ny) { step = [nx, ny]; this.rep = 0.38; }
      else if (this.rep <= 0) { step = [nx, ny]; this.rep = 0.14; }
    }
    this.nx = nx; this.ny = ny;

    const insp = g.inspector && g.inspector.open, pan = ui.panel();
    if (insp) {
      // the armoury: turn it with the right stick, walk the rack, leave
      this.letGo();
      if (rx) { insp.spin += rx * 2.4 * dt; insp.held = true; }
      if (step && step[0] && insp.ledger) g.inspector.step(step[0]);
      else if (hit(A) || hit(B) || hit(START)) g.inspector.close();
    } else if (pan) {
      this.letGo();
      const ledger = pan.id === 'journalIn';
      if (ledger) {
        const j = pan.parentElement;
        if (ly || ny) j.scrollTop += (ly || ny) * 620 * dt;
        if (step && step[0]) ui.navMove(step[0], pan);
      } else if (step) ui.navMove(step[0] || step[1], pan);
      if (hit(A)) ui.navPick(pan);
      else if (hit(B) || (ledger && hit(START))) ui.back();
    } else if (g.active) {
      if (hit(START)) { this.letGo(); ui.menu(); }
      else if (ui.pending) { this.letGo(); if (hit(A) || hit(B) || hit(X)) ui.advance(); } // a spoken line
      else if (g.paused || g.busy) this.letGo();
      else this.play(dt, hit, lx, ly, rx, ry);
    } else this.letGo();
    for (let i = 0; i < 17; i++) was[i] = now[i];
  }
  // hands on the game itself
  play(dt, hit, lx, ly, rx, ry) {
    const g = this.g, i = g.in, now = this.now;
    this.held = true;
    if (!g.ui.touchMove) { i.mx = lx; i.my = -ly; }
    if (rx || ry) {
      g.cam.yaw -= rx * 2.7 * dt;
      g.cam.pitch = clamp(g.cam.pitch + ry * 1.3 * dt, 0.1, 1.15);
      g.lastLook = performance.now();
    }
    i.fire = now[RT];
    if (hit(A)) g.roll();
    if (hit(B)) g.act();
    if (hit(X)) g.reload();
    if (hit(Y)) g.swap();
    if (hit(RB)) g.nextTarget(1);
    if (hit(LB)) g.nextTarget(-1);
    if (hit(LT) || hit(DOWN)) g.throwDyn();
    if (hit(UP)) g.heal();
    if (hit(LEFT)) g.swap(-1);
    if (hit(RIGHT)) g.swap(1);
    if (hit(SELECT)) g.goObjective();
    if (hit(R3)) g.lookAhead();
  }
}
