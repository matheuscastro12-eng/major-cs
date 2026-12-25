import { td } from "../i18n";
import type { LiveUnit, UtilityId, WeaponId } from "../types";
import { ART } from "./weaponArt";

/**
 * Armas e equipamento da partida, com os desenhos do próprio CS2. Fica fora de CsIcons porque a capa do site usa
 * aquele arquivo e não precisa destes 40 KB.
 */
function Gear({ id, scale }: { id: string; scale: number }) {
  const [x, y, w, h, d] = ART[id];
  return (
    <svg className="gear" width={Math.round(w * scale * 10) / 10} height={Math.round(h * scale * 10) / 10} viewBox={`${x} ${y} ${w} ${h}`} fill="currentColor">
      <title>{td(id)}</title>
      <path d={d} />
    </svg>
  );
}

/** Todas na mesma escala: a AWP é mais comprida que a pistola, como no jogo. */
export const WeaponIcon = ({ weapon, scale = 0.5 }: { weapon: WeaponId; scale?: number }) => <Gear id={weapon} scale={scale} />;
/** `size` é a altura do desenho. */
export const UtilityIcon = ({ type, size = 14 }: { type: UtilityId; size?: number }) => <Gear id={type} scale={size / 31} />;
export const ArmorIcon = ({ armor, size = 14 }: { armor: LiveUnit["armor"]; size?: number }) => (armor === "none" ? null : <Gear id={armor} scale={size / 31} />);
export const C4Icon = ({ size = 14 }: { size?: number }) => <Gear id="c4" scale={size / 31} />;
export const DefuseKitIcon = ({ size = 14 }: { size?: number }) => <Gear id="kit" scale={size / 31} />;

/** Sinais do abate e da ficha, cheios para aguentar 14 px. */
const MARKS = {
  head: "M11 1.500C6 1.500 2.800 5 2.800 9.200c0 1.500-1 2.700-1.700 3.700-.4.600-.1 1.200.6 1.400l1.300.4v2.300c0 1.500 1.100 2.600 2.600 2.600h1.700V23h8.700v-5.600c2.600-1.600 4-4.400 4-7.700C20 4.700 16 1.500 11 1.500Zm1 3.500 1.100 2.900L16 9l-2.900 1.100L12 13l-1.100-2.900L8 9l2.900-1.100Z",
  wall: "M9 1h6v7.200H9ZM9 15.800h6V23H9ZM0 10h14l6 2-6 2H0Z",
  smoke: "M6.500 18.500a5 5 0 0 1-.6-9.950 6.500 6.500 0 0 1 12.400-.9A5.500 5.500 0 0 1 18 18.500ZM8 20.500h9v1.500H8Z",
  kill: "M10.900 1h2.200v3.100a8 8 0 0 1 6.800 6.800H23v2.200h-3.100a8 8 0 0 1-6.800 6.800V23h-2.200v-3.100a8 8 0 0 1-6.800-6.800H1v-2.200h3.100a8 8 0 0 1 6.800-6.800ZM12 6.200a5.800 5.800 0 1 0 0 11.600 5.800 5.800 0 0 0 0-11.600Zm0 3.600a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400Z",
  target: "M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22Zm0 3.500a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  skull: "M12 2a9 9 0 0 0-6 15.700V21h3v-2h2v2h2v-2h2v2h3v-3.300A9 9 0 0 0 12 2ZM8.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
} as const;
export const Mark = ({ name, size = 14, title }: { name: keyof typeof MARKS; size?: number; title?: string }) => (
  <svg className="gear" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden={title ? undefined : true}>
    {title && <title>{title}</title>}
    <path fillRule="evenodd" d={MARKS[name]} />
  </svg>
);
