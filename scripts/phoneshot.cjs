// Phone-sized stills of the game: title, first steps, a gunfight with the HUD, a conversation,
// the ledger.   node scripts/phoneshot.cjs [width] [height]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
(async () => {
  const [w = '390', h = '844'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html') + '?dpr=1&px=9');
  await page.waitForFunction(() => document.getElementById('boot').hidden || window.__error, null, { timeout: 180000 });
  fs.mkdirSync(path.resolve(__dirname, '..', 'shots'), { recursive: true });
  const tag = +w > +h ? 'wide' : 'phone';
  const still = async (name) => {
    const f0 = await page.evaluate(() => { const g = window.__game; g.paused = g.active; window.__pause = false; return window.__frames; });
    await page.waitForFunction((n) => window.__frames >= n + 2, f0, { timeout: 240000 });
    await page.evaluate(() => { window.__pause = true; window.__game.paused = false; });
    await page.screenshot({ path: `shots/${tag}_${name}.png` });
  };
  await page.evaluate(() => { window.__pause = true; window.__step(0.05, 40); });
  await still('title');
  await page.evaluate(async () => {
    const g = window.__game;
    g.ui.auto = () => 0;
    await window.__mode.toGame(true);
    window.__step(0.05, 30);
  });
  await still('wake');
  // into the street fight, armed
  await page.evaluate(() => {
    const g = window.__game, S = g.S;
    g.give('knife'); g.give('rusty'); g.give('b', 30); g.give('bandage', 2); g.give('dynamite', 1);
    S.horse = 1; S.money = 23; S.stage = 8;
    g.chapter.onStage(8); S.hour = 12.4;
    g.teleport(-14, 1); g.cam.yaw = Math.PI / 2 + 0.1; g.engine.cam.yaw = g.cam.yaw;
    g.auto = true;
    for (let i = 0; i < 300 && !(g.combat.bullets.length > 1 && i > 50); i++) window.__step(0.05, 1);
  });
  await still('fight');
  await page.evaluate(() => {
    const g = window.__game, n = g.npcs.marisol;
    g.auto = false; g.in.mx = 0; g.in.my = 0; g.in.fire = false; g.combat.clear(); g.ui.auto = null;
    g.teleport(n.x + 1.4, n.z + 2.2); window.__step(0.05, 20);
    g.act();
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__step(0.05, 30));
  await still('talk');
  await page.evaluate(() => { const g = window.__game; g.ui.menu(); });
  await page.screenshot({ path: `shots/${tag}_ledger.png` });
  console.log(logs.join('\n') || 'no errors');
  await browser.close();
})();
