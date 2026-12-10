// Drives the real controls (touch stick and buttons, keys, mouse, and a gamepad the page is told
// it has) in headless Chromium and checks the game answers to them.   node scripts/inputtest.cjs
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
    const caps0 = await page.evaluate(() => ({ dev: document.body.dataset.dev, fire: document.getElementById('bFire').dataset.k || '', more: document.getElementById('dlgMore').textContent }));
    check(caps0.dev === 'touch' && caps0.fire === '' && caps0.more === 'tap >', 'on glass the buttons carry no key names');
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

    // ---- the buttons name their keys
    const caps = await page.evaluate(() => { const k = (id) => document.getElementById(id).dataset.k; return { dev: document.body.dataset.dev, fire: k('bFire'), roll: k('bRoll'), load: k('bLoad'), swap: k('bSwap'), go: k('objGo') }; });
    check(caps.dev === 'keys' && caps.fire === 'CLICK' && caps.roll === 'SPACE' && caps.load === 'R' && caps.swap === 'Q' && caps.go === 'T', 'with keys in hand every button names its key');

    // ---- the ledger by keys: the trail, and the buttons walked with the arrows
    await page.keyboard.press('Escape'); await page.waitForTimeout(480);
    const led = await page.evaluate(() => ({ nav: (document.querySelector('#journal .nav') || {}).textContent, trail: document.querySelectorAll('#journal .qrow').length, hands: /WASD/.test(document.getElementById('journalIn').textContent) }));
    check(led.nav === 'RESUME' && led.trail >= 1 && led.hands, `the ledger opens on RESUME, with the trail and the keys (${led.nav}, ${led.trail} on the trail)`);
    await page.keyboard.press('ArrowRight');
    const led2 = await page.evaluate(() => (document.querySelector('#journal .nav') || {}).textContent);
    check(led2 === 'ARMOURY', 'an arrow walks to the next button (' + led2 + ')');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
    check(!(await st(page)).paused, 'and ENTER presses it');

    // ---- a button clicked a moment ago does not answer to the fire key
    const mb = await page.evaluate(() => { const r = document.getElementById('gmenu').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.mouse.click(mb[0], mb[1]); await page.waitForTimeout(60);
    await page.keyboard.press('Escape'); await page.waitForTimeout(60);
    await page.keyboard.down('Enter');
    const en = await st(page);
    await page.keyboard.up('Enter');
    check(!en.journal && en.fire && !(await st(page)).fire, 'ENTER fires, and never presses the [=] you clicked earlier');

    // ---- a shop by keys: arrows choose, ENTER buys, ESC leaves
    await page.evaluate(() => { const g = window.__game, n = g.npcs.hollis; g.S.money = 30; g.S.stage = 9; g.teleport(n.x + 1.2, n.z + 1.2); });
    await frames(page, 2);
    await page.keyboard.press('e'); await page.waitForTimeout(500);
    const b0 = await page.evaluate(() => window.__game.S.ammo.b);
    await page.keyboard.press('ArrowRight');
    const shop1 = await page.evaluate(() => (document.querySelector('#dlgOpts .nav') || {}).textContent || '');
    await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    const shop2 = await page.evaluate(() => ({ b: window.__game.S.ammo.b, nav: (document.querySelector('#dlgOpts .nav') || {}).textContent || '', busy: window.__game.busy }));
    check(/12 ROUNDS/.test(shop1) && shop2.b === b0 + 12, `the arrows light an answer and ENTER takes it (${shop1.slice(0, 9)}, +${shop2.b - b0} rounds)`);
    check(/12 ROUNDS/.test(shop2.nav) && shop2.busy, 'the shelf offered again keeps your place');
    await page.keyboard.press('2'); await page.waitForTimeout(300);
    check((await page.evaluate(() => window.__game.S.items.bandage)) >= 1, 'a number still picks its answer directly');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const shop3 = await st(page);
    check(!shop3.busy && !shop3.paused, 'and ESC takes the way out');
    await page.evaluate(() => { window.__game.S.stage = 1; });

    // ---- TAB walks the marks; the one you choose is kept
    const tab = await page.evaluate(() => {
      const g = window.__game, p = g.p, C = g.combat;
      g.teleport(-20, 60); g.cam.yaw = 0; g.engine.cam.yaw = 0; g.lastLook = performance.now();
      for (const dx of [-7, 0, 7]) C.spawn('thug', p.x + dx, p.z - 12, { alert: 1, react: 999 });
      window.__step(0.05, 6);
      const ids = [];
      return { first: g.target && g.target.id, n: g.marks().length };
    });
    const tgt = () => page.evaluate(() => { const g = window.__game; return { id: g.target && g.target.id, kept: g.lockT > 0 }; });
    await page.keyboard.press('Tab'); const t1 = await tgt();
    await page.keyboard.press('Tab'); const t2 = await tgt();
    await page.keyboard.press('Shift+Tab'); const t3 = await tgt();
    await frames(page, 2); const t4 = await tgt();
    check(tab.n === 3 && t1.id && t2.id && t1.id !== t2.id && t3.id === t1.id && t1.kept, `TAB marks the next one, SHIFT+TAB the one before (${t1.id}, ${t2.id}, ${t3.id})`);
    check(t4.id === t3.id, 'and the one you chose stays chosen');

    // ---- those you cannot see are marked on the edge of the picture
    const edge = await page.evaluate(() => {
      const g = window.__game, p = g.p, C = g.combat;
      C.spawn('thug', p.x, p.z + 14, { alert: 1, react: 999 }); // behind the camera
      window.__step(0.05, 3);
      const on = [...document.querySelectorAll('#edge i')].filter((e) => e.className !== 'off');
      const r = on[0] ? on[0].getBoundingClientRect() : null;
      return { n: on.length, low: r ? r.top > innerHeight * 0.5 : false };
    });
    check(edge.n === 1 && edge.low, `one mark on the edge for the one behind you (${edge.n}, at the bottom: ${edge.low})`);
    const view = await page.evaluate(() => { const g = window.__game; g.cam.yaw = 2.2; g.lastLook = 0; return g.p.yaw; });
    await page.keyboard.press('v');
    const v1 = await page.evaluate(() => window.__game.cam.yaw);
    check(Math.abs(v1 - (view - Math.PI / 2)) < 1e-6, 'V brings the view round behind you');
    await page.evaluate(() => { const g = window.__game; g.combat.clear(); window.__step(0.05, 2); });

    // ---- hands that load themselves when it is quiet
    const calm = await page.evaluate(() => {
      const g = window.__game, S = g.S;
      S.weapon = 'rusty'; S.loaded.rusty = 1; S.ammo.b = 20; g.p.reloadT = 0; g.calmT = 0;
      window.__step(0.05, 48); // (a little over two quiet seconds)
      const started = g.p.reloadT > 0;
      window.__step(0.05, 60);
      return { started, loaded: S.loaded.rusty };
    });
    check(calm.started && calm.loaded === 5, `out of a fight the gun is loaded for you (${calm.loaded}/5)`);

    // ---- [ GO ] on a long road: Dot is whistled up, and you ride
    const ride = await page.evaluate(() => {
      const g = window.__game, S = g.S, p = g.p;
      S.horse = 1; S.stage = 3; g.teleport(-16, 100); g.dot.x = p.x + 9; g.dot.z = p.z; g.walk = null;
      window.__step(0.05, 2);
      return { far: Math.hypot(g.chapter.objective().at[0] - p.x, g.chapter.objective().at[1] - p.z) };
    });
    await page.keyboard.press('t');
    const ride1 = await page.evaluate(() => { const g = window.__game; return { ride: !!(g.walk && g.walk.ride), call: !!g.dot.call }; });
    let ride2 = { mounted: false };
    for (let i = 0; i < 30 && !ride2.mounted; i++) { await frames(page, 4); ride2 = await page.evaluate(() => ({ mounted: !!window.__game.p.mounted })); }
    const x0 = (await st(page)).x, z0 = (await st(page)).z;
    await frames(page, 30);
    const ride3 = await st(page);
    check(ride.far > 70 && ride1.ride && ride1.call, `T on a long road (${ride.far.toFixed(0)} m) whistles for Dot`);
    check(ride2.mounted && Math.hypot(ride3.x - x0, ride3.z - z0) > 20, `and when she comes alongside you ride (${Math.hypot(ride3.x - x0, ride3.z - z0).toFixed(0)} m in 7 s)`);
    await page.keyboard.press('t');
    await page.evaluate(() => { const g = window.__game; if (g.p.mounted) g.dismount(); g.walk = null; window.__step(0.05, 2); });

    // ---- a gamepad
    console.log('gamepad');
    await page.evaluate(() => {
      const pad = { connected: true, mapping: 'standard', id: 'test pad', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      window.__fake = pad;
      navigator.getGamepads = () => [pad];
    });
    const pad = (down = [], axes = [0, 0, 0, 0], n = 1) => page.evaluate(([down, axes, n]) => { const p = window.__fake; p.axes = axes; p.buttons.forEach((b, i) => { b.pressed = down.includes(i); b.value = b.pressed ? 1 : 0; }); for (let i = 0; i < n; i++) window.__pad.poll(0.05); }, [down, axes, n]);
    await pad([], [0, -1, 0, 0]);
    const g1 = await page.evaluate(() => { const k = (id) => document.getElementById(id).dataset.k; return { dev: document.body.dataset.dev, fire: k('bFire'), roll: k('bRoll'), my: window.__game.in.my, mx: window.__game.in.mx }; });
    check(g1.dev === 'pad' && g1.fire === 'RT' && g1.roll === 'A', 'touching the pad renames every button for it');
    const gp0 = await st(page);
    await frames(page, 3);
    const gp1 = await st(page);
    check(g1.my > 0.95 && Math.abs(g1.mx) < 0.01 && Math.hypot(gp1.x - gp0.x, gp1.z - gp0.z) > 0.5, 'the left stick walks you');
    const yawA = (await st(page)).yaw;
    await pad([], [0, 0, 1, 0], 6);
    check((await st(page)).yaw < yawA - 0.5, 'the right stick turns the view');
    await pad([7]);
    const gf = await st(page);
    await pad([]);
    check(gf.fire && !(await st(page)).fire && (await st(page)).my === 0, 'RT fires while it is held; letting go of everything stops you');
    await page.evaluate(() => { const p = window.__game.p; p.rollT = 0; p.rollCd = 0; });
    await pad([0]); await pad([]);
    check((await st(page)).roll, 'A rolls');
    const w0 = await page.evaluate(() => window.__game.S.weapon);
    await pad([3]); await pad([]);
    const w1 = await page.evaluate(() => window.__game.S.weapon);
    check(w0 !== w1, `Y swaps (${w0} to ${w1})`);
    await pad([9]); await pad([]); await page.waitForTimeout(480);
    const gl = await page.evaluate(() => ({ open: !document.getElementById('journal').hidden, nav: (document.querySelector('#journal .nav') || {}).textContent, hands: /Left stick/.test(document.getElementById('journalIn').textContent) }));
    check(gl.open && gl.nav === 'RESUME' && gl.hands, 'START opens the ledger, which now speaks of sticks and triggers');
    await pad([15]); await pad([]);
    const gl2 = await page.evaluate(() => (document.querySelector('#journal .nav') || {}).textContent);
    await pad([1]); await pad([]);
    check(gl2 === 'ARMOURY' && !(await st(page)).paused, 'the D-pad walks its buttons and B backs out');
    await page.evaluate(() => { const g = window.__game, n = g.npcs.ezra; g.S.stage = 1; g.teleport(n.x + 1.5, n.z + 1.5); window.__step(0.05, 2); });
    await pad([1]); await pad([]); await page.waitForTimeout(350);
    const talk1 = await st(page);
    for (let i = 0; i < 6 && (await st(page)).busy; i++) { await pad([0]); await pad([]); await page.waitForTimeout(120); }
    check(talk1.dlg && !(await st(page)).busy, 'B talks, and A moves the talk along');
    await page.keyboard.press('Shift');
    check((await page.evaluate(() => document.body.dataset.dev)) === 'pad', '(a modifier key alone does not take the screen back)');
    await page.keyboard.press('h');
    check((await page.evaluate(() => document.getElementById('bFire').dataset.k)) === 'CLICK', 'and a key gives the screen back to the keyboard');

    // ---- how bodies move
    console.log('motion');
    const mo = await page.evaluate(() => {
      const g = window.__game, p = g.p, C = g.combat, len = (v) => Math.hypot(v[0], v[1], v[2]);
      window.__pause = true;
      C.clear(); g.auto = false; g.walk = null; g.in.fire = false;
      g.teleport(-6, 150);
      window.__step(0.05, 10);
      const r = {};
      // running: the stride turns over, the body leans, and loose cloth trails
      const ph0 = g.rig.phase;
      g.in.my = 1; window.__step(1 / 60, 60);
      r.stride = g.rig.g; r.turned = g.rig.phase !== ph0; r.back0 = g.rig.back; r.trail = len(g.ent.drag);
      // held facing one way and pushed the other, the stride runs backwards
      p.yaw = Math.atan2(p.vz, -p.vx); p.fireCd = 9;
      window.__step(1 / 60, 30);
      r.back = g.rig.back;
      p.fireCd = 0; g.in.my = 0; window.__step(1 / 60, 150);
      r.rest = g.rig.g; r.settled = len(g.ent.drag);
      // a blow rocks the chest the way it was going
      const chest = () => Array.from(g.ent.bones.subarray(160, 176));
      const c0 = chest();
      p.hp = p.max; p.inv = 0; g.hitPlayer(1, { x: p.x + Math.cos(p.yaw) * 5, z: p.z - Math.sin(p.yaw) * 5 });
      window.__step(1 / 60, 6);
      const c1 = chest();
      r.rock = Math.max(...c0.map((v, i) => Math.abs(v - c1[i])));
      p.hp = p.max; window.__step(1 / 60, 90);
      // a man shot from the west falls to the east
      const a = C.spawn('gunman', p.x + 4, p.z, {});
      window.__step(1 / 60, 3);
      C.damage(a, 99, { from: [a.x - 6, a.z], by: 'p', how: 'gun' });
      for (let i = 0; i < 400 && a.deadT < 0.6; i++) window.__step(1 / 60, 1);
      r.fell = a.ent.model[4]; r.up = a.ent.model[5];
      window.__step(1 / 30, 120);
      // a coyote shies from a blow instead of breaking the game
      const co = C.spawn('coyote', p.x + 6, p.z + 2, {});
      window.__step(1 / 60, 3);
      C.damage(co, 1, { from: [p.x, p.z], by: 'p', how: 'gun' });
      window.__step(1 / 60, 3);
      r.shy = !!co.rig && co.hp > 0;
      C.clear();
      // in the saddle: three gaits, and a mane that streams
      g.S.horse = 1; g.dot.x = p.x + 1.5; g.dot.z = p.z; g.mount();
      g.in.my = 1; window.__step(1 / 60, 240);
      r.mane = len(g.rideEnt.drag); r.gallop = Math.hypot(p.vx, p.vz);
      g.in.my = 0; window.__step(1 / 60, 120); g.dismount && g.dismount();
      // someone with empty hands touches their hat when you come up
      const n = g.npcs.pike;
      g.teleport(n.x + 30, n.z + 30); window.__step(0.1, 60);
      g.teleport(n.x + 2.5, n.z + 2.5); window.__step(1 / 60, 4);
      r.tip = n.tipT > 0;
      window.__pause = false;
      return r;
    });
    check(mo.stride > 0.9 && mo.turned && !mo.back0, `running, the stride turns over (${mo.stride.toFixed(2)})`);
    check(mo.trail > 0.8 && mo.settled < 0.15, `loose cloth trails a runner, and hangs still when they stop (${mo.trail.toFixed(2)} m, then ${mo.settled.toFixed(2)})`);
    check(mo.back === true && mo.rest < 0.05, 'pushed back while facing forward, the stride runs in reverse');
    check(mo.rock > 0.02, `a blow rocks the body (${mo.rock.toFixed(3)})`);
    check(mo.fell > 0.6 && mo.up < 0.6, `a man shot from the west falls to the east (${mo.fell.toFixed(2)})`);
    check(mo.shy, 'a coyote shies from a blow');
    check(mo.mane > 0.3 && mo.gallop > 9, `at a gallop the mane streams (${mo.mane.toFixed(2)} m at ${mo.gallop.toFixed(1)} m/s)`);
    check(mo.tip, 'the sheriff touches his hat as you come up');

    // ---- the title by keys
    await page.evaluate(() => window.__game.checkpoint());
    await page.evaluate(() => window.__mode.toTitle());
    await page.waitForTimeout(900);
    const ti = await page.evaluate(() => ({ shown: !document.getElementById('title').hidden, nav: (document.querySelector('#title .nav') || {}).id }));
    await page.keyboard.press('ArrowDown');
    const ti2 = await page.evaluate(() => (document.querySelector('#title .nav') || {}).id);
    check(ti.shown && ti.nav === 'tContinue' && ti2 === 'tTour', `the title lights CONTINUE, and the arrows walk it (${ti.nav}, ${ti2})`);
    check(!errs.length && !(await page.evaluate(() => window.__error || null)), 'no errors' + (errs.length ? ': ' + errs[0] : ''));
  }
  console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
