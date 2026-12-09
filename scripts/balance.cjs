// Plays each big fight of both chapters several times with the test gunfighter and reports how
// often it dies (or, at the canyon wall, loses the wall) before winning: a check that the fights
// are hard but fair, and that each is harder than the one before.
//   node scripts/balance.cjs [skill=novice|skilled] [stages=10,14] [runs=3] [difficulty]
const { chromium } = require('playwright');
const path = require('path');

const LOADOUT = {
  8: { guns: ['rusty'], b: 37, bandage: 1, dynamite: 0, max: 12 },
  10: { guns: ['rusty'], b: 36, bandage: 2, dynamite: 0, max: 12 },
  12: { guns: ['colt'], b: 40, bandage: 1, dynamite: 2, max: 12 },
  14: { guns: ['colt', 'rifle'], b: 46, bandage: 1, dynamite: 1, max: 15 },
  16: { guns: ['colt', 'rifle'], b: 48, bandage: 2, dynamite: 1, max: 15 },
  // chapter two (a hide vest by now; the plated one is the player's to buy)
  19: { guns: ['colt', 'rifle'], b: 44, bandage: 2, dynamite: 1, max: 15, armor: 1 },
  21: { guns: ['colt', 'rifle'], b: 44, bandage: 2, dynamite: 1, max: 15, armor: 1 },
  24: { guns: ['colt', 'rifle'], b: 52, bandage: 3, dynamite: 3, max: 15, armor: 1 },
  27: { guns: ['colt', 'rifle'], b: 52, bandage: 3, dynamite: 3, max: 17, armor: 1 },
};
const FROM = { 8: [-12, 1], 10: [-160, -136], 12: [204, 44], 14: [384, -388], 16: [-30, 0], 19: [20, 62], 21: [12, 88], 24: [-545, -30], 27: [372, -382] };

(async () => {
  const [skill = 'novice', stagesArg = '8,10,12,14,16,19,21,24,27', runsArg = '3', diff = ''] = process.argv.slice(2);
  const stages = stagesArg.split(',').map(Number), runs = +runsArg;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html') + '?dpr=1&px=16');
  await page.waitForFunction(() => document.getElementById('boot').hidden || window.__error, null, { timeout: 180000 });
  await page.evaluate(() => { window.__pause = true; });
  const rows = [];
  for (const st of stages) {
    for (let r = 0; r < runs; r++) {
      const res = await page.evaluate(async ([st, L, from, skill, diff]) => {
        const g = window.__game, turn = () => new Promise((res) => setTimeout(res, 0));
        g.ui.auto = () => 0;
        await window.__mode.toGame(true);
        const S = g.S;
        g.setDifficulty(diff || 'normal');
        g.give('knife');
        for (const k of L.guns) g.give(k);
        S.ammo.b = L.b; S.items.bandage = L.bandage; S.items.dynamite = L.dynamite; S.max = L.max; S.horse = 1; S.armor = L.armor || 0;
        S.flags.wave = 1; S.flags.runner = 1; S.flags.deputy = 1;
        // (count the times the wall is lost: every retry that was not a death)
        let retries = 0;
        const retry0 = g.retry;
        g.retry = function () { retries++; return retry0.call(this); };
        S.stage = st;
        g.combat.clear(); g.chapter.enter(false);
        g.p.max = S.max; g.p.hp = S.max;
        g.teleport(from[0], from[1]);
        g.checkpoint();
        g.auto = true; g.autoSkill = skill;
        // g.S is replaced by a fresh copy on every retry: always read it through g
        const d0 = S.stats.deaths, p = g.p, C = g.combat;
        let t = 0, minHp = 99, worst = '', causes = [], wasDead = false;
        for (; t < 600 && g.S.stage === st && retries < 8; t += 0.05) {
          if (g.busy) { await turn(); continue; }
          if (!C.hot && !p.dead && !g.walk && C.alive('f') > 0) { const at = g.chapter.objective().at || from; g.goTo(at[0], at[1], { stop: 8 }); }
          window.__step(0.05, 1);
          if (!p.dead) minHp = Math.min(minHp, p.hp);
          if (p.dead && !wasDead) causes.push(`${g.deathBy}@${Math.round(t)}s/w${st === 24 ? g.S.flags.w24 || 1 : st === 27 ? g.S.flags.w27 || 1 : g.S.flags.wave || ''}`);
          wasDead = p.dead;
          if (p.dead) { worst = g.deathBy; await turn(); }
        }
        g.retry = retry0;
        for (let i = 0; i < 200 && g.busy; i++) await turn(); // (an ending, if the fight was the last one)
        const deaths = g.S.stats.deaths - d0;
        return { stage: st, won: g.S.stage !== st, deaths, walls: retries - deaths, secs: Math.round(t), minHp, causes: causes.join(' '), err: window.__error || null };
      }, [st, LOADOUT[st], FROM[st], skill, diff]);
      rows.push(res);
      console.log(JSON.stringify(res));
    }
  }
  const by = {};
  for (const r of rows) (by[r.stage] = by[r.stage] || []).push(r);
  console.log(`\n${skill}${diff ? ' / ' + diff : ''}: tries lost before winning (X = gave up after 8), and seconds`);
  for (const st of stages) console.log(`  stage ${st}: ${by[st].map((r) => (r.won ? r.deaths + r.walls : 'X')).join(' ')}    ${by[st].map((r) => r.secs + 's').join(' ')}`);
  if (errs.length) console.log(errs.slice(0, 5).join('\n'));
  await browser.close();
})();
