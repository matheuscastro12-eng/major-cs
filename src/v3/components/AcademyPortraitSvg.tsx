import { memo, useId, useMemo } from "react";
import type { ReactNode } from "react";
import type { RealClub } from "../data/realTeams";
import type { HeadsetStyle, SoloAppearance } from "../engine/solo/types";
import { drawnFace } from "./academyFace";

/** Meia-largura em têmpora, maçã, mandíbula e queixo, e a altura do queixo. */
const FACES = [
  { t: 36, c: 35, j: 25, q: 11, y: 128 },
  { t: 36, c: 36, j: 30, q: 15, y: 126 },
  { t: 35, c: 33, j: 22, q: 8, y: 130 },
  { t: 37, c: 37, j: 28, q: 13, y: 125 },
  { t: 34, c: 34, j: 27, q: 14, y: 130 },
  { t: 36, c: 34, j: 24, q: 12, y: 126 },
];
/** base, sombra, luz, lábio */
const SKINS = [
  ["#f2cdb3", "#d29f82", "#ffe3d0", "#bd7365"],
  ["#e9bc9a", "#c48d6b", "#fbd9bd", "#b0695a"],
  ["#dca982", "#b27c58", "#f2c8a4", "#a05f4e"],
  ["#cb9469", "#9d6a45", "#e5b48a", "#8f5141"],
  ["#b57d55", "#875634", "#d29d74", "#7f4638"],
  ["#99643f", "#6e4327", "#b98159", "#6f3a2f"],
  ["#7a4c30", "#53311d", "#996847", "#5f3029"],
  ["#5d3a28", "#3d2418", "#7b523b", "#4c2823"],
];
/** base, brilho */
const HAIRS = [
  ["#17161a", "#3d3c47"],
  ["#2b1d17", "#574034"],
  ["#4a2f20", "#7b563d"],
  ["#74502f", "#a87d50"],
  ["#b38a50", "#dcb980"],
  ["#7c3a22", "#b2603c"],
  // Só para quem escolhe: platinado e azul
  ["#c3c9d1", "#f4f6f8"],
  ["#1f5fae", "#5aa6ea"],
];
const SIDES =
  "M43 82C38 52 47 30 80 29C113 30 122 52 117 82L112 82C113 68 111 60 107 54L53 54C49 60 47 68 48 82Z";
/** Frente do cabelo, por cima da testa. `side` pinta a lateral raspada; `back` desce atrás do rosto. */
const CUTS: {
  front: string;
  shine?: string;
  side?: number;
  back?: string;
  /** Nó do coque, por cima do arco do headset. */
  knot?: string;
  /** Aba do boné: a frente deixa de ser cabelo e vira pano. */
  visor?: string;
}[] =
  [
    // máquina baixa
    {
      front:
        "M44 72C40 46 54 28 80 28C106 28 120 46 116 72C114 60 110 53 103 50C90 46 70 46 57 50C50 53 46 60 44 72Z",
      side: 0.55,
    },
    // risca lateral
    {
      front:
        "M42 74C36 44 50 21 82 21C112 21 124 44 118 74C115 62 112 55 107 51C93 52 74 48 63 38C60 47 52 54 48 58C45 62 43 67 42 74Z",
      shine: "M66 33C78 26 96 27 107 40",
    },
    // topete alto
    {
      front:
        "M46 62C44 48 46 38 50 34C52 20 74 12 96 16C112 19 119 34 114 62C111 54 108 50 103 48C90 45 70 45 57 49C51 52 48 56 46 62Z",
      shine: "M58 32C70 20 88 19 102 27",
      side: 0.6,
    },
    // franja reta
    {
      front:
        "M42 80C36 46 50 22 80 22C110 22 124 46 118 80C116 70 115 64 112 60L104 63L98 58L90 63L82 58L73 63L65 58L57 63L48 60C45 64 43 70 42 80Z",
      shine: "M56 40C68 29 92 29 104 40",
    },
    // cacheado
    {
      front:
        "M44 74C36 68 37 58 41 54C36 46 42 36 49 36C50 26 62 21 69 25C76 17 90 18 95 25C104 21 115 28 113 37C122 41 124 50 119 56C123 62 121 70 116 74C115 65 112 60 108 57C102 60 98 55 93 54C87 58 81 53 76 54C70 58 64 53 60 56C52 58 47 64 44 74Z",
      shine: "M56 41C60 34 66 34 70 38M82 32C88 28 95 31 97 37",
    },
    // moicano curto
    {
      front:
        "M58 52C54 36 60 16 80 15C100 16 106 36 102 52C95 47 88 46 80 46C72 46 65 47 58 52Z",
      shine: "M70 27C76 22 85 22 91 28",
      side: 0.42,
    },
    // comprido até a nuca
    {
      front:
        "M41 92C33 52 46 21 80 21C114 21 127 52 119 92C118 72 112 58 98 47C90 42 84 38 81 33C76 43 58 48 50 62C45 71 43 80 41 92Z",
      shine: "M55 45C62 34 72 30 78 29M88 31C100 34 108 43 111 53",
      back: "M38 84C32 36 54 18 80 18C106 18 128 36 122 84L124 134C112 140 104 138 100 132L60 132C56 138 48 140 36 134Z",
    },
    // degradê com volume
    {
      front:
        "M47 60C44 40 54 23 78 22C104 20 118 36 113 60C110 55 107 52 104 50C98 52 92 46 84 48C76 51 68 46 56 51C52 53 49 56 47 60Z",
      shine: "M58 36C70 28 88 27 102 35",
      side: 0.5,
    },
    // espetado
    {
      front:
        "M44 70C41 54 43 44 47 40L45 29L57 31L60 19L71 25L79 13L88 24L100 17L103 30L115 28L113 40C118 46 119 56 116 70C114 60 110 54 104 51L96 55L88 49L79 55L70 49L61 55L54 52C49 56 46 62 44 70Z",
      shine: "M60 37L70 30M84 30L95 35",
    },
    // penteado para trás
    {
      front:
        "M45 70C40 46 52 23 80 22C108 23 120 46 115 70C112 56 106 46 98 42C86 38 74 38 62 42C54 46 48 56 45 70Z",
      shine: "M60 37C64 30 68 28 72 27M80 34L81 25M100 37C97 31 93 28 88 27",
    },
    // repartido no meio
    {
      front:
        "M41 84C35 48 50 22 80 22C110 22 125 48 119 84C117 66 108 54 96 48C88 44 82 39 80 33C78 39 72 44 64 48C52 54 43 66 41 84Z",
      shine: "M54 46C60 36 68 31 74 30M106 46C100 36 92 31 86 30",
    },
    // crespo volumoso
    {
      front:
        "M42 72C33 62 32 46 40 37C42 22 60 11 80 12C100 11 118 22 120 37C128 46 127 62 118 72C116 62 111 55 105 52C90 47 70 47 55 52C49 55 44 62 42 72Z",
      shine: "M52 37C58 28 66 24 74 23M88 23C97 25 103 29 107 36",
    },
    // coque: o cabelo puxado para cima e o nó no alto
    {
      front:
        "M45 72C40 47 53 27 80 26C107 27 120 47 115 72C111 58 105 49 97 45C86 41 74 41 63 45C55 49 49 58 45 72Z",
      shine: "M58 42C64 34 71 30 77 29M102 42C96 34 89 30 83 29",
      knot: "M80 9C90 9 96 15 96 21.5C96 28 90 34 80 34C70 34 64 28 64 21.5C64 15 70 9 80 9Z",
    },
    // boné: a cor é a do clube
    {
      front: "M41 64C36 30 52 13 80 13C108 13 124 30 119 64C116 52 100 47 80 47C60 47 44 52 41 64Z",
      side: 0.6,
      visor: "M36 60C38 49 57 43 80 43C103 43 122 49 124 60C125 66 119 68 112 65C103 61 92 59 80 59C68 59 57 61 48 65C41 68 35 66 36 60Z",
    },
  ];
/** Sobrancelha esquerda; a direita é o espelho. */
const BROWS = [
  "M52 69Q61 64 72 68",
  "M52 67L62 64L72 68",
  "M53 68H72",
  "M52 71Q60 65 72 67",
  "M53 65Q63 65 72 70",
];
const EYES = [
  { rx: 7.4, ry: 4.3, tilt: 0 },
  { rx: 7.8, ry: 3.6, tilt: -4 },
  { rx: 6.8, ry: 4.8, tilt: 2 },
  { rx: 7.6, ry: 3.4, tilt: 3 },
];
const IRIS = ["#3b2417", "#5a3b22", "#46603f", "#44698a"];
const MOUTHS = [
  { line: "M69 111Q80 113 91 111", lip: "M73 114.5Q80 118 87 114.5" },
  { line: "M69 111Q80 116 92 109", lip: "M74 116Q81 119 88 114.5" },
  { line: "M70 112H90", lip: "M74 116Q80 118.5 86 116" },
  { line: "M68 110Q80 117 92 110", lip: "M74 117Q80 120 86 117" },
];

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (
    (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  );
};
const NEUTRAL = {
  tag: "",
  logoUrl: undefined,
  primaryColor: "#3a4a60",
  secondaryColor: "#a8b8cc",
};

/** Cor da fita do headset colorido. */
const STRIP = "#4fd1e8";
/** Arco, conchas e microfone de cada modelo. O clássico é o de todo jogador sem foto. */
function headset(style: HeadsetStyle, metal: string, trim: string): { arch: ReactNode; cups: ReactNode } {
  if (style === "SEM_HEADSET") return { arch: null, cups: null };
  const big = style === "ESTUDIO" || style === "PALCO",
    classic = style === "CLASSICO",
    foam = classic ? metal : "#1b222c",
    [x, y, w, h, rx] = style === "ESTUDIO" ? [26, 60, 21, 46, 10.5] : style === "PALCO" ? [25, 61, 21, 44, 7] : [30, 67, 15, 33, 7],
    line = style === "NEON" ? STRIP : style === "ESTUDIO" ? "#5d6b7e" : trim,
    [at, from, to] = style === "ESTUDIO" ? [32, 74, 92] : style === "PALCO" ? [30, 71, 95] : [33, 75, 92];
  return {
    arch: (
      <>
        <path d="M39 84C30 -3 130 -3 121 84" fill="none" stroke={foam} strokeWidth={style === "PALCO" ? 13 : style === "ESTUDIO" ? 11 : 8} />
        {!classic && <path d="M39 84C30 -3 130 -3 121 84" fill="none" stroke={style === "NEON" ? STRIP : "#4a5768"} strokeWidth={style === "NEON" ? 2.6 : 1.6} />}
      </>
    ),
    cups: (
      <>
        {[x, 160 - x - w].map((left) => (
          <rect key={left} x={left} y={y} width={w} height={h} rx={rx} fill={foam} stroke={classic ? "#0b1017" : "#4a5768"} strokeOpacity={classic ? 0.5 : 0.8} />
        ))}
        {[at, 160 - at].map((side) => (
          <path key={side} d={`M${side} ${from}V${to}`} stroke={line} strokeWidth={style === "PALCO" ? 5 : 2.6} strokeLinecap="round" />
        ))}
        {style !== "ESTUDIO" && (
          <>
            <path d={big ? "M36 102Q38 122 57 123" : "M37 99Q39 121 57 122"} fill="none" stroke={classic ? "#2b3645" : "#3a4657"} strokeWidth={big ? 4 : 3} strokeLinecap="round" />
            <rect x={big ? 54 : 55} y={big ? 117.5 : 118.5} width={big ? 15 : 12} height={big ? 10 : 7} rx={big ? 5 : 3.5} fill="#18202b" />
          </>
        )}
      </>
    ),
  };
}

/** Retrato ilustrado: aparece sempre que não há foto utilizável do próprio jogador. */
export const AcademyPortraitSvg = memo(function AcademyPortraitSvg({
  nick,
  playerId = "",
  club,
  look,
  small = false,
}: {
  nick: string;
  playerId?: string;
  club?: Pick<RealClub, "tag" | "logoUrl" | "primaryColor" | "secondaryColor">;
  /** O rosto que a pessoa escolheu na criação. Sem ele, os traços saem do nick. */
  look?: SoloAppearance;
  /** Abaixo de 48 px: sem costura e reflexo, com olhos e boca mais grossos. */
  small?: boolean;
}) {
  const uid = "f" + useId().replace(/[^\w-]/g, ""),
    f = useMemo(() => drawnFace(nick, playerId, look), [nick, playerId, look]),
    // Sem clube, quem criou o jogador o vê de moletom: a camisa chega com o contrato.
    hoodie = !club && look?.face !== undefined,
    kit = club ?? NEUTRAL,
    { t, c, j, q, y } = FACES[f.rosto],
    [skin, shade, light, lip] = SKINS[f.pele],
    [hair, gloss] = HAIRS[f.cor],
    beard = HAIRS[f.pelo][0],
    cut = CUTS[f.cabelo],
    eye = EYES[f.olho],
    mouth = MOUTHS[f.expressao],
    // Camisa preta em fundo escuro (e branca em claro) precisa do segundo tom na gola.
    ink = luminance(kit.primaryColor) > 0.55 ? "#101c30" : "#f4f7fc",
    trim =
      Math.abs(luminance(kit.primaryColor) - luminance(kit.secondaryColor)) <
      0.12
        ? ink
        : kit.secondaryColor,
    face = `M80 32C${80 - t} 32 ${80 - t} 56 ${80 - t} 74C${80 - t} 86 ${80 - c} 92 ${80 - c + 2} 98C${80 - j - 3} 112 ${80 - j + 2} 116 ${80 - q} ${y - 2}Q80 ${y + 3} ${80 + q} ${y - 2}C${80 + j - 2} 116 ${80 + j + 3} 112 ${80 + c - 2} 98C${80 + c} 92 ${80 + t} 86 ${80 + t} 74C${80 + t} 56 ${80 + t} 32 80 32Z`,
    url = (id: string) => `url(#${uid}${id})`;
  // O boné é da cor da camisa, ou do moletom.
  const cap = hoodie ? "#31567f" : kit.primaryColor;
  // Fita escura em espuma preta não aparece: aí vale a cor da camisa.
  const { arch, cups } = headset(f.headset, url("p"), f.headset === "CLASSICO" || luminance(trim) > 0.2 ? trim : kit.primaryColor);
  const eyeAt = (x: number, flip: 1 | -1) => (
    <g transform={`translate(${x} 79) rotate(${eye.tilt * flip})`}>
      <g className="lid">
        <ellipse rx={eye.rx} ry={eye.ry} fill="#f3f1ee" />
        <circle r={small ? 4 : 3.5} fill={IRIS[f.iris]} />
        <circle r={small ? 2.4 : 1.8} fill="#0b0d12" />
        <circle cx="-1.3" cy="-1.5" r={small ? 1.3 : 1} fill="#fff" />
        <path
          d={`M${-eye.rx - 0.8} .6Q0 ${-eye.ry * 2 - 0.6} ${eye.rx + 0.8} .6`}
          fill="none"
          stroke="#1b1413"
          strokeWidth={small ? 3 : 1.9}
          strokeLinecap="round"
        />
      </g>
      {!small && (
        <path
          d={`M${-eye.rx + 1} ${eye.ry + 2.4}Q0 ${eye.ry + 4.4} ${eye.rx - 1} ${eye.ry + 2}`}
          fill="none"
          stroke={shade}
          strokeWidth="1.1"
          opacity=".7"
        />
      )}
    </g>
  );
  return (
    <svg
      className="drawn"
      viewBox={small ? "8 8 144 152" : "0 0 160 192"}
      // Pequeno: o rosto ocupa o quadro. Grande: o busto inteiro aparece.
      preserveAspectRatio={small ? "xMidYMin slice" : "xMidYMax meet"}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={uid + "s"} x1="0" y1="0" x2="1" y2=".7">
          <stop offset="0" stopColor={light} />
          <stop offset=".42" stopColor={skin} />
          <stop offset="1" stopColor={shade} />
        </linearGradient>
        <linearGradient id={uid + "h"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={gloss} />
          <stop offset=".45" stopColor={hair} />
        </linearGradient>
        <linearGradient id={uid + "k"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".2" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".34" />
        </linearGradient>
        <linearGradient id={uid + "p"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8595ab" />
          <stop offset=".5" stopColor="#3a475a" />
          <stop offset="1" stopColor="#1a2330" />
        </linearGradient>
        <clipPath id={uid + "f"}>
          <path d={face} />
        </clipPath>
        <clipPath id={uid + "b"}>
          <path d="M6 192C6 162 20 152 48 146L62 141L80 164L98 141L112 146C140 152 154 162 154 192Z" />
        </clipPath>
      </defs>
      {/* arco do headset: atrás da cabeça, e entre a copa e a aba do boné */}
      {!cut.visor && arch}
      {cut.back && (
        <path
          d={cut.back}
          fill={hair}
          stroke={gloss}
          strokeOpacity=".5"
          strokeWidth="1"
        />
      )}
      {hoodie && <path d="M43 152C39 126 57 117 80 117C103 117 121 126 117 152Z" fill="#242d39" />}
      {/* pescoço e sombra do queixo */}
      <path d="M62 112H98V143Q96 164 80 166Q64 164 62 143Z" fill={skin} />
      <path d="M62 114H98V136Q82 146 62 131Z" fill={shade} opacity=".85" />
      {/* camisa, ou o moletom de quem ainda não tem clube */}
      <g clipPath={url("b")}>
        <path d="M0 136H160V192H0Z" fill={hoodie ? "#3b4757" : kit.primaryColor} />
        {!hoodie && (
          <path
            d="M0 192V152L30 146L20 192ZM160 192V152L130 146L140 192Z"
            fill={trim}
          />
        )}
        <path d="M0 136H160V192H0Z" fill={url("k")} />
        {!small && (
          <path
            d={hoodie ? "M28 156C32 168 32 180 30 192M132 156C128 168 128 180 130 192" : "M30 147L22 192M130 147L138 192M80 164V192"}
            fill="none"
            stroke="#000"
            strokeOpacity=".28"
          />
        )}
      </g>
      {hoodie ? (
        <>
          <path d="M50 141C60 146 70 156 80 170C90 156 100 146 110 141L116 150C102 156 90 168 80 182C70 168 58 156 44 150Z" fill="#2c3643" />
          <path d="M70 171V188M90 171V185" fill="none" stroke="#c9d3df" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : (
        <path
          d="M62 141L80 164L98 141"
          fill="none"
          stroke={trim}
          strokeWidth="6"
          strokeLinejoin="round"
        />
      )}
      <path
        d="M7 184C9 162 22 153 48 146L60 142"
        fill="none"
        stroke="#fff"
        strokeOpacity=".3"
        strokeWidth="1.4"
      />
      {!small && (
        <>
          {kit.logoUrl && (
            <>
              <rect
                x="96"
                y="164"
                width="20"
                height="20"
                rx="3"
                fill="#f4f7fc"
              />
              <image
                href={kit.logoUrl}
                x="98"
                y="166"
                width="16"
                height="16"
                preserveAspectRatio="xMidYMid meet"
              />
            </>
          )}
          {kit.tag && (
            <text
              x="54"
              y="180"
              textAnchor="middle"
              fill={ink}
              fontFamily="var(--font-display)"
              fontWeight="700"
              fontSize={kit.tag.length > 4 ? 13 : 16}
            >
              {kit.tag}
            </text>
          )}
        </>
      )}
      {/* orelhas */}
      <ellipse cx={80 - t} cy="83" rx="6" ry="10" fill={skin} />
      <ellipse cx={80 + t} cy="83" rx="6" ry="10" fill={shade} />
      <path d={face} fill={url("s")} />
      <g clipPath={url("f")}>
        {/* planos de sombra: lateral direita, órbitas e mandíbula */}
        <path
          d="M104 50C111 78 107 104 88 134H126V46Z"
          fill={shade}
          opacity=".42"
        />
        <path
          d="M49 73Q61 66 74 74L72 85Q61 90 51 84ZM111 73Q99 66 86 74L88 85Q99 90 109 84Z"
          fill={shade}
          opacity=".36"
        />
        {cut.side && <path d={SIDES} fill={hair} opacity={cut.side} />}
        {f.barba === 1 || f.barba === 3 ? (
          <path
            d="M44 96Q52 106 64 105Q80 100 96 105Q108 106 116 96V136H44ZM71 111Q80 108 89 111Q88 119 80 119Q72 119 71 111Z"
            fillRule="evenodd"
            fill={beard}
            opacity={f.barba === 1 ? 0.2 : 0.32}
          />
        ) : f.barba === 4 ? (
          <path
            d="M40 86Q47 104 62 106Q80 99 98 106Q113 104 120 86V138H40ZM70 111Q80 108 90 111Q88 119 80 119Q72 119 70 111Z"
            fillRule="evenodd"
            fill={beard}
            opacity=".78"
          />
        ) : f.barba === 5 ? (
          <path
            d="M66 107Q80 101 94 107L94 124Q80 134 66 124ZM71 111Q80 108 89 111Q88 119 80 119Q72 119 71 111Z"
            fillRule="evenodd"
            fill={beard}
            opacity=".6"
          />
        ) : f.barba === 6 ? (
          <path
            d="M64 110C67 103 75 101.5 80 104.5C85 101.5 93 103 96 110C90 111 85 109.5 80 109C75 109.5 70 111 64 110Z"
            fill={beard}
            opacity=".8"
          />
        ) : null}
      </g>
      {eyeAt(62.5, 1)}
      {eyeAt(97.5, -1)}
      <g
        fill="none"
        stroke={beard}
        strokeWidth={f.sobrancelha === 2 ? 4.4 : 3.6}
        strokeLinecap="round"
      >
        <path d={BROWS[f.sobrancelha]} />
        <path d={BROWS[f.sobrancelha]} transform="matrix(-1 0 0 1 160 0)" />
      </g>
      <path
        d="M84 76Q86 88 89 95Q86 101 80 100.5Q74 101 71.5 97"
        fill="none"
        stroke={shade}
        strokeWidth={small ? 2.6 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {!small && (
        <path
          d="M78 78Q77 88 78.5 94"
          fill="none"
          stroke={light}
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity=".6"
        />
      )}
      <path
        d={mouth.lip}
        fill="none"
        stroke={lip}
        strokeWidth="3"
        strokeLinecap="round"
        opacity=".55"
      />
      <path
        d={mouth.line}
        fill="none"
        stroke={lip}
        strokeWidth={small ? 4.2 : 2.6}
        strokeLinecap="round"
      />
      {cut.knot && <path d={cut.knot} fill={url("h")} stroke={gloss} strokeOpacity=".55" strokeWidth="1.2" />}
      <path
        d={cut.front}
        fill={cut.visor ? cap : url("h")}
        stroke={cut.visor ? "#0b1017" : gloss}
        strokeOpacity={cut.visor ? 0.4 : 0.55}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {cut.visor && (
        <>
          <path d={cut.front} fill={url("k")} />
          {!small && <path d="M65 15C59 25 58 35 59 44M95 15C101 25 102 35 101 44M80 13V43" fill="none" stroke="#000" strokeOpacity=".25" strokeWidth="1.4" />}
          {arch}
          <path d={cut.visor} fill={cap} stroke="#0b1017" strokeOpacity=".4" strokeWidth="1.2" />
          <path d={cut.visor} fill="#000" opacity=".28" />
        </>
      )}
      {!small && cut.shine && (
        <path
          d={cut.shine}
          fill="none"
          stroke={gloss}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity=".7"
        />
      )}
      {cups}
    </svg>
  );
});
export default AcademyPortraitSvg;
