// O quarto de quem está começando. É noite: a janela dá para a cidade, a bandeira do país está na parede, e o cartaz é da função
// que ele joga. Só cenário: tudo o que ele diz também está escrito ao lado.
import { memo, useId } from "react";
import type { PlayerRole } from "../../../types";
import { fnv1a } from "../../academyFace";
import { Icon } from "../../CsIcons";
import { FLAGS } from "../../flags";
import { ART } from "../../weaponArt";

/** O que está no cartaz de cada função: a arma e a inclinação dela. */
const POSTER: Record<PlayerRole, { gear?: string; scale: number }> = {
  IGL: { scale: 1 },
  AWP: { gear: "AWP", scale: 1.12 },
  ENTRY: { gear: "AK-47", scale: 1.32 },
  LURKER: { gear: "M4A1-S", scale: 1.1 },
  ANCHOR: { gear: "molotov", scale: 2.3 },
};
/** A janela. */
const [WX, WY, WW, WH] = [376, 104, 166, 236];

/** Os prédios da janela, sempre os mesmos para o mesmo país. */
function skyline(code: string) {
  let seed = fnv1a(code);
  const next = (n: number) => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
    return seed % n;
  };
  const row = (from: number, tall: number, wide: number) => {
    const all: { x: number; w: number; h: number; tip: number }[] = [];
    for (let x = WX - next(12); x < WX + WW; ) {
      const w = wide + next(14);
      all.push({ x, w, h: from + next(tall), tip: next(5) });
      x += w + next(5);
    }
    return all;
  };
  const far = row(46, 62, 16),
    near = row(22, 58, 22),
    base = WY + WH;
  return {
    far: far.map(({ x, w, h }) => `M${x} ${base}V${base - h}h${w}V${base}Z`).join(""),
    near: near.map(({ x, w, h, tip }) => `M${x} ${base}V${base - h}h${w}V${base}Z${tip ? "" : `M${x + w / 2 - 1} ${base - h}v-16h2v16Z`}`).join(""),
    lit: near.flatMap(({ x, w, h }) =>
      Array.from({ length: Math.floor(w / 7) * Math.floor(h / 10) }, (_, i) => {
        const across = Math.floor(w / 7);
        return next(5) < 2 ? `M${x + 3 + (i % across) * 7} ${base - h + 5 + Math.floor(i / across) * 10}h3v4h-3Z` : "";
      })).join(""),
  };
}

function Room({ code, role, glow }: { /** País, em duas letras. */ code: string; role: PlayerRole; /** Cor da cadeira: a do clube depois que ele assina. */ glow: string }) {
  const id = useId(),
    { far, near, lit } = skyline(code),
    { gear, scale } = POSTER[role],
    art = gear ? ART[gear] : null,
    url = (name: string) => `url(#${id}${name})`;
  return (
    <svg className="cam-room" viewBox="0 0 560 640" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "w"} x2="0" y2="1"><stop stopColor="#1f2b3c" /><stop offset="1" stopColor="#0d131c" /></linearGradient>
        <linearGradient id={id + "s"} x2="0" y2="1"><stop stopColor="#0c1a33" /><stop offset=".56" stopColor="#24507a" /><stop offset=".86" stopColor="#c7764a" /><stop offset="1" stopColor="#e39a5c" /></linearGradient>
        <linearGradient id={id + "c"} x2="0" y2="1"><stop stopColor="#26313f" /><stop offset="1" stopColor="#10161f" /></linearGradient>
        <linearGradient id={id + "f"} x2="1"><stop stopColor="#fff" stopOpacity=".12" /><stop offset=".22" stopOpacity=".16" /><stop offset=".45" stopColor="#fff" stopOpacity=".1" /><stop offset=".72" stopOpacity=".2" /><stop offset="1" stopColor="#fff" stopOpacity=".04" /></linearGradient>
        <radialGradient id={id + "l"} cx=".5" cy="1" r=".75"><stop stopColor="#8fc1ff" stopOpacity=".2" /><stop offset="1" stopColor="#8fc1ff" stopOpacity="0" /></radialGradient>
        <clipPath id={id + "k"}><path d={`M${WX} ${WY}h${WW}v${WH}h${-WW}Z`} /></clipPath>
      </defs>
      <path d="M0 0H560V640H0Z" fill={url("w")} />

      {/* janela, com a luz dela na parede */}
      <path d={`M${WX} ${WY}L${WX - 190} 640H${WX + 40}L${WX + WW} ${WY + WH}Z`} fill="#ffb27a" opacity=".045" />
      <g clipPath={url("k")}>
        <path d={`M${WX} ${WY}h${WW}v${WH}h${-WW}Z`} fill={url("s")} />
        <path d="M398 132h1.6v1.6h-1.6ZM432 118h1.6v1.6h-1.6ZM470 146h1.6v1.6h-1.6ZM505 124h1.6v1.6h-1.6ZM448 172h1.6v1.6h-1.6ZM523 170h1.6v1.6h-1.6ZM414 186h1.6v1.6h-1.6Z" fill="#dbe8ff" opacity=".8" />
        <path d={far} fill="#1c3350" opacity=".85" />
        <path d={near} fill="#0c1521" />
        <path d={lit} fill="#ffcf7d" />
      </g>
      <path d={`M${WX} ${WY}h${WW}v${WH}h${-WW}ZM${WX + WW / 2} ${WY}v${WH}M${WX} ${WY + 92}h${WW}`} fill="none" stroke="#3b4a5e" strokeWidth="6" />
      <path d={`M${WX - 12} ${WY + WH + 3}h${WW + 24}v9h${-WW - 24}Z`} fill="#46566c" />

      {/* a bandeira do país, presa com fita */}
      <g transform="translate(20 122) rotate(-2.4)">
        <g key={code} className="cam-flag">
          <svg width="162" height="108" viewBox="0 0 30 20">
            {FLAGS[code]?.map(([d, color, line], i) => <path key={i} d={d} fill={line ? "none" : color} stroke={line ? color : undefined} strokeWidth={line} />)}
          </svg>
          <path d="M0 0H162V108H0Z" fill={url("f")} />
          <path d="M-7 -4l18 -5l3 10l-18 5ZM150 -9l18 5l-3 10l-18 -5Z" fill="#d9d2b8" opacity=".85" />
        </g>
      </g>

      {/* a prateleira: um lugar vazio no meio, para o primeiro troféu */}
      <path d="M14 306H172V313H14Z" fill="#5b4433" />
      <path d="M14 313H172V317H14Z" fill="#35271d" />
      <path d="M24 306V274H33V306ZM35 306V270H42V306ZM44 306V278H54V306Z" fill="#6f8296" />
      <path d="M35 306V270H42V306Z" fill="#b7553a" />
      <path d="M142 306L139 288H161L158 306Z" fill="#a8b4c2" />
      <path d="M150 289C147 276 139 272 134 273C136 283 143 288 150 289ZM150 289C149 272 156 264 163 263C165 275 158 287 150 289ZM150 289C146 279 148 266 151 260C156 268 155 281 150 289Z" fill="#3f8a5a" />

      {/* o cartaz da função */}
      <g transform="translate(24 342) rotate(1.6)">
        <g key={role} className="cam-poster">
          <path d="M0 0H112V152H0Z" fill="#d8dfe7" />
          <path d="M0 118H112V152H0Z" fill="#1b2532" />
          <path d="M0 114H112V118H0Z" fill="#ed6b34" />
          {art ? (
            <path d={art[4]} fill="#1b2532" transform={`translate(56 58) rotate(${gear === "molotov" ? 14 : -38}) scale(${scale}) translate(${-(art[0] + art[2] / 2)} ${-(art[1] + art[3] / 2)})`} />
          ) : (
            <path d="M22 26L36 40M36 26L22 40M78 78L92 92M92 78L78 92M84 30a8 8 0 1 0 .01 0M30 74a8 8 0 1 0 .01 0M44 34C58 30 66 32 74 36M34 70C40 58 58 60 74 82M66 82H75V73" fill="none" stroke="#1b2532" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          )}
          <g transform="translate(45 124)" color="#f2f5f8"><Icon name={role} size={22} /></g>
        </g>
      </g>

      {/* a cadeira */}
      <path d="M100 640L118 486Q110 428 132 398Q154 372 204 368H356Q406 372 428 398Q450 428 442 486L460 640Z" fill={url("c")} />
      <path d="M124 640L140 488Q132 436 150 410M436 640L420 488Q428 436 410 410" fill="none" stroke={glow} strokeWidth="7" strokeLinecap="round" />
      <path d="M0 0H560V640H0Z" fill={url("l")} />
    </svg>
  );
}
export default memo(Room);
