// De quem é a camisa: clube de origem de cada foto e o corpo que veste os reforços.
import { isWholePhoto, playerPhoto } from "../data/playerPhotos";
import { fits } from "./fitFace";
import { REAL_CLUBS, getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";

const key = (s: string) => s.trim().toLowerCase();
/** Clube da camisa que aparece na foto de cada um. */
const origin = new Map(REAL_CLUBS.flatMap((c) => c.players.map((p) => [key(p.nick), c.id] as const)));
export const shirtClub = (nick: string): string | undefined => origin.get(key(nick));

/**
 * Quem empresta o corpo em cada clube: a foto dele mostra a camisa certa. Conferido foto a foto em 27/12/2026.
 * Melhor quem não tem barba nem cabelo comprido: o queixo e o pescoço dele aparecem sob o rosto novo.
 * Mudou alguém daqui ou entrou foto nova, rode scripts/measure-portraits.py.
 * Não precisa jogar no clube hoje: basta vestir a camisa. Trocou a foto de alguém daqui, olhe antes se a camisa continua a mesma.
 * De fora, por não haver foto com a camisa deles: Sharks (hoje DENDELE), 3DMAX (hoje Envy), magic, JiJieHao e boa parte dos clubes menores.
 */
const LENDER: Record<string, string> = {
  // Topo do ranking.
  vitality: "ropz", spirit: "zont1x", furia: "molodoy", navi: "iM", mouz: "xertioN", falcons: "m0NESY", mongolz: "bLitz", aurora: "XANTARES", g2: "huNter-", faze: "jcobbb",
  liquid: "Jorko", astralis: "Staehr", big: "tabseN", heroic: "nilo", fnatic: "jambo", nip: "xKacpersky", fut: "dem0n", betboom: "zorte", "100thieves": "poiii", eternalfire: "MisteM",
  parivision: "zweih", virtuspro: "fame", gamerlegion: "Tauson", b8: "npl", m80: "s1n", nrg: "Jeorge", wildcard: "nEMANHA", flyquest: "INS", nemiga: "khaN", "1win": "reyoz",
  hotu: "frontales", sinners: "MoDo", sangal: "puuha", k27: "X5G7V", tyloo: "Mercury", lynnvision: "Westmelon", bcgame: "Magisk", saw: "MUTiRiS", "9ine": "flayy",
  // Brasil e vizinhos.
  mibr: "nqz", legacy: "latto", imperial: "VINI", pain: "snow", "9z": "max", bestia: "buda", luminosity: "lux", galorys: "destiny", shinden: "tom1jed", bountyhunters: "ponter",
  gremio: "s1lent", barca: "zmb",
  // Circuito.
  nemesis: "mag1k3Y", betclic: "Prism", alliance: "twist", nucleartigeres: "tronic", metizport: "stanislaw", nexus: "fNk", fokus: "podi", phantom: "TMB", unity: "Sn0w", wbt: "tyr1k",
  nexvoid: "erkaSt", rbls: "Shr", forzereload: "HeCkBNk", pure: "aNdu", "5star": "hoolig4n", luntiki: "DAN9ARMATURA", state: "Zanto", sportsbetexpert: "consti", betm33: "z1Nny",
  eyeballers: "JW", omega: "adai", brute: "aidKiT", basementboys: "Tr0ublE", quazar: "newt", alterego: "laxiee", butterfly: "Kurama", acend: "Skrimo", pcific: "lugseN", baks: "turbo",
  astral: "swiz", johnnyspeeds: "hampus", lunacy: "k4nfuz", maybe: "Awi4", thelastresort: "Vacancy", famalicao: "seabraez", marsborne: "ogwizard", noirverse: "kirxttu",
  genone: "bL4SEZ", bushidowildcats: "cacan", fireflux: "Quality", offchops: "dexter", prestige: "Jelo", runeeaters: "demente", groundzero: "Omichella", donstu: "Due1yant",
  honved: "zs0lt1", nutorious: "bones", walczaki: "olimp", berg: "Askan", sinqu: "imbaemba",
};

/** Foto de estúdio com a camisa do clube: é o corpo para o rosto de quem chegou. Sem ela, quem chega fica com a própria foto, e o escudo ao lado diz onde ele joga. */
export const shirtPhoto = (clubId: string, bad: string[] = []): string | undefined => {
  const url = LENDER[clubId] && playerPhoto(LENDER[clubId], bad);
  return url && !isWholePhoto(url) ? url : undefined;
};

/** Veio de outro clube: a foto dele é a de antes, e o escudo do atual aparece ao lado do rosto. */
export function hasMoved(nick: string, clubId: string, club: Pick<RealClub, "logoUrl" | "crest"> | undefined = getClubById(clubId)): boolean {
  const from = shirtClub(nick);
  return !!from && from !== clubId && !!(club?.logoUrl || club?.crest);
}

/** O rosto de quem chegou cabe no corpo de um colega: o retrato aparece com a camisa de agora. Sem isso, fica a foto de antes. */
export function dressesUp(nick: string, clubId: string): boolean {
  const from = shirtClub(nick),
    own = playerPhoto(nick),
    body = shirtPhoto(clubId);
  return !!from && from !== clubId && !!own && !isWholePhoto(own) && !!body && fits(body, own);
}

/** Luz de uma cor, de 0 a 1, como a WCAG mede. */
function lightOf(hex: string): number {
  const long = hex.length === 4 ? hex.replace(/[^#]/g, "$&$&") : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(long.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** O corpo da camisa e o detalhe. Clube de cor quase branca com a outra escura joga de escuro: a FURIA é preta, com o branco no detalhe. */
export function shirtColors({ primaryColor, secondaryColor, accentColor }: Pick<RealClub, "primaryColor" | "secondaryColor" | "accentColor">): [main: string, second: string] {
  const second = secondaryColor === primaryColor ? accentColor : secondaryColor;
  return lightOf(primaryColor) > 0.7 && lightOf(second) < 0.2 ? [second, primaryColor] : [primaryColor, second];
}
