// Quem desenha o quê. `KARAMBIT` é a faca de quem comprou uma; `DEFUSER` é o alicate do desarme.
import { drawAk, drawGalil } from './ak.ts';
import { drawC4, drawGrenade, drawKarambit, drawKnife, drawPliers } from './gear.ts';
import type { Kit } from './kit.ts';
import { drawDeagle, drawGlock, drawMp9, drawUsp } from './pistols.ts';
import { drawFamas, drawM4A1S, drawM4A4 } from './rifles.ts';
import { drawAwp, drawSsg } from './snipers.ts';

export const ARSENAL = {
  'AK-47': drawAk,
  'M4A1-S': drawM4A1S,
  M4A4: drawM4A4,
  AWP: drawAwp,
  'SSG 08': drawSsg,
  Galil: drawGalil,
  FAMAS: drawFamas,
  MP9: drawMp9,
  'Desert Eagle': drawDeagle,
  'USP-S': drawUsp,
  'Glock-18': drawGlock,
  KNIFE: drawKnife,
  GRENADE_SMOKE: (k) => drawGrenade(k, 'SMOKE'),
  GRENADE_FLASH: (k) => drawGrenade(k, 'FLASH'),
  GRENADE_MOLOTOV: (k) => drawGrenade(k, 'MOLOTOV'),
  GRENADE_HE: (k) => drawGrenade(k, 'HE'),
  C4: drawC4,
  KARAMBIT: drawKarambit,
  DEFUSER: drawPliers,
} satisfies Record<string, (k: Kit) => void>;

export type ArsenalId = keyof typeof ARSENAL;
