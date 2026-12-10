// Jumps straight to a stage of either chapter, lets the test gunfighter play for a few seconds,
// and saves a still.   node scripts/stage.cjs <stage> <out.png> [width] [height] [seconds] [yaw] [wave]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [stage = '8', out = 'shots/stage.png', w = '1280', h = '720', secs = '5', yaw = '', wave = '1'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: +w < 600, isMobile: +w < 600 });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html') + '?dpr=1&px=' + (+w < 600 ? 8 : 9));
  await page.waitForFunction(() => document.getElementById('boot').hidden || window.__error, null, { timeout: 180000 });
  const info = await page.evaluate(async ([stage, secs, yaw, wave]) => {
    const g = window.__game, S0 = () => g.S;
    window.__pause = true;
    g.ui.auto = () => 0;
    await window.__mode.toGame(true);
    const S = S0();
    g.give('knife');
    if (stage >= 5) { g.give('rusty'); g.give('b', 40); }
    if (stage >= 7) { S.horse = 1; g.give('bandage', 2); S.money = 31; }
    if (stage >= 12) { g.give('colt'); g.give('dynamite', 2); }
    if (stage >= 14) { g.give('rifle'); S.weapon = 'colt'; S.max = 15; g.p.max = 15; S.flags.runner = 1; }
    if (stage >= 18) { S.armor = 1; g.give('b', 30); }
    if (stage >= 27) { S.max = 17; g.p.max = 17; }
    g.p.hp = g.p.max; S.flags.wave = wave; S.flags.w24 = wave; S.flags.w27 = wave;
    S.stage = stage;
    g.combat.clear();
    g.chapter.enter(false);
    const ob = g.chapter.objective(), at = ob.at || [0, 0], p = g.p;
    const from = { 1: [-6, 118], 5: [-100, -24], 8: [-12, 1], 10: [-170, -140], 12: [204, 44], 14: [384, -388], 16: [-30, 0], 19: [20, 78], 21: [40, 78], 24: [-566, -30], 27: [372, -392] }[stage] || [at[0] + 3, at[1] + 3];
    g.teleport(from[0], from[1]);
    g.cam.yaw = yaw !== '' ? +yaw : Math.atan2(p.x - at[0], p.z - at[1]);
    g.engine.cam.yaw = g.cam.yaw;
    g.auto = true;
    window.__step(0.05, Math.round(secs / 0.05));
    return { stage: S.stage, hp: p.hp, hot: g.combat.hot, foes: g.combat.foes().length, bullets: g.combat.bullets.length, hour: +S.hour.toFixed(2), pos: [p.x | 0, p.z | 0], err: window.__error || null };
  }, [+stage, +secs, yaw, +wave]);
  const f0 = await page.evaluate(() => { window.__game.paused = true; window.__pause = false; return window.__frames; });
  await page.waitForFunction((n) => window.__frames >= n + 2, f0, { timeout: 240000 });
  await page.evaluate(() => { window.__pause = true; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: out, timeout: 120000 });
  console.log(JSON.stringify(info), logs.slice(0, 8).join('\n'));
  await browser.close();
})();
