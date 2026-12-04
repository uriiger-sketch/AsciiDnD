// The sky is a terminal: a fixed grid of character cells behind the world. Each cell asks
// "what is up there?" and answers with one glyph, an ink colour and a paper colour.
//
// It is drawn the way an engraver draws a sky: horizontal strokes, close and long near the
// horizon, opening out and breaking up as they climb, until the zenith is quiet paper. Light
// decides how much of each stroke is cut, so the glow round the sun, the afterglow and the
// moon's halo appear as more and longer lines. Clouds are drawn shapes on that ruled ground:
// a calm body of paper, an outline of ( ) _ . that follows the billows, a rim of gold or
// silver on the side that faces the light, flat shaded bases. Storm decks carry the roll of
// the cloud in inner contours and drop slanted curtains of rain to the horizon. Everything is
// anchored to directions in the sky, so the drawing turns with the camera, never with the
// screen. Computed once per cell, then stamped to the screen.

import { Program, texture, bindTex, UNIT, FS_TRI } from './gl.js';
import { COMMON, HEADER, RAMP_DEFS } from './glsl.js';
import { G } from './atlas.js';

const g = (c) => `${G(c)}.0`;

const CELL_FS = COMMON + RAMP_DEFS + `
layout(location = 0) out vec4 o_col;
layout(location = 1) out vec4 o_gl;
layout(location = 2) out vec4 o_pap;   // paper of the air; a = cloud density
layout(location = 3) out vec4 o_cld;   // paper of the cloud; a = its opacity
uniform vec2 u_cs;
uniform vec3 u_sunDiscCol, u_glowCol, u_moonCol, u_cloudLit, u_cloudDark;
uniform float u_sunRad, u_moonRad, u_skyUnder;
uniform vec4 u_wx;   // rain, dust, mist, lightning
uniform mat3 u_starRot;

const float GSP = 0.0, GUND = ${g('_')}, GDASH = ${g('-')}, GEQ = ${g('=')}, GTIL = ${g('~')},
  GLP = ${g('(')}, GRP = ${g(')')}, GDOT = ${g('.')}, GCOM = ${g(',')}, GAPO = ${g("'")}, GCOL = ${g(':')},
  GSL = ${g('/')}, GBS = ${g('\\')}, GBAR = ${g('|')}, GSTAR = ${g('*')}, GPLUS = ${g('+')}, GBT = ${g('`')};

float dirGlyph(float a){
  int k = int(floor(mod(a / 3.14159265 * 4.0 + 0.5, 4.0)));
  return k == 0 ? GDASH : k == 1 ? GSL : k == 2 ? GBAR : GBS;
}

vec3 sat(vec3 c, float k){ return max(mix(vec3(luma(c)), c, k), 0.0); }

vec3 cellDir(vec2 c){
  vec2 ndc = c * u_cs * u_viewport.zw * 2.0 - 1.0;
  return normalize(u_camFwd.xyz + u_camRight.xyz * (ndc.x * u_viewport.x * 0.5 / FOCAL)
                                + u_camUp.xyz * (ndc.y * u_viewport.y * 0.5 / FOCAL));
}

// The ruling: line k of the engraving sits where lineU(elevation) = k. Spacing is measured in
// rows, so the drawing looks the same at any resolution: under a row apart at the horizon
// (where two lines share a cell as '='), three apart a quarter of the way up.
float lineU(float e){
  float a = u_cs.y / FOCAL;
  return log(1.0 + 9.0 * max(e, 0.0) / 0.85) / (a * 9.0);
}

// Cloud field seen along rd: the same density that shades the land (prefiltered to the size
// of a cell where it lies, so far cloud thins out instead of breaking into noise), its edges
// scalloped into billows by a finer field (x), and the field the inner contours follow (y).
vec2 skyCloud(vec3 rd){
  if (rd.y < 0.006) return vec2(0.0);
  float tpl = (u_counts.z - u_camPos.y) / rd.y;
  vec2 xz = u_camPos.xz + rd.xz * tpl;
  float fp = tpl * (u_cs.y / FOCAL) / sqrt(max(rd.y, 0.02));   // metres one cell covers
  float cover = u_misc.z;
  vec2 q = xz * 0.00016 - u_wind.xy * (u_wind.w * 0.00035);
  float l0 = log2(max(fp * 0.00016 * 256.0, 1.0));
  vec4 n0 = textureLod(u_noise, q, l0), n1 = textureLod(u_noise, q * 2.9 + 0.31, l0 + 1.54);
  float c = n0.b * 0.62 + n1.a * 0.27 + textureLod(u_noise, q * 7.3, l0 + 2.87).r * 0.11;
  float dn = smoothstep(1.0 - cover * 0.95, 1.18 - cover * 0.7, c);
  vec2 qb = xz * 0.00042 - u_wind.xy * (u_wind.w * 0.0009);
  float lb = log2(max(fp * 0.00042 * 256.0, 1.0));
  float b = textureLod(u_noise, qb, lb).g * 0.65 + textureLod(u_noise, qb * 2.3 + 0.37, lb + 1.2).b * 0.35 - 0.5;
  float fade = exp(-tpl * 0.00008);
  float d = clamp(dn + b * 1.6 * dn * (1.0 - dn), 0.0, 1.0) * fade;
  // inner structure: the broad field plus the billows, for roll and lumps in the deck
  float inner = n1.a * 0.5 + b * 1.1 + n0.r * 0.4;
  return vec2(d, inner);
}

// The glyph that draws the edge of a shape in this cell, from which of its neighbours lie
// outside: sides are ( ), the flat base _, the top is drawn by the cell above.
float edgeGlyph(bool l, bool r, bool d){
  if (l && r) return GBAR;
  if (l) return GLP;
  if (r) return GRP;
  if (d) return GUND;
  return -1.0;
}

void main(){
  vec2 cell = floor(gl_FragCoord.xy);
  vec3 rd = cellDir(cell + 0.5);
  vec3 hsh = hash3(ivec3(ivec2(cell), 7));
  float el = rd.y;
  vec3 sun = u_sunDisk.xyz, moon = u_moonDir.xyz;
  float hz = pow(1.0 - clamp(el, 0.0, 1.0), 5.0);
  vec3 col = mix(u_skyZenith.rgb, u_skyHorizon.rgb, hz);
  float cs = dot(rd, sun);
  float sd = max(cs, 0.0);
  // dusk and dawn put a rose band between the burning horizon and the indigo overhead
  float twi = smoothstep(0.3, 0.05, sun.y) * smoothstep(-0.2, -0.04, sun.y) * (1.0 - 0.7 * u_misc.z) * (1.0 - u_wx.y);
  float bandE = (el - 0.11 - 0.05 * sd) / (0.085 + 0.05 * sd);
  vec3 rose = vec3(0.98, 0.36, 0.46) * (luma(u_skyHorizon.rgb) * 1.15 + 0.01);
  col = mix(col, rose, twi * exp(-bandE * bandE) * (0.45 + 0.25 * sd));
  col = mix(col, u_skyHorizon.rgb * vec3(1.08, 0.86, 0.72), twi * smoothstep(0.06, 0.0, el) * 0.5);
  col += u_glowCol * (pow(sd, 5.0) * 0.2 + pow(sd, 30.0) * 0.5 + pow(sd, 260.0) * 1.4) * (0.3 + 0.7 * hz);
  // the moon lights a soft halo of sky round itself
  float cmo = max(dot(rd, moon), 0.0);
  col += vec3(0.5, 0.6, 0.85) * (pow(cmo, 60.0) * 0.05 + pow(cmo, 900.0) * 0.08) * u_moonDir.w * NIGHT;
  col *= EXPOSURE;

  vec3 sky = col;           // the colour of the air in this cell
  vec3 ink = col, pap = col * u_skyUnder;
  float gl0 = GSP;          // the glyph; space = only paper
  float solid = 0.0;        // 1 sun, 2 moon, 3 ranges, 4 cloud
  float cloudD = 0.0, cloudOp = 0.0; // the cloud's silhouette is cut per pixel from its density
  vec3 cloudPap = vec3(0.0);
  float az = atan(rd.z, rd.x);
  float xs = az / 6.2831853; // azimuth, one turn = 1

  // ---------------------------------------------------------------- the ruling of the sky
  float Ls = luma(col);
  if (el > 0.0) {
    float e0 = cellDir(cell + vec2(0.5, -0.25)).y, e1 = cellDir(cell + vec2(0.5, 0.75)).y;
    // the lines wander a little, the way a hand rules them and the way the air lies
    float wob = (noise4(vec2(xs * 6.0 + 0.13, el * 2.0)).b - 0.5) * 0.9 + (noise4(vec2(xs * 25.0, el * 5.0 + 0.4)).a - 0.5) * 0.35;
    float u0 = lineU(e0) + wob, u1 = lineU(e1) + wob;
    float k = floor(u1), n = k - floor(u0);
    if (n >= 1.0) {
      float p = (k - u0) / max(u1 - u0, 1e-5);
      // how much of this line is cut: light writes it, the zenith stays quiet
      float lit = smoothstep(0.02, 0.4, Ls) * 0.75 + smoothstep(0.4, 2.5, Ls) * 0.5;
      float want = clamp((1.15 - el / 0.24) * (0.3 + 0.7 * lit) + lit * pow(sd, 6.0) * 0.6, 0.0, 1.0);
      float sn = noise4(vec2(xs * (12.0 - 6.0 * smoothstep(0.05, 0.3, el)) + k * 0.137, k * 0.0731)).r * 0.88 + noise4(vec2(xs * 53.0, k * 0.41 + 0.5)).g * 0.12;
      float cut = smoothstep(0.86 - want * 0.7, 0.9 - want * 0.7, sn);
      // heat makes the lowest lines tremble; dust drives them into waves
      float wavy = max(u_misc.w * smoothstep(0.06, 0.0, el), u_wx.y);
      if (cut > 0.5) {
        gl0 = n >= 2.0 ? GEQ : p < 0.42 ? GUND : GDASH;
        if (wavy > 0.3 && hsh.x < wavy * 0.85) gl0 = GTIL;
        ink = sat(col, 1.75) * (0.8 + 0.6 * lit);
      } else if (want > 0.35 && sn > 0.83 - want * 0.7 && hsh.y < 0.35) {
        // the broken end of a line: a fleck
        gl0 = p < 0.42 ? GDOT : GAPO;
        ink = sat(col, 1.5) * 0.95;
      }
    }
    // --- mares' tails: high streaks that catch the low sun, written along the ruling
    float k2 = floor(u1);
    vec2 q = vec2(xs * 10.8 + u_wind.w * 0.0005, el * 15.0);
    float ci = noise4(q * vec2(0.22, 1.1)).r * 0.65 + noise4(q * vec2(0.9, 3.2) + 0.4).g * 0.35;
    float ca = smoothstep(0.56, 0.76, ci) * smoothstep(0.015, 0.09, el) * (1.0 - smoothstep(0.3, 0.62, el)) * (1.0 - 0.7 * u_misc.z) * (1.0 - 0.75 * NIGHT);
    if (ca > 0.05) {
      vec3 cc = (mix(u_cloudDark, u_cloudLit, 0.8) + u_glowCol * (0.3 + 1.3 * pow(sd, 3.0)) * (0.35 + 0.65 * hz)) * EXPOSURE;
      sky = mix(sky, cc, ca * 0.3);
      pap = mix(pap, cc * u_skyUnder, ca * 0.12);
      if (ca > 0.3 && n >= 1.0) { gl0 = ca < 0.42 ? GTIL : GDASH; ink = sat(cc, 1.2) * (1.15 + 0.5 * ca); }
    }
  }

  // ---------------------------------------------------------------- stars and the river of them
  float starV = u_skyZenith.w;
  vec3 starAdd = vec3(0.0);
  float starG = -1.0;
  if (starV > 0.01 && el > 0.0) {
    vec3 sr = u_starRot * rd;
    float lat = asin(clamp(sr.y, -1.0, 1.0)), lon = atan(sr.z, sr.x);
    const float A = 0.0125;
    float band = floor(lat / A);
    float ncol = max(floor(6.2832 * cos((band + 0.5) * A) / (A * 0.66)), 1.0);
    float ci = floor((lon / 6.2832 + 0.5) * ncol);
    vec3 h = hash3(ivec3(int(band), int(ci), 3));
    float mwd = dot(sr, normalize(vec3(0.35, 0.3, 0.88)));
    float mwn = noise4(vec2(lon * 0.5, lat * 1.1)).r;
    float mw = exp(-mwd * mwd * 26.0) * (0.35 + 0.65 * mwn);
    float fade = starV * smoothstep(0.0, 0.14, el);
    // the Milky Way: a glow in the paper and a dust of fine points
    pap += vec3(0.035, 0.04, 0.075) * mw * fade * EXPOSURE * 0.55;
    if (h.x < 0.02 + 0.14 * mw) {
      float mag = pow(h.y, 5.0);
      float tw = 0.62 + 0.38 * sin(TIME * (1.4 + h.z * 5.0) + h.z * 60.0);
      float b = (0.22 + 1.5 * mag) * tw * fade;
      starAdd = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.8, 0.58), h.z) * b;
      starG = mag > 0.45 ? GSTAR : mag > 0.1 ? GPLUS : h.z > 0.5 ? GDOT : GAPO;
    } else if (mw > 0.3 && hsh.x < (mw - 0.3) * 0.5 * fade) {
      starAdd = vec3(0.3, 0.34, 0.5) * mw * fade * 0.35;
      starG = hsh.y < 0.5 ? GDOT : GBT;
    }
    // a shooting star now and then
    float per = 7.0, ep = floor(TIME / per), tt = TIME - ep * per;
    vec3 mh = hash3(ivec3(int(ep), 17, 5));
    if (mh.z < 0.75 && tt < 0.9) {
      float ma = mh.x * 6.2832, me = 0.25 + mh.y * 0.5;
      vec3 m0 = vec3(cos(ma) * cos(me), sin(me), sin(ma) * cos(me));
      vec3 mt = normalize(cross(m0, vec3(-sin(ma), 0.0, cos(ma))) + vec3(-sin(ma), 0.0, cos(ma)) * (mh.z * 2.0 - 0.7));
      float prog = tt / 0.9;
      vec3 head = normalize(m0 + mt * (0.35 * prog));
      // distance from this direction to the trail (an arc from m0 to head), in rows
      vec3 tr = rd - m0;
      float along = clamp(dot(tr, mt) / (0.35 * prog + 1e-4), 0.0, 1.0);
      vec3 pt = normalize(m0 + mt * (0.35 * prog * along));
      float dd = length(rd - pt) / (u_cs.y / FOCAL);
      if (dd < 0.55 && dot(rd, pt) > 0.0) {
        float b = along * along * (1.0 - smoothstep(0.7, 1.0, prog)) * starV;
        vec2 sv = vec2(dot(mt, u_camRight.xyz), dot(mt, u_camUp.xyz));
        starAdd = vec3(0.9, 0.95, 1.0) * (0.25 + 2.2 * b);
        starG = along > 0.93 ? GSTAR : dirGlyph(atan(sv.y, sv.x));
      }
    }
  }
  if (starG >= 0.0 && gl0 == GSP) { gl0 = starG; ink = sky + starAdd * EXPOSURE; }
  else if (starG >= 0.0) ink += starAdd * EXPOSURE * 0.5;

  // ---------------------------------------------------------------- the sun
  float ang = acos(clamp(cs, -1.0, 1.0));
  if (u_sunDisk.w > 0.0 && ang < u_sunRad * 3.6) {
    vec3 off = rd - sun * cs;
    float a2 = atan(dot(off, u_camUp.xyz), dot(off, u_camRight.xyz));
    float rr = ang / u_sunRad;
    if (rr < 1.0) {
      vec3 sc = u_sunDiscCol * (1.0 - 0.32 * rr * rr) * u_sunDisk.w * EXPOSURE;
      ink = sc; pap = sc * 0.8;
      gl0 = rr < 0.55 ? ${g('@')} : rr < 0.85 ? ${g('#')} : ${g('O')};
      solid = 1.0;
    } else {
      float fall = pow(clamp(1.0 - (rr - 1.0) / 2.6, 0.0, 1.0), 2.0);
      float spoke = sin(a2 * 11.0 + TIME * 0.12 + sin(a2 * 3.0) * 1.5);
      if (spoke > 0.15 && hsh.y < fall * 1.25) {
        gl0 = dirGlyph(a2);
        ink = sky + u_sunDiscCol * fall * 0.3 * u_sunDisk.w * EXPOSURE;
      }
    }
  }

  // ---------------------------------------------------------------- the moon
  float cm = dot(rd, moon);
  if (u_moonDir.w > 0.0 && cm > cos(u_moonRad)) {
    vec3 off = (rd - moon * cm) / sin(u_moonRad);
    float lx = dot(off, u_camRight.xyz), ly = dot(off, u_camUp.xyz);
    float nz = sqrt(max(1.0 - lx * lx - ly * ly, 0.0));
    vec3 N = normalize(u_camRight.xyz * lx + u_camUp.xyz * ly - moon * nz);
    float lam = max(dot(N, sun), 0.0);
    float seas = noise4(vec2(lx, ly) * 0.31 + 0.5).g * 0.6 + noise4(vec2(lx, ly) * 0.85 + 0.2).b * 0.4;
    float alb = mix(0.5, 1.0, smoothstep(0.38, 0.6, seas));
    vec3 mc = u_moonCol * (pow(lam, 0.8) * alb + 0.03) * EXPOSURE;
    mc = mix(sky, mc, u_moonDir.w);
    // the letter follows the moon's own light (seas, terminator), not the exposure
    float lev = clamp((pow(lam, 0.8) * alb) * 16.0 + (hsh.z - 0.5) * 1.4, 0.0, 15.0) * u_moonDir.w;
    gl0 = rampGlyph(R_SKY_MOON, lev);
    ink = mc * 0.45; pap = mix(sky * u_skyUnder, max(mc * 0.1, sky * u_skyUnder), u_moonDir.w);
    solid = 2.0;
  } else if (u_moonDir.w > 0.05 && NIGHT > 0.3) {
    // a dotted corona round the moon
    float rr = acos(clamp(cm, -1.0, 1.0)) / u_moonRad;
    float ring = exp(-pow((rr - 2.1) / 0.32, 2.0));
    if (ring > 0.25 && hsh.y < ring * 0.7) {
      gl0 = hsh.x < 0.45 ? GDOT : hsh.x < 0.8 ? GAPO : GBT;
      ink = sky + vec3(0.32, 0.4, 0.58) * ring * u_moonDir.w * EXPOSURE * 0.12;
    }
  }

  // ---------------------------------------------------------------- clouds, drawn
  float rain = u_wx.x;
  if (u_misc.z > 0.01 && el > 0.006) {
    vec2 c0 = skyCloud(rd);
    vec2 cL = skyCloud(cellDir(cell + vec2(-0.5, 0.5))), cR = skyCloud(cellDir(cell + vec2(1.5, 0.5)));
    vec2 cU = skyCloud(cellDir(cell + vec2(0.5, 1.5))), cD = skyCloud(cellDir(cell + vec2(0.5, -0.5)));
    float dU2 = skyCloud(cellDir(cell + vec2(0.5, 2.5))).x, dD2 = skyCloud(cellDir(cell + vec2(0.5, -1.5))).x;
    const float T = 0.3;
    float d0 = c0.x;
    float tpl = (u_counts.z - u_camPos.y) / el;
    vec2 cxz = u_camPos.xz + rd.xz * tpl;
    // light: self-shadow toward the sun, lit tops by day, lit bases when the sun is low
    float dS = cloudDensity(cxz + sun.xz * 320.0);
    float top = clamp((cD.x + dD2 - cU.x - dU2) * 0.85 + 0.5, 0.0, 1.0);
    float low = smoothstep(0.16, -0.02, sun.y);
    top = mix(top, 1.0 - top, low * 0.75);
    float shade = clamp(1.0 - dS * 0.75 + (1.0 - d0) * 0.3, 0.0, 1.0) * (0.45 + 0.55 * top);
    vec3 cc = mix(u_cloudDark, u_cloudLit, shade * (0.6 + 0.4 * hz));
    float heavy = smoothstep(0.3, 0.8, rain);
    cc += u_glowCol * (pow(sd, 7.0) * 0.9 + low * 0.25 * (1.0 - top)) * (1.0 - d0 * 0.6) * (1.0 - 0.8 * heavy);
    // lightning lights the deck from within, brightest round the strike
    vec3 fd = normalize(u_flash.xyz - u_camPos.xyz);
    float fl = u_flash.w * (0.25 + 1.6 * pow(max(dot(rd, fd), 0.0), 14.0)) * (0.6 + 0.8 * noise4(cxz * 0.0005 + TIME * 0.31).r);
    cc += fl * vec3(0.7, 0.8, 1.0);
    // a low sun dyes the whole cloud its own colour: gold, coral, rose
    vec3 gl = u_glowCol / max(luma(u_glowCol), 1e-4);
    cc = mix(cc, gl * luma(cc), low * 0.6 * (1.0 - heavy) * smoothstep(-0.12, 0.0, sun.y));
    cc = sat(cc, 1.0 + 0.5 * low) * EXPOSURE;
    // the rim: gold or silver where the outline faces the light
    vec2 sunS = vec2(dot(sun, u_camRight.xyz), dot(sun, u_camUp.xyz));
    float rimK = 0.35 + 0.65 * smoothstep(0.0, 0.7, sunS.y * 0.6 + 0.4) + 2.2 * pow(sd, 4.0);
    vec3 rim = cc * 1.45 + u_glowCol * EXPOSURE * (0.15 + 1.4 * pow(sd, 3.0)) * rimK * (1.0 - 0.85 * heavy);

    // the body is painted to the outline
    float a = smoothstep(T - 0.03, T + 0.08, d0);
    cloudD = d0; cloudPap = cc * 0.55;
    cloudOp = solid == 1.0 ? 0.55 : solid == 2.0 ? 0.8 : 1.0;
    bool cin = d0 > T;
    bool lo = cL.x <= T, ro = cR.x <= T, uo = cU.x <= T, dout = cD.x <= T;
    // a lone cell is a wisp, not a cloud
    if (cin && lo && ro && uo && dout) { cin = false; cloudD = 0.0; }
    // only cells that are drawn as cloud are painted as cloud: no stray puffs below the line
    if (!cin) cloudD = min(d0, T - 0.07);
    if (a > 0.01 || cin || cD.x > T) {
      sky = mix(sky, cc, a);
      if (solid != 1.0 && solid != 2.0) {
        if (cin) {
          float eg = edgeGlyph(lo, ro, dout);
          if (eg >= 0.0) {
            gl0 = eg; solid = 4.0;
            float face = eg == GLP ? -sunS.x : eg == GRP ? sunS.x : -0.5;
            ink = mix(cc * 1.5, rim, clamp(0.45 + face * 0.8, 0.0, 1.0));
            if (eg == GUND) ink = mix(cc * 1.35, rim, low * 0.8);
          } else {
            // the body is ruled like the sky but closer: strokes where the cloud is lit, so
            // lit tops (or, at sundown, glowing bases) are written and shade is left as paper
            gl0 = GSP; solid = 4.0;
            float e0 = cellDir(cell + vec2(0.5, -0.25)).y, e1 = cellDir(cell + vec2(0.5, 0.75)).y;
            float u0 = lineU(e0) * 1.8, u1 = lineU(e1) * 1.8;
            float k = floor(u1);
            if (k - floor(u0) >= 1.0) {
              float p = (k - u0) / max(u1 - u0, 1e-5);
              float li = clamp(shade * 1.15 + fl * 0.5, 0.0, 1.0) * smoothstep(T, T + 0.2, d0);
              // a storm deck is lit from below, by the bright gap at the horizon
              li = max(li, heavy * 0.9 * smoothstep(0.32, 0.03, el));
              float sn = noise4(vec2(xs * 15.0 + k * 0.173, k * 0.0913 + 0.3)).g * 0.7 + noise4(vec2(xs * 61.0, k * 0.37)).r * 0.3;
              if (sn > 0.9 - li * 0.62) {
                gl0 = heavy > 0.5 ? (hsh.x < 0.65 ? GTIL : GDASH) : p < 0.42 ? GUND : GDASH;
                ink = mix(cc * (1.3 + 0.35 * li), rim, 0.3 * top * (1.0 - heavy)) + fl * vec3(0.7, 0.8, 1.0) * EXPOSURE * 0.5;
              }
            }
          }
        } else if (cD.x > T) {
          // the cell above a cloud top draws its outline: a run of _ with . at the turns
          float dl = skyCloud(cellDir(cell + vec2(-0.5, -0.5))).x, dr = skyCloud(cellDir(cell + vec2(1.5, -0.5))).x;
          bool sl = dl <= T && cL.x <= T, sr = dr <= T && cR.x <= T;
          gl0 = sl || sr ? GDOT : GUND;
          if (sl && sr) gl0 = GDOT;
          ink = rim * (1.0 + 0.2 * (1.0 - low));
          solid = 4.0;
        }
      }
    }
  }

  // ---------------------------------------------------------------- rain curtains
  // grey sheets hanging from the deck to the horizon, written as slanted strokes falling down-wind
  if (rain > 0.02 && el > -0.01 && el < 0.24 && solid != 1.0 && solid != 2.0 && (solid != 4.0 || gl0 == GSP)) {
    float wx = dot(u_wind.xy, vec2(u_camRight.x, u_camRight.z));
    float slope = wx >= 0.0 ? 0.55 : -0.55;
    float cur = noise4(vec2(xs * 6.0 - u_wind.w * 0.0004, 0.23)).b * 0.7 + noise4(vec2(xs * 21.0 + cell.y * slope * 0.004, 0.61)).r * 0.3;
    float m = smoothstep(0.42, 0.6, cur) * smoothstep(0.24, 0.1, el) * smoothstep(-0.01, 0.015, el) * rain;
    if (m > 0.04) {
      float sx = floor(cell.x + cell.y * slope);
      float sy = floor((cell.y + TIME * 16.0) / 3.0 + hash3(ivec3(int(sx), 3, 9)).x * 5.0);
      vec3 h2 = hash3(ivec3(int(sx), int(sy), 11));
      vec3 sheet = mix(sky, vec3(luma(sky)) * vec3(0.8, 0.86, 1.0), 0.6) * 0.72;
      sky = mix(sky, sheet, m * 0.7);
      pap = mix(pap, sheet * u_skyUnder, m * 0.75);
      cloudPap = mix(cloudPap, sheet * 0.8, m * 0.5);
      if (h2.x < m * 0.6) {
        gl0 = slope > 0.0 ? GBS : GSL;
        ink = sheet * 1.7 + vec3(0.03, 0.04, 0.06) * EXPOSURE;
      }
    }
  }

  // ---------------------------------------------------------------- ranges beyond the map, haze below
  float ridge = 0.003 + 0.03 * noise4(vec2(az * 0.52, 0.37)).r * noise4(vec2(az * 0.17, 0.11)).b * 1.8
              + 0.008 * noise4(vec2(az * 2.3, 0.71)).g;
  ridge = mix(ridge, floor(ridge * 140.0) / 140.0, 0.7); // flat-topped: mesa country
  vec3 fogc = (u_fogColor.rgb + u_sunColor.rgb * (pow(sd, 6.0) * u_fogParams.z * u_sunDisk.w)) * EXPOSURE;
  if (el < ridge) {
    vec3 mc = mix(fogc, u_skyZenith.rgb * EXPOSURE * 0.45 + fogc * 0.2, 0.5);
    col = mix(mc, fogc, clamp(1.0 - el / max(ridge, 1e-4), 0.0, 1.0) * 0.7);
    float eT = cellDir(cell + vec2(0.5, 1.0)).y;
    bool edge = eT >= ridge;
    pap = col * u_skyUnder * 0.9; ink = col * 1.5;
    // the skyline drawn as one line; strata as broken rules below it
    gl0 = edge ? GUND : (hsh.x < 0.18 ? (hsh.y < 0.5 ? GDASH : GDOT) : GSP);
    if (edge) ink = mix(col, sky, 0.5) * 1.6;
    solid = 3.0; cloudD = 0.0;
  }
  if (el < 0.0 && solid != 3.0) { pap = fogc * u_skyUnder; ink = fogc; gl0 = GSP; }

  // ---------------------------------------------------------------- mist: low drifting bands
  float mist = u_wx.z;
  if (mist > 0.02 && el < 0.14 && solid != 1.0 && solid != 2.0) {
    float mb = noise4(vec2(xs * 6.0 + u_wind.w * 0.0003, el * 9.0 + 0.3)).g * 0.7 + noise4(vec2(xs * 19.0 - u_wind.w * 0.0005, el * 26.0)).a * 0.3;
    float m = smoothstep(0.45, 0.7, mb) * smoothstep(0.14, 0.02, el) * mist;
    if (m > 0.08) {
      vec3 mc = mix(fogc, vec3(luma(fogc)), 0.3) * 1.25 + u_glowCol * EXPOSURE * pow(sd, 3.0) * 0.6;
      pap = mix(pap, mc * 0.55, m * 0.7);
      if (m > 0.3 && hsh.z < m) { gl0 = hsh.x < 0.6 ? GTIL : GDASH; ink = mc * 1.25; }
    }
  }

  // the shafts in post smear anything bright in the sky toward the sun; away from the sun the
  // ink stays under their threshold, so only the sun's own glow throws rays
  float capv = mix(0.6, 5.0, pow(sd, 10.0) + u_flash.w * 0.5);
  float mx = max(ink.r, max(ink.g, ink.b));
  vec3 under = solid == 4.0 ? cloudPap : pap;
  capv = max(capv, max(under.r, max(under.g, under.b)) * 1.8);
  if (solid != 1.0 && mx > capv) ink *= capv / mx;
  o_col = vec4(ink, 1.0);
  // weight follows the light: bright rules are cut heavier
  float wt = clamp((luma(ink) - luma(pap)) * 0.06, 0.0, 0.07) + (gl0 == GDASH || gl0 == GUND || gl0 == GEQ || gl0 == GTIL ? 0.035 : 0.0);
  o_gl = vec4(gl0, gl0, 0.0, wt);
  if (cloudOp == 0.0) cloudPap = pap;
  o_pap = vec4(pap, cloudD);
  o_cld = vec4(cloudPap, cloudOp);
}`;

const RESOLVE_FS = HEADER + `
uniform sampler2D u_tex0, u_tex1, u_tex2, u_tex3;
uniform vec2 u_cs;
out vec4 o;
void main(){
  vec2 cf = gl_FragCoord.xy / u_cs;
  ivec2 ci = ivec2(cf);
  vec2 cu = fract(cf);
  vec4 c = texelFetch(u_tex0, ci, 0);
  vec4 g = texelFetch(u_tex1, ci, 0);
  // the paper is a wash, smooth from cell to cell; only the ink keeps to the grid
  // and a cloud is cut out of it along its own density, so its silhouette is smooth
  vec2 wu = cf / vec2(textureSize(u_tex2, 0));
  vec4 pa = texture(u_tex2, wu), cl = texture(u_tex3, wu);
  float fw = max(fwidth(pa.a) * 1.6, 0.06);
  vec3 p = mix(pa.rgb, cl.rgb, smoothstep(0.3 - fw, 0.3 + fw, pa.a) * cl.a);
  vec2 uv = vec2(cu.x, 1.0 - cu.y);
  // rules (- = _ ~) are cut a little wider, so a run of them reads as one line
  float wide = g.x == ${g('-')} ? 0.4 : g.x == ${g('=')} ? 0.46 : g.x == ${g('_')} ? 0.62 : g.x == ${g('~')} ? 0.6 : 1.0;
  uv.x = 0.5 + (uv.x - 0.5) * wide;
  float tpp = 96.0 / u_cs.y;
  float lod = max(log2(tpp) - 0.35, 0.0);
  float a = 0.0;
  if (g.x > 0.5) {
    float d = textureLod(u_atlas, vec3(uv, g.x), lod).r;
    if (g.z > 0.004) d = mix(d, textureLod(u_atlas, vec3(uv, g.y), lod).r, g.z);
    float aa = clamp(tpp / 32.0 * 1.15, 0.02, 0.5);
    a = smoothstep(0.5 - aa, 0.5 + aa, d + g.w);
  }
  o = vec4(mix(p, c.rgb, a), 1.0);
}`;

export class Sky {
  constructor(gl) {
    this.gl = gl;
    this.cellProg = new Program(gl, 'skyCells', FS_TRI, CELL_FS);
    this.resolveProg = new Program(gl, 'skyResolve', FS_TRI, RESOLVE_FS);
    this.fb = null;
    this.starRot = new Float32Array(9);
    this.under = 0.4; // how bright the paper of the sky is under its ruling
  }

  resize(w, h, cellW) {
    const gl = this.gl;
    this.cs = [cellW, cellW * 1.5];
    const cw = Math.ceil(w / this.cs[0]) + 1, ch = Math.ceil(h / this.cs[1]) + 1;
    if (this.fb) {
      gl.deleteFramebuffer(this.fb);
      gl.deleteTexture(this.t0);
      gl.deleteTexture(this.t1);
      gl.deleteTexture(this.t2);
      gl.deleteTexture(this.t3);
    }
    const mk = () => texture(gl, { w: cw, h: ch, internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, filter: gl.NEAREST });
    this.t0 = mk();
    this.t1 = mk();
    const lin = () => texture(gl, { w: cw, h: ch, internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, filter: gl.LINEAR });
    this.t2 = lin();
    this.t3 = lin();
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.t0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.t1, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.t2, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3, gl.TEXTURE_2D, this.t3, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.cw = cw;
    this.ch = ch;
  }

  // Pass 1: decide every cell. Call before binding the scene target.
  update(env, time) {
    const gl = this.gl;
    // the celestial sphere turns slowly about a tilted pole
    const a = time * 0.004 + env.sun[0] * 0.5, c = Math.cos(a), s = Math.sin(a);
    const t = 0.6, ct = Math.cos(t), st = Math.sin(t);
    this.starRot.set([c, s * ct, s * st, -s, c * ct, c * st, 0, -st, ct]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.cw, this.ch);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const p = this.cellProg.use();
    p.f2('u_cs', this.cs[0], this.cs[1]);
    p.f3('u_sunDiscCol', ...env.sunDisc).f3('u_glowCol', ...env.glow);
    p.f3('u_moonCol', 0.95, 0.97, 1.0);
    p.f3('u_cloudLit', ...env.cloudLit).f3('u_cloudDark', ...env.cloudDark);
    p.f1('u_sunRad', env.sunRad).f1('u_moonRad', 0.052).f1('u_skyUnder', this.under);
    // weather the sky draws for itself: rain curtains, driven dust, low mist, storm light
    const mist = Math.max(0, Math.min(1, (env.fogDensity - 0.0003) / 0.0005)) * (1 - env.dust) * (1 - env.rain);
    p.f4('u_wx', env.rain || 0, env.dust || 0, mist, env.lightning || 0);
    gl.uniformMatrix3fv(p.u('u_starRot'), false, this.starRot);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Pass 2: stamp the glyphs onto the current target.
  draw() {
    const gl = this.gl;
    bindTex(gl, UNIT.u_tex0, this.t0);
    bindTex(gl, UNIT.u_tex1, this.t1);
    bindTex(gl, UNIT.u_tex2, this.t2);
    bindTex(gl, UNIT.u_tex3, this.t3);
    this.resolveProg.use().f2('u_cs', this.cs[0], this.cs[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
