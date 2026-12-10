// Chapter one: LEFT FOR DEAD. Seventeen stages, seven fights, and the people between them.
// Each fight has its own hour and sky; a stage is also a checkpoint.
// Chapter two (chapter2.js) carries on from stage 17 and borrows this one's cast and town.

import { PLACES, SPOT } from '../world/world.js';
import { KIND } from '../engine/particles.js';
import { DEEDS } from './game.js';

const EAST = 0, NORTH = Math.PI / 2, WEST = Math.PI, SOUTH = -Math.PI / 2;
const RED = [1, 0.32, 0.2], CREAM = [0.94, 0.88, 0.74];
const FORD = [228, 58], FALLS = [390, -432], CAMP = PLACES.camp, TIPIS = PLACES.tipis, CORRAL = [-100, -45], SACKS = [26, 126], STREET = [-44, 0];

// hour and sky of every stage
const ST = [
  { hour: 6.35, sky: 'mist' }, { hour: 6.5, sky: 'mist' }, { hour: 6.75, sky: 'mist' }, { hour: 7.6, sky: 'clear' },
  { hour: 8.2, sky: 'clear' }, { hour: 8.6, sky: 'clear' }, { hour: 9.4, sky: 'clear' }, { hour: 11.6, sky: 'cloudy' },
  { hour: 12.4, sky: 'dust' }, { hour: 13.2, sky: 'clear' }, { hour: 21.8, sky: 'clear' }, { hour: 22.6, sky: 'clear' },
  { hour: 7.25, sky: 'storm' }, { hour: 8.4, sky: 'drizzle' }, { hour: 16.3, sky: 'mist' }, { hour: 17.0, sky: 'clear' },
  { hour: 17.7, sky: 'clear' }, { hour: 18.05, sky: 'clear' },
];
const CENTRE = { 1: SACKS, 5: CORRAL, 8: STREET, 10: CAMP, 12: FORD, 14: FALLS };
const TIPS = [
  'A rifleman shows you the line before the bullet. When it goes white, be somewhere else.',
  'A gunman has six. Count them. Then walk up while he fumbles.',
  'Red kegs. Shoot one when they stand close to it. Not when you do.',
  'Come up behind one who has not seen you, and the knife makes no sound at all.',
  'A roll goes clean through a bullet. It does not go through a blast. Leave the ring.',
  'Hit one who has not seen you and it counts for more. Night helps.',
  'A rider marks the lane before the charge. Step off it and shoot as they pass.',
  'What you do, you become. Look in the ledger, under the [=].',
];
const SHOUTS = ['THERE!', "It's the dead one!", 'Crowe wants the boots!', 'Put them back in the ground!', 'You should have stayed dead!', 'GET THEM!'];

export function chapter1(g) {
  const land = g.land, C = g.combat, atmo = g.engine.atmo;
  const S = () => g.S, F = () => g.S.flags;
  let wantHour = null, boltT = 3, wildT = 25, shoutT = 0, extra = [];
  const api = { frozen: false };

  // ------------------------------------------------------------------ the cast
  const npc = (o) => g.addNpc(Object.assign({ run: () => talk[o.id]() }, o));
  npc({ id: 'ezra', name: 'EZRA QUILL', x: -16, z: 113.3, yaw: EAST, look: { hat: 'bowler', hatCol: 0x2c2c34, shirt: 0xd8d0c0, pants: 0x3a3a40, hair: 0x8a8a88 } });
  npc({ id: 'pike', name: 'SHERIFF PIKE', x: 11, z: -7.4, yaw: SOUTH, look: { hat: 'wide', hatCol: 0x2a2622, coat: 0x6a5a48, shirt: 0x8a7a62, pants: 0x3a3028, star: true, beard: 0x8a8a88, hair: 0x8a8a88, gun: 1 } });
  npc({ id: 'odalys', name: 'ODALYS VANE', x: -96, z: -7.0, yaw: SOUTH, look: { hat: 'wide', hatCol: 0x8a6a48, shirt: 0x6a7f96, pants: 0x5a4634, bandana: 0xc9a94e, skin: 0x9a6a48 } });
  npc({ id: 'bram', name: 'BRAM ASHDOWN', x: -78.4, z: -6.6, yaw: SOUTH, idle: 'work', look: { shirt: 0x8a4a3a, pants: 0x3a3028, apron: 0x2e2420, beard: 0x2a2019, hair: 0x2a2019, skin: 0xa87858 } });
  npc({ id: 'marisol', name: 'MARISOL CRANE', x: -44, z: -7.4, yaw: SOUTH, look: { dress: 0xa8324a, shirt: 0xa8324a, hair: 0x1a1210, skin: 0xb07a56 } });
  npc({ id: 'hollis', name: 'HOLLIS REED', x: -52, z: 7.4, yaw: NORTH, look: { hat: 'bowler', hatCol: 0x4a3a2a, shirt: 0xb89a50, apron: 0xd8d0c0, pants: 0x4a4038 } });
  npc({ id: 'doc', name: 'DOC AVERY', x: -3, z: 7.4, yaw: NORTH, look: { shirt: 0xe8e4da, coat: 0x2e2e36, pants: 0x2e2e36, hair: 0xc8c4bc, skin: 0xd0a888 } });
  npc({ id: 'heron', name: 'GREY HERON', x: TIPIS[0] + 3.2, z: TIPIS[1] + 2.4, yaw: WEST, show: () => S().stage >= 13, look: { shirt: 0xb08a58, pants: 0x8a6a48, hair: 0xa8a8a8, skin: 0x9a6648, bandana: 0x2f7f7a } });
  npc({ id: 'runner', name: 'DAWN RUNNER', x: TIPIS[0] - 3.4, z: TIPIS[1] + 3.0, yaw: EAST, show: () => S().stage >= 13, look: { shirt: 0xc9a060, pants: 0x7a5a3c, hair: 0x14100e, skin: 0x9a6648, bandana: 0xc98a2e, rifle: 1, bandolier: 1 } });

  const money = (n) => { g.give('money', n); g.sfx('pick'); };
  const item = (label, price, key, note) => ({ label, key, note: note ? `$${price}  ${note}` : `$${price}`, ok: S().money >= price, lack: S().money >= price ? null : '$' + price, price });

  // ------------------------------------------------------------------ what people say
  const talk = {
    async ezra() {
      const st = S().stage;
      if (st === 0) {
        await g.say('ezra', "Easy. Easy. I took you for a corpse the crows hadn't found yet.");
        await g.say('ezra', "Crowe's outfit rode through in the night. Seven of them. One was wearing a hat that didn't fit him and admiring a Peacemaker that wasn't his.");
        await g.say('ezra', "They left you your boots. From Silas Crowe that is very nearly a compliment.");
        await g.say('ezra', "Here. It's a skinning knife, not a weapon, but nobody has told the coyotes. They are at my mail sacks, east along the rail. Run them off and I'll find you something for it.");
        g.give('knife');
        g.stage(1, 'A skinning knife. <b>FIRE</b> swings it. <b>ROLL</b> takes you through the bite.');
      } else if (st === 1) await g.say('ezra', 'East along the rail. You will hear them before you see them.');
      else if (st === 2) {
        await g.say('ezra', 'Well. The mail thanks you, and so do I.');
        await g.say('ezra', 'A bandage, and three dollars the railroad owes me. Bind yourself up when it gets bad; it takes a moment, so pick the moment.');
        await g.say('ezra', "The sheriff's name is Pike. Straight up the road, the office past the bank. Tell them what Crowe took off you. Pike likes a list.");
        g.give('bandage', 1); money(3);
        g.stage(3, 'To SUNDOWN, north up the road.');
      } else await g.say('ezra', st >= 17 ? "They're saying a dead stranger shot Silas Crowe. I say I saw them first." : 'Trains run on time. Nothing else out here does.');
    },
    async pike() {
      const st = S().stage, f = F();
      if (st === 3) {
        await g.say('pike', "So you're what Ezra found by the rails. You look it.");
        await g.say('pike', "Silas Crowe. Took your horse, your gun and your hat, and I'd guess your name went with them, because nobody here knows it.");
        await g.say('pike', "I have one deputy and he is me. I can't pin a star on somebody holding a skinning knife.");
        await g.say('pike', 'Odalys Vane keeps the livery at the west end. Coyotes have been in her corral three nights running. She has a spare gun and no patience. Start there.');
        g.stage(4);
      } else if (st === 7) {
        await g.say('pike', 'A gun and a horse by breakfast. All right.');
        await g.say('pike', "Four of Crowe's are in front of the saloon this minute, deciding whether Marisol's porch is worth burning. They are armed, and I am sixty-one.");
        await g.say('pike', "Go and discourage them. I'll be right behind you. A good way behind. Here: a dozen rounds, on the county.");
        g.give('b', 12);
        g.stage(8, 'Four of them, outside the SALOON.');
      } else if (st === 9) {
        if (!f.deputy) {
          f.deputy = 1;
          await g.say('pike', 'Four. In my street, at noon, and you still standing.');
          await g.say('pike', "Raise your hand. Other one. You're a deputy of Sundown. It pays fifteen dollars and a burial.");
          money(15); g.give('b', 12);
          await g.say('pike', "One of them talked before the end. Crowe's camp is north-west, out past Boot Hill where the prairie starts. He's holding what he took off you. Worse, he's holding dynamite.");
          await g.say('pike', "Go at night. They can't see in the dark any better than you can, and they have a fire to stand in front of. Buy what you need first: Hollis for powder and lead, Doc Avery for holes.");
        }
        if ((await g.choose('pike', 'Say when, and I will wake you at dark.', [{ label: 'WAIT FOR DARK', key: 'go' }, { label: 'not yet', key: 'no', free: true }])) === 'go') {
          await g.lapse(ST[10].hour, 4.5);
          g.stage(10, "Night. Crowe's camp is north-west, past Boot Hill. Come at them from behind: a knife makes no sound.");
        }
      } else if (st === 15) {
        if (!f.ready) {
          f.ready = 1;
          await g.say('pike', "They're coming, then. Every one of them, and him.");
          await g.say('pike', "Marisol has rolled the kegs out into the street. Says if they want to burn the town they can start with themselves. Shoot a keg when Crowe's men stand near it.");
          if (f.runner) await g.say('runner', 'I have the east end. Nothing rides in behind you.');
          await g.say('pike', "Here. Twenty-four rounds and Doc's last two bandages.");
          g.give('b', 24); g.give('bandage', 2);
        }
        if ((await g.choose('pike', 'They will come out of the sun. Say when.', [{ label: 'LET THEM COME', key: 'go' }, { label: 'not yet', key: 'no', free: true }])) === 'go') {
          await g.lapse(ST[16].hour, 4);
          F().wave = 1;
          g.stage(16, 'SUNDOWN, AT SUNDOWN.');
        }
      } else if (st >= 17) await g.say('pike', 'Fifteen dollars and a burial, I said. You are making me a liar about the burial.');
      else await g.say('pike', st < 3 ? 'Do I know you?' : st < 7 ? 'Odalys Vane. The livery. West end.' : 'Still here? So are they.');
    },
    async odalys() {
      const st = S().stage;
      if (st === 4) {
        await g.say('odalys', 'Pike sent you. Pike sends me everything he does not want.');
        await g.say('odalys', "This was my husband's. It pulls left and it sticks one time in fifteen. He is dead, so you know how good it is.");
        await g.say('odalys', "They are in the corral out back right now. A whole pack, and a big yellow devil leading it. There's a grey mare in there I have grown fond of.");
        g.give('rusty'); g.give('b', 25);
        g.stage(5, 'A RUSTY .45. Hold <b>FIRE</b> to shoot the nearest. Tap one to choose. <b>LOAD</b> when you are dry.');
      } else if (st === 5) await g.say('odalys', 'Behind the barn. Go round. Mind the big one.');
      else if (st === 6) {
        await g.say('odalys', 'All of them? And the big one.');
        await g.say('odalys', 'The mare came in on her own before light. Lathered, no saddle, a cut rope round her neck. She got away from somebody.');
        await g.say('odalys', "...She's yours. Look at her looking at you. She knows.");
        await g.say('odalys', "I've been calling her Dot. Take her. Whistle and she comes. And eight dollars for the pack.");
        S().horse = 1; money(8);
        g.stage(7, 'DOT is yours again. Walk up and <b>RIDE</b>. <b>WHISTLE</b> from anywhere.');
      } else await g.say('odalys', st < 4 ? "If you are selling, I'm not buying." : 'She runs better for you than she ever stood for me.');
    },
    async bram() {
      const s = S();
      if (!s.guns.includes('rusty')) return g.say('bram', s.guns.includes('colt') ? "That's a proper gun. Nothing I can do for it but admire it." : 'Come back when you are carrying something I can fix.');
      if (F().trued) return g.say('bram', 'She will not stick now. Whether she hits anything is your affair.');
      const k = await g.choose('bram', "That cylinder is out of true. I can hear it from here. Ten dollars and it'll never stick again.", [item('TRUE THE CYLINDER', 10, 'go'), { label: 'leave it', key: 'no', free: true }]);
      if (k === 'go') { s.money -= 10; F().trued = 1; g.sfx('deed'); g.toast('The RUSTY .45 no longer jams.'); }
    },
    async marisol() {
      const s = S(), f = F();
      const k = await g.choose('marisol', s.stage < 3 ? 'You look like the desert chewed you and thought better of it.' : 'Sit. Nobody shoots anybody in here before noon.', [{ label: 'WHAT DO YOU KNOW', key: 'tip' }, item('BEANS AND COFFEE', 2, 'eat', '+5 health'), { label: 'go', key: 'no', free: true }]);
      if (k === 'tip') { const T = (api.tips && api.tips()) || TIPS; await g.say('marisol', T[(f.tip = ((f.tip || 0) % T.length) + 1) - 1]); }
      else if (k === 'eat') { s.money -= 2; g.p.hp = Math.min(g.p.max, g.p.hp + 5); g.sfx('use'); g.toast('+5 health'); }
    },
    async hollis() {
      for (;;) {
        const s = S();
        const opts = [item('12 ROUNDS', 4, 'b'), item('BANDAGE', 5, 'bandage', '+6 health'), item('DYNAMITE', 9, 'dynamite')];
        if (s.guns.includes('shotgun')) opts.push(item('6 SHELLS', 5, 's')); else opts.push(item('COACH GUN', 34, 'shotgun', 'two barrels, close work'));
        if (!s.armor) opts.push(item('HIDE VEST', 28, 'vest', 'every wound 1 lighter'));
        opts.push({ label: 'done', key: 'x', free: true });
        const k = await g.choose('hollis', `Lead, powder, and things that go round a hole. You have $${s.money}.`, opts);
        if (k === 'x') break;
        s.money -= opts.find((o) => o.key === k).price;
        if (k === 'b') g.give('b', 12); else if (k === 's') g.give('s', 6); else if (k === 'vest') s.armor = 1;
        else if (k === 'shotgun') { g.give('shotgun'); g.give('s', 8); } else g.give(k, 1);
        g.sfx('pick');
      }
    },
    async doc() {
      const p = g.p, f = F();
      if (p.hp >= p.max) return g.say('doc', 'Nothing wrong with you that I can charge for.');
      const free = !f.docFree;
      const k = await g.choose('doc', free ? 'Sit down before you fall down. First one is free. After that it is three dollars a hole.' : 'Three dollars a hole. Same as always.', [free ? { label: 'PATCH ME UP', key: 'go' } : item('PATCH ME UP', 3, 'go'), { label: 'later', key: 'no', free: true }]);
      if (k === 'go') { if (free) f.docFree = 1; else S().money -= 3; p.hp = p.max; g.sfx('use'); g.toast('Patched up.'); }
    },
    async heron() {
      const st = S().stage;
      if (st === 13) {
        await g.say('heron', 'You fight like someone who has already died once. It is a useful way to fight.');
        await g.say('heron', "Crowe's riders took eleven of our horses in the spring. We asked your sheriff. Your sheriff is sixty-one.");
        await g.say('heron', 'They keep the herd where the water falls, up the canyon to the north. Riflemen in the rocks. You will see the line before the bullet. Most people look at the line. Do not look. Move.');
        await g.say('heron', 'Take this. It belonged to a rider who stopped needing it. And drink this. It tastes the way it should.');
        g.give('rifle'); g.give('b', 16);
        S().max += 3; g.p.max = S().max; g.p.hp = g.p.max;
        await g.say('runner', "Clear the falls and I ride to Sundown with you. I want to see Crowe's face when the street shoots back.");
        g.stage(14, 'A WINCHESTER, and 3 more health. <b>SWAP</b> changes weapon.');
      } else await g.say('heron', st === 14 ? 'North, where the water falls. Move. Do not look.' : 'The horses came home by themselves. They knew the way; they only needed the door opened.');
    },
    async runner() {
      await g.say('runner', S().stage <= 14 ? 'The canyon trail, north. I will be listening for the shooting to stop.' : 'I said I would ride with you. I am not finished saying it.');
    },
  };

  // ------------------------------------------------------------------ small things to do
  g.addThing({ x: SPOT.well[0] + 2.2, z: SPOT.well[1], r: 2.6, label: 'DRINK', async run() {
    if (F().drank === S().stage) return g.say('', 'The bucket is still coming back up.');
    F().drank = S().stage; g.p.hp = Math.min(g.p.max, g.p.hp + 3); g.sfx('use');
    await g.say('', 'Cold, and it tastes of iron and rope. +3 health.');
  } });
  g.addThing({ x: 14.7, z: -8.2, r: 2.2, label: 'READ', async run() {
    await g.say('', 'WANTED\nSILAS CROWE\nfor arson, murder, and the theft of horses.\n$500. The town has $61.');
  } });
  g.addThing({ x: SPOT.grave[0], z: SPOT.grave[1] + 1.8, r: 2.4, label: 'READ', async run() { await g.say('', 'WALT WREN. "He was no trouble."\nThere is room on the stone for another name.'); } });
  g.addThing({ x: PLACES.church[0] + 6.6, z: PLACES.church[1] + 6.0, r: 4, label: 'RING THE BELL', async run() {
    g.sfx('bell'); g.bark({ x: PLACES.church[0], z: PLACES.church[1], y: land.heightAt(PLACES.church[0], PLACES.church[1]) + 12 }, 'BONG', CREAM, 2.4, 2.5);
    C.noise(g.p.x, g.p.z, 140);
    await g.say('', 'It carries a long way. Further than is wise, maybe.');
  } });
  g.addThing({ x: TIPIS[0] + 1.6, z: TIPIS[1] - 1.4, r: 2.6, label: 'REST BY THE FIRE', show: () => S().stage >= 14, async run() { g.p.hp = g.p.max; g.sfx('use'); await g.say('', 'Nobody asks you anything. You are whole again.'); } });
  g.addThing({ x: CAMP[0] + 4.6, z: CAMP[1] - 1.0, r: 3, label: 'OPEN THE STRONGBOX', show: () => S().stage === 11, async run() {
    await g.say('', 'A strongbox under the wagon seat. Inside: a Peacemaker with the initials filed off the grip, twenty-five dollars, and two sticks of dynamite.');
    await g.say('', 'And a note, in a neat hand:\n"S.C. Meet the riders at the ford at first light.\nThen SUNDOWN, AT SUNDOWN. Bring matches."');
    g.give('colt'); g.give('b', 24); g.give('dynamite', 2); money(25);
    await g.lapse(ST[12].hour, 4.5);
    g.stage(12, 'Your PEACEMAKER. Six rounds, and it does not stick. First light: the ford.');
  } });

  // ------------------------------------------------------------------ the fights
  const party = (tag, list, o = {}) => list.map(([kind, x, z, more]) => C.spawn(kind, x, z, Object.assign({ group: tag }, o, more || {})));
  const hunting = () => ({ alert: 1, hunt: 1, state: 'chase', seen: [g.p.x, g.p.z], react: 0.2 });
  const FIGHT = {
    1: () => party('f', [['coyote', 26, 124], ['coyote', 31, 128], ['coyote', 22, 129]]),
    5: () => party('f', [['coyote', -105, -48], ['coyote', -95, -51], ['coyote', -92, -42], ['coyote', -108, -40], ['alpha', -100, -53]]),
    8: () => party('f', [['thug', -48, -3], ['thug', -40, -2], ['gunman', -44, 2.5], ['gunman', -35, 3]]),
    10: () => {
      // they sit facing their fire, blind to the dark behind them; the rifleman keeps watch outward
      const at = (dx, dz, out) => ({ yaw: Math.atan2(dz * (out ? -1 : 1), -dx * (out ? -1 : 1)) });
      party('f', [[2.5, 3.5, 'gunman'], [-3, -2.5, 'gunman'], [-7, 8, 'gunman'], [6, -5, 'thug'], [-5.5, 4, 'thug'], [8, 5, 'dyn'], [-10, -9, 'rifle', 1]]
        .map(([dx, dz, kind, out]) => [kind, CAMP[0] + dx, CAMP[1] + dz, Object.assign(at(dx, dz, out), out ? { post: 1 } : {})]));
      for (const [x, z] of [[2.2, -3.2], [-4.6, 1.6], [0.6, 6.2]]) C.addKeg(CAMP[0] + x, CAMP[1] + z);
    },
    12: () => party('f', [['rider', 238, 48], ['rider', 247, 66], ['rider', 254, 55], ['gunman', 241, 59], ['gunman', 233, 68], ['dyn', 246, 60]]),
    14: () => {
      party('f', [['rifle', 385, -447, { post: 1 }], ['rifle', 399, -444, { post: 1 }], ['gunman', 392, -420], ['gunman', 383, -424], ['dyn', 390, -434], ['thug', 386, -412], ['thug', 394, -414]]);
      for (const [x, z] of [[388.5, -428], [394, -438]]) C.addKeg(x, z);
    },
    16: () => {
      for (const [x, z] of [[-70, 3.4], [-56, -3.4], [-30, 3.2], [-88, -3.2]]) C.addKeg(x, z);
      const pike = g.npcs.pike, run = g.npcs.runner;
      pike.fighting = 1;
      C.spawn('deputy', 4, -3, { team: 0, ent: pike.ent, keep: 1, name: 'PIKE', alert: 1 });
      if (F().runner) { run.fighting = 1; C.spawn('scout', 16, 3.5, { team: 0, ent: run.ent, keep: 1, name: 'DAWN RUNNER', alert: 1 }); }
      wave(F().wave || 1);
    },
  };
  function wave(n) {
    const h = hunting();
    if (n > 1) { g.give('b', 18); g.toast('Pike throws you a box of rounds.'); }
    if (n === 1) party('f', [['thug', -84, -2], ['thug', -88, 2.5], ['thug', -80, 3], ['gunman', -92, 0], ['gunman', -95, -3], ['gunman', -98, 3]], h);
    else if (n === 2) party('f', [['rider', 86, -2], ['rider', 96, 2.5], ['dyn', -86, 2], ['rifle', -96, -1], ['gunman', -90, -3], ['gunman', -92, 3.2]], h);
    else {
      const [boss] = party('f', [['crowe', -90, 0], ['gunman', -95, -3.2], ['gunman', -95, 3.2]], h);
      g.boss = boss;
      g.bark(boss, 'You. I buried you.', RED, 1.4, 3.4);
    }
  }
  // send the allies home: nobody is left fighting on a borrowed body
  function dismiss() {
    C.actors = C.actors.filter((a) => a.team !== 0);
    for (const id in g.npcs) { const n = g.npcs[id]; n.fighting = 0; n.ent.dis = 0; n.ent.hit = 0; if (n.away) { n.x = n.away[0]; n.z = n.away[1]; n.away = null; } }
  }
  function ruin() { for (const e of extra) { let i = g.world.fires.indexOf(e.f); if (i >= 0) g.world.fires.splice(i, 1); i = g.engine.lights.indexOf(e.l); if (i >= 0) g.engine.lights.splice(i, 1); } extra = []; }
  function burn(x, z, size) {
    const y = land.heightAt(x, z), f = { pos: [x, y + 0.2, z], size }, l = { pos: [x, y + 1.6, z], radius: 30 * size, color: [2.8, 1.2, 0.36], intensity: size, flicker: 0.45, seed: x };
    g.world.fires.push(f); g.engine.lights.push(l); extra.push({ f, l });
  }

  // ------------------------------------------------------------------ stages
  function setup(n, instant) {
    const st = ST[Math.min(n, ST.length - 1)];
    atmo.setWeather(st.sky, instant);
    if (instant) { g.S.hour = st.hour; wantHour = null; } else wantHour = st.hour;
    api.frozen = n === 16;
    if (n !== 17) dismiss();
    if (FIGHT[n]) FIGHT[n]();
  }
  api.enter = (isNew) => {
    ruin();
    g.boss = null;
    if (isNew) { const p = g.p; p.x = -62; p.z = 127; p.yaw = EAST; g.dot.x = CORRAL[0]; g.dot.z = CORRAL[1]; g.dot.yaw = 0.6; g.cam.yaw = -Math.PI / 2 - 0.5; }
    setup(g.S.stage, true);
    g.engine.cam.yaw = g.cam.yaw; g.engine.cam.pitch = g.cam.pitch; g.engine.cam.dist = g.cam.dist;
  };
  api.onStage = (n) => setup(n, false);
  api.leave = () => { ruin(); dismiss(); };
  api.hideDot = () => false;
  api.ruin = ruin; api.dismiss = dismiss;
  api.kick = () => 'Chapter one: left for dead';
  api.title = () => 'LEFT FOR DEAD';
  // the trail so far, for the ledger: [{ text, done }]
  const TRAIL = [[3, "Run the coyotes off Ezra's mail."], [7, 'Clear the corral for Odalys Vane.'], [9, "Four of Crowe's men, outside the saloon."], [12, "Crowe's camp, by night."], [13, 'The riders at the ford.'], [15, 'The herd at the falls.'], [17, 'Sundown, at sundown.']];
  api.journal = () => {
    const out = [], st = g.S.stage;
    for (const [until, text] of TRAIL) { out.push({ text, done: st >= until }); if (st < until) break; }
    return out;
  };

  const left = () => C.alive('f');
  const hunt = (text, at) => {
    const foes = C.foes().filter((a) => a.group === 'f');
    if (!foes.some((a) => a.alert)) return { text, at };
    const p = g.p, near = foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    return { text: `${foes.length} left.`, at: foes.length <= 2 && near ? [near.x, near.z] : null };
  };
  const at = (id) => [g.npcs[id].x, g.npcs[id].z];
  api.objective = () => {
    switch (g.S.stage) {
      case 0: return { text: 'Somebody is standing at the depot. Walk to them.', at: at('ezra') };
      case 1: return hunt('Coyotes at the mail sacks, east along the rail.', SACKS);
      case 2: return { text: 'Tell Ezra the coyotes are dead.', at: at('ezra') };
      case 3: return { text: 'Find Sheriff Pike, north up the road in SUNDOWN.', at: at('pike') };
      case 4: return { text: 'Odalys Vane, at the LIVERY, west end of the street.', at: at('odalys') };
      case 5: return hunt('The pack is in the corral behind the livery.', CORRAL);
      case 6: return { text: 'Tell Odalys the pack is dead.', at: at('odalys') };
      case 7: return { text: 'Pike wants you. Ride, if you like.', at: at('pike') };
      case 8: return hunt("Four of Crowe's men, outside the SALOON.", STREET);
      case 9: return { text: 'Report to Pike. Buy what you need; then wait for dark.', at: at('pike') };
      case 10: return hunt("Crowe's camp, north-west past Boot Hill. They have not seen you.", CAMP);
      case 11: return { text: 'Search the wagon.', at: [CAMP[0] + 4.6, CAMP[1] - 1.0] };
      case 12: return hunt('The ford, east of town, where the trail crosses the creek. Riders.', FORD);
      case 13: return { text: 'Smoke, east across the creek. Somebody watched that.', at: at('heron') };
      case 14: return hunt('The falls, up the canyon to the north. Riflemen in the rocks.', FALLS);
      case 15: return { text: 'The herd is running home. Ride for SUNDOWN. It is nearly time.', at: at('pike') };
      case 16: return g.boss && !g.boss.dead ? { text: 'SILAS CROWE.', at: left() <= 2 ? [g.boss.x, g.boss.z] : null } : hunt(`Hold the street. Wave ${F().wave || 1} of 3.`, null);
      default: return { text: 'Sundown is quiet. Ride where you like.' };
    }
  };

  async function ending() {
    const s = g.S, st = s.stats;
    await g.say('', 'Silas Crowe lies in the street he came to burn. The light goes gold, then red, then out.');
    await g.say('pike', g.npcs.pike.down ? 'Doc says I keep the leg. I never did get your name.' : 'Sixty-one years, and I have never once seen it done like that. I never did get your name.');
    const k = await g.choose('pike', '...', [{ label: 'I DO NOT REMEMBER IT', key: 'a' }, { label: 'NOBODY', key: 'b' }]);
    await g.say('pike', k === 'a' ? 'Then you will want a new one. This town owes you a few to choose from.' : "Nobody shot Silas Crowe. I'll put that on the telegraph and let them puzzle at it.");
    const names = DEEDS.filter((d) => s.perks[d.id]).map((d) => d.name);
    dismiss();
    await g.ui.card({ kick: 'Chapter one, complete', title: 'LEFT FOR DEAD', lines: `${st.kills} killed. ${st.shots ? Math.round((st.hits / st.shots) * 100) : 0}% of your shots found something. You died ${st.deaths} time${st.deaths === 1 ? '' : 's'} and got up again.\n${names.length ? 'They call you: ' + names.join(', ') + '.' : 'Nobody calls you anything yet.'}\n\nNext: chapter two, THE MESA.`, buttons: ['RIDE ON'] });
    if (api.after) await api.after(); // the next chapter, if there is one, starts here
  }

  api.update = (dt) => {
    const s = g.S, p = g.p, st = s.stage;
    // the clock runs forward to the stage's hour
    if (wantHour !== null) {
      const d = (wantHour - s.hour + 24) % 24;
      if (d < 0.02 || d > 23.5) wantHour = null; else s.hour = (s.hour + Math.min(d, dt * Math.max(0.5, d * 0.6))) % 24;
    }
    if (atmo.env.lightning > 0.5) { boltT -= dt; if (boltT <= 0) { boltT = 2.5 + Math.random() * 6; g.strike && g.strike(); g.sfx('thunder', 60 + Math.random() * 200); } }
    shoutT -= dt;
    // a quiet checkpoint on the way in, so dying does not mean the whole ride again
    if (FIGHT[st] && st !== 16 && !s.flags['cp' + st] && !C.hot) {
      const c = CENTRE[st];
      if (c && Math.hypot(c[0] - p.x, c[1] - p.z) < 75) { s.flags['cp' + st] = 1; g.checkpoint(); }
    }
    switch (st) {
      case 1: if (!left()) g.stage(2, 'Quiet again.'); break;
      case 5: if (!left()) g.stage(6, 'The pack is dead.'); break;
      case 8: if (!left()) g.stage(9, 'The street is yours.'); break;
      case 10: if (!left()) g.stage(11, 'The camp is silent. Search the wagon.'); break;
      case 12: if (!left()) g.stage(13, 'The ford is clear.'); break;
      case 14: if (!left()) { F().runner = 1; g.stage(15, 'The herd is loose and running for home.'); } break;
      case 16:
        if (!left()) {
          const f = F();
          if (f.wave < 3) { f.wave++; g.p.hp = Math.min(g.p.max, g.p.hp + Math.ceil(g.p.max * 0.25)); g.float(g.p.x, g.p.y + 2.4, g.p.z, 'breath', [0.6, 1, 0.6]); g.toast(f.wave === 3 ? '<b>SILAS CROWE</b>' : 'More of them. From both ends.'); wave(f.wave); g.checkpoint(); }
          else {
            for (const id of ['pike', 'runner']) { const n = g.npcs[id], a = C.actors.find((o) => o.ent === n.ent); n.down = !a || a.dead; }
            dismiss();
            // they walk up to you where you stand
            [['pike', 2.3, 0.9], ['runner', -2.1, 1.6]].forEach(([id, dx, dz]) => { const n = g.npcs[id]; n.away = [n.x, n.z]; [n.x, n.z] = g.collide(p.x + dx, p.z + dz, 0.5); });
            g.boss = null;
            g.stage(17, 'It is over.');
            g.run(ending);
          }
        }
        break;
    }
    api.wild(dt);
  };
  // coyotes in the open country, once you can shoot back
  api.wild = (dt) => {
    const p = g.p, st = g.S.stage;
    if (st >= 7 && st !== 16 && !C.hot && Math.hypot(p.x, p.z) > 150 && Math.hypot(p.vx, p.vz) > 3) {
      wildT -= dt;
      if (wildT <= 0) {
        wildT = 38 + Math.random() * 40;
        const ob = g.chapter.objective();
        if (!C.alive('wild') && !(ob.at && Math.hypot(ob.at[0] - p.x, ob.at[1] - p.z) < 130)) {
          const a = Math.atan2(p.vz, p.vx) + (Math.random() - 0.5) * 1.6, n = 2 + (Math.random() < 0.4 ? 1 : 0);
          for (let i = 0; i < n; i++) C.spawn('coyote', p.x + Math.cos(a) * 52 + i * 3, p.z + Math.sin(a) * 52 - i * 2, { group: 'wild' });
        }
      }
    }
    for (const a of C.actors) if (a.group === 'wild' && !a.alert && Math.hypot(a.x - p.x, a.z - p.z) > 170) { a.gone = 1; C.release(a.ent); }
  };
  // when one of them first sees you
  g.onAlert = (a) => {
    if (a.k.ai === 'beast' || shoutT > 0) return;
    shoutT = 5;
    g.bark(a, a.k.boss ? 'I left the boots as a kindness.' : SHOUTS[(Math.random() * SHOUTS.length) | 0], RED, 0.8, 2.2);
  };
  api.onKill = (a) => {
    if (a.k.boss) g.bark(a, '...the boots...', RED, 1.2, 3);
  };
  api.bossPhase = (a) => {
    g.bark(a, 'BURN IT. BURN ALL OF IT.', RED, 1.6, 3.5);
    g.toast('He is hurt. He is not finished.');
    burn(-62, 8.5, 1.5); burn(-84, -8.6, 1.3); burn(-27, 8.8, 1.1);
    for (let i = 0; i < 30; i++) g.particles.emit(KIND.ember, a.x + (Math.random() - 0.5) * 6, a.y + 1 + Math.random() * 2, a.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 2, 1.2);
    party('f', [['thug', 58, -2.5], ['thug', 62, 2.5], ['rider', 84, 0]], hunting());
    api.frozen = false; wantHour = 18.02; // and the sun finally goes
  };
  return api;
}
