// Things that want to kill you, sculpted. Coyotes share the horse's skeleton (and gait),
// drawn small; the men are the townsfolk figure in worse clothes.

import { Sculpt } from '../engine/sculpt.js';
import { FLAG } from '../engine/batch.js';
import { G } from '../engine/atlas.js';
import { srgb } from '../engine/math.js';
import { B } from './actors.js';
import { FAM } from './people.js';

const SOLID = FLAG.RAMP | FLAG.CONTOUR;

// A coyote in fur strokes: ' " ~ lying the way the coat runs, a dark saddle down the back, a
// pale throat and belly, tall ears and a brush of a tail with a black tip. Set coarser than a
// man, because it is drawn at less than half size: its glyphs stay as large as everyone else's.
export function coyote(hex = 0xa09484) {
  const s = new Sculpt(), fur = srgb(hex), pale = srgb(0xe8dcbc), dark = srgb(0x2e241c), rust = srgb(0xb0764a);
  const saddle = srgb(0x463c34);
  // a dark saddle down the back, grizzled flanks, a pale throat and underside
  const coatAt = (x, y, z, nx, ny) => (ny < -0.45 ? pale : y > 1.38 ? saddle : fur);
  const m = (bone, k = 0.12, color = fur, grain = 'axis', extra = {}) => ({ color, fam: FAM.fur, grain, flags: SOLID, bone, k, ...extra });
  // deep in the chest, tucked at the belly, low in the haunch
  s.capsule([-0.5, 1.26, 0], [0.4, 1.24, 0], 0.2, m(B.body, 0.2, coatAt));
  s.sphere([0.45, 1.22, 0], 0.3, m(B.body, 0.2, coatAt, [1, 0, 0]));
  s.sphere([-0.6, 1.25, 0], 0.23, m(B.body, 0.2, coatAt, [1, 0, 0]));
  s.cone([0.62, 1.36, 0], [0.98, 1.6, 0], 0.19, 0.14, m(B.neck, 0.15, (x, y, z, nx, ny) => (ny < -0.2 ? pale : fur)));
  s.sphere([1.05, 1.66, 0], 0.17, m(B.head, 0.06, fur, [1, 0, 0]));
  s.cone([1.1, 1.64, 0], [1.52, 1.5, 0], 0.11, 0.05, m(B.head, 0.05, pale));
  s.sphere([1.53, 1.5, 0], 0.055, m(B.head, 0, dark));
  // eyes: a yellow glint each side of the head
  for (const z of [0.15, -0.15]) s.sphere([1.16, 1.72, z], 0.04, { color: [1.0, 0.78, 0.3], glyph: G("'"), flags: FLAG.CONTOUR, bone: B.head, k: 0, emis: 0.3 });
  // ears: tall and pointed, rust with dark tips
  for (const z of [0.11, -0.11]) s.cone([1.0, 1.76, z], [0.94, 2.16, z * 1.4], 0.095, 0.012, m(B.head, 0.02, (x, y) => (y > 2.05 ? dark : rust)));
  // the brush: carried low, thick in the middle, dark at the tip, swinging
  const tail = (k, color) => m(B.tail, k, color, 'axis', { flags: SOLID | FLAG.SWAY, sway: 0.35 });
  s.cone([-0.88, 1.32, 0], [-1.18, 0.98, 0], 0.09, 0.16, tail(0.08, saddle));
  s.cone([-1.18, 0.98, 0], [-1.3, 0.62, 0], 0.16, 0.06, tail(0.05, (x, y) => (y < 0.74 ? dark : saddle)));
  for (const [z, u, l] of [[0.2, B.flU, B.flL], [-0.2, B.frU, B.frL]]) {
    s.cone([0.58, 1.15, z], [0.6, 0.62, z], 0.1, 0.065, m(u, 0.1));
    s.cone([0.6, 0.62, z], [0.6, 0.1, z], 0.065, 0.06, m(l, 0.02, rust));
    s.sphere([0.63, 0.06, z], 0.075, m(l, 0.02, dark));
  }
  for (const [z, u, l] of [[0.21, B.hlU, B.hlL], [-0.21, B.hrU, B.hrL]]) {
    s.cone([-0.6, 1.2, z], [-0.74, 0.66, z], 0.13, 0.07, m(u, 0.12));
    s.cone([-0.74, 0.66, z], [-0.68, 0.1, z], 0.065, 0.06, m(l, 0.02, rust));
    s.sphere([-0.65, 0.06, z], 0.075, m(l, 0.02, dark));
  }
  return s.bake({ res: 0.095, seed: 71 });
}

// how each kind of man is dressed (options for people.person)
export const LOOKS = {
  you0: { shirt: 0xe6dcc2, pants: 0x7a6248, bandana: 0xc8362c, hair: 0x2a2019 },
  you: { shirt: 0xe6dcc2, pants: 0x7a6248, bandana: 0xc8362c, hair: 0x2a2019, hat: 'wide', hatCol: 0x6a5238, gun: 1 },
  thug: { hat: 'wide', hatCol: 0x1c1816, shirt: 0x8a3428, pants: 0x4a3c30, bandana: 0x1c1816, blade: 1 },
  gunman: { hat: 'wide', hatCol: 0x2a201a, coat: 0x4a3a2e, shirt: 0x9a8a70, pants: 0x4a3c30, bandana: 0xb02c22, gun: 1, bandolier: 1 },
  rifle: { hat: 'wide', hatCol: 0x5a4832, coat: 0x6a5a44, shirt: 0x9a8a70, pants: 0x5a4a38, rifle: 1, beard: 0x3a2e24, bandolier: 2 },
  dyn: { hat: 'bowler', hatCol: 0x2e2824, shirt: 0xc0642c, pants: 0x4a3c30, apron: 0x2e2420, beard: 0x2a2019 },
  // Silas Crowe: a long black duster drawn in its own folds, silver conchos round his belt and hat
  crowe: { hat: 'wide', hatCol: 0x100e12, duster: 0x34303a, shirt: 0x6a1812, pants: 0x1c1a22, bandana: 0x6a1812, gun: 1, gun2: 1, hair: 0x100e12, conchos: 1 },
  // chapter two. The company's regulators dress alike: bowlers, and coats the green of a ledger.
  cgun: { hat: 'bowler', hatCol: 0x1e1c1a, coat: 0x34463e, shirt: 0xb8b09a, pants: 0x2a2826, bandana: 0x14120f, gun: 1, bandolier: 1 },
  crifle: { hat: 'bowler', hatCol: 0x1e1c1a, coat: 0x34463e, shirt: 0xb8b09a, pants: 0x2a2826, rifle: 1, beard: 0x4a3c30, bandolier: 2 },
  scatter: { hat: 'bowler', hatCol: 0x1e1c1a, coat: 0x4a3a2a, shirt: 0xb8b09a, pants: 0x2a2826, bandana: 0x34463e, rifle: 1, beard: 0x2a2019 },
  crank: { hat: 'bowler', hatCol: 0x1e1c1a, shirt: 0xb8b09a, pants: 0x2a2826, apron: 0x34463e, beard: 0x6a5a48 },
  // the track gangs: no coat, no hat, a leather apron, iron on one arm and a maul in the other hand
  driver: { shirt: 0x7c8690, pants: 0x2c2826, apron: 0x2a221c, hair: 0x18120e, beard: 0x18120e, skin: 0xa0704c, sledge: 1, plate: 1 },
  sapper: { hat: 'bowler', hatCol: 0x3a2e24, shirt: 0xc89a34, pants: 0x4a3c30, apron: 0x2e2420, bandana: 0x34463e },
  // Foreman Gannet: a red beard, a black coat, a hard hat he has never needed
  gannet: { hat: 'bowler', hatCol: 0x100e10, coat: 0x1a2024, shirt: 0xd8d0c0, pants: 0x18181c, hair: 0x9a3418, beard: 0x9a3418, skin: 0xc08a68, sledge: 1, plate: 1 },
};
