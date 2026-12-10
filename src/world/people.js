// People, typeset. One sculpted figure with an eleven-bone skeleton, dressed by options.
// The hips are the root; the chest turns and leans on them, and carries the head and arms.

import { Sculpt } from '../engine/sculpt.js';
import { FLAG } from '../engine/batch.js';
import { RAMP, G } from '../engine/atlas.js';
import { m4, srgb, TAU, clamp, lerp, smoothstep } from '../engine/math.js';
import { Springs, Drag, joint, hinge } from './motion.js';

const SOLID = FLAG.RAMP | FLAG.CONTOUR;
export const HB = { body: 0, head: 1, laU: 2, laL: 3, raU: 4, raL: 5, llU: 6, llL: 7, rlU: 8, rlL: 9, chest: 10 };
const HP = {
  body: [0, 0.95, 0], chest: [0, 1.1, 0], head: [0, 1.5, 0],
  laU: [0, 1.4, 0.24], laL: [0, 1.13, 0.27], raU: [0, 1.4, -0.24], raL: [0, 1.13, -0.27],
  llU: [0, 0.93, 0.1], llL: [0, 0.5, 0.11], rlU: [0, 0.93, -0.1], rlL: [0, 0.5, -0.11],
};

// Materials, as glyphs. A grain family picks strokes that follow the way the stuff runs on
// screen; 'round' takes the family's end-on ramp and is outlined in ( ). Skin is a family
// whose end-on slot is FIG_SKIN (round grain never reads the other four).
export const FAM = { cloth: RAMP.FIG_CH, hide: RAMP.FIG_HH, fur: RAMP.FIG_FH, skin: RAMP.FIG_SKIN - 4 };
const SILVER = srgb(0xd8dce4), GOLD = srgb(0xe8b84a), BRASS = srgb(0xc8963c);

// o: { skin, shirt, pants, boots, hair, hat: 'wide'|'bowler'|'bonnet'|null, hatCol, dress, apron,
//      coat, bandana, star, beard, duster, conchos, bandolier: 1 | 2, sledge, plate }  (colours are sRGB hex)
export function person(o = {}) {
  const s = new Sculpt();
  const c = (hex, d) => srgb(hex ?? d);
  const cloth = (col, bone, k = 0.04, extra = {}) => ({ color: col, fam: FAM.cloth, grain: 'axis', flags: SOLID, bone, k, ...extra });
  const skinCol = c(o.skin, 0xb9805a);
  // skin keeps a little of the light the sand throws back up, so a face reads even under a brim
  const skin = { color: skinCol, fam: FAM.skin, grain: 'round', flags: SOLID, bone: HB.head, k: 0.03, emis: 0.1 };
  const shirt = c(o.shirt, 0xb8ab90), pants = c(o.pants, 0x8a7458), boots = c(o.boots, 0x4a3424);
  // trunk
  s.cone([0, 0.96, 0], [0, 1.42, 0], 0.17, 0.2, cloth(shirt, HB.chest, 0.06));
  s.sphere([0, 0.95, 0], 0.175, cloth(pants, HB.body, 0.05, { grain: [0, 1, 0] }));
  // a gun belt: a dark band, and a buckle that catches the light. A concho belt is one row of
  // silver discs round the waist, O face on, turning to 0 and ( ) as the belt goes round.
  if (!o.dress && o.conchos) {
    s.cylinder([0, 0.98, 0], [0, 1.07, 0], 0.192, { color: SILVER, ramp: RAMP.FIG_LEATHER, flags: SOLID, bone: HB.body, k: 0.01, emis: 0.12, size: 0.95,
      rows: { fam: RAMP.WRAP_DISC_F, step: 0.08, from: 0.43, to: 0.57, mark: (row, k, x, y, z) => (x > 0.17 && Math.abs(z) < 0.04 ? { color: GOLD, emis: 0.3, size: 1.05 } : null) } });
  } else if (!o.dress) s.cylinder([0, 0.99, 0], [0, 1.06, 0], 0.188, { color: (x, y, z) => (x > 0.12 && Math.abs(z) < 0.06 ? [0.85, 0.62, 0.25] : srgb(0x2a1c14)), fam: FAM.hide, grain: 'ring', flags: SOLID, bone: HB.body, k: 0.01 });
  if (o.dress) {
    s.cone([0, 1.02, 0], [0, 0.12, 0], 0.2, 0.4, cloth(c(o.dress), HB.body, 0, { flags: SOLID | FLAG.SWAY, sway: (x, y) => Math.max(0, (0.9 - y) * 0.12) }));
  }
  if (o.coat) {
    s.cone([0, 1.44, 0], [0, 0.55, 0], 0.22, 0.33, cloth(c(o.coat), HB.chest, 0, { flags: SOLID | FLAG.SWAY, sway: (x, y) => Math.max(0, (1.2 - y) * 0.14) }));
  }
  if (o.duster) {
    // a long duster, open down the front: its folds are rows that fall from the shoulders to the
    // hem, crowding together where the coat turns away, so the cloth is drawn in its own lines
    s.lathe([0, 0, 0], [[0.3, 0], [0.3, 0.37], [0.62, 0.33], [1.0, 0.27], [1.46, 0.215], [1.46, 0]], cloth(c(o.duster), HB.chest, 0, {
      flags: SOLID | FLAG.SWAY, sway: (x, y) => Math.max(0, (1.2 - y) * 0.16),
      rows: { fam: RAMP.WRAP_FOLD_F, dir: 'rib', n: 26, step: 0.085, hMin: 0.31, hMax: 1.45, stagger: true },
    }));
    const p = s.prims[s.prims.length - 1], d0 = p.d;
    p.d = (x, y, z) => (x > 0 ? Math.max(d0(x, y, z), 0.07 + (1.46 - y) * 0.13 - Math.abs(z)) : d0(x, y, z));
  }
  if (o.apron) s.box([0.14, 1.02, 0], [0.06, 0.34, 0.17], 0.03, cloth(c(o.apron), HB.chest, 0, { grain: [0, 1, 0] }));
  if (o.star) s.sphere([0.2, 1.3, 0.09], 0.065, { color: [1.0, 0.8, 0.25], glyph: G('*'), flags: 0, bone: HB.chest, k: 0, emis: 0.5, size: 1.3 });
  // head: set half a cell over, so one column of the lattice runs down the middle of the face
  // and the eyes are a single " that catches the light under the brim
  const hz = 0.031;
  s.sphere([0.01, 1.62, hz], 0.125, skin);
  // (sized and placed to own exactly the one lattice cell at eye level on the front of the face)
  if (!o.res) s.sphere([0.08, 1.6275, hz], 0.06, { color: [0.95, 0.9, 0.78], glyph: G('"'), flags: FLAG.CONTOUR, bone: HB.head, k: 0, emis: 0.25 });
  if (o.hair !== null) s.sphere([-0.03, 1.66, hz], 0.125, { color: c(o.hair, 0x2a2019), fam: FAM.hide, grain: [0, -1, 0], flags: SOLID, bone: HB.head, k: 0.01 });
  if (o.beard) s.sphere([0.06, 1.54, hz], 0.095, { color: c(o.beard), fam: FAM.hide, grain: [0, -1, 0], flags: SOLID, bone: HB.head, k: 0.01 });
  if (o.bandana) {
    // a neckerchief: a band round the throat and its knot hanging over the chest
    const ban = cloth(c(o.bandana), HB.head, 0.02, { grain: 'ring', size: 0.85 });
    s.cone([0.02, 1.53, 0], [0.02, 1.45, 0], 0.105, 0.135, ban);
    // (the knot hangs loose: it lifts and trails when you run)
    s.ellipsoid([0.15, 1.4, 0], [0.07, 0.1, 0.075], { ...ban, bone: HB.chest, grain: [0, 1, 0], flags: SOLID | FLAG.SWAY, sway: 0.05 });
  }
  const hatCol = c(o.hatCol, 0x3a2a1e);
  // the brim's strokes run round it, so it is drawn as an ellipse; the crown is dense felt
  // (set a size smaller than the rest, so the brim's sorts do not crowd the face beneath them)
  const brim = { color: hatCol, fam: FAM.cloth, grain: 'ring', flags: SOLID, bone: HB.head, k: 0.02, size: 0.78 };
  const band = [Math.min(1, hatCol[0] * 2.4 + 0.03), Math.min(1, hatCol[1] * 2.0 + 0.02), Math.min(1, hatCol[2] * 1.6 + 0.01)];
  const felt = { color: hatCol, ramp: RAMP.FIG_FELT, flags: SOLID, bone: HB.head, k: 0.02 };
  // a crown is set in rows that wind round it and spiral in over the top into the crease, like
  // the rounds of a plaited hat; the lowest round is the band (silver conchos on a hard man's hat)
  const crown = { ...felt, size: 0.62,
    rows: { fam: RAMP.WRAP_LINE_F, spiral: true, pitch: 0.052, step: 0.05,
      mark: (row, k) => (row === 0 ? (o.conchos && k % 2 ? { fam: RAMP.WRAP_DISC_F, color: SILVER, emis: 0.15 } : { color: band }) : null) } };
  if (o.hat === 'wide') {
    s.cylinder([0, 1.7, 0], [0, 1.78, 0], 0.29, brim);
    s.lathe([0, 1.765, 0], [[0, 0], [0, 0.138], [0.08, 0.133], [0.15, 0.122], [0.168, 0.085], [0.152, 0.04], [0.14, 0]], crown);
  } else if (o.hat === 'bowler') {
    s.cylinder([0, 1.71, 0], [0, 1.78, 0], 0.19, brim);
    s.sphere([0, 1.79, 0], 0.13, crown);
  } else if (o.hat === 'bonnet') {
    s.sphere([-0.03, 1.66, 0], 0.16, felt);
    s.cylinder([0.02, 1.6, 0], [0.1, 1.7, 0], 0.17, brim);
  }
  // limbs
  for (const [z, u, l] of [[1, HB.laU, HB.laL], [-1, HB.raU, HB.raL]]) {
    s.cone([0, 1.41, 0.24 * z], [0, 1.13, 0.27 * z], 0.075, 0.065, cloth(shirt, u));
    s.cone([0, 1.13, 0.27 * z], [0.03, 0.88, 0.27 * z], 0.065, 0.06, cloth(shirt, l));
    s.sphere([0.03, 0.84, 0.27 * z], 0.065, { ...skin, color: skinCol, bone: l });
  }
  // iron: it hangs along the forearm, so it points where the arm points
  const iron = { color: srgb(0x2c2c32), fam: FAM.hide, grain: 'axis', flags: SOLID, k: 0.01 };
  const grip = srgb(0x5a3a22);
  if (o.gun) { s.capsule([0.04, 0.82, -0.27], [0.07, 0.56, -0.27], 0.04, { ...iron, bone: HB.raL }); s.capsule([0.04, 0.84, -0.27], [-0.05, 0.8, -0.27], 0.04, { ...iron, color: grip, bone: HB.raL }); }
  if (o.gun2) s.capsule([0.04, 0.82, 0.27], [0.07, 0.56, 0.27], 0.04, { ...iron, bone: HB.laL });
  if (o.rifle) { s.capsule([0.0, 1.0, -0.27], [0.08, 0.22, -0.27], 0.035, { ...iron, bone: HB.raL }); s.capsule([0.0, 1.05, -0.27], [-0.03, 1.22, -0.27], 0.05, { ...iron, color: grip, bone: HB.raL }); }
  if (o.blade) s.cone([0.04, 0.82, -0.27], [0.1, 0.5, -0.27], 0.035, 0.012, { color: srgb(0xc8ccd4), fam: FAM.cloth, grain: 'axis', flags: SOLID, k: 0, bone: HB.raL, emis: 0.12 });
  // a spike maul: a long ash handle and an iron head, swung from the right hand
  if (o.sledge) {
    s.capsule([0.03, 0.9, -0.27], [0.12, 0.16, -0.27], 0.03, { color: srgb(0xb39874), fam: FAM.cloth, grain: 'axis', flags: SOLID, k: 0, bone: HB.raL });
    s.box([0.13, 0.12, -0.27], [0.1, 0.075, 0.17], 0.02, { color: srgb(0x53535a), ramp: RAMP.METAL_IRON, flags: SOLID, k: 0, bone: HB.raL, emis: 0.06 });
  }
  // boiler plate strapped to the left forearm: riveted iron, held between him and you
  if (o.plate) s.box([0.13, 1.0, 0.33], [0.035, 0.36, 0.25], 0.02, { color: srgb(0x6a6a72), ramp: RAMP.METAL_IRON, flags: SOLID, k: 0, bone: HB.laL, emis: 0.05 });
  if (!o.dress) {
    for (const [z, u, l] of [[1, HB.llU, HB.llL], [-1, HB.rlU, HB.rlL]]) {
      s.cone([0, 0.93, 0.1 * z], [0, 0.5, 0.11 * z], 0.095, 0.08, cloth(pants, u, 0.05));
      s.cone([0, 0.5, 0.11 * z], [0, 0.1, 0.11 * z], 0.075, 0.065, cloth(pants, l));
      s.capsule([0, 0.06, 0.11 * z], [0.13, 0.05, 0.11 * z], 0.07, { color: boots, ramp: RAMP.FIG_LEATHER, flags: SOLID, bone: l, k: 0.02 });
    }
  }
  // bandoliers: brass cartridges standing in a row on a leather strap that wraps the chest from
  // shoulder to hip, each round a | across the strap, following it round the body
  for (let b = 0; b < (o.bandolier || 0); b++) {
    const sd = b ? -1 : 1;
    const sash = (t) => { const a = t * TAU; return [0.27 * Math.cos(a), 1.2 + 0.17 * Math.sin(a) * sd + (b ? 0.015 : 0), 0.27 * Math.sin(a)]; };
    s.strip(sash, { color: srgb(0x3a2416), ramp: RAMP.FIG_LEATHER, fam: FAM.hide, grain: 'along', flags: SOLID, bone: HB.chest, step: 0.07, lift: 0.02, size: 0.75 });
    s.strip(sash, { color: BRASS, fam: RAMP.WRAP_SHELL_H, grain: 'across', flags: SOLID | FLAG.TWO_SIDED, bone: HB.chest, step: 0.042, lift: 0.045, size: 0.62, emis: 0.18 });
  }
  return s.bake({ res: o.res ?? 0.062, clipY: 0.0, seed: o.seed ?? 5 });
}

// ------------------------------------------------------------------ motion
//
// A figure is posed from what it is doing, never from a clip: where it is going and how fast,
// which way it faces, what its hands are busy with. Its Rig remembers enough (a stride, a bank
// of springs) for that to come out as movement: weight leaning into a run and back against a
// stop, hips that turn toward a sidestep while the shoulders stay on the target, a gun that
// comes up with a little overshoot, a head that finds whoever it is watching, a blow that rocks
// the body the way the bullet was going.

const C = { ru: 0, rl: 1, lu: 2, ll: 3, ab: 4, cp: 5, ct: 6, hy: 7, hp: 8, hip: 9, lf: 10, ls: 11, g: 12, run: 13, tuck: 14, sit: 15,
  kp: 16, kr: 17, swR: 18, swL: 19, rho: 20, lax: 21, laz: 22, limp: 23, crouch: 24, drop: 25 };

export class Rig {
  constructor(seed = 0) {
    this.s = new Springs(28);
    this.seed = seed;
    this.phase = (seed * 0.37) % 1; // the stride: 0 and 0.5 are a foot coming down
    this.half = this.phase < 0.5 ? 0 : 1;
    this.yaw = null; this.yawRate = 0; this.back = false;
    this.step = 0; // set to 1 or 2 on the frame a foot lands (which foot); whoever uses it clears it
    this.g = 0; // 0 standing .. 1 striding
    this.drag = new Drag(0.4, 0.05);
  }
  // A blow. (wx, wz) is the way it was travelling, in the world: the body rocks with it.
  kick(wx, wz, k = 1) {
    const y = this.yaw || 0, c = Math.cos(y), s = Math.sin(y), l = Math.hypot(wx, wz) || 1;
    this.s.kick(C.kp, ((wx * c - wz * s) / l) * 5.2 * k);
    this.s.kick(C.kr, ((wx * s + wz * c) / l) * 5.2 * k);
  }
  // Coming down out of a roll or off a horse: the knees take it.
  land(k = 1) { this.s.kick(C.drop, -1.7 * k); }
}

const LOOSE = new Rig();
let _th = 0, _kn = 0;
// one leg's place in the stride. s: 0 the heel comes down, 0.5 the toe leaves
function leg(s, amp, kneeK, g, run) {
  _th = amp * Math.cos(TAU * s) + g * run * 0.13;
  _kn = s >= 0.5 ? -kneeK * Math.sin(Math.PI * Math.pow((s - 0.5) * 2, 0.75)) : -g * (0.07 + 0.2 * run) * Math.sin(TAU * s);
}

// q: { vx, vz (world, m/s), yaw (facing), time, seed, gesture: 'talk'|'work'|'boo'|'sit'|'aim'|'aim2'|'long'|
//      'slash'|'throw'|'reload'|'cheer'|'tip'|null, act 0..1 (through a blow or a throw), recoil, flinch, tuck (rolling),
//      look (where the head would like to face, off the nose; undefined: it wanders), crouch (kneeling to work),
//      dead (seconds since) }
// rig: the figure's own Rig (without one the pose is of the moment, as it used to be); dt: the frame
export function posePerson(bones, q, rig, dt = 0) {
  if (!rig) { rig = LOOSE; rig.s.fresh = true; rig.yaw = null; rig.back = false; }
  const S = rig.s, t = q.time + (q.seed || 0) * 7.3;
  const yaw = q.yaw || 0, vx = q.vx || 0, vz = q.vz || 0, speed = Math.hypot(vx, vz);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const vf = vx * cy - vz * sy, vs = vx * sy + vz * cy; // along the nose, and across it
  const dead = q.dead || 0, sitting = q.gesture === 'sit' && !dead;
  const moving = speed > 0.35 && !q.tuck && !dead && !sitting;
  if (rig.yaw === null) rig.yaw = yaw;
  const dyaw = Math.atan2(Math.sin(yaw - rig.yaw), Math.cos(yaw - rig.yaw));
  rig.yaw = yaw;
  if (dt > 0) rig.yawRate += (clamp(dyaw / dt, -8, 8) - rig.yawRate) * Math.min(1, dt * 7);

  // ---- the stride. The hips turn toward the way you are going (as far as hips turn); past that
  // the legs swing across; past that again you are walking backwards, and the stride runs in reverse.
  const alpha = moving ? Math.atan2(-vs, vf) : 0;
  rig.back = moving && Math.abs(alpha) > (rig.back ? 1.75 : 2.15);
  const dir = rig.back ? -1 : 1;
  const legYaw = rig.back ? alpha - Math.sign(alpha) * Math.PI : alpha;
  const hipWant = clamp(legYaw, -0.85, 0.85) * (q.stiff ? 0.4 : 1);
  const hip = S.to(C.hip, hipWant, 11, 0.85, dt);
  const rho = S.to(C.rho, clamp(legYaw - hipWant, -1.2, 1.2), 13, 1, dt);
  const g = S.to(C.g, moving ? clamp(speed / 1.3, 0, 1) : 0, 13, 1, dt);
  const run = S.to(C.run, moving ? smoothstep(2.4, 5.0, speed) : 0, 9, 1, dt);
  rig.g = g;
  if (moving && dt > 0) {
    rig.phase = (rig.phase + dir * (0.85 + 0.17 * speed) * dt + 1) % 1;
    const half = rig.phase < 0.5 ? 0 : 1;
    if (half !== rig.half) { rig.half = half; if (g > 0.6) rig.step = (half === 0) === (dir > 0) ? 1 : 2; }
  }
  const ph = TAU * rig.phase, cph = Math.cos(ph), sph = Math.sin(ph), idle = 1 - g;
  const tk = S.to(C.tuck, q.tuck ? 1 : 0, 30, 1, dt);
  const sitW = S.to(C.sit, sitting ? 1 : 0, 6, 1, dt);
  const cw = S.to(C.crouch, dead ? 0 : q.crouch || 0, 8, 0.75, dt);
  const lp = S.to(C.limp, dead ? 1 : 0, 9, 0.7, dt);
  const ease = (1 - tk) * (1 - sitW) * (1 - cw) * (1 - lp); // how much of the standing figure is left

  // ---- lean: into the way you go, into speeding up and back against a stop, and into a turn
  const lax = S.to(C.lax, vf, 5, 1, dt), laz = S.to(C.laz, vs, 5, 1, dt); // (how fast you were going a moment ago)
  const base = g * (0.04 + 0.13 * run) / Math.max(speed, 0.5);
  let ax = (vf - lax) * 0.03, az = (vs - laz) * 0.03;
  const al = Math.hypot(ax, az); if (al > 0.2) { ax *= 0.2 / al; az *= 0.2 / al; }
  const lf = S.to(C.lf, (moving ? vf * base : 0) + ax, 9, 0.75, dt);
  const ls = S.to(C.ls, (moving ? vs * base : 0) + az + clamp(-rig.yawRate * speed * 0.011, -0.17, 0.17), 9, 0.75, dt);

  // ---- what the hands are busy with. These are targets: the springs carry the arms to them.
  let ru = 0.02, rl = 0.14, lu = 0.02, ll = 0.14, ab = 0.075, swR = 1, swL = 1, wA = 15, zA = 0.6;
  let oRu = 0, oRl = 0, oLu = 0, oLl = 0; // quick work laid over the springs
  let cpT = 0, hpT = 0;
  const ge = dead ? null : q.gesture, rc = q.recoil || 0;
  if (ge === 'talk') {
    // hands that talk never keep the same beat twice
    ru = 0.62 + 0.3 * Math.sin(t * 2.1) * Math.sin(t * 0.83 + 1.3); rl = 1.0 + 0.3 * Math.sin(t * 3.4 + 0.7);
    lu = 0.16 + 0.13 * Math.sin(t * 1.3 + 2); ll = 0.45 + 0.22 * Math.sin(t * 1.9);
    swR = swL = 0; wA = 9; zA = 0.7; hpT = 0.05 * Math.sin(t * 2.6); cpT = -0.03 + 0.03 * Math.sin(t * 1.7);
  } else if (ge === 'work') { ru = 1.25; oRu = 0.75 * Math.sin(t * 6.5); rl = 0.55; lu = 0.5; ll = 0.7; swR = swL = 0; cpT = -0.1 - 0.09 * Math.sin(t * 6.5 - 0.5); hpT = -0.12; }
  else if (ge === 'boo') { ru = 2.7; lu = 2.7; oRu = 0.3 * Math.sin(t * 16); oLu = 0.3 * Math.cos(t * 16); rl = ll = 0.2; swR = swL = 0; ab = 0.3; }
  else if (ge === 'sit') { ru = lu = 0.5; rl = ll = 0.6; swR = swL = 0; }
  else if (ge === 'aim') { ru = 1.5; rl = 0.06; lu = 0.3; ll = 0.55; swR = 0; swL = 0.35; ab = 0; wA = 19; zA = 0.55; oRu = rc * 0.5; }
  else if (ge === 'aim2') { ru = lu = 1.5; rl = ll = 0.06; swR = swL = 0; ab = 0; wA = 19; zA = 0.55; oRu = oLu = rc * 0.4; }
  else if (ge === 'long') { ru = 1.45; rl = 0.1; lu = 1.2; ll = 0.5; swR = swL = 0; ab = 0; wA = 17; zA = 0.6; oRu = rc * 0.3; oLu = rc * 0.2; hpT = -0.05; }
  else if (ge === 'slash' || ge === 'throw') {
    // back, and then through: the body winds up behind the arm and follows it down
    const a = q.act || 0, up = a < 0.55;
    ru = up ? 0.5 + 2.3 * (a / 0.55) : 2.8 - 2.6 * ((a - 0.55) / 0.45); rl = 0.3; lu = 0.4; ll = 0.6; swR = 0; swL = 0.3; wA = 60; zA = 1;
    cpT = up ? 0.13 * (a / 0.55) : 0.13 - 0.38 * ((a - 0.55) / 0.45);
  } else if (ge === 'reload') { ru = 0.75; rl = 1.45; lu = 0.75; ll = 1.5; oRl = 0.1 * Math.sin(t * 14); oLl = 0.1 * Math.cos(t * 12); swR = swL = 0; ab = 0; wA = 14; hpT = -0.2; cpT = -0.06; }
  else if (ge === 'cheer') { ru = 2.9; rl = 0.1; swR = 0; ab = 0.2; }
  else if (ge === 'tip') { ru = 1.7; rl = 1.75; swR = 0; ab = 0.05; wA = 13; zA = 0.7; hpT = -0.14; } // two fingers to the brim
  if (dead) { ru = 2.0; lu = 1.6; rl = 0.5; ll = 0.75; ab = 0.5; swR = swL = 0; wA = 7; zA = 0.35; }
  const aRu = S.to(C.ru, ru, wA, zA, dt), aRl = S.to(C.rl, rl, wA, zA, dt), aLu = S.to(C.lu, lu, wA, zA, dt), aLl = S.to(C.ll, ll, wA, zA, dt);
  const aAb = S.to(C.ab, ab, 12, 0.7, dt) * (1 - tk);
  const fR = S.to(C.swR, swR, 10, 1, dt), fL = S.to(C.swL, swL, 10, 1, dt), free = 0.5 * (fR + fL);
  // arms swing against the legs, and fold at the elbow as a walk becomes a run
  const armA = g * (0.3 + 0.3 * run), armC = Math.cos(ph - 0.25), breathe = Math.sin(t * 1.5);
  let RU = aRu + oRu + fR * (armA * armC - idle * 0.03 * Math.sin(t * 1.1)), RL = aRl + oRl + fR * g * (0.12 + run * (0.9 + 0.22 * armC));
  let LU = aLu + oLu + fL * (-armA * armC + idle * 0.03 * Math.sin(t * 1.1)), LL = aLl + oLl + fL * g * (0.12 + run * (0.9 - 0.22 * armC));
  if (tk > 0.001) { RU = lerp(RU, 0.9, tk); RL = lerp(RL, 1.6, tk); LU = lerp(LU, 0.9, tk); LL = lerp(LL, 1.6, tk); }

  // ---- legs
  const amp = g * (0.4 + 0.34 * run) * (rig.back ? 0.7 : 1) * (1 - 0.3 * Math.min(1, Math.abs(rho))), kneeK = g * (0.7 + 0.95 * run);
  const shift = Math.sin(t * 0.43 + (q.seed || 0) * 3) * idle * ease; // standing, the weight goes from one leg to the other
  leg(rig.phase, amp, kneeK, g, run);
  let thL = _th + 0.05 * Math.max(0, -shift), knL = _kn - 0.11 * Math.max(0, -shift);
  leg((rig.phase + 0.5) % 1, amp, kneeK, g, run);
  let thR = _th + 0.05 * Math.max(0, shift), knR = _kn - 0.11 * Math.max(0, shift);
  if (sitW > 0.001) { thL = lerp(thL, 1.35, sitW); knL = lerp(knL, -1.35, sitW); thR = lerp(thR, 1.3, sitW); knR = lerp(knR, -1.3, sitW); }
  if (cw > 0.001) { thL += cw * 1.25; knL -= cw * 1.95; thR -= cw * 0.15; knR -= cw * 1.45; } // one knee down
  if (tk > 0.001) { thL = lerp(thL, 1.5, tk); knL = lerp(knL, -1.9, tk); thR = lerp(thR, 1.4, tk); knR = lerp(knR, -1.8, tk); }
  if (lp > 0.001) { thL += lp * 0.3; knL -= lp * 0.55; thR -= lp * 0.06; knR -= lp * 0.22; }

  // ---- hips: the root. They rise and fall twice a stride, roll toward the leg that is in the
  // air, and turn with the leg that is coming forward.
  const drop = S.to(C.drop, 0, 13, 0.42, dt);
  const rootY = g * Math.cos(2 * ph) * (-0.022 * (1 - run) + 0.05 * run) + clamp(drop, -0.3, 0.1) - 0.42 * sitW - 0.43 * cw;
  const hipRoll = g * 0.045 * sph + 0.028 * shift;
  const hipTurn = g * (0.07 + 0.05 * run) * cph;
  joint(bones, HB.body, -1, HP.body, -lf * 0.35 + idle * 0.012 * Math.sin(t * 1.3) * ease - tk * 0.5 + lp * 0.1, hip + hipTurn, ls * 0.35 + hipRoll);
  bones[13] += rootY; bones[14] += 0.02 * shift;

  // ---- chest: it leans the rest of the way, breathes, cancels the hips so the shoulders stay
  // where the figure is facing, and takes what hits it
  const kp = clamp(S.to(C.kp, 0, 11, 0.3, dt), -0.5, 0.5), kr = clamp(S.to(C.kr, 0, 11, 0.3, dt), -0.5, 0.5);
  const cp = S.to(C.cp, cpT, wA > 30 ? 40 : 13, 0.75, dt);
  const chRz = -lf * 0.65 + cp + idle * 0.018 * breathe * ease + (q.flinch || 0) * 0.13 - kp + rc * (ge === 'long' ? 0.09 : 0.05) - tk * 0.35 - cw * 0.38 + lp * 0.12;
  const chRy = -hip * 0.9 + S.to(C.ct, 0, 12, 0.8, dt) - hipTurn * 2.1 * (0.3 + 0.7 * free);
  const chRx = ls * 0.65 - hipRoll * 1.35 + kr;
  joint(bones, HB.chest, HB.body, HP.chest, chRz, chRy, chRx);

  // ---- head: it stays level whatever the body does, and turns to what it is watching
  const wander = idle * ease * 0.32 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 2);
  const hy = S.to(C.hy, q.look !== undefined && !dead ? clamp(q.look, -1.25, 1.25) : wander, 7, 0.75, dt) - (hip + hipTurn + chRy) * 0.85;
  const hp = S.to(C.hp, hpT, 9, 0.7, dt) + lf * 0.5 + idle * 0.035 * Math.sin(t * 0.8) * ease + g * 0.025 * Math.cos(2 * ph + 0.6) + kp * 0.45 + (q.flinch || 0) * 0.08 - tk * 0.3 + lp * 0.35;
  joint(bones, HB.head, HB.chest, HP.head, hp, hy, -chRx * 0.6);

  // ---- limbs. The legs swing about an axis turned to the way you are going.
  const sr = Math.sin(rho), cr = Math.cos(rho);
  hinge(bones, HB.llU, HB.body, HP.llU, thL, sr, 0, cr); hinge(bones, HB.llL, HB.llU, HP.llL, knL, sr, 0, cr);
  hinge(bones, HB.rlU, HB.body, HP.rlU, thR, sr, 0, cr); hinge(bones, HB.rlL, HB.rlU, HP.rlL, knR, sr, 0, cr);
  const sh = idle * 0.012 * breathe * ease; // the shoulders lift a little with each breath
  joint(bones, HB.laU, HB.chest, HP.laU, LU, 0, -aAb - sh); joint(bones, HB.laL, HB.laU, HP.laL, LL);
  joint(bones, HB.raU, HB.chest, HP.raU, RU, 0, aAb + sh); joint(bones, HB.raL, HB.raU, HP.raL, RL);

  if (rig !== LOOSE) rig.drag.update(vx, vz, dt);
  S.fresh = false;
}
