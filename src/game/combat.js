// Fighting, in real time: everything that hunts you, every bullet in the air, every lit fuse.
// Dangerous attacks announce themselves in glyphs (a red line, a ring, a lane) before they land.

import { m4, clamp, lerp, TAU } from '../engine/math.js';
import { KIND, TRAIL } from '../engine/particles.js';
import { posePerson, Rig } from '../world/people.js';
import { fallModel, fallAngle } from '../world/motion.js';
import { poseHorse, HorseRig } from '../world/actors.js';
import { DEEDS } from './game.js';

const RED = [1, 0.25, 0.14], HOT = [1, 0.55, 0.2], PALE = [0.95, 0.9, 0.78], BLUE = [0.6, 0.8, 1];
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const _r = m4.create();

// tpl: which sculpt; ai: which brain. Speeds in metres a second.
export const ENEMY = {
  coyote: { name: 'coyote', tpl: 'coyote', ai: 'beast', hp: 5, speed: 8.4, sight: 46, scale: 0.42, bite: [1, 2], h: 0.7, flee: 0.5 },
  alpha: { name: 'pack leader', tpl: 'coyote', ai: 'beast', hp: 14, speed: 8.9, sight: 55, scale: 0.56, bite: [2, 3], h: 0.9, tone: [0.25, 0.0, -0.2] },
  thug: { name: 'knife man', tpl: 'thug', ai: 'melee', hp: 8, speed: 5.4, sight: 55, drop: { money: [0, 3] } },
  gunman: { name: 'gunman', tpl: 'gunman', ai: 'gun', hp: 9, speed: 4.2, sight: 62, drop: { money: [1, 5], b: [3, 6] } },
  rifle: { name: 'rifleman', tpl: 'rifle', ai: 'rifle', hp: 8, speed: 3.4, sight: 95, drop: { money: [2, 6], b: [4, 6] } },
  dyn: { name: 'dynamiter', tpl: 'dyn', ai: 'dyn', hp: 8, speed: 4.5, sight: 55, drop: { money: [1, 4], dynamite: [0, 1] } },
  rider: { name: 'rider', tpl: 'rider', ai: 'rider', hp: 14, speed: 12, sight: 90, mounted: 1, h: 2.6, drop: { money: [3, 8], b: [3, 6] } },
  crowe: { name: 'SILAS CROWE', tpl: 'crowe', ai: 'crowe', hp: 90, speed: 4.6, sight: 140, scale: 1.12, boss: 1, drop: { money: [60, 60] } },
  deputy: { name: 'deputy', tpl: 'gunman', ai: 'gun', hp: 26, speed: 4.2, sight: 60 },
  scout: { name: 'scout', tpl: 'gunman', ai: 'gun', hp: 24, speed: 4.8, sight: 75, long: 1 },
  // chapter two: the company's men
  scatter: { name: 'scattergun man', tpl: 'scatter', ai: 'scatter', hp: 11, speed: 5.0, sight: 55, drop: { money: [2, 5], b: [2, 4] } },
  crank: { name: 'the Gatling crew', tpl: 'crank', ai: 'crank', hp: 12, speed: 3.6, sight: 120, drop: { money: [3, 7], b: [6, 10] } },
  gatling: { name: 'Gatling gun', tpl: 'gatling', ai: 'prop', hp: 1, prop: 1, h: 1.25, r: 0.85 },
  driver: { name: 'spike driver', tpl: 'driver', ai: 'driver', hp: 24, speed: 3.9, sight: 60, scale: 1.18, plate: 1, drop: { money: [3, 8], b: [2, 5] } },
  sapper: { name: 'powder man', tpl: 'sapper', ai: 'sapper', hp: 8, speed: 5.2, sight: 55, drop: { money: [1, 4] } },
  gannet: { name: 'FOREMAN GANNET', tpl: 'gannet', ai: 'gannet', hp: 84, speed: 4.3, sight: 140, scale: 1.3, boss: 1, plate: 1, drop: { money: [80, 80] } },
};
// a scattergun's cone: how far it reaches, and its half-angle
const REACH = 9.5, CONE = 0.3;
// a set charge: seconds to plant it, seconds on its fuse (stretched by the difficulty's `tele`)
const PLANT = 4, FUSE = 15;

// How hard the fights are. tokens: how many of them may be attacking you at the same moment
// (the rest move, flank and wait their turn); melee: the same for knife men; dmg: how much
// their hits take off you; err: how much worse they aim; hp: how much they can take;
// boss: the same for Silas Crowe; react: how long they take to act once alerted; tele: how long
// every warning (a rifle line, a fan, a wind-up, a lane, a fuse) is held before it is kept; regen: how far you get your breath back
// between fights (a fraction of your health).
export const TUNE = {
  easy: { name: 'GREENHORN', tokens: 1, melee: 1, dmg: 0.5, err: 1.6, hp: 0.8, boss: 0.6, react: 1.5, tele: 1.4, regen: 1 },
  normal: { name: 'GUNFIGHTER', tokens: 2, melee: 2, dmg: 0.85, err: 1.15, hp: 1, boss: 0.8, react: 1.15, tele: 1.2, regen: 0.5 },
  hard: { name: 'DEAD OR ALIVE', tokens: 3, melee: 3, dmg: 1, err: 1, hp: 1, boss: 1, react: 1, tele: 1, regen: 0 },
};

export class Combat {
  constructor(g, templates) {
    this.g = g; this.T = templates;
    this.actors = []; this.bullets = []; this.sticks = []; this.kegs = []; this.pickups = []; this.lines = [];
    this.charges = []; this.sites = []; this.blown = 0; // set charges, where they go, and how many have gone off
    this.pool = {};
    this.nextId = 1;
    this.hot = false; // is anyone hunting you right now
  }
  rnd() { return Math.random(); }
  tune() { return TUNE[this.g.difficulty] || TUNE.normal; }
  // Attack tokens: an enemy must hold one to start an attack on you; only a few exist, so a
  // crowd fights you a couple at a time. The boss always holds one.
  take(a, kind = 'tok') {
    if (a.team !== 1 || a.k.boss || a[kind]) return true;
    if ((a.tokCd || 0) > 0) return false;
    const T = this.tune(), cap = kind === 'mtok' ? T.melee : T.tokens;
    let n = 0;
    for (const o of this.actors) if (!o.dead && o.team === 1 && (o[kind] || (kind === 'tok' && o.k.boss && o.alert))) n++;
    if (n >= cap) return false;
    a[kind] = 1;
    return true;
  }
  // done attacking: give the token back, and wait a moment before asking again (others first)
  yieldTok(a) {
    if (!a.tok && !a.mtok) return;
    a.tok = 0; a.mtok = 0;
    a.tokCd = 0.5 + Math.random() * 0.9;
  }
  // a knife in the back of someone who never saw you coming: no sound, no alarm
  takedown(a) {
    const g = this.g;
    a.hp = 0; a.hitT = 0.13;
    g.float(a.x, a.y + 2.2, a.z, 'silent', [0.75, 0.8, 0.9]);
    for (let i = 0; i < 6; i++) g.particles.emit(KIND.blood, a.x, a.y + 1.2, a.z, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.5, 1);
    this.kill(a, { how: 'knife', by: 'p', d: 1, silent: 1 });
  }
  ri(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  // ------------------------------------------------------------------ casting
  entity(key) {
    const free = this.pool[key] && this.pool[key].pop();
    if (free) { free.hidden = false; free.dis = 0; free.hit = 0; return free; }
    return this.g.entities.add({ template: this.T[key] || this.g.bake(key), fill: 0.2, rim: 1.1, minPx: 7, key });
  }
  release(e) { e.hidden = true; (this.pool[e.key] || (this.pool[e.key] = [])).push(e); }
  spawn(kind, x, z, o = {}) {
    const k = ENEMY[kind], g = this.g;
    [x, z] = g.collide(x, z, 0.5);
    const hp0 = o.team === 0 ? k.hp : Math.max(1, Math.round(k.hp * (k.boss ? this.tune().boss : this.tune().hp)));
    const a = Object.assign({ id: this.nextId++, kind, k, team: 1, x, z, y: g.land.heightAt(x, z), yaw: Math.random() * TAU, hp: hp0, max: hp0, state: 'idle', t: 0, cd: 0.6 + Math.random(), phase: Math.random(), gait: 0, senseT: Math.random() * 0.2, home: [x, z], vx: 0, vz: 0, seed: Math.random() * 9 }, o);
    a.ent = o.ent || this.entity(o.tpl || k.tpl);
    a.ent.tone = k.tone || o.tone || null;
    this.actors.push(a);
    return a;
  }
  // A Gatling on its carriage and the man who turns it. The gun is a thing, not a man: bullets
  // ring off it, and it stands between its crew and whatever is in front of it.
  addGatling(x, z, yaw, o = {}) {
    const gun = this.spawn('gatling', x, z, { team: 2, yaw, alert: 0 });
    return this.spawn('crank', x - Math.cos(yaw) * 1.25, z + Math.sin(yaw) * 1.25, Object.assign({ gun, yaw }, o));
  }
  addKeg(x, z) {
    const e = this.entity('keg');
    e.tone = [1.6, -0.5, -0.6]; e.rim = 0.6;
    const y = this.g.land.heightAt(x, z);
    m4.identity(e.model); e.model[12] = x; e.model[13] = y; e.model[14] = z;
    this.kegs.push({ x, z, y, ent: e });
  }
  drop(x, z, k, n) { this.pickups.push({ x: x + (Math.random() - 0.5), z: z + (Math.random() - 0.5), k, n, t: 0 }); }
  clear() {
    for (const a of this.actors) if (!a.keep) this.release(a.ent);
    for (const k of this.kegs) this.release(k.ent);
    this.actors = this.actors.filter((a) => a.keep);
    const T = this.g.particles.trails;
    for (const b of this.bullets) T.end(b.tr);
    for (const s of this.sticks) T.end(s.tr);
    for (const a of this.actors) if (a.tr) { a.tr.forEach((r) => T.end(r)); a.tr = null; }
    this.bullets = []; this.sticks = []; this.kegs = []; this.pickups = []; this.lines = [];
    this.charges = []; this.sites = []; this.blown = 0;
    this.hot = false;
  }
  alive(group) { let n = 0; for (const a of this.actors) if (!a.dead && a.team === 1 && (!group || a.group === group)) n++; return n; }
  foes() { return this.actors.filter((a) => !a.dead && a.team === 1); }

  // ------------------------------------------------------------------ seeing and shooting
  // is the straight line from (x0,y0,z0) to (x1,y1,z1) open?
  open(x0, y0, z0, x1, y1, z1) {
    const g = this.g, d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.ceil(d / 1.6));
    for (let i = 1; i < n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
      if (y < g.land.heightAt(x, z) + 0.15 || g.blocked(x, y, z)) return false;
    }
    return true;
  }
  // First thing a shot from o along unit d meets within max: { t, a | keg | wall }
  rayHit(o, d, max, team = 0) {
    let best = { t: max }, g = this.g;
    for (const a of this.actors) {
      if (a.dead || a.team === team) continue;
      const cy = a.y + (a.k.h || 1.75) * 0.55, cx = a.x - o[0], cz = a.z - o[2], cyy = cy - o[1];
      const t = cx * d[0] + cyy * d[1] + cz * d[2];
      if (t < 0 || t > best.t) continue;
      const px = cx - d[0] * t, py = (cyy - d[1] * t) * 0.6, pz = cz - d[2] * t, r = (a.k.r || (a.k.mounted ? 1.0 : 0.55)) * (a.k.scale && a.k.scale < 1 ? 0.8 : 1);
      if (px * px + py * py + pz * pz < r * r) best = { t, a };
    }
    for (const k of this.kegs) {
      const cx = k.x - o[0], cz = k.z - o[2], cyy = k.y + 0.5 - o[1], t = cx * d[0] + cyy * d[1] + cz * d[2];
      if (t < 0 || t > best.t) continue;
      const px = cx - d[0] * t, py = cyy - d[1] * t, pz = cz - d[2] * t;
      if (px * px + py * py + pz * pz < 0.36) best = { t, keg: k };
    }
    for (let t = 1; t < best.t; t += 1.1) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      if (y < g.land.heightAt(x, z) || g.blocked(x, y, z)) return { t, wall: y < g.land.heightAt(x, z) + 0.2 ? 'dirt' : 'wood' };
    }
    return best;
  }
  bullet(a, tx, ty, tz, o = {}) {
    const g = this.g, c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    const [x, y, z] = o.from || [a.x + c * 0.7, a.y + (a.k.mounted ? 2.2 : 1.38 * (a.k.scale || 1)), a.z - s * 0.7];
    let dx = tx - x, dy = ty - y, dz = tz - z;
    const l = Math.hypot(dx, dy, dz) || 1, err = o.err ?? 0.055, ang = Math.atan2(dz, dx) + (Math.random() - 0.5) * 2 * err + (o.off || 0), hd = Math.hypot(dx, dz), sp = o.speed || 34;
    const T = g.particles.trails, tr = T.start(a.team === 1 ? TRAIL.foeShot : TRAIL.allyShot);
    T.push(tr, x, y, z);
    this.bullets.push({ x, y, z, vx: Math.cos(ang) * (hd / l) * sp, vy: (dy / l) * sp + (Math.random() - 0.5) * err * sp, vz: Math.sin(ang) * (hd / l) * sp, team: a.team, dmg: o.dmg || 2, life: 2.4, src: a, tr });
    for (let i = 0; i < 4; i++) g.particles.emit(KIND.muzzle, x, y, z, Math.cos(ang) * (3 + i * 3), 0.5, Math.sin(ang) * (3 + i * 3), 0.07 + i * 0.015, 0.8);
    T.burst(TRAIL.spoke, x, y, z, 6, 0.75);
    g.particles.emit(KIND.smoke, x, y, z, Math.cos(ang) * 1.5, 0.6, Math.sin(ang) * 1.5, 1.6 + Math.random(), 0.45);
    g.flash(x, y, z, 14, [3, 1.8, 0.7], 0.07);
    g.sfx('shot', Math.hypot(a.x - g.p.x, a.z - g.p.z));
    a.recoil = 1;
  }
  noise(x, z, r) { for (const a of this.actors) if (!a.dead && a.team === 1 && !a.alert && Math.hypot(a.x - x, a.z - z) < r) this.alert(a, [x, z]); }
  alert(a, at) {
    if (a.alert) return;
    const R = this.tune().react;
    a.alert = 1; a.bang = 0.8; a.react = (0.35 + Math.random() * 0.35) * R;
    if (at) a.seen = at;
    if (a.state === 'idle') a.state = 'chase';
    if (!this.hot) this.g.sfx('alert');
    if (this.g.onAlert) this.g.onAlert(a);
    for (const o of this.actors) if (!o.dead && o.team === 1 && !o.alert && Math.hypot(o.x - a.x, o.z - a.z) < 34) { o.alert = 1; o.bang = 0.8; o.react = (0.9 + Math.random() * 1.3) * R; o.seen = a.seen; if (o.state === 'idle') o.state = 'chase'; }
  }
  // iron answers a bullet: sparks, a ring, and nothing else
  clang(a, x, y, z) {
    const g = this.g;
    a.hitT = 0.07;
    g.float(x, y + 0.5, z, 'clang', [0.72, 0.78, 0.86]);
    for (let i = 0; i < 5; i++) g.particles.emit(KIND.spark, x, y, z, (Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6, 0.25 + Math.random() * 0.2, 0.9);
    g.sfx('clang', Math.hypot(x - g.p.x, z - g.p.z));
  }
  damage(a, dmg, info = {}) {
    if (a.dead) return;
    const g = this.g;
    if (a.k.prop) { if (info.how !== 'blast') { this.clang(a, a.x, a.y + 1.1, a.z); if (info.by === 'p') g.hint('shield', 'Bullets ring off the gun and its shield. <b>Get round the side of it</b>: it turns slower than you run.'); } return; }
    // boiler plate: from the front a bullet or a blade barely counts, until he has swung and is open
    if (a.k.plate && !a.open && info.from && info.how !== 'blast') {
      const dx = info.from[0] - a.x, dz = info.from[1] - a.z, l = Math.hypot(dx, dz) || 1;
      if ((dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw)) / l > 0.25) {
        dmg = dmg >= 6 ? 2 : dmg >= 3 ? 1 : 0;
        this.clang(a, a.x + (dx / l) * 0.45, a.y + (a.k.h || 1.8) * 0.62 * (a.k.scale || 1), a.z + (dz / l) * 0.45);
        if (info.by === 'p') g.hint('plate', 'Boiler plate. From the front your bullets ring off him. <b>Leave the ring, let him swing</b>, and shoot while he gets his breath.');
        if (!a.alert && a.team === 1) this.alert(a, [g.p.x, g.p.z]);
        if (dmg <= 0) return;
      }
    }
    if (a.k.ai === 'sapper') a.plantT = 0; // he drops what he was doing
    a.hp -= dmg; a.hitT = 0.16; a.flinch = 1;
    if (info.from) {
      // the body rocks the way the blow was going; if this one kills, that is the way it falls
      const hx = a.x - info.from[0], hz = a.z - info.from[1], hl = Math.hypot(hx, hz) || 1;
      a.fall = [hx / hl, hz / hl];
      if (a.rig) a.rig.kick(hx, hz, info.how === 'blast' ? 1.5 : 0.6 + Math.min(0.7, dmg * 0.13));
    }
    g.float(a.x, a.y + (a.k.h || 1.8) + 0.3, a.z, '-' + dmg, a.team === 1 ? [1, 0.85, 0.35] : RED);
    for (let i = 0; i < 5; i++) g.particles.emit(a.k.ai === 'beast' || a.team !== 1 ? KIND.blood : KIND.blood, a.x, a.y + (a.k.h || 1.7) * 0.6, a.z, (Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.5 + Math.random() * 0.4, 1);
    if (a.team === 1 && !a.alert) this.alert(a, [g.p.x, g.p.z]);
    if (a.k.ai === 'rifle' && a.state !== 'cycle') { a.state = 'track'; a.t = 0; }
    if (a.hp <= 0) this.kill(a, info);
  }
  kill(a, info) {
    const g = this.g;
    a.dead = 1; a.deadT = 0; a.hp = 0; a.tok = 0; a.mtok = 0; a.open = 0;
    if (a.job && !a.job.done) a.job.taken = 0; // somebody else can have his charge
    g.sfx('die');
    if (a.team === 1) {
      const d = a.k.drop || {};
      for (const key in d) { const n = this.ri(d[key][0], d[key][1]); if (n > 0) this.drop(a.x, a.z, key, n); }
    }
    g.onKill(a, info);
  }
  explode(x, z, o = {}) {
    const g = this.g, y = g.land.heightAt(x, z), R = o.r || 4.4, P = g.particles;
    for (let i = 0; i < 46; i++) { const a = Math.random() * TAU, s = Math.random() * 7; P.emit(KIND.fireball, x + Math.cos(a) * 0.5, y + 0.4 + Math.random(), z + Math.sin(a) * 0.5, Math.cos(a) * s, 2 + Math.random() * 7, Math.sin(a) * s, 0.35 + Math.random() * 0.5, 0.8 + Math.random() * 0.9); }
    for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; P.emit(KIND.shock, x, y + 0.3, z, Math.cos(a) * 26, 0.4, Math.sin(a) * 26, 0.32, 1); }
    for (let i = 0; i < 14; i++) P.emit(KIND.soot, x + (Math.random() - 0.5) * 2, y + 1, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2, 2.5 + Math.random() * 2.5, 1.2);
    for (let i = 0; i < 24; i++) P.emit(KIND.chips, x, y + 0.3, z, (Math.random() - 0.5) * 16, 3 + Math.random() * 9, (Math.random() - 0.5) * 16, 0.8 + Math.random() * 0.8, 1.2);
    for (let i = 0; i < 18; i++) P.emit(KIND.ember, x + (Math.random() - 0.5) * 3, y + 0.5, z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 5, 2 + Math.random() * 5, (Math.random() - 0.5) * 5, 1.5 + Math.random() * 2, 1);
    g.flash(x, y + 1.5, z, 46, [7, 3.6, 1.2], 0.4);
    g.shake(Math.max(0.25, 1.3 - Math.hypot(x - g.p.x, z - g.p.z) * 0.04));
    g.sfx('boom', Math.hypot(x - g.p.x, z - g.p.z));
    this.noise(x, z, 90);
    const base = (o.dmg || 5) + (o.by === 'p' && g.S.perks.powder ? 2 : 0);
    for (const a of [...this.actors]) {
      const d = Math.hypot(a.x - x, a.z - z);
      if (!a.dead && d < R) this.damage(a, d < R * 0.55 ? base : Math.ceil(base / 2), { how: 'blast', by: o.by });
    }
    const dp = Math.hypot(g.p.x - x, g.p.z - z);
    if (dp < R) g.hitPlayer(dp < R * 0.55 ? base : Math.ceil(base / 2), null, 'the blast', true);
    for (const k of [...this.kegs]) if (Math.hypot(k.x - x, k.z - z) < R + 1.5 && (k.x !== x || k.z !== z)) this.popKeg(k, o.by, 0.12);
  }
  popKeg(k, by, delay = 0) {
    const i = this.kegs.indexOf(k);
    if (i < 0) return;
    this.kegs.splice(i, 1);
    this.release(k.ent);
    this.sticks.push({ x: k.x, z: k.z, y: k.y, fuse: delay, fly: 0, r: 5.2, by, keg: 1 });
  }
  throwStick(from, tx, tz, by) {
    const g = this.g;
    this.sticks.push({ sx: from.x, sz: from.z, sy: from.y + 1.6, x: tx, z: tz, y: g.land.heightAt(tx, tz), fly: 0.95, T: 0.95, fuse: by === 'p' ? 1.15 : 1.15 * this.tune().tele, r: 4.4, by });
    g.sfx('fuse', Math.hypot(from.x - g.p.x, from.z - g.p.z));
  }

  // ------------------------------------------------------------------ the frame
  update(dt) {
    const g = this.g, p = g.p, P = g.particles;
    let hot = false;
    this.lines.length = 0;
    for (const a of this.actors) {
      if (a.dead) { this.dying(a, dt); if (a.tr) this.streak(a); continue; }
      if (a.k.prop) { if (a.hitT > 0) a.hitT -= dt; this.place(a); a.ent.hit = a.hitT > 0 ? 1 : 0; continue; }
      if (a.hitT > 0) a.hitT -= dt;
      // (what was just taken off him shows pale for a beat, then drains away)
      if (a.hpShow === undefined || a.hpShow < a.hp) a.hpShow = a.hp;
      else if (a.hpShow > a.hp && a.hitT <= 0) a.hpShow = Math.max(a.hp, a.hpShow - dt * a.max * 1.6);
      if (a.bang > 0) a.bang -= dt;
      a.flinch = Math.max(0, (a.flinch || 0) - dt * 5);
      a.recoil = Math.max(0, (a.recoil || 0) - dt * 6);
      if (a.tokCd > 0) a.tokCd -= dt;
      a.gaitWant = 0;
      a.gesture = null;
      this.sense(a, dt);
      if (a.alert && a.team === 1) hot = true;
      if (a.react > 0) a.react -= dt;
      else this[a.k.ai](a, dt);
      this.animate(a, dt);
      this.streak(a);
    }
    this.actors = this.actors.filter((a) => !a.gone);
    this.hot = hot;

    // bullets
    for (const b of this.bullets) {
      const sp = Math.hypot(b.vx, b.vy, b.vz), n = Math.max(1, Math.ceil((sp * dt) / 0.6));
      b.life -= dt;
      for (let i = 0; i < n && b.life > 0; i++) {
        b.x += (b.vx * dt) / n; b.y += (b.vy * dt) / n; b.z += (b.vz * dt) / n;
        const h = g.land.heightAt(b.x, b.z);
        if (b.y < h) { b.life = 0; for (let k = 0; k < 4; k++) P.emit(KIND.dust, b.x, h + 0.1, b.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.5, 0.6); break; }
        if (g.blocked(b.x, b.y, b.z)) { b.life = 0; for (let k = 0; k < 5; k++) P.emit(KIND.chips, b.x, b.y, b.z, (Math.random() - 0.5) * 5 - b.vx * 0.05, Math.random() * 3, (Math.random() - 0.5) * 5 - b.vz * 0.05, 0.6, 1); g.sfx('thud', Math.hypot(b.x - p.x, b.z - p.z)); break; }
        if (b.team === 1 && Math.hypot(b.x - p.x, b.z - p.z) < 0.6 && b.y > p.y && b.y < p.y + (p.mounted ? 2.7 : 1.95)) {
          if (g.hitPlayer(b.dmg, b.src, null)) { b.life = 0; break; }
          else if (!b.dodged) { b.dodged = 1; g.dodged('roll'); }
        }
        for (const a of this.actors) {
          if (a.dead || a.team === b.team || Math.hypot(b.x - a.x, b.z - a.z) > (a.k.mounted ? 1.0 : 0.55) || b.y < a.y || b.y > a.y + (a.k.h || 1.9)) continue;
          this.damage(a, b.dmg, { how: 'gun', by: b.team === 0 ? 'ally' : 'foe' }); b.life = 0; break;
        }
        for (const k of this.kegs) if (b.life > 0 && Math.hypot(b.x - k.x, b.z - k.z) < 0.6 && b.y < k.y + 1.2) { this.popKeg(k, null); b.life = 0; }
      }
      P.trails.push(b.tr, b.x, b.y, b.z);
      if (b.life <= 0) P.trails.end(b.tr);
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);

    // dynamite and kegs
    for (const s of this.sticks) {
      if (s.fly > 0) {
        s.fly -= dt;
        // the fuse draws the throw on the air
        const [sx, sy, sz] = this.stickAt(s);
        if (!s.tr) { s.tr = P.trails.start(TRAIL.fuse); P.trails.push(s.tr, s.sx, s.sy, s.sz); }
        P.trails.push(s.tr, sx, sy + 0.25, sz);
        if (s.fly <= 0) { P.trails.end(s.tr); g.sfx('thud', Math.hypot(s.x - p.x, s.z - p.z)); }
        continue;
      }
      if (s.slam && s.src.dead) { s.done = 1; continue; } // he never got to bring it down
      s.fuse -= dt;
      if (!s.slam && Math.random() < dt * 30) P.emit(KIND.spark, s.x, s.y + 0.3, s.z, (Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.3, 0.8);
      if (s.fuse <= 0) {
        const wasIn = Math.hypot(p.x - s.x, p.z - s.z) < s.r;
        s.done = 1;
        if (s.slam) this.slam(s); else this.explode(s.x, s.z, { r: s.r, dmg: s.keg ? 6 : 5, by: s.by });
        if (s.marked && !wasIn) g.dodged();
      } else if (s.by !== 'p' && Math.hypot(p.x - s.x, p.z - s.z) < s.r) s.marked = 1;
    }
    this.sticks = this.sticks.filter((s) => !s.done);

    // set charges: walk onto one and the fuse is pulled; leave it and the wall takes it
    for (const c of this.charges) {
      c.fuse -= dt;
      if (Math.random() < dt * 26) P.emit(KIND.spark, c.x, c.y + 0.45, c.z, (Math.random() - 0.5) * 3, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 3, 0.3, 0.8);
      if (!p.dead && Math.hypot(p.x - c.x, p.z - c.z) < 1.6) { c.done = 1; g.pullFuse(c); }
      else if (c.fuse <= 0) { c.done = 1; this.blown++; this.explode(c.x, c.z, { r: 6.5, dmg: 7 }); if (g.onBlown) g.onBlown(this.blown); }
    }
    this.charges = this.charges.filter((c) => !c.done);

    // what they dropped
    for (const k of this.pickups) {
      k.t += dt;
      const dx = p.x - k.x, dz = p.z - k.z, d = Math.hypot(dx, dz);
      if (k.t > 0.5 && d < 7) { const v = Math.min(d, (9 + k.t * 6) * dt); k.x += (dx / d) * v; k.z += (dz / d) * v; }
      if (k.t > 0.5 && d < 1.2) { k.done = 1; g.collect(k.k, k.n); }
    }
    this.pickups = this.pickups.filter((k) => !k.done);
  }

  dying(a, dt) {
    a.deadT += dt;
    a.ent.hit = Math.max(0, 0.6 - a.deadT * 3);
    if (a.k.mounted || a.k.ai === 'beast') {
      // over onto its side, away from what hit it, with its legs folding under
      const f = a.fall, side = f ? Math.sign(f[0] * Math.sin(a.yaw) + f[1] * Math.cos(a.yaw)) || 1 : 1;
      if (a.rig) { poseHorse(a.ent.bones, { yaw: a.yaw, time: this.g.engine.time, pace: a.k.speed, dead: a.deadT + 0.001 }, a.rig, dt); a.ent.drag = a.rig.drag.out; }
      this.place(a, (fallAngle(a.deadT, 0.36) / 1.5) * 1.02 * side);
      a.ent.model[13] += 0.05;
    } else {
      // down the way the shot was going (or on his back, if nothing says), limbs gone slack
      const m = a.ent.model, s = a.k.scale || 1, f = a.fall;
      if (a.rig) posePerson(a.ent.bones, { yaw: a.yaw, time: this.g.engine.time, seed: a.seed, dead: a.deadT + 0.001 }, a.rig, dt);
      fallModel(m, a.yaw, a.deadT, f ? f[0] : -Math.cos(a.yaw), f ? f[1] : Math.sin(a.yaw), 0.4);
      for (let i = 0; i < 11; i++) if (i !== 3 && i !== 7) m[i] *= s;
      // (carried a step by the blow, and settling into the ground it lies on)
      const sl = f ? 0.55 * (1 - Math.exp(-a.deadT * 5)) : 0;
      m[12] = a.x + (f ? f[0] * sl : 0); m[13] = a.y + 0.05; m[14] = a.z + (f ? f[1] * sl : 0);
    }
    a.ent.dis = clamp((a.deadT - 0.45) / 1.25, 0, 1);
    if (a.deadT > 1.75) { a.gone = 1; if (!a.keep) this.release(a.ent); else a.ent.hidden = true; }
  }
  place(a, sink = 0) {
    const m = a.ent.model, s = a.k.scale || 1;
    m4.rotation(m, 0, 1, 0, a.yaw);
    if (sink) { m4.rotation(_r, 1, 0, 0, sink * 1.4); m4.mul(m, m, _r); }
    for (let i = 0; i < 11; i++) if (i !== 3 && i !== 7) m[i] *= s;
    m[12] = a.x; m[13] = a.y; m[14] = a.z;
  }
  animate(a, dt) {
    const g = this.g, time = g.engine.time;
    a.y = g.land.heightAt(a.x, a.z);
    a.gait = lerp(a.gait, a.gaitWant, Math.min(1, dt * 8));
    if (a.yawWant !== undefined) a.yaw += angDiff(a.yawWant, a.yaw) * Math.min(1, dt * (a.k.mounted ? 3.2 : 11));
    const sp = Math.hypot(a.vx, a.vz);
    if (a.k.mounted || a.k.ai === 'beast') {
      // a coyote gathers itself before it springs, and goes through the air stretched out
      const beast = !a.k.mounted, rig = a.rig || (a.rig = new HorseRig(a.seed, { drag: beast ? 0.1 : 0.05 }));
      const t = a.alert && a.k.mounted ? this.targetOf(a) : null;
      poseHorse(a.ent.bones, { vx: a.vx, vz: a.vz, yaw: a.yaw, time, pace: a.k.speed * (beast ? 0.95 : 1.05), quick: beast ? 1.3 : 1,
        leap: beast && a.state === 'lunge', crouch: beast && a.state === 'wind', look: t ? angDiff(Math.atan2(-(t.z - a.z), t.x - a.x), a.yaw) : undefined }, rig, dt);
      a.phase = rig.phase;
      a.ent.drag = rig.drag.out;
      this.place(a);
    } else {
      const rig = a.rig || (a.rig = new Rig(a.seed));
      // once he knows you are there, his head is on whoever he means to hurt
      const t = a.alert ? this.targetOf(a) : null;
      const look = t ? angDiff(Math.atan2(-(t.z - a.z), t.x - a.x), a.yaw) : undefined;
      posePerson(a.ent.bones, { vx: a.vx, vz: a.vz, yaw: a.yaw, time, seed: a.seed, gesture: a.gesture, act: a.act, recoil: a.recoil, flinch: a.flinch, look,
        crouch: a.k.ai === 'sapper' && a.plantT > 0 ? 1 : 0, stiff: a.k.plate ? 1 : 0 }, rig, dt);
      a.phase = rig.phase;
      a.ent.drag = rig.drag.out;
      if (rig.step) { g.footfall(a, a.yaw, rig.step, sp); rig.step = 0; }
      this.place(a);
    }
    a.ent.hit = clamp(a.hitT / 0.16, 0, 1); // the flash fades out
  }

  // Speed drawn behind them: a coyote's spring, a rider's charge.
  streak(a) {
    const T = this.g.particles.trails, on = !a.dead && ((a.k.ai === 'beast' && a.state === 'lunge') || (a.k.ai === 'rider' && a.state === 'charge'));
    if (on) {
      if (!a.tr) a.tr = a.k.mounted ? [T.start(TRAIL.blur, { scale: 1.35 }), T.start(TRAIL.dust, { scale: 1.5 })] : [T.start(TRAIL.blur, { scale: 0.8 }), T.start(TRAIL.dust, { scale: 0.7 })];
      const hi = a.k.mounted ? 1.45 : (a.k.h || 0.7) * 0.55;
      T.push(a.tr[0], a.x, a.y + hi, a.z); T.push(a.tr[1], a.x, a.y + 0.12, a.z);
    } else if (a.tr) { a.tr.forEach((r) => T.end(r)); a.tr = null; }
  }
  // where a thrown stick is in its flight
  stickAt(s) {
    const u = s.fly > 0 ? 1 - s.fly / s.T : 1;
    return s.fly > 0 ? [lerp(s.sx, s.x, u), lerp(s.sy, s.y, u) + Math.sin(u * Math.PI) * 5, lerp(s.sz, s.z, u)] : [s.x, s.y + 0.3, s.z];
  }

  // ------------------------------------------------------------------ senses and legs
  targetOf(a) {
    const g = this.g;
    let best = null, bd = 1e9;
    if (a.team === 1) {
      if (!g.p.dead) { best = g.p; bd = Math.hypot(a.x - g.p.x, a.z - g.p.z); }
      for (const o of this.actors) if (!o.dead && o.team === 0) { const d = Math.hypot(a.x - o.x, a.z - o.z); if (d < bd * 0.8) { bd = d; best = o; } }
    } else for (const o of this.actors) if (!o.dead && o.team === 1) { const d = Math.hypot(a.x - o.x, a.z - o.z) * (o.job ? 0.45 : 1); if (d < bd) { bd = d; best = o; } } // (your friends know a powder man at work matters most)
    return best;
  }
  sense(a, dt) {
    a.senseT -= dt;
    if (a.senseT > 0) return;
    const dtS = 0.18 + Math.random() * 0.1;
    a.senseT = dtS;
    const t = (a.tgt = this.targetOf(a));
    a.see = false;
    if (!t) return;
    if (a.hunt) a.seen = [t.x, t.z]; // hunters always know where you are
    const d = (a.d = Math.hypot(t.x - a.x, t.z - a.z));
    const wary = a.alert || a.team === 0;
    let sight = a.k.sight * (this.g.dark ? (wary ? 0.6 : 0.42) : 1) * (wary ? 1.4 : 1);
    // at night, someone sitting by a fire has been staring into it: the dark beyond is black
    if (this.g.dark && !wary) for (const f of this.g.world.fires) if (Math.hypot(f.pos[0] - a.x, f.pos[2] - a.z) < 12) { sight = Math.min(sight, 9); break; }
    // someone who has not been alerted only sees what is in front of them; stand close behind
    // them for more than a second and they feel you there. Coyotes smell you whichever way.
    if (!wary && a.k.ai !== 'beast') {
      const fx = Math.cos(a.yaw), fz = -Math.sin(a.yaw);
      if (((t.x - a.x) * fx + (t.z - a.z) * fz) / (d || 1) < 0.42) {
        a.closeT = d < 3 ? (a.closeT || 0) + dtS : 0;
        if (a.closeT < 1.1) return;
      }
    }
    if (d < sight && this.open(a.x, a.y + 1.5, a.z, t.x, t.y + 1.2, t.z)) {
      a.see = true; a.seen = [t.x, t.z];
      if (a.team === 1 && !a.alert) this.alert(a);
    }
  }
  go(a, dx, dz, speed, dt, face = true) {
    const g = this.g, l = Math.hypot(dx, dz) || 1;
    let vx = (dx / l) * speed, vz = (dz / l) * speed;
    for (const o of this.actors) {
      if (o === a || o.dead) continue;
      const ex = a.x - o.x, ez = a.z - o.z, d = Math.hypot(ex, ez);
      if (d < 1.3 && d > 0.01) { vx += (ex / d) * 3; vz += (ez / d) * 3; }
    }
    if (a.detourT > 0) { a.detourT -= dt; const c = Math.cos(a.detour * 1.25), s = Math.sin(a.detour * 1.25), t = vx * c - vz * s; vz = vx * s + vz * c; vx = t; }
    let [nx, nz] = g.collide(a.x + vx * dt, a.z + vz * dt, a.k.mounted ? 0.9 : 0.45);
    if (g.land.normalAt(nx, nz)[1] < 0.55 && g.land.heightAt(nx, nz) > a.y + 0.02) { nx = a.x; nz = a.z; } // nobody climbs a cliff
    const moved = Math.hypot(nx - a.x, nz - a.z);
    if (moved < speed * dt * 0.35 && speed > 1) { a.stuckT = (a.stuckT || 0) + dt; if (a.stuckT > 0.3) { a.detour = Math.random() < 0.5 ? 1 : -1; a.detourT = 1; a.stuckT = 0; } } else a.stuckT = 0;
    a.vx = (nx - a.x) / Math.max(dt, 1e-4); a.vz = (nz - a.z) / Math.max(dt, 1e-4);
    a.x = nx; a.z = nz;
    a.gaitWant = 1;
    if (face) a.yawWant = Math.atan2(-vz, vx);
  }
  still(a) { a.vx = 0; a.vz = 0; }
  face(a, x, z) { a.yawWant = Math.atan2(-(z - a.z), x - a.x); }
  idle(a, dt) {
    this.still(a);
    if (a.seen && a.alert) {
      const dx = a.seen[0] - a.x, dz = a.seen[1] - a.z;
      if (Math.hypot(dx, dz) > 3 && !a.post) return this.go(a, dx, dz, a.k.speed * 0.8, dt);
      if (a.team === 1 && !a.hunt) { a.lost = (a.lost || 0) + dt; if (a.lost > 5) { a.alert = 0; a.lost = 0; a.seen = null; } }
    } else if (a.team === 0 && a.home && Math.hypot(a.home[0] - a.x, a.home[1] - a.z) > 3) this.go(a, a.home[0] - a.x, a.home[1] - a.z, a.k.speed, dt);
  }

  // ------------------------------------------------------------------ brains
  beast(a, dt) {
    const t = a.tgt, g = this.g;
    if (!t || !a.alert) return this.idle(a, dt);
    const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz);
    a.t -= dt;
    switch (a.state) {
      case 'wind': this.still(a); this.face(a, t.x, t.z); if (a.t <= 0) { a.state = 'lunge'; a.t = 0.3; a.dir = [dx / (d || 1), dz / (d || 1)]; a.bit = 0; g.sfx('snarl', d); } break;
      case 'lunge':
        this.go(a, a.dir[0], a.dir[1], 16, dt);
        if (!a.bit && d < 1.35) { a.bit = 1; if (t === g.p) g.hitPlayer(this.ri(a.k.bite[0], a.k.bite[1]), a); else this.damage(t, 1, {}); }
        if (a.t <= 0) { a.state = 'back'; a.t = 0.6 + Math.random() * 0.7; a.side = Math.random() < 0.5 ? 1 : -1; }
        break;
      case 'back': this.go(a, -dx * 0.5 - dz * a.side, -dz * 0.5 + dx * a.side, a.k.speed * 0.75, dt); if (a.t <= 0) a.state = 'chase'; break;
      case 'flee': this.go(a, -dx, -dz, a.k.speed, dt); if (a.t <= 0) a.state = 'chase'; break;
      default:
        if (a.k.flee && !a.fled && a.hp <= a.max * a.k.flee) { a.fled = 1; a.state = 'flee'; a.t = 2.2; break; }
        if (d < 3 && a.see) { a.state = 'wind'; a.t = 0.46; a.bang = 0.46; break; }
        // come at you in a curve, not a queue
        { const w = Math.sin(g.engine.time * 1.3 + a.seed * 5) * Math.min(1, d / 10); this.go(a, dx - dz * w, dz + dx * w, a.k.speed, dt); }
    }
  }
  melee(a, dt) {
    const t = a.tgt, g = this.g;
    if (!t || !a.alert) return this.idle(a, dt);
    const dx = (a.see ? t.x : a.seen ? a.seen[0] : t.x) - a.x, dz = (a.see ? t.z : a.seen ? a.seen[1] : t.z) - a.z, d = Math.hypot(t.x - a.x, t.z - a.z);
    a.t -= dt;
    if (a.state === 'wind') {
      this.still(a); this.face(a, t.x, t.z);
      a.gesture = 'slash'; a.act = clamp(1 - a.t / a.windT, 0, 1);
      if (!a.struck && a.t <= 0.2) { a.struck = 1; g.sfx('swish', d); g.swing(a, a.yaw, 'foeBlade', a.side || 1); if (d < 2.5 && Math.abs(angDiff(Math.atan2(-(t.z - a.z), t.x - a.x), a.yaw)) < 1.1) { if (t === g.p) g.hitPlayer(this.ri(2, 3), a); else this.damage(t, 2, {}); } }
      if (a.t <= 0) { a.state = 'rest'; a.t = 0.55; this.yieldTok(a); }
    } else if (a.state === 'rest') { this.still(a); if (a.t <= 0) a.state = 'chase'; }
    else if (d < 2.0 && a.see && this.take(a, 'mtok')) { a.state = 'wind'; a.t = a.windT = 0.62 * this.tune().tele; a.struck = 0; a.bang = 0.4; a.side = Math.random() < 0.5 ? 1 : -1; }
    else if (d < 3.2 && a.see) { const s = a.seed > 4.5 ? 1 : -1; this.go(a, -dz * s - dx * 0.4, dx * s - dz * 0.4, a.k.speed * 0.5, dt, false); this.face(a, t.x, t.z); }
    else this.go(a, dx, dz, a.k.speed, dt);
  }
  // shared by gunmen, deputies and the boss: keep a distance, sidestep, aim, shoot, reload
  shooter(a, dt, o) {
    const t = a.tgt;
    if (!t || (!a.alert && a.team === 1)) { this.idle(a, dt); return false; }
    if (!a.see) { if (a.tok) { a.aiming = 0; this.yieldTok(a); } if (a.seen && !a.post) { const dx = a.seen[0] - a.x, dz = a.seen[1] - a.z; if (Math.hypot(dx, dz) > 2) this.go(a, dx, dz, a.k.speed, dt); else this.idle(a, dt); } else this.still(a); a.aimT = 0; return false; }
    const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz) || 1;
    a.strafeT = (a.strafeT || 0) - dt;
    if (a.strafeT <= 0) { a.strafeT = 1.2 + Math.random() * 2; a.strafe = Math.random() < 0.5 ? 1 : -1; if (Math.random() < 0.25) a.strafe = 0; }
    const leash = a.team === 0 && a.home && Math.hypot(a.home[0] - a.x, a.home[1] - a.z) > 12;
    if (a.reloadT > 0) { if (a.tok) this.yieldTok(a); a.reloadT -= dt; a.gesture = 'reload'; this.go(a, -dx * 0.3 - dz * a.strafe, -dz * 0.3 + dx * a.strafe, a.k.speed * 0.6, dt, false); this.face(a, t.x, t.z); return false; }
    if (leash) this.go(a, a.home[0] - a.x, a.home[1] - a.z, a.k.speed, dt, false);
    else if (d > o.far) this.go(a, dx, dz, a.k.speed, dt, false);
    else if (d < o.near) this.go(a, -dx, -dz, a.k.speed * 0.9, dt, false);
    else if (a.strafe && !a.aiming) this.go(a, -dz * a.strafe, dx * a.strafe, a.k.speed * 0.55, dt, false);
    else this.still(a);
    this.face(a, t.x, t.z);
    a.gesture = o.gesture || 'aim';
    return true;
  }
  lead(a, t, k, speed = 34) {
    const d = Math.hypot(t.x - a.x, t.z - a.z), tt = (d / speed) * k;
    return [t.x + (t.vx || 0) * tt, t.y + 1.15, t.z + (t.vz || 0) * tt];
  }
  gun(a, dt) {
    if (!this.shooter(a, dt, { far: 17, near: 7, gesture: a.k.long ? 'long' : 'aim' })) return;
    const t = a.tgt;
    a.cd -= dt;
    if (a.aiming) {
      a.aimT -= dt;
      if (a.aimT <= 0) {
        a.aiming = 0;
        const [x, y, z] = this.lead(a, t, a.team === 0 ? 0.9 : 0.55);
        const warn = a.team === 1 && !a.warned;
        a.warned = 1;
        this.bullet(a, x, y, z, warn ? { err: 0.01, off: (Math.random() < 0.5 ? -1 : 1) * 0.15 } : { err: a.team === 0 ? 0.045 : 0.06 * this.tune().err });
        this.yieldTok(a);
        a.shots = (a.shots || 0) + 1;
        a.cd = 0.75 + Math.random() * 0.6;
        if (a.shots >= 6) { a.shots = 0; a.reloadT = 2.3; this.g.float(a.x, a.y + 2.2, a.z, 'reload', [0.7, 0.66, 0.58]); }
      }
    } else if (a.cd <= 0 && a.d < 40 && this.take(a)) { a.aiming = 1; a.aimT = 0.42; }
  }
  rifle(a, dt) {
    const t = a.tgt, g = this.g;
    if (!t || !a.alert) return this.idle(a, dt);
    this.still(a);
    a.gesture = 'long';
    a.t += dt;
    if (a.state === 'cycle') { a.gesture = 'reload'; if (a.t > 1.5) { a.state = 'track'; a.t = 0; } return; }
    if (!a.see && a.state !== 'lock') { if (a.tok) this.yieldTok(a); a.state = 'track'; a.t = 0; a.aim = null; if (!a.post && a.seen) this.go(a, a.seen[0] - a.x, a.seen[1] - a.z, a.k.speed, dt); return; }
    const mx = a.x + Math.cos(a.yaw) * 0.8, my = a.y + 1.42, mz = a.z - Math.sin(a.yaw) * 0.8;
    if (a.state !== 'lock') {
      a.state = 'track';
      // his first shot is a warning: the line settles beside you, not on you
      const wo = a.team === 1 && !a.warned ? 2.2 : 0, wc = Math.cos(a.seed * 3), ws = Math.sin(a.seed * 3);
      const want = [t.x + wc * wo, t.y + 1.1, t.z + ws * wo];
      a.aim = a.aim ? a.aim.map((v, i) => lerp(v, want[i], Math.min(1, dt * 5.5))) : want;
      this.face(a, a.aim[0], a.aim[2]);
      if (a.t > 1.2 && this.take(a)) { a.state = 'lock'; a.t = 0; g.sfx('cock', a.d); }
    }
    // the line he will fire down, carried on past you
    const dx = a.aim[0] - mx, dy = a.aim[1] - my, dz = a.aim[2] - mz, l = Math.hypot(dx, dy, dz) || 1, dir = [dx / l, dy / l, dz / l];
    const hit = this.rayHit([mx, my, mz], dir, 95, 1);
    const end = Math.min(hit.wall ? hit.t : 95, l + 18);
    const lockT = 0.42 * this.tune().tele;
    this.lines.push({ x: mx, y: my, z: mz, dir, len: end, lock: a.state === 'lock' ? a.t / lockT : 0, k: 'aim' });
    if (a.state === 'lock' && a.t >= lockT) {
      a.state = 'cycle'; a.t = 0; a.recoil = 1;
      a.warned = 1;
      this.yieldTok(a);
      g.sfx('rifle', a.d);
      g.flash(mx, my, mz, 18, [4, 2.4, 1], 0.08);
      g.particles.trails.line(TRAIL.rifle, mx + dir[0] * 0.8, my + dir[1] * 0.8, mz + dir[2] * 0.8, mx + dir[0] * end, my + dir[1] * end, mz + dir[2] * end, end / 300, { scale: 1.1 });
      g.particles.trails.burst(TRAIL.spoke, mx, my, mz, 8, 1.1);
      // whoever stands on the line
      const p = g.p, px = p.x - mx, py = p.y + 1.1 - my, pz = p.z - mz, tt = px * dir[0] + py * dir[1] + pz * dir[2];
      const off = Math.hypot(px - dir[0] * tt, (py - dir[1] * tt) * 0.5, pz - dir[2] * tt);
      if (t === p && tt > 0 && tt < end && off < 0.62) { if (!g.hitPlayer(5, a)) g.dodged(); }
      else if (t === p) g.dodged();
      else if (t !== p) this.damage(t, 4, {});
    }
  }
  dyn(a, dt) {
    const t = a.tgt;
    a.cd -= dt;
    if (a.throwT > 0) {
      a.throwT -= dt; this.still(a); a.gesture = 'throw'; a.act = clamp(1 - a.throwT / 0.5, 0, 1);
      if (a.throwT <= 0) { if (t) this.throwStick(a, t.x + (t.vx || 0) * 0.45, t.z + (t.vz || 0) * 0.45, null); this.yieldTok(a); }
      return;
    }
    if (!this.shooter(a, dt, { far: 16, near: 9, gesture: null })) return;
    if (a.cd <= 0 && a.d < 24 && this.take(a)) { a.throwT = 0.5; a.cd = 3.1 + Math.random(); a.bang = 0.5; }
  }
  rider(a, dt) {
    const t = a.tgt, g = this.g;
    if (!t || !a.alert) return this.idle(a, dt);
    const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz) || 1;
    a.t -= dt;
    if (a.state === 'mark') {
      this.still(a); this.face(a, a.lane[2], a.lane[3]);
      this.lines.push({ x: a.x, y: a.y + 0.2, z: a.z, dir: [a.lane[4], 0, a.lane[5]], len: a.lane[6], lock: 1 - a.t / a.markT, k: 'lane' });
      if (a.t <= 0) { a.state = 'charge'; a.t = a.lane[6] / 15; a.hitOnce = 0; a.shot = 0; g.sfx('hooves', d); }
    } else if (a.state === 'charge') {
      this.go(a, a.lane[4], a.lane[5], 15, dt);
      this.lines.push({ x: a.x, y: a.y + 0.2, z: a.z, dir: [a.lane[4], 0, a.lane[5]], len: Math.max(0, a.t * 15), lock: 1, k: 'lane' });
      if (Math.random() < dt * 25) g.particles.emit(KIND.dust, a.x, a.y + 0.2, a.z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, 1.2, 1.2);
      if (!a.hitOnce && d < 1.5) { a.hitOnce = 1; if (t === g.p) { if (!g.hitPlayer(4, a, null)) g.dodged(); } else this.damage(t, 3, {}); }
      if (!a.shot && d < 9 && d > 3 && a.see) { a.shot = 1; const [x, y, z] = this.lead(a, t, 0.5); const yaw = a.yaw; a.yaw = Math.atan2(-(z - a.z), x - a.x); this.bullet(a, x, y, z, { err: 0.09 * this.tune().err }); a.yaw = yaw; }
      if (a.t <= 0) { this.yieldTok(a); a.state = 'wheel'; a.t = 1.2 + Math.random(); a.side = Math.random() < 0.5 ? 1 : -1; if (!a.hitOnce && t === g.p) g.dodged(); }
    } else if (a.state === 'wheel') {
      this.go(a, -dz * a.side + dx * 0.2, dx * a.side + dz * 0.2, a.k.speed * 0.8, dt);
      if (a.t <= 0) a.state = 'chase';
    } else if (d < 26 && d > 9 && a.see && this.take(a)) {
      const len = d + 15;
      a.lane = [a.x, a.z, t.x, t.z, dx / d, dz / d, len];
      a.state = 'mark'; a.t = a.markT = 0.6 * this.tune().tele; a.bang = a.markT; g.sfx('neigh', d);
    } else if (d <= 9) this.go(a, -dz + dx * 0.3, dx + dz * 0.3, a.k.speed, dt); // too close to charge: swing wide
    else this.go(a, dx, dz, a.k.speed, dt);
  }
  crowe(a, dt) {
    const g = this.g, t = a.tgt;
    if (!a.p2 && a.hp <= a.max * 0.55) { a.p2 = 1; a.cd = 1; g.bossPhase(a); }
    if (a.fanT > 0) {
      a.fanT -= dt; this.still(a); a.gesture = 'aim2';
      const base = a.fanA;
      for (let i = -2; i <= 2; i++) this.lines.push({ x: a.x, y: a.y + 1.5, z: a.z, dir: [Math.cos(base + i * 0.17), 0, Math.sin(base + i * 0.17)], len: 30, lock: 1 - a.fanT / a.fanFull, k: 'aim' });
      if (a.fanT <= 0) {
        for (let i = -2; i <= 2; i++) { const ang = base + i * 0.17; this.bullet(a, a.x + Math.cos(ang) * 20, a.y + 1.3, a.z + Math.sin(ang) * 20, { err: 0.01, speed: 30 }); }
        if (a.p2 && !a.again) { a.again = 1; a.fanT = a.fanFull = 0.45 * this.tune().tele; a.fanA = t ? Math.atan2(t.z - a.z, t.x - a.x) : base; } else a.again = 0;
      }
      return;
    }
    if (a.burst > 0) {
      a.burstT -= dt; a.gesture = 'aim2'; this.still(a);
      if (t) this.face(a, t.x, t.z);
      if (a.burstT <= 0 && t) { a.burst--; a.burstT = 0.17; const [x, y, z] = this.lead(a, t, 0.9); this.bullet(a, x, y, z, { err: 0.04 * this.tune().err }); }
      return;
    }
    if (a.throwT > 0) {
      a.throwT -= dt; this.still(a); a.gesture = 'throw'; a.act = clamp(1 - a.throwT / 0.5, 0, 1);
      if (a.throwT <= 0 && t) { this.throwStick(a, t.x + (t.vx || 0) * 0.4, t.z + (t.vz || 0) * 0.4, null); this.throwStick(a, t.x + (Math.random() - 0.5) * 9, t.z + (Math.random() - 0.5) * 9, null); }
      return;
    }
    if (!this.shooter(a, dt, { far: 15, near: 6, gesture: 'aim2' })) return;
    a.cd -= dt;
    if (a.cd > 0) return;
    const r = Math.random();
    if (a.p2 && r < 0.3) { a.throwT = 0.5; a.cd = 2.0; a.bang = 0.5; }
    else if (r < 0.62) { a.fanT = a.fanFull = 0.6 * this.tune().tele; a.fanA = Math.atan2(t.z - a.z, t.x - a.x); a.cd = a.p2 ? 1.5 : 2.2; g.sfx('cock', a.d); }
    else { a.burst = a.p2 ? 4 : 3; a.burstT = 0.25; a.cd = a.p2 ? 1.3 : 2.0; }
  }

  // ------------------------------------------------------------------ the company's men
  prop() {}
  inCone(a, t) {
    const dx = t.x - a.x, dz = t.z - a.z;
    return Math.hypot(dx, dz) < REACH && Math.abs(angDiff(Math.atan2(dz, dx), a.fanA)) < CONE + 0.05;
  }
  // A scattergun man has to get close. He shows you the cone before he fills it, and after two
  // barrels he is a man holding a stick.
  scatter(a, dt) {
    const g = this.g, t = a.tgt;
    if (a.levelT > 0) {
      a.levelT -= dt; this.still(a); a.gesture = 'long'; a.yawWant = -a.fanA;
      const mx = a.x + Math.cos(a.fanA) * 0.7, my = a.y + 1.35, mz = a.z + Math.sin(a.fanA) * 0.7;
      for (let i = -2; i <= 2; i++) this.lines.push({ x: mx, y: my, z: mz, dir: [Math.cos(a.fanA + (i * CONE) / 2), 0, Math.sin(a.fanA + (i * CONE) / 2)], len: REACH, lock: 1 - a.levelT / a.levelFull, k: 'aim' });
      if (t && this.inCone(a, t)) a.fanMark = 1;
      if (a.levelT <= 0) this.blast(a, t, mx, my, mz);
      return;
    }
    if (!this.shooter(a, dt, { far: 7, near: 3.5, gesture: 'long' })) return;
    a.cd -= dt;
    if (a.cd <= 0 && a.d < 8.5 && this.take(a)) { a.levelT = a.levelFull = 0.62 * this.tune().tele; a.fanA = Math.atan2(t.z - a.z, t.x - a.x); a.fanMark = 0; a.bang = 0.4; g.sfx('cock', a.d); }
  }
  blast(a, t, mx, my, mz) {
    const g = this.g, P = g.particles, c = Math.cos(a.fanA), s = Math.sin(a.fanA);
    for (let i = 0; i < 7; i++) {
      const ang = a.fanA + (Math.random() - 0.5) * 2 * CONE, dir = [Math.cos(ang), (Math.random() - 0.5) * 0.07, Math.sin(ang)];
      const h = this.rayHit([mx, my, mz], dir, REACH, 1), end = Math.min(h.t, REACH);
      if (h.keg) this.popKeg(h.keg, null);
      P.trails.line(TRAIL.foeShot, mx, my, mz, mx + dir[0] * end, my + dir[1] * end, mz + dir[2] * end, end / 200, { scale: 0.8 });
    }
    for (let i = 0; i < 6; i++) P.emit(KIND.muzzle, mx, my, mz, c * (4 + i * 4), 0.6, s * (4 + i * 4), 0.06 + i * 0.014, 1.3);
    P.trails.burst(TRAIL.spoke, mx, my, mz, 9, 1.3);
    P.emit(KIND.smoke, mx + c * 0.5, my, mz + s * 0.5, c * 1.5, 0.6, s * 1.5, 1.6 + Math.random(), 0.8);
    g.flash(mx, my, mz, 22, [3.6, 2.2, 0.9], 0.08);
    g.sfx('boom2', a.d);
    a.recoil = 1;
    if (t && this.inCone(a, t) && this.open(mx, my, mz, t.x, t.y + 1.2, t.z)) {
      const d = Math.hypot(t.x - a.x, t.z - a.z), dmg = d < 4.5 ? 5 : d < 7 ? 3 : 2;
      if (t === g.p) { if (!g.hitPlayer(dmg, a)) g.dodged('roll'); } else this.damage(t, Math.min(dmg, 3), {});
    } else if (t === g.p && a.fanMark) g.dodged();
    this.yieldTok(a);
    a.shells = (a.shells || 0) + 1; a.cd = 1.0 + Math.random() * 0.5;
    if (a.shells >= 2) { a.shells = 0; a.reloadT = 2.6; g.float(a.x, a.y + 2.2, a.z, 'reload', [0.7, 0.66, 0.58]); }
  }
  // The Gatling: one man turning a crank behind an iron shield. The gun shows its line the whole
  // time. It turns slower than you can run round it, it spins up before it speaks, and then it
  // has to cool.
  crank(a, dt) {
    const g = this.g, gun = a.gun, t = a.tgt, P = g.particles;
    if (!gun) return this.gun(a, dt);
    const c = Math.cos(gun.yaw), s = Math.sin(gun.yaw);
    a.x = gun.x - c * 1.25; a.z = gun.z + s * 1.25; this.still(a); a.yawWant = gun.yaw; a.gesture = 'aim2';
    if (!t || !a.alert) { a.gs = 'track'; return; }
    const d = Math.hypot(t.x - gun.x, t.z - gun.z) || 1, off = angDiff(Math.atan2(-(t.z - gun.z), t.x - gun.x), gun.yaw);
    const turn = (rate) => { gun.yaw += clamp(off, -rate * dt, rate * dt); if (Math.abs(off) > 0.06) a.gaitWant = 0.5; };
    const mx = gun.x + c * 1.5, my = gun.y + 1.05, mz = gun.z - s * 1.5, dy = clamp((t.y + 1.1 - my) / d, -0.2, 0.2), dl = Math.hypot(1, dy), dir = [c / dl, dy / dl, -s / dl];
    const line = (lock) => { const h = this.rayHit([mx, my, mz], dir, 70, 1); this.lines.push({ x: mx, y: my, z: mz, dir, len: Math.min(h.wall ? h.t : 70, d + 22), lock, k: 'aim' }); };
    a.t -= dt;
    if (a.gs === 'spin') {
      turn(0.5); line(1 - a.t / a.spinT);
      if (a.t <= 0) { a.gs = 'fire'; a.t = 2.3; a.rof = 0; }
    } else if (a.gs === 'fire') {
      turn(0.42); line(1);
      a.rof -= dt;
      if (a.rof <= 0) { a.rof = 0.1; gun.hitT = 0.03; this.bullet(a, mx + dir[0] * 30, my + dir[1] * 30, mz + dir[2] * 30, { from: [mx, my, mz], err: 0.03, speed: 40, dmg: 2 }); }
      if (a.t <= 0) { a.gs = 'cool'; a.t = 2.1; this.yieldTok(a); g.float(gun.x, gun.y + 2.1, gun.z, 'cooling', [0.7, 0.66, 0.58]); }
    } else if (a.gs === 'cool') {
      a.gesture = 'reload'; turn(0.25);
      if (Math.random() < dt * 12) P.emit(KIND.smoke, mx, my, mz, c * 0.5, 0.8, -s * 0.5, 1.2 + Math.random(), 0.4);
      if (a.t <= 0) a.gs = 'track';
    } else {
      a.gs = 'track';
      turn(0.95);
      if (a.see) { line(0); if (Math.abs(off) < 0.09 && d < 62 && this.take(a)) { a.gs = 'spin'; a.t = a.spinT = 0.8 * this.tune().tele; a.bang = 0.5; g.sfx('cock', d); } }
    }
  }
  // A spike driver: boiler plate on one arm, a maul in the other hand. He shows you a ring before
  // the maul comes down, or a lane before he runs it. Either way he is winded after, and open.
  driver(a, dt) {
    const g = this.g, t = a.tgt, T = this.tune(), boss = a.k.boss;
    if (!t || !a.alert) return this.idle(a, dt);
    const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz) || 1;
    a.t -= dt;
    const wind = (sec) => { a.state = 'winded'; a.t = sec; a.open = 1; this.yieldTok(a); g.float(a.x, a.y + (a.k.h || 1.9) * (a.k.scale || 1) + 0.5, a.z, 'winded', [0.6, 1, 0.6]); };
    if (a.state === 'raise') {
      this.still(a); a.gesture = 'slash'; a.act = clamp(1 - a.t / a.windT, 0, 1) * 0.55;
      if (a.t <= 0) wind(boss ? (a.p2 ? 1.25 : 1.6) : 1.9);
    } else if (a.state === 'winded') {
      this.still(a); a.gesture = 'reload'; a.flinch = Math.max(a.flinch, 0.5);
      if (a.t <= 0) { a.state = 'chase'; a.open = 0; a.farT = 0; }
    } else if (a.state === 'mark') {
      this.still(a); this.face(a, a.x + a.lane[0], a.z + a.lane[1]);
      this.lines.push({ x: a.x, y: a.y + 0.2, z: a.z, dir: [a.lane[0], 0, a.lane[1]], len: a.lane[2], lock: 1 - a.t / a.markT, k: 'lane' });
      if (a.t <= 0) { a.state = 'charge'; a.t = a.lane[2] / 12.5; a.hitOnce = 0; g.sfx('hooves', d); }
    } else if (a.state === 'charge') {
      this.go(a, a.lane[0], a.lane[1], 12.5, dt);
      this.lines.push({ x: a.x, y: a.y + 0.2, z: a.z, dir: [a.lane[0], 0, a.lane[1]], len: Math.max(0, a.t * 12.5), lock: 1, k: 'lane' });
      if (Math.random() < dt * 22) g.particles.emit(KIND.dust, a.x, a.y + 0.2, a.z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, 1.1, 1.1);
      if (!a.hitOnce && d < 1.6) { a.hitOnce = 1; if (t === g.p) { if (!g.hitPlayer(4, a)) g.dodged(); } else this.damage(t, 3, {}); }
      if (a.t <= 0) { if (!a.hitOnce && t === g.p) g.dodged(); wind(boss ? 1.0 : 1.4); }
    } else {
      a.state = 'chase';
      a.farT = d > 7.5 && a.see ? (a.farT || 0) + dt : 0;
      if (d < (boss ? 4.8 : 4.3) && a.see && this.take(a, 'mtok')) {
        // the maul goes up: the ring is where it will come down
        const k = Math.min(d, 2.2) / d, x = a.x + dx * k, z = a.z + dz * k;
        a.state = 'raise'; a.t = a.windT = (boss ? 0.85 : 0.95) * T.tele; a.bang = 0.5;
        this.face(a, t.x, t.z);
        this.sticks.push({ slam: 1, src: a, x, z, y: g.land.heightAt(x, z), fuse: a.t, fly: 0, r: boss ? 3.7 : 3.1, by: null });
        g.sfx('swish', d);
      } else if (a.farT > (boss ? 1.6 : 2.4) && d < 26 && this.take(a)) {
        a.lane = [dx / d, dz / d, Math.min(d + 6, 22)];
        a.state = 'mark'; a.t = a.markT = 0.7 * T.tele; a.bang = a.markT; a.farT = 0; g.sfx('snarl', d);
      } else if (a.see || !a.seen) this.go(a, dx, dz, a.k.speed, dt);
      else this.go(a, a.seen[0] - a.x, a.seen[1] - a.z, a.k.speed, dt);
    }
  }
  slam(s) {
    const g = this.g, P = g.particles, p = g.p;
    for (let i = 0; i < 30; i++) { const a = (i / 30) * TAU; P.emit(KIND.dust, s.x + Math.cos(a) * 0.6, s.y + 0.2, s.z + Math.sin(a) * 0.6, Math.cos(a) * (5 + Math.random() * 5), 0.6 + Math.random() * 1.5, Math.sin(a) * (5 + Math.random() * 5), 0.8 + Math.random() * 0.5, 1.3); }
    for (let i = 0; i < 14; i++) P.emit(KIND.chips, s.x, s.y + 0.2, s.z, (Math.random() - 0.5) * 11, 3 + Math.random() * 6, (Math.random() - 0.5) * 11, 0.7 + Math.random() * 0.6, 1.1);
    P.trails.burst(TRAIL.impact, s.x, s.y + 0.3, s.z, 9, 1.5, { inner: 0.3, dur: 0.06 });
    g.shake(Math.max(0.2, 1.0 - Math.hypot(s.x - p.x, s.z - p.z) * 0.05));
    g.sfx('boom2', Math.hypot(s.x - p.x, s.z - p.z));
    if (Math.hypot(p.x - s.x, p.z - s.z) < s.r) g.hitPlayer(s.src.k.boss ? 6 : 5, s.src, null, true);
    for (const o of this.actors) if (!o.dead && o.team === 0 && Math.hypot(o.x - s.x, o.z - s.z) < s.r) this.damage(o, 4, {});
  }
  // A powder man has a job before he has a quarrel: a charge to set at the foot of the wall.
  // Hit him while he kneels and he starts again. Once it is lit, the fuse is yours to pull.
  sapper(a, dt) {
    const g = this.g;
    if (!a.alert && !this.hot) return this.idle(a, dt);
    if (!a.job || a.job.done) { a.job = this.sites.find((s) => !s.done && !s.taken) || null; if (a.job) a.job.taken = 1; }
    const j = a.job;
    if (!j) return this.dyn(a, dt);
    const dx = j.x - a.x, dz = j.z - a.z, d = Math.hypot(dx, dz);
    if (d > 1.1) { a.plantT = 0; return this.go(a, dx, dz, a.k.speed, dt); }
    this.still(a); a.gesture = 'work'; a.plantT = (a.plantT || 0) + dt;
    if (a.plantT >= PLANT) {
      const F = FUSE * this.tune().tele;
      j.done = 1; a.job = null; a.plantT = 0;
      this.charges.push({ x: j.x, z: j.z, y: g.land.heightAt(j.x, j.z), fuse: F, full: F });
      g.sfx('fuse', Math.hypot(j.x - g.p.x, j.z - g.p.z));
      if (g.onCharge) g.onCharge(j);
    }
  }
  // Foreman Gannet drove spikes before he gave orders: the same maul, the same plate, more of
  // both, and dynamite for anyone who keeps their distance.
  gannet(a, dt) {
    const g = this.g, t = a.tgt;
    if (!a.p2 && a.hp <= a.max * 0.5) { a.p2 = 1; g.bossPhase(a); }
    if (a.throwT > 0) {
      a.throwT -= dt; this.still(a); a.gesture = 'throw'; a.act = clamp(1 - a.throwT / 0.5, 0, 1);
      if (a.throwT <= 0 && t) { this.throwStick(a, t.x + (t.vx || 0) * 0.4, t.z + (t.vz || 0) * 0.4, null); if (a.p2) this.throwStick(a, t.x + (Math.random() - 0.5) * 10, t.z + (Math.random() - 0.5) * 10, null); }
      return;
    }
    a.dynCd = (a.dynCd ?? 3) - dt;
    if (t && a.alert && a.state === 'chase' && a.dynCd <= 0 && a.d > 8 && a.d < 24 && a.see) { a.throwT = 0.5; a.dynCd = a.p2 ? 4.2 : 6.5; a.bang = 0.5; return; }
    this.driver(a, dt);
  }

  // the last name your deeds earned you (they took the one you had)
  title() {
    const perks = this.g.S && this.g.S.perks;
    if (!perks) return null;
    const ids = Object.keys(perks).filter((k) => perks[k]);
    for (let i = ids.length - 1; i >= 0; i--) { const d = DEEDS.find((x) => x.id === ids[i]); if (d) return d.name.toLowerCase(); }
    return null;
  }

  // ------------------------------------------------------------------ drawing the warnings
  draw(text, time) {
    const g = this.g, cam = g.engine.cam, eye = cam.eye, blink = Math.sin(time * 22) > 0;
    const far = (x, y, z) => Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
    for (const L of this.lines) {
      const lock = L.lock >= 1 || (L.lock > 0 && blink);
      const col = L.lock > 0 ? (lock ? [1, 0.95, 0.85] : RED) : RED, step = L.k === 'lane' ? 1.5 : 1.1;
      for (let s = 1; s < L.len; s += step) {
        const x = L.x + L.dir[0] * s, z = L.z + L.dir[2] * s, y = L.k === 'lane' ? g.land.heightAt(x, z) + 0.12 : L.y + L.dir[1] * s;
        if (L.k === 'lane') text.planar('!', [x, y, z], [0, 1, 0], 1.1, col, 0.8 + L.lock, false);
        else text.glyph(L.lock > 0 ? '=' : ':', x, y, z, Math.max(0.3, far(x, y, z) * 0.016), col, { emis: L.lock > 0 ? 1.6 : 0.7 + 0.3 * Math.sin(time * 9 + s) });
      }
    }
    for (const c of this.charges) {
      const d = far(c.x, c.y, c.z), hot = c.fuse < 4 && blink, sz = clamp(d * 0.05, 0.9, 7);
      text.line('[%]', c.x, c.y + 0.45, c.z, Math.max(0.5, d * 0.022), HOT, { emis: 1.3 });
      text.line(String(Math.ceil(c.fuse)), c.x, c.y + 1.5 + sz * 0.55, c.z, sz, hot ? PALE : HOT, { emis: 1.7, pull: 2 });
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - time * 1.4; text.planar('*', [c.x + Math.cos(a) * 1.5, c.y + 0.12, c.z + Math.sin(a) * 1.5], [0, 1, 0], 0.7, hot ? PALE : HOT, 1.2, false); }
    }
    for (const s of this.sticks) {
      if (s.keg) continue;
      if (s.slam) {
        // where the maul will land: a ring that closes as it comes down
        const hot = s.fuse < 0.35 && blink, n = 22;
        for (let i = 0; i < n; i++) { const a = (i / n) * TAU + time * 0.8, rx = s.x + Math.cos(a) * s.r, rz = s.z + Math.sin(a) * s.r; text.planar(i % 2 ? '!' : 'v', [rx, g.land.heightAt(rx, rz) + 0.12, rz], [0, 1, 0], 0.9, hot ? PALE : RED, 1.2, false); }
        text.planar('X', [s.x, s.y + 0.12, s.z], [0, 1, 0], 1.5, hot ? PALE : RED, 1.3, false);
        continue;
      }
      const [x, y, z] = this.stickAt(s);
      text.glyph('!', x, y, z, Math.max(0.6, far(x, y, z) * 0.03), HOT, { emis: 1.5 });
      const left = Math.max(0, s.fuse + Math.max(0, s.fly)), hot = left < 0.5 && blink;
      for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU + time * 0.8; const rx = s.x + Math.cos(a) * s.r, rz = s.z + Math.sin(a) * s.r; text.planar(i % 2 ? '!' : '*', [rx, g.land.heightAt(rx, rz) + 0.12, rz], [0, 1, 0], 0.9, hot ? PALE : RED, 1.2, false); }
      text.glyph(String(Math.ceil(left)), s.x, s.y + 2.2, s.z, Math.max(1.2, far(s.x, s.y, s.z) * 0.05), hot ? PALE : HOT, { emis: 1.6 });
    }
    for (const b of this.bullets) {
      const sz = Math.max(0.34, far(b.x, b.y, b.z) * 0.02), col = b.team === 1 ? [1, 0.5, 0.2] : BLUE;
      text.glyph('*', b.x, b.y, b.z, sz, col, { emis: 2 });
    }
    for (const k of this.pickups) {
      const y = g.land.heightAt(k.x, k.z) + 0.7 + Math.sin(time * 4 + k.x) * 0.15;
      text.glyph(k.k === 'money' ? '$' : k.k === 'dynamite' ? '!' : k.k === 'bandage' ? '+' : ':', k.x, y, k.z, 0.55, k.k === 'money' ? [1, 0.85, 0.3] : k.k === 'bandage' ? [0.6, 1, 0.6] : PALE, { emis: 1.1 });
    }
    // a knife man winding up: the arc he is about to cut, dotted in red, filling in as he draws back
    for (const a of this.actors) {
      if (a.dead || a.k.ai !== 'melee' || a.state !== 'wind' || a.struck) continue;
      const f = g.swingPath(a, a.yaw, 'foeBlade', a.side || 1), k = clamp(1 - (a.t - 0.2) / 0.42, 0, 1), n = 13;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        if (u > k * 1.15) break;
        const [x, y, z] = f(u), hot = k > 0.75 && blink;
        text.glyph(i === 0 ? '*' : i % 2 ? '.' : "'", x, y, z, Math.max(0.36, far(x, y, z) * 0.024), hot ? PALE : RED, { emis: 0.6 + k * 1.2 });
      }
    }
    // what you have become, written small over your head
    const p = g.p, name = this.title();
    if (name && !p.dead && !g.busy) {
      const top = p.y + (p.mounted ? 3.05 : 2.2), d = far(p.x, top, p.z);
      text.line(name, p.x, top, p.z, clamp(d * 0.015, 0.2, 0.5), [0.62, 0.56, 0.44], { pull: 1 });
    }
    const tg = g.target;
    if (!tg) this.markOf = null;
    for (const a of this.actors) {
      if (a.dead || a.k.prop) continue;
      const top = a.y + (a.k.h || 1.85) * (a.k.scale && !a.k.h ? a.k.scale : 1) + 0.35, d = far(a.x, top, a.z), sz = clamp(d * 0.02, 0.24, 0.8);
      if (a.bang > 0) text.glyph('!', a.x, top + sz * 1.6, a.z, sz * 2.2, RED, { emis: 1.5 });
      if (a.team === 1 && (a.hp < a.max || a === tg) && !a.k.boss && d < 70) {
        const n = Math.min(8, a.max), f = Math.ceil((a.hp / a.max) * n), gh = Math.max(f, Math.min(n, Math.ceil(((a.hpShow ?? a.hp) / a.max) * n)));
        text.line('#'.repeat(f) + ' '.repeat(n - f), a.x, top, a.z, sz, [1, 0.35, 0.25], { emis: 0.3 });
        if (gh > f) text.line(' '.repeat(f) + '#'.repeat(gh - f) + ' '.repeat(n - gh), a.x, top, a.z, sz, PALE, { emis: 1.2 });
        text.line(' '.repeat(gh) + '-'.repeat(n - gh), a.x, top, a.z, sz, [0.4, 0.3, 0.26], {});
      }
      if (a.team === 0 && d < 40) text.line(a.name || 'deputy', a.x, top, a.z, sz, BLUE, {});
      if (a === tg) {
        // the mark closes in on whoever you choose, and opens a little each time you hit him
        if (this.markOf !== a) { this.markOf = a; this.markAt = time; }
        const open = 1 + 1.1 * Math.exp(-(time - this.markAt) * 13) + 0.35 * clamp(a.hitT / 0.16, 0, 1);
        const tall = a.k.h || 1.8 * (a.k.scale || 1), w = (a.k.mounted ? 1.7 : a.k.ai === 'beast' ? 1.0 : 0.8 * (a.k.scale || 1)) * open, cy = a.y + tall * 0.5, bs = clamp(d * 0.04, tall * 0.7, tall * 1.5);
        const em = 0.28 + 1.4 * Math.exp(-(time - this.markAt) * 9);
        text.glyph('[', a.x - cam.right[0] * w, cy, a.z - cam.right[2] * w, bs, PALE, { emis: em });
        text.glyph(']', a.x + cam.right[0] * w, cy, a.z + cam.right[2] * w, bs, PALE, { emis: em });
      }
    }
  }
}
