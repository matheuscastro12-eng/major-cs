// Porta de entrada das armas em 3D. O desenho, os materiais, as mãos e a animação moram em arsenal/.
import { disposeTree } from './environment.ts';
import { WeaponLibrary } from './arsenal/library.ts';
import type { Weapon3D, WeaponModelOptions } from './arsenal/library.ts';
import type { WeaponModelId } from './arsenal/specs.ts';

export { createStickerMaterial, createStickerTexture } from './stickers.ts';
export type { StickerTier, WeaponSticker } from './stickers.ts';
export type { ViewmodelCosmetics } from './cosmeticSkins.ts';
export { preloadWeaponModels } from './weaponModels.ts';
export { GRENADE_MODEL, STICKER_WEAPONS, WEAPON_MODEL_IDS, weaponFeel, weaponGrip } from './arsenal/specs.ts';
export type { GrenadeModelId, WeaponFeel, WeaponModelId } from './arsenal/specs.ts';
export type { ArsenalPart as WeaponPart, Slot } from './arsenal/kit.ts';
export { drawWeapon, WeaponLibrary } from './arsenal/library.ts';
export type { MaterialKey, Weapon3D, WeaponModelOptions } from './arsenal/library.ts';
export { cameraPunch, THROW_LEAD, ViewmodelRig } from './arsenal/viewmodel.ts';
export type { ViewmodelInput } from './arsenal/viewmodel.ts';

/** Arma avulsa com recursos próprios, para vitrine ou teste. */
export function createStandaloneWeapon(id: WeaponModelId, options?: WeaponModelOptions): Weapon3D & { dispose: () => void } {
  const library = new WeaponLibrary();
  const weapon = library.create(id, options);
  return {
    ...weapon,
    dispose() {
      disposeTree(weapon.group);
      library.dispose();
    },
  };
}
