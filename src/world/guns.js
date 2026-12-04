// The guns, and the knife, sculpted for looking at up close (the armoury: src/game/inspect.js).
//
// A gun is mostly a drawing in side view given thickness, so the parts are profiles (the xy
// outline of a frame, a hammer, a grip) extruded along z with rounded edges, plus turned parts
// (barrels, a cylinder with its flutes and chambers cut out, a magazine tube). All of it sits on
// the ordinary Sculpt: the parts here are just primitives with their own distance functions.
// Units are centimetres; x runs to the muzzle, y up, z out of the gun's right side.
//
// Each metal is set in its own palette (atlas METAL_*): blued steel in @ % ., case-hardened and
// pitted iron in # % :, brass in & o ,. Wood is a grain family (WEAP_W*): its strokes run the way
// the grain runs on screen. Metal is given a studio sheen in its colour (a bright band where it
// faces the sky, a hot point toward the key), so polish reads even though the light is diffuse.
// lineArt bakes the same shape as an outline only: dark, silent inside, edges in | / - \ _ ( ).

import { Sculpt } from '../engine/sculpt.js';
import { FLAG } from '../engine/batch.js';
import { RAMP, RAMP_CHARS, G } from '../engine/atlas.js';
import { srgb, clamp, smoothstep } from '../engine/math.js';

const SOLID = FLAG.RAMP | FLAG.CONTOUR;
const WOOD = RAMP.WEAP_WH; // the first of the wood grain family

// ------------------------------------------------------------------ distance functions
const len2 = (x, y) => Math.sqrt(x * x + y * y);
// signed distance to a closed polygon (flat [x0, y0, x1, y1 ...])
function sdPoly(px, py, P) {
  let d = (px - P[0]) * (px - P[0]) + (py - P[1]) * (py - P[1]), s = 1;
  const n = P.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const vx = P[i * 2], vy = P[i * 2 + 1], ex = P[j * 2] - vx, ey = P[j * 2 + 1] - vy, wx = px - vx, wy = py - vy;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9), 0, 1);
    const bx = wx - ex * t, by = wy - ey * t, dd = bx * bx + by * by;
    if (dd < d) d = dd;
    const c1 = py >= vy, c2 = py < P[j * 2 + 1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
// a 2D shape given thickness: half-thickness h about z = 0
const extrude = (d2, z, h) => {
  const wy = Math.abs(z) - h;
  return Math.min(Math.max(d2, wy), 0) + len2(Math.max(d2, 0), Math.max(wy, 0));
};
// a regular octagon by its apothem
function sdOct(x, y, r) {
  const kx = -0.9238795325, ky = 0.3826834323, kz = 0.4142135623;
  x = Math.abs(x); y = Math.abs(y);
  let m = 2 * Math.min(kx * x + ky * y, 0); x -= m * kx; y -= m * ky;
  m = 2 * Math.min(-kx * x + ky * y, 0); x -= m * -kx; y -= m * ky;
  x -= clamp(x, -kz * r, kz * r); y -= r;
  return len2(x, y) * Math.sign(y);
}
const sdEllipse = (x, y, rx, ry) => (len2(x / rx, y / ry) - 1) * Math.min(rx, ry); // near enough for a thin ring
// corner cutting: rounds a control polygon; a point given a third value 1 stays sharp
function smooth(pts, n = 2) {
  for (let k = 0; k < n; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i], p = pts[(i + pts.length - 1) % pts.length], q = pts[(i + 1) % pts.length];
      if (v[2]) out.push(v);
      else out.push([v[0] * 0.75 + p[0] * 0.25, v[1] * 0.75 + p[1] * 0.25], [v[0] * 0.75 + q[0] * 0.25, v[1] * 0.75 + q[1] * 0.25]);
    }
    pts = out;
  }
  return pts;
}

// ------------------------------------------------------------------ surface: noise, sheen, grain
function hash3(i, j, k) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1440662683) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let fx = x - i, fy = y - j, fz = z - k;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(i, j, k), hash3(i + 1, j, k), fx), l(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), fx), fy),
    l(l(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), fx), l(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), fx), fy), fz);
}
const fbm = (x, y, z) => vnoise(x, y, z) * 0.55 + vnoise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 3, z * 4.3) * 0.15;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cap1 = (c) => [Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2])];
// the studio: a sky above to reflect, and the key light's hot spot (upper left, toward you)
const HX = -0.42, HY = 0.72, HZ = 0.55;
function sheen(nx, ny, nz, band = 1, spot = 1) {
  const h = Math.max(0, nx * HX + ny * HY + nz * HZ);
  return band * smoothstep(0.5, 0.8, ny) * 0.45 + spot * Math.pow(h, 10) * 0.8;
}
// polished metal: a dark body, the studio in its face
const polished = (base, hi, band = 1, spot = 1) => (x, y, z, nx, ny, nz) => cap1(mix3(base, hi, Math.min(1, sheen(nx, ny, nz, band, spot))));
// case hardening: the furnace leaves mottled blues, plums and straw in the iron
const CASE = [srgb(0x5e5c64), srgb(0x786a80), srgb(0x606e80), srgb(0x968a72), srgb(0x80828a)];
function caseIron(x, y, z, nx, ny, nz) {
  const a = fbm(x * 0.55, y * 0.55, z * 0.55 + 11), b = fbm(x * 1.3 + 5, y * 1.3, z * 1.3);
  const i = clamp(a * 4.6 - 0.9, 0, 3.999), k = Math.floor(i);
  let c = mix3(CASE[k], CASE[k + 1], smoothstep(0.2, 0.8, i - k));
  c = mix3(c, CASE[0], smoothstep(0.55, 0.8, b) * 0.4);
  return cap1(mix3(c, [0.8, 0.78, 0.74], Math.min(1, sheen(nx, ny, nz, 0.5, 0.9))));
}
// iron left out in the weather: grey where it was handled, rust in the low places, and pitted
const RUST = [srgb(0x6e6a64), srgb(0x84482a), srgb(0xb46a34)];
function rusted(x, y, z, nx, ny, nz) {
  const r = fbm(x * 0.7 + 3, y * 0.7, z * 0.7), pit = vnoise(x * 4.1, y * 4.1, z * 4.1);
  let c = mix3(RUST[0], r > 0.62 ? RUST[2] : RUST[1], smoothstep(0.42, 0.7, r));
  if (pit > 0.78) c = mix3(c, [0.02, 0.012, 0.008], 0.85); // a pit: a dark speck in the type
  return cap1(mix3(c, [0.55, 0.5, 0.45], Math.min(1, sheen(nx, ny, nz, 0.25, 0.5) * (1 - smoothstep(0.45, 0.7, r)))));
}
// wood: streaks along the grain (the axis a), the figure wandering a little
function woodCol(dark, light, ax, ay, freq = 1.6, worn = 0) {
  const l = Math.hypot(ax, ay) || 1, gx = ax / l, gy = ay / l;
  return (x, y, z, nx, ny, nz) => {
    const across = -x * gy + y * gx, along = x * gx + y * gy;
    const w = fbm(along * 0.12, across * 0.9, z * 0.6) * 5 + fbm(x * 0.5, y * 0.5, z * 0.5) * 2;
    const s = 0.5 + 0.5 * Math.sin((across + z * 0.35) * freq + w);
    let c = mix3(dark, light, Math.pow(s, 1.6));
    if (worn) c = mix3(c, mix3(light, [0.42, 0.36, 0.3], 0.5), worn * smoothstep(0.55, 0.8, fbm(x * 0.4 + 9, y * 0.4, z)));
    return cap1(mix3(c, light, Math.min(1, sheen(nx, ny, nz, 0.15, 0.35))));
  };
}

// ------------------------------------------------------------------ a smith: parts on a Sculpt
class Smith {
  // res: the lattice step the gun will be baked at. Nothing is made thinner than the lattice can
  // hold, or it would fall between the rows and vanish.
  constructor(lineArt, res = 0) {
    this.s = new Sculpt();
    this.line = lineArt;
    this.minH = res * 0.62;
    this.minT = res * 0.8;
  }
  // in line art every part keeps its shape but loses its face: only the outline is drawn
  mat(m) {
    if (!this.line) return Object.assign({ flags: SOLID, k: 0 }, m);
    return { color: [0.06, 0.052, 0.042], glyph: G(' '), flags: FLAG.CONTOUR, k: m.k || 0 };
  }
  add(d, bb, m, axis) {
    this.s._add({ c: [(bb[0] + bb[3]) / 2, (bb[1] + bb[4]) / 2, (bb[2] + bb[5]) / 2], axis, d }, this.mat(m), bb);
    return this;
  }
  // a part drawn in side view (pts in xy), centred on z0 with half-thickness h (a number or a
  // function of x, y), its edges rounded by r. cut(x, y): a 2D shape taken away.
  slab(pts, z0, h, r, m, o = {}) {
    if (o.smooth !== 0) pts = smooth(pts, o.smooth ?? 2);
    const P = new Float64Array(pts.length * 2);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    pts.forEach((p, i) => { P[i * 2] = p[0]; P[i * 2 + 1] = p[1]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    const mh = this.minH, hm = Math.max(mh, typeof h === 'number' ? h : o.hMax);
    const cut = o.cut;
    return this.add((x, y, z) => {
      let d2 = sdPoly(x, y, P);
      if (cut) d2 = Math.max(d2, -cut(x, y));
      const hh = Math.max(mh, typeof h === 'number' ? h : h(x, y, d2));
      const rr = Math.min(r, hh * 0.9);
      return extrude(d2 + rr, z - z0, hh - rr) - rr;
    }, [x0, y0, z0 - hm, x1, y1, z0 + hm], m, o.axis);
  }
  // a thin ring drawn in side view (an ellipse's outline t thick), kept where keep(x, y) > 0
  loop(cx, cy, rx, ry, t, z0, h, m, keep) {
    t = Math.max(t, this.minT); h = Math.max(h, this.minH);
    return this.add((x, y, z) => {
      let d2 = Math.abs(sdEllipse(x - cx, y - cy, rx, ry)) - t;
      if (keep) d2 = Math.max(d2, -keep(x, y));
      return extrude(d2 + 0.1, z - z0, h - 0.1) - 0.1;
    }, [cx - rx - t, cy - ry - t, z0 - h, cx + rx + t, cy + ry + t, z0 + h], m);
  }
  // a turned part along x from x0 to x1, on the axis (y0, z0), radius R, ends rounded by r.
  // holes(x, y, z): distance to what is bored or milled out of it
  tube(x0, x1, y0, z0, R, r, m, holes) {
    const xc = (x0 + x1) / 2, hl = (x1 - x0) / 2;
    return this.add((x, y, z) => {
      let d = extrude(len2(y - y0, z - z0) - R + r, x - xc, hl - r) - r;
      if (holes) d = Math.max(d, -holes(x, y, z));
      return d;
    }, [x0, y0 - R, z0 - R, x1, y0 + R, z0 + R], m, [1, 0, 0]);
  }
  // an eight-sided barrel
  oct(x0, x1, y0, z0, ap, m, holes) {
    const xc = (x0 + x1) / 2, hl = (x1 - x0) / 2, R = ap * 1.09;
    return this.add((x, y, z) => {
      let d = extrude(sdOct(z - z0, y - y0, ap), x - xc, hl);
      if (holes) d = Math.max(d, -holes(x, y, z));
      return d;
    }, [x0, y0 - R, z0 - R, x1, y0 + R, z0 + R], m, [1, 0, 0]);
  }
  ball(c, r, m) { this.s.sphere(c, Math.max(r, this.minH), this.mat(m)); return this; }
  rod(a, b, r, m) { this.s.capsule(a, b, Math.max(r, this.minH), this.mat(m)); return this; }
  ring(c, axis, R, r, m) { this.s.torus(c, axis, R, r, this.mat(m)); return this; }
}

// a bore: the dark hole down the middle of a barrel, from x0 forward
const bore = (x0, y0, z0, r) => (x, y, z) => extrude(len2(y - y0, z - z0) - r, x - (x0 + 50), 50);

// ------------------------------------------------------------------ materials
const BLUED = srgb(0x56627c), BLUE_HI = srgb(0xe2eaf8);
const steel = (o = {}) => ({ color: polished(BLUED, BLUE_HI), ramp: RAMP.METAL_STEEL, ...o });
const brightSteel = (o = {}) => ({ color: polished(srgb(0x6c7280), srgb(0xf0f2f6), 1, 1.2), ramp: RAMP.METAL_STEEL, ...o });
const caseMat = (o = {}) => ({ color: caseIron, ramp: RAMP.METAL_IRON, ...o });
const rustMat = (o = {}) => ({ color: rusted, ramp: RAMP.METAL_IRON, ...o });
const brass = (o = {}) => ({ color: polished(srgb(0xa87a34), srgb(0xfff0c0), 1, 1.1), ramp: RAMP.METAL_BRASS, ...o });
const silverPin = { color: [0.85, 0.85, 0.88], glyph: G('o'), flags: FLAG.CONTOUR };
const brassPin = { color: [1.0, 0.78, 0.4], glyph: G('o'), flags: FLAG.CONTOUR };
const WALNUT = [srgb(0x3e2a1c), srgb(0xb08a62)];
const wood = (ax, ay, col, o = {}) => ({ color: col, fam: WOOD, grain: [ax, ay, 0], flags: SOLID, ...o });

// ------------------------------------------------------------------ the guns
// Colt Single Action Army, 5 1/2 inch: blued barrel and cylinder, case-hardened frame, walnut
function peacemaker(k) {
  const cylY = -1.35;
  // barrel, with the ejector housing along its right side and the front sight
  k.tube(0.2, 14.0, 0, 0, 0.86, 0.22, steel(), bore(13.0, 0, 0, 0.44));
  k.rod([1.2, -0.66, 0.6], [10.4, -0.66, 0.6], 0.4, steel());
  k.ball([10.2, -0.46, 1.0], 0.3, silverPin);
  k.slab([[12.9, 0.5, 1], [13.75, 0.5, 1], [13.6, 1.4], [13.15, 1.35]], 0, 0.22, 0.08, steel(), { smooth: 1 });
  k.rod([-0.6, cylY, 0], [1.3, cylY, 0], 0.32, steel()); // base pin
  // the frame: front, top strap, recoil shield and the floor under the cylinder
  k.slab([[-0.5, 1.05, 1], [0.8, 1.05, 1], [0.8, -1.0], [0.55, -3.0], [-0.5, -3.4, 1]], 0, 1.08, 0.35, caseMat());
  k.slab([[-5.1, 1.62], [0.3, 1.35], [0.3, 0.72, 1], [-5.1, 0.72, 1]], 0, 0.64, 0.26, caseMat(), { smooth: 1 });
  k.tube(-5.3, -4.0, cylY, 0, 2.2, 0.45, caseMat());
  k.slab([[-5.3, -2.9, 1], [0.6, -2.9, 1], [0.4, -3.8], [-1.8, -4.25], [-5.3, -4.1]], 0, 0.95, 0.35, caseMat(), { smooth: 1 });
  // the cylinder: six chambers bored from the front, six flutes milled between them
  const blued = polished(BLUED, BLUE_HI);
  k.tube(-3.95, -0.45, cylY, 0, 2.05, 0.32, steel({
    // the flutes are cut darker than the lands between them, and the lands catch the light
    color: (x, y, z, nx, ny, nz) => {
      const c = blued(x, y, z, nx, ny, nz), r = len2(y - cylY, z);
      return r < 1.82 && x > -3.3 && x < -1.1 ? mix3(c, [0.01, 0.012, 0.02], 0.75) : r > 1.95 ? cap1(mix3(c, BLUE_HI, 0.25)) : c;
    },
  }), (x, y, z) => {
    const py = y - cylY;
    let d = 1e9;
    for (let i = 0; i < 6; i++) {
      const t = Math.PI / 2 + (i * Math.PI) / 3, f = t + Math.PI / 6;
      d = Math.min(d, extrude(len2(py - Math.sin(t) * 1.3, z - Math.cos(t) * 1.3) - 0.6, x, 1.55)); // a chamber, open at the front
      d = Math.min(d, extrude(len2(py - Math.sin(f) * 2.2, z - Math.cos(f) * 2.2) - 0.62, x + 2.2, 1.1) - 0.1); // a flute
    }
    return d;
  });
  // the hammer: a checkered spur standing up behind the strap
  k.slab([[-4.6, 1.1], [-5.4, 2.2], [-6.8, 3.3], [-8.2, 3.85], [-8.85, 3.1], [-7.8, 2.2], [-6.8, 1.0], [-6.1, -0.2], [-5.6, -1.0], [-4.9, -0.8]], 0, 0.46, 0.18, caseMat());
  // trigger guard and trigger
  k.loop(-3.4, -4.7, 2.15, 1.95, 0.3, 0, 0.44, brightSteel({ color: polished(srgb(0x4a4c56), srgb(0xe8e8ee)) }), (x, y) => -3.7 - y);
  k.slab([[-2.7, -3.6], [-2.4, -4.2], [-2.6, -5.1], [-3.2, -5.8], [-3.35, -5.5], [-3.05, -4.9], [-3.15, -4.1], [-3.4, -3.6]], 0, 0.26, 0.1, caseMat(), { smooth: 1 });
  // the grip frame (steel straps front and back) and the one-piece walnut grip inside it
  const strap = [[-4.8, -0.6, 1], [-6.3, 0.7], [-7.2, -0.6], [-8.0, -2.4], [-8.7, -4.6], [-9.3, -7.0], [-9.8, -9.4], [-9.9, -10.6], [-9.4, -11.4], [-8.2, -11.7], [-7.0, -11.4], [-6.7, -10.4], [-6.5, -8.6], [-6.1, -6.8], [-5.6, -5.4], [-4.9, -4.4, 1]];
  k.slab(strap, 0, 0.62, 0.25, steel());
  const grip = [[-6.3, -1.0], [-7.4, -2.6], [-8.2, -4.8], [-8.8, -7.1], [-9.3, -9.4], [-9.25, -10.7], [-8.4, -11.15], [-7.3, -10.95], [-7.0, -9.6], [-6.8, -7.8], [-6.4, -6.2], [-5.8, -5.0], [-5.5, -3.4]];
  k.slab(grip, 0, 1.34, 0.75, wood(-0.34, -0.94, woodCol(WALNUT[0], WALNUT[1], -0.34, -0.94)));
  k.ball([-7.95, -6.4, 1.28], 0.3, silverPin).ball([-7.95, -6.4, -1.28], 0.3, silverPin);
}

// Remington 1875: longer barrel on a web, plain cylinder, lanyard ring; all of it rusting
function rusty(k) {
  const cylY = -1.35;
  k.tube(0.2, 18.8, 0, 0, 0.86, 0.2, rustMat(), bore(17.8, 0, 0, 0.44));
  k.slab([[17.6, 0.5, 1], [18.6, 0.5, 1], [18.4, 1.25], [17.9, 1.3]], 0, 0.22, 0.08, rustMat(), { smooth: 1 });
  k.slab([[0.3, -0.4, 1], [14.4, -0.4, 1], [14.4, -1.5, 1], [0.3, -3.6, 1]], 0, 0.36, 0.14, rustMat(), { smooth: 0 }); // the web
  k.rod([0.8, -1.2, 0], [15.0, -1.2, 0], 0.45, rustMat());
  k.ball([15.2, -1.2, 0], 0.38, rustMat());
  k.slab([[-0.5, 1.15, 1], [0.7, 1.15, 1], [0.7, -0.6], [0.45, -3.6], [-0.5, -3.9, 1]], 0, 1.12, 0.35, rustMat());
  k.slab([[-5.1, 1.8], [0.3, 1.5], [0.3, 0.72, 1], [-5.1, 0.72, 1]], 0, 0.74, 0.3, rustMat(), { smooth: 1 });
  k.tube(-5.3, -4.0, cylY, 0, 2.25, 0.5, rustMat());
  k.slab([[-5.3, -2.9, 1], [0.5, -2.9, 1], [0.3, -3.9], [-1.8, -4.3], [-5.3, -4.1]], 0, 0.98, 0.35, rustMat(), { smooth: 1 });
  // a plain cylinder: no flutes, just the chamber mouths
  k.tube(-3.95, -0.45, cylY, 0, 2.12, 0.4, rustMat(), (x, y, z) => {
    const py = y - cylY;
    let d = 1e9;
    for (let i = 0; i < 6; i++) {
      const t = Math.PI / 2 + (i * Math.PI) / 3;
      d = Math.min(d, extrude(len2(py - Math.sin(t) * 1.32, z - Math.cos(t) * 1.32) - 0.6, x, 1.5));
    }
    return d;
  });
  k.slab([[-4.6, 1.2], [-5.3, 2.5], [-6.2, 3.7], [-7.3, 4.3], [-7.9, 3.6], [-7.1, 2.6], [-6.5, 1.3], [-6.0, -0.1], [-5.5, -1.0], [-4.9, -0.8]], 0, 0.48, 0.18, rustMat());
  k.loop(-3.3, -4.8, 2.1, 1.85, 0.32, 0, 0.46, rustMat(), (x, y) => -3.8 - y);
  k.slab([[-2.6, -3.7], [-2.3, -4.3], [-2.6, -5.2], [-3.1, -5.7], [-3.25, -5.4], [-3.0, -4.9], [-3.1, -4.2], [-3.3, -3.7]], 0, 0.26, 0.1, rustMat(), { smooth: 1 });
  const strap = [[-4.8, -0.6, 1], [-6.1, 0.9], [-7.0, -0.6], [-7.6, -2.6], [-8.2, -5.0], [-8.8, -7.6], [-9.3, -9.6], [-9.2, -11.0], [-8.3, -11.8], [-7.0, -11.7], [-6.4, -10.6], [-6.1, -8.6], [-5.8, -6.6], [-5.4, -5.2], [-4.9, -4.4, 1]];
  k.slab(strap, 0, 0.64, 0.25, rustMat());
  const grip = [[-6.1, -1.1], [-6.9, -2.8], [-7.5, -5.0], [-8.1, -7.6], [-8.6, -9.7], [-8.45, -10.9], [-7.4, -11.2], [-6.9, -10.4], [-6.7, -8.4], [-6.4, -6.6], [-5.9, -5.2], [-5.5, -3.4]];
  // worn grips: the finish rubbed off where the hand goes, a crack down one panel
  const worn = woodCol(srgb(0x3a2a1e), srgb(0x9a8468), -0.3, -0.95, 1.3, 0.9);
  k.slab(grip, 0, 1.3, 0.7, wood(-0.3, -0.95, (x, y, z, nx, ny, nz) => {
    const c = worn(x, y, z, nx, ny, nz), crack = Math.abs(x + 6.95 + (y + 6) * 0.18 + Math.sin(y * 2.1) * 0.12);
    return crack < 0.13 && z > 0 && y < -3.5 && y > -9 ? [0.02, 0.015, 0.01] : c;
  }));
  k.ball([-7.5, -6.6, 1.24], 0.3, { ...silverPin, color: [0.5, 0.42, 0.36] }).ball([-7.5, -6.6, -1.24], 0.3, { ...silverPin, color: [0.5, 0.42, 0.36] });
  k.ring([-7.8, -12.55, 0], [0, 0, 1], 0.95, 0.2, rustMat({ k: 0 })); // the lanyard ring
}

// a coach gun: two short barrels side by side, outside hammers, a walnut stock with a checkered wrist
function coachGun(k) {
  const BR = 1.45, BZ = 1.42;
  for (const z of [BZ, -BZ]) k.tube(0, 31, 0, z, BR, 0.25, steel(), bore(30, 0, z, 0.95));
  k.slab([[0.4, 0.85, 1], [30.6, 0.85, 1], [30.6, 1.5, 1], [0.4, 1.55, 1]], 0, 0.42, 0.15, steel(), { smooth: 0 }); // top rib
  k.slab([[0.4, -0.8, 1], [28, -0.8, 1], [28, -1.4, 1], [0.4, -1.4, 1]], 0, 0.42, 0.15, steel(), { smooth: 0 });
  k.ball([30.1, 1.7, 0], 0.32, brassPin);
  k.slab([[2, -0.9], [15.8, -0.9], [17.4, -1.5], [16.8, -2.6], [2.2, -2.7], [1.4, -1.8]], 0, 1.75, 0.9, wood(1, 0, woodCol(WALNUT[0], WALNUT[1], 1, 0.05)));
  // the action and the lock plates, case hardened
  k.slab([[-9.5, 1.35, 1], [0.2, 1.35], [0.7, 0.6], [0.7, -1.9], [-1.0, -3.1], [-9.5, -3.5, 1]], 0, 1.98, 0.5, caseMat(), { smooth: 1 });
  k.slab([[-5.5, 0.9], [-15.5, 0.1], [-16.6, -1.5], [-15.0, -2.7], [-5.5, -2.9]], 0, 1.86, 0.45, caseMat());
  for (const z of [1.62, -1.62]) {
    k.slab([[-7.3, 0.9], [-8.3, 2.2], [-9.4, 3.6], [-10.9, 4.8], [-12.2, 5.0], [-12.4, 4.2], [-11.0, 3.2], [-10.0, 1.6], [-9.6, 0.0], [-7.8, -0.4]], z, 0.42, 0.16, caseMat());
    k.ball([-8.6, 0.35, z * 1.18], 0.36, silverPin); // the hammer screw
  }
  k.slab([[-9.0, 1.65], [-13.2, 1.45], [-13.4, 1.0], [-9.0, 1.1]], 0, 0.5, 0.2, steel(), { smooth: 1 }); // top lever
  k.loop(-6.4, -3.9, 3.0, 1.75, 0.32, 0, 0.46, steel(), (x, y) => -3.1 - y);
  k.slab([[-9.4, -3.05, 1], [-16.0, -3.65], [-16.0, -4.15], [-9.4, -3.65, 1]], 0, 0.46, 0.18, steel(), { smooth: 1 });
  for (const dx of [0, -1.5]) k.slab([[-5.2 + dx, -3.2], [-5.0 + dx, -3.8], [-5.3 + dx, -4.6], [-5.85 + dx, -4.85], [-5.7 + dx, -4.2], [-5.75 + dx, -3.2]], 0, 0.22, 0.09, steel(), { smooth: 1 });
  // the stock: narrow at the wrist, checkered where the hand goes, the butt flaring
  const walnut = woodCol(WALNUT[0], WALNUT[1], 1, 0.08);
  const stock = [[-9.4, 1.15, 1], [-16, 0.5], [-22, -0.25], [-34, -0.6], [-45.6, -0.8, 1], [-46.4, -12.2, 1], [-41, -11.2], [-30, -7.4], [-22, -5.2], [-16, -4.0], [-9.4, -3.25, 1]];
  k.slab(stock, 0, (x) => 1.5 + 0.55 * smoothstep(-19, -31, x), 1.1, wood(1, 0.06, (x, y, z, nx, ny, nz) => {
    const c = walnut(x, y, z, nx, ny, nz);
    if (x < -10.8 && x > -19.5 && y < 0.4 && y > -3.6) {
      const a = (x + y) * 1.35, b = (x - y) * 1.35, line = Math.min(Math.abs(a - Math.round(a)), Math.abs(b - Math.round(b)));
      return line < 0.14 ? mix3(c, [0.01, 0.006, 0.004], 0.85) : mix3(c, WALNUT[1], 0.25);
    }
    return c;
  }), { hMax: 2.05 });
  k.slab([[-45.4, -0.55], [-46.6, -0.65], [-47.4, -12.45], [-46.2, -12.45]], 0, 2.08, 0.45, steel(), { smooth: 1 }); // butt plate
}

// Winchester: brass receiver, lever, octagonal barrel over its magazine, crescent butt plate
function winchester(k) {
  k.oct(0, 44, 0, 0, 1.22, steel(), bore(43, 0, 0, 0.6));
  k.slab([[42.3, 0.85, 1], [43.6, 0.85, 1], [43.4, 1.75], [42.8, 1.75]], 0, 0.22, 0.08, steel(), { smooth: 1 });
  k.slab([[10.8, 0.85, 1], [13.2, 0.85, 1], [13.0, 1.5], [11.1, 1.65]], 0, 0.55, 0.2, steel(), { smooth: 1 });
  k.tube(0, 39.8, -2.2, 0, 0.98, 0.2, steel());
  k.tube(39.6, 41.4, -2.2, 0, 1.1, 0.3, steel());
  k.slab([[38.3, 1.25, 1], [39.5, 1.25, 1], [39.5, -3.05, 1], [38.3, -3.05, 1]], 0, 1.28, 0.55, steel()); // barrel band
  k.slab([[0.5, -0.3, 1], [21.6, -0.3], [22.6, -1.1], [22.4, -2.95], [0.5, -3.1, 1]], 0, 1.48, 0.75, wood(1, 0, woodCol(WALNUT[0], WALNUT[1], 1, 0.03)));
  k.slab([[21.5, -0.25, 1], [23.0, -0.25, 1], [23.0, -3.0, 1], [21.5, -3.05, 1]], 0, 1.4, 0.55, steel(), { smooth: 1 });
  // the receiver: brass, with the loading gate let into its right side and two side-plate screws
  k.slab([[-14.2, 1.45, 1], [-0.2, 1.45], [0.35, 0.9], [0.35, -3.2], [-3.0, -3.95], [-14.2, -3.95, 1]], 0, 1.78, 0.45, brass(), { smooth: 1 });
  k.slab([[-6.6, -0.5, 1], [-2.0, -0.5, 1], [-2.0, -2.7, 1], [-6.6, -2.7, 1]], 1.74, 0.16, 0.1, steel(), { smooth: 1 });
  k.ball([-10.6, -1.3, 1.82], 0.32, brassPin).ball([-8.4, 0.5, 1.82], 0.32, brassPin);
  k.slab([[-13.0, 0.6], [-13.9, 1.65], [-15.1, 2.85], [-16.4, 3.35], [-16.75, 2.9], [-15.6, 2.0], [-14.7, 0.8], [-14.5, -0.6], [-13.4, -0.6]], 0, 0.4, 0.16, caseMat());
  // the lever: a bar back from its pivot, a guard round the trigger, the loop for the fingers
  k.slab([[-1.0, -3.7], [-10.5, -4.95], [-10.6, -5.6], [-1.6, -4.5]], 0, 0.44, 0.18, caseMat(), { smooth: 1 });
  k.loop(-15.6, -6.1, 4.6, 2.15, 0.42, 0, 0.44, caseMat(), (x, y) => -4.35 - y);
  k.slab([[-8.3, -3.8], [-8.0, -4.3], [-8.2, -5.0], [-8.75, -5.3], [-8.8, -4.9], [-8.55, -4.4], [-8.8, -3.8]], 0, 0.24, 0.1, caseMat(), { smooth: 1 });
  // the stock and its crescent butt plate
  const butt = [[-45.4, -0.9], [-44.8, -3.5], [-44.6, -6.0], [-45.2, -8.8], [-46.5, -11.6]];
  const stock = [[-14.2, 1.05, 1], [-19, 0.25], [-26, -0.55], [-44.6, -0.85], ...butt.map((p) => [p[0] + 0.6, p[1], 1]), [-38, -9.7], [-28, -6.7], [-20, -5.0], [-14.2, -3.95, 1]];
  k.slab(stock, 0, (x) => 1.38 + 0.5 * smoothstep(-19, -30, x), 1.0, wood(1, 0.05, woodCol(WALNUT[0], WALNUT[1], 1, 0.05)), { hMax: 1.9 });
  k.slab([...butt.map((p) => [p[0] - 0.3, p[1], 1]), ...butt.slice().reverse().map((p) => [p[0] + 0.9, p[1] + (p[1] < -10 ? 0.4 : 0), 1])], 0, 1.92, 0.5, brass(), { smooth: 0 });
}

// a skinning knife: an upswept blade with a long belly, brass bolster and pins, a hickory handle
function knife(k) {
  const spine = [[0, 1.15, 1], [6, 1.2], [10, 1.45], [13.2, 1.95], [15.6, 2.75, 1]];
  const edge = [[14.8, 1.4], [13.6, 0.3], [11.5, -0.55], [8, -0.95], [4, -0.9], [1.2, -0.7], [0, -0.65, 1]];
  const E = []; // the honed edge, as points every 2 mm from the tip back to the bolster
  [spine[4], ...edge].forEach((p, i, a) => { if (i) for (let t = 0; t < 1; t += 0.05) E.push([a[i - 1][0] + (p[0] - a[i - 1][0]) * t, a[i - 1][1] + (p[1] - a[i - 1][1]) * t]); });
  const toEdge = (x, y) => { let d = 1e9; for (const p of E) d = Math.min(d, len2(x - p[0], y - p[1])); return d; };
  const blade = polished(srgb(0x5a606c), srgb(0xeef2f8), 1, 1.3);
  k.slab([...spine, ...edge], 0, (x, y, d2) => 0.24 + 0.16 * smoothstep(0, 1.3, -d2), 0.14, {
    ramp: RAMP.METAL_STEEL, flags: SOLID,
    color: (x, y, z, nx, ny, nz) => {
      const c = blade(x, y, z, nx, ny, nz), e = toEdge(x, y);
      if (e < 0.55) return cap1(mix3(c, [0.95, 0.97, 1.0], 0.6)); // the bevel, bright
      if (Math.abs(y - 0.35 + x * 0.01) < 0.12 && x < 11) return mix3(c, [0.05, 0.06, 0.08], 0.7); // the grind line
      return c;
    },
  }, { hMax: 0.4 });
  k.slab([[-1.5, 1.6], [0.2, 1.38], [0.2, -0.95], [-1.5, -1.3]], 0, 0.78, 0.32, brass(), { smooth: 1 });
  const hickory = woodCol(srgb(0x4a2c16), srgb(0xb0803e), 1, 0.02, 2.2);
  k.slab([[-1.4, 1.45, 1], [-5, 1.55], [-9, 1.45], [-11.6, 1.2], [-12.6, 0.5], [-12.6, -0.6], [-11.8, -1.25], [-8, -1.05], [-5.5, -1.35], [-3.2, -1.15], [-1.4, -1.15, 1]], 0, 0.95, 0.62, wood(1, 0, hickory));
  for (const x of [-3.6, -7.2, -10.6]) k.ball([x, 0.15, 0.98], 0.33, brassPin).ball([x, 0.15, -0.98], 0.33, brassPin);
}

const BUILD = { rusty, colt: peacemaker, shotgun: coachGun, rifle: winchester, knife };

// the brightest three of a palette, the way the reference chips name a metal: "@%." steel
export const chipGlyphs = (ramp) => [...RAMP_CHARS[ramp]].filter((c) => c !== ' ').reverse().slice(0, 3).join('');
const STEEL = chipGlyphs('METAL_STEEL'), IRON = chipGlyphs('METAL_IRON'), BRASS = chipGlyphs('METAL_BRASS');
const GRAIN = '|=/';
// what each is made of, as chips: glyphs, name, ink colour (css)
export const GUN_LOOK = {
  rusty: { chips: [[IRON, 'pitted iron', '#c08a62'], ['=-.', 'worn grips', '#b8a084']] },
  colt: { chips: [[STEEL, 'blued steel', '#a9bde0'], [IRON, 'case iron', '#b6a2c8'], [GRAIN, 'walnut', '#c8875a']] },
  shotgun: { chips: [[STEEL, 'blued steel', '#a9bde0'], [IRON, 'case iron', '#b6a2c8'], [GRAIN, 'walnut', '#c8875a']] },
  rifle: { chips: [[BRASS, 'brass', '#f0c870'], [STEEL, 'blued steel', '#a9bde0'], [GRAIN, 'walnut', '#c8875a']] },
  knife: { chips: [[STEEL, 'carbon steel', '#dfe6f0'], [BRASS, 'brass', '#f0c870'], ['-=:', 'hickory', '#d8a868']] },
};
export const GUN_ORDER = ['knife', 'rusty', 'colt', 'shotgun', 'rifle'];

// Bake one: about `cols` glyph columns from butt to muzzle. Returns the glyph buffer and its
// bounds (centimetres).
export function bakeGun(kind, { lineArt = false, cols = 76 } = {}) {
  let k = new Smith(lineArt);
  BUILD[kind](k);
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const p of k.s.prims) { x0 = Math.min(x0, p.min[0]); x1 = Math.max(x1, p.max[0]); }
  const res = (x1 - x0) / cols;
  k = new Smith(lineArt, res);
  BUILD[kind](k);
  const buf = k.s.bake({ res, rowK: 1.25, seed: 77 + kind.length }); // rows a little shorter than a figure's: a gun is all horizontals
  // tighten the bounds to the glyphs themselves
  const f = buf.f32;
  x0 = y0 = z0 = 1e9; x1 = y1 = z1 = -1e9;
  for (let i = 0; i < buf.count; i++) {
    const x = f[i * 8], y = f[i * 8 + 1], z = f[i * 8 + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return { buf, res, min: [x0, y0, z0], max: [x1, y1, z1] };
}
