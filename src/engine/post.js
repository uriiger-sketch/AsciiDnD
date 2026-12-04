// HDR post chain: bloom (so fire, sun and lightning actually glow through the type),
// light shafts from the sun, heat shimmer, filmic tone mapping, grade, vignette, grain.

import { Program, target, freeTarget, hdrFormat, bindTex, UNIT, FS_TRI } from './gl.js';
import { HEADER } from './glsl.js';

const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex0;
uniform vec2 u_texel;
uniform float u_first;
in vec2 v_uv; out vec4 o;
void main(){
  vec3 a = texture(u_tex0, v_uv + u_texel * vec2(-1.0, -1.0)).rgb;
  vec3 b = texture(u_tex0, v_uv + u_texel * vec2( 1.0, -1.0)).rgb;
  vec3 c = texture(u_tex0, v_uv + u_texel * vec2(-1.0,  1.0)).rgb;
  vec3 d = texture(u_tex0, v_uv + u_texel * vec2( 1.0,  1.0)).rgb;
  if (u_first > 0.5) {
    // soft threshold + luminance-weighted average: bright ink blooms, single hot pixels don't sparkle
    vec4 w = 1.0 / (1.0 + vec4(dot(a, vec3(0.33)), dot(b, vec3(0.33)), dot(c, vec3(0.33)), dot(d, vec3(0.33))));
    vec3 m = (a * w.x + b * w.y + c * w.z + d * w.w) / (w.x + w.y + w.z + w.w);
    float l = max(m.r, max(m.g, m.b));
    o = vec4(m * smoothstep(0.35, 1.3, l), 1.0);
  } else {
    o = vec4((a + b + c + d) * 0.25, 1.0);
  }
}`;

const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex0;
uniform vec2 u_texel;
in vec2 v_uv; out vec4 o;
void main(){
  vec3 s = texture(u_tex0, v_uv).rgb * 4.0;
  s += (texture(u_tex0, v_uv + u_texel * vec2(-1.0, 0.0)).rgb + texture(u_tex0, v_uv + u_texel * vec2(1.0, 0.0)).rgb
      + texture(u_tex0, v_uv + u_texel * vec2(0.0, -1.0)).rgb + texture(u_tex0, v_uv + u_texel * vec2(0.0, 1.0)).rgb) * 2.0;
  s += texture(u_tex0, v_uv + u_texel * vec2(-1.0, -1.0)).rgb + texture(u_tex0, v_uv + u_texel * vec2(1.0, -1.0)).rgb
     + texture(u_tex0, v_uv + u_texel * vec2(-1.0, 1.0)).rgb + texture(u_tex0, v_uv + u_texel * vec2(1.0, 1.0)).rgb;
  o = vec4(s / 16.0, 1.0);
}`;

// Light shafts: smear the bright sky toward the sun; whatever stands in front cuts dark fingers.
const RAYS_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex0, u_tex3;
uniform vec2 u_sunUV;
uniform float u_amount, u_srcGain;
in vec2 v_uv; out vec4 o;
void main(){
  vec2 d = (u_sunUV - v_uv);
  float dist = length(d);
  vec2 stepv = d / 32.0 * min(1.0, 0.75 / max(dist, 1e-3));
  vec3 acc = vec3(0.0);
  vec2 uv = v_uv;
  float w = 1.0, ws = 0.0;
  // interleaved gradient noise: an even jitter that a light blur hides completely
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  uv += stepv * jit;
  for (int i = 0; i < 32; i++) {
    float z = texture(u_tex3, uv).r;
    // the source is the blurred bright light (a bloom level), so single glyphs in the sky
    // do not each cast their own little spoke
    vec3 c = texture(u_tex0, uv).rgb * u_srcGain;
    float sky = step(0.999999, z);
    acc += c * sky * w * smoothstep(0.4, 2.5, max(c.r, max(c.g, c.b)));
    ws += w;
    w *= 0.97;
    uv += stepv;
  }
  o = vec4(acc / ws * u_amount, 1.0);
}`;

const COMPOSITE_FS = HEADER + `
uniform sampler2D u_tex0, u_tex1, u_tex2, u_tex3;
uniform vec4 u_grade;   // bloom, rays, saturation, contrast
uniform vec4 u_tint;    // rgb tint, vignette
uniform vec2 u_feel;    // hurt (red edges), dead-eye (sepia slow time)
uniform vec2 u_nearFar;
uniform vec4 u_cell;    // contour cell width, height in px; strength; unused
in vec2 v_uv; out vec4 o;
// 1 / distance: a straight line across the screen for any flat surface, so a kink in it is an edge
float invDepth(vec2 uv){
  float z = texture(u_tex3, uv).r;
  return (u_nearFar.y - z * (u_nearFar.y - u_nearFar.x)) / (u_nearFar.x * u_nearFar.y);
}
// Contour: where something stands in front of something much further away, its edge is drawn
// the way a hand would draw it in a terminal: | - / \ along the outline, one cell thick.
vec3 contour(){
  if (u_cell.z < 0.01) return vec3(0.0);
  vec2 cell = u_cell.xy, id = floor(gl_FragCoord.xy / cell), ctr = (id + 0.5) * cell * u_viewport.zw, st = cell * u_viewport.zw;
  float w0 = invDepth(ctr);
  if (w0 < 2.0 / u_nearFar.y) return vec3(0.0); // sky
  float wl = invDepth(ctr - vec2(st.x, 0.0)), wr = invDepth(ctr + vec2(st.x, 0.0));
  float wd = invDepth(ctr - vec2(0.0, st.y)), wu = invDepth(ctr + vec2(0.0, st.y));
  const float T = 0.07;
  // a neighbour is "behind" when it is further than this surface would be if it simply carried on
  float bl = step(T, (2.0 * w0 - wr - wl) / w0) * step(wl, wr), br = step(T, (2.0 * w0 - wl - wr) / w0) * step(wr, wl);
  float bd = step(T, (2.0 * w0 - wu - wd) / w0) * step(wd, wu), bu = step(T, (2.0 * w0 - wd - wu) / w0) * step(wu, wd);
  float side = max(bl, br), cap = max(bd, bu);
  if (side + cap < 0.5) return vec3(0.0);
  float g = ${'|'.charCodeAt(0) - 32}.0;
  if (side > 0.5 && cap > 0.5) g = (bl * bu + br * bd > 0.5) ? ${'/'.charCodeAt(0) - 32}.0 : ${'\\'.charCodeAt(0) - 32}.0;
  else if (cap > 0.5) g = bu > 0.5 ? ${'-'.charCodeAt(0) - 32}.0 : ${'_'.charCodeAt(0) - 32}.0;
  vec2 q = fract(gl_FragCoord.xy / cell);
  float d = textureLod(u_atlas, vec3(q.x, 1.0 - q.y, g), max(log2(96.0 / cell.y) - 0.35, 0.0)).r;
  float aa = clamp(96.0 / cell.y / 32.0 * 1.15, 0.02, 0.5);
  float al = smoothstep(0.5 - aa, 0.5 + aa, d + 0.03);
  // the line takes the colour of the thing it outlines, lifted so it always reads
  vec3 base = (texture(u_tex0, ctr).rgb + texture(u_tex0, ctr + st * vec2(0.3, 0.25)).rgb + texture(u_tex0, ctr - st * vec2(0.3, 0.25)).rgb
             + texture(u_tex0, ctr + st * vec2(-0.3, 0.25)).rgb + texture(u_tex0, ctr + st * vec2(0.3, -0.25)).rgb) * 0.2;
  float L = max(dot(base, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  vec3 col = mix(base / L, vec3(1.0), 0.3) * clamp(L * 2.8 + 0.1, 0.17, 1.25);
  return col * (al * u_cell.z);
}
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec2 uv = v_uv;
  float heat = u_misc.w;
  if (heat > 0.002) {
    float z = texture(u_tex3, uv).r;
    float lin = u_nearFar.x * u_nearFar.y / (u_nearFar.y - z * (u_nearFar.y - u_nearFar.x));
    float m = smoothstep(60.0, 700.0, lin) * (1.0 - 0.75 * step(0.999999, z));
    uv += vec2(sin(uv.y * 210.0 + TIME * 7.0 + sin(uv.x * 31.0 + TIME * 1.7) * 2.0),
               sin(uv.x * 160.0 + TIME * 5.3) * 0.35) * (heat * m * 0.0016);
  }
  vec2 dc = uv - 0.5;
  float r2 = dot(dc, dc);
  vec3 c = texture(u_tex0, uv).rgb;
  c.r = texture(u_tex0, uv + dc * r2 * 0.003).r;
  c.b = texture(u_tex0, uv - dc * r2 * 0.003).b;
  c = max(c, contour());
  vec2 rt = 1.0 / vec2(textureSize(u_tex2, 0));
  vec3 shafts = (texture(u_tex2, uv).rgb * 2.0 + texture(u_tex2, uv + rt * vec2(0.9, 0.5)).rgb + texture(u_tex2, uv - rt * vec2(0.9, 0.5)).rgb
               + texture(u_tex2, uv + rt * vec2(-0.5, 0.9)).rgb + texture(u_tex2, uv - rt * vec2(-0.5, 0.9)).rgb) / 6.0;
  c += texture(u_tex1, uv).rgb * u_grade.x + shafts * u_grade.y;
  c = aces(c * 1.05);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // night: what the moon lights goes blue and quiet; firelight keeps its colour
  c = mix(c, vec3(l) * vec3(0.5, 0.74, 1.3), NIGHT * 0.8 * (1.0 - smoothstep(0.1, 0.42, l + max(c.r - c.b, 0.0) * 1.2)));
  // split tone: the dark end leans cool, the bright end warm, so shadow is never just black
  c *= mix(vec3(0.84, 0.95, 1.2), vec3(1.05, 1.0, 0.93), smoothstep(0.02, 0.5, l));
  c += vec3(0.006, 0.008, 0.018) * (1.0 - smoothstep(0.0, 0.25, l));
  c = mix(vec3(l), c, u_grade.z);
  c = (c - 0.5) * u_grade.w + 0.5;
  c *= u_tint.rgb;
  c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.12, 0.96, 0.74), u_feel.y);
  c *= 1.0 - smoothstep(0.12, 0.85, r2) * (u_tint.a + u_feel.y * 0.25);
  c += vec3(0.62, 0.03, 0.0) * (u_feel.x * smoothstep(0.06, 0.55, r2));
  float n = fract(sin(dot(gl_FragCoord.xy + fract(TIME) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * 0.022;
  o = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0);
}`;

export class Post {
  constructor(gl) {
    this.gl = gl;
    this.down = new Program(gl, 'bloomDown', FS_TRI, DOWN_FS);
    this.up = new Program(gl, 'bloomUp', FS_TRI, UP_FS);
    this.rays = new Program(gl, 'rays', FS_TRI, RAYS_FS);
    this.comp = new Program(gl, 'composite', FS_TRI, COMPOSITE_FS);
    this.mips = [];
    this.scene = null;
    this.bloom = 0.55;
    this.raysAmount = 0.6;
    this.saturation = 1.08;
    this.contrast = 1.06;
    this.vignette = 0.62;
    this.hurt = 0;
    this.deadEye = 0;
    this.tint = [1, 1, 1];
    this.enableBloom = true;
    this.enableRays = true;
    this.contour = 1; // strength of the drawn outline, 0 = off
    this.cell = 12; // its glyph height in device pixels
  }

  resize(w, h) {
    const gl = this.gl;
    freeTarget(gl, this.scene);
    this.mips.forEach((m) => freeTarget(gl, m));
    freeTarget(gl, this.rayT);
    const f = hdrFormat(gl);
    this.scene = target(gl, w, h, { ...f, depthTexture: true });
    this.mips = [];
    let mw = w >> 1, mh = h >> 1;
    for (let i = 0; i < 6 && mw > 8 && mh > 8; i++) {
      this.mips.push(target(gl, mw, mh, f));
      mw >>= 1;
      mh >>= 1;
    }
    this.rayT = target(gl, Math.max(w >> 2, 8), Math.max(h >> 2, 8), f);
    this.w = w;
    this.h = h;
  }

  begin() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fb);
    gl.viewport(0, 0, this.w, this.h);
  }

  // sunUV: sun position on screen (0..1) or null when it is behind the camera / below ground
  end(sunUV, sunStrength, near, far) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    const mips = this.mips;
    let useBloom = this.enableBloom && mips.length > 1;
    if (useBloom) {
      this.down.use();
      let src = this.scene;
      for (let i = 0; i < mips.length; i++) {
        const dst = mips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
        gl.viewport(0, 0, dst.w, dst.h);
        bindTex(gl, UNIT.u_tex0, src.color);
        this.down.f2('u_texel', 0.5 / src.w, 0.5 / src.h).f1('u_first', i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = dst;
      }
      this.up.use();
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = mips.length - 1; i > 0; i--) {
        const dst = mips[i - 1], s = mips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
        gl.viewport(0, 0, dst.w, dst.h);
        bindTex(gl, UNIT.u_tex0, s.color);
        this.up.f2('u_texel', 1 / s.w, 1 / s.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
    }
    const useRays = this.enableRays && sunUV && sunStrength > 0.01;
    if (useRays) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rayT.fb);
      gl.viewport(0, 0, this.rayT.w, this.rayT.h);
      // the light the shafts carry: a blurred bloom level if there is one, else the scene itself
      const src = useBloom && mips.length > 2 ? mips[1] : this.scene;
      bindTex(gl, UNIT.u_tex0, src.color);
      bindTex(gl, UNIT.u_tex3, this.scene.depth);
      this.rays.use().f2('u_sunUV', sunUV[0], sunUV[1]).f1('u_amount', sunStrength).f1('u_srcGain', src === this.scene ? 1 : 0.6);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    bindTex(gl, UNIT.u_tex0, this.scene.color);
    bindTex(gl, UNIT.u_tex1, mips[0].color);
    bindTex(gl, UNIT.u_tex2, this.rayT.color);
    bindTex(gl, UNIT.u_tex3, this.scene.depth);
    const n = mips.length;
    this.comp.use()
      .f4('u_grade', useBloom ? this.bloom / Math.max(n - 1, 1) * 1.6 : 0, useRays ? this.raysAmount : 0, this.saturation, this.contrast)
      .f4('u_tint', this.tint[0], this.tint[1], this.tint[2], this.vignette)
      .f2('u_feel', this.hurt, this.deadEye)
      .f2('u_nearFar', near, far)
      .f4('u_cell', Math.max(4, Math.round(this.cell * 0.667)), Math.max(6, Math.round(this.cell)), this.contour, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
  }
}
