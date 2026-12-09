// Chapter two: THE MESA. Stages 18 to 28 on the same counter as chapter one, so a finished
// save rides straight on. Four fights, each harder than the last and each with something new:
// scatterguns at the depot, a Gatling at the windmill, plated spike drivers at the Sisters, and
// at the foot of the canyon wall, by night, powder men lighting fuses against a clock.
//
// chapter2(g, one) wraps chapter one's object: everything up to stage 17 is passed through to it.

import { PLACES, SPOT } from '../world/world.js';
import { KIND } from '../engine/particles.js';
import { DEEDS } from './game.js';
import { TUNE } from './combat.js';

const RED = [1, 0.32, 0.2], GREEN = [0.6, 1, 0.6];
const YARD = SPOT.yard, MILL = PLACES.windmill, SIS = PLACES.sisters, WALL = SPOT.wall;
const FIRST = 18, LAST = 28;
// Where the powder men mean to set their charges, along the foot of the wall, in the order they
// take them: the far end first (under their own gun), then the middle, then the end you come in by.
const SITES = [[360, -448], [360, -428], [360, -408], [360, -418], [360, -438]];
const BLOWN = 3; // this many charges, and the wall goes

// hour and sky of every stage
const ST = {
  18: { hour: 7.1, sky: 'clear' }, 19: { hour: 7.4, sky: 'clear' }, 20: { hour: 8.2, sky: 'clear' }, 21: { hour: 12.6, sky: 'dust' },
  22: { hour: 13.4, sky: 'clear' }, 23: { hour: 14.2, sky: 'cloudy' }, 24: { hour: 17.55, sky: 'clear' }, 25: { hour: 18.2, sky: 'clear' },
  26: { hour: 19.3, sky: 'clear' }, 27: { hour: 23.2, sky: 'clear' }, 28: { hour: 5.9, sky: 'mist' },
};
const CENTRE = { 19: YARD, 21: MILL, 24: SIS, 27: WALL };
const TIPS = [
  'A scattergun shows its cone before it fills it. Two barrels. After that he is a man holding a stick.',
  'The Gatling turns slower than you can run round it, and when it has talked it has to cool. Its shield hides the man from the front. Only from the front.',
  'A spike driver wears boiler plate on one arm. Lead rings off it. Let the maul come down where you are not: he is winded after, and open.',
  'A lit charge is a fuse and a decision. Walk onto it.',
  'Choose who you shoot. The nearest is not always the one that matters. The one kneeling at the wall is.',
  'Dot comes when she is whistled and carries you when the road is long. Let her.',
  'Bram will rivet iron into a hide vest. You will walk like a stove. You will also walk.',
];
const SHOUTS = ['Company property!', "That's the deputy!", 'Shrike pays double for that one!', 'Put them off the line!', 'You are trespassing!', 'CLEAR THE TRACK!'];
const TRAIL = [[20, 'Company men at the depot.'], [22, 'The Gatling at the windmill.'], [25, 'The pay wagon at the Sisters.'], [28, 'The west wall, by night.']];
// said once each, the first time one of them comes for you
const MEET = {
  scatter: 'A <b>scattergun</b> shows its cone first. Step out of it, or keep your distance: two barrels, then a long reload.',
  driver: 'A <b>spike driver</b>. Lead rings off his plate. Leave the ring before the maul lands, then shoot while he is <b>winded</b>.',
  sapper: 'A <b>powder man</b> has a charge to set at the wall. Stop him, or pull the fuse after.',
  crank: 'The <b>Gatling</b> shows its line, spins up, and then has to cool. Its shield only covers the front: go round.',
};

export function chapter2(g, one) {
  const land = g.land, C = g.combat, atmo = g.engine.atmo;
  const S = () => g.S, F = () => g.S.flags;
  const two = () => g.S.stage >= FIRST;
  let wantHour = null, shoutT = 0, lost = false, relief = false;

  const money = (n) => { g.give('money', n); g.sfx('pick'); };
  const item = (label, price, key, note) => ({ label, key, note: note ? `$${price}  ${note}` : `$${price}`, ok: S().money >= price, lack: S().money >= price ? null : '$' + price, price });
  const at = (id) => [g.npcs[id].x, g.npcs[id].z];
  const face = (x, z, tx, tz) => Math.atan2(-(tz - z), tx - x);
  const breath = () => { const p = g.p; p.hp = Math.min(p.max, p.hp + Math.ceil(p.max * 0.25)); g.float(p.x, p.y + 2.4, p.z, 'breath', GREEN); };

  // ------------------------------------------------------------------ the chapter begins
  // (straight after chapter one's last card; or, for a save that ended there, at Pike's door)
  async function begin() {
    one.ruin(); one.dismiss();
    g.boss = null;
    atmo.setWeather(ST[FIRST].sky, false);
    await g.lapse(ST[FIRST].hour, 4.5);
    await g.ui.card({ kick: 'Chapter two', title: 'THE MESA', lines: 'Morning. The street smells of wet ash and coffee.\nSilas Crowe is under a blanket outside the undertaker\'s.\nIn his coat there is a letter he did not write.', buttons: ['GO ON'] });
    g.stage(FIRST, 'Pike is at his door, reading something twice.');
  }
  one.after = begin;
  one.tips = () => (two() ? TIPS : null);

  // ------------------------------------------------------------------ what people say now
  const talk = {
    async pike(old) {
      const st = S().stage, f = F();
      if (st === 17) { await begin(); return talk.pike(old); }
      if (st === 18) {
        await g.say('pike', 'He had a letter on him. Not his own hand: Crowe made his mark with an X, and was proud of the X.');
        await g.say('pike', '"S.C. The valley is to be empty by the first of the month. Burn what will not sell. Payment on completion. C.S."\nA neat hand. A clerk\'s hand.');
        await g.say('pike', "And this morning there is a freight car on Ezra's siding that was not there last night, and men in bowler hats telling Ezra the depot belongs to the Territorial and Pacific.");
        await g.say('pike', 'Go and ask them what C.S. stands for. Take these. They did not come to talk either.');
        g.give('b', 18);
        g.stage(19, 'Company men at the DEPOT, south down the road.');
      } else if (st === 23) {
        if (!f.plat) {
          f.plat = 1;
          await g.say('pike', 'Tank Site Number Four. Sixty-one years, and I am a tank site.');
          await g.say('pike', 'The Sisters are two rocks on the old west road, a long ride out. If the powder men are not paid, maybe they do not climb. Men like that count their money before they light anything.');
          await g.say('pike', 'They will have track layers with them. Big men, with boiler plate strapped on. You do not shoot a man like that in the front. You let him swing, and you shoot what is left.');
          await g.say('pike', 'Bram says he can rivet iron into a hide vest, if you can stand the weight and the price. Here. Rounds, and a bandage.');
          g.give('b', 24); g.give('bandage', 1);
        }
        if ((await g.choose('pike', 'Say when, and we ride at dusk. Well. You ride.', [{ label: 'RIDE AT DUSK', key: 'go' }, { label: 'not yet', key: 'no', free: true }])) === 'go') {
          await g.lapse(ST[24].hour, 4.5);
          g.stage(24, 'Dusk. The pay wagon is at the SISTERS, west along the old road.');
        }
      } else await g.say('pike', st === 19 ? 'The depot. Ezra will not thank you for the holes.' : st <= 21 ? 'The windmill, east. Whatever has a crank on it, do not stand in front of it.' : st === 22 ? 'Search their wagon. Surveyors write everything down.' : st === 24 ? 'The Sisters. West. Not in the front, remember.' : st < LAST ? "Heron's people know that canyon. I only know the street." : "Tank Site Number Four is open for business. Coffee's on.");
    },
    async ezra(old) {
      const st = S().stage;
      if (st === 20) {
        await g.say('ezra', 'Thirty years I have kept this depot and nobody ever wanted it. Now I am evicted twice in one morning. Once by them, and once by you shooting at them.');
        await g.say('ezra', 'C.S. is Cornelius Shrike. Land agent, Territorial and Pacific. He signs for every car on this line. I never met a man he could not describe as an obstacle.');
        await g.say('ezra', 'The railroad means to go over the mesa. A locomotive drinks like a herd, and the only sweet water in forty miles belongs to this valley. No town, no water rights. That is what Crowe was for.');
        await g.say('ezra', 'There is a survey party staking the windmill this minute, east of here. At dawn they unloaded a thing with a crank on the side and a hopper on top. Six barrels. I counted.');
        await g.say('ezra', 'It turns slower than a man walks. I watched them try to follow a crow with it. Do not stand in front of it; walk round it. And after it talks, it has to cool.');
        await g.say('ezra', "Twelve dollars from the freight agent's cash box. He left in a hurry. And a bandage.");
        money(12); g.give('bandage', 1);
        g.stage(21, 'A <b>GATLING</b> at the windmill, east. It turns slowly, and then it has to cool. Go round it.');
      } else await g.say('ezra', st === 18 ? 'Go and see Pike. And tell him there are men on my siding who do not tip their hats.' : st === 19 ? 'They are in my yard. I am staying behind this door until one of you runs out.' : st === 21 ? 'East, the windmill. Walk round it.' : st < LAST ? 'Shrike signs for every car. One day he will sign for the wrong one.' : 'The telegraph says nothing at all. Best news it has carried this year.');
    },
    async odalys() { await g.say('odalys', S().stage < LAST ? 'She comes back with powder burns on the saddle. Whatever you are doing, the horse is in favour of it.' : 'The creek is still in its bed. So I still have a livery.'); },
    async bram(old) {
      const s = S();
      if (s.armor >= 2) return g.say('bram', 'Boiler plate over the heart. If it stops a maul, come and tell me. If it does not, do not trouble.');
      if (!s.armor) return g.say('bram', 'Get a hide vest off Hollis and I will rivet iron into it. I do not make vests. I make them worse to be shot in.');
      const k = await g.choose('bram', 'I can rivet boiler plate into that vest. Forty-five dollars. You will walk like a stove and thank me for it.', [item('PLATE THE VEST', 45, 'go', 'every wound 2 lighter'), { label: 'leave it', key: 'no', free: true }]);
      if (k === 'go') { s.money -= 45; s.armor = 2; g.sfx('deed'); g.toast('A <b>PLATED VEST</b>. Every wound is 2 lighter.'); }
    },
    async heron(old) {
      const st = S().stage, f = F();
      if (st === 26) {
        if (!f.heron2) {
          f.heron2 = 1;
          await g.say('heron', 'You stopped their pay. A man who is already paid does not need paying. That is a thing your people invented.');
          await g.say('heron', 'They are at the foot of the west wall now, with lamps and powder. Five places. If the wall goes into the creek, the water climbs to their mesa, and this valley is a dry road with graves on it.');
          await g.say('heron', 'A lit charge is only a fuse and a decision. Walk onto it and pull the fuse. Let three of them go, and the wall goes.');
          await g.say('runner', 'I am coming. Do not tell me the odds. I have seen you count.');
          await g.say('heron', 'Drink. It still tastes the way it should.');
          S().max += 2; g.p.max = S().max; g.p.hp = g.p.max;
          g.give('b', 16);
          g.sfx('use'); g.toast('2 more health.');
        }
        if ((await g.choose('heron', 'The moon is down by midnight. Say when.', [{ label: 'GO UP AT NIGHT', key: 'go' }, { label: 'not yet', key: 'no', free: true }])) === 'go') {
          await g.lapse(ST[27].hour, 4.5);
          g.stage(27, 'Night. The foot of the WEST WALL. Stop the powder men; pull every fuse you can reach.');
        }
      } else await g.say('heron', st < 26 ? 'The water is listening. So are we.' : st === 27 ? 'The west wall. The fuses. Go.' : 'The water still runs. Sit. Eat.');
    },
    async runner() { await g.say('runner', S().stage < 26 ? 'I count their fires from the ridge. More of them every night.' : S().stage < LAST ? 'The west wall. I will be at the south end, where I can see all of it.' : 'Next time, I choose where we fight.'); },
  };
  // from the first morning of this chapter the cast answers with these (Pike a stage early: he starts it)
  for (const id in talk) {
    const n = g.npcs[id], old = n.run;
    n.run = (...a) => (S().stage >= (id === 'pike' ? 17 : FIRST) ? talk[id](() => old(...a)) : old(...a));
  }

  // ------------------------------------------------------------------ things to read and open
  g.addThing({ x: SPOT.plat[0], z: SPOT.plat[1], r: 2.8, label: 'SEARCH THE WAGON', show: () => S().stage === 22, async run() {
    await g.say('', 'A plat of the whole valley, drawn in a neat hand. Sundown is not on it. Where the town stands it says only: TANK SITE NO. 4.');
    await g.say('', 'Pinned to it, an order:\n"Gannet. Pay wagon meets your powder crew at the Sisters, dusk, the 14th. Then the falls. Drop the west wall into the creek and turn the water up to the mesa. C.S."');
    await g.say('', 'Under the seat: two sticks of dynamite, a box of rounds, and twenty dollars of survey money.');
    g.give('dynamite', 2); g.give('b', 12); money(20);
    g.stage(23, 'Take the plat to Pike.');
  } });
  g.addThing({ x: SPOT.chest[0] + 0.9, z: SPOT.chest[1] + 1.3, r: 2.8, label: 'OPEN THE PAY CHEST', show: () => S().stage === 25, async run() {
    await g.say('', 'Sixty dollars, in company scrip and real silver. And a note, folded small, in the neat hand.');
    await g.say('', '"Gannet. Whether or not the pay arrives, the wall comes down tonight. You were paid in advance, and you know what I do with men who keep my money. C.S."');
    await g.say('', 'Far to the east, beyond the creek, a thread of smoke stands up from the tipis. Somebody is still watching.');
    money(60);
    g.stage(26, "Grey Heron's fire, east across the creek. They know that canyon in the dark.");
  } });
  g.addThing({ x: 24, z: 99.2, r: 2.4, label: 'READ', show: () => two(), async run() { await g.say('', 'Stencilled on the crate:\nT. & P. R.R.   SURVEY STORES\nHANDLE AS POWDER'); } });
  g.addThing({ x: MILL[0] - 10, z: MILL[1] + 6.2, r: 2.2, label: 'READ', show: () => S().stage >= 22, async run() { await g.say('', 'A stake with a green rag on it, and a tag:\nT. & P. R.R.   TANK SITE NO. 4\nTRESPASSERS WILL BE REMOVED'); } });

  // ------------------------------------------------------------------ the fights
  const party = (tag, list, o = {}) => list.map(([kind, x, z, more]) => C.spawn(kind, x, z, Object.assign({ group: tag }, o, more || {})));
  const hunting = () => ({ alert: 1, hunt: 1, state: 'chase', seen: [g.p.x, g.p.z], react: 0.2 });
  const CG = { tpl: 'cgun' }, CR = { tpl: 'crifle', post: 1 }; // gunmen and riflemen in company green
  function ally() {
    const n = g.npcs.runner;
    n.fighting = 1;
    C.spawn('scout', 372, -398, { team: 0, ent: n.ent, keep: 1, name: 'DAWN RUNNER', alert: 1 });
  }
  const FIGHT = {
    // the depot yard: the first scatterguns
    19: () => {
      party('f', [['scatter', 20, 101], ['scatter', 34, 105], ['gunman', 12, 104, CG], ['gunman', 28, 109, CG], ['thug', 16, 108], ['thug', 25, 103], ['rifle', 41, 100, CR]]);
      for (const [x, z] of [[21, 105.5], [33, 100.5]]) C.addKeg(x, z);
    },
    // the windmill: the Gatling, looking down the way you come
    21: () => {
      const gx = MILL[0] - 5, gz = MILL[1] + 5;
      C.addGatling(gx, gz, face(gx, gz, g.npcs.ezra.x, g.npcs.ezra.z), { group: 'f' });
      party('f', [['gunman', MILL[0] + 2, MILL[1], CG], ['gunman', MILL[0] - 10, MILL[1] - 3, CG], ['scatter', MILL[0] - 1, MILL[1] + 10], ['scatter', MILL[0] + 6, MILL[1] + 3], ['dyn', MILL[0] - 4, MILL[1] - 5], ['rifle', MILL[0] + 10.5, MILL[1] - 2.5, CR]]);
      for (const [x, z] of [[MILL[0] - 7.2, MILL[1] + 8.2], [MILL[0] + 3, MILL[1] - 4]]) C.addKeg(x, z);
    },
    // the Sisters: riders and the first spike drivers; then the outriders come back
    24: () => {
      C.addKeg(SIS[0] + 2.5, SIS[1] - 4.5);
      wave24(F().w24 || 1);
    },
    // the west wall, by night: the powder party under a Gatling's cover, then the foreman
    27: () => {
      C.sites = SITES.map(([x, z]) => ({ x, z }));
      C.blown = F().blown || 0;
      for (const [x, z] of [[364.5, -433], [365, -413]]) C.addKeg(x, z);
      ally();
      wave27(F().w27 || 1);
    },
  };
  function wave24(n) {
    if (n === 1) party('f', [['rider', SIS[0] + 12, SIS[1] - 14], ['rider', SIS[0] - 14, SIS[1] + 12], ['driver', SIS[0] - 3, SIS[1] + 4], ['driver', SIS[0] + 5, SIS[1] - 3], ['gunman', SIS[0] - 6, SIS[1] - 4, CG], ['gunman', SIS[0] + 7, SIS[1] + 5, CG], ['rifle', SIS[0] - 11.5, SIS[1] - 8, CR]]);
    else {
      g.give('b', 12);
      party('f', [['rider', SIS[0] - 62, SIS[1] - 6], ['rider', SIS[0] - 66, SIS[1] + 8], ['scatter', SIS[0] - 52, SIS[1]], ['dyn', SIS[0] - 56, SIS[1] + 5], ['driver', SIS[0] - 48, SIS[1] + 7]], hunting());
    }
  }
  function wave27(n) {
    // the gun sits at the north end of the bank and looks down the whole length of the wall
    const gx = 366, gz = -455.5, gyaw = face(gx, gz, 368, -400);
    if (n === 1) {
      C.addGatling(gx, gz, gyaw, { group: 'f' });
      party('f', [['sapper', 362, -452], ['sapper', 365, -450], ['sapper', 368, -452], ['sapper', 363, -456], ['gunman', 371, -424, CG], ['gunman', 374, -412, CG], ['scatter', 366, -418], ['scatter', 372, -439], ['rifle', 408, -430, CR]]);
    } else {
      C.spawn('gatling', gx, gz, { team: 2, yaw: gyaw, alert: 0 }); // (the gun is still standing there; nobody is left to turn it)
      const [boss] = party('f', [['gannet', 366, -450], ['driver', 371, -444], ['driver', 363, -442]], hunting());
      g.boss = boss;
      if (F().w27 === 2 && !F().belt) { F().belt = 1; g.give('b', 24); g.toast("A dead man's bandolier. <b>24 rounds.</b>"); }
      g.bark(boss, 'You are standing on company time.', RED, 1.4, 3.4);
    }
  }

  // ------------------------------------------------------------------ stages
  function setup(n, instant) {
    const st = ST[Math.min(n, LAST)];
    atmo.setWeather(st.sky, instant);
    if (instant) { g.S.hour = st.hour; wantHour = null; } else wantHour = st.hour;
    if (n !== LAST) one.dismiss(); // (on the last stage she is still standing beside you)
    lost = false; relief = false;
    g.boss = null;
    if (FIGHT[n]) FIGHT[n]();
  }

  const left = () => C.alive('f');
  const hunt = (text, to) => {
    const foes = C.foes().filter((a) => a.group === 'f');
    if (!foes.some((a) => a.alert)) return { text, at: to };
    const p = g.p, near = foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    return { text: `${foes.length} left.`, at: foes.length <= 2 && near ? [near.x, near.z] : null };
  };
  // at the wall the fuses come first: the objective points at whichever is nearest its end
  const wall = () => {
    const tally = `Wall: ${'#'.repeat(Math.max(0, BLOWN - C.blown))}${'-'.repeat(Math.min(BLOWN, C.blown))}`;
    let c = null;
    for (const o of C.charges) if (!c || o.fuse < c.fuse) c = o;
    if (c) return { text: `PULL THE FUSE. ${Math.ceil(c.fuse)} seconds.   ${tally}`, at: [c.x, c.z] };
    if (g.boss && !g.boss.dead) return { text: `FOREMAN GANNET.   ${tally}`, at: left() <= 2 ? [g.boss.x, g.boss.z] : null };
    const h = hunt('The foot of the WEST WALL, up the canyon. They work by lamplight.', WALL);
    return C.hot ? { text: `${h.text}   ${tally}`, at: h.at } : h;
  };
  function objective() {
    switch (g.S.stage) {
      case 17: return { text: 'Sundown is quiet. Pike is at his door, reading something twice.', at: at('pike') };
      case 18: return { text: 'Pike has a letter that Crowe did not write.', at: at('pike') };
      case 19: return hunt('Company men at the DEPOT, south down the road. Scatterguns among them.', YARD);
      case 20: return { text: 'The yard is quiet. Ezra has opened his door.', at: at('ezra') };
      case 21: return hunt('The windmill, east. A Gatling: go round it, and rush it while it cools.', MILL);
      case 22: return { text: 'Search the survey wagon.', at: SPOT.plat };
      case 23: return { text: 'Take the plat to Pike. Buy what you need; then ride at dusk.', at: at('pike') };
      case 24: return hunt(F().w24 === 2 ? 'Outriders, coming back up the road.' : 'The pay wagon at the SISTERS, west along the old road. Spike drivers guard it.', SIS);
      case 25: return { text: 'Open the pay chest.', at: [SPOT.chest[0] + 0.9, SPOT.chest[1] + 1.3] };
      case 26: return { text: "Grey Heron's fire, east across the creek.", at: at('heron') };
      case 27: return wall();
      default: return { text: 'The water still runs. Ride where you like.' };
    }
  }

  async function ending() {
    const s = g.S, st = s.stats, run = g.npcs.runner;
    await g.say('', 'Foreman Gannet lies at the foot of the wall he came to bring down. The creek goes on talking in the dark.');
    if (!run.down) await g.say('runner', 'He had this in his coat. I cannot read your writing. I can read that it is neat.');
    await g.say('', 'A telegraph form, already written out:\n"WALL DOWN. WATER TURNED. SEND THE GRADING CREWS. GANNET."\nAddressed to C. SHRIKE, END OF TRACK. It was never sent.');
    await g.say(run.down ? '' : 'runner', run.down ? 'Up on the mesa, a long way off, there is a line of small fires where the rails stop.' : 'End of track is up on the mesa. You can see their fires from the ridge. He will be waiting for that.');
    const k = await g.choose('', 'The form is in your hand.', [{ label: 'DELIVER IT YOURSELF', key: 'a' }, { label: 'BURN IT', key: 'b' }]);
    await g.say('', k === 'a' ? 'You fold it into your hat. It is the first thing you have owned in this valley that somebody will be sorry to receive.' : 'It burns green at the edges, the way company paper does. He will learn it the slow way, then.');
    const names = DEEDS.filter((d) => s.perks[d.id]).map((d) => d.name);
    one.dismiss();
    atmo.setWeather(ST[LAST].sky, false);
    await g.lapse(ST[LAST].hour, 4.5);
    await g.ui.card({ kick: 'Chapter two, complete', title: 'THE MESA', lines: `${st.kills} killed in all. ${st.shots ? Math.round((st.hits / st.shots) * 100) : 0}% of your shots found something. You died ${st.deaths} time${st.deaths === 1 ? '' : 's'} and got up again.\n${names.length ? 'They call you: ' + names.join(', ') + '.' : 'Nobody calls you anything yet.'}\n\nUp on the mesa, a man with a neat hand is waiting for a telegram.\nChapter three, END OF TRACK, is still to be written.`, buttons: ['RIDE ON'] });
    g.checkpoint();
  }
  // three charges went: the wall is in the creek, and the night starts again
  function lose() {
    if (lost) return;
    lost = true;
    g.shake(1.6); g.sfx('thunder', 30);
    g.run(async () => {
      await g.pause(900);
      // losing the wall counts like a death toward the offer of an easier try (never forced)
      g.cpDeaths = (g.cpDeaths || 0) + 1;
      const offer = g.cpDeaths >= 2 && g.difficulty !== 'easy';
      const easier = g.difficulty === 'hard' ? 'normal' : 'easy';
      const buttons = offer ? ['TRY AGAIN', 'TRY AGAIN, EASIER'] : ['TRY AGAIN'];
      const i = await g.ui.card({ kick: 'Three charges', title: 'THE WALL IS DOWN', lines: 'The west wall leans out, thinks about it, and goes into the creek.\nBy morning the water is climbing toward the mesa.\n\nYou get another try, from just before. A powder man on his knees is the one to shoot; a lit fuse is pulled by walking onto it.' + (offer ? `\n\nOr try it as a ${TUNE[easier].name.toLowerCase()}: the fuses burn longer and fewer of them shoot at once.` : ''), buttons });
      if (buttons[i] === 'TRY AGAIN, EASIER') { g.setDifficulty(easier); g.toast(`Now playing as a <b>${TUNE[easier].name}</b>. Change it any time in the ledger.`); }
      g.retry();
    });
  }
  function win() {
    const p = g.p, n = g.npcs.runner, a = C.actors.find((o) => o.ent === n.ent);
    n.down = !a || a.dead;
    one.dismiss();
    n.away = [n.x, n.z]; [n.x, n.z] = g.collide(p.x - 2.1, p.z + 1.6, 0.5);
    g.boss = null;
    g.stage(LAST, 'It is quiet at the wall.');
    g.run(ending);
  }

  function update(dt) {
    const s = g.S, p = g.p, st = s.stage, f = s.flags;
    if (wantHour !== null) {
      const d = (wantHour - s.hour + 24) % 24;
      if (d < 0.02 || d > 23.5) wantHour = null; else s.hour = (s.hour + Math.min(d, dt * Math.max(0.5, d * 0.6))) % 24;
    }
    shoutT -= dt;
    // a quiet checkpoint on the way in, so dying does not mean the whole ride again
    if (FIGHT[st] && !f['cp' + st] && !C.hot) {
      const c = CENTRE[st];
      if (c && Math.hypot(c[0] - p.x, c[1] - p.z) < 75) { f['cp' + st] = 1; g.checkpoint(); }
    }
    switch (st) {
      case 19:
        // the yard is not all of them: when it thins, three more come down the track from the east
        if (!relief && left() <= 2 && C.hot) {
          relief = true;
          g.toast('A handcar on the spur. <b>Three more.</b>');
          party('f', [['gunman', 58, 115, CG], ['scatter', 62, 118.5], ['gunman', 56, 121.5, CG]].map(([k, x, z, m]) => [k, ...g.collide(x, z, 0.6), m]), hunting());
        } else if (!left()) g.stage(20, 'The yard is quiet. Ezra has opened his door.');
        break;
      case 21: if (!left()) g.stage(22, 'The windmill turns on. Search their wagon.'); break;
      case 24:
        if (!left()) {
          if ((f.w24 || 1) < 2) { f.w24 = 2; breath(); g.toast('Outriders, coming back up the road. <b>More of them.</b>'); wave24(2); g.checkpoint(); }
          else g.stage(25, 'The road is quiet. Open the pay chest.');
        }
        break;
      case 27:
        if (C.blown >= BLOWN) { if (!p.dead) lose(); }
        else if (!left()) {
          if ((f.w27 || 1) < 2) {
            // the wall holds a little better than it looked: one blown charge at most is carried on
            f.w27 = 2; f.blown = C.blown = Math.min(C.blown, 1);
            breath(); g.toast('<b>FOREMAN GANNET</b>'); wave27(2); g.checkpoint();
          } else if (!C.charges.length) win();
        }
        break;
    }
    one.wild(dt);
  }

  // when one of them first sees you
  const alert1 = g.onAlert;
  g.onAlert = (a) => {
    if (!two()) return alert1 && alert1(a);
    if (MEET[a.kind]) g.hint(a.kind, MEET[a.kind]);
    if (a.k.ai === 'beast' || shoutT > 0) return;
    shoutT = 5;
    g.bark(a, a.k.boss ? 'I laid forty miles of this road. You are a pebble on it.' : SHOUTS[(Math.random() * SHOUTS.length) | 0], RED, 0.8, 2.2);
  };
  g.onCharge = (j) => {
    g.hint('charge', 'A charge is <b>lit</b>. Walk onto it and the fuse is pulled. Let three go, and the wall goes.');
    g.bark({ x: j.x, z: j.z }, 'FIRE IN THE HOLE', RED, 0.9, 2.2);
  };
  g.onBlown = (n) => {
    g.shake(1.2);
    if (n < BLOWN) g.toast(`<b>${n} of ${BLOWN}.</b> The wall is cracking.`);
  };

  // ------------------------------------------------------------------ the two chapters as one
  return {
    get frozen() { return two() ? false : one.frozen; },
    enter(isNew) { one.enter(isNew); if (two()) setup(g.S.stage, true); },
    onStage(n) { if (n >= FIRST) setup(n, false); else one.onStage(n); },
    leave() { one.leave(); },
    hideDot() { return one.hideDot(); },
    objective() { return g.S.stage >= 17 ? objective() : one.objective(); },
    update(dt) { if (two()) update(dt); else one.update(dt); },
    onKill(a) {
      if (!two()) return one.onKill(a);
      if (a.k.boss) g.bark(a, '...he said... the water was... paid for...', RED, 1.2, 3.2);
    },
    bossPhase(a) {
      if (!two()) return one.bossPhase(a);
      // Gannet, hurt: the rest of the powder crew comes down from the falls, and every place is fair again
      g.bark(a, 'BRING IT DOWN! ALL OF IT!', RED, 1.6, 3.5);
      g.toast('He is hurt. <b>More powder men</b>, from the falls.');
      for (let i = 0; i < 24; i++) g.particles.emit(KIND.ember, a.x + (Math.random() - 0.5) * 6, a.y + 1 + Math.random() * 2, a.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 2, 1.2);
      C.sites = SITES.map(([x, z]) => ({ x, z }));
      party('f', [['sapper', 367, -453], ['sapper', 371, -447], ['scatter', 364, -449]], hunting());
    },
    kick() { return two() ? 'Chapter two: the mesa' : one.kick(); },
    title() { return two() ? 'THE MESA' : one.title(); },
    journal() {
      const out = one.journal(), st = g.S.stage;
      if (st < 17) return out;
      for (const [until, text] of TRAIL) { out.push({ text, done: st >= until }); if (st < until) break; }
      return out;
    },
  };
}
