// Plays both chapters, from the rails to the foot of the canyon wall, in headless Chromium, with
// a simple gunfighter at the controls, and checks every stage is reached.
//   node scripts/playtest.cjs [--shots]      (--shots also saves pictures to shots/)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const shots = process.argv.includes('--shots');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[${m.type()}] ` + m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  // SUNDOWN_URL=http://localhost:8080 plays a served copy instead of the file on disk
  const base = process.env.SUNDOWN_URL || 'file://' + path.resolve(__dirname, '..', 'index.html');
  await page.goto(base + '?dpr=1&px=10');
  await page.waitForFunction(() => document.getElementById('boot').hidden || window.__error, null, { timeout: 180000 });

  await page.evaluate(async () => {
    const g = window.__game;
    window.__pause = true;
    const picked = new Set();
    const T = (window.T = { log: [], assist: false, stageDeaths: 0 });
    g.ui.auto = (options, who) => {
      let i = options.findIndex((o) => o.ok !== false && !o.free && !picked.has(who + '|' + o.label));
      if (i < 0) i = options.findIndex((o) => o.free);
      if (i < 0) i = 0;
      picked.add(who + '|' + options[i].label);
      T.log.push(`  ${who || '-'}: ${options[i].label}`);
      return i;
    };
    await window.__mode.toGame(true);
    g.auto = true;
    const turn = () => new Promise((r) => setTimeout(r, 0));
    const settle = async () => { for (let i = 0; i < 400 && g.busy; i++) await turn(); await turn(); };
    T.use = async (x, z) => { g.teleport(x + 1.2, z + 1.2); window.__step(0.05, 2); const c = g.context(); if (!c) return null; g.act(); await settle(); return c.label; };
    // play until the stage changes (or the time runs out); returns what happened
    T.play = async (budget) => {
      const st0 = g.S.stage, d0 = g.S.stats.deaths, p = g.p;
      let t = 0, stuck = 0;
      for (; t < budget && g.S.stage === st0; t += 0.05) {
        if (g.busy) { await turn(); continue; }
        const ob = g.chapter.objective();
        if (!g.combat.hot && !p.dead && ob.at) {
          const d = Math.hypot(ob.at[0] - p.x, ob.at[1] - p.z), fight = g.combat.alive('f') > 0;
          if (fight && d > 40) { const k = 30 / d; g.teleport(ob.at[0] + (p.x - ob.at[0]) * k, ob.at[1] + (p.z - ob.at[1]) * k); }
          else if (fight && !g.target) { stuck += 0.05; if (stuck > 3) { stuck = 0; g.teleport(ob.at[0] + (Math.random() - 0.5) * 24, ob.at[1] + (Math.random() - 0.5) * 24); } }
          else if (!fight) { if (d > 2.6) g.teleport(ob.at[0] + 1.2, ob.at[1] + 1.2); const c = g.context(); if (c && c.thing) { g.act(); await settle(); continue; } }
        }
        if (g.S.stats.deaths - d0 >= 6 && !T.assist) { T.assist = true; T.log.push(`  (assist on at stage ${st0}: the bot died 6 times here)`); }
        if (T.assist && !p.dead) p.hp = p.max;
        window.__step(0.05, 1);
        if (p.dead) await turn();
      }
      await settle();
      const S = g.S;
      return { from: st0, to: S.stage, sec: +t.toFixed(1), deaths: S.stats.deaths - d0, hp: `${Math.ceil(p.hp)}/${p.max}`, gun: S.weapon, b: S.ammo.b, money: S.money, kills: S.stats.kills, err: window.__error || null };
    };
  });

  const shot = async (name) => {
    if (!shots) return;
    fs.mkdirSync(path.resolve(__dirname, '..', 'shots'), { recursive: true });
    await page.evaluate(() => { window.__game.paused = true; window.__pause = false; window.__f0 = window.__frames; });
    await page.waitForFunction(() => window.__frames >= window.__f0 + 2, null, { timeout: 120000 });
    await page.evaluate(() => { window.__pause = true; window.__game.paused = false; });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.resolve(__dirname, '..', 'shots', name + '.png'), timeout: 120000 });
  };

  let fail = 0;
  const LAST = 28, FIGHTS = [1, 5, 8, 10, 12, 14, 16, 19, 21, 24, 27];
  const check = (ok, msg) => { if (!ok) { fail++; console.log('  FAIL: ' + msg); } };
  await shot('00-wake');
  for (let guard = 0; guard < 40; guard++) {
    const st = await page.evaluate(() => window.__game.S.stage);
    if (st >= LAST) break;
    // side business, once each, between the fights
    if (st === 7) {
      const r = await page.evaluate(async () => {
        const g = window.__game, d = g.dot;
        g.auto = false; g.teleport(d.x + 2, d.z + 2); window.__step(0.05, 2);
        const a = g.context() && g.context().label; g.act(); const x0 = g.p.x, z0 = g.p.z;
        g.cam.yaw = 0; g.engine.cam.yaw = 0; g.lastLook = performance.now(); // ride north, into open country, not at the barn
        g.in.my = 1; window.__step(0.05, 60); g.in.my = 0;
        const rode = Math.hypot(g.p.x - x0, g.p.z - z0), mounted = g.p.mounted;
        const b = g.context() && g.context().label; g.act(); window.__step(0.05, 2);
        g.auto = true;
        return { a, b, rode: +rode.toFixed(1), mounted, off: !g.p.mounted };
      });
      console.log('ride:', JSON.stringify(r));
      check(r.a === 'RIDE' && r.mounted && r.rode > 8 && r.b === 'DISMOUNT' && r.off, 'riding Dot');
    }
    if (st === 9) {
      const r = await page.evaluate(async () => {
        const g = window.__game, n = g.npcs, out = {};
        g.p.hp = 4;
        for (const id of ['pike']) out[id] = await window.T.use(n[id].x, n[id].z); // take the star and the pay first
        return out;
      });
      console.log('pike:', JSON.stringify(r));
      const s = await page.evaluate(async () => {
        const g = window.__game, n = g.npcs, T = window.T, S = g.S, out = { stage: S.stage };
        if (S.stage !== 10) return out;
        S.money += 60; // enough to try every shelf
        for (const id of ['hollis', 'doc', 'marisol', 'bram']) out[id] = await T.use(n[id].x, n[id].z);
        out.well = await T.use(7.2, 1.5);
        out.have = { guns: S.guns.join(','), b: S.ammo.b, s: S.ammo.s, items: S.items, armor: S.armor, hp: g.p.hp, trued: S.flags.trued };
        g.swap(); out.swapped = S.weapon; S.weapon = 'rusty';
        g.checkpoint();
        return out;
      });
      console.log('town:', JSON.stringify(s));
      check(s.have && s.have.guns.includes('shotgun') && s.have.armor === 1 && s.have.items.dynamite >= 1, 'the shop sells');
    }
    if (st === 23) {
      // chapter two's shop: Bram rivets plate into the vest
      const r = await page.evaluate(async () => {
        const g = window.__game, n = g.npcs, S = g.S;
        S.money += 45;
        const label = await window.T.use(n.bram.x, n.bram.z);
        g.checkpoint();
        return { label, armor: S.armor, max: S.max, dynamite: S.items.dynamite, log: g.chapter.journal().map((e) => (e.done ? 'x ' : '> ') + e.text) };
      });
      console.log('bram:', JSON.stringify(r));
      check(r.armor === 2, 'Bram plates the vest');
      check(r.log.length >= 9 && r.log[r.log.length - 1].startsWith('> '), 'the ledger keeps the trail');
    }
    const r = await page.evaluate((b) => window.T.play(b), [16, 24, 27].includes(st) ? 600 : 300);
    console.log(JSON.stringify(r));
    check(!r.err, 'error: ' + r.err);
    if (FIGHTS.includes(r.to)) {
      // let the fight get going, then take its picture
      if (shots) { await page.evaluate(() => { const g = window.__game, T = window.T; const hp = g.p.hp; for (let i = 0; i < 400 && !(g.combat.hot && g.combat.bullets.length + g.combat.lines.length + (g.target ? 1 : 0) > 0 && i > 60); i++) { window.__step(0.05, 1); } }); await shot(String(r.to).padStart(2, '0') + '-fight'); }
    }
    if (r.to === r.from) { check(false, `stuck at stage ${r.from}`); break; }
  }
  await shot('28-after');
  const end = await page.evaluate(() => { const g = window.__game, S = g.S; return { stage: S.stage, stats: S.stats, perks: Object.keys(S.perks), deeds: S.deeds, assist: window.T.assist, log: window.T.log, err: window.__error || null }; });
  console.log(end.log.join('\n'));
  console.log(JSON.stringify({ stage: end.stage, stats: end.stats, perks: end.perks, deeds: end.deeds, assist: end.assist }));
  check(end.stage === LAST, 'the story did not finish');
  check(!end.err, 'error: ' + end.err);
  // dying and coming back
  const again = await page.evaluate(async () => {
    const g = window.__game, d = g.S.stats.deaths;
    g.fight.hard = 1; // HARD TO KILL, if earned, has already been spent this fight
    for (let i = 0; i < 400 && g.busy; i++) await new Promise((r) => setTimeout(r, 0)); // the ending's last words
    g.p.inv = 0; g.p.hurtT = 0; // and not still shaking off the last hit of the fight
    g.hitPlayer(99, null, 'the test', true);
    for (let i = 0; i < 80; i++) { window.__step(0.05, 1); await new Promise((r) => setTimeout(r, 0)); }
    return { deaths: g.S.stats.deaths - d, alive: !g.p.dead, hp: g.p.hp, stage: g.S.stage };
  });
  console.log('retry:', JSON.stringify(again));
  check(again.deaths === 1 && again.alive && again.hp > 0, 'dying and trying again');
  // a save that ended with chapter one rides on into chapter two at Pike's door
  const on = await page.evaluate(async () => {
    const g = window.__game;
    g.S.stage = 17; g.checkpoint(); g.retry();
    const a = g.chapter.objective().text;
    const r = await window.T.play(60);
    return { a, to: r.to, kick: g.chapter.kick(), err: r.err };
  });
  console.log('old save:', JSON.stringify(on));
  check(on.to === 19 && /mesa/.test(on.kick) && !on.err, 'an old save carries on into chapter two');
  // three charges blown: the wall goes, and the night starts again
  const wall = await page.evaluate(async () => {
    const g = window.__game, C = g.combat;
    g.auto = false;
    g.S.stage = 27; g.S.flags.w27 = 1; g.S.flags.blown = 0; g.teleport(372, -380); g.checkpoint(); g.retry();
    const foes = C.alive('f'), ally = C.actors.some((a) => a.team === 0 && !a.dead), sites = C.sites.length;
    C.blown = 3;
    for (let i = 0; i < 40; i++) { window.__step(0.05, 1); await new Promise((r) => setTimeout(r, 0)); }
    return { foes, ally, sites, blownAfter: C.blown, stage: g.S.stage, busy: g.busy, alive: !g.p.dead, err: window.__error || null };
  });
  console.log('wall:', JSON.stringify(wall));
  check(wall.foes === 10 && wall.ally && wall.sites === 5 && wall.blownAfter === 0 && wall.stage === 27 && !wall.busy && !wall.err, 'losing the wall starts the night again');
  if (logs.length) console.log(logs.slice(0, 20).join('\n'));
  check(!logs.length, 'console errors');
  console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
