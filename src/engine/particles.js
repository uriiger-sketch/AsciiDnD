// Two kinds of moving glyphs.
//
//  Particles - simulated on the CPU, a few thousand at most: fire, embers, smoke, dust kicked
//              up by hooves, waterfall spray. Flexible; each has its own life and glyph sequence.
//  Weather   - stateless, tens of thousands, positions computed in the vertex shader from the
//              instance id and the clock: rain streaks, splash rings, blowing dust, fireflies.

import { Program } from './gl.js';
import { COMMON, HEADER, GLYPH_FS, GLYPH_FX } from './glsl.js';
import { G } from './atlas.js';

const P_STRIDE = 12; // floats: pos3, size, color3, alpha, glyph, rot, stretch, pad

const PVS = COMMON + GLYPH_FX + `
layout(location = 0) in vec4 a_ps;   // pos, size
layout(location = 1) in vec4 a_col;  // rgb (HDR), alpha
layout(location = 2) in vec4 a_g;    // glyph, lit (0/1), unused, unused
out vec2 v_uv; flat out vec4 v_gl; flat out vec3 v_ink; flat out vec2 v_fx;
void main(){
  vec3 P = a_ps.xyz; float hW = a_ps.w;
  vec3 col = a_col.rgb;
  if (a_g.y > 0.5) { float sh; col *= irradiance(P, vec3(0.0, 1.0, 0.0), 1.0, sh) * EXPOSURE; }
  float fog = fogAmount(P);
  col = mix(col, fogTint(normalize(P - u_camPos.xyz)) * (a_g.y > 0.5 ? 1.0 : 0.0), fog) * a_col.a;
  vec2 c = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1) - 0.5);
  vec3 wp = P + u_camRight.xyz * (c.x * hW * ASPECT) + u_camUp.xyz * (c.y * hW);
  gl_Position = u_viewProj * vec4(wp, 1.0);
  v_uv = vec2(c.x + 0.5, 0.5 - c.y);
  v_gl = vec4(a_g.x, a_g.x, 0.0, 0.03);
  v_ink = col;
  v_fx = glyphFx(hW * FOCAL / max(gl_Position.w, 0.01));
}`;
const PFS = HEADER + GLYPH_FS + `
flat in vec3 v_ink; out vec4 o;
void main(){ float a = glyphAlpha(); if (a < 0.004) discard; o = vec4(v_ink * a, a); }`;

export class Particles {
  constructor(gl, max = 6000) {
    this.gl = gl;
    this.max = max;
    this.n = 0;
    // simulation state
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.kind = new Array(max);
    this.seed = new Float32Array(max);
    this.scale = new Float32Array(max);
    this.data = new Float32Array(max * P_STRIDE);
    this.prog = new Program(gl, 'particles', PVS, PFS);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    this.addCount = 0; // additive particles are packed first
    this.trails = new Trails(gl, this.prog);
  }

  // kind: { glyphs: [layer...], colors: [[r,g,b,a] ...] over life, size: [start, end], gravity, drag, wind, lit, additive }
  emit(kind, x, y, z, vx, vy, vz, life, scale = 1) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.age[i] = 0; this.kind[i] = kind; this.seed[i] = Math.random(); this.scale[i] = scale;
  }

  update(dt, engine) {
    const { pos, vel, life, age, kind, seed, scale } = this;
    const e = engine.atmo.env, wd = engine.atmo.windDir, ws = e.wind * 6;
    const land = engine.land;
    let n = this.n;
    for (let i = 0; i < n; ) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        n--;
        pos.copyWithin(i * 3, n * 3, n * 3 + 3); vel.copyWithin(i * 3, n * 3, n * 3 + 3);
        life[i] = life[n]; age[i] = age[n]; kind[i] = kind[n]; seed[i] = seed[n]; scale[i] = scale[n];
        continue;
      }
      const k = kind[i];
      const dr = Math.exp(-k.drag * dt);
      vel[i * 3] = (vel[i * 3] - wd[0] * ws * k.wind) * dr + wd[0] * ws * k.wind;
      vel[i * 3 + 1] = vel[i * 3 + 1] * dr - k.gravity * dt;
      vel[i * 3 + 2] = (vel[i * 3 + 2] - wd[1] * ws * k.wind) * dr + wd[1] * ws * k.wind;
      if (k.turb) {
        const t = engine.time * 3 + seed[i] * 40;
        vel[i * 3] += Math.sin(t * 1.3 + pos[i * 3 + 1]) * k.turb * dt;
        vel[i * 3 + 2] += Math.cos(t * 1.7 + pos[i * 3 + 1] * 1.3) * k.turb * dt;
      }
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (k.bounce) {
        const h = land.heightAt(pos[i * 3], pos[i * 3 + 2]) + 0.05;
        if (pos[i * 3 + 1] < h) { pos[i * 3 + 1] = h; vel[i * 3 + 1] *= -0.3; }
      }
      i++;
    }
    this.n = n;
    // pack: additive first, then lit/alpha
    const d = this.data;
    let w = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const k = kind[i];
        if ((k.additive ? 0 : 1) !== pass) continue;
        const t = age[i] / life[i];
        const cs = k.colors, ct = t * (cs.length - 1), ci = Math.min(cs.length - 2, ct | 0), cf = ct - ci;
        const a = cs[ci], b = cs[ci + 1];
        const o = w * P_STRIDE;
        d[o] = pos[i * 3]; d[o + 1] = pos[i * 3 + 1]; d[o + 2] = pos[i * 3 + 2];
        d[o + 3] = (k.size[0] + (k.size[1] - k.size[0]) * t) * scale[i];
        d[o + 4] = a[0] + (b[0] - a[0]) * cf; d[o + 5] = a[1] + (b[1] - a[1]) * cf; d[o + 6] = a[2] + (b[2] - a[2]) * cf;
        d[o + 7] = a[3] + (b[3] - a[3]) * cf;
        const gl2 = k.glyphs;
        if (k.steps) { const st = k.steps[Math.min(k.steps.length - 1, (t * k.steps.length) | 0)]; d[o + 8] = st[((seed[i] * 7919) | 0) % st.length]; }
        else d[o + 8] = k.sequence ? gl2[Math.min(gl2.length - 1, (t * gl2.length) | 0)] : gl2[(seed[i] * gl2.length) | 0];
        d[o + 9] = k.lit ? 1 : 0;
        w++;
      }
      if (pass === 0) this.addCount = w;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * P_STRIDE);
    this.trails.update(engine);
  }

  // lit dust and smoke belong with the ink (lighten blend)
  ink() {
    this.trails.ink();
    const m = this.n - this.addCount;
    if (m <= 0) return;
    const gl = this.gl;
    this.prog.use();
    gl.bindVertexArray(this.vao);
    // instanced attributes with an offset: rebind pointers at the first non-additive particle
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, this.addCount * P_STRIDE * 4 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, i * 16);
  }
  light() {
    this.trails.light();
    if (!this.addCount) return;
    const gl = this.gl;
    this.prog.use();
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.addCount);
  }
}

// --- trails ---------------------------------------------------------------------------------
//
// Motion is drawing. A trail is ink flicked across the page: a ribbon of glyphs laid along a path
// in the world, each one picked by the way the path runs on screen (- / | \), with sparks of
// * + . ' thrown off it. Every point of the path carries the moment it was drawn, so a ribbon
// tapers and cools from its head back to its tail by itself. A path can be pushed as the thing
// that draws it moves (a bullet, a roll), or laid down in advance and drawn out over time (the arc
// of a blade, a muzzle's star): points stamped in the future are not there yet.

const DIR = [G('-'), G('/'), G('|'), G('\\')];
// a screen direction (pixels, y up) to the stroke that follows it; the glyph cell is 2:3, so a
// slash stands at about 56 degrees
function dirGlyph(dx, dy) {
  let a = Math.atan2(dy, dx);
  if (a < 0) a += Math.PI;
  return a < 0.4 || a > 2.74 ? DIR[0] : a < 1.2 ? DIR[1] : a < 1.94 ? DIR[2] : DIR[3];
}
const hash1 = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

// fade: seconds a point stays drawn; size: glyph height (m), px: minimum height per metre of
// distance; gap: spacing along the path in glyph heights; spark: share of glyphs thrown off as
// sparks (their steps through life in `sparks`), scatter: how far they fly (glyph heights), rise:
// how fast they climb (m/s); head: the glyph at the newest point; cols: [r,g,b,a] over life;
// add: drawn as light (additive) rather than lit ink.
const sp = (...a) => a.map((s) => [...s].map(G));
const HOTSPARK = sp('*', '*+', "+'", ".'", '.');
export const TRAIL = {
  blade: { fade: 0.42, size: 0.36, px: 0.019, gap: 0.6, spark: 0.45, scatter: 1.3, rise: 0.5, head: '*', taper: 0.5, sparks: HOTSPARK, add: 1,
    cols: [[4.2, 3.0, 1.5, 1], [3.4, 1.55, 0.42, 1], [1.8, 0.5, 0.08, 0.75], [0.45, 0.09, 0.02, 0]] },
  fist: { fade: 0.18, size: 0.3, px: 0.017, gap: 0.62, spark: 0.1, scatter: 0.6, rise: 0, taper: 0.5, sparks: sp('*', '+', '.'), add: 1,
    cols: [[2.4, 2.2, 1.8, 0.9], [1.4, 1.1, 0.8, 0.5], [0.35, 0.22, 0.14, 0]] },
  foeBlade: { fade: 0.4, size: 0.36, px: 0.019, gap: 0.6, spark: 0.4, scatter: 1.2, rise: 0.4, head: '*', taper: 0.5, sparks: HOTSPARK, add: 1,
    cols: [[4.4, 1.5, 0.8, 1], [3.4, 0.6, 0.25, 1], [1.4, 0.15, 0.05, 0.7], [0.35, 0.03, 0.02, 0]] },
  // your shot: a hot line drawn out from the muzzle, cooling from the muzzle end
  shot: { fade: 0.16, size: 0.28, px: 0.015, gap: 0.62, spark: 0.06, scatter: 0.5, rise: 0, taper: 0.65, sparks: sp('+', '.'), add: 1,
    cols: [[3.6, 3.0, 1.9, 1], [2.4, 1.4, 0.5, 0.8], [0.9, 0.34, 0.08, 0.35], [0.25, 0.08, 0.02, 0]] },
  // theirs, in flight: short tails behind slow bullets
  foeShot: { fade: 0.14, size: 0.3, px: 0.017, gap: 0.6, spark: 0, taper: 0.7, add: 1,
    cols: [[3.0, 1.45, 0.55, 1], [2.0, 0.66, 0.18, 0.8], [0.7, 0.16, 0.04, 0]] },
  allyShot: { fade: 0.14, size: 0.3, px: 0.017, gap: 0.6, spark: 0, taper: 0.7, add: 1,
    cols: [[1.5, 2.2, 3.2, 1], [0.7, 1.2, 2.1, 0.8], [0.15, 0.3, 0.7, 0]] },
  rifle: { fade: 0.32, size: 0.32, px: 0.017, gap: 0.62, spark: 0.08, scatter: 0.6, rise: 0.2, taper: 0.6, sparks: sp('+', '.'), add: 1,
    cols: [[4, 3.3, 2.1, 1], [2.8, 1.3, 0.42, 0.85], [1.1, 0.3, 0.06, 0.4], [0.25, 0.05, 0.02, 0]] },
  // the star round a muzzle: short spokes, gone in a blink
  spoke: { fade: 0.08, size: 0.3, px: 0.018, gap: 0.55, spark: 0, taper: 0.3, add: 1,
    cols: [[4.5, 3.8, 2.2, 1], [3.2, 1.6, 0.45, 0.8], [0.9, 0.25, 0.04, 0]] },
  // a struck blow: a burst of spokes where the blade lands
  impact: { fade: 0.15, size: 0.3, px: 0.017, gap: 0.55, spark: 0.2, scatter: 0.8, rise: 0, taper: 0.4, sparks: sp('*', '+', '.'), add: 1,
    cols: [[4.6, 2.6, 1.3, 1], [3, 0.85, 0.25, 0.8], [0.7, 0.1, 0.03, 0]] },
  // a lit fuse turning through the air: sparks, cooling to ash
  fuse: { fade: 0.6, size: 0.3, px: 0.017, gap: 0.5, spark: 0.6, scatter: 1.4, rise: 0.7, head: '*', taper: 0.4, sparks: sp('*', '*+', "+'", ".'", '.'), add: 1,
    cols: [[4.2, 2.7, 0.9, 1], [3, 1.1, 0.2, 0.9], [1, 0.3, 0.08, 0.5], [0.2, 0.15, 0.12, 0]] },
  // speed: a body moving faster than it should leaves itself drawn behind it (lit like dust)
  blur: { fade: 0.34, size: 0.38, px: 0.018, gap: 0.6, spark: 0.18, scatter: 0.9, rise: 0.3, taper: 0.45, sparks: sp('~', '-', '.'), lit: 1,
    cols: [[1.0, 0.92, 0.76, 0.95], [0.85, 0.72, 0.54, 0.6], [0.62, 0.52, 0.38, 0]] },
  dust: { fade: 0.65, size: 0.42, px: 0.018, gap: 0.62, spark: 0.55, scatter: 1.6, rise: 0.9, taper: 0.1, sparks: sp('~', '~-', '.,', '.'), lit: 1,
    cols: [[0.7, 0.55, 0.38, 0.9], [0.64, 0.5, 0.34, 0.6], [0.58, 0.46, 0.33, 0]] },
};

export class Trails {
  constructor(gl, prog, max = 3200) {
    this.gl = gl;
    this.prog = prog;
    this.max = max;
    this.list = [];
    this.engine = null;
    this.data = new Float32Array(max * P_STRIDE);
    this.n = 0;
    this.addCount = 0;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
  }
  get now() { return this.engine ? this.engine.time : 0; }

  // a ribbon you extend as the thing that draws it moves. o: { tint: [r,g,b], scale }
  start(kind, o = {}) {
    const r = { kind, pts: [], live: true, seed: Math.random() * 977, tint: o.tint || null, scale: o.scale || 1, size: 0, gap: 0 };
    if (this.list.length < 500) this.list.push(r);
    return r;
  }
  push(r, x, y, z, t = this.now) {
    if (!r) return;
    const P = r.pts, q = P[P.length - 1];
    let s = 0;
    if (q) {
      const d = Math.hypot(x - q.x, y - q.y, z - q.z);
      if (d < 0.02) { q.t = Math.max(q.t, t); return; }
      s = q.s + d;
    }
    P.push({ x, y, z, t, s, sx: 0, sy: 0, ok: false });
  }
  end(r) { if (r) r.live = false; }
  // a path laid down in advance: f(u) -> [x, y, z], drawn from u = 0 to 1 over dur seconds
  arc(kind, f, dur, n = 16, o = {}) {
    const r = this.start(kind, o), t0 = this.now + (o.delay || 0);
    for (let i = 0; i <= n; i++) { const u = i / n, p = f(u); this.push(r, p[0], p[1], p[2], t0 + (o.ease ? o.ease(u) : u) * dur); }
    r.live = false;
    return r;
  }
  line(kind, x0, y0, z0, x1, y1, z1, dur, o = {}) {
    return this.arc(kind, (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u], dur, 2, o);
  }
  // spokes flung out from a point across the picture: a drawn flash
  burst(kind, x, y, z, n, len, o = {}) {
    const cam = this.engine && this.engine.cam;
    if (!cam) return;
    const R = cam.right, U = cam.up, a0 = Math.random() * 6.283, in0 = o.inner ?? 0.2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.283 + (Math.random() - 0.5) * 0.5, l = len * (0.6 + 0.6 * Math.random());
      const dx = R[0] * Math.cos(a) + U[0] * Math.sin(a), dy = R[1] * Math.cos(a) + U[1] * Math.sin(a), dz = R[2] * Math.cos(a) + U[2] * Math.sin(a);
      this.line(kind, x + dx * l * in0, y + dy * l * in0, z + dz * l * in0, x + dx * l, y + dy * l, z + dz * l, o.dur ?? 0.03, o);
    }
  }

  update(engine) {
    this.engine = engine;
    const now = engine.time, cam = engine.cam, M = cam.viewProj, eye = cam.eye, W = (engine.w || 2) * 0.5, H = (engine.h || 2) * 0.5;
    // retire what has cooled
    let live = 0;
    for (const r of this.list) {
      const P = r.pts, fade = r.kind.fade;
      while (P.length > 2 && now - P[1].t > fade) P.shift();
      // (a ribbon still open but no longer fed, say by a fight torn down, cools all the same)
      if (P.length && now - P[P.length - 1].t < (r.live ? fade + 2 : fade)) this.list[live++] = r;
    }
    this.list.length = live;
    const d = this.data, max = this.max;
    let w = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (const r of this.list) {
        const k = r.kind, P = r.pts;
        if ((k.add ? 0 : 1) !== pass || P.length < 2) continue;
        if (!r.size) {
          const q = P[0], dist = Math.hypot(q.x - eye[0], q.y - eye[1], q.z - eye[2]);
          r.size = Math.max(k.size, dist * k.px) * r.scale;
          r.gap = r.size * k.gap;
        }
        for (const q of P) {
          const cw = M[3] * q.x + M[7] * q.y + M[11] * q.z + M[15];
          q.ok = cw > 0.05;
          if (q.ok) { q.sx = ((M[0] * q.x + M[4] * q.y + M[8] * q.z + M[12]) / cw) * W; q.sy = ((M[1] * q.x + M[5] * q.y + M[9] * q.z + M[13]) / cw) * H; }
        }
        const gap = r.gap, cs = k.cols, sparks = k.sparks, tint = r.tint;
        let i = 0;
        const sEnd = P[P.length - 1].s;
        for (let kk = Math.ceil(P[0].s / gap); kk * gap <= sEnd + 1e-6 && w < max; kk++) {
          const s = kk * gap;
          while (i < P.length - 2 && P[i + 1].s < s) i++;
          const a = P[i], b = P[i + 1];
          const f = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
          const age = now - (a.t + (b.t - a.t) * f);
          if (age < 0 || age >= k.fade) continue;
          const u = age / k.fade, h = hash1(kk + r.seed), h2 = hash1(kk * 1.7 + r.seed + 3.1);
          let x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f;
          let g, sz = r.size * (1 - u * k.taper), spark = false;
          if (k.head && age < 0.03) { g = G(k.head); sz *= 1.3; }
          else if (h < k.spark) {
            spark = true;
            const st = sparks[Math.min(sparks.length - 1, (u * sparks.length) | 0)];
            g = st[(h2 * st.length) | 0];
            sz *= 0.8;
            // thrown off the line, and drifting
            const sc = k.scatter * r.size * u, h3 = hash1(kk * 2.3 + r.seed + 7.7);
            x += (h2 - 0.5) * sc; y += (h3 - 0.5) * sc + k.rise * age; z += (hash1(kk * 3.1 + r.seed) - 0.5) * sc;
          } else g = a.ok && b.ok ? dirGlyph(b.sx - a.sx, b.sy - a.sy) : DIR[0];
          const ct = u * (cs.length - 1), ci = Math.min(cs.length - 2, ct | 0), cf = ct - ci, c0 = cs[ci], c1 = cs[ci + 1];
          const flick = spark ? 0.7 + 0.6 * h2 : 1;
          const o = w * P_STRIDE;
          d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = sz;
          d[o + 4] = (c0[0] + (c1[0] - c0[0]) * cf) * (tint ? tint[0] : 1) * flick;
          d[o + 5] = (c0[1] + (c1[1] - c0[1]) * cf) * (tint ? tint[1] : 1) * flick;
          d[o + 6] = (c0[2] + (c1[2] - c0[2]) * cf) * (tint ? tint[2] : 1) * flick;
          d[o + 7] = c0[3] + (c1[3] - c0[3]) * cf;
          d[o + 8] = g; d[o + 9] = k.lit ? 1 : 0;
          w++;
        }
      }
      if (pass === 0) this.addCount = w;
    }
    this.n = w;
    if (!w) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, w * P_STRIDE);
  }
  ink() {
    const m = this.n - this.addCount;
    if (m <= 0) return;
    const gl = this.gl;
    this.prog.use();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, this.addCount * P_STRIDE * 4 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m);
    for (let i = 0; i < 3; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, P_STRIDE * 4, i * 16);
  }
  light() {
    if (!this.addCount) return;
    const gl = this.gl;
    this.prog.use();
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.addCount);
  }
}

const gl_ = (s) => [...s].map(G);
const steps = (...a) => a.map(gl_); // per stage of life, the glyphs a particle may wear
export const KIND = {
  flame: { glyphs: gl_('@'), steps: steps('#@', '&%', '()', ')(', '^(', '^)', '"\'', '\'.'), colors: [[2.6, 2.2, 1.3, 1], [2.4, 1.2, 0.25, 1], [1.7, 0.42, 0.06, 0.9], [0.5, 0.08, 0.02, 0]], size: [0.8, 0.34], gravity: -3.4, drag: 1.2, wind: 0.25, turb: 5 },
  ember: { glyphs: gl_("*+.'"), colors: [[3.0, 1.4, 0.3, 1], [2.4, 0.7, 0.1, 1], [1.2, 0.2, 0.03, 0]], size: [0.22, 0.14], gravity: -1.1, drag: 0.6, wind: 0.6, turb: 7, additive: true },
  smoke: { glyphs: gl_('~'), steps: steps('&%', '()', ')(', '~(', '~)', '~', '-~', '.'), colors: [[0.5, 0.42, 0.36, 0], [0.42, 0.4, 0.4, 0.5], [0.34, 0.34, 0.36, 0.3], [0.3, 0.3, 0.32, 0]], size: [0.35, 1.5], gravity: -1.0, drag: 0.5, wind: 1.0, turb: 2, lit: true },
  dust: { glyphs: gl_('.,:;*%'), colors: [[0.62, 0.48, 0.33, 0.0], [0.62, 0.48, 0.33, 0.85], [0.6, 0.47, 0.34, 0]], size: [0.25, 0.85], gravity: -0.25, drag: 2.2, wind: 0.5, turb: 1.5, lit: true },
  spray: { glyphs: gl_(".'*+:"), colors: [[1.0, 1.2, 1.4, 0.9], [0.8, 1.0, 1.25, 0.6], [0.6, 0.8, 1.0, 0]], size: [0.3, 0.6], gravity: 2.2, drag: 1.2, wind: 0.4, turb: 2, lit: true },
  tracer: { glyphs: gl_('*+'), colors: [[7, 6, 3.4, 1], [3.5, 2.2, 0.8, 0.7], [1, 0.4, 0.1, 0]], size: [0.36, 0.1], gravity: 0, drag: 0, wind: 0, additive: true },
  muzzle: { glyphs: gl_('*+x#*'), colors: [[9, 8, 5, 1], [5, 2.5, 0.6, 0.7], [1, 0.3, 0.05, 0]], size: [0.95, 0.25], gravity: 0, drag: 7, wind: 0, additive: true },
  chips: { glyphs: gl_("',`/\\"), colors: [[0.85, 0.7, 0.48, 1], [0.75, 0.6, 0.42, 1], [0.6, 0.5, 0.35, 0]], size: [0.24, 0.16], gravity: 9, drag: 0.5, wind: 0.1, lit: true, bounce: true },
  blood: { glyphs: gl_('.,:'), colors: [[0.8, 0.07, 0.05, 1], [0.6, 0.05, 0.04, 1], [0.4, 0.03, 0.02, 0]], size: [0.22, 0.14], gravity: 9, drag: 0.8, wind: 0, lit: true, bounce: true },
  fireball: { glyphs: gl_('@'), steps: steps('@#', '#&', '&%', '%*', '()', '*+', '+.'), colors: [[10, 9, 6, 1], [8, 4, 0.9, 1], [3, 0.9, 0.1, 0.8], [0.6, 0.15, 0.03, 0]], size: [1.7, 0.8], gravity: -2.6, drag: 2.6, wind: 0.2, turb: 5, additive: true },
  shock: { glyphs: gl_('()oO'), colors: [[6, 5, 3.6, 0.9], [2.2, 1.6, 1.0, 0.5], [0.5, 0.4, 0.3, 0]], size: [0.6, 1.0], gravity: 0, drag: 3.2, wind: 0, additive: true },
  soot: { glyphs: gl_('~'), steps: steps('@#', '&%', '()', ')(', '~(', '~)', '~-', '.'), colors: [[0.22, 0.2, 0.18, 0], [0.17, 0.16, 0.16, 0.85], [0.15, 0.15, 0.16, 0.5], [0.12, 0.12, 0.13, 0]], size: [0.8, 3.2], gravity: -1.7, drag: 0.6, wind: 1, turb: 2, lit: true },
  coin: { glyphs: gl_('$'), colors: [[4, 3.2, 0.8, 1], [3, 2.4, 0.5, 1], [2, 1.5, 0.3, 0]], size: [0.5, 0.3], gravity: -2.4, drag: 1, wind: 0, additive: true },
  heal: { glyphs: gl_('+'), colors: [[1.5, 4, 1.8, 1], [1, 3, 1.2, 0.8], [0.4, 1.5, 0.5, 0]], size: [0.4, 0.25], gravity: -2.2, drag: 1.5, wind: 0, additive: true },
  // spent brass: it tumbles out, rings on the ground, and lies there a moment
  brass: { glyphs: gl_("',`'"), colors: [[2.6, 1.9, 0.6, 1], [1.5, 1.05, 0.3, 1], [1.0, 0.7, 0.22, 1], [0.7, 0.5, 0.18, 0]], size: [0.2, 0.17], gravity: 11, drag: 0.5, wind: 0, lit: true, bounce: true },
  // the thread of smoke a barrel gives off after it has spoken
  wisp: { glyphs: gl_('~'), steps: steps("'", '~', ')', '(', '~', '.'), colors: [[0.75, 0.72, 0.68, 0], [0.6, 0.58, 0.56, 0.5], [0.45, 0.45, 0.46, 0.28], [0.36, 0.36, 0.38, 0]], size: [0.16, 0.55], gravity: -0.9, drag: 1.4, wind: 0.8, turb: 2.2, lit: true },
  spark: { glyphs: gl_('*+x'), colors: [[4, 3.6, 2.4, 1], [3, 1.6, 0.4, 0.8], [1, 0.3, 0.05, 0]], size: [0.2, 0.1], gravity: 9, drag: 0.4, wind: 0.1, additive: true, bounce: true },
};

// A campfire: flames, embers, a column of smoke.
export function emitFire(P, f, dt, wind) {
  const s = f.size, [x, y, z] = f.pos;
  f.acc = (f.acc || 0) + dt;
  const rate = 1 / (70 * s);
  while (f.acc > rate) {
    f.acc -= rate;
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 0.6 * s;
    P.emit(KIND.flame, x + Math.cos(a) * r, y + 0.1 + Math.random() * 0.2, z + Math.sin(a) * r, (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 1.9, (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.6, s * (0.75 + 0.6 * (1 - r / (0.6 * s))));
    if (Math.random() < 0.09) P.emit(KIND.ember, x + Math.cos(a) * r, y + 0.5, z + Math.sin(a) * r, (Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 2.5, s);
    if (Math.random() < 0.06) P.emit(KIND.smoke, x + (Math.random() - 0.5) * 0.3, y + 1.3, z + (Math.random() - 0.5) * 0.3, 0, 1.0 + Math.random() * 0.6, 0, 4 + Math.random() * 3, s);
  }
}

// --- stateless weather ---------------------------------------------------------------------

const WVS = COMMON + GLYPH_FX + `
uniform int u_mode;        // 0 rain, 1 splash rings, 2 blowing dust, 3 fireflies, 4 waterfall, 5 spray mist, 6 written mist, 7 the air
uniform float u_amount;
uniform vec4 u_a;          // mode parameters
uniform vec4 u_b;
out vec2 v_uv; flat out vec4 v_gl; flat out vec3 v_ink; flat out vec2 v_fx;

// a quad whose long axis follows a world-space segment on screen
void streak(vec3 p0, vec3 p1, float widthK, float minPx, out float lenPx){
  vec4 c0 = u_viewProj * vec4(p0, 1.0), c1 = u_viewProj * vec4(p1, 1.0);
  if (c0.w < 0.3 || c1.w < 0.3) { gl_Position = CULL; lenPx = 0.0; return; }
  vec2 a = c0.xy / c0.w;
  vec2 axis = (c1.xy / c1.w - a) * u_viewport.xy * 0.5;
  float len = max(length(axis), minPx);
  vec2 ad = normalize(axis + vec2(0.0, 1e-4));
  vec2 c = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1));
  vec2 px = ad * (c.y * len) + vec2(ad.y, -ad.x) * (c.x * min(len * ASPECT * widthK, u_lod.w * 2.2));
  gl_Position = vec4((a + px * u_viewport.zw * 2.0) * c0.w, c0.z, c0.w);
  v_uv = vec2(c.x + 0.5, 1.0 - c.y);
  lenPx = len;
}
void billboard(vec3 P, float hW){
  vec2 c = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1) - 0.5);
  gl_Position = u_viewProj * vec4(P + u_camRight.xyz * (c.x * hW * ASPECT) + u_camUp.xyz * (c.y * hW), 1.0);
  v_uv = vec2(c.x + 0.5, 0.5 - c.y);
  v_fx = glyphFx(hW * FOCAL / max(gl_Position.w, 0.01));
}
vec3 pointLights(vec3 p){
  vec3 c = vec3(0.0);
  int nl = int(u_counts.x);
  for (int i = 0; i < nl; i++) {
    vec3 L = u_lightPos[i].xyz - p; float d2 = dot(L, L), r2 = u_lightPos[i].w * u_lightPos[i].w;
    if (d2 < r2) { float att = 1.0 - d2 / r2; c += u_lightCol[i].rgb * (att * att / (1.0 + d2 * 0.09)); }
  }
  return c + u_flash.w * vec3(0.7, 0.8, 1.0) * 1.2;
}

void main(){
  vec3 h = hash3(ivec3(gl_InstanceID, u_mode, 17));
  vec3 h2 = hash3(ivec3(gl_InstanceID, 91, u_mode));
  float t = TIME;
  v_gl = vec4(0.0); v_ink = vec3(0.0); v_fx = vec2(0.1, 2.0); v_uv = vec2(0.0);
  if (h.z > u_amount) { gl_Position = CULL; return; }

  if (u_mode == 0) {
    // rain: a box of drops that follows the camera and wraps
    vec3 box = vec3(70.0, 46.0, 70.0);
    vec3 vel = vec3(u_wind.x * u_wind.z * 9.0, -24.0 - h2.x * 6.0, u_wind.y * u_wind.z * 9.0);
    vec3 centre = u_camPos.xyz + u_camFwd.xyz * 24.0;
    vec3 p = vec3(h.x, h.y, h2.y) * box + vel * t;
    p = mod(p - centre + box * 0.5, box) + centre - box * 0.5;
    float gh = textureLod(u_th, p.xz * u_world.y + 0.5, 0.0).x;
    if (p.y < gh || (u_b.z > 0.0 && distance(p.xz, u_b.xy) > u_b.z)) { gl_Position = CULL; return; }
    float len;
    streak(p, p - vel * (0.028 + 0.02 * h2.z), 0.5, 5.0, len);
    v_gl = vec4(h2.z < 0.7 ? ${G('|')}.0 : h2.z < 0.85 ? ${G('!')}.0 : ${G(':')}.0, 0.0, 0.0, -0.02);
    vec3 amb = (u_ambSky.rgb * 1.6 + u_sunColor.rgb * u_sunDir.w * 0.4) * EXPOSURE + pointLights(p) * EXPOSURE;
    v_ink = vec3(0.5, 0.6, 0.78) * amb * (0.22 + 0.3 * h2.x);
    v_fx = glyphFx(min(len, u_lod.w * 2.2 / (ASPECT * 0.5)));
  } else if (u_mode == 1) {
    // splash rings where drops land: . o O ( ) then gone
    float period = 0.55 + h.x * 0.5;
    float ph = t / period + h.y * 7.0;
    float cyc = floor(ph), f = fract(ph);
    vec3 hc = hash3(ivec3(gl_InstanceID, int(cyc), 5));
    vec2 snap = floor(u_camPos.xz / 16.0) * 16.0;
    vec2 xz = snap + (hc.xy - 0.5) * 110.0 + u_camFwd.xz * 26.0;
    if (u_b.z > 0.0 && distance(xz, u_b.xy) > u_b.z) { gl_Position = CULL; return; }
    Terr T = terrainAt(xz);
    vec3 p = vec3(xz.x, max(T.h, T.water) + 0.05, xz.y);
    float d = distance(p, u_camPos.xyz);
    // a ring lying on the ground: an o, flattened by the angle you see the ground at
    float hW = max(0.3 + f * 0.7, u_lod.x * d * 1.3);
    float flat_ = clamp(abs(u_camPos.y - p.y) / max(d, 0.1), 0.22, 1.0);
    vec2 cq = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1) - 0.5);
    gl_Position = u_viewProj * vec4(p + u_camRight.xyz * (cq.x * hW * ASPECT * 1.6) + u_camUp.xyz * (cq.y * hW * flat_), 1.0);
    v_uv = vec2(cq.x + 0.5, 0.5 - cq.y);
    v_fx = glyphFx(hW * flat_ * FOCAL / max(gl_Position.w, 0.01));
    v_gl = vec4(f < 0.18 ? ${G("'")}.0 : f < 0.45 ? ${G('.')}.0 : ${G('o')}.0, 0.0, 0.0, -0.05 - f * 0.08);
    vec3 amb = (u_ambSky.rgb * 1.8 + u_sunColor.rgb * u_sunDir.w * 0.5) * EXPOSURE + pointLights(p) * EXPOSURE;
    v_ink = vec3(0.6, 0.7, 0.85) * amb * (1.0 - f) * 0.7;
  } else if (u_mode == 2) {
    // dust and sand running along the ground with the wind
    vec3 box = vec3(140.0, 9.0, 140.0);
    vec3 w = vec3(u_wind.x, 0.0, u_wind.y) * (6.0 + u_wind.z * 16.0) * (0.6 + 0.8 * h2.x);
    vec3 centre = vec3(u_camPos.x, 0.0, u_camPos.z) + vec3(u_camFwd.x, 0.0, u_camFwd.z) * 45.0;
    vec3 p = vec3(h.x, 0.0, h.y) * box + w * t;
    p = mod(p - centre + box * 0.5, box) + centre - box * 0.5;
    float gh = textureLod(u_th, p.xz * u_world.y + 0.5, 0.0).x;
    p.y = gh + 0.15 + h2.y * h2.y * box.y + sin(t * 2.0 + h2.z * 30.0) * 0.3;
    float d = distance(p, u_camPos.xyz);
    float len;
    streak(p, p + normalize(w) * max(0.5, u_lod.x * d * 2.2), 0.6, 4.0, len);
    v_gl = vec4(h2.z < 0.4 ? ${G('-')}.0 : h2.z < 0.7 ? ${G('~')}.0 : h2.z < 0.9 ? ${G('.')}.0 : ${G("'")}.0, 0.0, 0.0, -0.03);
    float sh; vec3 irr = irradiance(p, vec3(0.0, 1.0, 0.0), 1.0, sh);
    v_ink = vec3(0.9, 0.74, 0.52) * irr * EXPOSURE * (0.7 + 0.8 * h2.x);
    v_fx = glyphFx(len);
  } else if (u_mode == 3) {
    // fireflies drifting over wet ground
    vec2 home = u_a.xy + (h.xy - 0.5) * u_a.z;
    vec3 p = vec3(home.x + sin(t * 0.5 + h2.x * 20.0) * 3.0, 0.0, home.y + cos(t * 0.4 + h2.y * 20.0) * 3.0);
    p.y = textureLod(u_th, p.xz * u_world.y + 0.5, 0.0).x + 0.6 + 1.6 * h2.z + sin(t * 0.9 + h.x * 9.0) * 0.5;
    float d = distance(p, u_camPos.xyz);
    float blink = pow(max(sin(t * (1.2 + h2.x * 1.5) + h.y * 40.0), 0.0), 6.0);
    billboard(p, max(0.3, u_lod.x * d * 1.2));
    v_gl = vec4(${G('*')}.0, 0.0, 0.0, 0.0);
    v_ink = vec3(1.6, 2.2, 0.5) * blink * NIGHT;
    if (blink * NIGHT < 0.02) gl_Position = CULL;
  } else if (u_mode == 4) {
    // the falls: glyphs in free fall from the lip (u_a.xyz) to the pool (u_b.y), width u_a.w
    float drop = u_a.y - u_b.y;
    float T = sqrt(2.0 * drop / 9.81) * (1.0 + 0.25 * h2.x);
    float f = fract(t / T + h.x * 13.0);
    float fall = f * f * drop;
    vec2 side = vec2(-u_b.z, u_b.x);          // across the lip
    vec3 p = u_a.xyz + vec3(side.x, 0.0, side.y) * ((h.y - 0.5) * u_a.w * (1.0 + f * 0.5))
           + vec3(u_b.x, 0.0, u_b.z) * (-(1.0 + (12.0 + 5.0 * h2.y) * f));
    p.y = u_a.y - fall;
    float speed = 2.0 * f * drop / T;
    float d = distance(p, u_camPos.xyz);
    float len;
    streak(p, p + vec3(0.0, max(0.5, min(speed * 0.05, 2.2)) + u_lod.x * d, 0.0), 0.62, 5.0, len);
    v_gl = vec4(h2.z < 0.45 ? ${G('|')}.0 : h2.z < 0.65 ? ${G('!')}.0 : h2.z < 0.8 ? ${G('l')}.0 : h2.z < 0.92 ? ${G('1')}.0 : ${G(':')}.0, 0.0, 0.0, 0.0);
    float sh; vec3 irr = irradiance(p, normalize(vec3(-u_b.x, 0.6, -u_b.z)), 0.6, sh);
    v_ink = vec3(0.62, 0.8, 0.95) * irr * EXPOSURE * (0.55 + 0.6 * h2.x) * (0.5 + 0.7 * f);
    v_fx = glyphFx(len);
  } else if (u_mode == 6) {
    // Written mist: strata of ~ - = lying across the low country, drifting with the air. They are
    // anchored in the world and only appear where the air is already thick, so they read as the
    // haze itself, drawn.
    vec3 box = vec3(520.0, 1.0, 520.0);
    vec3 centre = vec3(u_camPos.x, 0.0, u_camPos.z) + vec3(u_camFwd.x, 0.0, u_camFwd.z) * 190.0;
    vec3 p = vec3(h.x, 0.0, h.y) * box + vec3(u_wind.x, 0.0, u_wind.y) * (t * (0.6 + u_wind.z * 1.8));
    p = mod(p - centre + box * 0.5, box) + centre - box * 0.5;
    float gh = textureLod(u_th, p.xz * u_world.y + 0.5, 0.0).x;
    float band = floor(h2.y * 4.0);                       // four layers: the mist lies in sheets
    p.y = gh + 1.0 + band * (3.0 + 5.0 * u_a.y) + h2.z * 1.5;
    float d = distance(p, u_camPos.xyz);
    float fog = fogAmount(p);
    float vis = smoothstep(45.0, 120.0, d) * (1.0 - smoothstep(0.55, 0.9, fog)) * (0.3 + fog);
    if (vis < 0.02) { gl_Position = CULL; return; }
    vec3 side = normalize(vec3(-u_wind.y, 0.0, u_wind.x) + vec3(u_camRight.x, 0.0, u_camRight.z) * 1.6);
    float L = (4.0 + 10.0 * h2.x) * (1.0 + d * 0.012);
    float len;
    streak(p - side * L * 0.5, p + side * L * 0.5, 0.45, 6.0, len);
    v_gl = vec4(h2.z < 0.45 ? ${G('~')}.0 : h2.z < 0.8 ? ${G('-')}.0 : ${G('=')}.0, 0.0, 0.0, -0.05);
    // lit like any pale thing in the open, then lost into the haze behind it
    float sh; vec3 irr = irradiance(p, vec3(0.0, 1.0, 0.0), 1.0, sh);
    vec3 v = normalize(p - u_camPos.xyz);
    vec3 lit = vec3(0.78, 0.8, 0.86) * irr * EXPOSURE * 0.55;
    v_ink = mix(lit, fogTint(v) * 1.05, 0.35 + fog * 0.5) * (vis * u_a.x);
    v_fx = glyphFx(min(len, u_lod.w * 2.2 / (ASPECT * 0.45)));
  } else if (u_mode == 7) {
    // The air: small constellations of glyphs adrift - cottonwood fluff and seed down by day,
    // dandelion clocks in the meadow below the falls, motes like snow on cold nights, ash and
    // sparks where a fire lights them. Each cluster belongs to a cell of the world and crosses it
    // on the wind, so they are anchored and sparse, never a layer over the picture.
    const float CELL = 7.0;
    const int GRID = 22;
    int cid = gl_InstanceID >> 2, mem = gl_InstanceID & 3;
    ivec2 base = ivec2(floor((u_camPos.xz + u_camFwd.xz * 34.0) / CELL)) - GRID / 2;
    ivec2 cell = base + ivec2(cid % GRID, cid / GRID);
    vec3 hc = hash3(ivec3(cell, 4711)), hc2 = hash3(ivec3(cell.y + 77, cell.x - 31, 1913));
    vec2 anchor = (vec2(cell) + 0.5) * CELL;
    float meadow = u_b.z > 0.0 ? 1.0 - smoothstep(u_b.z * 0.45, u_b.z, distance(anchor, u_b.xy)) : 0.0;
    Terr T0 = terrainAt(anchor);
    float green = smoothstep(0.15, 0.6, T0.mask.r);
    float patch_ = smoothstep(0.3, 0.75, noise4(anchor * 0.0047 + 0.19).g * 0.7 + noise4(anchor * 0.021).b * 0.3);
    float dens = u_a.x * (0.25 + 0.75 * patch_) * (0.45 + 0.55 * green) + meadow * 0.55;
    if (hc.z > dens || T0.water - T0.h > 0.3) { gl_Position = CULL; return; }
    // the pattern: o*o, . * ., a loose tumble of three, or one alone
    float night = u_a.y;
    int pat = hc2.x < (0.32 + meadow * 0.4) * (1.0 - night * 0.5) ? 1 : hc2.x < 0.62 ? 2 : hc2.x < 0.8 ? 3 : 0;
    int n = pat == 0 ? 1 : pat == 3 ? 4 : 3;
    if (mem >= n) { gl_Position = CULL; return; }
    // across the cell on the wind, with a slow sway; on cold nights, falling
    float spd = 0.35 + 0.9 * u_wind.z + 0.4 * hc2.y;
    vec2 drift = u_wind.xy * (t * spd) + vec2(sin(t * 0.21 + hc.x * 30.0), cos(t * 0.17 + hc.y * 30.0)) * 1.6;
    vec2 q = hc.xy + drift / CELL, fr = fract(q);
    vec2 xz = (vec2(cell) + fr) * CELL;
    float edge = min(min(fr.x, 1.0 - fr.x), min(fr.y, 1.0 - fr.y));
    float gh = textureLod(u_th, xz * u_world.y + 0.5, 0.0).x;
    float fallH = 3.6, fall = fract(hc2.z * 7.0 - t * (0.1 + 0.12 * hc2.y) / fallH);
    float y = mix(0.9 + 2.4 * hc2.y + sin(t * 0.6 + hc.x * 20.0) * 0.3, 0.8 + fall * fallH, night * step(0.55, hc2.z));
    vec3 p = vec3(xz.x, gh + y, xz.y);
    float d = distance(p, u_camPos.xyz);
    float hW = max(0.17, u_lod.x * d * 1.5);
    float vis = smoothstep(0.0, 0.14, edge) * (1.0 - smoothstep(48.0, 72.0, d)) * smoothstep(1.5, 4.0, d);
    if (night * step(0.55, hc2.z) > 0.5) vis *= smoothstep(0.0, 0.12, fall) * smoothstep(1.0, 0.8, fall);
    if (vis < 0.02) { gl_Position = CULL; return; }
    // members sit side by side on the picture, as they would in a line of type
    float m = float(mem);
    vec3 off = pat == 1 ? u_camRight.xyz * ((m - 1.0) * hW * ASPECT * 1.1)
             : pat == 2 ? u_camRight.xyz * ((m - 1.0) * hW * ASPECT * 1.7) + u_camUp.xyz * (abs(m - 1.0) * hW * 0.12)
             : pat == 3 ? (hash3(ivec3(cell, mem + 9)) - 0.5) * vec3(1.6, 1.1, 1.6) * hW * 2.2
             : vec3(0.0);
    p += off;
    float heat = clamp(luma(pointLights(p)) * 0.5, 0.0, 1.0);
    billboard(p, hW * (mem == 1 && pat != 3 ? 1.0 : 0.9));
    vec3 hm = hash3(ivec3(cell, mem + 51));
    float glyph = pat == 1 ? (mem == 1 ? ${G('*')}.0 : ${G('o')}.0)
                : pat == 2 ? (mem == 1 ? ${G('*')}.0 : ${G('.')}.0)
                : pat == 3 ? (hm.x < 0.4 ? ${G('.')}.0 : hm.x < 0.7 ? ${G('*')}.0 : hm.x < 0.85 ? ${G("'")}.0 : ${G('o')}.0)
                : (hm.x < 0.5 ? ${G('*')}.0 : hm.x < 0.8 ? ${G('.')}.0 : ${G('o')}.0);
    if (heat > 0.35) glyph = hm.y < 0.5 ? ${G("'")}.0 : ${G('.')}.0; // by a fire it is ash and sparks
    v_gl = vec4(glyph, 0.0, 0.0, -0.01);
    float sh; vec3 irr = irradiance(p, normalize(u_camPos.xyz - p + vec3(0.0, 2.0, 0.0)), 1.0, sh);
    float tw = 0.75 + 0.25 * sin(t * (1.3 + hm.z * 2.0) + hm.y * 40.0);
    vec3 down = mix(vec3(0.98, 0.95, 0.86), vec3(0.8, 0.88, 1.0), night);
    // pale things hold what light there is: by night they glow faintly of themselves, like snow
    v_ink = (down * irr * EXPOSURE * 1.1 + down * night * 0.42) * vis * tw * u_a.z;
    if (heat > 0.35) v_ink += vec3(1.6, 0.55, 0.12) * heat * vis * tw;
  } else {
    // mist boiling up where the water lands, with sparkles
    float life = 2.2 + h.x * 2.5;
    float f = fract(t / life + h.y * 9.0);
    float ang = h2.x * 6.2832, rad = (0.5 + h2.y * 2.0) + f * (3.0 + 7.0 * h2.z);
    vec3 p = vec3(u_a.x, u_b.y, u_a.z) + vec3(u_b.x, 0.0, u_b.z) * -15.0
           + vec3(cos(ang) * rad, 0.2 + f * (1.5 + 6.0 * h2.y) * (1.0 - 0.5 * f), sin(ang) * rad);
    float d = distance(p, u_camPos.xyz);
    billboard(p, max(0.3 + f * 0.6, u_lod.x * d * 1.3));
    float spark = step(0.9, h.z / max(u_amount, 1e-3)) * pow(max(sin(t * 6.0 + h.x * 50.0), 0.0), 8.0);
    v_gl = vec4(spark > 0.3 ? ${G('+')}.0 : h2.z < 0.5 ? ${G('.')}.0 : h2.z < 0.8 ? ${G(':')}.0 : ${G('*')}.0, 0.0, 0.0, -0.02);
    float sh; vec3 irr = irradiance(p, vec3(0.0, 1.0, 0.0), 1.0, sh);
    v_ink = vec3(0.7, 0.85, 1.0) * (irr * EXPOSURE * 0.75 * sin(f * 3.1416) + spark * 1.6 * (0.3 + sh));
  }
}`;

export class Weather {
  constructor(gl) {
    this.gl = gl;
    this.prog = new Program(gl, 'weather', WVS, PFS);
    this.vao = gl.createVertexArray();
    this.fireflies = null; // {x, z, r}
    this.localRain = null; // {x, z, r, amount}: rain that falls on one place only
    this.falls = null; // {x, y, z, bottom, dir:[x,z], width}
  }
  _draw(mode, count, amount, a, b) {
    if (amount <= 0.002) return;
    const gl = this.gl;
    this.prog.i1('u_mode', mode).f1('u_amount', amount);
    if (a) this.prog.f4('u_a', a[0], a[1], a[2], a[3]);
    if (b) this.prog.f4('u_b', b[0], b[1], b[2], b[3]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
  ink(engine) {
    const e = engine.atmo.env;
    this.prog.use();
    this.gl.bindVertexArray(this.vao);
    this._draw(2, 9000, Math.min(1, 0.05 + e.dust * 0.95 + e.wind * 0.12));
    // mist lies in the valleys at dawn and dusk, all day in mist and dust, a little at night
    const w = engine.atmo.w, low = Math.max(0, 1 - Math.abs(e.sunElev - 0.04) / 0.16);
    const mist = Math.min(1, Math.max(0, (w.fog - 1.2) / 6) + low * 0.55 + e.night * 0.25 + w.wet * 0.3);
    this._draw(6, 2600, mist, [Math.min(1, 0.25 + mist * 0.45), w.dust, 0, 0]);
    // the air: seed down by day, motes on cold nights; rain and dust wash it out of the sky
    const air = (0.42 + e.night * 0.3) * (1 - Math.min(1, e.rain * 1.6)) * (1 - e.dust * 0.8) * (1 - Math.max(0, e.wind - 0.65));
    const mf = this.fireflies;
    if (air > 0.01) this._draw(7, 22 * 22 * 4, 1, [air, e.night, 1, 0], mf ? [mf.x, mf.z, mf.r, 0] : [0, 0, 0, 0]);
    if (this.falls) {
      const f = this.falls;
      this._draw(4, 9000, 1, [f.x, f.y, f.z, f.width], [f.dir[0], f.bottom, f.dir[1], 0]);
      this._draw(5, 2600, 1, [f.x, f.y, f.z, f.width], [f.dir[0], f.bottom, f.dir[1], 0]);
    }
  }
  light(engine) {
    const e = engine.atmo.env;
    this.prog.use();
    this.gl.bindVertexArray(this.vao);
    const lr = this.localRain, local = lr && lr.amount > e.rain;
    const amt = local ? lr.amount : e.rain, lb = local ? [lr.x, lr.z, lr.r, 0] : [0, 0, 0, 0];
    this._draw(0, 22000, amt, null, lb);
    this._draw(1, 5000, amt, null, lb);
    if (this.fireflies && e.night > 0.05) this._draw(3, 420, 1, [this.fireflies.x, this.fireflies.z, this.fireflies.r, 0]);
  }
}
