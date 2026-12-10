// Terrain as a glyph field.
//
// The land lives in three textures. Nothing about the ground is stored per glyph: a quadtree
// picks tiles on the CPU (a few hundred numbers per frame) and the GPU invents every character
// from the tile id and gl_InstanceID - position, material, light, wind, level of detail.
// Screen density stays constant from your boots to the horizon, yet every glyph is anchored
// to a fixed spot in the world.

import { Program, texture, bindTex, UNIT } from './gl.js';
import { COMMON, HEADER, GLYPH_FS, GLYPH_FX, RAMP_DEFS } from './glsl.js';
import { G } from './atlas.js';
import { SALT, DUNES, ROAD_FAR } from '../world/land.js';

export const S0 = 0.125; // finest glyph spacing, metres
const TILE = 16; // glyph cells per tile edge
const TINST = TILE * TILE; // glyphs per tile
const T0 = S0 * TILE; // finest tile, metres
const LEVELS = 13;
const LOD_D = 0.22; // must match lodWeight() in glsl.js
const Q_FLOOR = 0.07;
const PATCH = 24; // proxy patch resolution (quads per edge)
const PROXY_K = 0.36; // proxy leaf if tile size <= K * distance
const MAX_TILES = 8192; // per list (ground, grass, near grass)
const MAX_PROXY = 2048;
const TILE_TEX_W = 256;

const TILE_DECODE = `
uniform sampler2D u_tiles;
uniform int u_tileBase;
uniform int u_salt;
// Decodes which world cell this instance is, with stable per-cell random numbers.
// xz is the glyph's jittered spot, cc the middle of its cell.
void tileCell(out vec2 xz, out vec2 cc, out float s, out int lvl, out vec3 r, out vec3 r2){
  int tid = (gl_InstanceID >> 8) + u_tileBase;
  int loc = gl_InstanceID & 255;
  vec4 tile = texelFetch(u_tiles, ivec2(tid & ${TILE_TEX_W - 1}, tid / ${TILE_TEX_W}), 0);
  s = tile.z; lvl = int(tile.w + 0.5);
  ivec2 cell = ivec2(floor(tile.xy / s + 0.5)) + ivec2(loc & 15, loc >> 4);
  r = hash3(ivec3(cell, lvl + u_salt * 64));
  r2 = hash3(ivec3(cell.y + 9173, cell.x - 3571, lvl + 57 + u_salt * 64));
  xz = (vec2(cell) + r.xy) * s;
  cc = (vec2(cell) + 0.5) * s;
}
`;

const WATER_GLSL = `
vec3 waterAlbedo(float depth){
  return mix(vec3(0.07, 0.36, 0.33), vec3(0.012, 0.08, 0.15), smoothstep(0.0, 2.6, depth));
}
// The water's surface: three trains of small waves, bent by a slow drift so they never lattice.
// xyz: normal, w: swell (-1 trough .. 1 crest)
vec4 waterWaves(vec2 xz){
  float t = TIME;
  float wp = noise4(xz * 0.021 + vec2(t * 0.004, 0.0)).g * 7.0;
  vec2 k1 = vec2(0.86, 0.5) * 1.5, k2 = vec2(-0.42, 0.91) * 2.4, k3 = vec2(0.31, -0.95) * 3.6;
  float a1 = dot(xz, k1) + t * 1.7 + wp, a2 = dot(xz, k2) + t * 2.2 + wp * 0.6, a3 = dot(xz, k3) - t * 2.9 + wp * 1.3;
  vec2 g = k1 * (cos(a1) * 0.5) + k2 * (cos(a2) * 0.3) + k3 * (cos(a3) * 0.2);
  float h = sin(a1) * 0.5 + sin(a2) * 0.3 + sin(a3) * 0.2;
  return vec4(normalize(vec3(-g.x * 0.055, 1.0, -g.y * 0.055)), h);
}
vec3 waterNormal(vec2 xz){ return waterWaves(xz).xyz; }
`;

// Where the land draws lines: what each line is made of, and the shared constants.
const LAND_GLSL = (L) => `
const vec2 SALT_C = vec2(${SALT.x.toFixed(1)}, ${SALT.z.toFixed(1)});
const vec2 DUNE_C = vec2(${DUNES.x.toFixed(1)}, ${DUNES.z.toFixed(1)});
const vec2 FALLS = vec2(${L.falls.base[0].toFixed(2)}, ${L.falls.base[1].toFixed(2)});
const vec2 WINDP = vec2(0.86, 0.5); // the prevailing wind that combed the sand
// signed distance across the nearest road, metres
float roadAt(vec2 xz){ return (textureLod(u_tcol, xz * u_world.y + 0.5, 0.0).a - 0.5) * ${(2 * ROAD_FAR).toFixed(1)}; }
// wheel tracks: Main Street carries a pair each way, the trails one pair. Returns the signed
// offset to the nearest rut and to the middle of its lane (where the horses walk).
vec2 rutOffset(float rd, vec2 xz){
  float lane = abs(xz.y) < 9.0 && abs(xz.x) < 158.0 ? (rd < 0.0 ? -2.2 : 2.2) : 0.0;
  float rel = rd - lane + (noise4(xz * 0.037).r - 0.5) * 0.7;
  return vec2(rel - (rel < 0.0 ? -0.74 : 0.74), rel);
}
float rutStrength(vec2 xz){ return smoothstep(0.28, 0.5, noise4(xz * 0.021 + 0.13).a); }
// ripple crests sit on the integers of this field (about 1.6 m apart)
float rippleField(vec2 xz){ return dot(xz, WINDP) * 0.62 + noise4(xz * 0.013).g * 3.2; }
// cracked crust of the salt pan: offset to the nearest crack wall (xy, metres), and its normal (zw)
vec4 crackAt(vec2 xz){
  const float SC = 3.4;
  vec2 q = xz / SC, ip = floor(q);
  float d1 = 1e9, d2 = 1e9; vec2 p1 = vec2(0.0), p2 = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = ip + vec2(i, j);
    vec2 pt = c + 0.12 + 0.76 * hash3(ivec3(ivec2(c), 911)).xy;
    float dd = dot(pt - q, pt - q);
    if (dd < d1) { d2 = d1; p2 = p1; d1 = dd; p1 = pt; } else if (dd < d2) { d2 = dd; p2 = pt; }
  }
  vec2 nr = normalize(p2 - p1);
  float dist = dot(0.5 * (p1 + p2) - q, nr) * SC;
  return vec4(nr * dist, nr);
}
`;

const LINE_GLSL = `
// A line drawn in characters. Given a point on a line in the world and the line's direction
// there, pick the glyph whose stroke follows it on screen: across, rising, upright, falling
// (set = their glyph layers), morphing between neighbours so nothing pops as the view turns.
// lie > 0 settles a line toward the level (bedding that is level in the world).
vec3 lineGlyph(vec3 p, vec3 tw, vec4 set, float lie){
  vec4 a = u_viewProj * vec4(p, 1.0), b = u_viewProj * vec4(p + tw * 0.05, 1.0);
  vec2 dd = (b.xy / max(b.w, 1e-4) - a.xy / max(a.w, 1e-4)) * u_viewport.xy;
  dd.y *= 1.0 - lie;
  float ang = mod(degrees(atan(dd.y, dd.x)) + 360.0, 180.0);
  if (ang < 56.0) return vec3(set.x, set.y, smoothstep(23.0, 33.0, ang));
  if (ang < 90.0) return vec3(set.y, set.z, smoothstep(68.0, 78.0, ang));
  if (ang < 124.0) return vec3(set.z, set.w, smoothstep(102.0, 112.0, ang));
  return vec3(set.w, set.x, smoothstep(147.0, 157.0, ang));
}
`;

const GSET = (a, b, c, d) => `vec4(${G(a)}.0, ${G(b)}.0, ${G(c)}.0, ${G(d)}.0)`;

const GROUND_VS = (L) => COMMON + GLYPH_FX + RAMP_DEFS + TILE_DECODE + WATER_GLSL + LAND_GLSL(L) + LINE_GLSL + `
out vec2 v_uv; flat out vec4 v_gl; flat out vec3 v_ink; flat out vec2 v_fx;
void main(){
  vec2 xz, cc; float s; int lvl; vec3 r, r2;
  tileCell(xz, cc, s, lvl, r, r2);
  Terr T = terrainAt(xz);
  if (T.mask.a > 0.97) { gl_Position = CULL; return; }
  float depth = T.water - T.h;
  bool wet = depth > 0.0;
  vec3 p = vec3(xz.x, wet ? T.water : T.h, xz.y);
  vec3 tc = u_camPos.xyz - p; float d = length(tc); vec3 v = tc / d;
  vec3 nUn = wet ? vec3(0.0, 1.0, 0.0) : vec3(-T.g.x, 1.0, -T.g.y);
  float q = clamp(abs(dot(nUn, v)), ${Q_FLOOR.toFixed(3)}, 16.0);
  float sS = lodSpacing(d);
  float t = log2(sS / s) - 0.5 * log2(q);
  float lw = lodWeight(t, lvl);
  // a level thins an area by 4^-t but a line only along its length, by 2^-t
  float eL = clamp((sqrt(lw) - r.z * 0.88) / 0.12, 0.0, 1.0);
  if (eL <= 0.0) { gl_Position = CULL; return; }
  float e = clamp((lw - r.z * 0.88) / 0.12, 0.0, 1.0);
  float r4 = fract(r2.z * 17.31 + r.x * 3.7);

  vec3 n = wet ? vec3(0.0, 1.0, 0.0) : normalize(vec3(-T.gm.x, 1.0, -T.gm.y));
  float slope = 1.0 - inversesqrt(1.0 + dot(T.g, T.g));
  vec3 alb = T.alb;
  int ramp = R_LAND_SAND;
  float fixedG = -1.0, lmod = 1.0, dens = 1.0, wBias = 0.0, levK = 1.0, lie = 0.0;
  vec3 extra = vec3(0.0);
  // a line through this cell: the offset from the cell's middle onto it, its direction in the
  // world there, and the characters that draw it
  bool line = false; vec2 lOff = vec2(0.0); vec3 lTan = vec3(1.0, 0.0, 0.0); vec4 lSet = vec4(0.0);
  float claim = s * 0.5;
  float rock = clamp(T.mask.g + smoothstep(0.2, 0.42, slope), 0.0, 1.0);
  if (wet) {
    vec4 ww = waterWaves(xz);
    n = ww.xyz;
    alb = waterAlbedo(depth);
    ramp = R_LAND_WATER;
    vec3 hv = normalize(u_sunDir.xyz + v);
    float spec = pow(max(dot(n, hv), 0.0), 120.0);
    float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
    extra = u_sunColor.rgb * (u_sunDir.w * spec * 5.0) + u_skyHorizon.rgb * (fres * 0.55);
    if (depth < 0.25) alb = mix(T.alb * 0.6, alb, depth * 4.0);
    float sw = ww.w;
    lmod = 0.8 + 0.35 * sw;
    dens = sw < -0.2 ? 0.12 : 0.4;
    // the crests of the swell, drawn as lines that travel across the water. Of the two trains
    // of waves, the one rolling toward (or away from) the eye shows: its crests lie across the view.
    vec2 vxz = normalize(-v.xz + vec2(1e-4, 0.0));
    float w1 = dot(vxz, vec2(0.86, 0.5)); w1 *= w1;
    bool one = fract(r4 * 7.31) < w1;
    vec2 kd = one ? vec2(0.86, 0.5) : vec2(-0.42, 0.91);
    float kf = one ? 1.5 : 2.4;
    float wp = noise4(cc * 0.021 + vec2(TIME * 0.004, 0.0)).g * 7.0;
    float F = (dot(cc, kd) * kf + (one ? TIME * 1.7 + wp : TIME * 2.2 + wp * 0.6)) / 6.2832 - 0.25;
    float fr = F - floor(F + 0.5);
    float wl = 6.2832 / kf;
    if (abs(fr) * wl < claim && s < 1.2 && r4 < 0.85) {
      line = true; lOff = -fr * wl * kd; lTan = vec3(-kd.y, 0.0, kd.x);
      lSet = ${GSET('~', '/', '|', '\\')}; lmod = 1.15; lie = 0.5;
    }
    // sun glitter: a few cells flash where the waves tip the sun at you
    float tw = hash3(ivec3(int(r.x * 9e4), int(r.y * 9e4), int(TIME * 6.0))).x;
    if (spec * u_sunDir.w > 0.12 && tw < 0.35) { fixedG = tw < 0.12 ? ${G('*')}.0 : ${G('+')}.0; lmod = 1.4; dens = 1.0; line = false; }
    // white water where the falls come down, and a lip of foam along the shore
    float fd = length(xz - FALLS) + (noise4(xz * 0.09 + TIME * 0.05).r - 0.5) * 9.0;
    float foam = smoothstep(17.0, 4.0, fd);
    if (depth < 0.09) foam = max(foam, 0.6 * smoothstep(0.09, 0.02, depth));
    if (foam > r4) {
      float ch = hash3(ivec3(int(r.x * 9e4), int(TIME * 5.0 + r.y * 3.0), 7)).x;
      fixedG = ch < 0.3 ? ${G('o')}.0 : ch < 0.6 ? ${G('.')}.0 : ch < 0.8 ? ${G(':')}.0 : ${G('*')}.0;
      alb = mix(alb, vec3(0.85, 0.9, 0.92), 0.85);
      dens = 1.0; line = false;
    }
  } else {
    bool isRock = r2.x < rock;
    float salt = smoothstep(0.36, 0.5, T.alb.b) * (1.0 - smoothstep(${(SALT.r * 1.25).toFixed(1)}, ${(SALT.r * 1.4).toFixed(1)}, length(cc - SALT_C)));
    float rd = roadAt(cc);
    if (!isRock && T.mask.a > 0.3 && abs(rd) < 6.5) {
      // wheel ruts, and the hoof prints between them
      vec2 g2 = vec2(roadAt(cc + vec2(1.5, 0.0)) - rd, roadAt(cc + vec2(0.0, 1.5)) - rd) / 1.5;
      float gl2 = max(dot(g2, g2), 1e-4);
      vec2 ro = rutOffset(rd, cc);
      float rs = rutStrength(cc) * smoothstep(0.3, 0.6, T.mask.a) * (1.0 - smoothstep(0.35, 0.6, s));
      if (abs(ro.x) < claim && r4 < rs) {
        line = true; lOff = -ro.x * g2 / gl2; lTan = cross(nUn, vec3(g2.x, 0.0, g2.y));
        lSet = ${GSET('-', '/', '|', '\\')}; lmod = 0.85;
      } else if (abs(ro.y) < claim && r4 < 0.3 * rs) {
        // hoof prints: a staggered trail of small marks down the middle of the lane
        line = true; lOff = -ro.y * g2 / gl2; lTan = cross(nUn, vec3(g2.x, 0.0, g2.y));
        lSet = r4 < 0.15 * rs ? ${GSET(',', ',', ',', ',')} : ${GSET("'", "'", "'", "'")}; lmod = 0.8;
      }
    }
    if (line) {
    } else if (isRock) {
      // sandstone: horizontal beds, each its own hue, parted by ledges and cut by joints
      float N0 = noise4(cc * 0.0043).b;
      float B = (T.h + dot(T.g, cc - xz)) * 0.17 + (N0 - 0.5) * 5.0;
      float bi = floor(B);
      vec3 hb = hash3(ivec3(int(bi), 77, 13));
      alb *= mix(vec3(0.6, 0.52, 0.52), vec3(1.28, 1.12, 0.96), hb.x);
      if (hb.y > 0.78) alb = mix(alb, vec3(0.62, 0.50, 0.36), 0.55);
      // each bed its own grain: massive, finely laminated, or cross-bedded one way or the other
      float fac = fract(hb.z * 7.13);
      ramp = slope < 0.3 ? R_LAND_SCREE : hb.z < 0.4 ? R_LAND_ROCK : hb.z < 0.68 ? R_LAND_ROCKL : fac < 0.5 ? R_LAND_ROCKX : R_LAND_ROCKY;
      levK = 1.15;
      if (slope > 0.16) {
        vec2 gN = vec2(noise4((cc + vec2(1.0, 0.0)) * 0.0043).b - N0, noise4((cc + vec2(0.0, 1.0)) * 0.0043).b - N0) * 5.0;
        vec2 gB = 0.17 * T.g + gN;
        // the lie of the face, smoothed over the facets of the height grid
        vec2 uvc = cc * u_world.y + 0.5, du = vec2(6.0 * u_world.y, 0.0);
        vec2 gS = vec2(textureLod(u_th, uvc + du.xy, 0.0).x - textureLod(u_th, uvc - du.xy, 0.0).x,
                       textureLod(u_th, uvc + du.yx, 0.0).x - textureLod(u_th, uvc - du.yx, 0.0).x) / 12.0;
        float gb2 = max(dot(gB, gB), 1e-5);
        float fr = B - floor(B + 0.5);
        // some partings stand out as ledges, some are hairlines, some have weathered away
        vec3 hl = hash3(ivec3(int(floor(B + 0.5)), 91, 7));
        bool ledge = hl.y > 0.62;
        if (hl.x > 0.28 && (ledge || s < 1.1) && abs(fr) * inversesqrt(gb2) < claim && noise4(cc * 0.031 + bi * 0.17).r > 0.36) {
          // the bed's edge is level: draw it along the face, not along every facet of it
          line = true; lOff = -fr * gB / gb2; lTan = vec3(gS.y, 0.0, -gS.x); lie = 0.45;
          lSet = ledge ? ${GSET('=', '/', '|', '\\')} : ${GSET('-', '/', '|', '\\')};
          lmod = ledge ? 1.3 : 0.95; wBias = ledge ? 0.03 : 0.0;
        } else if (slope > 0.3) {
          // two sets of vertical joints, each crack running the height of one bed
          vec2 jq = vec2(dot(cc, vec2(0.8, 0.6)) / 6.0, dot(cc, vec2(-0.6, 0.8)) / 8.5) + (noise4(cc * 0.017).rg - 0.5) * 0.7;
          vec2 jf = jq - floor(jq + 0.5);
          vec2 jd = abs(jf) * vec2(6.0, 8.5);
          int k = jd.x < jd.y ? 0 : 1;
          float jdist = k == 0 ? jd.x : jd.y;
          vec2 jg = k == 0 ? vec2(0.8, 0.6) : vec2(-0.6, 0.8);
          float ji = floor((k == 0 ? jq.x : jq.y) + 0.5);
          if (jdist < claim && hash3(ivec3(int(ji), int(bi), 31 + k)).x < 0.5) {
            line = true; lOff = -(k == 0 ? jf.x * 6.0 : jf.y * 8.5) * jg; lTan = cross(vec3(-gS.x, 1.0, -gS.y), vec3(jg.x, 0.0, jg.y));
            lSet = ${GSET('-', '/', '|', '\\')}; lmod = 0.7;
          }
        }
      }
      // dark streaks of desert varnish hanging down the faces
      float streak = noise4(vec2(dot(cc, vec2(0.71, 0.71)) * 0.047, T.h * 0.0021)).g;
      if (slope > 0.4 && streak > 0.6) { lmod *= 0.62; if (!line) fixedG = ${G(':')}.0; }
    } else if (salt > 0.25) {
      // the salt pan dries into plates
      ramp = R_LAND_SALT;
      dens = 0.22;
      if (s < 1.4 && r4 < salt * (1.0 - smoothstep(0.7, 1.4, s))) {
        vec4 ck = crackAt(cc);
        if (length(ck.xy) < claim) {
          line = true; lOff = ck.xy; lTan = cross(nUn, vec3(ck.z, 0.0, ck.w));
          lSet = ${GSET('-', '/', '|', '\\')}; lmod = 0.8; wBias = 0.04;
        }
      }
    } else if (r2.x < rock + T.mask.a) {
      ramp = R_LAND_DIRT;
      dens = mix(1.0, 0.45, smoothstep(0.4, 0.9, T.mask.a)); // the street is swept quiet
    } else {
      float dune = smoothstep(${(DUNES.r).toFixed(1)}, ${(DUNES.r * 0.6).toFixed(1)}, length(cc - DUNE_C));
      {
        // wind ripples combed across the loose sand
        float loose = (1.0 - smoothstep(0.1, 0.35, T.mask.r)) * (1.0 - T.mask.a) * max(dune, smoothstep(0.45, 0.65, noise4(cc * 0.006 + 0.4).b));
        if (loose * (1.0 - smoothstep(2.0, 4.0, s)) > r4) {
          // coarser levels keep every 2nd, 4th ... crest, so far ripples are a subset of near ones
          float m = exp2(-max(float(lvl) - 2.0, 0.0));
          float F = rippleField(cc) * m;
          vec2 gF = vec2(rippleField(cc + vec2(0.3, 0.0)) * m - F, rippleField(cc + vec2(0.0, 0.3)) * m - F) / 0.3;
          float gf2 = max(dot(gF, gF), 1e-4);
          float fr = F - floor(F + 0.5);
          if (abs(fr) * inversesqrt(gf2) < claim) {
            line = true; lOff = -fr * gF / gf2; lTan = cross(nUn, vec3(gF.x, 0.0, gF.y));
            lSet = ${GSET('~', '/', '(', '\\')}; lmod = 1.12;
          }
        }
        dens = mix(1.0, 0.35, max(dune, loose));
      }
    }
  }
  if (line) {
    vec2 nx = cc + lOff;
    p = vec3(nx.x, wet ? T.water : T.h + dot(T.g, nx - xz), nx.y);
    tc = u_camPos.xyz - p; d = length(tc); v = tc / d;
    e = eL;
  } else if (r4 > dens) { gl_Position = CULL; return; }
  if (e <= 0.0) { gl_Position = CULL; return; }
  alb *= 0.86 + 0.28 * r2.y;
  alb *= mix(1.0, 0.55, WET * (1.0 - float(wet)));

  float sh;
  vec3 irr = irradiance(p + n * 0.1, n, 0.15, sh) * contact(p.xz);
  vec3 lit = (alb * irr * lmod + extra * sh) * EXPOSURE;
  vec3 ink; float lev = inkLevel(lit, ink) * levK;
  if (!wet) ink *= 0.8;
  float fog = fogAmount(p);
  vec3 ft = fogTint(-v);
  ink = mix(ink, ft, fog);
  lev = mix(lev, min(pow(clamp(luma(ft), 0.0, 1.0), u_world.w) * 15.0, 4.5), fog);
  float f = clamp(lev + (r2.z - 0.5) * 3.6, 0.0, 15.0);
  float l0 = floor(f);
  float g0 = rampGlyph(ramp, l0), g1 = rampGlyph(ramp, min(l0 + 1.0, 15.0));
  float tm = g0 == g1 ? 0.0 : smoothstep(0.3, 0.7, f - l0);
  float yo = 0.0;
  if (line) {
    if (lev < 0.8) { gl_Position = CULL; return; }
    vec3 lg = lineGlyph(p, lTan, lSet, lie);
    g0 = lg.x; g1 = lg.y; tm = lg.z;
    yo = -0.5; // a line runs through the middle of its characters
  } else if (fixedG >= 0.0 && f > 2.0) { g0 = fixedG; g1 = fixedG; tm = 0.0; }
  if (g0 < 0.5 && tm < 0.02) { gl_Position = CULL; return; }

  float hW = u_lod.z * min(sS, u_lod.x * d * 2.4) * e;   // close up, glyphs grow, but only so far
  vec2 c = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1));
  vec3 wp = p + u_camRight.xyz * (c.x * hW * ASPECT) + u_camUp.xyz * ((c.y + yo) * hW);
  gl_Position = u_viewProj * vec4(wp, 1.0);
  vec4 cb = u_viewProj * vec4(wp + v * (hW * 0.6), 1.0);
  gl_Position.z = cb.z / cb.w * gl_Position.w;
  v_uv = vec2(c.x + 0.5, 1.0 - c.y);
  v_gl = vec4(g0, g1, tm, (lev / 15.0 - 0.5) * 0.07 + wBias);
  v_ink = ink;
  v_fx = glyphFx(hW * FOCAL / max(gl_Position.w, 0.01));
}`;

const INK_FS = HEADER + GLYPH_FS + `
flat in vec3 v_ink;
out vec4 o;
void main(){
  float a = glyphAlpha();
  if (a < 0.004) discard;
  o = vec4(v_ink * a, a);
}`;

// Grass is free strokes. Blades gather into tussocks that fan out from their hearts, darken
// toward the root, and some carry seed heads; wildflowers grow in drifts of one colour.
const STROKE_VS = COMMON + GLYPH_FX + TILE_DECODE + `
out vec2 v_uv; flat out vec4 v_gl; flat out vec3 v_ink; flat out vec2 v_fx; flat out vec2 v_shade;
void main(){
  vec2 xz, cc; float s; int lvl; vec3 r, r2;
  tileCell(xz, cc, s, lvl, r, r2);
  Terr T = terrainAt(xz);
  float depth = T.water - T.h;
  vec3 nT = normalize(vec3(-T.gm.x, 1.0, -T.gm.y));
  float slope = 1.0 - inversesqrt(1.0 + dot(T.g, T.g));
  float moist = T.mask.b;
  float pn = noise4(xz * 0.0061).a * 0.6 + noise4(xz * 0.047 + 0.21).r * 0.4;
  float dens = T.mask.r * smoothstep(0.30, 0.6, pn + T.mask.r * 0.44 - 0.08);
  float reed = smoothstep(-0.6, -0.05, depth) * (1.0 - smoothstep(0.12, 0.42, depth));
  // bunchgrass: close up, blades gather in tussocks with bare ground between
  float clumpK = (1.0 - smoothstep(0.2, 0.55, s)) * (1.0 - reed);
  vec2 ci = floor(xz / 0.9);
  vec3 ch = hash3(ivec3(ivec2(ci), 4243));
  vec2 fromC = xz - (ci + 0.25 + 0.5 * ch.xy) * 0.9;
  float cd = length(fromC), cr = 0.2 + 0.2 * ch.z;
  float tuft = 1.0 - smoothstep(cr * 0.55, cr, cd);
  dens *= mix(1.0, 0.3 + 1.4 * tuft, clumpK);
  dens = max(dens, reed * 0.95) * (1.0 - smoothstep(0.18, 0.4, slope)) * (1.0 - smoothstep(0.2, 0.6, T.mask.a));
  if (depth > 0.42 || r2.y >= dens) { gl_Position = CULL; return; }

  vec3 p = vec3(xz.x, max(T.h, T.water - 0.02), xz.y);
  vec3 tc = u_camPos.xyz - p; float d = length(tc); vec3 v = tc / d;
  float q = clamp(abs(dot(vec3(-T.g.x, 1.0, -T.g.y), v)), 0.06, 4.0);
  float sS = lodSpacing(d);
  float t = log2(sS / s) - 0.5 * log2(q);
  float e = clamp((lodWeight(t, lvl) - r.z * 0.88) / 0.12, 0.0, 1.0);
  if (e <= 0.0) { gl_Position = CULL; return; }

  vec3 r3 = hash3(ivec3(int(r.x * 65536.0), int(r2.y * 65536.0), lvl + 5));
  float tall = mix(0.36, 1.06, r2.x * r2.x) * (0.85 + 0.85 * moist) * mix(1.0, 0.7 + 0.5 * tuft, clumpK) + reed * 1.0;
  float hW = max(tall, u_lod.z * sS * 1.25) * e;

  // lean with the wind and away from the tussock's heart; anything moving shoves it aside
  vec3 wv = windAt(xz);
  vec2 lean = wv.xy * (0.34 + 0.4 * r2.x) + fromC / max(cd, 0.04) * (0.55 * smoothstep(0.0, cr, cd) * clumpK);
  int nd = int(u_counts.y);
  for (int i = 0; i < nd; i++) {
    vec4 ds = u_disturb[i];
    vec2 dv = xz - ds.xy; float dl = length(dv);
    if (dl < ds.z) lean += dv / max(dl, 0.05) * ((1.0 - dl / ds.z) * ds.w);
  }
  vec3 dirW = normalize(vec3(lean.x + (r.x - 0.5) * 0.75, 1.0, lean.y + (r.y - 0.5) * 0.75));

  vec3 straw = vec3(0.56, 0.40, 0.13), green = vec3(0.17, 0.30, 0.07), sage = vec3(0.30, 0.37, 0.25);
  vec3 alb = mix(straw, green, clamp(moist * 1.2 - 0.1 + (r2.z - 0.5) * 0.3, 0.0, 1.0));
  alb = mix(alb, sage, step(0.7, noise4(xz * 0.019 + 0.6).g) * 0.8 * (1.0 - moist));
  alb = mix(alb, T.alb, 0.2) * (0.7 + 0.6 * r3.x);
  // by moonlight the meadow goes the one cool green of a night field
  alb = mix(alb, vec3(0.13, 0.33, 0.12) * (0.75 + 0.5 * r3.x), NIGHT * 0.75);
  // straight blades, leaning ones, and a few that bow over
  float glyph = r3.y < 0.58 ? ${G('|')}.0 : r3.y < 0.69 ? ${G('/')}.0 : r3.y < 0.8 ? ${G('\\')}.0
              : s > 0.5 ? ${G('|')}.0 : r3.y < 0.9 ? ${G('(')}.0 : ${G(')')}.0; // far off, a bow reads as a bracket
  float glow = 0.0, head = 0.0, grad = 1.0;
  bool flower = false;
  // the tallest dry stalks swell into seed heads
  if (r2.x > 0.7 && moist < 0.55 && reed < 0.5 && r3.z < 0.45) {
    glyph = ${G('|')}.0;
    head = 1.0;
    alb = mix(alb, vec3(0.78, 0.62, 0.36), 0.45);
    tall *= 1.12;
  }
  // wildflowers bloom in drifts, each drift mostly one kind
  float drift = smoothstep(0.6, 0.74, noise4(xz * 0.031 + 0.77).b);
  if (r3.z > 0.995 - 0.05 * drift && dens > 0.3 && reed < 0.5) {
    flower = true;
    float kind = fract(noise4(xz * 0.009 + 0.31).r * 3.7 + (r3.x > 0.85 ? 0.5 : 0.0));
    alb = kind < 0.2 ? vec3(1.0, 0.42, 0.05) : kind < 0.4 ? vec3(0.42, 0.28, 0.95) : kind < 0.6 ? vec3(1.0, 0.82, 0.18)
        : kind < 0.8 ? vec3(0.95, 0.2, 0.14) : vec3(0.95, 0.93, 0.86);
    glyph = kind < 0.4 || kind > 0.8 ? ${G('*')}.0 : ${G('+')}.0;
    glow = 0.25; grad = 0.0;
  }

  vec3 nB = normalize(nT + vec3(lean.x, 0.5, lean.y) * 0.45);
  float sh;
  vec3 irr = irradiance(p + vec3(0.0, 0.15, 0.0), nB, 0.55, sh) * mix(contact(p.xz), 1.0, 0.35);
  irr += u_sunColor.rgb * (u_sunDir.w * sh * 0.6 * pow(max(dot(-v, u_sunDir.xyz), 0.0), 3.0));
  vec3 lit = alb * (irr * (0.62 + 0.3 * wv.z) + glow) * EXPOSURE;
  lit *= mix(1.0, 0.7, WET);
  vec3 ink; float lev = inkLevel(lit, ink);
  float fog = fogAmount(p);
  ink = mix(ink, fogTint(-v), fog);

  if (flower) {
    // a head held up on its stem, the right way up
    p.y += tall * 0.55;
    dirW = vec3(0.0, 1.0, 0.0);
  }
  vec4 c0 = u_viewProj * vec4(p, 1.0);
  vec4 c1 = u_viewProj * vec4(p + dirW * hW, 1.0);
  if (c0.w < 0.2) { gl_Position = CULL; return; }
  vec2 a = c0.xy / c0.w;
  vec2 axis = (c1.xy / max(c1.w, 0.2) - a) * u_viewport.xy * 0.5;
  float len = length(axis);
  vec2 ad = len > 1e-3 ? axis / len : vec2(0.0, 1.0);
  float full = hW * FOCAL / c0.w;
  len = max(len, full * 0.6);
  float wid = min(len * ASPECT * 0.9, u_lod.w * 2.6);
  if (flower) { ad = vec2(0.0, 1.0); len = max(min(full * 0.32, tall * 0.4 * FOCAL / c0.w), u_lod.w * 1.6); wid = len * ASPECT; }
  vec2 rt = vec2(ad.y, -ad.x);
  vec2 c = vec2(float(gl_VertexID & 1) - 0.5, float(gl_VertexID >> 1));
  vec2 px = ad * (c.y * len) + rt * (c.x * wid);
  gl_Position = vec4((a + px * u_viewport.zw * 2.0) * c0.w, c0.z, c0.w);
  vec4 cb = u_viewProj * vec4(p + v * (hW * 0.5), 1.0);
  gl_Position.z = cb.z / cb.w * c0.w;
  v_uv = vec2(c.x + 0.5, 1.0 - c.y);
  v_gl = vec4(glyph, glyph, 0.0, mix(-0.07, 0.05, clamp(lev / 12.0, 0.0, 1.0)));
  v_ink = ink;
  v_fx = glyphFx(wid / (ASPECT * 0.9));
  v_shade = vec2(grad, head);
}`;

// Blades are lit from the tip: darker toward the root, where they stand in each other's shade.
const STROKE_FS = HEADER + GLYPH_FS + `
flat in vec3 v_ink; flat in vec2 v_shade;
out vec4 o;
void main(){
  float along = v_uv.y; // 1 at the root, 0 at the tip
  // blades taper: the stroke is drawn thinner toward its tip (flowers keep their shape)
  vec2 uv = v_uv;
  if (v_shade.x > 0.5) uv.x = 0.5 + (uv.x - 0.5) / mix(0.45, 1.0, smoothstep(0.0, 0.85, along));
  float d = textureLod(u_atlas, vec3(uv, v_gl.x), v_fx.y).r;
  // a seed head: the stroke swells into a spindle just below its tip
  float swell = v_shade.y * smoothstep(0.42, 0.14, v_uv.y) * smoothstep(0.0, 0.1, v_uv.y);
  float a = smoothstep(0.5 - v_fx.x, 0.5 + v_fx.x, d + v_gl.w + swell * 0.13);
  if (a < 0.004) discard;
  o = vec4(v_ink * (a * mix(1.0, mix(1.18, 0.42, along * along), v_shade.x) * (1.0 + 0.25 * swell)), a);
}`;

// The paper under the ink: the land's own colour, lit, at a fraction of full strength. Light is
// worked out per vertex (it is smooth); what the ground is made of is worked out per pixel, so
// sandstone beds, wet sand and the grain of the country read even where the glyphs are few.
const PROXY_VS = COMMON + `
layout(location = 0) in vec3 a_grid;
layout(location = 1) in vec4 a_tile;
out vec3 v_p; out vec3 v_irr; out vec4 v_fog; out float v_sh;
void main(){
  vec2 xz = a_tile.xy + a_grid.xy * a_tile.z;
  Terr T = terrainAt(xz);
  bool wet = T.water - T.h > 0.0;
  vec3 p = vec3(xz.x, wet ? T.water : T.h, xz.y);
  vec3 n = wet ? vec3(0.0, 1.0, 0.0) : normalize(vec3(-T.gm.x, 1.0, -T.gm.y));
  float sh;
  v_irr = irradiance(p + n * 0.1, n, 0.15, sh);
  v_sh = sh;
  v_fog = vec4(fogTint(normalize(p - u_camPos.xyz)), fogAmount(p));
  v_p = p;
  p.y -= a_grid.z * a_tile.z * 0.14;
  gl_Position = u_viewProj * vec4(p, 1.0);
}`;

const PROXY_FS = (L) => COMMON + WATER_GLSL + LAND_GLSL(L) + `
in vec3 v_p; in vec3 v_irr; in vec4 v_fog; in float v_sh;
out vec4 o;
void main(){
  vec2 xz = v_p.xz, uv = xz * u_world.y + 0.5;
  vec4 a = textureLod(u_th, uv, 0.0);
  vec4 mask = textureLod(u_tmask, uv, 0.0);
  vec4 col = textureLod(u_tcol, uv, 0.0);
  vec3 alb = col.rgb;
  float depth = a.w - a.x;
  float slope = 1.0 - inversesqrt(1.0 + dot(a.yz, a.yz));
  vec4 big = noise4(xz * 0.0043);
  vec3 extra = vec3(0.0);
  vec3 v = normalize(u_camPos.xyz - v_p);
  float fw = length(fwidth(xz)); // metres per pixel
  if (depth > 0.0) {
    // water: depth colour, the sky lying on it at a low angle, and a path of light under the sun
    vec4 ww = waterWaves(xz);
    vec3 n = ww.xyz;
    vec3 wa = waterAlbedo(depth);
    alb = depth < 0.25 ? mix(alb * 0.6, wa, depth * 4.0) : wa;
    float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
    float spec = pow(max(dot(n, normalize(u_sunDir.xyz + v)), 0.0), 90.0);
    extra = u_skyHorizon.rgb * (fres * 0.7) + u_sunColor.rgb * (u_sunDir.w * spec * 4.0 * v_sh);
    // bands of swell, and white water under the falls
    alb *= 0.85 + 0.3 * ww.w * (1.0 - smoothstep(0.05, 0.4, fw));
    float fd = length(xz - FALLS) + (noise4(xz * 0.09 + TIME * 0.05).r - 0.5) * 9.0;
    alb = mix(alb, vec3(0.7, 0.78, 0.8), smoothstep(17.0, 3.0, fd) * 0.7);
  } else {
    float rock = clamp(mask.g + smoothstep(0.2, 0.42, slope), 0.0, 1.0);
    // sandstone: horizontal beds, each its own hue, with a dark groove under every one
    float by = v_p.y * 0.17 + (big.b - 0.5) * 5.0; // the drawn surface, not the height map: beds stay level
    float bi = floor(by), bf = by - bi;
    vec3 hb = hash3(ivec3(int(bi), 77, 13));
    vec3 bed = alb * mix(vec3(0.6, 0.52, 0.52), vec3(1.28, 1.12, 0.96), hb.x);
    if (hb.y > 0.78) bed = mix(bed, vec3(0.62, 0.50, 0.36), 0.55);
    bed *= mix(0.58, 1.0, smoothstep(0.0, 0.2, bf)) * mix(1.0, 0.86, smoothstep(0.75, 1.0, bf));
    // water stains running down the steep faces
    float streak = noise4(vec2(dot(xz, vec2(0.71, 0.71)) * 0.047, v_p.y * 0.0021)).g;
    bed *= mix(1.0, 0.7, smoothstep(0.55, 0.7, streak) * smoothstep(0.3, 0.5, slope));
    alb = mix(alb, bed, rock);
    // open ground: wind ripples, and slow drifts of lighter and darker country
    float rip = sin(rippleField(xz) * 6.2832);
    alb *= 1.0 + 0.08 * rip * (1.0 - rock) * (1.0 - mask.a) * (1.0 - mask.r) * (1.0 - smoothstep(0.1, 0.5, fw));
    alb *= 0.88 + 0.26 * big.r;
    // patches of redder and paler earth at the scale of a few strides and of a yard
    vec4 mid = noise4(xz * 0.027 + 0.53);
    float soil = (mid.g - 0.5) * (1.0 - rock);
    alb *= vec3(1.0 + 0.16 * soil, 1.0 + 0.05 * soil, 1.0 - 0.1 * soil) * (1.0 + 0.1 * (mid.a - 0.5));
    alb *= 1.0 + 0.12 * (noise4(xz * 0.19 + 0.11).r - 0.5) * (1.0 - smoothstep(0.05, 0.3, fw));
    float wetK = WET;
    // wheel ruts pressed into the roads: a dark groove with a lit lip, holding water after rain
    float rd = (col.a - 0.5) * ${(2 * ROAD_FAR).toFixed(1)};
    if (mask.a > 0.3 && abs(rd) < 6.5) {
      vec2 ro = rutOffset(rd, xz);
      float k = rutStrength(xz) * smoothstep(0.3, 0.6, mask.a) * (1.0 - smoothstep(0.12, 0.45, fw));
      float groove = (1.0 - smoothstep(0.06, 0.2, abs(ro.x))) * k;
      float lip = smoothstep(0.16, 0.26, abs(ro.x)) * (1.0 - smoothstep(0.3, 0.45, abs(ro.x))) * k;
      alb *= (1.0 - 0.45 * groove) * (1.0 + 0.18 * lip);
      wetK = max(wetK, groove * WET * 2.5);
      // the lanes between are churned by hooves
      alb *= 1.0 - 0.06 * k * (1.0 - smoothstep(0.2, 0.5, abs(ro.y)));
    }
    alb *= mix(1.0, 0.6, min(wetK, 1.0));
    // after rain, the sky lies in the low places of the packed ground
    if (WET > 0.01 && mask.a > 0.3) {
      float pud = smoothstep(0.66, 0.7, noise4(xz * 0.11 + 0.7).g * 0.8 + noise4(xz * 0.5).b * 0.2) * smoothstep(0.4, 0.8, mask.a);
      pud = min(pud + max(wetK - WET, 0.0) * 0.6, 1.0);
      float fres = pow(1.0 - max(v.y, 0.0), 3.0);
      extra += u_skyHorizon.rgb * (pud * WET * (0.15 + 0.55 * fres));
      alb *= 1.0 - 0.45 * pud * WET;
    }
  }
  // open ground carries little ink, so its paper is let show a little more
  float rockK = clamp(mask.g + smoothstep(0.2, 0.42, slope), 0.0, 1.0);
  float open = depth > 0.0 ? 0.0 : mix(0.4 * (1.0 - 0.5 * mask.r), 0.2, rockK);
  vec3 lit = (alb * v_irr + extra) * EXPOSURE * (1.0 + open) * contact(xz);
  o = vec4(mix(lit, v_fog.rgb, v_fog.a) * UNDER, 1.0);
}`;

export class Terrain {
  constructor(gl, land) {
    this.gl = gl;
    this.land = land;
    const n = land.n;

    // --- textures
    const th = new Float32Array(n * n * 4);
    const tc = new Uint8Array(n * n * 4);
    const tm = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      th[i * 4] = land.height[i];
      th[i * 4 + 1] = land.gx[i];
      th[i * 4 + 2] = land.gz[i];
      th[i * 4 + 3] = land.water[i];
      tc[i * 4] = Math.min(255, land.col[i * 3] * 255);
      tc[i * 4 + 1] = Math.min(255, land.col[i * 3 + 1] * 255);
      tc[i * 4 + 2] = Math.min(255, land.col[i * 3 + 2] * 255);
      tc[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, land.road[i] / (2 * ROAD_FAR) + 0.5)) * 255);
      tm[i * 4] = land.veg[i] * 255;
      tm[i * 4 + 1] = land.rock[i] * 255;
      tm[i * 4 + 2] = land.moist[i] * 255;
      tm[i * 4 + 3] = land.pack[i] * 255;
    }
    this.texH = texture(gl, { w: n, h: n, internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, data: th });
    this.texC = texture(gl, { w: n, h: n, internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: tc });
    this.texM = texture(gl, { w: n, h: n, internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: tm });

    this._buildPyramid();

    // --- tile list texture (ground tiles in the first half, grass tiles in the second)
    this.tileData = new Float32Array(MAX_TILES * 3 * 4);
    this.texTiles = texture(gl, {
      w: TILE_TEX_W, h: (MAX_TILES * 3) / TILE_TEX_W,
      internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST,
    });
    this.nGround = 0;
    this.nStroke = 0;

    // --- proxy patch mesh
    const P = PATCH, V = P + 1;
    const verts = [], idx = [];
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) verts.push(i / P, j / P, 0);
    for (let j = 0; j < P; j++) {
      for (let i = 0; i < P; i++) {
        const a = j * V + i;
        idx.push(a, a + 1, a + V, a + 1, a + V + 1, a + V);
      }
    }
    const edge = (get) => {
      const base = verts.length / 3;
      for (let i = 0; i < V; i++) {
        const [x, z] = get(i);
        verts.push(x / P, z / P, 1);
      }
      for (let i = 0; i < P; i++) {
        const [x0, z0] = get(i), [x1, z1] = get(i + 1);
        const a = z0 * V + x0, b = z1 * V + x1;
        idx.push(a, b, base + i, b, base + i + 1, base + i);
      }
    };
    edge((i) => [i, 0]);
    edge((i) => [i, P]);
    edge((i) => [0, i]);
    edge((i) => [P, i]);
    this.patchIndexCount = idx.length;
    this.proxyVAO = gl.createVertexArray();
    gl.bindVertexArray(this.proxyVAO);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.proxyData = new Float32Array(MAX_PROXY * 4);
    this.proxyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.proxyData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.emptyVAO = gl.createVertexArray();
    this.nProxy = 0;

    this.progGround = new Program(gl, 'ground', GROUND_VS(land), INK_FS);
    this.progStroke = new Program(gl, 'stroke', STROKE_VS, STROKE_FS);
    this.progProxy = new Program(gl, 'proxy', PROXY_VS, PROXY_FS(land));
    this.planes = new Float32Array(24);
  }

  bind() {
    const gl = this.gl;
    bindTex(gl, UNIT.u_th, this.texH);
    bindTex(gl, UNIT.u_tcol, this.texC);
    bindTex(gl, UNIT.u_tmask, this.texM);
    bindTex(gl, UNIT.u_tiles, this.texTiles);
  }

  // min/max height, max slope and max vegetation per quadtree node
  _buildPyramid() {
    const { n, height, gx, gz, veg, water } = this.land;
    const L = Math.log2(n) | 0;
    const mn = [], mx = [], mg = [], mv = [];
    let a = new Float32Array(n * n), b = new Float32Array(n * n), g = new Float32Array(n * n), v = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let lo = 1e9, hi = -1e9, gm = 0, vm = 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ii = Math.min(n - 1, Math.max(0, i + di)), jj = Math.min(n - 1, Math.max(0, j + dj));
            const o = jj * n + ii;
            const h = height[o], w = water[o];
            if (h < lo) lo = h;
            if (h > hi) hi = h;
            if (w > hi) hi = w;
            const s = Math.hypot(gx[o], gz[o]);
            if (s > gm) gm = s;
            const vv = Math.max(veg[o], w > -500 ? 1 : 0);
            if (vv > vm) vm = vv;
          }
        }
        const o = j * n + i;
        a[o] = lo - 0.7;
        b[o] = hi + 0.7;
        g[o] = gm + 0.03;
        v[o] = vm;
      }
    }
    mn.push(a); mx.push(b); mg.push(g); mv.push(v);
    for (let l = 1, m = n >> 1; l <= L; l++, m >>= 1) {
      const pa = mn[l - 1], pb = mx[l - 1], pg = mg[l - 1], pv = mv[l - 1], pm = m * 2;
      a = new Float32Array(m * m); b = new Float32Array(m * m); g = new Float32Array(m * m); v = new Float32Array(m * m);
      for (let j = 0; j < m; j++) {
        for (let i = 0; i < m; i++) {
          const o0 = j * 2 * pm + i * 2, o1 = o0 + 1, o2 = o0 + pm, o3 = o2 + 1;
          const o = j * m + i;
          a[o] = Math.min(pa[o0], pa[o1], pa[o2], pa[o3]);
          b[o] = Math.max(pb[o0], pb[o1], pb[o2], pb[o3]);
          g[o] = Math.max(pg[o0], pg[o1], pg[o2], pg[o3]);
          v[o] = Math.max(pv[o0], pv[o1], pv[o2], pv[o3]);
        }
      }
      mn.push(a); mx.push(b); mg.push(g); mv.push(v);
    }
    this.pyr = { mn, mx, mg, mv, L };
  }

  // Choose proxy patches and glyph tiles for this camera.
  cull(cam, lodC) {
    const pl = this.planes, m = cam.viewProj;
    const set = (i, a, b, c, d) => {
      const l = Math.hypot(a, b, c) || 1;
      pl[i * 4] = a / l; pl[i * 4 + 1] = b / l; pl[i * 4 + 2] = c / l; pl[i * 4 + 3] = d / l;
    };
    set(0, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);
    set(1, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);
    set(2, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);
    set(3, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);
    set(4, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]);
    set(5, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]);
    const inFrustum = (x0, y0, z0, x1, y1, z1) => {
      for (let i = 0; i < 6; i++) {
        const a = pl[i * 4], b = pl[i * 4 + 1], c = pl[i * 4 + 2];
        if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + pl[i * 4 + 3] < 0) return false;
      }
      return true;
    };
    const { mn, mx, mg, mv, L } = this.pyr;
    const n = this.land.n;
    const cx = cam.eye[0], cy = cam.eye[1], cz = cam.eye[2];
    const td = this.tileData, pd = this.proxyData;
    let nG = 0, nS = 0, nP = 0;
    const SB = MAX_TILES * 4, NB = MAX_TILES * 8;
    let nN = 0;
    const half = this.land.size / 2, texel = this.land.texel;
    const stack = this._stack || (this._stack = new Int32Array(4096));
    let sp = 0;
    const top = LEVELS - 1;
    for (let j = -2; j < 2; j++) for (let i = -2; i < 2; i++) { stack[sp++] = top; stack[sp++] = i; stack[sp++] = j; stack[sp++] = 0; }
    while (sp > 0) {
      const pdone = stack[--sp], j = stack[--sp], i = stack[--sp], k = stack[--sp];
      const T = T0 * (1 << k), s = S0 * (1 << k);
      const x0 = i * T, z0 = j * T, x1 = x0 + T, z1 = z0 + T;
      // the pyramid texel that contains this node (nodes bigger than the land share the top one)
      const pk = Math.min(Math.max(k - 1, 0), L), msz = n >> pk, ts = texel * (1 << pk);
      const pi = Math.min(msz - 1, Math.max(0, Math.floor((x0 + half) / ts)));
      const pj = Math.min(msz - 1, Math.max(0, Math.floor((z0 + half) / ts)));
      const o = pj * msz + pi;
      const hmin = mn[pk][o], hmax = mx[pk][o], gmax = mg[pk][o], vmax = mv[pk][o];
      const pad = 3 * s + 2.5;
      if (!inFrustum(x0 - pad, hmin - 2, z0 - pad, x1 + pad, hmax + pad + 1, z1 + pad)) continue;
      const dx = Math.max(x0 - cx, 0, cx - x1), dz = Math.max(z0 - cz, 0, cz - z1), dy = Math.max(hmin - cy, 0, cy - hmax);
      const dmin = Math.hypot(dx, dy, dz);
      const fx = Math.max(cx - x0, x1 - cx), fz = Math.max(cz - z0, z1 - cz), fy = Math.max(Math.abs(cy - hmin), Math.abs(cy - hmax));
      const dmax = Math.hypot(fx, fy, fz);
      let done = pdone;
      if (!done && (k === 0 || T <= PROXY_K * dmin)) {
        if (nP < MAX_PROXY) { pd[nP * 4] = x0; pd[nP * 4 + 1] = z0; pd[nP * 4 + 2] = T; pd[nP * 4 + 3] = k; nP++; }
        done = 1;
      }
      const sLo = Math.max(lodC * dmin, S0), sHi = Math.max(lodC * dmax, S0);
      const rMin = Math.hypot(dx, dz), rMax = Math.hypot(fx, fz);
      const vyLo = dy > 0 ? dy / Math.hypot(dy, rMax) : 0;
      const vyHi = rMin > 0 ? fy / Math.hypot(fy, rMin) : 1;
      const qLo = Math.min(16, Math.max(Q_FLOOR, vyLo - gmax)), qHi = Math.min(16, Math.max(Q_FLOOR, vyHi + gmax));
      const tLo = Math.log2(sLo / s) - 0.5 * Math.log2(qHi), tHi = Math.log2(sHi / s) - 0.5 * Math.log2(qLo);
      if (tLo <= 1 && (k === 0 || tHi >= -LOD_D)) {
        if (nG < MAX_TILES) { const q = nG * 4; td[q] = x0; td[q + 1] = z0; td[q + 2] = s; td[q + 3] = k; nG++; }
        if (vmax > 0.03 && dmin < 1700 && nS < MAX_TILES) {
          let q = SB + nS * 4; td[q] = x0; td[q + 1] = z0; td[q + 2] = s; td[q + 3] = k; nS++;
          if (dmin < 380 && nN < MAX_TILES) { q = NB + nN * 4; td[q] = x0; td[q + 1] = z0; td[q + 2] = s; td[q + 3] = k; nN++; }
        }
      }
      if (k > 0 && (tLo < 0 || !done) && sp + 16 <= stack.length) {
        for (let c = 0; c < 4; c++) { stack[sp++] = k - 1; stack[sp++] = i * 2 + (c & 1); stack[sp++] = j * 2 + (c >> 1); stack[sp++] = done; }
      }
    }
    this.nGround = nG; this.nStroke = nS; this.nNear = nN; this.nProxy = nP;
    this.instances = (nG + nS + nN) * TINST;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texTiles);
    // upload only the rows each list actually uses
    const rowsPer = MAX_TILES / TILE_TEX_W;
    [nG, nS, nN].forEach((cnt, li) => {
      const rows = Math.ceil(cnt / TILE_TEX_W);
      if (rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, li * rowsPer, TILE_TEX_W, rows, gl.RGBA, gl.FLOAT, td, li * MAX_TILES * 4);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pd, 0, nP * 4);
  }

  drawProxies() {
    const gl = this.gl;
    this.progProxy.use();
    gl.bindVertexArray(this.proxyVAO);
    gl.drawElementsInstanced(gl.TRIANGLES, this.patchIndexCount, gl.UNSIGNED_SHORT, 0, this.nProxy);
  }
  drawGround() {
    const gl = this.gl;
    if (!this.nGround) return;
    this.progGround.use().i1('u_tileBase', 0).i1('u_salt', 0);
    gl.bindVertexArray(this.emptyVAO);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nGround * TINST);
  }
  drawStrokes() {
    const gl = this.gl;
    if (!this.nStroke) return;
    const p = this.progStroke.use().i1('u_tileBase', MAX_TILES).i1('u_salt', 1);
    gl.bindVertexArray(this.emptyVAO);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nStroke * TINST);
    // a second, thicker coat of grass close to the camera
    if (this.nNear) {
      p.i1('u_tileBase', MAX_TILES * 2).i1('u_salt', 2);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nNear * TINST);
    }
  }
}
