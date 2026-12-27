import { td } from "../i18n";
import type { PlayerRole, ClubInfo } from "../types";
import { crestArt } from "../data/crest";
import { useId } from "react";
const symbols: Record<string, string> = {
  Local:
    "M12 22Q4 14 4 9a8 8 0 1 1 16 0Q20 14 12 22ZM9 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  Claro:
    "M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  Escuro: "M11 3a9 9 0 1 0 10 11A8 8 0 0 1 11 3Z",
  Som: "M2 9h4l6-5v16l-6-5H2ZM15 8q4 4 0 8m3-11q7 7 0 14",
  Mudo: "M2 9h4l6-5v16l-6-5H2ZM16 9l6 6m0-6-6 6",
  Ver: "M2 12Q12 2 22 12Q12 22 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  Ocultar: "M2 12Q12 2 22 12Q12 22 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 21L20 3",
  Avançar: "M2 12h19m-8-8 8 8-8 8",
  Voltar: "M22 12H3m8-8-8 8 8 8",
  Cartas: "M9 6h11v16H9zM6 18H3V2h12M11 13h7m-7 4h4",
  Celular: "M6 2h12v20H6zM10 18h4",
  Rede: "M2 4h20v16H2ZM6 8h5v4H6zM14 8h5m-5 4h5M6 16h13",
  flash: "M8 6H16V22H8ZM10 6V2H16L20 9M7 9H17M7 18H17M11 12V15M14 12V15",
  kit: "M5 22L10 13L7 7L10 2L12 7L15 2L17 7L14 13L19 22M9 10H15",
  IGL: "M3 16V11A9 9 0 0 1 21 11V17L15 21H11M3 12H6V17H3M21 12H18V17H21M12 6L14 10H17L14 12L15 16L12 14L9 16L10 12L7 10H10Z",
  AWP: "M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M12 0V9M12 15V24M0 12H9M15 12H24",
  ENTRY: "M3 11L12 3L21 11M3 18L12 10L21 18M12 14V23",
  LURKER: "M2 10Q12 0 22 10Q12 21 2 10ZM9 8L12 22L15 8Z",
  ANCHOR: "M3 3H21V12L18 18L12 22L6 18L3 12ZM12 6V17M7 12L12 17L17 12M9 8H15",
  de_mirage:
    "M10 22L13 7Q5 6 2 13Q3 4 13 7Q10 1 5 2M13 7Q19 1 22 6Q16 5 13 7Q20 7 21 15L13 7",
  de_inferno: "M5 22V8L12 1L19 8V22ZM4 8H20M10 22V15H14V22M11 11H13",
  de_dust2: "M1 21V8H4V11H7V8H10V21M10 14H22V21M13 14Q17 4 21 14M17 9V4",
  de_ancient: "M1 21V17H5V13H8V9H10V4H15V9H17V13H20V17H23V21ZM12 11V21",
  de_anubis: "M12 22V10C0 10 12 -6 16 5Q18 10 12 10M4 11H20M2 6L6 8M22 6L18 8",
  de_nuke: "M6 2H18Q15 12 22 21H2Q9 12 6 2ZM5 15H19M6 6H18",
  de_train:
    "M5 3H19V17H5ZM5 11H19M12 4V11M8 14H10M14 14H16M8 17L3 23M16 17L21 23M6 20H18",
  VRS: "M2 4L12 21L22 4H16L12 12L8 4Z",
  RMR: "M2 6L12 1L22 6V17L12 23L2 17ZM6 16V8H15L18 11L14 13L18 17M6 13H14",
  MAJOR:
    "M6 2H18L16 12L12 16L8 12ZM6 5H1Q2 12 8 12M18 5H23Q22 12 16 12M12 16V21M6 22H18",
  Mercado: "M2 7H21L16 2M22 17H3L8 22",
  Olheiro: "M3 10A7 7 0 1 0 17 10A7 7 0 1 0 3 10M15 15L22 22M6 10H14M10 6V14",
  Equipe: "M8 6A4 4 0 1 0 16 6A4 4 0 1 0 8 6M4 21V16L12 12L20 16V21Z",
  Caixa: "M2 6L18 2V6M2 6H22V21H2ZM22 11H15V16H22",
  Broto: "M12 21V11M12 11Q12 5 4 4Q4 11 12 11M12 14Q12 8 20 7Q20 14 12 14M7 21H17",
  Folha: "M5 2H19V22L15 19L12 22L9 19L5 22ZM8 7H16M8 11H16M8 15H13",
  Patrocínio: "M2 10L20 3V18L2 14ZM6 15L8 22H12L10 16",
  Tática: "M3 20L9 9L14 15L21 3M14 4L21 3L22 10",
  Descanso: "M18 3V10H6V3M12 10V22M6 22H18M2 15H22",
  Envelope: "M2 5H22V19H2ZM2 6L12 13L22 6",
  Calendário: "M3 5H21V21H3ZM3 10H21M8 2V7M16 2V7M7 14H10M14 14H17M7 17H10",
  Filme: "M2 5H22V19H2ZM6 5V19M18 5V19M2 9H6M2 15H6M18 9H22M18 15H22M10 9L15 12L10 15Z",
  NovoSave: "M5 2H14L19 7V22H5ZM14 2V7H19M12 11V19M8 15H16",
  Início: "M2 11L12 3L22 11M5 9V21H19V9M10 21V14H14V21",
  Pausar: "M8 4V20M16 4V20",
  Camisa: "M8 3L2 6L4 12L7 11V21H17V11L20 12L22 6L16 3Q12 7 8 3Z",
  Menu: "M3 6H21M3 12H21M3 18H21",
  Fechar: "M5 5L19 19M19 5L5 19",
  Escudo: "M12 2L20 5V12Q20 18 12 22Q4 18 4 12V5ZM12 2V22",
  Mais: "M12 4V20M4 12H20",
  Livro: "M2 4H9Q12 4 12 7Q12 4 15 4H22V19H15Q12 19 12 21Q12 19 9 19H2ZM12 7V21",
  Relato: "M3 4H21V17H12L7 22V17H3ZM12 7V11.5M12 13.5V14.5",
  Risco: "M12 3L22 21H2ZM12 10V15M12 17V18.5",
  Comentários: "M3 4H21V17H12L7 22V17H3Z",
};
export function Icon({ name, size = 17 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <title>{td(name)}</title>
      <path d={symbols[name]} />
    </svg>
  );
}
export const RoleBadgeIcon = ({ role }: { role: PlayerRole }) => (
  <Icon name={role} />
);
export function ClubCrest({
  club: c,
  size = 36,
}: {
  club: ClubInfo;
  size?: number;
}) {
  const id = useId();
  const { shape, layers, text } = crestArt(c);
  return (
    <svg className="crest" role="img" aria-label={c.tag} width={size} height={size} viewBox="0 0 100 108">
      {shape && layers.some((l) => l.inside) && (
        <clipPath id={id}>
          <path d={shape} />
        </clipPath>
      )}
      {layers.map((l, i) => (
        <g key={i} clipPath={l.inside && `url(#${id})`}>
          <path
            d={l.d}
            fill={l.fill ?? "none"}
            fillRule="evenodd"
            stroke={l.line}
            strokeWidth={l.width}
            strokeLinejoin="round"
            transform={l.at && `translate(${l.at[0]} ${l.at[1]}) scale(${l.at[2]})`}
          />
        </g>
      ))}
      {text && (
        <text x={text.x} y={text.y} textAnchor="middle" fontSize={text.size} fontWeight="900" fill={text.fill}>
          {text.value}
        </text>
      )}
    </svg>
  );
}
