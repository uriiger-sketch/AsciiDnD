// The game core: you (on foot or mounted), your guns, the camera, the people you can talk to,
// and the glue between the fight simulation, the story and the screen.

import { Template } from '../engine/batch.js';
import { KIND, TRAIL } from '../engine/particles.js';
import { m4, clamp, lerp, TAU } from '../engine/math.js';
import { person, posePerson, Rig } from '../world/people.js';
import { fallModel } from '../world/motion.js';
import { horseAndRider, poseHorse, HorseRig } from '../world/actors.js';
import { coyote, LOOKS } from '../world/creatures.js';
import { barrel, gatling } from '../world/props.js';
import { Combat, ENEMY, TUNE } from './combat.js';
import { UI } from './ui.js';
import { Inspector } from './inspect.js';

const SAVE_KEY = 'sundown.leftfordead.v1';
const DIFF_KEY = 'sundown.difficulty';
const RIDE_FROM = 70; // a trip longer than this, and [ GO ] whistles for Dot
const NOBODY = {};
const FOV0 = (38 * Math.PI) / 180; // the camera's field of view, at rest
const EMBER = [1.0, 0.55, 0.18], CREAM = [0.94, 0.88, 0.74], GOLD = [1, 0.85, 0.3], GREEN = [0.6, 1, 0.6], RED = [1, 0.3, 0.2];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const _r = m4.create();

export const GUNS = {
  fists: { name: 'FISTS', melee: 1, dmg: 1, cd: 0.45 },
  knife: { name: 'KNIFE', melee: 1, dmg: 3, cd: 0.48 },
  rusty: { name: 'RUSTY .45', mag: 5, dmg: 3, cd: 0.42, spread: 0.06, range: 60, reload: 1.9, ammo: 'b', jam: 0.06, snd: 'shot' },
  colt: { name: 'PEACEMAKER', mag: 6, dmg: 3, cd: 0.3, spread: 0.036, range: 75, reload: 1.45, ammo: 'b', snd: 'shot' },
  shotgun: { name: 'COACH GUN', mag: 2, dmg: 2, pellets: 7, cd: 0.45, spread: 0.11, range: 28, reload: 1.8, ammo: 's', snd: 'boom2' },
  rifle: { name: 'WINCHESTER', mag: 8, dmg: 6, cd: 0.75, spread: 0.009, range: 170, reload: 2.2, ammo: 'b', snd: 'rifle' },
};
export const DEEDS = [
  { id: 'quick', name: 'QUICK HANDS', need: 10, count: 'reloads', what: 'reload in a fight', gives: 'Reloading is a third faster.' },
  { id: 'close', name: 'CLOSE WORK', need: 5, count: 'knifeKills', what: 'kill with the knife', gives: 'Knife does +2.' },
  { id: 'eye', name: 'DEAD EYE', need: 6, count: 'longKills', what: 'kill from 25 yards or more', gives: 'Your shots fly truer.' },
  { id: 'last', name: 'LAST ROUND', need: 4, count: 'lastKills', what: 'kill with your final round', gives: 'The last round in the gun hits twice as hard.' },
  { id: 'feet', name: 'LIGHT FEET', need: 10, count: 'dodges', what: 'dodge a marked attack or a bullet', gives: 'ROLL comes back twice as fast.' },
  { id: 'hard', name: 'HARD TO KILL', need: 3, count: 'closeCalls', what: 'win a fight at a quarter health', gives: 'Once a fight, a killing blow leaves you at 1.' },
  { id: 'powder', name: 'POWDER MONKEY', need: 4, count: 'blastKills', what: 'kill with an explosion', gives: 'Your blasts do +2.' },
  { id: 'horse', name: 'HORSEMAN', need: 5, count: 'rideKills', what: 'kill from the saddle', gives: 'No penalty for shooting mounted.' },
];

export function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }

export class Game {
  constructor(ctx) {
    Object.assign(this, ctx); // engine, land, world, entities, particles, weather, text, sfx, signs
    // difficulty lives outside the save, so trying again from a checkpoint never undoes a change
    try { this.difficulty = TUNE[localStorage.getItem(DIFF_KEY)] ? localStorage.getItem(DIFF_KEY) : 'normal'; } catch (e) { this.difficulty = 'normal'; }
    const gl = this.engine.gl, T = (this.T = {});
    for (const k of ['you0', 'you', 'thug', 'gunman', 'rifle', 'dyn', 'crowe']) T[k] = new Template(gl, person({ ...LOOKS[k], seed: 5 + k.length }), 20 + k.length);
    T.coyote = new Template(gl, coyote(), 31);
    T.rider = new Template(gl, horseAndRider(0x2a2224, [0x1c1816, 0x8a3428, 0x1c1816], { shirt: 0x4a3a2e, bandana: 0xb02c22, hatCol: 0x1c1816 }), 32);
    T.ride = new Template(gl, horseAndRider(0x9a8f80, null, { shirt: 0xe6dcc2, bandana: 0xc8362c, hatCol: 0x6a5238 }), 33);
    T.dot = new Template(gl, horseAndRider(0x9a8f80, null, { rider: false }), 34);
    T.keg = new Template(gl, barrel(), 35);
    this.combat = new Combat(this, T);
    this.ui = new UI(this);
    this.things = []; this.npcs = {};
    this.floaters = []; this.barks = []; this.lights = [];
    this.active = false; this.busy = false; this.focus = null;
    this.cam = { yaw: Math.PI / 2, pitch: 0.26, dist: 12 };
    this.in = { mx: 0, my: 0, fire: false };
    this.timeScale = 1; this.slowT = 0; this.shakeN = 0;
    this.calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; // asked for less motion: no hold on a kill, no widening view
    this.p = { x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, phase: 0, gait: 0 };
    this.ent = this.entities.add({ template: T.you0, fill: 0.36, rim: 1.4, minPx: 8, hidden: true });
    this.rideEnt = this.entities.add({ template: T.ride, fill: 0.3, rim: 1.2, minPx: 8, hidden: true });
    this.dot = { x: 0, z: 0, yaw: 0, phase: 0, speed: 0, ent: this.entities.add({ template: T.dot, fill: 0.24, rim: 1, hidden: true }) };
    this.disturber = { x: 0, z: 0, radius: 1.6, strength: 1.1 };
    this.engine.disturbers.push(this.disturber);
    // the grass parts for whoever is nearest you, too
    this.wakes = Array.from({ length: 9 }, () => ({ x: 1e6, z: 1e6, radius: 1.4, strength: 1 }));
    this.engine.disturbers.push(...this.wakes);
    this.birds = Array.from({ length: 11 }, (_, i) => ({ a: i * 0.7, r: 26 + (i % 4) * 9, h: 24 + (i % 5) * 6, s: 0.25 + (i % 3) * 0.06, f: i < 6 ? 0 : 1 }));
  }

  // Figures for the later chapters are cast when first wanted, so the first boot stays quick.
  bake(k) {
    const T = this.T, gl = this.engine.gl;
    if (T[k]) return T[k];
    if (k === 'gatling') return (T[k] = new Template(gl, gatling(), 36));
    if (!LOOKS[k]) throw new Error('no such figure: ' + k);
    return (T[k] = new Template(gl, person({ ...LOOKS[k], seed: 5 + k.length }), 60 + Object.keys(T).length));
  }
  cast(keys) { for (const k of keys) this.bake(k); }
  // said once: the first time something new happens to you
  hint(key, html) {
    const f = this.S.flags;
    if (f['h_' + key]) return;
    f['h_' + key] = 1;
    this.toast(html);
  }

  // ------------------------------------------------------------------ people and places you can use
  addNpc(o) {
    const n = Object.assign({ yaw: 0, phase: 0, gait: 0, r: 3.2, seed: this.things.length, npc: true }, o);
    n.ent = this.entities.add({ template: new Template(this.engine.gl, person({ ...o.look, seed: 30 + this.things.length }), 40 + this.things.length), fill: 0.22, rim: 0.9, minPx: 7, hidden: true });
    n.home = [n.x, n.z, n.yaw];
    this.npcs[n.id] = n;
    this.things.push(n);
    return n;
  }
  addThing(o) { const t = Object.assign({ r: 3 }, o); this.things.push(t); return t; }

  // ------------------------------------------------------------------ beginning, saving, dying
  fresh() {
    return { stage: 0, flags: {}, hour: 6.1, perks: {}, deeds: {}, stats: { kills: 0, shots: 0, hits: 0, deaths: 0 },
      hp: 10, max: 12, weapon: 'fists', knife: 0, guns: [], loaded: {}, ammo: { b: 0, s: 0 }, items: { bandage: 0, dynamite: 0 }, money: 0, armor: 0, horse: 0, pos: null, yaw: 0, dot: null };
  }
  begin(chapter, isNew) {
    this.chapter = chapter;
    let S = null;
    if (!isNew) { try { S = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { S = null; } }
    this.cp = S ? JSON.stringify(S) : null;
    this.load(S || this.fresh(), !S);
    this.active = true;
    this.ui.show(true);
  }
  load(S, isNew) {
    this.S = S;
    const p = this.p;
    Object.assign(p, { hp: S.hp, max: S.max, dead: false, mounted: false, rollT: 0, rollCd: 0, inv: 0, fireCd: 0, reloadT: 0, healT: 0, slashT: 0, recoil: 0, flinch: 0, vx: 0, vz: 0 });
    this.combat.clear();
    this.fight = {}; this.lock = null; this.lockT = 0; this.target = null; this.boss = null; this.hurtBy = null;
    this.in.mx = 0; this.in.my = 0; this.in.fire = false; this.fireBuf = 0; this.rollBuf = 0; this.fireOnce = false; this.walk = null;
    this.floaters = []; this.barks = [];
    this.chapter.enter(isNew);
    if (S.pos) { p.x = S.pos[0]; p.z = S.pos[1]; p.yaw = S.yaw; }
    p.y = this.land.heightAt(p.x, p.z);
    if (S.dot) { this.dot.x = S.dot[0]; this.dot.z = S.dot[1]; }
    this.ent.template = S.guns.length ? this.T.you : this.T.you0;
    this.ent.hidden = false; this.rideEnt.hidden = true; this.dot.ent.hidden = false;
    const t = this.engine.cam.target;
    t[0] = p.x; t[1] = p.y + 1.6; t[2] = p.z;
    this.engine.atmo.dayLength = 0;
    this.engine.post.hurt = 0; this.engine.post.deadEye = 0;
    this.timeScale = 1; this.slowT = 0;
    if (isNew) this.checkpoint();
  }
  stop() {
    this.active = false;
    this.engine.cam.fov = FOV0; this.fovK = 0;
    this.ui.show(false);
    this.combat.clear();
    this.ent.hidden = true; this.rideEnt.hidden = true; this.dot.ent.hidden = true;
    for (const id in this.npcs) this.npcs[id].ent.hidden = true;
    this.engine.post.hurt = 0; this.engine.post.deadEye = 0;
    this.engine.cam.jit = null;
    this.engine.focus = null;
    this.timeScale = 1;
    for (const l of this.lights) { const i = this.engine.lights.indexOf(l); if (i >= 0) this.engine.lights.splice(i, 1); }
    this.lights = [];
  }
  setDifficulty(k) {
    if (!TUNE[k]) return;
    this.difficulty = k;
    try { localStorage.setItem(DIFF_KEY, k); } catch (e) { /* storage unavailable */ }
  }
  checkpoint() {
    this.cpDeaths = 0; // deaths since this checkpoint, for the offer of an easier try
    const S = this.S, p = this.p;
    S.hp = p.hp; S.pos = [p.x, p.z]; S.yaw = p.yaw; S.dot = [this.dot.x, this.dot.z];
    this.cp = JSON.stringify(S);
    try { localStorage.setItem(SAVE_KEY, this.cp); } catch (e) { /* storage unavailable: play on */ }
  }
  clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* nothing to clear */ } }
  retry() {
    const S = JSON.parse(this.cp), deaths = this.S.stats.deaths;
    S.stats.deaths = deaths;
    S.hp = this.difficulty === 'hard' ? Math.max(S.hp, Math.ceil(S.max * 0.75)) : S.max; // another try starts whole, except on the hard setting
    if (S.guns.length && S.ammo.b < 24) S.ammo.b = 24; // nobody should replay a fight empty-handed
    this.load(S, false);
  }
  stage(n, note) {
    this.S.stage = n;
    if (note) this.toast(note);
    this.sfx('quest');
    this.chapter.onStage(n);
    this.checkpoint();
  }

  // ------------------------------------------------------------------ talking
  async run(fn) {
    if (this.busy) return;
    this.busy = true;
    this.in.fire = false;
    try { await fn(); } catch (e) { console.error(e); window.__error = String((e && e.stack) || e); }
    this.ui.closeDialogue();
    for (const id in this.npcs) this.npcs[id].speaking = 0;
    this.focus = null;
    this.busy = false;
  }
  async say(who, text) {
    const n = typeof who === 'string' ? this.npcs[who] : who;
    for (const id in this.npcs) this.npcs[id].speaking = 0;
    if (n && n.ent) { n.speaking = 1; this.frame(n); }
    await this.ui.say(n ? n.name : who || '', text);
  }
  async choose(who, text, options) {
    const n = typeof who === 'string' ? this.npcs[who] : who;
    const i = await this.ui.choose(n ? n.name : who || '', text, options);
    return options[i].key ?? options[i].label;
  }
  frame(n) {
    const p = this.p, mx = (p.x + n.x) / 2, mz = (p.z + n.z) / 2, y = this.land.heightAt(mx, mz) + 1.35;
    const side = Math.atan2(n.x - p.x, n.z - p.z) + Math.PI / 2;
    const clear = (yw) => { let c = 0; for (let t = 1.5; t <= 8.5; t += 0.7) { if (this.blocked(mx + Math.sin(yw) * t, y + 0.2 * t, mz + Math.cos(yw) * t, true)) break; c++; } return c; };
    const a = clear(side), b = clear(side + Math.PI);
    const yaw = a !== b ? (a > b ? side : side + Math.PI) : Math.abs(angDiff(side, this.engine.cam.yaw)) < Math.PI / 2 ? side : side + Math.PI;
    this.focus = { x: mx, y, z: mz, dist: 8.5, pitch: 0.2, yaw };
  }
  toast(t) { this.ui.toast(t); }
  float(x, y, z, text, col = CREAM) { this.floaters.push({ text, x, y, z, t: 0, life: 0.9, col }); }
  bark(from, text, col = CREAM, size = 0.75, life = 2.2) { this.barks.push({ text, x: from.x, y: (from.y ?? this.land.heightAt(from.x, from.z)) + 2.6, z: from.z, t: 0, life, size, col }); }
  async lapse(toHour, seconds) {
    const from = this.S.hour;
    if (this.ui.auto) { this.S.hour = toHour; return; }
    const t0 = performance.now(), span = ((toHour - from + 24) % 24) || 24;
    await new Promise((res) => {
      const tick = () => {
        const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
        this.S.hour = (from + span * k * k * (3 - 2 * k)) % 24;
        if (k < 1) requestAnimationFrame(tick); else res();
      };
      tick();
    });
  }
  async pause(ms) { if (!this.ui.auto) await wait(ms); }

  // ------------------------------------------------------------------ feel
  flash(x, y, z, radius, color, ttl) {
    const l = { pos: [x, y, z], radius, color, intensity: 1, ttl, life: ttl };
    this.lights.push(l);
    this.engine.lights.push(l);
  }
  shake(n) { this.shakeN = Math.min(1.6, Math.max(this.shakeN, n)); }
  slowmo(sec, scale = 0.28) { this.slowT = sec; this.slowScale = scale; }
  // A blow that tells: the world holds still for a few frames, then goes on.
  hitStop(sec = 0.055) { if (this.slowT <= 0 && !this.calm) this.stopT = Math.max(this.stopT || 0, sec); }

  // ------------------------------------------------------------------ your body
  give(k, n = 1) {
    const S = this.S, fresh = k === 'knife' ? !S.knife : !!GUNS[k] && !GUNS[k].melee && !S.guns.includes(k);
    if (k === 'money') S.money += n;
    else if (k === 'b' || k === 's') S.ammo[k] += n;
    else if (k === 'knife') { S.knife = 1; if (S.weapon === 'fists') S.weapon = 'knife'; }
    else if (GUNS[k]) {
      if (k === 'colt') { S.guns = S.guns.filter((g) => g !== 'rusty'); delete S.loaded.rusty; }
      if (!S.guns.includes(k)) S.guns.push(k);
      S.loaded[k] = GUNS[k].mag; S.weapon = k;
      this.ent.template = this.T.you;
    } else S.items[k] = (S.items[k] || 0) + n;
    if (fresh) this.inspect(k);
  }
  // A weapon put in your hands gets its moment: it turns on black in the armoury view
  // (src/game/inspect.js). Never in a fight, never for the test players (ui.auto), and not while
  // a tool steps the frames by hand (window.__pause: there would be nothing to watch). The ledger
  // opens it on purpose: o.ledger.
  inspect(k, o = {}) {
    if (!this.active || this.p.dead) return null;
    if (!o.ledger && (this.ui.auto || window.__pause || this.combat.hot)) return null;
    this.inspector = this.inspector || new Inspector(this);
    return this.inspector.show(k, o);
  }
  collect(k, n) {
    this.give(k, n);
    this.sfx('pick');
    const p = this.p;
    this.float(p.x, p.y + 2.3, p.z, k === 'money' ? '+$' + n : k === 'b' ? '+' + n + ' rounds' : k === 's' ? '+' + n + ' shells' : '+' + k, k === 'money' ? GOLD : CREAM);
  }
  hitPlayer(dmg, src, cause, noDodge = false) {
    const p = this.p, S = this.S;
    if (p.dead || !this.active || this.busy) return false;
    if (p.inv > 0 && !noDodge) return false;
    if (p.inv > 0 && p.hurtT > 0) return false;
    if (src || cause) dmg = Math.max(1, Math.round(dmg * TUNE[this.difficulty].dmg));
    if (S.armor) dmg = Math.max(1, dmg - S.armor); // a hide vest takes 1 off every wound, a plated one 2
    p.hp -= dmg; p.flinch = 1; p.hurtT = 0.45; p.inv = Math.max(p.inv, 0.4); p.healT = 0;
    this.hurtBy = src && src.x !== undefined ? { x: src.x, z: src.z, t: performance.now() } : null; // the screen's edge shows where from
    {
      // the blow rocks you the way it was going, and if it is the last one, that is the way you fall
      const hx = src && src.x !== undefined ? p.x - src.x : -Math.cos(p.yaw), hz = src && src.x !== undefined ? p.z - src.z : Math.sin(p.yaw), hl = Math.hypot(hx, hz) || 1;
      p.fall = [hx / hl, hz / hl];
      if (this.rig && !p.mounted) this.rig.kick(hx, hz, 0.7 + Math.min(0.6, dmg * 0.12));
    }
    this.ui.rumble(0.35 + dmg * 0.1, 140 + dmg * 30);
    this.engine.post.hurt = 1;
    this.shake(0.5 + dmg * 0.08);
    this.sfx('hurt');
    this.float(p.x, p.y + 2.4, p.z, '-' + dmg, RED);
    for (let i = 0; i < 6; i++) this.particles.emit(KIND.blood, p.x, p.y + 1.2, p.z, (Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.6, 1);
    if (p.hp <= 0) {
      if (S.perks.hard && !this.fight.hard) { this.fight.hard = 1; p.hp = 1; this.toast('That should have killed you. <b>HARD TO KILL</b>.'); return true; }
      p.hp = 0; p.dead = true; p.deadT = 0;
      S.stats.deaths++;
      this.deathBy = cause || (src ? src.k.name : 'the desert');
      if (p.mounted) this.dismount(true);
      this.slowmo(1.6, 0.2);
    } else if (S.perks.wind && p.hp <= 3 && !this.fight.wind) { this.fight.wind = 1; p.hp += 4; this.toast('<b>SECOND WIND</b> +4'); }
    return true;
  }
  dodged(how) {
    const S = this.S, p = this.p;
    if (p.dead || (how === 'roll' && !(p.rollT > 0))) return; // standing in the afterglow of a wound is not a dodge
    S.deeds.dodges = (S.deeds.dodges || 0) + 1;
    this.float(p.x, p.y + 2.5, p.z, 'dodged', GREEN);
  }
  onKill(a, info) {
    const S = this.S, d = S.deeds, inc = (k) => (d[k] = (d[k] || 0) + 1);
    if (a.team === 0) { this.toast(`${a.name || 'A deputy'} is down.`); return; }
    if (info.by === 'p') {
      S.stats.kills++;
      this.fight.kills = (this.fight.kills || 0) + 1;
      if (info.how === 'knife') inc('knifeKills');
      if (info.how === 'gun' && info.d >= 23) inc('longKills');
      if (info.how === 'gun' && info.last) inc('lastKills');
      if (info.how === 'blast') inc('blastKills');
      if (this.p.mounted) inc('rideKills');
    }
    if (a.k.boss) this.slowmo(2.4, 0.16);
    else if (this.combat.alive() === 0) this.slowmo(0.9, 0.3);
    else if (!this.auto && info.by === 'p') this.hitStop(info.how === 'knife' ? 0.08 : 0.05); // (the test gunfighter keeps its own clock)
    for (const dd of DEEDS) {
      if (!S.perks[dd.id] && (d[dd.count] || 0) >= dd.need) { S.perks[dd.id] = 1; this.toast(`A name for you: <b>${dd.name}</b>. ${dd.gives}`); this.sfx('deed'); }
    }
    this.chapter.onKill && this.chapter.onKill(a);
  }
  bossPhase(a) { this.chapter.bossPhase && this.chapter.bossPhase(a); }
  // you walked onto a set charge: the fuse comes out, and the stick is yours
  pullFuse(c) {
    const p = this.p;
    this.S.items.dynamite = (this.S.items.dynamite || 0) + 1;
    this.fight.pulled = (this.fight.pulled || 0) + 1;
    this.float(p.x, p.y + 2.5, p.z, 'fuse pulled  +1 stick', GREEN);
    this.sfx('pick');
    this.ui.rumble(0.3, 80);
  }

  roll() {
    const p = this.p;
    if (p.dead || this.busy || p.mounted || p.healT > 0) return;
    if (p.rollT > 0 || p.rollCd > 0) { this.rollBuf = 0.22; return; }
    let [dx, dz] = this.moveDir();
    if (!dx && !dz) { dx = -Math.cos(p.yaw); dz = Math.sin(p.yaw); }
    p.rollDir = [dx, dz]; p.rollT = 0.44; p.inv = 0.36; p.rollCd = this.S.perks.feet ? 0.5 : 0.95;
    this.sfx('swish');
    // the roll draws itself on the air behind you, and on the ground
    const T = this.particles.trails;
    if (p.rollTr) p.rollTr.forEach((r) => T.end(r));
    p.rollTr = [T.start(TRAIL.blur), T.start(TRAIL.dust, { scale: 0.8 })];
    T.push(p.rollTr[0], p.x, p.y + 0.62, p.z); T.push(p.rollTr[1], p.x, p.y + 0.12, p.z);
    for (let i = 0; i < 8; i++) this.particles.emit(KIND.dust, p.x, p.y + 0.2, p.z, (Math.random() - 0.5) * 3, 0.5 + Math.random(), (Math.random() - 0.5) * 3, 0.8, 0.9);
  }
  reload() {
    const p = this.p, S = this.S, w = GUNS[S.weapon];
    if (p.dead || this.busy || !w || w.melee || p.reloadT > 0) return;
    if ((S.loaded[S.weapon] || 0) >= w.mag) return;
    if (!(S.ammo[w.ammo] > 0)) { this.float(p.x, p.y + 2.3, p.z, w.ammo === 's' ? 'no shells' : 'no rounds', RED); this.sfx('click'); return; }
    p.reloadT = w.reload * (S.perks.quick ? 0.67 : 1);
    p.reloadAll = p.reloadT;
    this.sfx('load');
    // the empties come out first: one for every round you fired
    this.brass(Math.min(6, w.mag - (S.loaded[S.weapon] || 0)), 0.25);
    if (this.combat.hot) S.deeds.reloads = (S.deeds.reloads || 0) + 1;
  }
  // spent brass, from the hand: n of them, thrown out to the side (k: how hard)
  brass(n, k) {
    const p = this.p, c = Math.cos(p.yaw), s = Math.sin(p.yaw), y = p.y + (p.mounted ? 2.2 : 1.25);
    for (let i = 0; i < n; i++) {
      const out = (0.6 + Math.random() * 1.4) * (0.4 + k), back = (Math.random() - 0.6) * 1.2;
      this.particles.emit(KIND.brass, p.x + c * 0.45 - s * 0.2, y, p.z - s * 0.45 - c * 0.2, -s * out + c * back, 0.6 + Math.random() * 1.6 + k * 1.6, -c * out - s * back, 1.3 + Math.random() * 0.8, 0.9);
    }
  }
  swap(dir = 1) {
    const S = this.S, all = [S.knife ? 'knife' : 'fists', ...S.guns];
    if (this.p.dead || this.busy) return;
    S.weapon = all[(all.indexOf(S.weapon) + dir + all.length) % all.length];
    this.p.reloadT = 0;
    this.sfx('cock');
  }
  heal() {
    const p = this.p, S = this.S;
    if (p.dead || this.busy || p.healT > 0 || !(S.items.bandage > 0) || p.hp >= p.max) return;
    S.items.bandage--; p.healT = 0.9;
    this.sfx('use');
  }
  throwDyn() {
    const p = this.p, S = this.S;
    if (p.dead || this.busy || !(S.items.dynamite > 0)) return;
    S.items.dynamite--;
    const t = this.target, d = 13;
    const tx = t ? t.x + (t.vx || 0) * 0.5 : p.x + Math.cos(p.yaw) * d, tz = t ? t.z + (t.vz || 0) * 0.5 : p.z - Math.sin(p.yaw) * d;
    const l = Math.hypot(tx - p.x, tz - p.z), k = Math.min(1, 22 / (l || 1));
    this.combat.throwStick(p, p.x + (tx - p.x) * k, p.z + (tz - p.z) * k, 'p');
    p.throwT = 0.4;
  }
  mount() {
    const p = this.p;
    p.mounted = true; p.speed = 0; p.rollT = 0;
    this.ent.hidden = true; this.dot.ent.hidden = true; this.rideEnt.hidden = false;
    p.x = this.dot.x; p.z = this.dot.z; p.yaw = this.dot.yaw;
    this.sfx('neigh');
  }
  dismount(fall) {
    const p = this.p;
    p.mounted = false;
    this.dot.x = p.x; this.dot.z = p.z; this.dot.yaw = p.yaw; this.dot.call = false;
    const [x, z] = this.collide(p.x + Math.sin(p.yaw) * 1.6, p.z + Math.cos(p.yaw) * 1.6, 0.45);
    p.x = x; p.z = z;
    this.ent.hidden = false; this.dot.ent.hidden = false; this.rideEnt.hidden = true;
    if (!fall) this.sfx('thud');
  }
  // the thing the ACT button would use right now
  context() {
    const p = this.p, S = this.S;
    if (p.dead || this.busy) return null;
    if (p.mounted) return { label: 'DISMOUNT', run: () => this.dismount() };
    let best = null, bd = 1e9;
    for (const t of this.things) {
      if (this.combat.hot || t.fighting || (t.show && !t.show(this))) continue; // nobody chats under fire
      const d = Math.hypot(t.x - p.x, t.z - p.z) / t.r;
      if (d < 1 && d < bd) { bd = d; best = t; }
    }
    if (best) return { label: typeof best.label === 'function' ? best.label(this) : best.label || 'TALK', thing: best, run: () => this.run(() => best.run(this, best)) };
    if (S.horse) {
      const d = Math.hypot(this.dot.x - p.x, this.dot.z - p.z);
      if (d < 3.4) return { label: 'RIDE', run: () => this.mount() };
      if (d > 12 && !this.combat.hot) return { label: 'WHISTLE', run: () => { this.dot.call = true; this.sfx('whistle'); this.bark(p, 'fweet!', CREAM, 0.6, 1.2); } };
    }
    return null;
  }
  act() { const c = this.context(); if (c) c.run(); }
  // who you could be shooting at right now: in range, in sight, alerted or near
  marks() {
    const p = this.p, C = this.combat, w = GUNS[this.S.weapon], range = w.melee ? 30 : w.range;
    return C.foes().filter((a) => {
      const d = Math.hypot(a.x - p.x, a.z - p.z);
      return d <= range && (a.alert || d <= 45) && C.open(p.x, p.y + 1.45, p.z, a.x, a.y + 1.1, a.z);
    });
  }
  // Mark the next one round (dir 1: to the right of the one you have, -1: to the left). A choice
  // you make yourself is kept for a few seconds whatever else comes closer.
  nextTarget(dir = 1) {
    const p = this.p, cam = this.engine.cam;
    if (p.dead || this.busy) return false;
    const list = this.marks().map((a) => ({ a, ang: Math.atan2((a.x - p.x) * cam.right[0] + (a.z - p.z) * cam.right[2], (a.x - p.x) * cam.fwd[0] + (a.z - p.z) * cam.fwd[2]) })).sort((x, y) => x.ang - y.ang);
    if (!list.length) return false;
    let i = list.findIndex((o) => o.a === this.target);
    if (i < 0) { i = 0; for (let k = 1; k < list.length; k++) if (Math.abs(list[k].ang) < Math.abs(list[i].ang)) i = k; }
    else i = (i + dir + list.length) % list.length;
    this.markFoe(list[i].a);
    this.sfx('click');
    return true;
  }
  markFoe(a) { this.lock = a.id; this.lockT = 4; this.target = a; this.aimPt = null; this.pickT = 0.12; }
  // bring the view round behind you
  lookAhead() { this.cam.yaw = this.p.yaw - Math.PI / 2; this.lastLook = 0; }

  moveDir() {
    const cy = this.engine.cam.yaw, fx = -Math.sin(cy), fz = -Math.cos(cy), i = this.in;
    const x = fx * i.my - fz * i.mx, z = fz * i.my + fx * i.mx, l = Math.hypot(x, z);
    return l > 1 ? [x / l, z / l] : [x, z];
  }
  // A tap or click on the picture. An enemy under it is marked (and shot). Otherwise a mouse
  // shoots at the spot, and a finger walks you there, or to the person or thing it touched.
  pointAt(u, v, fire, walk = false) {
    const eng = this.engine, cam = eng.cam, asp = eng.h / eng.w;
    let best = null, bd = walk ? 0.09 : 0.07;
    for (const a of this.combat.foes()) {
      const s = cam.project([a.x, a.y + (a.k.h || 1.8) * 0.5, a.z]);
      if (!s) continue;
      const d = Math.hypot(s[0] - u, (s[1] - v) * asp);
      if (d < bd) { bd = d; best = a; }
    }
    if (best) { this.markFoe(best); if (fire) this.fireOnce = true; return; }
    if (walk && !this.combat.hot) {
      let near = null, nd = 0.075;
      for (const t of this.things) {
        if (t.fighting || (t.show && !t.show(this))) continue;
        const s = cam.project([t.x, this.land.heightAt(t.x, t.z) + (t.npc ? 1.1 : 0.6), t.z]);
        if (!s) continue;
        const d = Math.hypot(s[0] - u, (s[1] - v) * asp);
        if (d < nd) { nd = d; near = t; }
      }
      if (near) { this.goThing(near); return; }
    }
    // where the finger's ray meets the ground (or stops at a wall)
    const ty = Math.tan(cam.fovY / 2), tx = ty * (eng.w / eng.h), nx = (u * 2 - 1) * tx, ny = (v * 2 - 1) * ty;
    const d = [cam.fwd[0] + cam.right[0] * nx + cam.up[0] * ny, cam.fwd[1] + cam.right[1] * nx + cam.up[1] * ny, cam.fwd[2] + cam.right[2] * nx + cam.up[2] * ny];
    let t = 1, hit = null, lx = cam.eye[0], lz = cam.eye[2];
    for (let i = 0; i < 300 && t < 400; i++) {
      const x = cam.eye[0] + d[0] * t, y = cam.eye[1] + d[1] * t, z = cam.eye[2] + d[2] * t, h = this.land.heightAt(x, z);
      if (y < h) { hit = [x, y + 1.2, z]; break; }
      if (this.blocked(x, y, z)) { hit = [lx, this.land.heightAt(lx, lz) + 1.2, lz]; break; }
      lx = x; lz = z;
      t += 0.5 + t * 0.03;
    }
    if (walk) { if (hit && Math.hypot(hit[0] - this.p.x, hit[2] - this.p.z) < 260) this.goTo(hit[0], hit[2]); return; }
    this.aimPt = hit;
    if (fire) { this.lock = null; this.fireOnce = true; }
  }

  // ------------------------------------------------------------------ walking to a place you chose
  // does the straight line from a to b pass through any building (grown by m)?
  crosses(ax, az, bx, bz, m = 0.5) {
    for (const b of this.world.rects) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      const x0 = (ax - b.x) * c - (az - b.z) * s, z0 = (ax - b.x) * s + (az - b.z) * c;
      const dx = (bx - b.x) * c - (bz - b.z) * s - x0, dz = (bx - b.x) * s + (bz - b.z) * c - z0, hw = b.hw + m, hd = b.hd + m;
      let t0 = 0, t1 = 1;
      if (Math.abs(dx) < 1e-9) { if (Math.abs(x0) >= hw) continue; } else { let a = (-hw - x0) / dx, e = (hw - x0) / dx; if (a > e) [a, e] = [e, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, e); }
      if (Math.abs(dz) < 1e-9) { if (Math.abs(z0) >= hd) continue; } else { let a = (-hd - z0) / dz, e = (hd - z0) / dz; if (a > e) [a, e] = [e, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, e); }
      if (t0 < t1 - 1e-6) return true;
    }
    return false;
  }
  // the corners worth steering by: every building's footprint, grown by your own width
  corners() {
    if (this._corners) return this._corners;
    const out = [], R = 1.1;
    for (const b of this.world.rects) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const lx = sx * (b.hw + R), lz = sz * (b.hd + R), x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c;
        const [cx, cz] = this.collide(x, z, 0.56);
        if (Math.hypot(cx - x, cz - z) < 0.01) out.push([x, z]);
      }
    }
    return (this._corners = out);
  }
  // the shortest way from here to there that goes round the buildings: [[x, z], ...]
  route(x0, z0, x1, z1) {
    [x0, z0] = this.collide(x0, z0, 0.56); [x1, z1] = this.collide(x1, z1, 0.56);
    if (!this.crosses(x0, z0, x1, z1)) return [[x1, z1]];
    const N = [[x0, z0], ...this.corners(), [x1, z1]], n = N.length, last = n - 1;
    const dist = new Float64Array(n).fill(1e9), prev = new Int16Array(n).fill(-1), done = new Uint8Array(n);
    dist[0] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < 1e9 && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || u === last) break;
      done[u] = 1;
      for (let v = 1; v < n; v++) {
        if (done[v]) continue;
        const d = dist[u] + Math.hypot(N[u][0] - N[v][0], N[u][1] - N[v][1]);
        if (d < dist[v] && !this.crosses(N[u][0], N[u][1], N[v][0], N[v][1])) { dist[v] = d; prev[v] = u; }
      }
    }
    if (prev[last] < 0) return [[x1, z1]]; // no way round found: go straight and let the walls decide
    const out = [];
    for (let v = last; v > 0; v = prev[v]) out.unshift(N[v]);
    return out;
  }
  // o: { thing, stop (metres short of the end), auto (gives up when a fight starts),
  //      ride (a long way: whistle for Dot, and get up when she comes alongside) }
  goTo(x, z, o = {}) {
    const p = this.p;
    if (p.dead || this.busy) return;
    this.walk = { pts: this.route(p.x, p.z, x, z), i: 0, thing: o.thing || null, stop: o.stop ?? 0.5, auto: !!o.auto, ride: false, t: 0, lx: p.x, lz: p.z };
    if (o.ride && this.S.horse && !p.mounted && !this.combat.hot && Math.hypot(x - p.x, z - p.z) > RIDE_FROM && !(this.chapter.hideDot && this.chapter.hideDot())) {
      this.walk.ride = true;
      if (Math.hypot(this.dot.x - p.x, this.dot.z - p.z) > 3.4 && !this.dot.call) { this.dot.call = true; this.sfx('whistle'); this.bark(p, 'fweet!', CREAM, 0.6, 1.2); }
    }
  }
  goThing(t) {
    const p = this.p, d = Math.hypot(p.x - t.x, p.z - t.z) || 1, k = Math.min(1.7, t.r * 0.55);
    const [x, z] = this.collide(t.x + ((p.x - t.x) / d) * k, t.z + ((p.z - t.z) / d) * k, 0.56);
    this.goTo(x, z, { thing: t, stop: 0.45, auto: true, ride: true });
  }
  // walk (or ride) to wherever the objective points; stops well short of a fight
  goObjective() {
    const ob = this.chapter.objective(), p = this.p;
    if (this.walk && this.walk.auto) { this.walk = null; return false; }
    if (!ob.at || this.busy || p.dead || this.combat.hot) return false;
    const thing = this.things.find((t) => !t.fighting && !(t.show && !t.show(this)) && Math.hypot(t.x - ob.at[0], t.z - ob.at[1]) < 1.5);
    if (thing) this.goThing(thing);
    else this.goTo(ob.at[0], ob.at[1], { stop: this.combat.alive('f') > 0 ? 38 : 2, auto: true, ride: true });
    return true;
  }
  // the next step of the walk, as a direction; ends it on arrival, or when something will not let you through
  follow(dt) {
    const w = this.walk, p = this.p, end = w.pts[w.pts.length - 1];
    const left = Math.hypot(end[0] - p.x, end[1] - p.z), ridden = p.mounted;
    if (left < Math.max(w.stop, ridden ? 2.6 : 0)) return this.arrive(false);
    if (w.auto && this.combat.hot) return this.arrive(true);
    // Dot has come alongside: get up, and ride the rest
    if (w.ride && !ridden) {
      if (left < 30) { w.ride = false; this.dot.call = false; }
      else if (Math.hypot(this.dot.x - p.x, this.dot.z - p.z) < 3.4) { this.mount(); w.t = -0.6; w.lx = p.x; w.lz = p.z; }
    }
    let [tx, tz] = w.pts[w.i];
    while (w.i < w.pts.length - 1 && Math.hypot(tx - p.x, tz - p.z) < (ridden ? 4.5 : 1.0)) [tx, tz] = w.pts[++w.i];
    w.t += dt;
    if (w.t > 0.7) { if (Math.hypot(p.x - w.lx, p.z - w.lz) < 0.45 && p.healT <= 0) return this.arrive(true); w.t = 0; w.lx = p.x; w.lz = p.z; }
    const d = Math.hypot(tx - p.x, tz - p.z) || 1;
    // in the saddle: ease up for a turn, and rein in before the end, so she does not circle it
    const k = ridden ? clamp(Math.min((left - w.stop + 3) / 16, 1.15 - Math.abs(angDiff(Math.atan2(-(tz - p.z), tx - p.x), p.yaw)) * 0.7), 0.16, 1) : 1;
    return [((tx - p.x) / d) * k, ((tz - p.z) / d) * k];
  }
  arrive(gaveUp) {
    const w = this.walk;
    this.walk = null;
    if (w.thing && !gaveUp) {
      if (this.p.mounted) this.dismount();
      const c = this.context();
      if (c && c.thing === w.thing) c.run();
    }
    return [0, 0];
  }

  fire() {
    const p = this.p, S = this.S, w = GUNS[S.weapon], C = this.combat;
    if (p.fireCd > 0 || p.rollT > 0 || p.healT > 0 || p.throwT > 0) return false;
    const tg = this.target, empty = !w.melee && !(S.loaded[S.weapon] > 0);
    if (w.melee || (empty && !(S.ammo[w.ammo] > 0))) return this.slash();
    if (p.reloadT > 0) return false;
    if (empty) { this.reload(); return true; }
    p.fireCd = w.cd;
    if (w.jam && Math.random() < w.jam) { this.sfx('click'); this.float(p.x, p.y + 2.3, p.z, 'jammed', RED); p.fireCd = 0.6; return true; }
    S.loaded[S.weapon]--;
    S.stats.shots++;
    const last = S.loaded[S.weapon] === 0;
    const aim = tg ? [tg.x, tg.y + (tg.k.h || 1.8) * 0.55 * (tg.k.scale && !tg.k.h ? tg.k.scale : 1), tg.z] : this.aimPt || [p.x + Math.cos(p.yaw) * 30, p.y + 1.3, p.z - Math.sin(p.yaw) * 30];
    p.yaw = Math.atan2(-(aim[2] - p.z), aim[0] - p.x);
    const o = [p.x + Math.cos(p.yaw) * 0.75, p.y + (p.mounted ? 2.35 : 1.42), p.z - Math.sin(p.yaw) * 0.75];
    const bx = aim[0] - o[0], by = aim[1] - o[1], bz = aim[2] - o[2], bl = Math.hypot(bx, by, bz) || 1;
    const moving = Math.hypot(p.vx, p.vz) > 2;
    const spread = w.spread * (moving ? 2 : 1) * (p.mounted && !S.perks.horse ? 2.2 : 1) * (S.perks.eye ? 0.6 : 1);
    let hitAny = false;
    for (let i = 0; i < (w.pellets || 1); i++) {
      const ya = Math.atan2(bz, bx) + (Math.random() + Math.random() - 1) * spread, pt = Math.asin(by / bl) + (Math.random() + Math.random() - 1) * spread * 0.5;
      const d = [Math.cos(ya) * Math.cos(pt), Math.sin(pt), Math.sin(ya) * Math.cos(pt)];
      const h = C.rayHit(o, d, w.range, 0), end = Math.min(h.t, 70);
      // the shot is drawn out from the muzzle and cools from the muzzle end
      this.particles.trails.line(TRAIL.shot, o[0] + d[0] * 0.9, o[1] + d[1] * 0.9, o[2] + d[2] * 0.9, o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end, end / 260, { scale: w.pellets ? 0.75 : w.dmg > 4 ? 1.15 : 1 });
      const ex = o[0] + d[0] * h.t, ey = o[1] + d[1] * h.t, ez = o[2] + d[2] * h.t;
      if (h.a) {
        hitAny = true;
        let dmg = w.dmg + (last && S.perks.last ? w.dmg : 0) + (!h.a.alert ? 2 : 0);
        if (w.pellets && h.t > 13) dmg = 1;
        C.damage(h.a, dmg, { how: 'gun', d: h.t, last, by: 'p', from: [p.x, p.z] });
      } else if (h.keg) C.popKeg(h.keg, 'p');
      else if (h.wall) for (let k = 0; k < 4; k++) this.particles.emit(h.wall === 'dirt' ? KIND.dust : KIND.chips, ex, ey, ez, (Math.random() - 0.5) * 3 - d[0] * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 3 - d[2] * 2, 0.6, 0.8);
    }
    if (hitAny) S.stats.hits++;
    for (let i = 0; i < 6; i++) this.particles.emit(KIND.muzzle, o[0], o[1], o[2], (bx / bl) * (4 + i * 4), 0.6, (bz / bl) * (4 + i * 4), 0.06 + i * 0.014, w.pellets ? 1.3 : 0.9);
    this.particles.trails.burst(TRAIL.spoke, o[0], o[1], o[2], w.pellets ? 9 : 7, w.pellets ? 1.3 : 0.85);
    this.flash(o[0], o[1], o[2], w.pellets ? 24 : 17, [4, 2.6, 1.1], 0.08);
    this.particles.emit(KIND.smoke, o[0] + (bx / bl) * 0.5, o[1], o[2] + (bz / bl) * 0.5, (bx / bl) * 1.5, 0.6, (bz / bl) * 1.5, 1.6 + Math.random(), w.pellets ? 0.8 : 0.45);
    p.recoil = 1;
    p.smokeT = w.pellets ? 0.9 : 0.6; // the barrel smokes for a moment after
    if (S.weapon === 'rifle') this.brass(1, 1); // a lever gun throws each empty as it is worked
    this.shake(w.pellets ? 0.35 : w.dmg > 4 ? 0.3 : 0.14);
    this.ui.rumble(w.pellets ? 0.5 : w.dmg > 4 ? 0.4 : 0.22, 60);
    this.sfx(w.snd);
    C.noise(p.x, p.z, 80);
    return true;
  }
  slash() {
    const p = this.p, S = this.S;
    if (p.slashT > 0 || p.fireCd > 0) return false;
    p.slashT = 0.32; p.struck = false; p.fireCd = GUNS[S.knife ? 'knife' : 'fists'].cd;
    const t = this.target;
    if (t && Math.hypot(t.x - p.x, t.z - p.z) < 6) p.yaw = Math.atan2(-(t.z - p.z), t.x - p.x);
    this.sfx('swish');
    // forehand, backhand: each blow is drawn across the air in front of you
    p.slashSide = (p.slashN = (p.slashN || 0) + 1) & 1 ? 1 : -1;
    this.swing(p, p.yaw, S.knife ? 'blade' : 'fist', p.slashSide, 0.05);
    return true;
  }
  // The path a blow sweeps: a crescent in front of whoever strikes, high on the hand's side and
  // low on the other (side 1 forehand, -1 backhand). f(u) for u in 0..1.
  // It runs across the front of the body and bulges out at the middle, so from behind it reads as
  // a diagonal stroke and from the side as a hook.
  swingPath(a, yaw, kind, side) {
    const blade = kind !== 'fist', R = blade ? 1.55 : 1.0, sweep = blade ? 1.25 : 0.8, y0 = a.y + (blade ? 1.25 : 1.32), drop = blade ? 0.72 : 0.22;
    return (u) => {
      const ang = yaw + side * sweep * Math.cos(u * Math.PI), r = R * (0.5 + 0.5 * Math.sin(u * Math.PI));
      return [a.x + Math.cos(ang) * r, y0 + side * drop * Math.cos(u * Math.PI), a.z - Math.sin(ang) * r];
    };
  }
  swing(a, yaw, kind, side, delay = 0) {
    const blade = kind !== 'fist';
    this.particles.trails.arc(TRAIL[kind], this.swingPath(a, yaw, kind, side), blade ? 0.12 : 0.07, 20, { delay, ease: (u) => u * u * (3 - 2 * u) });
  }
  // select by number: weapons are chosen, things are used
  slot(i) {
    const S = this.S, p = this.p;
    if (p.dead || this.busy || !S) return;
    const k = UI.SLOTS[i];
    if (!k) return;
    if (k === 'bandage') return this.heal();
    if (k === 'dynamite') return this.throwDyn();
    const w = k === 'blade' ? (S.knife ? 'knife' : 'fists') : k === 'side' ? (S.guns.includes('colt') ? 'colt' : S.guns.includes('rusty') ? 'rusty' : null) : S.guns.includes(k) ? k : null;
    if (!w || w === S.weapon) return;
    S.weapon = w;
    p.reloadT = 0;
    this.sfx('cock');
  }

  // ------------------------------------------------------------------ solid things
  collide(x, z, r) {
    for (const b of this.world.rects) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c, ox = b.hw + r - Math.abs(lx), oz = b.hd + r - Math.abs(lz);
      if (ox > 0 && oz > 0) {
        let nlx = lx, nlz = lz;
        if (ox < oz) nlx = Math.sign(lx || 1) * (b.hw + r); else nlz = Math.sign(lz || 1) * (b.hd + r);
        x = b.x + nlx * c + nlz * s; z = b.z - nlx * s + nlz * c;
      }
    }
    for (const t of this.things) {
      if (!t.solid || (t.show && !t.show(this))) continue;
      const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz), m = t.solid + r;
      if (d < m && d > 1e-4) { x = t.x + (dx / d) * m; z = t.z + (dz / d) * m; }
    }
    return [x, z];
  }
  // what stops the camera: a building, or the roof over its porch (so it never ends up looking
  // down through one at you)
  camBlocked(x, y, z) {
    for (const b of this.world.rects) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) > b.hw + 0.3 || lz < -b.hd - 0.3) continue;
      const base = this.land.heightAt(b.x, b.z);
      if (lz < b.hd + 0.3) { if (y < base + (b.h || 8)) return true; }
      else if (b.porch && lz < b.hd + b.porch + 0.5 && y > base + 2.4 && y < base + 4.8) return true;
    }
    return false;
  }
  blocked(x, y, z, porches = false) {
    for (const b of this.world.rects) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, lz = dx * s + dz * c, front = porches && b.porch ? b.porch : 0;
      if (Math.abs(dx * c - dz * s) < b.hw + 0.3 && lz > -b.hd - 0.3 && lz < b.hd + 0.3 + front && y < this.land.heightAt(b.x, b.z) + (b.h || 8)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the frame
  // real seconds: slow motion and screen feel run on the wall clock
  real(dt) {
    if (!this.active || this.paused) return;
    const post = this.engine.post, p = this.p;
    if (this.slowT > 0) { this.slowT -= dt; this.timeScale = lerp(this.timeScale, this.slowScale, Math.min(1, dt * 14)); }
    else if (this.stopT > 0) { this.stopT -= dt; this.timeScale = 0.06; if (this.stopT <= 0) this.timeScale = 1; }
    else this.timeScale = lerp(this.timeScale, 1, Math.min(1, dt * 5));
    post.deadEye = lerp(post.deadEye, this.slowT > 0 ? 0.75 : 0, Math.min(1, dt * 6));
    post.hurt = Math.max(p.hp > 0 && p.hp <= p.max * 0.25 ? 0.35 + 0.15 * Math.sin(performance.now() / 180) : 0, post.hurt - dt * 2.2);
    this.shakeN = Math.max(0, this.shakeN - dt * 3.2);
    const s = this.shakeN * this.shakeN * 0.5;
    this.engine.cam.jit = s > 0.001 ? [(Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s] : null;
    for (const l of this.lights) { l.life -= dt; l.intensity = Math.max(0, l.life / l.ttl); }
    this.lights = this.lights.filter((l) => { if (l.life > 0) return true; const i = this.engine.lights.indexOf(l); if (i >= 0) this.engine.lights.splice(i, 1); return false; });
    if (p.dead) {
      p.deadT += dt;
      if (p.deadT > 1.9 && !this.dying) {
        this.dying = true;
        this.cpDeaths = (this.cpDeaths || 0) + 1;
        // after a second death in the same place, offer to make it easier (never forced)
        const offer = this.cpDeaths >= 2 && this.difficulty !== 'easy';
        const easier = this.difficulty === 'hard' ? 'normal' : 'easy';
        const lines = 'The desert keeps what it is given.\nYou get another try, from just before.' + (offer ? `\n\nOr try it as a ${TUNE[easier].name.toLowerCase()}: fewer of them shoot at once, they hit softer, and you get your breath back between fights.` : '');
        const buttons = offer ? ['TRY AGAIN', 'TRY AGAIN, EASIER', 'TITLE'] : ['TRY AGAIN', 'TITLE'];
        this.ui.card({ kick: 'Killed by ' + this.deathBy, title: 'DEAD', lines, buttons }).then((i) => {
          this.dying = false;
          if (buttons[i] === 'TITLE') { this.onQuit && this.onQuit(); return; }
          if (buttons[i] === 'TRY AGAIN, EASIER') { this.setDifficulty(easier); this.toast(`Now playing as a <b>${TUNE[easier].name}</b>. Change it any time in the ledger.`); }
          this.retry();
        });
      }
    }
  }

  update(dt) {
    if (!this.active || this.paused) return;
    const S = this.S, p = this.p, land = this.land, eng = this.engine, C = this.combat, time = eng.time;
    eng.atmo.hour = S.hour;
    this.dark = eng.atmo.env.night > 0.5;
    if (!this.busy) {
      if (this.chapter.frozen !== true) S.hour = (S.hour + dt / 1500) % 24;
      this.chapter.update(dt);
      if (this.auto && !p.dead) this.autoplay(dt);
      if (!p.dead) this.control(dt);
      C.update(dt);
      // a fight just ended
      if (this.wasHot && !C.hot && !p.dead) {
        if (this.fight.kills && p.hp <= p.max * 0.25) S.deeds.closeCalls = (S.deeds.closeCalls || 0) + 1;
        this.fight = {};
      }
      this.wasHot = C.hot;
      // whoever is nearest, friend, foe or townsman, parts the grass and darkens the ground they stand on
      const near = C.actors.filter((a) => !a.dead);
      for (const id in this.npcs) { const n = this.npcs[id]; if (!n.fighting && !n.ent.hidden) near.push({ x: n.x, z: n.z, k: NOBODY }); }
      near.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      // (the last of them is Dot's, when she is standing by)
      const d = this.dot, dotOn = !p.mounted && d.ent && !d.ent.hidden;
      this.wakes.forEach((w, i) => {
        const a = dotOn && i === this.wakes.length - 1 ? { x: d.x, z: d.z, k: { mounted: 1 } } : near[i];
        w.x = a ? a.x : 1e6; w.z = a ? a.z : 1e6; w.radius = a && a.k.mounted ? 3 : a && a.k.prop ? 1.9 : 1.4;
      });
    }
    this.pose(dt, time);
    this.people(dt, time);
    this.horse(dt, time);
    this.camera(dt);
    this.words(dt, time);
    const ctx = this.context();
    this.ui.hud(this, ctx, this.chapter.objective(), this.boss && !this.boss.dead ? this.boss : null);
  }

  control(dt) {
    const p = this.p, S = this.S, land = this.land, C = this.combat;
    for (const k of ['fireCd', 'rollCd', 'inv', 'hurtT', 'throwT']) if (p[k] > 0) p[k] -= dt;
    p.recoil = Math.max(0, p.recoil - dt * 7); p.flinch = Math.max(0, p.flinch - dt * 4);
    // who are you pointing at
    this.pickT = (this.pickT || 0) - dt;
    if (this.lockT > 0) this.lockT -= dt;
    if (this.pickT <= 0) {
      this.pickT = 0.12;
      const cam = this.engine.cam, kept = this.lockT > 0;
      let best = null, bs = 1e9;
      for (const a of this.marks()) {
        const dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz);
        if (kept && a.id === this.lock) { best = a; break; } // the one you chose yourself, for as long as that lasts
        const front = (dx * cam.fwd[0] + dz * cam.fwd[2]) / (d || 1);
        // (one who is winded and open is worth turning to; so is a powder man with a charge to set)
        const s = d * (1.6 - 0.6 * front) * (a.id === this.lock ? 0.35 : this.target === a ? 0.8 : 1) * (a.state === 'lock' || a.fanT > 0 ? 0.7 : 1) * (a.open ? 0.6 : 1) * (a.job ? 0.5 : 1);
        if (s < bs) { bs = s; best = a; }
      }
      this.target = best;
    }
    if (this.target && this.target.dead) this.target = null;
    // reloading and healing take time
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) { const w = GUNS[S.weapon], n = Math.min(w.mag - (S.loaded[S.weapon] || 0), S.ammo[w.ammo]); S.loaded[S.weapon] = (S.loaded[S.weapon] || 0) + n; S.ammo[w.ammo] -= n; this.sfx('cock'); }
    }
    // out of a fight you get your breath back, part of the way (all of it on the easy setting)
    if (!C.hot && p.hp > 0) {
      this.calmT = (this.calmT || 0) + dt;
      const cap = Math.ceil(p.max * TUNE[this.difficulty].regen);
      if (this.calmT > 3 && p.hp < cap) { this.regenT = (this.regenT || 0) + dt; if (this.regenT > 1.2) { this.regenT = 0; p.hp = Math.min(cap, p.hp + 1); } }
      // and your hands see to the guns: the one you hold first, then whatever is on your belt
      if (this.calmT > 2.2 && p.reloadT <= 0 && !this.auto) {
        const held = GUNS[S.weapon];
        if (!held.melee && (S.loaded[S.weapon] || 0) < held.mag && S.ammo[held.ammo] > 0) this.reload();
        else if (this.calmT > 4.5) {
          for (const k of S.guns) {
            const w = GUNS[k], n = Math.min(w.mag - (S.loaded[k] || 0), S.ammo[w.ammo]);
            if (k === S.weapon || n <= 0) continue;
            S.loaded[k] = (S.loaded[k] || 0) + n; S.ammo[w.ammo] -= n; this.calmT = 3.2; this.sfx('cock');
            break;
          }
        }
      }
    } else this.calmT = 0;
    if (p.healT > 0) { p.healT -= dt; if (p.healT <= 0) { p.hp = Math.min(p.max, p.hp + 6); this.float(p.x, p.y + 2.4, p.z, '+6', GREEN); for (let i = 0; i < 10; i++) this.particles.emit(KIND.heal, p.x + (Math.random() - 0.5), p.y + 0.6 + Math.random(), p.z + (Math.random() - 0.5), 0, 1.5, 0, 0.9, 1); } }
    if (p.slashT > 0) {
      p.slashT -= dt;
      if (!p.struck && p.slashT < 0.17) {
        p.struck = true;
        for (const a of C.foes()) {
          const dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz);
          if (d < 2.5 * (a.k.mounted ? 1.3 : 1) && Math.abs(angDiff(Math.atan2(-dz, dx), p.yaw)) < 1.25) {
            if (S.knife && !a.alert && !a.k.boss && !a.k.mounted && a.k.ai !== 'beast') { C.takedown(a); this.sfx('stab'); continue; }
            C.damage(a, (S.knife ? 3 + (S.perks.close ? 2 : 0) : 1) * (a.alert ? 1 : 2), { how: 'knife', by: 'p', d, from: [p.x, p.z] }); this.sfx('stab'); this.shake(0.2);
            this.particles.trails.burst(TRAIL.impact, a.x - dx * 0.25, a.y + (a.k.h || 1.7) * 0.6, a.z - dz * 0.25, S.knife ? 7 : 5, S.knife ? 0.9 : 0.6, { inner: 0.3, dur: 0.05 });
          }
        }
      }
    }
    // feet
    let [mx, mz] = this.moveDir();
    let ml = Math.hypot(mx, mz);
    if (ml > 0.2 || p.rollT > 0) this.walk = null; // your thumb outranks the plan
    else if (this.walk) { [mx, mz] = this.follow(dt); ml = Math.hypot(mx, mz); }
    let speed = 0, vx = 0, vz = 0;
    if (p.rollT > 0) {
      // quick out of the blocks and slower at the end; the ground covered is the same
      speed = 11.5 * (1.25 - 0.5 * (1 - p.rollT / 0.44));
      p.rollT -= dt; vx = p.rollDir[0] * speed; vz = p.rollDir[1] * speed;
    }
    else if (p.mounted) {
      const want = ml > 0.1 ? Math.atan2(-mz, mx) : p.yaw;
      if (ml > 0.1) p.yaw += clamp(angDiff(want, p.yaw), -3 * dt, 3 * dt);
      p.speed = lerp(p.speed || 0, ml > 0.1 ? 4 + 9.2 * Math.min(1, ml) : 0, Math.min(1, dt * (ml > 0.1 ? 1.6 : 2.6)));
      vx = Math.cos(p.yaw) * p.speed; vz = -Math.sin(p.yaw) * p.speed;
      if (p.speed > 6 && Math.random() < dt * 22) this.particles.emit(KIND.dust, p.x - Math.cos(p.yaw), p.y + 0.15, p.z + Math.sin(p.yaw), (Math.random() - 0.5) * 2, 0.6 + Math.random(), (Math.random() - 0.5) * 2, 1.3, 1.1);
    } else if (ml > 0.08 && p.healT <= 0) {
      speed = 5.9 * Math.min(1, ml) * (p.slashT > 0 ? 0.5 : 1);
      vx = (mx / ml) * speed; vz = (mz / ml) * speed;
      if (!this.in.fire && !this.fireOnce && p.fireCd <= 0) p.yaw += angDiff(Math.atan2(-mz, mx), p.yaw) * Math.min(1, dt * 12);
    }
    if (vx || vz) {
      let [nx, nz] = this.collide(p.x + vx * dt, p.z + vz * dt, p.mounted ? 0.9 : 0.42);
      if (land.normalAt(nx, nz)[1] < 0.6 && land.heightAt(nx, nz) > p.y) { nx = p.x; nz = p.z; if (p.mounted) p.speed *= 0.5; }
      p.vx = (nx - p.x) / dt; p.vz = (nz - p.z) / dt;
      p.x = nx; p.z = nz;
    } else { p.vx = 0; p.vz = 0; }
    p.y = land.heightAt(p.x, p.z);
    if (p.rollTr) {
      const T = this.particles.trails;
      if (p.rollT > 0) { T.push(p.rollTr[0], p.x, p.y + 0.62, p.z); T.push(p.rollTr[1], p.x, p.y + 0.12, p.z); }
      else { p.rollTr.forEach((r) => T.end(r)); p.rollTr = null; }
    }
    this.disturber.x = p.x; this.disturber.z = p.z; this.disturber.radius = p.mounted ? 3.2 : 1.6;
    if (p.smokeT > 0) {
      p.smokeT -= dt;
      if (Math.random() < dt * 22) this.particles.emit(KIND.wisp, p.x + Math.cos(p.yaw) * 0.8 + p.vx * 0.05, p.y + (p.mounted ? 2.35 : 1.45), p.z - Math.sin(p.yaw) * 0.8 + p.vz * 0.05, (Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 0.7 + Math.random() * 0.6, 0.8);
    }
    // trigger
    // a tap is remembered for a moment, so one made mid-roll or mid-recoil still counts
    if (this.fireOnce) { this.fireBuf = 0.35; this.fireOnce = false; }
    if ((this.in.fire || this.fireBuf > 0) && !p.dead && this.fire()) { this.fireBuf = 0; if (!this.in.fire) this.aimPt = null; }
    if (this.fireBuf > 0 && p.rollT <= 0) { this.fireBuf -= dt; if (this.fireBuf <= 0 && !this.in.fire) this.aimPt = null; } // waits out a roll
    if (this.rollBuf > 0) { this.rollBuf -= dt; if (p.rollCd <= 0 && p.rollT <= 0) { this.rollBuf = 0; this.roll(); } }
    if (this.target && (this.in.fire || p.fireCd > 0 || p.reloadT > 0) && !p.mounted && p.rollT <= 0) p.yaw += angDiff(Math.atan2(-(this.target.z - p.z), this.target.x - p.x), p.yaw) * Math.min(1, dt * 14);
  }

  pose(dt, time) {
    const p = this.p, S = this.S, sp = Math.hypot(p.vx, p.vz);
    if (p.mounted) {
      const hr = this.rideRig || (this.rideRig = new HorseRig(3));
      const tg = this.target;
      poseHorse(this.rideEnt.bones, { vx: p.vx, vz: p.vz, yaw: p.yaw, time, pace: 13.2, look: tg ? angDiff(Math.atan2(-(tg.z - p.z), tg.x - p.x), p.yaw) : undefined }, hr, dt);
      p.phase = hr.phase;
      this.rideEnt.drag = hr.drag.out;
      const m = this.rideEnt.model, slope = (this.land.heightAt(p.x + Math.cos(p.yaw) * 1.2, p.z - Math.sin(p.yaw) * 1.2) - this.land.heightAt(p.x - Math.cos(p.yaw) * 1.2, p.z + Math.sin(p.yaw) * 1.2)) / 2.4;
      m4.rotation(m, 0, 1, 0, p.yaw);
      m4.rotation(_r, 0, 0, 1, Math.atan(slope) * 0.8);
      m4.mul(m, m, _r);
      m[12] = p.x; m[13] = p.y + 0.02; m[14] = p.z;
      this.rideEnt.hit = p.hurtT > 0.3 ? 1 : 0;
      return;
    }
    const rig = this.rig || (this.rig = new Rig(0));
    const w = GUNS[S.weapon], armed = !w.melee, rolling = p.rollT > 0;
    const gesture = p.dead ? null : p.healT > 0 || p.reloadT > 0 ? 'reload' : p.slashT > 0 || p.throwT > 0 ? 'slash' : armed && (this.in.fire || p.fireCd > 0 || (this.target && this.combat.hot)) ? (S.weapon === 'rifle' || S.weapon === 'shotgun' ? 'long' : 'aim') : null;
    // the head finds whoever is marked, before the gun does
    const tg = this.target, look = tg && !p.dead && !rolling ? angDiff(Math.atan2(-(tg.z - p.z), tg.x - p.x), p.yaw) : undefined;
    if (p.wasRolling && !rolling) rig.land(1); // out of a roll: the knees take it
    p.wasRolling = rolling;
    posePerson(this.ent.bones, { vx: p.vx, vz: p.vz, yaw: p.yaw, time, seed: 0, gesture, look, act: p.slashT > 0 ? 1 - p.slashT / 0.32 : p.throwT > 0 ? 1 - p.throwT / 0.4 : 0, recoil: p.recoil, flinch: p.flinch, tuck: rolling ? 1 : 0, dead: p.dead ? p.deadT + 0.001 : 0 }, rig, dt);
    p.gait = rig.g; p.phase = rig.phase;
    this.ent.drag = rig.drag.out;
    if (rig.step) { this.footfall(p, p.yaw, rig.step, sp); rig.step = 0; }
    const m = this.ent.model;
    if (p.dead) fallModel(m, p.yaw, p.deadT, p.fall ? p.fall[0] : -Math.cos(p.yaw), p.fall ? p.fall[1] : Math.sin(p.yaw), 0.5);
    else {
      // a blow turns the body with it, so the arm sweeps the arc the blade draws
      const sa = p.slashT > 0 ? 1 - p.slashT / 0.32 : 0, se = Math.min(1, Math.max(0, (sa - 0.12) / 0.5)), twist = sa > 0 ? (p.slashSide || 1) * 0.5 * (1 - 2 * se * se * (3 - 2 * se)) * Math.sin(Math.min(1, sa * 1.6) * Math.PI * 0.5) : 0;
      m4.rotation(m, 0, 1, 0, rolling ? Math.atan2(-p.rollDir[1], p.rollDir[0]) : p.yaw + twist);
    }
    let lift = p.dead ? 0.06 : 0;
    if (rolling) {
      // over the shoulder, low: it starts and ends a little slower than its middle
      const u = 1 - p.rollT / 0.44, e = u * u * (3 - 2 * u);
      m4.rotationAbout(_r, [0, 0.75, 0], 0, 0, 1, -(u * 0.45 + e * 0.55) * TAU); m4.mul(m, m, _r);
      lift = -0.3 * Math.sin(Math.PI * u);
    }
    m[12] = p.x; m[13] = p.y + lift; m[14] = p.z;
    this.ent.hit = clamp((p.hurtT - 0.25) / 0.2, 0, 1); // the flash fades; it does not switch off
  }
  // A foot comes down: a puff where it lands, on dry ground; a ring and drops where it is wet.
  footfall(o, yaw, side, sp) {
    const z = side === 1 ? 0.13 : -0.13, x = o.x + Math.sin(yaw) * z + Math.cos(yaw) * 0.1, zz = o.z + Math.cos(yaw) * z - Math.sin(yaw) * 0.1;
    if (Math.hypot(x - this.engine.cam.target[0], zz - this.engine.cam.target[2]) > 60) return;
    const P = this.particles, y = o.y + 0.06, level = this.land.waterAt(x, zz);
    if (level > o.y + 0.03) { for (let i = 0; i < 3; i++) P.emit(KIND.spray, x, level + 0.05, zz, (Math.random() - 0.5) * 1.6, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 1.6, 0.35 + Math.random() * 0.25, 0.5); return; }
    const n = sp > 4 ? 2 : 1;
    for (let i = 0; i < n; i++) P.emit(KIND.dust, x, y, zz, -o.vx * 0.12 + (Math.random() - 0.5) * 0.9, 0.25 + Math.random() * 0.5, -o.vz * 0.12 + (Math.random() - 0.5) * 0.9, 0.55 + Math.random() * 0.5, 0.42 + Math.random() * 0.3);
  }
  people(dt, time) {
    const p = this.p;
    for (const id in this.npcs) {
      const n = this.npcs[id];
      if (n.fighting) continue; // the fight is moving them
      n.ent.hidden = !!(n.show && !n.show(this));
      if (n.ent.hidden) continue;
      const dx = p.x - n.x, dz = p.z - n.z, d = Math.hypot(dx, dz);
      n.yaw += angDiff(d < 9 || n.speaking ? Math.atan2(-dz, dx) : n.home[2], n.yaw) * Math.min(1, dt * 4);
      n.y = this.land.heightAt(n.x, n.z);
      // the head turns to you before the feet do, and from further off
      const look = d < 16 ? angDiff(Math.atan2(-dz, dx), n.yaw) : undefined;
      // someone with nothing in their hands touches their hat as you come up
      if (d < 5.5 && n.farT > 4 && !n.idle && !this.combat.hot) n.tipT = 1.15;
      n.farT = d < 7.5 ? 0 : (n.farT ?? 9) + dt;
      if (n.tipT > 0) n.tipT -= dt;
      posePerson(n.ent.bones, { yaw: n.yaw, time, gesture: n.speaking ? 'talk' : n.tipT > 0 ? 'tip' : n.idle, seed: n.seed, look: look !== undefined && Math.abs(look) < 1.9 ? look : undefined }, n.rig || (n.rig = new Rig(n.seed || 0)), dt);
      n.ent.drag = n.rig.drag.out;
      m4.rotation(n.ent.model, 0, 1, 0, n.yaw);
      n.ent.model[12] = n.x; n.ent.model[13] = n.y; n.ent.model[14] = n.z;
    }
  }
  horse(dt, time) {
    const d = this.dot, p = this.p;
    if (p.mounted) return;
    d.ent.hidden = !!(this.chapter.hideDot && this.chapter.hideDot());
    let sp = 0;
    if (d.call) {
      const dx = p.x - d.x, dz = p.z - d.z, l = Math.hypot(dx, dz);
      if (l < 3.2) d.call = false;
      else { // she eases up as she arrives, over whatever pace you are walking away at
        sp = Math.min(13, (l - 2.6) * 1.5 + 1.6 + Math.max(0, (p.vx * dx + p.vz * dz) / l)); const [x, z] = this.collide(d.x + (dx / l) * sp * dt, d.z + (dz / l) * sp * dt, 0.9); d.x = x; d.z = z; d.yaw += angDiff(Math.atan2(-dz, dx), d.yaw) * Math.min(1, dt * 5); }
    }
    // left to herself she puts her head down and grazes; she looks up when you come near
    const near = Math.hypot(p.x - d.x, p.z - d.z);
    d.easeT = sp > 0.3 || near < 5 ? 0 : (d.easeT || 0) + dt;
    const dr = this.dotRig || (this.dotRig = new HorseRig(1));
    poseHorse(d.ent.bones, { vx: Math.cos(d.yaw) * sp, vz: -Math.sin(d.yaw) * sp, yaw: d.yaw, time: time + 3, pace: 13, graze: d.easeT > 2.5 }, dr, dt);
    d.phase = dr.phase;
    d.ent.drag = dr.drag.out;
    m4.rotation(d.ent.model, 0, 1, 0, d.yaw);
    d.ent.model[12] = d.x; d.ent.model[13] = this.land.heightAt(d.x, d.z); d.ent.model[14] = d.z;
  }
  camera(dt) {
    const cam = this.engine.cam, p = this.p, fo = this.focus, hot = this.combat.hot;
    const sp = Math.hypot(p.vx, p.vz);
    const free = performance.now() - (this.lastLook || 0) > 1200, i = this.in;
    if (!fo && !hot && free && !this.busy && !p.dead) {
      if (this.walk) { if (sp > 2) this.cam.yaw += Math.sin(angDiff(Math.atan2(-p.vx, -p.vz), this.cam.yaw)) * 1.5 * dt; } // a walk you chose: come round behind
      else if (Math.hypot(i.mx, i.my) > 0.25 && Math.abs(i.mx) > 0.2) {
        // Sideways on the stick steers: the view turns with you, so forward is always where you are
        // headed. Pulling back turns gently, so backing away does not spin you round.
        this.cam.yaw -= ((i.mx - Math.sign(i.mx) * 0.2) / 0.8) * (p.mounted ? 1.5 : 1.9) * (i.my < -0.3 ? 0.5 : 1) * dt;
      }
    }
    // in a fight: if the one you are marking is off to the side or behind, come round to them
    const tg = this.target;
    if (!fo && hot && tg && free && !this.camPinned) { // a wall behind you outranks the enemy in front
      const off = angDiff(Math.atan2(p.x - tg.x, p.z - tg.z), this.cam.yaw);
      if (Math.abs(off) > 0.5) this.cam.yaw += clamp(off, -1, 1) * 1.5 * dt;
    }
    const kc = 1 - Math.exp(-dt * (fo ? 3.2 : 8));
    const gx = fo ? fo.x : p.x + p.vx * 0.12, gy = fo ? fo.y : p.y + (p.mounted ? 2.3 : 1.55), gz = fo ? fo.z : p.z + p.vz * 0.12;
    cam.target[0] = lerp(cam.target[0], gx, kc); cam.target[1] = lerp(cam.target[1], gy, kc); cam.target[2] = lerp(cam.target[2], gz, kc);
    let wantD = fo ? fo.dist : this.cam.dist * (p.mounted ? 1.35 : 1) * (hot ? 1.25 : 1) + sp * 0.12;
    // a wall in the way: crane up over the roofs before giving up distance
    let wantP = fo ? fo.pitch : this.cam.pitch;
    if (!fo) {
      const sy0 = Math.sin(cam.yaw), cy0 = Math.cos(cam.yaw), T = cam.target;
      // Only solid walls make the camera move round or up; an awning just brings it in closer
      // (it then sits under the awning with you). The crane is capped so it never looks down
      // on a fight from above.
      const clear = (pt, yw, test) => { const c = Math.cos(pt), s = Math.sin(pt), sy = Math.sin(yw), cy = Math.cos(yw); for (let t = 1.5; t < wantD; t += 0.8) if (test(T[0] + sy * c * t, T[1] + s * t, T[2] + cy * c * t)) return false; return true; };
      // awnings and roofs no longer count: the see-through hole round you opens them
      const any = (x, y, z) => this.blocked(x, y, z), wall = any;
      // swing round to the nearest open side (out into the street), walls and awnings alike
      this.camPinned = !clear(wantP, cam.yaw, any);
      if (this.camPinned) for (const off of [0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, Math.PI]) if (clear(wantP, cam.yaw + off, any)) { this.cam.yaw += Math.sign(off) * Math.min(Math.abs(off), 2.2 * dt); break; }
      // and crane a little over a solid wall meanwhile
      for (let k = 0; k < 3 && !clear(wantP, cam.yaw, wall); k++) wantP += 0.14;
    }
    cam.pitch = lerp(cam.pitch, wantP, wantP > cam.pitch ? kc : kc * 0.35);
    cam.yaw += angDiff(fo ? fo.yaw : this.cam.yaw, cam.yaw) * kc;
    const cp = Math.cos(cam.pitch), dx = Math.sin(cam.yaw) * cp, dy = Math.sin(cam.pitch), dz = Math.cos(cam.yaw) * cp;
    for (let t = 1.5; t < wantD; t += 0.7) if (this.blocked(cam.target[0] + dx * t, cam.target[1] + dy * t, cam.target[2] + dz * t)) { wantD = Math.max(3.2, t - 1.2); break; }
    // whatever still stands between the camera and you is cut open round you
    this.engine.focus = this.busy && fo ? null : [p.x, p.y + (p.mounted ? 1.6 : 1.05), p.z, p.mounted ? 3.0 : 2.1];
    cam.dist = lerp(cam.dist, wantD, wantD < cam.dist ? Math.min(1, kc * 2.5) : kc * 0.5);
    // the view opens a little with speed: a gallop, a roll
    const wide = fo || this.calm ? 0 : p.mounted ? clamp((sp - 5) / 8, 0, 1) * 0.085 : p.rollT > 0 ? 0.05 : 0;
    this.fovK = lerp(this.fovK || 0, wide, 1 - Math.exp(-dt * (wide > (this.fovK || 0) ? 5 : 2.5)));
    cam.fov = FOV0 + this.fovK;
    cam.update(this.engine.w / this.engine.h || 1.6, this.land); // so this frame's words face this frame's eye
  }

  // everything written into the world this frame
  words(dt, time) {
    const text = this.text, cam = this.engine.cam, eye = cam.eye, land = this.land, p = this.p;
    text.begin(cam);
    this.signs.draw(text, dt);
    this.combat.draw(text, time);
    const ob = this.chapter.objective();
    for (const t of this.things) {
      if (t.fighting || (t.show && !t.show(this))) continue;
      const ty = land.heightAt(t.x, t.z), d = Math.hypot(t.x - eye[0], ty - eye[1], t.z - eye[2]);
      if (t.npc && (d < 26 || t.speaking)) text.line(t.name, t.x, ty + 2.25, t.z, clamp(d * 0.017, 0.2, 0.55), t.speaking ? [0.85, 0.8, 0.66] : [0.5, 0.46, 0.38], { pull: 3 });
      t.draw && t.draw(this, text, time, d);
    }
    if (ob.at && !this.busy) {
      const [ox, oz] = ob.at, oy = land.heightAt(ox, oz), d = Math.hypot(ox - eye[0], oy - eye[1], oz - eye[2]);
      if (Math.hypot(ox - p.x, oz - p.z) > 4) { const sz = clamp(d * 0.04, 0.6, 12); text.line('!', ox, oy + 3 + sz * (0.9 + 0.18 * Math.sin(time * 4)), oz, sz, EMBER, { emis: 0.9, pull: 2 }); }
    }
    if (this.walk && !this.busy) {
      const [wx, wz] = this.walk.pts[this.walk.pts.length - 1], wy = land.heightAt(wx, wz) + 0.14, r = 0.75 + 0.2 * Math.sin(time * 6);
      if (this.walk.stop < 5) {
        text.planar('x', [wx, wy, wz], [0, 1, 0], 0.9, EMBER, 1.1, false);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + time; text.planar('.', [wx + Math.cos(a) * r, wy, wz + Math.sin(a) * r], [0, 1, 0], 0.7, EMBER, 0.9, false); }
      }
    }
    // birds turning over the valley
    for (const b of this.birds) {
      const cx = b.f ? p.x + 60 : p.x - 30, cz = b.f ? p.z - 40 : p.z + 50, a = b.a + time * b.s;
      text.glyph(Math.sin(time * 7 + b.a * 3) > 0 ? 'v' : '^', cx + Math.cos(a) * b.r, p.y + b.h + Math.sin(a * 2) * 3, cz + Math.sin(a) * b.r * 0.7, 1.1, [0.16, 0.14, 0.14], { lit: false });
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      const u = f.t / f.life;
      if (u >= 1) { this.floaters.splice(i, 1); continue; }
      const d = Math.hypot(f.x - eye[0], f.y - eye[1], f.z - eye[2]);
      // (it lands a little large, settles, and slows as it rises)
      text.line(f.text, f.x, f.y + (1 - (1 - u) * (1 - u)) * 1.35, f.z, Math.max(0.42, d * 0.028) * (1 + 0.55 * Math.exp(-f.t * 16)), f.col, { emis: 1.3 * (1 - u * u * u) + 1.2 * Math.exp(-f.t * 12), pull: 1.5 });
    }
    for (let i = this.barks.length - 1; i >= 0; i--) {
      const b = this.barks[i];
      b.t += dt;
      const u = b.t / b.life;
      if (u >= 1) { this.barks.splice(i, 1); continue; }
      const d = Math.hypot(b.x - eye[0], b.y - eye[1], b.z - eye[2]);
      text.line(b.text, b.x, b.y + (1 - (1 - u) * (1 - u)) * 1.4, b.z, Math.max(b.size, d * 0.034) * (1 + 0.3 * Math.exp(-b.t * 14)), b.col, { emis: 1.2 * (1 - u * u) });
    }
    text.flush();
  }

  // ------------------------------------------------------------------ a simple gunfighter, for testing the chapter end to end
  autoplay(dt) {
    const p = this.p, S = this.S, C = this.combat, i = this.in;
    i.mx = 0; i.my = 0; i.fire = false;
    const t = this.target, foes = C.foes().filter((a) => a.alert);
    // 'novice' plays more like a person: never rolls through a bullet, sees a fuse or a rifle line
    // late, heals late, and hardly strafes
    const novice = this.autoSkill === 'novice';
    if (p.hp <= p.max * (novice ? 0.3 : 0.45)) this.heal();
    let danger = null;
    for (const s of C.sticks) if (Math.hypot(s.x - p.x, s.z - p.z) < s.r + 1.5) danger = [s.x, s.z];
    if (!novice) for (const b of C.bullets) { if (b.team !== 1) continue; if (b.botSees === undefined) b.botSees = Math.random() < 0.4; if (b.botSees && Math.hypot(b.x - p.x, b.z - p.z) < 4) this.roll(); }
    for (const L of C.lines) if (L.lock > 0.3) { const px = p.x - L.x, pz = p.z - L.z, tt = px * L.dir[0] + pz * L.dir[2]; if (tt > 0 && tt < L.len && Math.hypot(px - L.dir[0] * tt, pz - L.dir[2] * tt) < 2) danger = [p.x - L.dir[2] * 3, p.z + L.dir[0] * 3]; }
    const cy = this.engine.cam.yaw, toIn = (wx, wz) => { const fx = -Math.sin(cy), fz = -Math.cos(cy); i.my = wx * fx + wz * fz; i.mx = -wx * fz + wz * fx; };
    this.dangerT = danger ? (this.dangerT || 0) + dt : 0;
    // a lit charge comes before anybody: the most urgent one you can still reach
    let fuse = null;
    for (const c of C.charges) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d / 5.9 < c.fuse - (novice ? 1.5 : 0.5) && (!fuse || c.fuse < fuse.fuse)) fuse = c; }
    // and a powder man with a charge to set comes before the rest (it has read the hint)
    this.botMarkT = (this.botMarkT || 0) - dt;
    if (this.botMarkT <= 0) {
      this.botMarkT = 0.4;
      const sap = this.marks().filter((a) => a.job).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (sap) this.markFoe(sap);
    }
    if (danger && this.dangerT > (novice ? 0.7 : 0.28)) { const dx = p.x - danger[0], dz = p.z - danger[1], l = Math.hypot(dx, dz) || 1; toIn(dx / l, dz / l); this.roll(); }
    else if (fuse) {
      this.botT = (this.botT || 0) - dt;
      if (this.botT <= 0 || this.botFuse !== fuse) { this.botT = 0.5; this.botFuse = fuse; this.botWay = this.route(p.x, p.z, fuse.x, fuse.z)[0]; }
      const dx = this.botWay[0] - p.x, dz = this.botWay[1] - p.z, l = Math.hypot(dx, dz) || 1;
      toIn(dx / l, dz / l); i.fire = !!t && !(t.k.plate && !t.open);
    }
    else if (t) {
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1, w = GUNS[S.weapon], side = Math.sin(this.engine.time * 0.9) > 0 ? 1 : -1;
      const hand = w.melee || (!(S.loaded[S.weapon] > 0) && !(S.ammo[w.ammo] > 0));
      const want = hand ? 1.3 : t.k.ai === 'beast' || t.k.ai === 'melee' ? 9 : 12, tol = hand ? 0.5 : 2;
      const push = d > want + tol ? 1 : d < want - tol ? -1 : 0;
      const sw = novice ? 0.25 : 0.7;
      toIn((dx / d) * push - (dz / d) * side * sw, (dz / d) * push + (dx / d) * side * sw);
      // behind his plate he is not worth the lead (the novice finds that out a shot at a time)
      i.fire = !(t.k.plate && !t.open) || hand || (novice && Math.sin(this.engine.time * 2.3) > 0.6);
      this.dynCd = (this.dynCd || 0) - dt;
      if (S.items.dynamite > 0 && d > 9 && d < 20 && this.dynCd <= 0 && C.foes().filter((a) => Math.hypot(a.x - t.x, a.z - t.z) < 5).length >= 2) { this.throwDyn(); this.dynCd = 4; }
    } else if (foes.length) {
      // nobody in sight: go and find the nearest, round whatever stands between (thought about twice a second)
      this.botT = (this.botT || 0) - dt;
      if (this.botT <= 0 || !this.botWay || this.botFuse) { this.botT = 0.5; this.botFuse = null; const a = foes.sort((m, n) => Math.hypot(m.x - p.x, m.z - p.z) - Math.hypot(n.x - p.x, n.z - p.z))[0]; this.botWay = this.route(p.x, p.z, a.x, a.z)[0]; }
      const dx = this.botWay[0] - p.x, dz = this.botWay[1] - p.z, l = Math.hypot(dx, dz) || 1;
      toIn(dx / l, dz / l);
    }
    if (!this.combat.hot && S.guns.length) for (const k of S.guns) if ((S.loaded[k] || 0) < GUNS[k].mag && S.ammo[GUNS[k].ammo] > 0 && p.reloadT <= 0) { S.weapon = k; this.reload(); break; }
    if (S.guns.includes('colt') && S.weapon !== 'colt' && (S.loaded.colt > 0 || S.ammo.b > 0)) S.weapon = 'colt';
  }
  teleport(x, z) { const p = this.p; [p.x, p.z] = this.collide(x, z, 0.5); p.y = this.land.heightAt(p.x, p.z); const t = this.engine.cam.target; t[0] = p.x; t[1] = p.y + 1.6; t[2] = p.z; }
}
export { ENEMY };
