// Frontier architecture, typeset. A building is a set of wall and roof panels; each panel is a
// grid of glyphs lying in its plane (so a facade is literally a page of text) over a dark
// proxy quad. The characters draw the material: lap siding is ruled in - and =, barn boards
// and battens run in : ! |, brick is laid in [ ], adobe is stippled plaster, shingles are
// coursed _ with staggered | joints under a ^ ridge, tin is seamed. Windows, doors, cornices,
// galleries and signboards are typeset pieces of their own. Windows glow after dark.

import { FLAG } from '../engine/batch.js';
import { RAMP, G } from '../engine/atlas.js';
import { srgb } from '../engine/math.js';
import { COL, post } from './props.js';

const WARM = [1.0, 0.62, 0.26];
const LAMP = [0.86, 0.52, 0.22]; // lamplit glass: dim amber by day, a glow after dark
const SKYGLASS = [0.42, 0.52, 0.62]; // the sky caught in a pane by day
const RECESS = [0.03, 0.028, 0.03];
const IRON = [0.3, 0.3, 0.33];

// integer hash -> [0, 1)
function hash(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// The stroke that draws a line running in direction (du, dv) on a page.
function stroke(du, dv) {
  const a = Math.atan2(dv, du * 2.0); // glyph cells are about twice as tall as their strokes are wide
  const k = Math.round(((a / Math.PI) * 4 + 8)) % 4;
  return ['-', '/', '|', '\\'][k];
}

// --- skins: what a wall, a roof or a deck is made of, and how its glyphs are laid ----------
// Each is { color, ramp | glyph, cw, ch, size, stagger, pattern(cell) }. A pattern returns
// undefined (lay the default), null (leave the paper bare) or overrides.
const SKIN = {
  // lap siding: long horizontal rules, joints staggered course to course
  clap: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_LAP, cw: 0.3, ch: 0.46, size: 2.1, stagger: true, proxyK: 0.72,
    pattern: (c) => {
      if (c.corners && !c.odd && (c.i === 0 || c.i === c.cols - 1)) return { ramp: RAMP.TOWN_GRAIN, color: trim, size: 0.95 };
      if (c.j === 0 && c.vm < 0.6) return { glyph: '=', color: mul(col, 0.62), size: 1.0 };
      const board = 0.88 + 0.22 * hash(c.j, c.L, seed); // each board weathers its own way
      return { shade: board * (c.vm < 1.0 ? 0.8 : 1 + 0.1 * (c.vm / c.h - 0.5)) };
    },
  }),
  // board and batten: battens over the joints, a little grain on the boards between
  batten: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_GRAIN, cw: 0.3, ch: 0.46, size: 1.5, proxyK: 0.7, // ':' stacks into an even dotted line
    pattern: (c) => {
      if (c.j === 0 && c.vm < 0.6) return { ramp: RAMP.TOWN_LAP, color: mul(col, 0.7), size: 1.4 };
      if (c.i % 2) return hash(c.i, c.j, seed + c.L) < 0.62 ? null : { shade: 0.62 };
      return { shade: (0.86 + 0.24 * hash(c.i, c.L, seed)) * (c.vm < 1.0 ? 0.8 : 1) };
    },
  }),
  // running bond
  brick: (col, trim, seed) => ({
    color: col, glyph: '[', cw: 0.25, ch: 0.31, size: 1.16, proxyK: 0.55,
    pattern: (c) => {
      const k = c.i + (c.j & 1), b = k >> 1;
      if (c.j === 0 && c.vm < 0.4) return { glyph: '=', color: mul(trim, 0.7) };
      return { glyph: k & 1 ? ']' : '[', shade: 0.74 + 0.4 * hash(b, c.j, seed) };
    },
  }),
  // adobe under whitewash: soft stipple, patchy, a mud skirt
  adobe: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_PLASTER, cw: 0.3, ch: 0.42, size: 1.75, proxyK: 0.95,
    pattern: (c) => {
      if (c.vm < 0.55) return { ramp: RAMP.TOWN_LAP, color: mul(col, 0.6) };
      // where the plaster has fallen away the mud bricks show, laid in [ ]
      const bx = c.um / 2.6, by = c.vm / 1.9;
      const bare = c.L < 2 && hash(bx | 0, by | 0, seed) < 0.16 && Math.hypot(bx % 1 - 0.5, (by % 1 - 0.5) * 1.3) < 0.4 + 0.08 * hash(c.i, c.j);
      if (bare) {
        const k = c.i + (c.j & 1);
        return { glyph: k & 1 ? ']' : '[', color: mul(col, 0.62 + 0.2 * hash(k >> 1, c.j, seed)), size: 1.15 };
      }
      const n = hash(c.i, c.j, seed * 7 + c.L);
      const patch = hash((c.um / 1.7) | 0, (c.vm / 1.3) | 0, seed + 1);
      if (n < 0.2 + patch * 0.25) return null;
      return { shade: 0.86 + 0.3 * patch };
    },
  }),
  // wood shingles: coursed, joints broken every row, a capped ridge, a shadowed eave
  shingle: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_COURSE, cw: 0.3, ch: 0.36, size: 1.7, stagger: true, proxyK: 0.7,
    pattern: (c) => {
      if (c.j === c.rows - 1) return { glyph: '=', color: mul(col, 1.15), size: 1.1 };
      if (c.j === 0) return { glyph: '=', color: mul(col, 0.55), size: 1.05 };
      return { shade: 0.86 + 0.26 * hash(c.j, c.L, seed) * (0.8 + 0.4 * hash(c.i >> 2, c.j >> 1, seed)) };
    },
  }),
  // corrugated tin: standing seams, rust down a few of them
  tin: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_GRAIN, cw: 0.26, ch: 0.42, size: 1.5, proxyK: 0.62,
    pattern: (c) => {
      if (c.j === c.rows - 1) return { glyph: '=', color: mul(col, 1.1), size: 1.0 };
      if (c.j === 0) return { glyph: '-', color: mul(col, 0.6), size: 1.1 };
      const sheet = hash((c.i / 6) | 0, c.L, seed); // sheets of iron, each a little different
      if (hash(c.i, seed, 3) < 0.18) return { color: [0.6, 0.32, 0.18], shade: (c.i % 2 ? 0.5 : 0.9) * (0.8 + 0.3 * hash(c.j >> 1, c.i)) };
      return { shade: (c.i % 2 ? 0.52 : 1.0) * (0.86 + 0.24 * sheet) };
    },
  }),
  // a flat roof: gravel and tar inside a coped parapet
  flat: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_PLASTER, cw: 0.34, ch: 0.42, size: 1.2, proxyK: 0.7,
    pattern: (c) => {
      if (c.j === 0 || c.j === c.rows - 1) return { glyph: '=', color: trim };
      if (c.i === 0 || c.i === c.cols - 1) return { glyph: '|', color: trim, size: 1.0 };
      return hash(c.i, c.j, seed + c.L) < 0.55 ? null : { shade: 0.7 + 0.4 * hash(c.i >> 2, c.j >> 2) };
    },
  }),
  // boardwalk planks across the walk, a fascia board along the street
  deck: (col, trim, seed) => ({
    color: col, ramp: RAMP.TOWN_GRAIN, cw: 0.24, ch: 0.42, size: 1.5, proxyK: 0.8,
    pattern: (c) => {
      if (c.j === 0) return { glyph: '=', color: mul(col, 0.8), size: 1.05 };
      return { shade: 0.8 + 0.3 * hash(c.i, c.L, seed) };
    },
  }),
};

export class Builder {
  // text: the fine type of every page (it also casts the buildings' shadows); coarse: the 2x and
  // 4x sizes of the same pages, which only stand in for it at a distance.
  constructor(ink, cards, mesh, land, text, coarse = text) {
    this.text = text;
    this.coarse = coarse;
    this.ink = ink;
    this.cards = cards;
    this.mesh = mesh;
    this.land = land;
    this.lights = [];
    this.signs = []; // { id, text, faces: [{ c, u, n }], size, adv, col, emis, at }
    this.rects = []; // wall footprints for collision: { x, z, hw, hd, yaw }
  }

  frame(x, z, yaw, y = null) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const y0 = y ?? this.land.heightAt(x, z);
    return {
      p: (lx, ly, lz) => [x + lx * c + lz * s, y0 + ly, z - lx * s + lz * c],
      d: (lx, ly, lz) => [lx * c + lz * s, ly, -lx * s + lz * c],
    };
  }

  // A page in space: origin (bottom-left), unit axes u (across) and v (up the page), normal n.
  page(F, o, u, v, n) {
    return { O: F.p(...o), U: F.d(...u), V: F.d(...v), N: F.d(...n) };
  }
  at(P, um, vm, lift = 0) {
    return [P.O[0] + P.U[0] * um + P.V[0] * vm + P.N[0] * lift, P.O[1] + P.U[1] * um + P.V[1] * vm + P.N[1] * lift, P.O[2] + P.U[2] * um + P.V[2] * vm + P.N[2] * lift];
  }

  // One typeset glyph on a page. g: a character, or a ramp id (light chooses the character).
  put(P, um, vm, size, col, g, cls, emis = 0, lift = 0.02) {
    const p = this.at(P, um, vm, lift), ramp = typeof g === 'number', buf = cls > 1 ? this.coarse : this.text;
    buf.push(p[0], p[1], p[2], size, col[0], col[1], col[2], emis, P.N[0], P.N[1], P.N[2], 0, ramp ? g : G(g),
      FLAG.PLANAR | (ramp ? FLAG.RAMP : 0) | (emis > 0 ? FLAG.NIGHT : 0));
    buf.cls(cls);
  }
  // A ruled line of glyphs from (u0, v0) to (u1, v1), ends included.
  rule(P, u0, v0, u1, v1, pitch, size, col, g, cls, emis = 0, lift = 0.02) {
    const n = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / pitch));
    for (let i = 0; i <= n; i++) this.put(P, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n, size, col, g, cls, emis, lift);
  }
  // A dark recess (window glass, doorway) just proud of the wall.
  recess(P, u0, v0, u1, v1, col = RECESS) {
    this.mesh.quad(this.at(P, u0, v0, 0.035), this.at(P, u1, v0, 0.035), this.at(P, u1, v1, 0.035), this.at(P, u0, v1, 0.035), col);
  }

  // A rectangle of text in three sizes (the shader shows whichever is legible).
  // fn(cell) may return null (leave blank), undefined (the skin decides) or overrides:
  // { glyph, ramp, color, shade, size, emis, du, dv }.
  panel(F, o, u, v, n, w, h, mat, fn, proxy = true) {
    const P = this.page(F, o, u, v, n);
    for (let L = 0; L < 3; L++) {
      const k = 1 << L;
      const cw = (mat.cw ?? 0.31) * k, ch = (mat.ch ?? 0.46) * k;
      if (L > 0 && (w < cw * 1.5 || h < ch * 0.8)) break;
      const cols = Math.max(1, Math.round(w / cw)), rows = Math.max(1, Math.round(h / ch));
      const sw = w / cols, sh = h / rows;
      const base = sh * (mat.size ?? 1.12);
      const c = { um: 0, vm: 0, i: 0, j: 0, cols, rows, sw, sh, L, odd: false, w, h, corners: !!mat.corners };
      for (let j = 0; j < rows; j++) {
        const odd = !!mat.stagger && (j & 1) === 1;
        const ncol = odd ? cols - 1 : cols;
        for (let i = 0; i < ncol; i++) {
          c.um = (i + (odd ? 1 : 0.5)) * sw; c.vm = (j + 0.5) * sh; c.i = i; c.j = j; c.odd = odd;
          let r = fn ? fn(c) : undefined;
          if (r === undefined && mat.pattern) r = mat.pattern(c);
          if (r === null) continue;
          let col = mat.color, g = mat.glyph !== undefined ? mat.glyph : mat.ramp, size = base, emis = 0, um = c.um, vm = c.vm;
          if (r) {
            if (r.color) col = r.color;
            if (r.glyph !== undefined) g = r.glyph;
            else if (r.ramp !== undefined) g = r.ramp;
            if (r.emis) emis = r.emis;
            if (r.shade) col = mul(col, r.shade);
            if (r.size) size = sh * r.size;
            if (r.du) um += r.du * sw;
            if (r.dv) vm += r.dv * sh;
          }
          this.put(P, um, vm, size, col, g, L + 1, emis, 0);
        }
      }
    }
    if (proxy) {
      const a = P.O, b = this.at(P, w, 0), cc = this.at(P, w, h), d = this.at(P, 0, h);
      const pc = mat.proxy || mul(mat.color, mat.proxyK ?? 0.8);
      if (mat.tri) this.mesh.tri(a, b, [(d[0] + cc[0]) / 2, (d[1] + cc[1]) / 2, (d[2] + cc[2]) / 2], pc);
      else this.mesh.quad(a, b, cc, d, pc);
    }
    return P;
  }

  // --- openings -----------------------------------------------------------------------------
  // A framed window: head and sill, jambs, a muntin cross, panes that hold the sky by day and
  // lamplight after dark; curtains, shutters or bars when asked. Typeset at three sizes.
  window(P, win, trim, seed) {
    const { u0, u1, v0, v1 } = win, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, ww = u1 - u0, wh = v1 - v0;
    this.recess(P, u0, v0, u1, v1);
    const lit = win.lit, shut = win.shutters;
    const paneG = lit ? '#' : RAMP.GLASS, paneC = lit ? LAMP : [0.16, 0.2, 0.26], paneE = lit ? 1 : 0;
    // fine
    this.rule(P, u0 - 0.12, v1 + 0.07, u1 + 0.12, v1 + 0.07, 0.21, 0.5, trim, '=', 1);
    this.rule(P, u0 - 0.2, v0 - 0.06, u1 + 0.2, v0 - 0.06, 0.21, 0.5, mul(trim, 0.85), '=', 1);
    for (const ue of [u0 + 0.03, u1 - 0.03]) this.rule(P, ue, v0 + 0.17, ue, v1 - 0.17, 0.33, 0.5, trim, '|', 1);
    const pu = ww / 4 - 0.02, pv = wh / 4;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const x = uc + sx * pu, y = vc + sy * pv;
        if (lit && win.curtain && sy > 0) this.put(P, x + sx * 0.05, y, 0.62, win.curtain, sx < 0 ? '(' : ')', 1, 0.5, 0.05);
        else this.put(P, x, y, 0.6, paneC, paneG, 1, paneE, 0.05);
      }
    }
    if (!win.bars) {
      this.put(P, uc, vc + pv, 0.62, mul(trim, 0.8), '|', 1, 0, 0.05);
      this.put(P, uc, vc - pv, 0.62, mul(trim, 0.8), '|', 1, 0, 0.05);
      this.put(P, uc - pu, vc, 0.5, mul(trim, 0.8), '-', 1, 0, 0.05);
      this.put(P, uc + pu, vc, 0.5, mul(trim, 0.8), '-', 1, 0, 0.05);
      this.put(P, uc, vc, 0.5, mul(trim, 0.8), '+', 1, 0, 0.05);
    } else {
      for (let k = 1; k < 5; k++) this.rule(P, u0 + (ww * k) / 5, v0 + 0.12, u0 + (ww * k) / 5, v1 - 0.12, 0.34, 0.5, IRON, '|', 1, 0, 0.06);
    }
    if (!lit) this.put(P, uc + pu, vc + pv, 0.5, SKYGLASS, '/', 1, 0, 0.07); // a glint of sky
    if (shut) {
      for (const ue of [u0 - 0.33, u1 + 0.33]) {
        this.rule(P, ue, v0 + 0.08, ue, v1 - 0.08, 0.19, 0.44, shut, '=', 1);
      }
    }
    // middle
    this.rule(P, u0 - 0.1, v1 + 0.08, u1 + 0.1, v1 + 0.08, 0.44, 0.9, trim, '=', 2);
    this.rule(P, u0 - 0.15, v0 - 0.06, u1 + 0.15, v0 - 0.06, 0.44, 0.9, mul(trim, 0.85), '=', 2);
    for (const sx of [-1, 1]) this.put(P, uc + sx * pu, vc, 1.05, paneC, paneG, 2, paneE, 0.05);
    if (shut) for (const ue of [u0 - 0.33, u1 + 0.33]) this.rule(P, ue, v0 + 0.2, ue, v1 - 0.2, 0.4, 0.86, shut, '=', 2);
    // coarse
    this.put(P, uc, vc, Math.max(1.6, wh * 1.05), paneC, paneG, 3, paneE, 0.05);
  }

  // A doorway. kind: 'panel' (a closed door), 'batwing', 'open', 'barn' (double doors, braced),
  // 'arch' (round headed, open).
  door(P0, dr, trim, wallCol) {
    const P = dr.v0 ? { ...P0, O: this.at(P0, 0, dr.v0) } : P0; // a doorway can start above the ground (lofts, belfries)
    const { u0, u1, kind } = dr, v1 = dr.v1 - (dr.v0 || 0), uc = (u0 + u1) / 2, dw = u1 - u0;
    const fillG = dr.fillG ?? ':', fillC = dr.light || LAMP;
    const open = kind === 'open' || kind === 'batwing' || kind === 'arch';
    const leaf = mul(wallCol, 0.55);
    const glow = dr.glow ?? 0.55;
    if (kind === 'arch') {
      // jambs up to the springing, then the arch ring drawn stroke by stroke
      const r = dw / 2, spring = v1 - r;
      this.recess(P, u0, 0, u1, spring);
      this.mesh.tri(this.at(P, u0, spring, 0.035), this.at(P, u1, spring, 0.035), this.at(P, uc, v1, 0.035), RECESS);
      for (const L of [0, 1]) {
        const k = 1 << L, pitch = 0.32 * k, size = 0.5 * k;
        for (const ue of [u0, u1]) this.rule(P, ue, 0.2 * k, ue, spring, pitch, size, trim, '|', L + 1);
        const n = Math.max(3, Math.round((Math.PI * r) / pitch));
        for (let i = 1; i < n; i++) {
          const a = Math.PI - (Math.PI * i) / n, du = Math.cos(a), dv = Math.sin(a);
          this.put(P, uc + du * r, spring + dv * r, size, trim, stroke(-dv, du), L + 1);
        }
        // lamplight inside
        if (dr.fill === false) continue;
        for (let y = 0.35 * k; y < spring + r * 0.5; y += 0.46 * k) {
          for (let x = u0 + 0.3 * k; x < u1 - 0.2 * k; x += 0.34 * k) {
            if (y > spring && Math.hypot(x - uc, y - spring) > r - 0.25 * k) continue;
            this.put(P, x, y, size * 0.9, fillC, fillG, L + 1, glow, 0.05);
          }
        }
      }
      return;
    }
    this.recess(P, u0, 0, u1, v1, open ? RECESS : mul(leaf, 0.6));
    for (const L of [0, 1]) {
      const k = 1 << L, pitch = 0.32 * k, size = 0.5 * k;
      for (const ue of [u0, u1]) this.rule(P, ue, 0.18 * k, ue, v1 - 0.1, pitch, size, trim, '|', L + 1);
      this.rule(P, u0 - 0.12, v1 + 0.08, u1 + 0.12, v1 + 0.08, 0.21 * k, size, trim, '=', L + 1);
      if (kind === 'panel') {
        // planks, a transom of glass above, a brass knob
        for (let x = u0 + 0.2 * k; x < u1 - 0.1 * k; x += 0.22 * k) this.rule(P, x, 0.2 * k, x, v1 - 0.6, 0.34 * k, size, leaf, RAMP.TOWN_GRAIN, L + 1, 0, 0.05);
        this.rule(P, u0 + 0.22, v1 - 0.28, u1 - 0.22, v1 - 0.28, 0.26 * k, size * 0.95, LAMP, '#', L + 1, 0.7, 0.05);
        if (L === 0) this.put(P, u1 - 0.3, 1.05, 0.26, [0.9, 0.7, 0.35], 'o', 1, 0, 0.06);
      } else if (kind === 'barn') {
        // two braced leaves: a frame of rails, boards between, an X in each
        for (const [a, b] of [[u0, uc], [uc, u1]]) {
          for (const y of [0.15, v1 / 2, v1 - 0.15]) this.rule(P, a + 0.12, y, b - 0.12, y, 0.22 * k, size, trim, '=', L + 1, 0, 0.05);
          for (let x = a + 0.3 * k; x < b - 0.15 * k; x += 0.3 * k) this.rule(P, x, 0.4 * k, x, v1 - 0.4 * k, 0.34 * k, size, leaf, RAMP.TOWN_GRAIN, L + 1, 0, 0.04);
          for (const [ya, yb] of [[0.15, v1 / 2], [v1 / 2, v1 - 0.15]]) {
            const du = b - a - 0.3, dv = yb - ya;
            this.rule(P, a + 0.15, ya + 0.1, b - 0.15, yb - 0.1, 0.34 * k * Math.hypot(du, dv) / dv, size * 1.05, trim, stroke(du, dv), L + 1, 0, 0.06);
            this.rule(P, b - 0.15, ya + 0.1, a + 0.15, yb - 0.1, 0.34 * k * Math.hypot(du, dv) / dv, size * 1.05, trim, stroke(-du, dv), L + 1, 0, 0.06);
          }
        }
      } else {
        // an open doorway: lamplight (or forge light) inside
        for (let y = 0.3 * k; y < v1 - 0.2 * k; y += 0.46 * k) {
          for (let x = u0 + 0.3 * k; x < u1 - 0.2 * k; x += 0.34 * k) this.put(P, x, y, size * 0.9, fillC, fillG, L + 1, glow, 0.05);
        }
        if (kind === 'batwing') {
          // two swinging leaves of louvres at chest height
          for (const [a, b] of [[u0 + 0.12, uc - 0.04], [uc + 0.04, u1 - 0.12]]) {
            for (let y = 0.8; y <= 1.75; y += 0.17 * k) this.rule(P, a + 0.06, y, b - 0.06, y, 0.2 * k, size * 0.9, trim, '=', L + 1, 0, 0.07);
            this.rule(P, a, 0.75, a, 1.8, 0.3 * k, size, trim, '|', L + 1, 0, 0.07);
            this.rule(P, b, 0.75, b, 1.8, 0.3 * k, size, trim, '|', L + 1, 0, 0.07);
          }
        }
      }
    }
  }

  // Big planar lettering centred at local (cx, cy, cz).
  sign(F, text, cx, cy, cz, u, n, size, col, emis = 0) {
    const U = F.d(...u), Nn = F.d(...n), C = F.p(cx, cy, cz);
    const face = { c: [C[0] + Nn[0] * 0.06, C[1] + Nn[1] * 0.06, C[2] + Nn[2] * 0.06], u: U, n: Nn };
    let spec = this.signs.find((s) => s.id === text);
    if (spec) spec.faces.push(face);
    else this.signs.push((spec = { id: text, text, faces: [face], size, adv: size * 0.62, col, emis, at: null }));
    return spec;
  }

  // A sign that stands on its own (a well, a headstone). Same id again adds another face.
  signAt(id, text, c, u, n, size, col, at, emis = 0.1) {
    const face = { c, u, n };
    let spec = this.signs.find((s) => s.id === id);
    if (spec) spec.faces.push(face);
    else this.signs.push((spec = { id, text, faces: [face], size, adv: size * 0.62, col, emis, at }));
    return spec;
  }

  // A painted signboard with a ruled border: ends can be plain, starred or pointed.
  signboard(P, uc, vc, bw, bh, board, edge, ends = '|') {
    const u0 = uc - bw / 2, u1 = uc + bw / 2, v0 = vc - bh / 2, v1 = vc + bh / 2;
    this.mesh.quad(this.at(P, u0, v0, 0.04), this.at(P, u1, v0, 0.04), this.at(P, u1, v1, 0.04), this.at(P, u0, v1, 0.04), board);
    for (let L = 0; L < 3; L++) {
      const k = 1 << L, pitch = 0.2 * k, size = 0.42 * k;
      if (bh < size * 1.2) break;
      this.rule(P, u0 + 0.1 * k, v1 - 0.06 * k, u1 - 0.1 * k, v1 - 0.06 * k, pitch, size, edge, '=', L + 1, 0, 0.05);
      this.rule(P, u0 + 0.1 * k, v0 + 0.06 * k, u1 - 0.1 * k, v0 + 0.06 * k, pitch, size, edge, '=', L + 1, 0, 0.05);
      for (const [ue, s] of [[u0 + 0.1 * k, -1], [u1 - 0.1 * k, 1]]) {
        if (ends === '|') this.rule(P, ue, v0 + 0.26 * k, ue, v1 - 0.26 * k, 0.3 * k, size, edge, '|', L + 1, 0, 0.05);
        else if (ends === '*') this.put(P, ue + s * 0.2 * k, vc, size * 1.5, mix(edge, [1, 0.85, 0.4], 0.5), '*', L + 1, 0.3, 0.05);
        else this.put(P, ue + s * 0.12 * k, vc, bh * 0.95, edge, s < 0 ? '<' : '>', L + 1, 0, 0.05);
      }
    }
  }

  // The classic frontier building: box, gable hidden behind a false front, porch, sign.
  building(o) {
    const { x, z, yaw, w, d, h } = o;
    const seed = o.seed || ((x * 31 + z * 17) | 0);
    const F = this.frame(x, z, yaw, o.y);
    const trim = o.trim || mul(o.wall, 1.35);
    const skinKind = o.skin || 'clap';
    const wall = { ...SKIN[skinKind](o.wall, trim, seed), corners: true };
    const gableMat = { ...SKIN[skinKind](o.wall, trim, seed + 1), tri: true };
    const roofCol = o.roof || COL.woodDark;
    const roofMat = SKIN[o.top || 'shingle'](roofCol, trim, seed);
    const rise = o.flat ? 0 : (w / 2) * (o.pitch ?? 0.5);
    const hf = o.falseFront === false ? h : h + rise + (o.crown ?? 1.0);
    const stories = o.stories || 1;
    const porch = o.porch !== false;

    // openings in each wall, in wall metres
    const windows = (width, count, door) => {
      const out = [];
      for (let s = 0; s < stories; s++) {
        const v0 = 1.05 + s * 3.2, big = o.display && s === 0 && door;
        const n = big ? 2 : count;
        for (let k = 0; k < n; k++) {
          const uc = big ? width / 2 + (k ? 1 : -1) * Math.min(width * 0.28, 3.1) : (width * (k + 0.5)) / n;
          if (door && s === 0 && Math.abs(uc - width / 2) < 1.6) continue;
          const hw = big ? 1.15 : 0.62, hh = big ? 2.0 : 1.55;
          const lit = hash(k * 7 + s * 13, seed, 5) > 0.22;
          out.push({ u0: uc - hw, u1: uc + hw, v0: big ? 0.85 : v0, v1: (big ? 0.85 : v0) + hh, lit, bars: o.bars && s === 0,
            shutters: o.shutters && !big ? srgb(o.shutters) : null, curtain: o.curtain && hash(k, s, seed) < 0.6 ? srgb(o.curtain) : null });
        }
      }
      return out;
    };
    const cut = (list, pad = 0.25) => (c) => {
      for (const q of list) if (c.um > q.u0 - pad - (q.shutters ? 0.45 : 0) && c.um < q.u1 + pad + (q.shutters ? 0.45 : 0) && c.vm > (q.v0 ?? 0) - pad && c.vm < q.v1 + pad + 0.05) return null;
      return undefined;
    };

    // --- front: the face of the business ---
    const dw = o.door === 'barn' ? 3.6 : o.door === 'arch' ? 1.6 : 1.5;
    const dh = o.door === 'barn' ? 3.9 : o.door === 'arch' ? 2.7 : 2.4;
    const door = { u0: w / 2 - dw / 2, u1: w / 2 + dw / 2, v0: 0, v1: dh, kind: o.door || (o.batwing ? 'batwing' : 'panel'), light: o.doorLight, glow: o.doorGlow };
    const fwin = windows(w, Math.max(1, Math.floor(w / 3.2)), true);
    const loft = o.loft ? { u0: w / 2 - 0.9, u1: w / 2 + 0.9, v0: h - 0.3, v1: h + 1.5, kind: 'open', glow: 0 } : null;
    const fcut = cut(loft ? [...fwin, door, loft] : [...fwin, door]);
    // a stepped false front for some, square for the rest
    const step = o.stepped ? 0.9 : 0;
    const topAt = (um) => (step && Math.abs(um - w / 2) < w * 0.3 ? hf + step : hf);
    const frontFn = (c) => {
      const cr = fcut(c);
      if (cr === null) return null;
      if (hf > h + 0.2) {
        const top = topAt(c.um);
        if (c.vm > top) return null;
        if (c.vm > top - c.sh) return { glyph: '=', color: trim, size: 1.05 };
        if (o.cornice !== false && c.vm > top - c.sh * 2 && c.vm > h) return c.i % 2 ? null : { glyph: '"', color: mul(trim, 0.9), size: 1.0 };
      }
      return undefined;
    };
    const FP = this.panel(F, [-w / 2, 0, d / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], w, hf + step, { ...wall, proxy: null }, frontFn, false);
    {
      const pc = mul(o.wall, wall.proxyK ?? 0.8);
      this.mesh.quad(this.at(FP, 0, 0), this.at(FP, w, 0), this.at(FP, w, hf), this.at(FP, 0, hf), pc);
      if (step) this.mesh.quad(this.at(FP, w * 0.2, hf), this.at(FP, w * 0.8, hf), this.at(FP, w * 0.8, hf + step), this.at(FP, w * 0.2, hf + step), pc);
    }
    for (const q of fwin) this.window(FP, q, trim, seed);
    this.door(FP, door, trim, o.wall);
    if (loft) this.door(FP, { ...loft, fillG: '"', light: [0.82, 0.68, 0.32] }, trim, o.wall); // the hayloft, hay showing

    // --- back and sides ---
    const bwin = windows(w, 1, false), sn = Math.max(1, Math.floor(d / 5));
    const swin = windows(d, sn, false);
    const BP = this.panel(F, [w / 2, 0, -d / 2], [-1, 0, 0], [0, 1, 0], [0, 0, -1], w, h, wall, cut(bwin));
    for (const q of bwin) this.window(BP, q, trim, seed + 1);
    const RP = this.panel(F, [w / 2, 0, d / 2], [0, 0, -1], [0, 1, 0], [1, 0, 0], d, h, wall, cut(swin));
    for (const q of swin) this.window(RP, q, trim, seed + 2);
    const LP = this.panel(F, [-w / 2, 0, -d / 2], [0, 0, 1], [0, 1, 0], [-1, 0, 0], d, h, wall, cut(swin));
    for (const q of swin) this.window(LP, q, trim, seed + 3);

    // --- roof ---
    if (rise > 0) {
      const sl = Math.hypot(w / 2 + 0.35, rise * (1 + 0.7 / w)), ux = (w / 2) / Math.hypot(w / 2, rise), uy = rise / Math.hypot(w / 2, rise);
      this.panel(F, [-w / 2 - 0.3, h - 0.3 * uy / ux, -d / 2 - 0.3], [0, 0, 1], [ux, uy, 0], [-uy, ux, 0], d + 0.6, sl, roofMat);
      this.panel(F, [w / 2 + 0.3, h - 0.3 * uy / ux, d / 2 + 0.3], [0, 0, -1], [-ux, uy, 0], [uy, ux, 0], d + 0.6, sl, roofMat);
      // gable ends
      const gable = (c) => (c.vm > rise * (1 - Math.abs(c.um - w / 2) / (w / 2)) - c.sh * 0.3 ? null : undefined);
      this.panel(F, [w / 2, h, -d / 2], [-1, 0, 0], [0, 1, 0], [0, 0, -1], w, rise, gableMat, gable);
      if (o.falseFront === false) {
        this.panel(F, [-w / 2, h, d / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], w, rise, gableMat, (c) => {
          if (loft && Math.abs(c.um - w / 2) < 1.15 && c.vm < 1.75) return null;
          return gable(c);
        });
      }
    } else {
      this.panel(F, [-w / 2, h, d / 2], [1, 0, 0], [0, 0, -1], [0, 1, 0], w, d, SKIN.flat(o.roof || srgb(0x9a8468), trim, seed));
    }

    // --- porch: boardwalk, posts with knee braces, an awning (or a gallery above it) ---
    if (porch) {
      const pd = 2.6, ph = 3.05;
      this.panel(F, [-w / 2, 0.28, d / 2 + pd], [1, 0, 0], [0, 0, -1], [0, 1, 0], w, pd, SKIN.deck(COL.woodPale, trim, seed));
      const l = Math.hypot(pd + 0.3, 0.45);
      // the awning is where the eye passes on its way down the street: plain seamed iron, kept quiet
      const awn = SKIN[o.awning || 'tin'](mul(roofCol, 0.72), trim, seed + 9);
      this.panel(F, [-w / 2 - 0.2, ph - 0.1, d / 2 + pd + 0.3], [1, 0, 0], [0, 0.45 / l, -(pd + 0.3) / l], [0, (pd + 0.3) / l, 0.45 / l], w + 0.4, l,
        { ...awn, pattern: (c) => (c.j === 0 ? { glyph: '=', color: trim, size: 1.0 } : c.j === c.rows - 1 ? null : awn.pattern(c)) });
      // fascia under the awning edge, and a scalloped valance for the grand ones
      const PF = this.page(F, [-w / 2 - 0.2, ph - 0.1, d / 2 + pd + 0.32], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      this.rule(PF, 0.1, -0.12, w + 0.3, -0.12, 0.22, 0.5, trim, '=', 1, 0, 0.03);
      this.rule(PF, 0.1, -0.12, w + 0.3, -0.12, 0.6, 1.0, trim, '=', 2, 0, 0.03);
      if (o.valance) this.rule(PF, 0.2, -0.42, w + 0.2, -0.42, 0.3, 0.5, trim, 'v', 1, 0, 0.03);
      const np = Math.max(2, Math.round(w / 3.4));
      const PP = this.page(F, [-w / 2, 0.28, d / 2 + pd - 0.1], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      for (let i = 0; i <= np; i++) {
        const um = 0.15 + ((w - 0.3) * i) / np;
        const p = this.at(PP, um, 0);
        post(this.cards, p[0], p[1], p[2], ph - 0.4, 0.5, trim, 0, RAMP.TOWN_GRAIN);
        // knee braces into the beam
        const top = ph - 0.62;
        if (i > 0) this.put(PP, um - 0.26, top, 0.62, trim, '\\', 1, 0, 0.12);
        if (i < np) this.put(PP, um + 0.26, top, 0.62, trim, '/', 1, 0, 0.12);
      }
      if (o.balcony && stories > 1) {
        // a gallery on the awning: rail, balusters, posts at the corners
        const GP = this.page(F, [-w / 2, ph + 0.05, d / 2 + pd - 0.05], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
        this.rule(GP, 0, 0.95, w, 0.95, 0.24, 0.55, trim, '=', 1, 0, 0);
        this.rule(GP, 0, 0.95, w, 0.95, 0.5, 1.1, trim, '=', 2, 0, 0);
        for (let u = 0.2; u < w - 0.1; u += 0.24) this.rule(GP, u, 0.22, u, 0.62, 0.4, 0.55, trim, RAMP.TOWN_GRAIN, 1, 0, 0);
        for (let u = 0.25; u < w - 0.1; u += 0.5) this.put(GP, u, 0.45, 1.0, trim, RAMP.TOWN_GRAIN, 2, 0, 0);
        this.rule(GP, 0, 0.12, w, 0.12, 0.24, 0.5, mul(trim, 0.8), '-', 1, 0, 0);
        for (const u of [0.1, w - 0.1]) { const p = this.at(GP, u, 0); post(this.cards, p[0], p[1], p[2], 1.05, 0.42, trim, 0, RAMP.TOWN_GRAIN); }
      }
      if (o.lantern !== false) {
        const lp = F.p(o.lanternX ?? w * 0.22, 2.45, d / 2 + pd - 0.25);
        this.ink.push(lp[0], lp[1], lp[2], 0.55, WARM[0], WARM[1], WARM[2], 1, 0, 1, 0, 0, G('o'), FLAG.NIGHT | FLAG.TWO_SIDED);
        this.ink.push(lp[0], lp[1] + 0.42, lp[2], 0.42, 0.3, 0.26, 0.22, 0, 0, 1, 0, 0, G('^'), FLAG.TWO_SIDED);
        this.lights.push({ pos: [lp[0], lp[1] - 0.2, lp[2]], radius: 15, color: [1.5, 0.82, 0.34], intensity: 1.0, flicker: 0.16, seed: x + z, nightOnly: true });
      }
      if (o.pole) {
        // a barber's pole by the door
        const bp = F.p(w / 2 + dw / 2 + 0.55, 0.28, d / 2 + 0.25);
        const stripes = [[0.7, 0.12, 0.1], [0.92, 0.9, 0.86], [0.16, 0.24, 0.55], [0.92, 0.9, 0.86]];
        for (let i = 0; i < 9; i++) {
          const c = stripes[i % 4];
          this.cards.push(bp[0], bp[1] + 0.3 + i * 0.2, bp[2], 0.3, c[0], c[1], c[2], 0, 0, 0.3, 0.95, 0, G('/'), FLAG.TWO_SIDED);
        }
        this.cards.push(bp[0], bp[1] + 2.18, bp[2], 0.36, 0.9, 0.85, 0.7, 0.2, 0, 0.3, 0.95, 0, G('o'), FLAG.TWO_SIDED);
      }
    }
    if (o.vigas) {
      // round roof beams through the adobe, front and sides
      for (const [SP, len] of [[FP, w], [RP, d], [LP, d]]) {
        for (let u = 0.8; u < len - 0.5; u += 1.15) {
          this.put(SP, u, h - 0.45, 0.52, COL.woodDark, 'o', 1, 0, 0.12);
          this.put(SP, u, h - 0.45, 0.95, COL.woodDark, 'o', 2, 0, 0.12);
        }
      }
    }
    if (o.ristra) {
      // strings of red chiles either side of the door
      for (const s of [-1, 1]) {
        const p = this.at(FP, w / 2 + s * (dw / 2 + 0.45), 0, 0.18);
        for (let i = 0; i < 6; i++) {
          const c = i % 2 ? [0.62, 0.1, 0.06] : [0.75, 0.16, 0.08];
          this.ink.push(p[0], p[1] + 2.75 - i * 0.24, p[2], 0.36, c[0], c[1], c[2], 0, FP.N[0], 0, FP.N[2], 0.2, G(i === 5 ? 'v' : 'V'), FLAG.TWO_SIDED | FLAG.SWAY);
        }
      }
    }
    if (o.sign) {
      const maxSize = ((w - 1.0) / o.sign.length) / 0.62;
      const size = Math.min(o.signSize ?? 1.15, maxSize);
      const sy = hf > h + 0.5 ? Math.max(h + 0.7, hf - 0.55 - size * 0.55) : h - 0.9;
      const bw = o.sign.length * size * 0.62 + 0.9;
      const board = o.board ? srgb(o.board) : [o.wall[0] * 0.3, o.wall[1] * 0.28, o.wall[2] * 0.26];
      const edge = o.signEdge ? srgb(o.signEdge) : mul(o.signColor || srgb(0xf0e2c0), 0.75);
      this.signboard(FP, w / 2, sy, bw, size * 1.3, board, edge, o.ends || '|');
      const spec = this.sign(F, o.sign, 0, sy, d / 2 + 0.05, [1, 0, 0], [0, 0, 1], size, o.signColor || srgb(0xf0e2c0), 0.12);
      const ap = F.p(0, 0, d / 2 + (porch ? 5.2 : 3.2));
      spec.at = [ap[0], ap[2]];
    }
    this.rects.push({ x, z, hw: w / 2 + 0.25, hd: d / 2 + 0.25, yaw, h: hf + 0.6, porch: porch ? 3.0 : 0 });
    this.land.stamp(x, z, w / 2 + 0.6, d / 2 + (porch ? 1.9 : 0.6), yaw, 1);
    return F;
  }

  // Whitewashed adobe mission church with a bell tower and a cross.
  church(x, z, yaw) {
    const F = this.frame(x, z, yaw);
    const white = srgb(0xddd2bc), tile = srgb(0x9a4a30), trim = srgb(0x7a5a3e), dark = [0.03, 0.025, 0.02];
    const wall = { ...SKIN.adobe(white, trim, 31), corners: false };
    const w = 8, d = 15, h = 6.2, rise = 3.2;
    const doorCut = (c) => (Math.abs(c.um - w / 2) < 1.25 && c.vm < 3.25) || Math.hypot(c.um - w / 2, c.vm - 5.0) < 1.0 ? null : undefined;
    const slits = (width) => { const out = []; for (let k = 1; k * 3.6 < width - 1; k++) out.push(k * 3.6); return out; };
    const slitCut = (width) => (c) => { for (const u of slits(width)) if (Math.abs(c.um - u) < 0.45 && c.vm > 1.9 && c.vm < 4.7) return null; return undefined; };
    const FP = this.panel(F, [-w / 2, 0, d / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], w, h, wall, doorCut);
    this.door(FP, { u0: w / 2 - 0.95, u1: w / 2 + 0.95, v1: 3.0, kind: 'arch', glow: 0.5 }, trim, white);
    // the round window over the door: a ring of strokes around a star of coloured glass
    {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, du = Math.cos(a), dv = Math.sin(a);
        this.put(FP, w / 2 + du * 0.62, 5.0 + dv * 0.62, 0.44, trim, stroke(-dv, du), 1, 0, 0.04);
      }
      this.put(FP, w / 2, 5.0, 0.7, [0.55, 0.6, 0.95], '*', 1, 0.6, 0.05);
      this.put(FP, w / 2, 5.0, 1.2, [0.55, 0.6, 0.95], '*', 2, 0.6, 0.05);
      this.put(FP, w / 2, 5.0, 1.6, [0.55, 0.6, 0.95], 'O', 3, 0.5, 0.05);
    }
    this.panel(F, [w / 2, 0, -d / 2], [-1, 0, 0], [0, 1, 0], [0, 0, -1], w, h, wall);
    for (const [o, u, n] of [[[w / 2, 0, d / 2], [0, 0, -1], [1, 0, 0]], [[-w / 2, 0, -d / 2], [0, 0, 1], [-1, 0, 0]]]) {
      const SP = this.panel(F, o, u, [0, 1, 0], n, d, h, wall, slitCut(d));
      for (const um of slits(d)) {
        this.recess(SP, um - 0.25, 2.1, um + 0.25, 4.5);
        this.rule(SP, um, 2.3, um, 4.3, 0.36, 0.5, LAMP, '|', 1, 0.8, 0.05);
        this.put(SP, um, 3.3, 2.2, LAMP, '|', 2, 0.8, 0.05);
        this.put(SP, um, 4.62, 0.5, trim, '^', 1, 0, 0.05);
      }
    }
    const L = Math.hypot(w / 2, rise), ux = w / 2 / L, uy = rise / L;
    const rm = SKIN.shingle(tile, mul(tile, 1.2), 33);
    this.panel(F, [-w / 2 - 0.3, h - 0.2, -d / 2 - 0.3], [0, 0, 1], [ux, uy, 0], [-uy, ux, 0], d + 0.6, L + 0.3, rm);
    this.panel(F, [w / 2 + 0.3, h - 0.2, d / 2 + 0.3], [0, 0, -1], [-ux, uy, 0], [uy, ux, 0], d + 0.6, L + 0.3, rm);
    const gable = (c) => (c.vm > rise * (1 - Math.abs(c.um - w / 2) / (w / 2)) - c.sh * 0.3 ? null : undefined);
    this.panel(F, [-w / 2, h, d / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], w, rise, { ...wall, tri: true }, gable);
    this.panel(F, [w / 2, h, -d / 2], [-1, 0, 0], [0, 1, 0], [0, 0, -1], w, rise, { ...wall, tri: true }, gable);
    // bell tower at the front-left corner
    const tw = 3.6, th = 12.5, tx = -w / 2 - tw / 2 + 0.4, tz = d / 2 - tw / 2 + 0.6;
    const bel0 = th - 3.4, bel1 = th - 1.1;
    const belfry = (c) => (Math.abs(c.um - tw / 2) < 0.95 && c.vm > bel0 - 0.2 && c.vm < bel1 + 0.25 ? null : c.vm > th - 0.5 ? { ramp: RAMP.TOWN_LAP, color: trim } : undefined);
    const sides = [[[tx - tw / 2, 0, tz + tw / 2], [1, 0, 0], [0, 0, 1]], [[tx + tw / 2, 0, tz - tw / 2], [-1, 0, 0], [0, 0, -1]],
      [[tx + tw / 2, 0, tz + tw / 2], [0, 0, -1], [1, 0, 0]], [[tx - tw / 2, 0, tz - tw / 2], [0, 0, 1], [-1, 0, 0]]];
    for (const [o, u, n] of sides) {
      const TP = this.panel(F, o, u, [0, 1, 0], n, tw, th, wall, belfry);
      this.door(TP, { u0: tw / 2 - 0.8, u1: tw / 2 + 0.8, v0: bel0, v1: bel1, kind: 'arch', fill: false }, trim, white);
      this.put(TP, tw / 2, bel0 + 0.75, 1.05, srgb(0xb08a40), 'A', 1, 0, 0.08);
      this.put(TP, tw / 2, bel0 + 0.75, 1.6, srgb(0xb08a40), 'A', 2, 0, 0.08);
      this.put(TP, tw / 2, bel0 + 1.4, 0.4, dark, '|', 1, 0, 0.08);
    }
    // pyramid cap
    const cl = Math.hypot(tw / 2 + 0.2, 2.4), cx = (tw / 2 + 0.2) / cl, cy = 2.4 / cl;
    const capM = { ...rm, tri: true };
    const cap = (c) => (Math.abs(c.um - (tw + 0.4) / 2) > ((tw + 0.4) / 2) * (1 - c.vm / cl) ? null : undefined);
    this.panel(F, [tx - tw / 2 - 0.2, th, tz + tw / 2 + 0.2], [1, 0, 0], [0, cy, -cx], [0, cx, cy], tw + 0.4, cl, capM, cap);
    this.panel(F, [tx + tw / 2 + 0.2, th, tz - tw / 2 - 0.2], [-1, 0, 0], [0, cy, cx], [0, cx, -cy], tw + 0.4, cl, capM, cap);
    this.panel(F, [tx + tw / 2 + 0.2, th, tz + tw / 2 + 0.2], [0, 0, -1], [-cx, cy, 0], [cy, cx, 0], tw + 0.4, cl, capM, cap);
    this.panel(F, [tx - tw / 2 - 0.2, th, tz - tw / 2 - 0.2], [0, 0, 1], [cx, cy, 0], [-cy, cx, 0], tw + 0.4, cl, capM, cap);
    // the cross: bare strokes against the sky, no card behind them
    const cp = F.p(tx, th + 3.3, tz);
    this.ink.push(cp[0], cp[1], cp[2], 2.2, 0.95, 0.92, 0.85, 0.25, 0, 0.4, 0.9, 0, G('+'), FLAG.TWO_SIDED);
    this.ink.push(cp[0], cp[1] - 0.95, cp[2], 1.2, 0.95, 0.92, 0.85, 0.25, 0, 0.4, 0.9, 0, G('|'), FLAG.TWO_SIDED);
    const lp = F.p(0, 3.4, d / 2 + 1.2);
    this.lights.push({ pos: lp, radius: 16, color: [1.4, 0.8, 0.36], intensity: 0.9, flicker: 0.12, seed: 3, nightOnly: true });
    this.land.stamp(x, z, w / 2 + 2.5, d / 2 + 1, yaw, 1);
    this.rects.push({ x, z, hw: w / 2 + 0.3, hd: d / 2 + 0.3, yaw, h: h + rise });
    { const tp = F.p(tx, 0, tz); this.rects.push({ x: tp[0], z: tp[2], hw: tw / 2 + 0.2, hd: tw / 2 + 0.2, yaw, h: th + 2.4 }); }
    return F;
  }
}

const PAINT = [0xa98a64, 0xb89a70, 0x94785a, 0xc0a682, 0xa85c48, 0xd6cdbb, 0x8f9a7c, 0x8090a0, 0xc8aa60, 0x8a735e];

// skin: clap | batten | brick | adobe     top: shingle | tin     door: panel | batwing | open | barn | arch
export const TOWN_PLAN = [
  // north side of Main Street, fronts facing south (+z)
  { side: 'n', x: -100, w: 16, d: 18, h: 6.2, sign: 'LIVERY', falseFront: false, porch: false, paint: 4, pitch: 0.62,
    skin: 'batten', top: 'tin', door: 'barn', loft: true, wallHex: 0xae4c3a, trimHex: 0xe2d8c4, board: 0x2a1a14, roofHex: 0x8c5e46 },
  { side: 'n', x: -80, w: 10, d: 11, h: 4.4, sign: 'SMITHY', paint: 9, skin: 'batten', top: 'tin', door: 'open',
    doorLight: [1.0, 0.42, 0.12], doorGlow: 0.8, wallHex: 0x6e5a48, roofHex: 0x7a5a48 },
  { side: 'n', x: -64, w: 14, d: 13, h: 4.8, sign: 'GENERAL STORE', paint: 1, display: true, stepped: true, curtain: 0xc8b48a },
  { side: 'n', x: -44, w: 16, d: 15, h: 7.6, sign: 'SALOON', stories: 2, batwing: true, balcony: true, paint: 0, crown: 1.6, signSize: 1.5,
    wallHex: 0x8c3e2c, trimHex: 0xe6cf9e, board: 0x161010, signHex: 0xf2c25a, signEdge: 0xc89a48, valance: true, curtain: 0xb0302a, ends: '<' },
  { side: 'n', x: -23, w: 14, d: 14, h: 7.6, sign: 'HOTEL', stories: 2, balcony: true, paint: 5, top: 'tin', shutters: 0x3e6a4c, trimHex: 0xf2ece0,
    board: 0x23362a, signHex: 0xf4ecd8, curtain: 0xd8d0b8 },
  { side: 'n', x: -5, w: 11, d: 12, h: 5.0, sign: 'BANK', paint: 7, flat: true, crown: 0.9, skin: 'brick', wallHex: 0x9c5440, trimHex: 0xd8ccb4,
    bars: true, board: 0x14202e, signHex: 0xecc66a, signEdge: 0xb8954a },
  { side: 'n', x: 11, w: 9, d: 11, h: 4.3, sign: 'SHERIFF', paint: 2, bars: true, ends: '*', board: 0x1c1712 },
  { side: 'n', x: 26, w: 9, d: 10, h: 4.3, sign: 'ASSAY', paint: 6, skin: 'batten', top: 'tin' },
  { side: 'n', x: 42, w: 10, d: 12, h: 4.5, sign: 'UNDERTAKER', paint: 9, wallHex: 0x4e4844, trimHex: 0x9a9088, board: 0x0c0c0e, signHex: 0xe4e0d8, curtain: 0x4a2848 },
  // south side, fronts facing north (-z)
  { side: 's', x: -98, w: 13, d: 14, h: 5.0, sign: 'FEED & GRAIN', paint: 8, skin: 'batten', top: 'tin', door: 'open', stepped: true, roofHex: 0x946450 },
  { side: 's', x: -80, w: 9, d: 10, h: 4.3, sign: 'SADDLERY', paint: 3, ends: '<' },
  { side: 's', x: -66, w: 8, d: 9, h: 4.2, sign: 'BARBER', paint: 5, pole: true, shutters: 0x8a2a24, trimHex: 0xf0eadc, curtain: 0xe8e0d0 },
  { side: 's', x: -52, w: 9, d: 11, h: 4.4, sign: 'GUNSMITH', paint: 2, bars: true, wallHex: 0x6c6258 },
  { side: 's', x: -37, w: 9, d: 10, h: 4.3, sign: 'TELEGRAPH', paint: 6, skin: 'batten', top: 'tin' },
  { side: 's', x: -20, w: 13, d: 13, h: 7.4, sign: 'DRY GOODS', stories: 2, paint: 1, shutters: 0x2c4660, display: true, curtain: 0xa8885a },
  { side: 's', x: -3, w: 8, d: 10, h: 4.2, sign: 'DOCTOR', paint: 5, shutters: 0x30506e, trimHex: 0xf2eee4, curtain: 0xe8e4dc, ends: '*' },
  { side: 's', x: 12, w: 10, d: 11, h: 4.4, sign: 'LAND OFFICE', paint: 7, skin: 'brick', wallHex: 0x8a6a56, trimHex: 0xd0c4ae, stepped: true },
  { side: 's', x: 30, w: 13, d: 12, h: 4.6, sign: 'CANTINA', paint: 4, flat: true, skin: 'adobe', wallHex: 0xd0a078, trimHex: 0x2f7f7a,
    door: 'arch', vigas: true, ristra: true, crown: 1.2, board: 0x2f2418, signHex: 0xf0d8a0, cornice: false },
];

export function buildTown(B, land) {
  let seed = 1;
  for (const b of TOWN_PLAN) {
    const north = b.side === 'n';
    const z = north ? -11 - b.d / 2 : 11 + b.d / 2;
    B.building({
      ...b, z, yaw: north ? 0 : Math.PI, wall: srgb(b.wallHex ?? PAINT[b.paint]), seed: seed++,
      trim: b.trimHex ? srgb(b.trimHex) : undefined, signColor: b.signHex ? srgb(b.signHex) : undefined,
      roof: srgb(b.roofHex ?? (b.flat ? 0x9a8468 : b.top === 'tin' ? [0xa6acae, 0x98a0a4][seed % 2] : [0xa8907a, 0x9c8270, 0xb49c80, 0x92806e][seed % 4])),
    });
  }
}
