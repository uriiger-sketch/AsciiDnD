// Sculpting with signed distance fields.
//
// Describe a shape as a union of soft primitives (capsules, boxes, cones ...), each with a
// material. bake() walks a voxel lattice, keeps exactly one voxel-thick shell of the surface,
// and emits a glyph card per shell voxel carrying position, surface normal, baked ambient
// occlusion, colour and bone. Rows of the lattice are taller than they are wide, so the
// sculpture is literally typeset in lines of text wrapped around a form.

import { GlyphBuffer, FLAG } from './batch.js';
import { RAMP } from './atlas.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const TAU = Math.PI * 2;

// Two unit vectors square to an axis (and to each other).
function basis(ax) {
  const r = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let e1 = [ax[1] * r[2] - ax[2] * r[1], ax[2] * r[0] - ax[0] * r[2], ax[0] * r[1] - ax[1] * r[0]];
  const l = Math.hypot(e1[0], e1[1], e1[2]);
  e1 = [e1[0] / l, e1[1] / l, e1[2] / l];
  return [e1, [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]]];
}
// A circular arc of a meridian profile: (h, rho) points about centre h = hc.
function arc(out, hc, r, t0, t1, n) {
  for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n; out.push([hc + r * Math.sin(t), r * Math.cos(t)]); }
  return out;
}
// A solid of revolution: origin o, unit axis ax, meridian profile prof [[h, rho] ...] that runs from
// the axis at one end to the axis at the other. e1/e2 carry the radial scale (an ellipsoid's radii).
function rev(o, ax, prof, sx = 1, sz = 1) {
  const [b1, b2] = Math.abs(ax[1]) > 0.999 ? [[1, 0, 0], [0, 0, 1]] : basis(ax);
  return { o, ax, prof, e1: b1.map((v) => v * sx), e2: b2.map((v) => v * sz), sc: (sx + sz) / 2 };
}

export class Sculpt {
  constructor() {
    this.prims = [];
  }

  _add(p, mat, bb) {
    p.mat = Object.assign({ color: [0.5, 0.5, 0.5], ramp: RAMP.FULL, flags: FLAG.RAMP | FLAG.CONTOUR, bone: 0, sway: 0, emis: 0, k: 0.05 }, mat);
    const pad = p.mat.k + 0.02;
    p.min = [bb[0] - pad, bb[1] - pad, bb[2] - pad];
    p.max = [bb[3] + pad, bb[4] + pad, bb[5] + pad];
    this.prims.push(p);
    return this;
  }

  sphere(c, r, mat, axis = [0, 1, 0]) {
    return this._add({ c, axis, rev: rev(c, axis, arc([], 0, r, -Math.PI / 2, Math.PI / 2, 24)), d: (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r }, mat, [c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r]);
  }

  ellipsoid(c, rad, mat) {
    const [rx, ry, rz] = rad;
    const prof = [];
    for (let i = 0; i <= 24; i++) { const t = -Math.PI / 2 + (Math.PI * i) / 24; prof.push([ry * Math.sin(t), Math.cos(t)]); }
    return this._add({
      c, rev: rev(c, [0, 1, 0], prof, rx, rz),
      d: (x, y, z) => {
        const px = x - c[0], py = y - c[1], pz = z - c[2];
        const k0 = Math.hypot(px / rx, py / ry, pz / rz);
        const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
        return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz);
      },
    }, mat, [c[0] - rx, c[1] - ry, c[2] - rz, c[0] + rx, c[1] + ry, c[2] + rz]);
  }

  // Tapered capsule from a (radius r1) to b (radius r2).
  cone(a, b, r1, r2, mat) {
    const ba = sub(b, a), l2 = dot(ba, ba) || 1e-9, rm = Math.max(r1, r2), l = Math.sqrt(l2);
    const axis = [ba[0] / l, ba[1] / l, ba[2] / l];
    // its meridian: a quarter of the sphere at each end, joined by the straight side
    const prof = arc([], 0, r1, -Math.PI / 2, 0, 8);
    arc(prof, l, r2, 0, Math.PI / 2, 8);
    return this._add({
      c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], axis, rev: rev(a, axis, prof),
      d: (x, y, z) => {
        const px = x - a[0], py = y - a[1], pz = z - a[2];
        let t = (px * ba[0] + py * ba[1] + pz * ba[2]) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        return Math.hypot(px - ba[0] * t, py - ba[1] * t, pz - ba[2] * t) - (r1 + (r2 - r1) * t);
      },
    }, mat, [Math.min(a[0], b[0]) - rm, Math.min(a[1], b[1]) - rm, Math.min(a[2], b[2]) - rm, Math.max(a[0], b[0]) + rm, Math.max(a[1], b[1]) + rm, Math.max(a[2], b[2]) + rm]);
  }

  capsule(a, b, r, mat) {
    return this.cone(a, b, r, r, mat);
  }

  // Box centred at c with half extents h, corner rounding r, turned by yaw about Y.
  box(c, h, r, mat, yaw = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const R = Math.hypot(h[0], h[2]) + r;
    return this._add({
      c,
      d: (x, y, z) => {
        const px = x - c[0], py = y - c[1], pz = z - c[2];
        const qx = Math.abs(px * cs - pz * sn) - h[0] + r, qy = Math.abs(py) - h[1] + r, qz = Math.abs(px * sn + pz * cs) - h[2] + r;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
      },
    }, mat, [c[0] - R, c[1] - h[1], c[2] - R, c[0] + R, c[1] + h[1], c[2] + R]);
  }

  // Flat-ended cylinder between a and b.
  cylinder(a, b, r, mat) {
    const ba = sub(b, a), baba = dot(ba, ba) || 1e-9, l = Math.sqrt(baba);
    const axis = [ba[0] / l, ba[1] / l, ba[2] / l];
    return this._add({
      c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], axis, rev: rev(a, axis, [[0, 0], [0, r], [l, r], [l, 0]]),
      d: (x, y, z) => {
        const px = x - a[0], py = y - a[1], pz = z - a[2];
        const paba = px * ba[0] + py * ba[1] + pz * ba[2];
        const qx = Math.hypot(px * baba - ba[0] * paba, py * baba - ba[1] * paba, pz * baba - ba[2] * paba) - r * baba;
        const qy = Math.abs(paba - baba * 0.5) - baba * 0.5;
        const x2 = qx * qx, y2 = qy * qy * baba;
        const dd = Math.max(qx, qy) < 0 ? -Math.min(x2, y2) : (qx > 0 ? x2 : 0) + (qy > 0 ? y2 : 0);
        return (Math.sign(dd) * Math.sqrt(Math.abs(dd))) / baba;
      },
    }, mat, [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r]);
  }

  // Torus about a unit axis.
  torus(c, axis, R, r, mat) {
    const e = R + r;
    return this._add({
      c, axis, tor: { R, r },
      d: (x, y, z) => {
        const px = x - c[0], py = y - c[1], pz = z - c[2];
        const h = px * axis[0] + py * axis[1] + pz * axis[2];
        const rad = Math.hypot(px - axis[0] * h, py - axis[1] * h, pz - axis[2] * h);
        return Math.hypot(rad - R, h) - r;
      },
    }, mat, [c[0] - e, c[1] - e, c[2] - e, c[0] + e, c[1] + e, c[2] + e]);
  }

  // A solid of revolution about the axis through c: prof is its meridian, [[h, rho] ...] from the
  // axis at the bottom to the axis at the top (a barrel's bulge, a hat's pinched crown, a bell).
  lathe(c, prof, mat, axis = [0, 1, 0]) {
    const P = prof.slice();
    if (P[0][1] > 1e-6) P.unshift([P[0][0], 0]);
    if (P[P.length - 1][1] > 1e-6) P.push([P[P.length - 1][0], 0]);
    const n = P.length;
    let h0 = 1e9, h1 = -1e9, rm = 0;
    for (const [h, r] of P) { h0 = Math.min(h0, h); h1 = Math.max(h1, h); rm = Math.max(rm, r); }
    const R = rev(c, axis, P);
    return this._add({
      c, axis, rev: R,
      d: (x, y, z) => {
        const px = x - c[0], py = y - c[1], pz = z - c[2];
        const h = px * axis[0] + py * axis[1] + pz * axis[2];
        const r = Math.hypot(px - axis[0] * h, py - axis[1] * h, pz - axis[2] * h);
        let d = 1e9, sgn = 1;
        // distance to the meridian (the closing edge along the axis is interior), sign by crossings
        for (let i = 0, j = n - 1; i < n; j = i, i++) {
          const vi = P[i], vj = P[j], ex = vj[0] - vi[0], ey = vj[1] - vi[1], wx = h - vi[0], wy = r - vi[1];
          if (i > 0) {
            const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12)));
            const bx = wx - ex * t, by = wy - ey * t;
            d = Math.min(d, bx * bx + by * by);
          }
          const c1 = r >= vi[1], c2 = r < vj[1], c3 = ex * wy > ey * wx;
          if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sgn = -sgn;
        }
        return sgn * Math.sqrt(d);
      },
    }, mat, (() => { const e = Math.max(rm, Math.abs(h0), Math.abs(h1)); return [c[0] - e, c[1] - e, c[2] - e, c[0] + e, c[1] + e, c[2] + e]; })());
  }

  // --- rows -------------------------------------------------------------------------------
  // A primitive whose material has rows is not set on the lattice. Its glyphs are laid in rows
  // that wrap the form along its curvature lines, evenly spaced on the surface, so they bunch
  // toward the silhouette and the rows themselves model the volume (mail, braid, ribs, hoops).
  // Each glyph carries the way its row runs; the shader turns the character with the surface.
  //   rows: { fam: a WRAP_* family, dir: 'ring' round the axis | 'rib' along it,
  //           pitch: between rows, step: along a row (m), spiral: rings run into one another,
  //           n: rib count, phase, stagger: alternate rings offset half a step,
  //           from/to: window on the meridian (0..1 of its length), hMin/hMax: window on the axis,
  //           mark(row, k, x, y, z): null, 'skip', or overrides for that glyph {glyph, color, emis, size} }
  _rowSamples(prim, R, res, resY, emit) {
    if (prim.tor) {
      // a ring (a coil of rope, a hoop): rows run round the big circle, set round the tube
      const { R: big, r } = prim.tor, [e1, e2] = basis(prim.axis), c = prim.c, a = prim.axis, step = R.step ?? res;
      const m = Math.max(2, Math.round((TAU * r) / (R.pitch ?? resY)));
      for (let j = 0; j < m; j++) {
        const ps = (R.phase ?? 0) + Math.PI / 2 + (TAU * j) / m, rr = big + r * Math.cos(ps), hh = r * Math.sin(ps);
        const n = Math.max(3, Math.round((TAU * rr) / step));
        for (let k = 0; k < n; k++) {
          const f = (TAU * (k + (j % 2) * 0.5)) / n, cs = Math.cos(f), sn = Math.sin(f);
          emit(c[0] + (e1[0] * cs + e2[0] * sn) * rr + a[0] * hh, c[1] + (e1[1] * cs + e2[1] * sn) * rr + a[1] * hh, c[2] + (e1[2] * cs + e2[2] * sn) * rr + a[2] * hh,
            -e1[0] * sn + e2[0] * cs, -e1[1] * sn + e2[1] * cs, -e1[2] * sn + e2[2] * cs, j, k);
        }
      }
      return;
    }
    const V = prim.rev;
    if (!V) return;
    const { o, ax, e1, e2, prof, sc } = V;
    const cum = [0];
    for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], (prof[i][1] - prof[i - 1][1]) * sc));
    const S = cum[cum.length - 1];
    let seg = 1;
    const at = (s) => { // h, rho and the meridian's direction at arc length s
      if (s < cum[seg - 1]) seg = 1;
      while (seg < prof.length - 1 && cum[seg] < s) seg++;
      const a = prof[seg - 1], b = prof[seg], l = cum[seg] - cum[seg - 1] || 1e-9, t = Math.max(0, Math.min(1, (s - cum[seg - 1]) / l));
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const s0 = (R.from ?? 0) * S, s1 = (R.to ?? 1) * S, hMin = R.hMin ?? -1e9, hMax = R.hMax ?? 1e9;
    const put = (h, rho, f, dh, dr, ring, row, k) => {
      if (h < hMin || h > hMax) return;
      const cs = Math.cos(f), sn = Math.sin(f);
      const rx = e1[0] * cs + e2[0] * sn, ry = e1[1] * cs + e2[1] * sn, rz = e1[2] * cs + e2[2] * sn;
      let tx, ty, tz;
      if (ring) { tx = -e1[0] * sn + e2[0] * cs; ty = -e1[1] * sn + e2[1] * cs; tz = -e1[2] * sn + e2[2] * cs; }
      else { tx = ax[0] * dh + rx * dr; ty = ax[1] * dh + ry * dr; tz = ax[2] * dh + rz * dr; }
      emit(o[0] + ax[0] * h + rx * rho, o[1] + ax[1] * h + ry * rho, o[2] + ax[2] * h + rz * rho, tx, ty, tz, row, k);
    };
    const phase = R.phase ?? 0;
    if ((R.dir ?? 'ring') === 'ring') {
      const pitch = R.pitch ?? resY, step = R.step ?? res;
      if (R.spiral) {
        // one row that winds on round the form: the next turn starts a pitch further on
        let s = s0 + pitch * 0.5, f = phase, k = 0;
        while (s < s1) {
          const [h, rho, dh, dr] = at(s), circ = TAU * rho * sc;
          if (circ < step * 0.7) { if (rho * sc < step * 0.3) put(h, rho, f, dh, dr, true, Math.floor((s - s0) / pitch), k++); s += pitch * 0.5; continue; }
          put(h, rho, f, dh, dr, true, Math.floor((s - s0) / pitch), k++);
          const df = (TAU * step) / circ;
          f += df; s += (pitch * df) / TAU;
        }
      } else {
        for (let row = 0; ; row++) {
          const s = s0 + (row + 0.5) * pitch;
          if (s > s1) break;
          const [h, rho, dh, dr] = at(s), n = Math.max(1, Math.round((TAU * rho * sc) / step));
          const f0 = phase + (R.stagger && row % 2 ? Math.PI / n : 0);
          for (let k = 0; k < n; k++) put(h, rho, f0 + (TAU * k) / n, dh, dr, true, row, k);
        }
      }
    } else {
      // ribs: lines that run along the form, thinned where they crowd together toward a pole
      const step = R.step ?? resY;
      let rmax = 0;
      for (const p of prof) rmax = Math.max(rmax, p[1]);
      const n = R.n ?? Math.max(3, Math.round((TAU * rmax * sc) / (R.gap ?? res)));
      for (let i = 0; i < n; i++) {
        const f = phase + (TAU * i) / n;
        let k = 0;
        for (let s = s0 + step * (R.stagger && i % 2 ? 0.75 : 0.25); s < s1; s += step, k++) {
          const [h, rho, dh, dr] = at(s), gap = (TAU * rho * sc) / n;
          if (gap < (R.gap ?? res) * 0.5) {
            const m = 2 ** Math.ceil(Math.log2(((R.gap ?? res) * 0.5) / Math.max(gap, 1e-4)));
            if (i % m) continue;
          }
          put(h, rho, f, dh, dr, false, i, k);
        }
      }
    }
  }

  // Glyphs laid along a curve over the surface (a bandolier, a strap, a seam): curve(t) for t in
  // 0..1 is pulled onto the sculpture; one glyph every step. Call after the shape is complete.
  // mat: { color, fam (+ grain: 'along' | 'across') or glyph, bone, size, lift, step, flags }
  strip(curve, mat) {
    (this.strips || (this.strips = [])).push({ curve, mat });
    return this;
  }

  // Distance to the whole sculpture; remembers which primitive is nearest.
  dist(x, y, z) {
    let d = 1e9, best = null, bestRaw = 1e9;
    const prims = this.prims, m = this._margin || 0.4;
    for (let i = 0; i < prims.length; i++) {
      const p = prims[i];
      if (x < p.min[0] - m || x > p.max[0] + m || y < p.min[1] - m || y > p.max[1] + m || z < p.min[2] - m || z > p.max[2] + m) continue;
      const di = p.d(x, y, z);
      if (di < bestRaw) { bestRaw = di; best = p; }
      const k = p.mat.k;
      if (k > 0 && d < 1e8) {
        const h = Math.max(k - Math.abs(d - di), 0) / k;
        d = Math.min(d, di) - h * h * k * 0.25;
      } else d = Math.min(d, di);
    }
    this._best = best;
    return d;
  }

  // The way a material's grain runs at a surface point, laid into the surface: 'axis' along the
  // primitive (a sleeve, a leg, a strand), 'ring' around it (a brim, a hat band), 'round' for
  // none (skin: drawn with round strokes), a fixed vector, or a function of position and normal.
  _grain(prim, gr, x, y, z, nx, ny, nz) {
    let t;
    if (gr === 'round' || gr === undefined) return [0, 0, 0];
    if (gr === 'axis') t = prim.axis || [0, 1, 0];
    else if (gr === 'ring') {
      const a = prim.axis || [0, 1, 0], c = prim.c || [0, 0, 0];
      const rx = x - c[0], ry = y - c[1], rz = z - c[2];
      t = [a[1] * rz - a[2] * ry, a[2] * rx - a[0] * rz, a[0] * ry - a[1] * rx];
    } else if (typeof gr === 'function') t = gr(x, y, z, nx, ny, nz);
    else t = gr;
    const tl = Math.hypot(t[0], t[1], t[2]) || 1;
    const d = (t[0] * nx + t[1] * ny + t[2] * nz) / tl;
    let px = t[0] / tl - nx * d, py = t[1] / tl - ny * d, pz = t[2] / tl - nz * d;
    const l = Math.hypot(px, py, pz);
    if (l < 0.3) return [0, 0, 0]; // the grain runs into the surface here: seen end-on
    return [px / l, py / l, pz / l];
  }

  // res: lattice step across (metres). rows are res * rowK tall.
  bake(o = {}) {
    const res = o.res ?? 0.06, rowK = o.rowK ?? 1.5, resY = res * rowK;
    const clipY = o.clipY ?? -1e9;
    const sizeK = o.sizeK ?? 1.32;
    const out = o.into || new GlyphBuffer(4096);
    const inkOut = o.ink || null; // materials flagged ink:true are written here (bare glyphs, no backing)
    const seen = new Set();
    const eps = res * 0.45;
    const tMax = Math.max(res, resY);
    this._margin = tMax * 3 + 0.1;
    let seed = o.seed ?? 12345;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      return (seed >>> 8) / 16777216;
    };
    for (const prim of this.prims) {
      if (prim.mat.rows) continue;
      const i0 = Math.floor(prim.min[0] / res), i1 = Math.ceil(prim.max[0] / res);
      const j0 = Math.floor(Math.max(prim.min[1], clipY) / resY), j1 = Math.ceil(prim.max[1] / resY);
      const k0 = Math.floor(prim.min[2] / res), k1 = Math.ceil(prim.max[2] / res);
      for (let j = j0; j <= j1; j++) {
        const y = (j + 0.5) * resY;
        if (y < clipY) continue;
        for (let k = k0; k <= k1; k++) {
          const z = (k + 0.5) * res;
          for (let i = i0; i <= i1; i++) {
            const x = (i + 0.5) * res;
            const dp = prim.d(x, y, z);
            if (dp > tMax * 1.6 || dp < -tMax * 2.6) continue;
            const key = (i + 2048) + (j + 2048) * 4096 + (k + 2048) * 16777216;
            if (seen.has(key)) continue;
            seen.add(key);
            const d = this.dist(x, y, z);
            if (d > 0 || d < -tMax) continue;
            const prim0 = this._best, mat = prim0.mat;
            if (mat.rows) continue; // set in its own rows
            let nx = this.dist(x + eps, y, z) - this.dist(x - eps, y, z);
            let ny = this.dist(x, y + eps, z) - this.dist(x, y - eps, z);
            let nz = this.dist(x, y, z + eps) - this.dist(x, y, z - eps);
            const nl = Math.hypot(nx, ny, nz) || 1;
            nx /= nl; ny /= nl; nz /= nl;
            // keep exactly one voxel along the dominant axis of the normal
            const t = Math.max(Math.abs(nx) * res, Math.abs(ny) * resY, Math.abs(nz) * res);
            if (d < -t) continue;
            const sx = x - nx * d, sy = y - ny * d, sz = z - nz * d;
            if (sy < clipY) continue;
            const a1 = this.dist(sx + nx * res * 2.5, sy + ny * res * 2.5, sz + nz * res * 2.5) / (res * 2.5);
            const a2 = this.dist(sx + nx * res * 7, sy + ny * res * 7, sz + nz * res * 7) / (res * 7);
            const ao = Math.min(1, Math.max(0.22, 0.2 + 0.8 * (0.5 * a1 + 0.5 * a2)));
            let col = typeof mat.color === 'function' ? mat.color(sx, sy, sz, nx, ny, nz) : mat.color;
            const jit = mat.fam !== undefined ? 0.08 : 0.2; // figures keep their colour fields calm; the glyphs carry the texture
            const v = (1 - jit * 0.5 + jit * rand()) * ao;
            let glyph = mat.glyph !== undefined ? mat.glyph : mat.ramp;
            let flags = mat.flags;
            if (mat.glyph !== undefined) flags &= ~FLAG.RAMP;
            if (typeof glyph === 'function') glyph = glyph(sx, sy, sz, rand);
            let gt = null;
            if (mat.fam !== undefined && mat.glyph === undefined) {
              gt = this._grain(prim0, mat.grain, sx, sy, sz, nx, ny, nz);
              glyph = mat.fam; flags |= FLAG.GRAIN | FLAG.RAMP;
            }
            const dst = mat.ink && inkOut ? inkOut : out;
            dst.push(sx, sy, sz, resY * sizeK * (mat.size ?? 1), col[0] * v, col[1] * v, col[2] * v, mat.emis,
              nx, ny, nz, typeof mat.sway === 'function' ? mat.sway(sx, sy, sz) : mat.sway, glyph, flags, mat.bone, (rand() * 256) | 0);
            if (gt) dst.grain(gt[0], gt[1], gt[2]);
          }
        }
      }
    }
    // --- the rows
    const normal = (x, y, z) => {
      const nx = this.dist(x + eps, y, z) - this.dist(x - eps, y, z);
      const ny = this.dist(x, y + eps, z) - this.dist(x, y - eps, z);
      const nz = this.dist(x, y, z + eps) - this.dist(x, y, z - eps);
      const nl = Math.hypot(nx, ny, nz) || 1;
      return [nx / nl, ny / nl, nz / nl];
    };
    const aoAt = (sx, sy, sz, n) => {
      const a1 = this.dist(sx + n[0] * res * 2.5, sy + n[1] * res * 2.5, sz + n[2] * res * 2.5) / (res * 2.5);
      const a2 = this.dist(sx + n[0] * res * 7, sy + n[1] * res * 7, sz + n[2] * res * 7) / (res * 7);
      return Math.min(1, Math.max(0.22, 0.2 + 0.8 * (0.5 * a1 + 0.5 * a2)));
    };
    // lay one glyph of a row: t is the way the row runs, laid into the surface
    const lay = (mat, sx, sy, sz, n, t, row, k, fam, lift = 0) => {
      if (sy < clipY) return;
      const R = mat.rows || mat;
      let o = R.mark ? R.mark(row, k, sx, sy, sz) : null;
      if (o === 'skip') return;
      o = o || {};
      const [nx, ny, nz] = n;
      const v = (0.96 + 0.08 * rand()) * aoAt(sx, sy, sz, n);
      const cf = o.color ?? mat.color;
      const col = typeof cf === 'function' ? cf(sx, sy, sz, nx, ny, nz, row, k) : cf;
      const dst = mat.ink && inkOut ? inkOut : out;
      let glyph = fam, flags = (mat.flags ?? (FLAG.RAMP | FLAG.CONTOUR)) | FLAG.GRAIN | FLAG.RAMP;
      if (o.glyph !== undefined) { glyph = o.glyph; flags = (o.flags ?? (mat.flags ?? FLAG.CONTOUR)) & ~(FLAG.RAMP | FLAG.GRAIN); }
      else if (o.fam !== undefined) glyph = o.fam;
      const px = sx + nx * lift, py = sy + ny * lift, pz = sz + nz * lift;
      dst.push(px, py, pz, resY * sizeK * (o.size ?? mat.size ?? 1), col[0] * v, col[1] * v, col[2] * v, o.emis ?? mat.emis ?? 0,
        nx, ny, nz, typeof mat.sway === 'function' ? mat.sway(px, py, pz) : mat.sway || 0, glyph, flags, mat.bone || 0, (rand() * 256) | 0);
      if (flags & FLAG.GRAIN) {
        const d = t[0] * nx + t[1] * ny + t[2] * nz;
        let tx = t[0] - nx * d, ty = t[1] - ny * d, tz = t[2] - nz * d;
        const l = Math.hypot(tx, ty, tz) || 1;
        dst.grain(tx / l, ty / l, tz / l);
      }
      if (o.over) {
        // a bare mark set over the row (a tuft of spines): ink, where the bake keeps any
        const w = o.over, l2 = lift + res * 0.3, wc = w.color;
        (inkOut || out).push(sx + nx * l2, sy + ny * l2, sz + nz * l2, resY * sizeK * (w.size ?? 1), wc[0], wc[1], wc[2], w.emis ?? 0,
          nx, ny, nz, 0, w.glyph, w.flags ?? 0, mat.bone || 0, (rand() * 256) | 0);
      }
    };
    for (const prim of this.prims) {
      const R = prim.mat.rows;
      if (!R) continue;
      const bury = resY * 0.3 + prim.mat.k * 0.25;
      this._rowSamples(prim, R, res, resY, (x, y, z, tx, ty, tz, row, k) => {
        if (prim.d(x, y, z) > resY * 0.3) return; // the shape was cut away here
        const d = this.dist(x, y, z);
        if (d < -bury || d > resY) return; // buried in something else
        const n = normal(x, y, z);
        lay(prim.mat, x - n[0] * d, y - n[1] * d, z - n[2] * d, n, [tx, ty, tz], row, k, R.fam);
      });
    }
    // --- strips laid over the finished surface
    for (const { curve, mat } of this.strips || []) {
      const N = 256, pts = [], cum = [0];
      for (let i = 0; i <= N; i++) pts.push(curve(i / N));
      for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
      const L = cum[N], step = mat.step ?? res, cnt = Math.max(1, Math.round(L / step));
      let j = 1;
      for (let k = 0; k < cnt; k++) {
        const s = ((k + 0.5) * L) / cnt;
        while (j < N && cum[j] < s) j++;
        const f = (s - cum[j - 1]) / (cum[j] - cum[j - 1] || 1e-9), a = pts[j - 1], b = pts[j];
        let x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f;
        const x0 = x, y0 = y, z0 = z;
        let n = [0, 1, 0];
        for (let it = 0; it < 4; it++) { const d = this.dist(x, y, z); n = normal(x, y, z); x -= n[0] * d; y -= n[1] * d; z -= n[2] * d; }
        if (Math.hypot(x - x0, y - y0, z - z0) > (mat.reach ?? res * 2.5)) continue; // pulled onto something else
        let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        if (mat.grain === 'across') t = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
        lay(mat, x, y, z, n, t, 0, k, mat.fam, mat.lift ?? res * 0.5);
      }
    }
    return out;
  }
}
