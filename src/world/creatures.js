// Things that want to kill you, sculpted. Coyotes share the horse's skeleton (and gait),
// drawn small; the men are the townsfolk figure in worse clothes.

import { Sculpt } from '../engine/sculpt.js';
import { FLAG } from '../engine/batch.js';
import { RAMP } from '../engine/atlas.js';
import { srgb } from '../engine/math.js';
import { B } from './actors.js';

const SOLID = FLAG.RAMP | FLAG.CONTOUR;

export function coyote(hex = 0xb9966a) {
  const s = new Sculpt(), fur = srgb(hex), pale = srgb(0xe2d2b0), dark = srgb(0x3a2e24);
  const m = (bone, k = 0.12, color = fur) => ({ color, ramp: RAMP.HIDE, flags: SOLID, bone, k });
  s.capsule([-0.5, 1.2, 0], [0.45, 1.22, 0], 0.22, m(B.body, 0.2));
  s.sphere([0.52, 1.26, 0], 0.27, m(B.body, 0.2));
  s.sphere([-0.58, 1.22, 0], 0.23, m(B.body, 0.2));
  s.capsule([-0.3, 1.02, 0], [0.4, 1.04, 0], 0.13, m(B.body, 0.15, pale));
  s.cone([0.62, 1.36, 0], [1.0, 1.62, 0], 0.2, 0.15, m(B.neck, 0.15));
  s.sphere([1.05, 1.68, 0], 0.19, m(B.head, 0.06));
  s.cone([1.1, 1.66, 0], [1.5, 1.52, 0], 0.13, 0.055, m(B.head, 0.05, pale));
  s.sphere([1.52, 1.52, 0], 0.05, m(B.head, 0, dark));
  for (const z of [0.12, -0.12]) s.cone([1.0, 1.82, z], [0.94, 2.12, z * 1.4], 0.085, 0.02, m(B.head, 0.02));
  s.cone([-0.9, 1.3, 0], [-1.25, 1.05, 0], 0.1, 0.17, m(B.tail, 0.08));
  s.cone([-1.25, 1.05, 0], [-1.5, 0.82, 0], 0.17, 0.06, m(B.tail, 0.05, dark));
  for (const [z, u, l] of [[0.2, B.flU, B.flL], [-0.2, B.frU, B.frL]]) {
    s.cone([0.58, 1.15, z], [0.6, 0.62, z], 0.1, 0.06, m(u, 0.1));
    s.cone([0.6, 0.62, z], [0.6, 0.1, z], 0.055, 0.05, m(l, 0.02));
    s.sphere([0.63, 0.06, z], 0.07, m(l, 0.02, dark));
  }
  for (const [z, u, l] of [[0.21, B.hlU, B.hlL], [-0.21, B.hrU, B.hrL]]) {
    s.cone([-0.6, 1.2, z], [-0.74, 0.66, z], 0.13, 0.065, m(u, 0.12));
    s.cone([-0.74, 0.66, z], [-0.68, 0.1, z], 0.055, 0.05, m(l, 0.02));
    s.sphere([-0.65, 0.06, z], 0.07, m(l, 0.02, dark));
  }
  return s.bake({ res: 0.085, seed: 71 });
}

// how each kind of man is dressed (options for people.person)
export const LOOKS = {
  you0: { shirt: 0xe6dcc2, pants: 0x7a6248, bandana: 0xc8362c, hair: 0x2a2019 },
  you: { shirt: 0xe6dcc2, pants: 0x7a6248, bandana: 0xc8362c, hair: 0x2a2019, hat: 'wide', hatCol: 0x6a5238, gun: 1 },
  thug: { hat: 'wide', hatCol: 0x1c1816, shirt: 0x8a3428, pants: 0x4a3c30, bandana: 0x1c1816, blade: 1 },
  gunman: { hat: 'wide', hatCol: 0x2a201a, coat: 0x4a3a2e, shirt: 0x9a8a70, pants: 0x4a3c30, bandana: 0xb02c22, gun: 1 },
  rifle: { hat: 'wide', hatCol: 0x5a4832, coat: 0x6a5a44, shirt: 0x9a8a70, pants: 0x5a4a38, rifle: 1, beard: 0x3a2e24 },
  dyn: { hat: 'bowler', hatCol: 0x2e2824, shirt: 0xc0642c, pants: 0x4a3c30, apron: 0x2e2420, beard: 0x2a2019 },
  crowe: { hat: 'wide', hatCol: 0x100e12, coat: 0x1c1a22, shirt: 0x6a1812, pants: 0x1c1a22, bandana: 0x6a1812, gun: 1, gun2: 1, hair: 0x100e12 },
};
