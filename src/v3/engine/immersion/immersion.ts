// Fatia de imersão do save, igual na carreira de técnico e na solo.
import { createBackstagePhone } from './backstagePhone.ts';
import type { BackstagePhone, PhoneContext } from './backstagePhone.ts';
import { createHallOfFame, wearJersey } from './fragmovie.ts';
import type { HallOfFameState } from './fragmovie.ts';
import type { CareerGraffiti } from './graffiti.ts';
import type { PickemState } from './pickemArena.ts';
import { createStickerInventory } from './stickers.ts';
import type { StickerInventory } from './stickers.ts';
import type { ClubInfo } from '../../types.ts';

export interface ImmersionState {
  /** Vai direto na prop grafites do viewport 3D. */
  graffiti: CareerGraffiti[];
  stickers: StickerInventory;
  phone: BackstagePhone;
  pickem: PickemState;
  hall: HallOfFameState;
}

export interface CreateImmersionInput {
  phone: PhoneContext;
  /** Quem assina o primeiro sticker. */
  signature: string;
  color: string;
  club: Pick<ClubInfo, 'id' | 'name' | 'tag' | 'primaryColor' | 'secondaryColor'> | null;
}

export function createImmersion(input: CreateImmersionInput): ImmersionState {
  const hall = createHallOfFame();
  return {
    graffiti: [], stickers: createStickerInventory(input.signature, input.color), phone: createBackstagePhone(input.phone),
    pickem: { history: [] }, hall: input.club ? wearJersey(hall, input.club, input.phone.season) : hall,
  };
}
