import { td } from "../i18n";
import type {
  WeaponId,
  UtilityId,
  PlayerRole,
  ClubInfo,
  LiveUnit,
} from "../types";
import { useId } from "react";
const guns: Record<WeaponId, string> = {
  "AK-47":
    "M1 13L23 10H49L53 8H69V11H85L88 5H90V11H99V14H69L65 17H51Q52 23 60 28L52 31Q44 25 43 17H34L30 27H24L27 17H20L2 23Z",
  M4A4: "M1 10H29L32 6H47V10H53V8H75L79 4V11H99V14H75V17H54L55 28L47 29L44 18H37L33 26H27L30 16H17L1 22ZM35 8V10H44V8Z",
  "M4A1-S":
    "M1 10H25V7H40V10H45V8H62L66 5V11H73V9H99V15H62V17H46L48 27L40 28L38 17H32L29 25H23L26 16H14L1 22Z",
  AWP: "M1 13H33V9H27V3L35 5H48L58 1V10L49 8V12H66V14H94V12H99V17H65V20H50V26H41V19H32L28 26H22L24 19L2 23ZM37 8V12H45V8Z",
  "SSG 08":
    "M1 14L21 10H30V7H25V3L49 4L56 2V9H40V13H63V15H99V17H64L48 20V24H41V19H29L25 26H20L21 18L1 23Z",
  "Desert Eagle":
    "M20 6H64L75 9V15H50L46 21H37L34 30H19L25 15H18ZM38 15V19H45V15Z",
  "Glock-18": "M23 6H68V15H47V21H37L35 30H22L26 16H21ZM38 15V19H45V15Z",
  "USP-S":
    "M12 7H51V9H56V6H90V13H51V16H38V21H27L24 30H12L16 16H11ZM28 16V19H36V16Z",
  MP9: "M7 9H29L34 6H65V10H80V15H63L60 26H54V16H46L44 31H35L36 18H30V12H12V22H7Z",
  FAMAS:
    "M1 10H21L32 3H61L65 11H74V14H99V17H61L52 23H44L40 28H34L36 19H26L29 28H21L17 20H1ZM28 10H59L57 6H35Z",
  Galil:
    "M1 11H25V8H49V10H69L73 5V12H98V15H71V18H51L56 28L48 30L42 18H33L30 26H24L26 16H17L1 23ZM6 13V18L16 13Z",
};
export function WeaponIcon({ weapon }: { weapon: WeaponId }) {
  return (
    <svg width="64" height="22" viewBox="0 0 100 32" fill="currentColor">
      <title>{weapon}</title>
      <path fillRule="evenodd" d={guns[weapon]} />
    </svg>
  );
}
const symbols: Record<string, string> = {
  Local:
    "M12 22Q4 14 4 9a8 8 0 1 1 16 0Q20 14 12 22ZM9 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  Claro:
    "M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  Escuro: "M11 3a9 9 0 1 0 10 11A8 8 0 0 1 11 3Z",
  Som: "M2 9h4l6-5v16l-6-5H2ZM15 8q4 4 0 8m3-11q7 7 0 14",
  Mudo: "M2 9h4l6-5v16l-6-5H2ZM16 9l6 6m0-6-6 6",
  Avançar: "M2 12h19m-8-8 8 8-8 8",
  Voltar: "M22 12H3m8-8-8 8 8 8",
  Cartas: "M9 6h11v16H9zM6 18H3V2h12M11 13h7m-7 4h4",
  Celular: "M6 2h12v20H6zM10 18h4",
  Rede: "M2 4h20v16H2ZM6 8h5v4H6zM14 8h5m-5 4h5M6 16h13",
  smoke: "M8 6H17V22H7V6ZM9 6V2H16L21 10M7 10H17M7 18H17",
  flash: "M8 6H16V22H8ZM10 6V2H16L20 9M7 9H17M7 18H17M11 12V15M14 12V15",
  molotov: "M9 8H14V12L17 15V22H6V15L9 12ZM11 6Q8 4 14 1L14 4L18 2Q18 7 11 6",
  he: "M9 7V3H16L21 11M8 7H16Q24 17 15 22H9Q0 17 8 7ZM5 12H19M5 17H19M10 8V21M14 8V21",
  IGL: "M3 16V11A9 9 0 0 1 21 11V17L15 21H11M3 12H6V17H3M21 12H18V17H21M12 6L14 10H17L14 12L15 16L12 14L9 16L10 12L7 10H10Z",
  AWP: "M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M12 0V9M12 15V24M0 12H9M15 12H24",
  ENTRY: "M3 11L12 3L21 11M3 18L12 10L21 18M12 14V23",
  LURKER: "M2 10Q12 0 22 10Q12 21 2 10ZM9 8L12 22L15 8Z",
  ANCHOR: "M3 3H21V12L18 18L12 22L6 18L3 12ZM12 6V17M7 12L12 17L17 12M9 8H15",
  head: "M7 17Q0 13 5 5Q12 -2 19 5Q24 13 17 17V22H7ZM12 4V16M6 10H18M10 19V22M14 19V22",
  wall: "M9 8V2H15V8M9 16V22H15V16M1 10H18L23 12L18 14H1M5 6L2 3M5 18L2 21",
  cloud:
    "M4 16Q-1 10 6 8Q9 0 15 6Q23 5 21 11M9 18Q14 24 19 17M1 11H16L22 13L16 15H1",
  bomb: "M4 6H20V22H4ZM7 6Q2 -2 12 4Q21 -2 17 6M8 10H16M8 14H10M11 14H13M14 14H16M8 18H10M11 18H13M14 18H16",
  helmet: "M2 13Q2 2 12 2T22 13H13V21H6L4 13ZM5 13H16",
  kevlar: "M4 2H9Q12 10 15 2H20V9L22 11L19 22H5L2 11L4 9ZM7 11H17V17H7Z",
  kit: "M5 22L10 13L7 7L10 2L12 7L15 2L17 7L14 13L19 22M9 10H15",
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
export const UtilityIcon = ({
  type,
  size,
}: {
  type: UtilityId;
  size?: number;
}) => <Icon name={type} size={size} />;
export const ArmorIcon = ({ armor }: { armor: LiveUnit["armor"] }) =>
  armor === "none" ? null : <Icon name={armor} />;
export const HeadshotIcon = () => <Icon name="head" />;
export const WallbangIcon = () => <Icon name="wall" />;
export const SmokeKillIcon = () => <Icon name="cloud" />;
export const C4Icon = () => <Icon name="bomb" />;
export const DefuseKitIcon = () => <Icon name="kit" />;
export function ClubCrest({
  club: c,
  size = 36,
}: {
  club: ClubInfo;
  size?: number;
}) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 100 108">
      <defs>
        <linearGradient id={id} x2="40%" y2="100%">
          {["#fff", "#646975", "#fff", "#555963", "#ddd"].map((color, i) => (
            <stop key={i} offset={i / 4} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <path
        d="M4 13L50 3L96 13L88 72L50 104L12 72Z"
        fill="#090b10"
        stroke={"url(#" + id + ")"}
        strokeWidth="5"
      />
      <path fill={c.primaryColor} d="M11 18L50 10L89 18L81 69L50 95L19 69Z" />
      <path fill={c.secondaryColor} d="M89 18L81 69L50 95L19 69Z" />
      <path fill="#fff" opacity=".24" d="M11 18L50 10L89 18L17 51Z" />
      <path fill="#10131a" d="M12 28L50 35L88 28L76 56L50 81L24 56Z" />
      <text
        x="50"
        y="62"
        textAnchor="middle"
        fontSize="36"
        fontWeight="900"
        fill="white"
      >
        {c.tag.slice(0, 2)}
      </text>
      <path fill={c.accentColor} d="M36 19L50 16L64 19L50 28Z" />
    </svg>
  );
}
