// Motion: the layer between what a figure is doing and where its bones are.
//
// A pose used to be a formula of the moment, so every change of mind was a jump cut. Here each
// figure keeps a small bank of damped springs. What it wants (a raised gun, a lean, a turn of
// the head) is only ever a target; the springs carry the body there, overshoot a little where a
// body would, and settle. Hits and landings are kicks to those same springs.

import { m4, clamp } from '../engine/math.js';

const _r = m4.create();

// A bank of springs, integrated implicitly: stable at any frame time, however long.
export class Springs {
  constructor(n) { this.x = new Float32Array(n); this.v = new Float32Array(n); this.fresh = true; }
  // move channel i toward target: omega is how fast (rad/s), zeta how damped (1 = no overshoot)
  to(i, target, omega, zeta, dt) {
    if (this.fresh || dt <= 0) { if (this.fresh) { this.x[i] = target; this.v[i] = 0; } return this.x[i]; }
    const x = this.x[i], v = this.v[i];
    const f = 1 + 2 * dt * zeta * omega, hoo = dt * omega * omega, hhoo = dt * hoo, inv = 1 / (f + hhoo);
    this.x[i] = (f * x + dt * v + hhoo * target) * inv;
    this.v[i] = (v + hoo * (target - x)) * inv;
    return this.x[i];
  }
  kick(i, dv) { this.v[i] += dv; }
}

// A joint: rotate about a pivot, first about x, then z, then y (roll, then swing, then twist).
// parent < 0 writes the bone as it stands (a root).
const _a = m4.create(), _b = m4.create();
export function joint(bones, i, parent, pivot, rz, ry = 0, rx = 0) {
  m4.rotationAbout(_a, pivot, 0, 0, 1, rz);
  if (rx) { m4.rotationAbout(_b, pivot, 1, 0, 0, rx); m4.mul(_a, _a, _b); }
  if (ry) { m4.rotationAbout(_b, pivot, 0, 1, 0, ry); m4.mul(_a, _b, _a); }
  const out = bones.subarray(i * 16, i * 16 + 16);
  if (parent < 0) out.set(_a); else m4.mul(out, bones.subarray(parent * 16, parent * 16 + 16), _a);
}
// A hinge about any axis in the parent's rest frame (a leg that swings the way you are going).
export function hinge(bones, i, parent, pivot, angle, ax, ay, az) {
  m4.rotationAbout(_a, pivot, ax, ay, az, angle);
  const out = bones.subarray(i * 16, i * 16 + 16);
  if (parent < 0) out.set(_a); else m4.mul(out, bones.subarray(parent * 16, parent * 16 + 16), _a);
}

// A body going down: slowly at first and then all at once, one small bounce, then still.
export function fallAngle(t, T = 0.42) {
  const u = t / T;
  if (u < 1) return 1.5 * u * u;
  const b = (t - T) / 0.22;
  return b < 1 ? 1.5 - 0.12 * Math.sin(Math.PI * b) : 1.5;
}
// ...and which way: (dx, dz) is where the head ends up, in the world. Writes rotation only.
export function fallModel(m, yaw, t, dx, dz, T) {
  const l = Math.hypot(dx, dz) || 1;
  m4.rotation(m, dz / l, 0, -dx / l, fallAngle(t, T));
  m4.rotation(_r, 0, 1, 0, yaw);
  m4.mul(m, m, _r);
}

// Cloth and hair trail what carries them, and swing on past when it stops. drag is a spring
// of its own, in the world; the shader moves each loose glyph by drag times its own slack.
export class Drag {
  constructor(gain = 0.4, lift = 0.05) { this.s = new Springs(3); this.out = new Float32Array(3); this.gain = gain; this.lift = lift; }
  update(vx, vz, dt, max = 3.2) {
    const s = this.s, sp = Math.hypot(vx, vz);
    const x = s.to(0, -vx * this.gain, 8.5, 0.32, dt), z = s.to(2, -vz * this.gain, 8.5, 0.32, dt), y = s.to(1, sp * this.lift, 6, 0.6, dt);
    s.fresh = false;
    const l = Math.hypot(x, z), k = l > max ? max / l : 1;
    this.out[0] = x * k; this.out[1] = clamp(y, 0, max * 0.3); this.out[2] = z * k;
    return this.out;
  }
}
