// Drives the real controls (touch stick and buttons, keys, mouse) in headless Chromium and
// checks the game answers to them.   node scripts/inputtest.cjs
const { chromium } = require('playwright');
const path = require('path');
const url = 'file://' + path.resolve(__dirname, '..', 'index.html') + '?dpr=1&px=14';
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let fail = 0;
const check = (ok, msg) => { console.log((ok ? '  ok   ' : '  FAIL ') + msg); if (!ok) fail++; };
const boot = async (page) => {
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById('boot').hidden || window.__error, null, { timeout: 180000 });
  // drawing is paused and the world is stepped by hand: a software renderer is too slow to answer touches in time
  await page.evaluate(async () => { const g = window.__game; window.__pause = true; g.ui.auto = () => 0; await window.__mode.toGame(true); g.ui.auto = null; g.give('knife'); window.__step(0.05, 4); });
};
const frames = (page, n = 2) => page.evaluate((n) => window.__step(0.05, n * 5), n);
const st = (page) => page.evaluate(() => { const g = window.__game, p = g.p; return { walk: g.walk ? (g.walk.auto ? 'auto' : 'tap') : null, stage: g.S.stage, x: p.x, z: p.z, mx: g.in.mx, my: g.in.my, fire: g.in.fire, roll: p.rollT > 0 || p.rollCd > 0, slash: p.slashT > 0 || p.fireCd > 0, yaw: g.cam.yaw, dist: g.cam.dist, paused: !!g.paused, busy: g.busy, dlg: !document.getElementById('dlg').hidden, journal: !document.getElementById('journal').hidden, err: window.__error || null }; });

(async () => {
  const browser = await chromium.launch({ args });
  // ---- phone: touch ----
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await boot(page);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
    console.log('phone');
    const a = await st(page);
    await touch('touchStart', [[90, 700]]); await touch('touchMove', [[90, 640]]);
    await frames(page, 4);
    const b = await st(page);
    check(b.my > 0.9 && Math.abs(b.mx) < 0.2, `stick pushes forward (my=${b.my.toFixed(2)})`);
    check(Math.hypot(b.x - a.x, b.z - a.z) > 0.3, `you walk (${Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)} m)`);
    await touch('touchEnd', []);
    await frames(page, 1);
    check((await st(page)).my === 0, 'letting go stops you');
    // (locators wait on animation frames, which a software renderer starves: measure and tap by hand)
    const box = (id) => page.evaluate((id) => { const e = typeof id === 'string' && id[0] !== '!' ? document.getElementById(id) : [...document.querySelectorAll('button')].find((b) => b.textContent === id.slice(1)); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id);
    const tap = async (id) => { await touch('touchStart', [await box(id)]); await touch('touchEnd', []); };
    await touch('touchStart', [await box('bFire')]);
    await frames(page, 1);
    const f = await st(page);
    check(f.fire || f.slash, 'FIRE answers');
    await touch('touchEnd', []);
    await frames(page, 1);
    check(!(await st(page)).fire, 'and stops when released');
    await touch('touchStart', [await box('bRoll')]); await touch('touchEnd', []);
    check((await st(page)).roll, 'ROLL rolls');
    const y0 = (await st(page)).yaw;
    await touch('touchStart', [[220, 260]]); await touch('touchMove', [[250, 262]]); await touch('touchMove', [[300, 264]]); await touch('touchEnd', []);
    check(Math.abs((await st(page)).yaw - y0) > 0.2, 'dragging the picture turns the camera');
    // steering: sideways on the stick turns the view, straight ahead leaves it alone
    await page.waitForTimeout(1300); // (a drag of the picture holds the camera for a moment)
    let c0 = (await st(page)).yaw;
    await touch('touchStart', [[90, 700]]); await touch('touchMove', [[90, 660]]); await touch('touchMove', [[90, 630]]);
    await frames(page, 6);
    check(Math.abs((await st(page)).yaw - c0) < 0.01, 'pushing straight ahead goes straight: the view holds');
    await touch('touchMove', [[150, 700]]);
    await frames(page, 4);
    const turned = (await st(page)).yaw - c0;
    check(turned < -0.5, `pushing right steers right (view turned ${turned.toFixed(2)})`);
    await touch('touchMove', [[97, 640]]);
    await frames(page, 1);
    const snap = await st(page);
    check(snap.mx === 0 && snap.my > 0.9, 'a thumb a little off straight still counts as straight');
    await touch('touchEnd', []);
    // tap the ground: you walk there
    const g0 = await st(page);
    await touch('touchStart', [[270, 330]]); await touch('touchEnd', []);
    check((await st(page)).walk === 'tap', 'tapping the ground sets you walking');
    await frames(page, 40);
    const g1 = await st(page);
    check(Math.hypot(g1.x - g0.x, g1.z - g0.z) > 5 && !g1.walk, `and you arrive (${Math.hypot(g1.x - g0.x, g1.z - g0.z).toFixed(1)} m away)`);
    await touch('touchStart', [[80, 560]]); await touch('touchEnd', []);
    check((await st(page)).walk === 'tap', 'a quick tap on the stick side of the screen walks too');
    await frames(page, 20);
    // [ GO ] on the objective: walk to Ezra and start talking
    check(await page.evaluate(() => document.getElementById('objGo').textContent === '[ GO ]'), 'the objective offers [ GO ]');
    await page.evaluate(() => document.getElementById('obj').click());
    check((await st(page)).walk === 'auto', 'tapping it sets off for the objective');
    for (let i = 0; i < 40 && !(await st(page)).busy; i++) await frames(page, 4);
    await page.waitForTimeout(400);
    check((await st(page)).dlg, 'and on arrival the conversation opens');
    for (let i = 0; i < 14 && (await st(page)).busy; i++) { await tap('dlgText'); await page.waitForTimeout(120); }
    const s2 = await page.evaluate(() => window.__game.S.stage);
    check(s2 === 1, 'tapping through it advances the story (stage ' + s2 + ')');
    // the hotbar: a tap on a numbered slot takes that weapon up
    await page.evaluate(() => window.__game.give('rusty'));
    await tap('s1');
    const ws1 = await page.evaluate(() => window.__game.S.weapon);
    await tap('s2');
    const ws2 = await page.evaluate(() => window.__game.S.weapon);
    check(ws1 === 'knife' && ws2 === 'rusty', `tapping a slot takes up its weapon (${ws1}, ${ws2})`);
    await tap('gmenu'); await page.waitForTimeout(150);
    check((await st(page)).journal && (await st(page)).paused, 'the ledger opens and pauses');
    await tap('!RESUME'); await page.waitForTimeout(150);
    check(!(await st(page)).paused, 'and resumes');
    check(!errs.length && !(await st(page)).err, 'no errors' + (errs.length ? ': ' + errs[0] : ''));
    await ctx.close();
  }
  // ---- desktop: keys and mouse ----
  {
    const page = await browser.newPage({ viewport: { width: 1100, height: 640 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await boot(page);
    console.log('desktop');
    const a = await st(page);
    await page.keyboard.down('w');
    await frames(page, 4);
    const b = await st(page);
    await page.keyboard.up('w');
    check(b.my === 1 && Math.hypot(b.x - a.x, b.z - a.z) > 0.3, 'W walks');
    await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: '\u05f3', bubbles: true })));
    check((await st(page)).my === 1, 'the W key works whatever letter the layout prints on it');
    await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: '\u05f3', bubbles: true })));
    await page.keyboard.down('ArrowUp'); const au = await st(page); await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowLeft'); const al = await st(page); await page.keyboard.up('ArrowLeft');
    check(au.my === 1 && al.mx === -1 && (await st(page)).mx === 0, 'the arrow keys move too');
    await page.keyboard.press('t');
    check((await st(page)).walk === 'auto', 'T sets off for the objective');
    await page.keyboard.press('t');
    check(!(await st(page)).walk, 'and T again stops');
    await page.keyboard.press(' ');
    check((await st(page)).roll, 'SPACE rolls');
    await page.mouse.click(500, 300);
    await frames(page, 2);
    check((await st(page)).slash, 'a click strikes');
    const y0 = (await st(page)).yaw;
    await page.mouse.move(500, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(560, 300); await page.mouse.move(620, 302); await page.mouse.up({ button: 'right' });
    check(Math.abs((await st(page)).yaw - y0) > 0.2, 'right-drag turns the camera');
    const d0 = (await st(page)).dist;
    await page.mouse.wheel(0, 300);
    check((await st(page)).dist > d0, 'the wheel zooms');
    await page.evaluate(() => window.__game.give('rusty'));
    await page.keyboard.press('1');
    const wk1 = await page.evaluate(() => window.__game.S.weapon);
    await page.keyboard.press('2');
    const wk2 = await page.evaluate(() => window.__game.S.weapon);
    check(wk1 === 'knife' && wk2 === 'rusty', `number keys choose the weapon (${wk1}, ${wk2})`);
    await page.evaluate(() => { const g = window.__game, n = g.npcs.ezra; g.teleport(n.x + 1.5, n.z + 1.5); });
    await frames(page, 2);
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check((await st(page)).dlg, 'E talks');
    for (let i = 0; i < 14 && (await st(page)).busy; i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(120); }
    check((await page.evaluate(() => window.__game.S.stage)) === 1, 'ENTER moves the talk along');
    await page.keyboard.press('Escape');
    check((await st(page)).paused, 'ESC pauses');
    await page.keyboard.press('Escape');
    check(!(await st(page)).paused, 'and resumes');
    check(!errs.length && !(await st(page)).err, 'no errors' + (errs.length ? ': ' + errs[0] : ''));
  }
  console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
