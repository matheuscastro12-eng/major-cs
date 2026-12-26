import { useId } from "react";
import type { ClubInfo } from "../types";

/** Cabelo curto, cacheado, boné e comprido: o banco não vira cinco vezes o mesmo boneco. */
const HAIR = [
  "M40 52C38 34 46 24 60 24s23 9 20 28c-2-7-5-11-9-13-6 2-16 2-23-1-4 3-7 8-8 14z",
  "M38 54c-5-6-5-15 0-20 1-7 8-13 14-12 5-4 14-3 17 1 7 0 13 6 13 13 4 6 3 13-1 18-1-6-3-11-7-14-8 3-20 3-28-1-4 3-7 8-8 15z",
  "M38 45c-1-14 9-23 22-23s23 9 22 23c-6-3-14-5-22-5s-16 2-22 5zM36 47c6-5 15-7 24-7s18 2 24 7c1 2 0 4-2 4-7-3-14-4-22-4s-15 1-22 4c-2 0-3-2-2-4z",
  "M37 72c-3-10-3-20-1-29 2-13 12-20 24-20s22 7 24 20c2 9 2 19-1 29-2 3-6 4-7 1 2-9 3-17 1-25-2-5-5-8-8-9-6 2-14 2-20-1-4 2-6 6-7 10-2 8-1 16 1 25-1 3-5 2-6-1z",
];
/** Faixa, banda, listras, divisa e metade: o desenho da camisa é do clube, e é sempre o mesmo. */
const PRINT = [
  "M0 116h120v7H0z",
  "M20 134l54-46 16 5-50 41z",
  "M34 90h7v44h-7zM79 90h7v44h-7zM18 96h6v38h-6zM96 96h6v38h-6z",
  "M0 104l60 26 60-26v9l-60 26L0 113z",
  "M60 86h60v48H60z",
];
const SHIRT = "M42 87c-7 5-15 7-24 10-10 4-14 14-16 37h116c-2-23-6-33-16-37-9-3-17-5-24-10L60 106z";
const pick = (seed: string, from: number) => [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % from;

/**
 * O jogador sem foto e quem ainda espera a sua: a camisa do clube, o headset e nenhum rosto. Desenhar um rosto que depois
 * vira outro confunde quem está vendo.
 */
export default function Bust({ nick, clubId, club, late }: { nick: string; clubId: string; club?: Pick<ClubInfo, "primaryColor" | "secondaryColor" | "accentColor">; late?: boolean }) {
  const id = useId(),
    main = club?.primaryColor ?? "#3a4757",
    second = club ? (club.secondaryColor === main ? club.accentColor : club.secondaryColor) : "#8a9bab",
    skin = `url(#${id}s)`;
  return (
    <svg className="drawn" data-late={late || undefined} viewBox="0 0 120 134" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id={id + "s"} x2="1">
          <stop stopColor="#0f1620" />
          <stop offset=".7" stopColor="#1c2734" />
          <stop offset="1" stopColor="#3a4b5e" />
        </linearGradient>
        <linearGradient id={id + "f"} x2="1">
          <stop stopOpacity=".55" />
          <stop offset=".55" stopOpacity=".18" />
          <stop offset="1" stopColor="#fff" stopOpacity=".12" />
        </linearGradient>
        <clipPath id={id + "c"}>
          <path d={SHIRT} />
        </clipPath>
      </defs>
      <g transform={pick(nick, 2) ? "translate(125 0) scale(-1 1)" : "translate(5 0)"}>
        <path fill={skin} d="M47 66v14c0 5-4 7-8 9l21 20 21-20c-4-2-8-4-8-9V66z" />
        <path opacity=".4" d="M47 71c6 9 20 9 26 0v6c-6 9-20 9-26 0z" />
        <g clipPath={`url(#${id}c)`}>
          <path fill={main} d={SHIRT} />
          <path fill={second} opacity=".9" d={PRINT[pick(clubId, PRINT.length)]} />
          <path fill={`url(#${id}f)`} d={SHIRT} />
          <path fill="none" stroke="#0006" strokeWidth="1.2" d="M26 94c4 13 5 26 4 40M94 94c-4 13-5 26-4 40" />
        </g>
        <path fill="none" stroke={second} strokeWidth="3.4" d="M41 88l19 19 19-19" />
        <path fill={skin} d="M60 28c-14 0-19 10-19 22s5 20 11 25c4 3 12 3 16 0 6-5 11-13 11-25s-5-22-19-22z" />
        <path fill="#0a0f16" d={HAIR[pick(nick + clubId, HAIR.length)]} />
        <path fill="none" stroke="#05080d" strokeWidth="5.4" strokeLinecap="round" d="M38 49C37 31 46 20 60 20s23 11 22 29" />
        <path fill="#05080d" d="M37.700 45h.6a4.200 4.200 0 0 1 4.200 4.200v9.600a4.200 4.200 0 0 1-4.200 4.200h-.6a4.200 4.200 0 0 1-4.200-4.200v-9.600a4.200 4.200 0 0 1 4.200-4.200zM81.700 45h.6a4.200 4.200 0 0 1 4.200 4.200v9.600a4.200 4.200 0 0 1-4.200 4.200h-.6a4.200 4.200 0 0 1-4.200-4.200v-9.600a4.200 4.200 0 0 1 4.200-4.200zM49.600 72a3.400 2.200 0 1 0 6.800 0 3.400 2.200 0 1 0-6.800 0z" />
        <path fill="none" stroke="#05080d" strokeWidth="2.200" strokeLinecap="round" d="M38 61c1 7 6 11 13 11" />
        {/* A luz vem de trás, na cor do metal da carta. */}
        <path fill="none" stroke="var(--metal, #aebdcb)" strokeOpacity=".65" strokeWidth="1.100" strokeLinecap="round" d="M62 17.400c13 1 22 12 22 30M86 48c1 4 1 8 0 12M79 87.500c7 4 14 6 23 9.500 10 4 14 14 16 37" />
      </g>
    </svg>
  );
}
